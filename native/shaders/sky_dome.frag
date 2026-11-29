#version 330 core

in vec2 vUv;
out vec4 fragColor;

uniform float uTime;
uniform vec3 uCamPos;
uniform int uThemeMode;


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

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

vec3 rotateAxis(vec3 v, vec3 axis, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

vec3 starLayerClean(vec3 dir, float scale, float density, float brightness) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;

  vec3 rnd = hash33(id);
  float exists = step(1.0 - density, rnd.z);
  vec3 offset = (rnd - 0.5) * 0.34;
  float d = length(f - offset);

  float bound = smoothstep(0.28, 0.0, d);
  float coreSize = mix(0.032, 0.082, rnd.x * rnd.x);
  float core = smoothstep(coreSize, 0.0, d);
  float halo = bound * bound * bound * 0.24 * rnd.x;

  float twinkle = 0.80 + 0.20 * sin(uTime * (0.9 + rnd.y * 2.1) + rnd.x * 62.8318);
  vec3 col = mix(vec3(0.58, 0.78, 1.00), vec3(1.00, 0.80, 0.58), rnd.y);
  col = mix(col, vec3(0.92, 0.94, 1.00), 0.25);

  return col * (core * core + halo) * exists * twinkle * brightness;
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

vec3 sampleSky(vec3 rd, vec4 biome, float detail) {
  vec3 rawDir = normalize(rd);
  float elev = abs(rawDir.y);

  vec3 sky = vec3(0.0018, 0.0030, 0.0080);

  vec3 pole = normalize(vec3(0.24, 0.66, 0.71));
  float v1Sky = (uThemeMode == 5) ? 1.0 : 0.0;
  float spinTime = uTime * 0.036 * (1.0 - v1Sky);

  vec3 bhDir = normalize(vec3(
    0.48 * cos(uTime * 0.012) + 0.20,
    0.34 + 0.03 * sin(uTime * 0.010),
    0.76
  ));
  vec3 bhSampleDir = normalize(rawDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00025);
  float bhDot = dot(bhSampleDir, bhDir);
  vec3 lensedDir = rawDir;
  float bhShadow = 1.0;
  vec3 bhGlow = vec3(0.0);

  if (v1Sky < 0.5 && bhDot > 0.58) {
    vec3 bhRight = normalize(cross(vec3(0.0, 1.0, 0.0), bhDir));
    vec3 bhUp = cross(bhDir, bhRight);
    vec2 bp = vec2(dot(bhSampleDir, bhRight), dot(bhSampleDir, bhUp));
    float ca = 0.94, sa = -0.34;
    vec2 p = vec2(bp.x * ca - bp.y * sa, bp.x * sa + bp.y * ca);
    float r = length(p);
    float ehR = 0.038;
    float coneFade = smoothstep(0.58, 0.80, bhDot);

    float pull = (ehR * ehR * 1.55) / (r * r + 0.0007) * coneFade;
    vec2 defl = (r > 0.0005) ? (p / r) * min(pull, 0.24) : vec2(0.0);
    vec2 dW = vec2(defl.x * ca + defl.y * sa, -defl.x * sa + defl.y * ca);
    lensedDir = normalize(rawDir - bhRight * dW.x - bhUp * dW.y);

    bhShadow = smoothstep(ehR * 0.90, ehR * 1.15, r);
    float photon = exp(-pow((r - ehR * 1.08) / 0.0065, 2.0));

    vec2 dp = vec2(p.x, p.y * 4.2);
    float dr = length(dp);
    float diskMask = exp(-max(dr - ehR * 1.05, 0.0) * 11.5) * smoothstep(ehR * 0.86, ehR * 1.25, dr);
    float frontHalf = smoothstep(0.015, -0.024, p.y);

    float angVel = uTime * (0.24 + 0.030 / (dr + 0.05));
    float cSpin = cos(angVel), sSpin = sin(angVel);
    vec2 rotDp = vec2(dp.x * cSpin - dp.y * sSpin, dp.x * sSpin + dp.y * cSpin);
    float swirl = smoothFbm3D(vec3(rotDp * 15.0, uTime * 0.12));
    float diskFil = smoothstep(0.22, 0.86, swirl);

    float hSpin = uTime * 0.18;
    vec2 rotP = vec2(p.x * cos(hSpin) - p.y * sin(hSpin), p.x * sin(hSpin) + p.y * cos(hSpin));
    float archTex = smoothFbm3D(vec3(rotP * 13.0, -uTime * 0.10));
    float archBand = exp(-pow((r - ehR * 1.45) / 0.048, 2.0)) * smoothstep(ehR * 0.92, ehR * 1.18, r);
    float wideHalo = exp(-r * 6.5) * (0.35 + 0.65 * archTex);

    float doppler = 0.74 + 0.30 * smoothstep(-0.16, 0.16, -p.x);
    vec3 ringCol = vec3(0.88, 0.66, 0.44);
    vec3 midCol  = mix(vec3(0.76, 0.38, 0.18), vec3(0.18, 0.58, 0.78), biome.y * 0.45);
    vec3 outCol  = vec3(0.24, 0.12, 0.36);

    vec3 dCol = mix(outCol, midCol, exp(-dr * 6.5));
    dCol = mix(dCol, ringCol, exp(-max(dr - ehR, 0.0) * 18.0));

    float occ = diskMask * frontHalf * smoothstep(0.18, 0.55, diskFil + 0.28);
    bhShadow = mix(bhShadow, 1.0, clamp(occ * 0.86, 0.0, 1.0));

    bhGlow = (
      outCol * wideHalo * 0.38 * bhShadow +
      mix(outCol, midCol, archTex) * archBand * (0.24 + 0.60 * archTex) * bhShadow * 0.62 +
      dCol * diskMask * (0.30 + 0.75 * diskFil) * mix(bhShadow, 1.0, frontHalf) * 0.78 +
      ringCol * photon * 0.68
    ) * doppler * coneFade;
  }

  vec3 deepDir = rotateAxis(lensedDir, pole, spinTime);
  vec3 midDir  = normalize(deepDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00075);
  vec3 nearDir = normalize(deepDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00180);

  vec3 gAxis = normalize(vec3(-0.34, 0.70, 0.63));
  float gLat = dot(midDir, gAxis);
  float neb1 = smoothFbm3D(midDir * 3.8 + vec3(uTime * 0.015, -uTime * 0.010, 0.0));
  float neb2 = smoothFbm3D(midDir * 8.2 + vec3(neb1 * 1.4, -uTime * 0.018, neb1 * 0.9));

  float warpedLat = gLat + (neb1 - 0.5) * 0.38;
  float band = exp(-pow(warpedLat * 3.2, 2.0));
  float dustRift = smoothstep(0.46, 0.72, neb2) * exp(-pow(warpedLat * 5.8, 2.0));

  vec3 mwBase  = mix(vec3(0.12, 0.24, 0.54), vec3(0.08, 0.42, 0.56), biome.y * 0.7 + biome.x * 0.25)
               + vec3(0.30, 0.14, 0.52) * (biome.w * 0.7 + biome.z * 0.45);
  vec3 mwWarm  = vec3(0.56, 0.35, 0.20);
  vec3 milkyWay = mwBase * band * (0.20 + 0.58 * neb2) * 0.56
                + mwWarm * band * pow(neb2, 2.5) * (0.20 + 0.24 * biome.z);
  milkyWay *= (1.0 - dustRift * 0.85);
  sky += milkyWay;

  vec3 galDir = normalize(vec3(-0.68, 0.42, 0.60));
  float galDot = dot(midDir, galDir);
  if (v1Sky < 0.5 && galDot > 0.64) {
    float gCone = smoothstep(0.64, 0.86, galDot);
    vec3 gR = normalize(cross(vec3(0.0, 1.0, 0.0), galDir));
    vec3 gU = cross(galDir, gR);
    vec2 gp = vec2(dot(midDir, gR), dot(midDir, gU));
    vec2 gpT = vec2(gp.x * 0.86 - gp.y * 0.50, (gp.x * 0.50 + gp.y * 0.86) * 2.05);
    float gr = length(gpT);
    float ga = atan(gpT.y, gpT.x + 1e-5);
    float twist = ga * 2.0 - log(gr + 0.022) * 4.2 - uTime * 0.12;
    float arms = pow(0.5 + 0.5 * cos(twist), 1.9);
    float gs = uTime * 0.10;
    vec2 gpRot = vec2(gpT.x * cos(gs) - gpT.y * sin(gs), gpT.x * sin(gs) + gpT.y * cos(gs));
    float detailTex = smoothFbm3D(vec3(gpRot * 16.0, neb1 * 0.8));
    float env = exp(-gr * 10.5) * (0.48 + 0.52 * neb1);
    float nuc = exp(-gr * 26.0);
    vec3 armCol = mix(vec3(0.18, 0.46, 0.82), vec3(0.46, 0.24, 0.74), smoothstep(0.04, 0.24, gr));
    sky += (armCol * (0.25 + 0.75 * arms) * env * (0.35 + 0.75 * detailTex) * 0.68
          + vec3(0.80, 0.64, 0.46) * nuc * 0.56) * gCone;
  }

  vec3 stars = vec3(0.0);
  stars += starLayerClean(deepDir, 120.0, 0.24, 0.55 + band * 0.35);
  stars += starLayerClean(midDir + vec3(0.37, 0.19, 0.71), 72.0, 0.20, 0.85);
  if (detail > 0.5) {
    stars += starLayerClean(nearDir + vec3(0.61, 0.23, 0.47), 38.0, 0.12, 1.05);
  }
  stars *= (1.0 - dustRift * 0.45);
  sky += stars;

  sky = sky * bhShadow + bhGlow;

  if (v1Sky < 0.5 && elev > 0.010) {
    float domeDist = 1.0 / (elev + 0.18);
    vec2 aCoord = rawDir.xz * domeDist * 0.72 + uCamPos.xz * 0.0022;

    float flow1 = smoothFbm3D(vec3(aCoord * 1.15, uTime * 0.085));
    float flow2 = smoothFbm3D(vec3(aCoord * 2.35 + vec2(flow1 * 0.8, -uTime * 0.06), uTime * 0.055));

    float ribbonField = sin(aCoord.y * 2.1 + aCoord.x * 0.85 + flow1 * 3.8 + uTime * 0.14);
    float curtain = exp(-pow(ribbonField * 2.4, 2.0));

    float rayAngle = smoothFbm3D(vec3(aCoord * 4.8 - vec2(0.0, elev * 1.6), uTime * 0.11));
    float rays = smoothstep(0.28, 0.82, rayAngle * 0.65 + flow2 * 0.35);

    float vertProfile = smoothstep(0.0, 0.14, elev) * (1.0 - smoothstep(0.38, 0.88, elev));
    float colorGrad = smoothstep(0.08, 0.52, elev + (flow2 - 0.5) * 0.16);

    vec3 aurLow  = mix(vec3(0.06, 0.84, 0.60), vec3(0.14, 0.74, 0.92), biome.y * 0.55);
    vec3 aurHigh = mix(vec3(0.44, 0.18, 0.78), vec3(0.72, 0.24, 0.52), biome.y * 0.45 + biome.w * 0.35);
    vec3 aurCol  = mix(aurLow, aurHigh, colorGrad);

    vec3 aurora = aurCol * curtain * rays * vertProfile * 0.78;
    sky += aurora;
  }

  return sky;
}


void main() {
  float az = (vUv.x - 0.5) * 6.283185307;
  float elev = mix(-0.04, 1.5707963, vUv.y);
  float cE = cos(elev);
  vec3 rd = vec3(cos(az) * cE, sin(elev), sin(az) * cE);
  vec4 biome = getBiomeWeights(uCamPos.xz);
  vec3 sky = sampleSky(rd, biome, 1.0);
  fragColor = vec4(sky, 1.0);
}
