#version 330 core
// TIER_DEFINE_INJECTED_HERE

#if defined(TIER_LOW)
  #define MAX_WAVES 5
  #define MAX_PULSES 6
#elif defined(TIER_HIGH)
  #define MAX_WAVES 8
  #define MAX_PULSES 12
#else
  #define MAX_WAVES 6
  #define MAX_PULSES 10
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
uniform sampler2D uSkyTex;
uniform sampler2D uVolTex;

uniform vec3 uFishPos;
uniform float uWaveWorldSize;
uniform float uWaterStrength;
uniform int uThemeMode;
uniform int uActiveSplashes;

uniform vec4 uWaveParams[8];
uniform vec4 uWavePhases[2];
uniform vec4 uWind;
uniform vec4 uOceanBounds;
uniform vec4 uSplashEvents[16];

float seabedHeight(vec2 xz, out float oasis) {
  float m1 = sin(xz.x * 0.052 + 0.4) * cos(xz.y * 0.048 - 0.3);
  float m2 = sin(xz.x * 0.030 - xz.y * 0.034 + 1.7) * 0.65;
  float m3 = cos(xz.x * 0.090 + xz.y * 0.075 - 0.8) * 0.22;
  float ridge = m1 * 0.52 + m2 * 0.40 + m3 * 0.18;
  oasis = smoothstep(0.08, 0.72, ridge * 0.5 + 0.5);
  float ripple = sin(xz.x * 0.42 + sin(xz.y * 0.26) * 1.5) * 0.22 * (0.35 + 0.65 * oasis);
  return mix(-26.0, -11.5, oasis) + ripple;
}

vec3 oasisBiolumField(vec2 xz, float oasis, float time) {
  if (oasis < 0.08) return vec3(0.0);
  float c1 = sin(xz.x * 0.22 + sin(xz.y * 0.17) * 1.6 + time * 0.35) * 0.5 + 0.5;
  float c2 = cos(xz.y * 0.25 - cos(xz.x * 0.19) * 1.5 - time * 0.28) * 0.5 + 0.5;
  float patchGlow = smoothstep(0.28, 0.88, c1 * 0.55 + c2 * 0.45);
  float pulse = 0.82 + 0.18 * sin(time * 1.3 + xz.x * 0.14 - xz.y * 0.11);

  vec3 cyanNeon   = vec3(0.06, 0.82, 0.96);
  vec3 violetNeon = vec3(0.56, 0.22, 0.98);
  vec3 magenta    = vec3(0.94, 0.24, 0.74);
  vec3 amberGold  = vec3(0.98, 0.56, 0.14);

  vec3 col = mix(cyanNeon, violetNeon, smoothstep(0.25, 0.75, c1));
  col = mix(col, magenta, smoothstep(0.60, 0.92, c2) * 0.55);
  col = mix(col, amberGold, smoothstep(0.76, 0.96, c1 * c2) * 0.45);
  return col * (0.28 + 0.72 * patchGlow) * smoothstep(0.08, 0.75, oasis) * pulse;
}

float gyroidNoise(vec3 p) {
  return dot(sin(p), cos(p.yzx));
}

float fastFbm3D(vec3 p) {
  float v = 0.58 * gyroidNoise(p);
  p = mat3(
    0.80, -0.48,  0.36,
    0.60,  0.64, -0.48,
    0.00,  0.60,  0.80
  ) * (p * 1.92) + vec3(1.7, -2.3, 1.1);
  v += 0.30 * gyroidNoise(p);
  return v * 0.38 + 0.5;
}

vec4 getBiomeWeights(vec2 worldXZ) {
  if (uThemeMode == 1) return vec4(1.0, 0.0, 0.0, 0.0);
  if (uThemeMode == 2) return vec4(0.0, 1.0, 0.0, 0.0);
  if (uThemeMode == 3) return vec4(0.0, 0.0, 1.0, 0.0);
  if (uThemeMode == 4) return vec4(0.0, 0.0, 0.0, 1.0);
  float t1 = sin(worldXZ.x * 0.004 + worldXZ.y * 0.003) * 0.5 + 0.5;
  float t2 = cos(worldXZ.x * 0.003 - worldXZ.y * 0.0045 + 1.1) * 0.5 + 0.5;
  vec4 w = vec4((1.0 - t1) * (1.0 - t2) + 0.25, t1 * (1.0 - t2) + 0.14, (1.0 - t1) * t2 + 0.12, t1 * t2 + 0.15);
  return w / (w.x + w.y + w.z + w.w);
}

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

// Analytical directional ocean ceiling normal (100% synced with v8.3 3D surface!)
vec3 evalCeilingWaterNormal(vec2 xz, float dist, out float pdeEnergy) {
  float t = uTime;
  float atten = 1.0 / (1.0 + dist * 0.004 + dist * dist * 0.000012);
  vec2 slope = vec2(0.0);
  pdeEnergy = 0.0;
  float steep = uWind.w;
  float big = uOceanBounds.z;
  float skew = 0.34 * steep;
  float sharpW = 0.85 * steep;

  if (uWind.z > 0.001) {
    vec2 warp = vec2(0.0);
    for (int i = 0; i < MAX_WAVES; i++) {
      vec4 wp = uWaveParams[i];
      float amp = wp.w;
      if (amp < 1e-4) continue;
      float lod = (i >= 4) ? (1.0 - smoothstep(18.0, 65.0, dist)) : 1.0;
      if (lod <= 0.005) continue;
      vec2 p = xz + warp * (0.58 * big);
      float th0 = dot(wp.xy, p) - wp.z * t + getWavePhase(i);
      float th = th0 + skew * sin(th0);
      float dth_dth0 = 1.0 + skew * cos(th0);
      float st = sin(th);
      float ct = cos(th);
      float peak = st * 0.5 + 0.5;
      float dCalm = 1.0 + sharpW * (2.0 * peak - 1.0);
      float dWave = mix(dCalm, 3.075 * peak * peak, big);
      slope += wp.xy * (amp * lod * atten * dWave * ct * dth_dth0);
      if (i < 2 && big > 0.005) {
        warp += wp.xy * (amp * dWave * ct * dth_dth0 * 1.45);
      }
    }
  }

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
      slope += vec2(pR - p0, pU - p0) * 2.2 * activeGate;
    }
  }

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
      float maxR = 2.4 + age * ringSpeed + 4.0;
      if (d2 > maxR * maxR) continue;

      float d = sqrt(d2);
      vec2 radDir = rel / max(d, 0.03);
      float eClamp = min(energy, 3.2);
      float ringR = 0.35 + age * ringSpeed;
      float ringDist = d - ringR;
      float env = exp(-(ringDist * ringDist) / (0.75 + age * 0.72 + eClamp * 0.25)) * exp(-age * 0.58) * eClamp;
      if (env > 0.002) {
        slope += radDir * (-sin(ringDist * 3.1 - age * 5.4) * env * 0.45);
        pdeEnergy += env * 0.38;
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
  vec4 biome = getBiomeWeights(uCamPos.xz);

  float depth = -uCamPos.y;
  vec3 abyssDeep    = vec3(0.0014, 0.0052, 0.014);
  vec3 abyssHorizon = vec3(0.0042, 0.0175, 0.036) * exp(-depth * 0.048);
  vec3 abyssUpper   = vec3(0.0085, 0.0320, 0.054) * exp(-depth * 0.040);

  vec3 baseWater = mix(abyssDeep, abyssHorizon, smoothstep(-0.65, 0.0, rd.y));
  baseWater = mix(baseWater, abyssUpper, smoothstep(0.0, 0.65, rd.y));
  vec3 col = baseWater;
  gl_FragDepth = 1.0;

  float ceilT = 1e6;
  if (rd.y > 0.002) {
    float t = depth / rd.y;
    ceilT = t;
    float ceilFade = smoothstep(0.0, 0.12, rd.y) * exp(-t * 0.022);
    if (ceilFade > 0.002) {
      vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 240.0);
      float pdeEnergy = 0.0;
      vec3 N = evalCeilingWaterNormal(hitXZ, t, pdeEnergy);
      vec3 Ndown = -N;

      vec3 refr = refract(rd, Ndown, 1.333);
      vec3 ceilCol;
      if (length(refr) > 0.01) {
        vec3 skyThrough = sampleSkyMap(uSkyTex, vec3(refr.x, max(refr.y, 0.01), refr.z));
        float cosTheta = clamp(dot(-rd, Ndown), 0.0, 1.0);
        float trans = smoothstep(0.0, 0.45, cosTheta);
        float causticRim = pow(1.0 - cosTheta, 2.8) * (0.30 + pdeEnergy * 0.85);
        ceilCol = mix(baseWater, skyThrough * vec3(0.76, 0.96, 1.06) + vec3(0.08, 0.34, 0.42) * causticRim, trans);
      } else {
        float waveSheen = clamp(1.0 - N.y, 0.0, 1.0);
        ceilCol = baseWater + vec3(0.05, 0.22, 0.32) * smoothstep(0.01, 0.22, waveSheen) * (0.65 + pdeEnergy * 1.4);
      }
      col = mix(baseWater, ceilCol, ceilFade);
    }
  }

  const float MAX_BED_Y = -10.8;
  const float MIN_BED_Y = -27.0;
  float tStart = -1.0;
  float tEnd   = -1.0;
  if (rd.y < -0.0005) {
    tStart = max(0.25, (MAX_BED_Y - uCamPos.y) / rd.y);
    tEnd   = min(92.0, (MIN_BED_Y - uCamPos.y) / rd.y);
  } else if (uCamPos.y < MAX_BED_Y) {
    tStart = 0.25;
    tEnd   = (rd.y > 0.0005) ? min(92.0, (MAX_BED_Y - uCamPos.y) / rd.y) : 92.0;
  }

  tEnd = min(tEnd, ceilT);
  if (tStart > 0.0 && tEnd > tStart) {
    float tHit = -1.0;
    float hitOasis = 0.0;
    float prevT = tStart;
    float span = tEnd - tStart;

    for (int i = 1; i <= 12; i++) {
      float frac = float(i) / 12.0;
      float tc = tStart + span * pow(frac, 1.45);
      vec3 pc = uCamPos + rd * tc;
      float oTmp = 0.0;
      float fh = seabedHeight(pc.xz, oTmp);
      if (pc.y <= fh) {
        float lo = prevT, hi = tc;
        for (int r = 0; r < 2; r++) {
          float mid = 0.5 * (lo + hi);
          vec3 pm = uCamPos + rd * mid;
          float fm = seabedHeight(pm.xz, oTmp);
          if (pm.y <= fm) hi = mid; else lo = mid;
        }
        tHit = hi;
        vec3 ph = uCamPos + rd * tHit;
        seabedHeight(ph.xz, hitOasis);
        break;
      }
      prevT = tc;
    }

    if (tHit > 0.0) {
      vec3 pHit = uCamPos + rd * tHit;
      vec2 fXZ = pHit.xz;
      float oDummy = 0.0;
      float h0 = seabedHeight(fXZ, oDummy);
      float hX = seabedHeight(fXZ + vec2(0.55, 0.0), oDummy) - h0;
      float hZ = seabedHeight(fXZ + vec2(0.0, 0.55), oDummy) - h0;
      vec3 Nfloor = normalize(vec3(-hX, 0.55, -hZ));

      vec3 Lmoon = normalize(vec3(0.24, 0.93, 0.26));
      float ndl = max(dot(Nfloor, Lmoon), 0.0) * 0.72 + 0.28;

      float sandRipple = sin(fXZ.x * 1.9 + sin(fXZ.y * 0.75) * 2.2) * 0.5 + 0.5;
      float grain = fastFbm3D(vec3(fXZ * 0.30, 0.3));
      float c1 = fastFbm3D(vec3(fXZ * 0.44 + vec2(uTime * 0.07, -uTime * 0.05), uTime * 0.32));
      float c2 = fastFbm3D(vec3(fXZ * 0.68 - vec2(uTime * 0.05, uTime * 0.08), -uTime * 0.26));
      float caustNet = pow(smoothstep(0.48, 0.90, c1 * c2 * 1.68), 2.1);

      vec3 abyssBed    = mix(vec3(0.005, 0.015, 0.030), vec3(0.014, 0.036, 0.058), grain);
      vec3 shallowSand = mix(vec3(0.10, 0.115, 0.098), vec3(0.20, 0.185, 0.140), sandRipple * 0.55 + grain * 0.45);
      vec3 bedCol = mix(abyssBed, shallowSand, smoothstep(0.20, 0.85, hitOasis)) * ndl;

      vec3 caustCol = mix(vec3(0.05, 0.30, 0.42), vec3(0.16, 0.42, 0.42), hitOasis);
      bedCol += caustCol * caustNet * (0.45 + 1.05 * hitOasis) * (0.80 + 0.35 * biome.x);

      if (hitOasis > 0.10) {
        vec3 oasisGlow = oasisBiolumField(fXZ, hitOasis, uTime);
        float sandFres = pow(1.0 - clamp(dot(Nfloor, -rd), 0.0, 1.0), 2.5);
        bedCol += oasisGlow * (0.16 + 0.28 * sandFres + 0.22 * sandRipple) * (0.45 + 0.55 * ndl);
        if (hitOasis > 0.24) {
          float bioDust = fastFbm3D(vec3(fXZ * 1.45, uTime * 0.10));
          float bioSpark = pow(smoothstep(0.60, 0.92, bioDust), 2.4) * smoothstep(0.24, 0.85, hitOasis);
          bedCol += oasisGlow * bioSpark * 0.75;
        }
      }

      float distAtten = exp(-tHit * (0.034 - 0.008 * hitOasis)) * smoothstep(92.0, 62.0, tHit);
      col = mix(baseWater, bedCol, clamp(distAtten, 0.0, 1.0));

      vec4 clipBed = uViewProj * vec4(pHit, 1.0);
      gl_FragDepth = clamp((clipBed.z / max(clipBed.w, 0.001)) * 0.5 + 0.5, 0.0, 0.99999);
    }
  }

  col += texture(uVolTex, vUv).rgb;

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
