#version 330 core
// TIER_DEFINE_INJECTED_HERE

#if defined(TIER_LOW)
  #define MAX_WAVES 6
  #define MAX_PULSES 8
  #define MIRROR_STEPS 8
  #define SKY_STEPS 5
  #define BISECT_STEPS 2
  #define ENABLE_MICRO_WIND 0
#elif defined(TIER_HIGH)
  #define MAX_WAVES 8
  #define MAX_PULSES 16
  #define MIRROR_STEPS 16
  #define SKY_STEPS 8
  #define BISECT_STEPS 3
  #define ENABLE_MICRO_WIND 1
#else
  #define MAX_WAVES 8
  #define MAX_PULSES 12
  #define MIRROR_STEPS 12
  #define SKY_STEPS 6
  #define BISECT_STEPS 3
  #define ENABLE_MICRO_WIND 1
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
// uOceanBounds = vec4(maxWaveH, maxSplashH, 0, 0)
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
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float foamNoise2D(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float lacyFoamFbm(vec2 p) {
  float v = 0.62 * foamNoise2D(p);
  p = mat2(0.80, -0.60, 0.60, 0.80) * p * 2.20 + vec2(1.7, -2.3);
  v += 0.38 * foamNoise2D(p);
  return v;
}

// Evaluate ONE pre-filtered 3D Ricker Crater/Crown/Worthington Jet (ZERO 12-slot loop inside raymarch!)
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
// ULTRA-FAST 3D HEIGHTFIELD H(x, z, t) — ZERO pow()!
// - Water Mirror (uDomainMode == 1): 4 algebraic waves + at most 2 pre-filtered Hero Splashes!
// - High Sky     (uDomainMode == 2): 4 algebraic waves ONLY (0 splash tests per step!)
// ============================================================================
float evalSurfaceHeight3D(vec2 xz, float distAtten) {
  float t = uTime;
  float h = 0.0;
  float steep = uWind.w;
  float skew = 0.34 * steep;
  float sharpW = 0.85 * steep;

  if (uWind.z > 0.001) {
    for (int i = 0; i < 4; i++) {
      vec4 wp = uWaveParams[i];
      float th0 = dot(wp.xy, xz) - wp.z * t + getWavePhase(i);
      float th = th0 + skew * sin(th0);
      float peak = sin(th) * 0.5 + 0.5;
      // Fast algebraic trochoidal crest peaking (8x faster than pow() on Intel iGPU!)
      float shaped = peak + sharpW * (peak * peak - peak);
      h += wp.w * (shaped * 2.0 - 1.0);
    }
    h *= distAtten;
  }

  // Only evaluate 3D splash geometry in Water Mirror domain (low camera) on the 2 newest Hero Splashes!
  if (uDomainMode == 1 && uOceanBounds.y > 0.01) {
    h += evalOneHeroSplash3D(xz, uHeroSplash[0]);
    h += evalOneHeroSplash3D(xz, uHeroSplash[1]);
  }
  return h;
}

// ============================================================================
// HIGH-DEFINITION ANALYTICAL NORMAL AT THE EXACT 3D WATER HIT POINT (1x/pixel!)
// ============================================================================
vec3 evalOceanNormalAndEffects(
  vec2 xz, float dist,
  out float waveHeight,
  out float crestBreak,
  out float splashFoam,
  out float pdeEnergy
) {
  float t = uTime;
  float atten = 1.0 / (1.0 + dist * 0.0020 + dist * dist * 0.000004);
  vec2 slope = vec2(0.0);
  waveHeight = 0.0;
  crestBreak = 0.0;
  splashFoam = 0.0;
  pdeEnergy = 0.0;
  float steep = uWind.w;
  float skew = 0.34 * steep;
  float sharpW = 0.85 * steep;

  if (uWind.z > 0.001) {
    for (int i = 0; i < MAX_WAVES; i++) {
      vec4 wp = uWaveParams[i];
      float amp = wp.w;
      if (amp < 1e-4) continue;

      float lod = 1.0;
      if (i >= 4) {
        float kMag = length(wp.xy);
        float fadeEnd = clamp(145.0 / max(kMag, 0.2), 24.0, 160.0);
        lod = 1.0 - smoothstep(fadeEnd * 0.30, fadeEnd, dist);
        if (lod <= 0.002) continue;
      }

      float th0 = dot(wp.xy, xz) - wp.z * t + getWavePhase(i);
      float th = th0 + skew * sin(th0);
      float dth_dth0 = 1.0 + skew * cos(th0);
      float st = sin(th);
      float ct = cos(th);

      float peak = st * 0.5 + 0.5;
      float shaped = peak + sharpW * (peak * peak - peak);
      float dSharp_dSt = 1.0 + sharpW * (2.0 * peak - 1.0);

      float effAmp = amp * lod * atten;
      waveHeight += effAmp * (shaped * 2.0 - 1.0);
      slope += wp.xy * (effAmp * dSharp_dSt * ct * dth_dth0);

      if (i < 4) {
        crestBreak += smoothstep(0.58, 0.96, peak) * effAmp * (0.65 + 0.55 * max(-ct, 0.0));
      }
    }

    #if ENABLE_MICRO_WIND
    if (dist < 85.0 && uWind.z > 0.04) {
      float nearFade = (1.0 - smoothstep(14.0, 85.0, dist)) * min(uWind.z, 1.0);
      vec2 wDir = uWind.xy;
      vec2 wPerp = vec2(-wDir.y, wDir.x);
      vec2 wP = xz + vec2(sin(xz.y * 0.45 + t * 0.9), cos(xz.x * 0.42 - t * 0.8)) * 0.65;
      float a1 = dot(wP, wDir * 1.45 + wPerp * 0.68) - t * (2.6 + uWind.z * 2.1);
      float a2 = dot(wP, wDir * 2.65 - wPerp * 1.35) - t * (3.7 + uWind.z * 2.5);
      float a3 = dot(wP, wDir * 4.80 + wPerp * 2.20) - t * (5.1 + uWind.z * 3.0);
      slope += (wDir * 1.45 + wPerp * 0.68) * (cos(a1) * 0.042 * nearFade);
      slope += (wDir * 2.65 - wPerp * 1.35) * (cos(a2) * 0.028 * nearFade);
      slope += (wDir * 4.80 + wPerp * 2.20) * (cos(a3) * 0.015 * nearFade);
    }
    #endif
  }

  // Local PDE wake around fish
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

  // Analytical Ring Buffer (Ricker Wavelet core + Expanding Ripples — runs ONCE per hit pixel!)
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

  // Domain-specific height bound: High Sky ignores tiny splash height in raymarch!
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
    float yTop = maxH + 0.05;
    float yBot = -(maxH + 0.05);

    float tStart = 0.0;
    float tEnd = -1.0;
    // Domain-specific max 3D march range: tighter in Water Mirror so grazing rays NEVER stall!
    float maxRange = (uDomainMode == 1) ? 105.0 : 155.0;

    if (rd.y < -0.0004) {
      tStart = (uCamPos.y > yTop) ? max(0.05, (yTop - uCamPos.y) / rd.y) : 0.05;
      tEnd   = min(maxRange, (yBot - uCamPos.y) / rd.y);
    } else if (uCamPos.y < yTop && rd.y < 0.14) {
      tStart = 0.05;
      tEnd   = (rd.y > 0.0004) ? min(75.0, (yTop - uCamPos.y) / rd.y) : 85.0;
    }

    if (tEnd > tStart) {
      int maxSteps = (uDomainMode == 1) ? MIRROR_STEPS : SKY_STEPS;
      float prevT = tStart;
      float jitter = hash21(gl_FragCoord.xy);
      float baseStep = max(0.34, (tEnd - tStart) / float(maxSteps * 2));
      float tc = tStart + baseStep * jitter;

      for (int i = 0; i < 16; i++) {
        if (i >= maxSteps || tc > tEnd) break;
        vec3 pc = uCamPos + rd * tc;
        float dAtt = 1.0 / (1.0 + tc * 0.0020 + tc * tc * 0.000004);
        float wh = evalSurfaceHeight3D(pc.xz, dAtt);
        if (pc.y <= wh) {
          float lo = prevT;
          float hi = tc;
          for (int b = 0; b < BISECT_STEPS; b++) {
            float mid = 0.5 * (lo + hi);
            vec3 pm = uCamPos + rd * mid;
            float mAtt = 1.0 / (1.0 + mid * 0.0020 + mid * mid * 0.000004);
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
        // Smart distance-aware stride: crisp near camera/splashes, fast leap across clear troughs!
        float stepSz = max(0.40 + tc * 0.085, gap * 0.68);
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
    float splashFoam = 0.0;
    float pdeEnergy = 0.0;
    vec3 N = evalOceanNormalAndEffects(hitXZ, hitT, waveH, crestBreak, splashFoam, pdeEnergy);

    vec3 R = reflect(rd, N);
    R.y = max(R.y, 0.0002);
    vec3 reflectedSky = sampleSkyMap(uSkyTex, R);
    reflectedSky = reflectedSky * (1.0 - volCloud.a) + volCloud.rgb;

    float NoV = clamp(dot(N, -rd), 0.0, 1.0);
    float baseRefl = mix(0.84, 0.34, smoothstep(0.15, 0.90, uWind.z));
    float fresnel = mix(baseRefl, 1.0, pow(1.0 - NoV, 2.8));

    float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
    float crestHeightMask = smoothstep(0.16, 0.72, hitP.y);
    float sssBack = pow(clamp(dot(N, normalize(vec3(uWind.x * 0.5, 0.45, uWind.y * 0.5))), 0.0, 1.0), 1.6);
    float sssMask = crestHeightMask * (0.45 + 0.55 * sssBack) * smoothstep(0.20, 0.95, uWind.z);

    vec3 troughAbyss = vec3(0.002, 0.007, 0.018);
    vec3 waveWallCol = vec3(0.006, 0.036, 0.062);
    vec3 sssEmerald  = vec3(0.022, 0.185, 0.205);
    vec3 waterBody = mix(troughAbyss, waveWallCol, smoothstep(-0.20, 0.50, hitP.y));
    waterBody += sssEmerald * sssMask * (0.80 + 0.65 * slopeTilt);

    vec3 Lmoon = normalize(vec3(0.28, 0.88, 0.36));
    float spec = pow(max(dot(reflect(-Lmoon, N), -rd), 0.0), 64.0);
    vec3 waveContour = vec3(0.02, 0.06, 0.10) * smoothstep(0.03, 0.34, slopeTilt) * (0.25 + pdeEnergy * 0.42) * exp(-hitT * 0.0085);

    // Fine wind-torn granular whitecap foam ONLY on sharp breaking wave crests & steep splash rims
    float foamMask = 0.0;
    float crestZone = smoothstep(0.42, 0.92, hitP.y) * smoothstep(0.10, 0.42, slopeTilt);
    float foamTrigger = (crestBreak * 1.15 + crestZone * 1.95) * smoothstep(0.32, 0.96, uWind.z);
    if (foamTrigger > 0.28 || splashFoam > 0.14) {
      vec2 foamUv = hitXZ * 2.10 - uWind.xy * (uTime * 0.45);
      float fMed  = lacyFoamFbm(foamUv);
      float fFine = foamNoise2D(hitXZ * 6.80 - uWind.xy * (uTime * 0.60));
      float lace = smoothstep(0.42, 0.78, fMed * 0.60 + fFine * 0.40);
      float waveFoam = smoothstep(0.32, 0.78, foamTrigger + (fMed - 0.5) * 0.42) * lace;
      float impFoam  = smoothstep(0.16, 0.72, splashFoam) * (0.35 + 0.65 * lace);
      foamMask = clamp(max(waveFoam * 0.92, impFoam * 0.78), 0.0, 0.92) * exp(-hitT * 0.008);
    }

    vec3 oil = vec3(0.0);
    if (uOilStrength > 0.01 && (uWind.z > 0.01 || pdeEnergy > 0.01)) {
      float oilFlow = sin(hitXZ.x * 0.11 + uTime * 0.28 + cos(hitXZ.y * 0.09 - uTime * 0.22) * 1.8) * 0.5 + 0.5;
      vec3 globalOil = mix(vec3(0.010, 0.036, 0.048), vec3(0.032, 0.018, 0.052), oilFlow)
                     * smoothstep(0.01, 0.22, slopeTilt) * exp(-hitT * 0.009) * uOilStrength * 0.45;
      oil = globalOil;
      vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
      float oRad = length(oUv - vec2(0.5));
      if (oRad < 0.46) {
        float oMask = smoothstep(0.46, 0.18, oRad);
        oil += texture(uOilTex, oUv).rgb * oMask * uOilStrength * 0.35;
      }
    }

    col = mix(waterBody, reflectedSky, fresnel) + waveContour + oil
        + vec3(0.88, 0.96, 1.00) * spec * (0.20 + crestHeightMask * 0.38 + splashFoam * 0.44);

    vec3 foamCol = mix(vec3(0.36, 0.54, 0.66), vec3(0.86, 0.93, 0.98), clamp(N.y * 0.55 + spec * 0.9, 0.0, 1.0));
    col = mix(col, foamCol, foamMask);

    float horizonFade = smoothstep(140.0, 520.0, hitT) * exp(-abs(rd.y) * 32.0);
    vec3 horizonSky = sampleSkyMap(uSkyTex, vec3(rd.x, 0.0005, rd.z));
    col = mix(col, horizonSky, horizonFade * 0.85);

    vec4 clipWater = uViewProj * vec4(hitP, 1.0);
    gl_FragDepth = clamp((clipWater.z / max(clipWater.w, 0.001)) * 0.5 + 0.5, 0.0, 0.99999);
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
