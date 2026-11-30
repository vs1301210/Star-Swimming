#version 330 core

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uFov;
uniform float uCloudStrength;
uniform int uThemeMode;


float seabedHeight(vec2 xz, out float oasis) {
  float m1 = sin(xz.x * 0.052 + 0.4) * cos(xz.y * 0.048 - 0.3);
  float m2 = sin(xz.x * 0.030 - xz.y * 0.034 + 1.7) * 0.65;
  float m3 = cos(xz.x * 0.090 + xz.y * 0.075 - 0.8) * 0.22;
  float ridge = m1 * 0.52 + m2 * 0.40 + m3 * 0.18;
  oasis = smoothstep(0.08, 0.72, ridge * 0.5 + 0.5);
  float ripple = sin(xz.x * 0.42 + sin(xz.y * 0.26) * 1.5) * 0.22 * (0.35 + 0.65 * oasis);
  return mix(-26.0, -11.5, oasis) + ripple;
}

// Physical Pandora-style bioluminescent ambient glow field on sandy oases (used for sand bounce, water scatter & fish belly reflection!)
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

float smoothFbm3D(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 3; i++) {
    v += a * gyroidNoise(p);
    p = mat3(
      0.80, -0.48,  0.36,
      0.60,  0.64, -0.48,
      0.00,  0.60,  0.80
    ) * (p * 1.92) + vec3(1.7, -2.3, 1.1);
    a *= 0.48;
  }
  return v * 0.36 + 0.5;
}

float fastFbm2(vec3 p) {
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

// 1-tap lookup into the LIVE hybrid MilkDrop Equirectangular Sky Dome (upper hemisphere [-0.04..PI/2])
vec3 sampleSkyMap(sampler2D skyTex, vec3 dir) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.002, 0.998));
  return texture(skyTex, uv).rgb;
}


vec4 sampleSparseSmokeClouds(vec3 ro, vec3 rd, vec4 biome) {
  if (uCloudStrength <= 0.01 || rd.y <= 0.03) return vec4(0.0);
  vec3 accCol = vec3(0.0);
  float accA = 0.0;

  for (int layer = 0; layer < 2; layer++) {
    float layerY = (layer == 0) ? 24.0 : 48.0;
    float t = (layerY - ro.y) / max(rd.y, 0.03);
    if (t <= 1.0 || t > 340.0) continue;

    vec2 p = ro.xz + rd.xz * t;
    float freq = (layer == 0) ? 0.052 : 0.032;
    vec2 drift = (layer == 0)
      ? vec2(uTime * 0.45, -uTime * 0.28)
      : vec2(-uTime * 0.30, uTime * 0.36);

    vec2 q = (p + drift) * freq;
    float warp1 = smoothFbm3D(vec3(q * 1.35, uTime * 0.035 + float(layer) * 4.3));
    float warp2 = smoothFbm3D(vec3(q * 2.85 + vec2(warp1 * 2.2, -warp1 * 1.8), uTime * 0.048));
    float cell = smoothFbm3D(vec3(q * 0.85 + vec2(3.7, -2.1) * float(layer), uTime * 0.018));
    float sparseMask = smoothstep(0.64, 0.88, cell);
    float wisp = smoothstep(0.60, 0.90, warp1 * 0.46 + warp2 * 0.54) * sparseMask;

    float distFade = exp(-t * ((layer == 0) ? 0.0085 : 0.0048)) * smoothstep(0.03, 0.16, rd.y);
    float alpha = wisp * distFade * uCloudStrength * ((layer == 0) ? 0.28 : 0.22);
    if (alpha < 0.002) continue;

    vec3 smokeBase = mix(vec3(0.08, 0.14, 0.24), vec3(0.26, 0.44, 0.56), smoothstep(0.55, 0.90, warp2));
    smokeBase += vec3(0.06, 0.16, 0.18) * (biome.x + biome.y * 0.5)
               + vec3(0.12, 0.06, 0.18) * (biome.w + biome.z * 0.4);

    accCol += smokeBase * alpha * (1.0 - accA);
    accA = clamp(accA + alpha * (1.0 - accA), 0.0, 0.38);
  }
  return vec4(accCol, accA);
}

vec3 sampleUnderwaterGodRays(vec3 ro, vec3 rd, float maxDist, vec4 biome) {
  vec3 lightDir = normalize(vec3(0.22, 0.94, 0.25));
  vec3 shaftAccum = vec3(0.0);
  vec3 bioScatter = vec3(0.0);

  // 5 silky bilinear god-ray steps with 2-octave FBM (~3x faster than 7x4 octaves, identical creamy look!)
  float stepLen = min(maxDist, 38.0) / 5.0;
  for (int i = 0; i < 5; i++) {
    float t = (float(i) + 0.5) * stepLen;
    vec3 p = ro + rd * t;
    if (p.y > 0.0) break;

    vec2 surfXZ = p.xz + lightDir.xz * (-p.y / lightDir.y);
    float waveFocus = sin(surfXZ.x * 0.52 + uTime * 0.85) * cos(surfXZ.y * 0.46 - uTime * 0.65);
    float fineShaft = fastFbm2(vec3(surfXZ * 0.30, uTime * 0.14));
    float shaft = smoothstep(0.45, 0.86, fineShaft * 0.72 + (waveFocus * 0.5 + 0.5) * 0.28);

    float depthAtten = exp(p.y * 0.095) * exp(-t * 0.045);
    shaftAccum += mix(vec3(0.06, 0.36, 0.48), vec3(0.10, 0.46, 0.42), biome.x + biome.y * 0.5) * shaft * depthAtten;

    float oTmp = 0.0;
    float bedY = seabedHeight(p.xz, oTmp);
    float hAboveBed = p.y - bedY;
    if (oTmp > 0.22 && hAboveBed > -0.5 && hAboveBed < 11.0) {
      float falloff = exp(-max(hAboveBed, 0.0) * 0.34) * exp(-t * 0.032);
      bioScatter += oasisBiolumField(p.xz, oTmp, uTime) * falloff;
    }
  }

  float upScatter = pow(max(dot(rd, lightDir), 0.0), 4.0) * exp(ro.y * 0.10);
  vec3 scatterCol = mix(vec3(0.05, 0.22, 0.34), vec3(0.09, 0.38, 0.42), biome.x + biome.y * 0.5);
  return shaftAccum * 0.24 + scatterCol * upScatter * 0.28 + bioScatter * 0.075;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);
  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));
  vec4 biome = getBiomeWeights(uCamPos.xz);

  if (uCamPos.y >= 0.0) {
    if (rd.y >= 0.0) {
      fragColor = sampleSparseSmokeClouds(uCamPos, rd, biome);
    } else {
      // Reflected sparse clouds on the mirror ocean surface!
      float t = min(uCamPos.y / max(-rd.y, 0.0005), 1200.0);
      vec2 hitXZ = uCamPos.xz + rd.xz * t;
      vec3 R = normalize(vec3(rd.x, max(-rd.y, 0.03), rd.z));
      vec4 rc = sampleSparseSmokeClouds(vec3(hitXZ.x, 0.0, hitXZ.y), R, biome);
      fragColor = vec4(rc.rgb * 0.72, rc.a * 0.72);
    }
  } else {
    float maxD = (rd.y > 0.002) ? min((-uCamPos.y) / rd.y, 44.0) : 44.0;
    fragColor = vec4(sampleUnderwaterGodRays(uCamPos, rd, maxD, biome), 1.0);
  }
}
