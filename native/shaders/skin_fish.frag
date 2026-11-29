#version 330 core

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in float vOverlay;

uniform sampler2D uSkinTex;
uniform sampler2D uSkyTex;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uReflection;
uniform int uThemeMode;

out vec4 fragColor;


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
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * gyroidNoise(p);
    p = mat3(
      0.80, -0.48,  0.36,
      0.60,  0.64, -0.48,
      0.00,  0.60,  0.80
    ) * (p * 1.92) + vec3(1.7, -2.3, 1.1);
    a *= 0.48;
  }
  return v * 0.34 + 0.5;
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


void main() {
  if (uReflection > 0.5 && vWorldPos.y > 0.02) discard;

  vec4 tex = texture(uSkinTex, vUv);
  if (tex.a < 0.15) discard;

  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);

  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.2);

  vec3 R = reflect(-V, N);
  vec3 skyDir = normalize(vec3(-R.x, abs(R.y) + 0.04, -R.z));
  vec3 envRefl = sampleSkyMap(uSkyTex, skyDir) * 1.40;

  vec3 L1 = normalize(vec3(0.35, 0.88, 0.30));
  vec3 L2 = normalize(vec3(-0.40, -0.65, -0.50));
  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 52.0);

  vec3 skinLinear = pow(tex.rgb, vec3(2.15));
  vec3 litSkin = skinLinear * (0.38 + 0.72 * diff1 + 0.24 * diff2);
  vec3 silverRim = mix(vec3(0.55, 0.84, 1.00), vec3(0.86, 0.94, 1.00), smoothstep(-0.1, 0.65, N.y));
  vec3 col = mix(litSkin, litSkin * 0.56 + envRefl, 0.28 + 0.48 * fresnel);
  col += silverRim * fresnel * 0.44 + vec3(0.92, 0.97, 1.0) * spec * 0.76;

  float sub = smoothstep(0.25, -0.25, vWorldPos.y);
  if (sub > 0.01 && uReflection < 0.5) {
    float caust = smoothFbm3D(vec3(vWorldPos.xz * 1.25, uTime * 0.62));
    col += vec3(0.08, 0.38, 0.48) * smoothstep(0.52, 0.90, caust) * sub * (0.45 + 0.55 * max(N.y, 0.0));

    float fishOasis = 0.0;
    float bedY = seabedHeight(vWorldPos.xz, fishOasis);
    float bedProx = exp(-max(vWorldPos.y - bedY, 0.0) * 0.14);
    vec3 bounceCol = oasisBiolumField(vWorldPos.xz, fishOasis, uTime);
    float underLight = max(-N.y, 0.0) * 0.65 + fresnel * 0.75;
    col += bounceCol * underLight * bedProx * sub * 0.55;

    float dCam = length(vWorldPos - uCamPos);
    vec3 fogCol = vec3(0.0042, 0.0175, 0.036);
    col = mix(col, fogCol, clamp(dCam * 0.018, 0.0, 0.45) * sub);
  }

  float alpha = tex.a;
  if (uReflection > 0.5) {
    alpha *= 0.46 * exp(vWorldPos.y * 0.16);
    col *= vec3(0.76, 0.88, 1.0);
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha);
}
