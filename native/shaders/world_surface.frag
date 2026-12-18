#version 330 core
// TIER_DEFINE_INJECTED_HERE

#if defined(TIER_LOW)
  #define MAX_WAVES 6
  #define MAX_PULSES 8
  #define MIRROR_STEPS 8
  #define SKY_STEPS 5
  #define BISECT_STEPS 2
  #define LIQUID_OCTAVES 1
#elif defined(TIER_HIGH)
  #define MAX_WAVES 8
  #define MAX_PULSES 16
  #define MIRROR_STEPS 16
  #define SKY_STEPS 8
  #define BISECT_STEPS 3
  #define LIQUID_OCTAVES 3
#else
  #define MAX_WAVES 8
  #define MAX_PULSES 12
  #define MIRROR_STEPS 12
  #define SKY_STEPS 6
  #define BISECT_STEPS 3
  #define LIQUID_OCTAVES 2
#endif

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uFov;
uniform mat4 uViewProj;

uniform sampler2D uWaveTex;
uniform sampler2D uOilTex;
uniform sampler2D uSkyTex;
uniform sampler2D uVolTex;

uniform vec3 uFishPos;
uniform float uWaveWorldSize;
uniform float uWaterStrength;
uniform float uOilStrength;
uniform int uThemeMode;
uniform int uActiveSplashes;
// 1 = Water Mirror (Transition & Hop-Hop zone, low camera), 2 = High Sky (panoramic flight!)
uniform int uDomainMode;

uniform vec4 uWaveParams[8];
uniform vec4 uWavePhases[2];
// uWind = vec4(dirX, dirZ, windStrength, waveSteepness)
uniform vec4 uWind;
// uOceanBounds = vec4(maxWaveH, maxSplashH, bigWaveBlend, collisionFocus)
uniform vec4 uOceanBounds;
// Top 2 newest active splashes pre-filtered on CPU: vec4(x, z, age, signedEnergy)
uniform vec4 uHeroSplash[2];
// Full Ring Buffer for fast single-pass surface rings & foam at hit point
uniform vec4 uSplashEvents[16];

vec3 sampleSkyMap(sampler2D skyTex, vec3 dir) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.002, 0.998));
  return texture(skyTex, uv).rgb;
}

float getWavePhase(int idx) {
  int v = idx >> 2;
  int c = idx & 3;
  vec4 p = (v == 0) ? uWavePhases[0] : uWavePhases[1];
  if (c == 0) return p.x;
  if (c == 1) return p.y;
  if (c == 2) return p.z;
  return p.w;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.54;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * vnoise(p);
    p = rot * p * 2.04 + vec2(11.3, 7.1);
    a *= 0.48;
  }
  return v;
}

// OceanBench v3.3 C2-continuous Quintic analytical noise + exact gradient (ZERO triangles/lattices!)
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u  = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);

  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));

  float k0 = a;
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  return vec3(k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));
}

// Organic golden-angle rotated liquid ripples (replaces periodic cosine chop — zero diamond/triangle grid!)
vec2 evalLiquidMicroGrad(vec2 xz, vec2 flow, float dist, float windStr) {
  vec2 grad = vec2(0.0);
  float nearFade = exp(-dist * 0.011) * smoothstep(0.02, 0.35, windStr);
  if (nearFade < 0.005) return grad;

  vec2 p = xz * 0.38;
  float amp = (0.055 + 0.145 * min(windStr, 1.4)) * nearFade;
  float freq = 1.0;
  float spd = 0.55 + 0.25 * min(windStr, 1.5);
  mat2 rot = mat2(-0.7373688, -0.6754903, 0.6754903, -0.7373688);
  mat2 rotAcc = mat2(1.0, 0.0, 0.0, 1.0);
  float maxFreq = clamp(95.0 / (dist + 5.0), 1.2, 22.0);
  vec2 drift = flow * (uTime * 0.42);

  for (int i = 0; i < LIQUID_OCTAVES; i++) {
    if (freq > maxFreq * 1.9) break;
    float nyq = 1.0 - smoothstep(maxFreq * 0.45, maxFreq * 1.9, freq);
    vec2 ts1 = vec2(uTime * spd * 0.62, -uTime * spd * 0.46) - drift * (0.42 * freq);
    vec2 ts2 = vec2(-uTime * spd * 0.50, uTime * spd * 0.58) + drift * (0.26 * freq);
    vec3 n1 = noised(p + ts1);
    vec3 n2 = noised(p * 1.13 + vec2(17.4, 31.8) + ts2);
    vec2 gLoc = (n1.yz + n2.yz * 0.80) * (amp * nyq);
    p += gLoc * 0.48;
    grad += transpose(rotAcc) * gLoc;
    p = rot * p * 1.92 + vec2(13.7, 9.2);
    rotAcc = rot * rotAcc;
    freq *= 1.92;
    amp *= 0.68;
    spd *= 1.18;
  }
  return grad;
}

// Organic multi-scale lacy foam with 3D relief shading (OceanBench v3.3!)
vec2 evalOrganicFoam(vec2 xz, vec2 flow, float steepness, float dist) {
  vec2 side = vec2(flow.y, -flow.x);
  float stretch = mix(1.0, 2.0, steepness);
  vec2 uvFlow = vec2(dot(xz, side) * stretch, dot(xz, flow)) * 0.34;
  vec2 drift = flow * (uTime * 0.32);

  vec2 q = vec2(
    fbm3(uvFlow * 0.88 - drift * 0.40),
    fbm3(uvFlow * 0.88 + vec2(5.2, 1.3) - drift * 0.35)
  );
  float nMacro = fbm3(uvFlow * 1.65 + q * 2.05 - drift * 0.52);
  float nMid   = fbm3(xz * 1.25 + q * 2.80 - drift * 0.80);
  float nFine  = vnoise(xz * 4.20 + q * 4.10 - drift * 1.15);

  float lace = pow(clamp(1.0 - abs(nMid * 2.0 - 1.0), 0.0, 1.0), 1.75);
  float bubbles = smoothstep(0.32, 0.84, nFine);
  float detailFade = exp(-dist * 0.0065);
  float pattern = mix(nMacro * 0.82, nMacro * 0.36 + lace * 0.42 + bubbles * 0.32, detailFade);
  float relief = mix(0.5, bubbles * 0.60 + lace * 0.40, detailFade);
  return vec2(pattern, relief);
}

// Evaluate ONE pre-filtered 3D Ricker Crater/Crown/Worthington Jet
float evalOneHeroSplash3D(vec2 xz, vec4 hs) {
  float energy = abs(hs.w);
  if (energy < 0.05) return 0.0;
  float age = hs.z;
  vec2 rel = xz - hs.xy;
  float d2 = dot(rel, rel);
  float eClamp = min(energy, 3.2);
  float sigma = (0.62 + eClamp * 0.34) * (0.76 + age * 0.52);
  float maxR = sigma * 2.6;
  if (d2 > maxR * maxR) return 0.0;

  float u2 = d2 / (sigma * sigma);
  float expU = exp(-u2);
  float decay = exp(-age * 1.85);
  float phaseSign = (hs.w < 0.0) ? -1.0 : 0.78;
  float osc = cos(age * (6.8 - min(eClamp, 2.0) * 0.45));
  float A = phaseSign * (0.36 + eClamp * 0.38) * decay * osc;
  float h = A * (1.0 - 2.0 * u2) * expU;

  float uDist = sqrt(u2) - 0.95;
  h += exp(-uDist * uDist * 6.5) * exp(-age * 2.5) * (0.28 + eClamp * 0.30);
  return h;
}

// ============================================================================
// 3D HEIGHTFIELD H(x, z, t) — 100% Synced with ocean.rs::sample_surface()!
// Calm seas: original smooth trochoids. Larger seas: 2-Fourier Collision + Acerola Exponential + Domain Warp!
// ============================================================================
float evalSurfaceHeight3D(vec2 xz, float distAtten) {
  float t = uTime;
  float h = 0.0;
  float steep = uWind.w;
  float big = uOceanBounds.z;
  float colFocus = uOceanBounds.w;
  float skew = 0.34 * steep;
  float sharpW = 0.85 * steep;

  if (uWind.z > 0.001) {
    float hA = 0.0;
    float hB = 0.0;
    vec2 warp = vec2(0.0);

    for (int i = 0; i < 4; i++) {
      vec4 wp = uWaveParams[i];
      float amp = wp.w;
      if (amp < 1e-5) continue;

      vec2 p = xz + warp * (0.58 * big);
      float th0 = dot(wp.xy, p) - wp.z * t + getWavePhase(i);
      float th = th0 + skew * sin(th0);
      float dth_dth0 = 1.0 + skew * cos(th0);
      float st = sin(th);
      float ct = cos(th);

      float peak = st * 0.5 + 0.5;
      float p2 = peak * peak;
      float calmVal = (peak + sharpW * (p2 - peak)) * 2.0 - 1.0;
      float dCalm = 1.0 + sharpW * (2.0 * peak - 1.0);

      // Fast algebraic cubic Acerola crest peaking (ZERO exp() inside raymarch -> 2x faster on Intel iGPU/Celeron!)
      float expVal = p2 * peak * 2.05 - 0.82;
      float dExp = 3.075 * p2;

      float waveVal = mix(calmVal, expVal, big);
      float dWave = mix(dCalm, dExp, big);

      float hi = amp * waveVal;
      if (i == 3) hB += hi;
      else hA += hi;

      if (i < 2 && big > 0.005) {
        warp += wp.xy * (amp * dWave * ct * dth_dth0 * 1.45);
      }
    }

    float hCol = (colFocus > 0.001 && hA > 0.0 && hB > 0.0)
      ? colFocus * sqrt(hA * hB) * 0.92
      : 0.0;
    h = (hA + hB + hCol) * distAtten;
  }

  if (uDomainMode == 1 && uOceanBounds.y > 0.01) {
    h += evalOneHeroSplash3D(xz, uHeroSplash[0]);
    h += evalOneHeroSplash3D(xz, uHeroSplash[1]);
  }
  return h;
}

// ============================================================================
// HIGH-DEFINITION ANALYTICAL NORMAL + OCEANBENCH LIQUID RIPPLES (1x per hit pixel!)
// ============================================================================
vec3 evalOceanNormalAndEffects(
  vec2 xz, float dist,
  out float waveHeight,
  out float crestBreak,
  out float collisionE,
  out float splashFoam,
  out float pdeEnergy
) {
  float t = uTime;
  float atten = 1.0 / (1.0 + dist * 0.0018 + dist * dist * 0.0000032);
  vec2 slope = vec2(0.0);
  waveHeight = 0.0;
  crestBreak = 0.0;
  collisionE = 0.0;
  splashFoam = 0.0;
  pdeEnergy = 0.0;

  float steep = uWind.w;
  float big = uOceanBounds.z;
  float colFocus = uOceanBounds.w;
  float skew = 0.34 * steep;
  float sharpW = 0.85 * steep;
  float expK = 1.48;
  float eMin = exp(-2.0 * expK);
  float invE = 1.0 / (1.0 - eMin);

  if (uWind.z > 0.001) {
    float hA = 0.0;
    float hB = 0.0;
    vec2 warp = vec2(0.0);

    for (int i = 0; i < MAX_WAVES; i++) {
      vec4 wp = uWaveParams[i];
      float amp = wp.w;
      if (amp < 1e-4) continue;

      float lod = 1.0;
      if (i >= 4) {
        float kMag = length(wp.xy);
        float fadeEnd = clamp(150.0 / max(kMag, 0.2), 26.0, 175.0);
        lod = 1.0 - smoothstep(fadeEnd * 0.30, fadeEnd, dist);
        if (lod <= 0.002) continue;
      }

      vec2 p = xz + warp * (0.58 * big);
      float th0 = dot(wp.xy, p) - wp.z * t + getWavePhase(i);
      float th = th0 + skew * sin(th0);
      float dth_dth0 = 1.0 + skew * cos(th0);
      float st = sin(th);
      float ct = cos(th);

      float peak = st * 0.5 + 0.5;
      float p2 = peak * peak;
      float calmVal = (peak + sharpW * (p2 - peak)) * 2.0 - 1.0;
      float dCalm = 1.0 + sharpW * (2.0 * peak - 1.0);
      float expVal = p2 * peak * 2.05 - 0.82;
      float dExp = 3.075 * p2;
      float waveVal = mix(calmVal, expVal, big);
      float dWave = mix(dCalm, dExp, big);

      float effAmp = amp * lod * atten;
      float hi = effAmp * waveVal;
      vec2 sl = wp.xy * (effAmp * dWave * ct * dth_dth0);

      waveHeight += hi;
      slope += sl;

      if (i < 3) hA += hi;
      else if (i == 3 || i == 4) hB += hi;

      if (i < 2 && big > 0.005) {
        warp += wp.xy * (amp * dWave * ct * dth_dth0 * 1.45);
      }

      if (i < 4) {
        crestBreak += smoothstep(0.56, 0.96, peak) * effAmp * (0.62 + 0.58 * max(-ct, 0.0));
      }
    }

    if (colFocus > 0.001 && hA > 0.0 && hB > 0.0) {
      float hCol = colFocus * sqrt(hA * hB) * 0.92;
      waveHeight += hCol;
      collisionE = clamp(hCol / max(uOceanBounds.x * 0.25, 0.25), 0.0, 1.5);
    }

    // OceanBench v3.3 organic C2 quintic capillary ripples (ZERO triangles/lattices!)
    slope += evalLiquidMicroGrad(xz, uWind.xy, dist, uWind.z);
  }

  // Local PDE wake around fish (100% preserved!)
  vec2 wUv = (xz - uFishPos.xz) / uWaveWorldSize + 0.5;
  float wRad = length(wUv - vec2(0.5));
  if (wRad < 0.46) {
    float mask = smoothstep(0.46, 0.18, wRad);
    float rawE = texture(uWaveTex, wUv).b;
    float activeGate = smoothstep(0.02, 0.14, rawE) * mask;
    if (activeGate > 0.001) {
      float pe = 2.0 / 256.0;
      float p0 = (texture(uWaveTex, wUv).r - 0.5) * 2.0;
      float pR = (texture(uWaveTex, wUv + vec2(pe, 0.0)).r - 0.5) * 2.0;
      float pU = (texture(uWaveTex, wUv + vec2(0.0, pe)).r - 0.5) * 2.0;
      pdeEnergy = rawE * activeGate;
      slope += vec2(pR - p0, pU - p0) * 2.4 * activeGate;
    }
  }

  // Analytical Ring Buffer (Ricker Wavelet core + Expanding Ripples — 100% preserved!)
  if (uActiveSplashes > 0) {
    for (int i = 0; i < MAX_PULSES; i++) {
      vec4 ev = uSplashEvents[i];
      float energy = abs(ev.w);
      if (energy < 0.05) continue;
      float age = t - ev.z;
      if (age < 0.0 || age > 5.5) continue;

      vec2 rel = xz - ev.xy;
      float d2 = dot(rel, rel);
      float ringSpeed = 3.8 + energy * 1.45;
      float maxR = 2.6 + age * ringSpeed + 4.0;
      if (d2 > maxR * maxR) continue;

      float d = sqrt(d2);
      vec2 radDir = rel / max(d, 0.025);
      float eClamp = min(energy, 3.2);
      bool isPlunge = (ev.w < 0.0);

      if (age < 1.65) {
        float sigma = (0.62 + eClamp * 0.34) * (0.76 + age * 0.52);
        float u = d / sigma;
        float u2 = u * u;
        if (u2 < 7.2) {
          float expU = exp(-u2);
          float decay = exp(-age * 1.85);
          float phaseSign = isPlunge ? -1.0 : 0.78;
          float osc = cos(age * (6.8 - min(eClamp, 2.0) * 0.45));
          float A = phaseSign * (0.36 + eClamp * 0.38) * decay * osc;

          float rickerH = A * (1.0 - 2.0 * u2) * expU;
          float dRicker_dr = A * (-2.0 * u / sigma) * (3.0 - 2.0 * u2) * expU;

          float crownA = exp(-age * 2.5) * (0.28 + eClamp * 0.30);
          float duCrown = u - 0.95;
          float expCrown = exp(-duCrown * duCrown * 6.5);
          float dCrown_dr = crownA * (-13.0 * duCrown / sigma) * expCrown;

          waveHeight += rickerH + crownA * expCrown;
          slope += radDir * (dRicker_dr + dCrown_dr);

          float jetPeak = exp(-u2 * 4.2) * max(-osc * phaseSign, 0.0) * decay;
          splashFoam += (expCrown * decay * 0.48 + jetPeak * 0.72) * min(eClamp, 2.2);
          pdeEnergy += (expCrown * decay + jetPeak) * 0.48 * min(eClamp, 2.0);
        }
      }

      float ringR = 0.35 + age * ringSpeed;
      float ringDist = d - ringR;
      float sigmaRing2 = 0.72 + age * 0.70 + eClamp * 0.24;
      float env = exp(-(ringDist * ringDist) / sigmaRing2) * exp(-age * 0.58) * eClamp;
      if (env > 0.002) {
        float kRing = 3.1;
        float wPhase = ringDist * kRing - age * 5.4;
        slope += radDir * (-sin(wPhase) * kRing * env * 0.16);
        waveHeight += cos(wPhase) * env * 0.055;
        pdeEnergy += env * 0.36;
        splashFoam += max(cos(wPhase), 0.0) * env * 0.12 * exp(-age * 0.9);
      }
    }
  }

  float sLen = length(slope);
  if (sLen > 2.3) {
    slope *= (2.3 / sLen);
  }
  return normalize(vec3(-slope.x, 1.0, -slope.y));
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);
  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));

  vec3 col = vec3(0.0);
  gl_FragDepth = 1.0;
  vec4 volCloud = texture(uVolTex, vUv);

  float maxH = uOceanBounds.x + ((uDomainMode == 1) ? uOceanBounds.y : 0.0);
  bool use3D = (maxH > 0.015);

  bool hitWater = false;
  float hitT = 1600.0;
  vec3 hitP = vec3(0.0);

  if (!use3D) {
    if (rd.y < -0.0001) {
      hitT = min(uCamPos.y / max(-rd.y, 0.0005), 1600.0);
      hitP = uCamPos + rd * hitT;
      hitWater = true;
    }
  } else {
    float yTop = maxH + 0.08;
    float yBot = -(maxH + 0.08);

    float tStart = 0.0;
    float tEnd = -1.0;
    // Scale 3D march range cleanly with wave height so 4.8m swells look full & crisp!
    float hFactor = clamp(maxH * 0.35, 0.0, 1.5);
    float maxRange = (uDomainMode == 1) ? (110.0 + 48.0 * hFactor) : (165.0 + 55.0 * hFactor);

    if (rd.y < -0.0004) {
      tStart = (uCamPos.y > yTop) ? max(0.05, (yTop - uCamPos.y) / rd.y) : 0.05;
      tEnd   = min(maxRange, (yBot - uCamPos.y) / rd.y);
    } else if (uCamPos.y < yTop && rd.y < 0.22) {
      tStart = 0.05;
      tEnd   = (rd.y > 0.0004) ? min(95.0 + 35.0 * hFactor, (yTop - uCamPos.y) / rd.y) : (100.0 + 35.0 * hFactor);
    }

    if (tEnd > tStart) {
      int maxSteps = (uDomainMode == 1) ? MIRROR_STEPS : SKY_STEPS;
      float prevT = tStart;
      float jitter = hash21(gl_FragCoord.xy);
      float baseStep = max(0.32, (tEnd - tStart) / float(maxSteps * 2));
      float tc = tStart + baseStep * jitter;

      for (int i = 0; i < 20; i++) {
        if (i >= maxSteps || tc > tEnd) break;
        vec3 pc = uCamPos + rd * tc;
        float dAtt = 1.0 / (1.0 + tc * 0.0018 + tc * tc * 0.0000032);
        float wh = evalSurfaceHeight3D(pc.xz, dAtt);
        if (pc.y <= wh) {
          float lo = prevT;
          float hi = tc;
          for (int b = 0; b < BISECT_STEPS; b++) {
            float mid = 0.5 * (lo + hi);
            vec3 pm = uCamPos + rd * mid;
            float mAtt = 1.0 / (1.0 + mid * 0.0018 + mid * mid * 0.0000032);
            if (pm.y <= evalSurfaceHeight3D(pm.xz, mAtt)) hi = mid;
            else lo = mid;
          }
          hitT = hi;
          hitP = uCamPos + rd * hitT;
          hitWater = true;
          break;
        }
        prevT = tc;
        float gap = max(pc.y - wh, 0.0);
        float stepSz = max(0.38 + tc * 0.082, gap * 0.65);
        tc += stepSz;
      }
      if (!hitWater && rd.y < -0.0002) {
        hitT = min(uCamPos.y / max(-rd.y, 0.0005), 1600.0);
        hitP = uCamPos + rd * hitT;
        hitWater = true;
      }
    } else if (rd.y < -0.0002) {
      hitT = min(uCamPos.y / max(-rd.y, 0.0005), 1600.0);
      hitP = uCamPos + rd * hitT;
      hitWater = true;
    }
  }

  if (!hitWater) {
    col = sampleSkyMap(uSkyTex, rd);
    col = col * (1.0 - volCloud.a) + volCloud.rgb;
  } else {
    vec2 hitXZ = hitP.xz;
    float waveH = 0.0;
    float crestBreak = 0.0;
    float collisionE = 0.0;
    float splashFoam = 0.0;
    float pdeEnergy = 0.0;
    vec3 N = evalOceanNormalAndEffects(hitXZ, hitT, waveH, crestBreak, collisionE, splashFoam, pdeEnergy);
    vec3 V = -rd;
    if (dot(N, V) < 0.03) {
      N = normalize(N + V * (0.05 - dot(N, V)));
    }

    // 1. Sky Dome Mirror Reflection (100% synced with active cosmic/starlight sky!)
    vec3 R = reflect(rd, N);
    R.y = max(R.y, 0.002);
    vec3 reflectedSky = sampleSkyMap(uSkyTex, R);
    reflectedSky = reflectedSky * (1.0 - volCloud.a) + volCloud.rgb;
    vec3 zenithSky = sampleSkyMap(uSkyTex, vec3(0.0, 0.92, 0.25));
    float skyLuma = clamp(dot(zenithSky, vec3(0.299, 0.587, 0.114)), 0.06, 0.85);

    // 2. Schlick Fresnel: keeps iconic obsidian mirror on calm seas, physical ocean Fresnel on big waves!
    float NoV = clamp(dot(N, V), 0.0, 1.0);
    float big = uOceanBounds.z;
    float mirrorRefl = mix(0.84, 0.26, smoothstep(0.12, 1.15, uWind.z));
    float fCalm = mix(mirrorRefl, 1.0, pow(1.0 - NoV, 3.0));
    float fPhys = 0.02 + 0.98 * pow(1.0 - NoV, 5.0);
    float fresnel = clamp(mix(fCalm, max(fPhys, 0.14), big * 0.78), 0.0, 0.96);

    // 3. OceanBench v3.3 Beer-Lambert Water Body + Backlit Jewel-Emerald SSS Crests!
    float href = max(uOceanBounds.x * 0.48, 0.45);
    float hNorm = clamp(hitP.y / href, -1.2, 2.2);
    float slopeTilt = clamp(1.0 - max(N.y, 0.0), 0.0, 1.0);

    vec3 L = normalize(vec3(0.32, 0.76, 0.56));
    float NoL = clamp(dot(N, L), 0.0, 1.0);
    vec3 backDir = normalize(L + N * 0.45);
    float backScatter = pow(clamp(dot(V, -backDir), 0.0, 1.0), 2.8);

    // Deep Prussian/cosmic abyss -> rich oceanic cerulean wall -> glowing backlit emerald-turquoise crest!
    vec3 troughAbyss = vec3(0.002, 0.011, 0.032);
    vec3 waveWallCol = vec3(0.006, 0.056, 0.112);
    vec3 sssTurq     = vec3(0.014, 0.295, 0.325);
    vec3 sssLip      = vec3(0.048, 0.520, 0.485);

    float lightBoost = 0.86 + 0.65 * skyLuma;
    float windGate = smoothstep(0.14, 0.92, uWind.z);
    float thinness = clamp(
      smoothstep(0.16, 1.12, hNorm) * 0.78 + slopeTilt * 0.44 + collisionE * 0.38,
      0.0, 1.50
    );
    float sssFactor = clamp(thinness * (0.34 + 0.88 * backScatter + 0.28 * NoL) * windGate * lightBoost, 0.0, 1.35);

    vec3 waterBody = mix(troughAbyss, waveWallCol * lightBoost, smoothstep(-0.55, 0.68, hNorm) * (0.38 + 0.62 * NoL));
    waterBody += sssTurq * sssFactor * 0.90;
    float lipGlow = smoothstep(0.60, 1.32, hNorm) * (0.35 + 0.65 * slopeTilt) * big;
    waterBody = mix(waterBody, sssLip * lightBoost, clamp(lipGlow * 0.42, 0.0, 0.50));

    // Subtle cosmic tint absorption from active sky theme
    waterBody += zenithSky * (0.06 + 0.08 * slopeTilt) * windGate;

    // 4. Dual-Lobe Crisp Specular Glint (OceanBench v3.3 liquid sparkle!)
    vec3 H = normalize(L + V);
    float NoH = max(dot(N, H), 0.0);
    float specTight = pow(NoH, 320.0) * 2.6;
    float specBroad = pow(NoH, 36.0) * 0.14;
    vec3 specCol = mix(vec3(0.76, 0.88, 1.00), vec3(0.96, 0.98, 1.00), skyLuma);

    vec3 waveContour = vec3(0.016, 0.052, 0.088) * smoothstep(0.04, 0.36, slopeTilt)
                     * (0.20 + pdeEnergy * 0.44) * exp(-hitT * 0.0075);

    // 5. Iridescent Cosmic Oil Film (100% preserved!)
    vec3 oil = vec3(0.0);
    if (uOilStrength > 0.01 && (uWind.z > 0.01 || pdeEnergy > 0.01)) {
      float oilFlow = sin(hitXZ.x * 0.11 + uTime * 0.28 + cos(hitXZ.y * 0.09 - uTime * 0.22) * 1.8) * 0.5 + 0.5;
      vec3 globalOil = mix(vec3(0.010, 0.036, 0.048), vec3(0.032, 0.018, 0.052), oilFlow)
                     * smoothstep(0.01, 0.22, slopeTilt) * exp(-hitT * 0.0085) * uOilStrength * 0.42;
      oil = globalOil;
      vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
      float oRad = length(oUv - vec2(0.5));
      if (oRad < 0.46) {
        float oMask = smoothstep(0.46, 0.18, oRad);
        oil += texture(uOilTex, oUv).rgb * oMask * uOilStrength * 0.35;
      }
    }

    col = mix(waterBody, reflectedSky, fresnel) + waveContour + oil
        + specCol * (specTight + specBroad) * (0.22 + 0.78 * fresnel + splashFoam * 0.35);

    // 6. OceanBench v3.3 Multi-Scale Organic Lacy Foam with 3D Relief Shading (fast early-out!)
    float crestZone = smoothstep(0.52, 1.28, hNorm) * smoothstep(0.09, 0.40, slopeTilt);
    float foamTrigger = (crestBreak * 0.78 + crestZone * 1.35 + collisionE * 0.48) * smoothstep(0.38, 1.05, uWind.z);
    if (foamTrigger > 0.18 || splashFoam > 0.12) {
      vec2 foamSR = evalOrganicFoam(hitXZ, uWind.xy, slopeTilt, hitT);
      float fTex = foamSR.x;
      float fRel = foamSR.y;

      float energy = clamp(foamTrigger * 0.74, 0.0, 1.10);
      float foamField = fTex * 0.94 + energy * 0.66 - 0.94;
      float waveFoam = smoothstep(-0.02, 0.28, foamField);
      float impFoam  = smoothstep(0.14, 0.72, splashFoam) * (0.35 + 0.65 * fTex);
      float foamAmt  = clamp(max(waveFoam * 0.92, impFoam * 0.82), 0.0, 0.95) * exp(-hitT * 0.0055);

      if (foamAmt > 0.01) {
        float fShade = clamp(0.28 + 0.56 * NoL + (fRel - 0.5) * 0.82, 0.15, 1.15);
        vec3 fDark = mix(vec3(0.08, 0.16, 0.24), vec3(0.24, 0.42, 0.54), skyLuma);
        vec3 fLit  = mix(vec3(0.56, 0.72, 0.84), vec3(0.96, 0.98, 1.00), skyLuma);
        vec3 foamCol = mix(fDark, fLit, smoothstep(0.20, 0.90, fShade));
        col = mix(col, foamCol, smoothstep(0.05, 0.52, foamAmt) * 0.94);
      }
    }

    // 7. Seamless Atmospheric Horizon Mist matching Sky Dome 1:1
    float horizonFade = smoothstep(155.0, 560.0, hitT) * exp(-abs(rd.y) * 28.0);
    vec3 horizonSky = sampleSkyMap(uSkyTex, vec3(rd.x, 0.001, rd.z));
    col = mix(col, horizonSky, clamp(horizonFade * 0.90, 0.0, 0.96));

    vec4 clipWater = uViewProj * vec4(hitP, 1.0);
    gl_FragDepth = clamp((clipWater.z / max(clipWater.w, 0.001)) * 0.5 + 0.5, 0.0, 0.99999);
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
