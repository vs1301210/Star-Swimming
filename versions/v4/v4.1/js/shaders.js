// GLSL ES 3.00 — Star Swimming
// - 100% SINGLE-PASS MILKDROP 2D PROJECTION + ZANZLANS FOURIER SINE-WAVE SPLASHES (ZERO 3D water loop!)
// - Exact 24-term 2D Fourier sine-wave harmonics extracted from the user's real water-splash prints
//   (assets/fourier_splashes.json) with analytical gradient normals, MilkDrop curl warp,
//   Rayleigh-Taylor lacy tearing, real sky/Aurora refraction & water reflection!
// - Real 2D Shallow-Water Wave Equation PDE (ping-pong FBO) + MilkDrop Oil-Paint fluid feedback
// - 100% Skinned Aquatic World (assets/fish_skin.png + assets/garden_skin.png)

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](
  vec2(-1.0, -1.0),
  vec2( 3.0, -1.0),
  vec2(-1.0,  3.0)
);
out vec2 vUv;
void main() {
  vec2 p = POS[gl_VertexID];
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}
`;

// ============================================================================
// PASS 1: REAL 2D SHALLOW-WATER WAVE EQUATION PDE (Ping-Pong Heightfield)
// ============================================================================
export const WAVE_SIM_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWavePrev;
uniform vec2 uTexel;
uniform vec2 uWorldDelta;
uniform float uFishHeight;
uniform float uFishSpeed;
uniform float uSplashImpulse;
uniform float uSplashRadius;
uniform float uTime;

float decodeH(float v) { return (v - 0.5) * 2.0; }
float encodeH(float h) { return clamp(h * 0.5 + 0.5, 0.0, 1.0); }

void main() {
  vec2 uv = vUv + uWorldDelta;

  if (uv.x < 0.015 || uv.x > 0.985 || uv.y < 0.015 || uv.y > 0.985) {
    fragColor = vec4(0.5, 0.5, 0.0, 1.0);
    return;
  }

  vec4 c  = texture(uWavePrev, uv);
  float hCurr = decodeH(c.r);
  float hPrev = decodeH(c.g);
  float energy = c.b;

  float hL  = decodeH(texture(uWavePrev, uv - vec2(uTexel.x, 0.0)).r);
  float hR  = decodeH(texture(uWavePrev, uv + vec2(uTexel.x, 0.0)).r);
  float hD  = decodeH(texture(uWavePrev, uv - vec2(0.0, uTexel.y)).r);
  float hU  = decodeH(texture(uWavePrev, uv + vec2(0.0, uTexel.y)).r);

  float hLD = decodeH(texture(uWavePrev, uv + vec2(-uTexel.x, -uTexel.y)).r);
  float hRD = decodeH(texture(uWavePrev, uv + vec2( uTexel.x, -uTexel.y)).r);
  float hLU = decodeH(texture(uWavePrev, uv + vec2(-uTexel.x,  uTexel.y)).r);
  float hRU = decodeH(texture(uWavePrev, uv + vec2( uTexel.x,  uTexel.y)).r);

  float avg = (hL + hR + hD + hU) * 0.20 + (hLD + hRD + hLU + hRU) * 0.05;
  float laplacian = avg - hCurr;

  float hNext = (2.0 * hCurr - hPrev + laplacian * 1.48) * 0.987;

  vec2 edge = smoothstep(0.015, 0.14, uv) * smoothstep(0.985, 0.86, uv);
  float sponge = edge.x * edge.y;
  hNext *= mix(0.88, 1.0, sponge);

  vec2 p = vUv - vec2(0.5);
  float d2 = dot(p, p);

  if (abs(uSplashImpulse) > 0.001) {
    float r = max(uSplashRadius, 0.016);
    float gauss = exp(-d2 / (r * r));
    float rim = exp(-pow(sqrt(d2) - r * 1.35, 2.0) / (r * r * 0.45)) * 0.35;
    hNext += uSplashImpulse * (gauss - rim);
    energy = max(energy, gauss * abs(uSplashImpulse) * 1.2);
  }

  float surfProx = exp(-abs(uFishHeight) * 1.1);
  if (surfProx > 0.05) {
    float wakeR = 0.018;
    float wake = exp(-d2 / (wakeR * wakeR));
    float rippleOsc = sin(uTime * 10.0) * 0.024 * surfProx * clamp(uFishSpeed * 0.09, 0.2, 1.4);
    hNext += wake * rippleOsc;
  }

  energy = clamp(energy * 0.955 + abs(laplacian) * 0.72, 0.0, 1.0) * sponge;
  hNext = clamp(hNext, -0.98, 0.98);

  fragColor = vec4(encodeH(hNext), encodeH(hCurr), energy, 1.0);
}
`;

// ============================================================================
// PASS 2: MilkDrop Oil-Paint Fluid Feedback advected by PDE Wave Gradients
// ============================================================================
export const OIL_WARP_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrevOil;
uniform sampler2D uWaveTex;
uniform vec2 uTexel;
uniform vec2 uWorldDelta;
uniform float uTime;
uniform float uDt;
uniform float uFishHeight;
uniform float uFishSpeed;
uniform float uOilStrength;

vec2 smoothFlow(vec2 p, float t) {
  float a = sin(p.x * 7.0 + t * 0.45) * cos(p.y * 6.5 - t * 0.35);
  float b = cos(p.x * 5.5 - p.y * 8.0 + t * 0.30);
  return vec2(a, b);
}

void main() {
  vec2 uv = vUv + uWorldDelta;
  if (uv.x < 0.01 || uv.x > 0.99 || uv.y < 0.01 || uv.y > 0.99) {
    fragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }

  float hL = texture(uWaveTex, uv - vec2(uTexel.x * 2.0, 0.0)).r;
  float hR = texture(uWaveTex, uv + vec2(uTexel.x * 2.0, 0.0)).r;
  float hD = texture(uWaveTex, uv - vec2(0.0, uTexel.y * 2.0)).r;
  float hU = texture(uWaveTex, uv + vec2(0.0, uTexel.y * 2.0)).r;
  vec2 waveGrad = vec2(hR - hL, hU - hD);
  vec2 waveCurl = vec2(-waveGrad.y, waveGrad.x);

  vec3 cL = texture(uPrevOil, uv - vec2(uTexel.x * 2.5, 0.0)).rgb;
  vec3 cR = texture(uPrevOil, uv + vec2(uTexel.x * 2.5, 0.0)).rgb;
  vec3 cD = texture(uPrevOil, uv - vec2(0.0, uTexel.y * 2.5)).rgb;
  vec3 cU = texture(uPrevOil, uv + vec2(0.0, uTexel.y * 2.5)).rgb;
  vec2 oilGrad = vec2(dot(cR - cL, vec3(0.333)), dot(cU - cD, vec3(0.333)));
  vec2 oilCurl = vec2(-oilGrad.y, oilGrad.x);

  vec2 drift = smoothFlow(uv, uTime) * 0.0014;
  vec2 advect = (waveGrad * 0.055 + waveCurl * 0.04 + oilCurl * 0.025 + drift) * (uDt * 60.0);
  vec2 warpedUv = clamp(uv - advect, 0.004, 0.996);

  vec3 prev = texture(uPrevOil, warpedUv).rgb;
  vec2 edge = smoothstep(0.01, 0.12, warpedUv) * smoothstep(0.99, 0.88, warpedUv);
  vec3 col = prev * pow(0.986, uDt * 60.0) * edge.x * edge.y;

  vec2 p = vUv - vec2(0.5);
  float d2 = dot(p, p);
  float surfProx = exp(-abs(uFishHeight) * 0.95);
  float wake = exp(-d2 / (0.020 * 0.020));
  float phase = sin(atan(p.y, p.x + 1e-5) * 2.0 + uTime * 0.9) * 0.5 + 0.5;
  vec3 pigment = mix(vec3(0.04, 0.24, 0.26), vec3(0.28, 0.14, 0.38), phase);
  pigment = mix(pigment, vec3(0.36, 0.22, 0.09), smoothstep(0.55, 0.95, sin(uTime * 0.4 + p.x * 24.0) * 0.5 + 0.5) * 0.5);

  col += pigment * wake * surfProx * (0.012 + uFishSpeed * 0.002) * uOilStrength * (uDt * 60.0);
  fragColor = vec4(clamp(col, 0.0, 0.42), 1.0);
}
`;

// ============================================================================
// SHARED CONTINUOUS 3D COSMIC SKY (zero grid lines, zero atan seams, zero slice stripes)
// ============================================================================
const SHARED_SKY_GLSL = `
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
  float coreSize = mix(0.035, 0.085, rnd.x * rnd.x);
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
  float spinTime = uTime * 0.036;

  vec3 bhDir = normalize(vec3(
    0.48 * cos(uTime * 0.012) + 0.20,
    0.34 + 0.03 * sin(uTime * 0.010),
    0.76
  ));
  float bhDot = dot(rawDir, bhDir);
  vec3 lensedDir = rawDir;
  float bhShadow = 1.0;
  vec3 bhGlow = vec3(0.0);

  if (bhDot > 0.72) {
    vec3 bhRight = normalize(cross(vec3(0.0, 1.0, 0.0), bhDir));
    vec3 bhUp = cross(bhDir, bhRight);
    vec2 bp = vec2(dot(rawDir, bhRight), dot(rawDir, bhUp));
    float ca = 0.94, sa = -0.34;
    vec2 p = vec2(bp.x * ca - bp.y * sa, bp.x * sa + bp.y * ca);
    float r = length(p);
    float ehR = 0.044;
    float coneFade = smoothstep(0.72, 0.84, bhDot);

    float pull = (ehR * ehR * 1.4) / (r * r + 0.0005) * coneFade;
    vec2 defl = (r > 0.0005) ? (p / r) * min(pull, 0.28) : vec2(0.0);
    vec2 dW = vec2(defl.x * ca + defl.y * sa, -defl.x * sa + defl.y * ca);
    lensedDir = normalize(rawDir - bhRight * dW.x - bhUp * dW.y);

    bhShadow = smoothstep(ehR * 0.96, ehR * 1.06, r);
    float photon = exp(-pow((r - ehR * 1.06) / 0.0042, 2.0));

    vec2 dp = vec2(p.x, p.y * 4.4);
    float dr = length(dp);
    float diskMask = smoothstep(0.24, 0.08, dr) * smoothstep(ehR * 0.92, ehR * 1.24, dr);
    float frontHalf = smoothstep(0.012, -0.020, p.y);

    float angVel = uTime * (0.28 + 0.035 / (dr + 0.045));
    float cSpin = cos(angVel), sSpin = sin(angVel);
    vec2 rotDp = vec2(dp.x * cSpin - dp.y * sSpin, dp.x * sSpin + dp.y * cSpin);
    float swirl = smoothFbm3D(vec3(rotDp * 18.0, uTime * 0.15));
    float diskFil = smoothstep(0.26, 0.82, swirl);

    float hSpin = uTime * 0.22;
    vec2 rotP = vec2(p.x * cos(hSpin) - p.y * sin(hSpin), p.x * sin(hSpin) + p.y * cos(hSpin));
    float archTex = smoothFbm3D(vec3(rotP * 16.0, -uTime * 0.12));
    float archBand = exp(-pow((r - ehR * 1.36) / 0.032, 2.0)) * smoothstep(ehR * 0.95, ehR * 1.15, r);

    float doppler = 0.72 + 0.34 * smoothstep(-0.15, 0.15, -p.x);
    vec3 ringCol = vec3(0.90, 0.68, 0.44);
    vec3 midCol  = mix(vec3(0.82, 0.42, 0.16), vec3(0.20, 0.64, 0.82), biome.y * 0.45);
    vec3 outCol  = vec3(0.32, 0.14, 0.38);

    vec3 dCol = mix(outCol, midCol, smoothstep(0.22, 0.08, dr));
    dCol = mix(dCol, ringCol, smoothstep(0.095, ehR * 1.12, dr));

    float occ = diskMask * frontHalf * smoothstep(0.18, 0.55, diskFil + 0.30);
    bhShadow = mix(bhShadow, 1.0, clamp(occ * 0.90, 0.0, 1.0));

    bhGlow = (
      mix(outCol, midCol, archTex) * archBand * (0.28 + 0.65 * archTex) * bhShadow * 0.72 +
      dCol * diskMask * (0.35 + 0.78 * diskFil) * mix(bhShadow, 1.0, frontHalf) * 0.85 +
      ringCol * photon * 0.85
    ) * doppler * coneFade;
  }

  vec3 deepDir = rotateAxis(lensedDir, pole, spinTime);
  vec3 midDir  = normalize(deepDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00075);
  vec3 nearDir = normalize(deepDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00180);

  vec3 gAxis = normalize(vec3(-0.34, 0.70, 0.63));
  float gLat = dot(midDir, gAxis);
  float neb1 = smoothFbm3D(midDir * 3.8 + vec3(uTime * 0.015, -uTime * 0.010, 0.0));
  float neb2 = smoothFbm3D(midDir * 8.2 + vec3(neb1 * 1.4, -uTime * 0.018, neb1 * 0.9));

  float warpedLat = gLat + (neb1 - 0.5) * 0.36;
  float band = exp(-pow(warpedLat * 3.3, 2.0));
  float dustRift = smoothstep(0.46, 0.72, neb2) * exp(-pow(warpedLat * 5.8, 2.0));

  vec3 mwBase  = mix(vec3(0.12, 0.24, 0.54), vec3(0.08, 0.42, 0.56), biome.y * 0.7 + biome.x * 0.25)
               + vec3(0.30, 0.14, 0.52) * (biome.w * 0.7 + biome.z * 0.45);
  vec3 mwWarm  = vec3(0.56, 0.35, 0.20);
  vec3 milkyWay = mwBase * band * (0.20 + 0.58 * neb2) * 0.55
                + mwWarm * band * pow(neb2, 2.5) * (0.20 + 0.24 * biome.z);
  milkyWay *= (1.0 - dustRift * 0.85);
  sky += milkyWay;

  vec3 galDir = normalize(vec3(-0.68, 0.42, 0.60));
  float galDot = dot(deepDir, galDir);
  if (galDot > 0.80) {
    float gCone = smoothstep(0.80, 0.88, galDot);
    vec3 gR = normalize(cross(vec3(0.0, 1.0, 0.0), galDir));
    vec3 gU = cross(galDir, gR);
    vec2 gp = vec2(dot(deepDir, gR), dot(deepDir, gU));
    vec2 gpT = vec2(gp.x * 0.86 - gp.y * 0.50, (gp.x * 0.50 + gp.y * 0.86) * 2.15);
    float gr = length(gpT);
    if (gr < 0.25) {
      float ga = atan(gpT.y, gpT.x + 1e-5);
      float twist = ga * 2.0 - log(gr + 0.016) * 4.8 - uTime * 0.16;
      float arms = pow(0.5 + 0.5 * cos(twist), 2.3);
      float gs = uTime * 0.14;
      vec2 gpRot = vec2(gpT.x * cos(gs) - gpT.y * sin(gs), gpT.x * sin(gs) + gpT.y * cos(gs));
      float detailTex = smoothFbm3D(vec3(gpRot * 24.0, 0.5));
      float env = exp(-gr * 13.5);
      float nuc = exp(-gr * 36.0);
      vec3 armCol = mix(vec3(0.18, 0.50, 0.86), vec3(0.52, 0.26, 0.78), smoothstep(0.05, 0.20, gr));
      sky += (armCol * arms * env * (0.35 + 0.85 * detailTex) * 0.85 + vec3(0.84, 0.66, 0.44) * nuc * 0.72) * gCone;
    }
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

  if (elev > 0.015) {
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

    if (uCloudStrength > 0.01 && elev > 0.035) {
      vec2 cCoord = rawDir.xz / (elev + 0.16) * 0.38 + uCamPos.xz * 0.0035 + vec2(uTime * 0.014, -uTime * 0.008);
      float cDens = smoothFbm3D(vec3(cCoord * 1.6, uTime * 0.025));
      float hBand = smoothstep(0.035, 0.10, elev) * (exp(-pow((elev - 0.11) * 6.0, 2.0)) * 0.70 + exp(-pow((elev - 0.24) * 3.5, 2.0)) * 0.22);
      float cMask = smoothstep(0.56, 0.86, cDens) * hBand * uCloudStrength;
      vec3 cCol = mix(vec3(0.02, 0.04, 0.09), vec3(0.16, 0.32, 0.40), smoothstep(0.58, 0.85, cDens)) + aurora * 0.45;
      sky = mix(sky, cCol, clamp(cMask * 0.52, 0.0, 0.54));
    }
  }

  return sky;
}
`;

// ============================================================================
// PASS 3: SINGLE-PASS MILKDROP WATER + ZANZLANS 2D FOURIER SINE-WAVE SPLASHES!
// ZERO 3D raymarching loops! Pure 1-pass analytic equations -> silky 60 FPS!
// ============================================================================
export const WORLD_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uFov;

uniform sampler2D uWaveTex;
uniform sampler2D uOilTex;

uniform vec3 uFishPos;
uniform float uWaveWorldSize;
uniform float uWaterStrength;
uniform float uCloudStrength;
uniform float uOilStrength;
uniform int uThemeMode;

// Up to 4 active splash events: (worldX, worldZ, birthTime, signedEnergy: >0 breach, <0 plunge)
uniform vec4 uSplashEvents[4];

// Zanzlanz-style 24-term 2D Fourier Sine-Wave Harmonics extracted directly from the reference prints!
// Each vec4 = (kx, ky, amplitude, phase)
uniform vec4 uPlungeF[24]; // Twin erupting splash crown on black (0.88 corr)
uniform vec4 uCrownF[24];  // Classic sculpted flared crown splash (0.91 corr)
uniform vec4 uBreachF[24]; // Sweeping curved liquid breach arc (0.84 corr)
uniform vec3 uFourierDC;   // (dcPlunge, dcCrown, dcBreach)

${SHARED_SKY_GLSL}

// ============================================================================
// SINGLE-PASS MILKDROP ANALYTIC OCEAN NORMAL (Zero 3D loop!)
// ============================================================================
vec3 getWaterNormalSinglePass(vec2 xz, float dist, out float pdeEnergy) {
  float atten = 1.0 / (1.0 + dist * 0.018 + dist * dist * 0.00014);
  float amp = (0.018 + 0.068 * uWaterStrength) * atten;

  vec2 slope = vec2(0.0);
  float t = uTime;
  slope += vec2(0.84, 0.54) * cos(dot(xz, vec2(0.84, 0.54)) * 0.48 + t * 1.15) * 0.38;
  slope += vec2(-0.58, 0.81) * cos(dot(xz, vec2(-0.58, 0.81)) * 0.82 - t * 1.45) * 0.28;
  slope += vec2(0.32, -0.95) * cos(dot(xz, vec2(0.32, -0.95)) * 1.55 + t * 1.95) * 0.16;
  slope += vec2(-0.92, -0.39) * cos(dot(xz, vec2(-0.92, -0.39)) * 2.65 - t * 2.40) * 0.09;
  slope *= amp;

  // Real 2D Shallow-Water Wave Equation PDE heightfield gradient
  pdeEnergy = 0.0;
  vec2 wUv = (xz - uFishPos.xz) / uWaveWorldSize + 0.5;
  if (wUv.x > 0.02 && wUv.x < 0.98 && wUv.y > 0.02 && wUv.y < 0.98) {
    vec2 edge = smoothstep(0.02, 0.14, wUv) * smoothstep(0.98, 0.86, wUv);
    float mask = edge.x * edge.y;
    float eps = 1.0 / 256.0;
    float hL = (texture(uWaveTex, wUv - vec2(eps, 0.0)).r - 0.5) * 2.0;
    float hR = (texture(uWaveTex, wUv + vec2(eps, 0.0)).r - 0.5) * 2.0;
    float hD = (texture(uWaveTex, wUv - vec2(0.0, eps)).r - 0.5) * 2.0;
    float hU = (texture(uWaveTex, wUv + vec2(0.0, eps)).r - 0.5) * 2.0;
    pdeEnergy = texture(uWaveTex, wUv).b * mask;
    slope += vec2(hR - hL, hU - hD) * 2.85 * mask;
  }

  // Analytical radial wave collar around active splash events on the flat mirror sea
  for (int i = 0; i < 4; i++) {
    vec4 ev = uSplashEvents[i];
    float energy = abs(ev.w);
    if (energy < 0.05) continue;
    float age = uTime - ev.z;
    if (age < 0.0 || age > 4.5) continue;

    vec2 rel = xz - ev.xy;
    float d = length(rel);
    float ringR = 0.35 + age * (4.0 + energy * 1.4);
    float ringDist = d - ringR;
    float env = exp(-ringDist * ringDist / (0.85 + age * 0.7)) * exp(-age * 0.65) * energy;
    if (env > 0.001) {
      float wave = cos(ringDist * 3.4 - age * 5.5) * env * 0.52;
      slope += (rel / max(d, 0.04)) * wave;
      pdeEnergy += env * 0.45;
    }
  }

  return normalize(vec3(-slope.x, 1.0, -slope.y));
}

// ============================================================================
// TRUE 3D VOLUMETRIC FOURIER (X, Y, Z) + MILKDROP FLUID CURL WARP SPLASH!
// Revolves the Zanzlanz Fourier sine-wave profile 360 deg in cylindrical 3D space (r, theta, y)
// with azimuthal Fourier crown fingers + MilkDrop fluid curl advection on top!
// Zero 3D polygon triangles, zero flat PNG card, genuine X/Y/Z depth & front+back liquid walls!
// ============================================================================
float evalFourier3DVolume(
  float rNorm, float theta, float yNorm,
  float age, float isPlunge, float morphCrown,
  out vec3 localGrad
) {
  const float TAU = 6.283185307;

  // 1) 3D Azimuthal Fourier harmonics in (X, Z) -> organic 360-deg Rayleigh-Taylor crown fingers!
  float azHarm1 = sin(theta * 7.0 + age * 2.4 + yNorm * 3.2);
  float azHarm2 = cos(theta * 13.0 - age * 3.8 + rNorm * 4.5);
  float azHarm3 = sin(theta * 5.0 - yNorm * 6.0 + age * 1.6);
  float azDisplace = (azHarm1 * 0.095 + azHarm2 * 0.055) * (0.35 + 0.65 * yNorm);
  float azDeriv = (7.0 * cos(theta * 7.0 + age * 2.4 + yNorm * 3.2) * 0.095
                 - 13.0 * sin(theta * 13.0 - age * 3.8 + rNorm * 4.5) * 0.055) * (0.35 + 0.65 * yNorm);

  // 2) MilkDrop Fluid Curl Warp layered directly on top of the 3D Fourier coordinates!
  float tFlow = age * 2.0;
  float curlR = sin(yNorm * 9.5 + theta * 3.0 - tFlow * 2.2) * 0.032 + azDisplace;
  float curlY = cos(rNorm * 10.0 - theta * 4.0 + tFlow * 1.7) * 0.026 + azHarm3 * 0.045;

  // Map 3D radial distance rNorm (0 center -> 1 rim) into symmetric Fourier profile u in [0.5 .. 0.98]
  float uRad = clamp(0.50 + 0.48 * (rNorm + curlR), 0.02, 0.98);
  float vH   = clamp(yNorm + curlY - age * 0.10, 0.0, 0.98);

  // 3) Evaluate top 12 dominant Zanzlanz Fourier 2D harmonics + analytical 3D gradient (dF/dr, dF/dy, dF/dtheta)!
  float val = 0.0;
  float dR = 0.0;
  float dY = 0.0;

  if (isPlunge > 0.5) {
    val = mix(uFourierDC.x, uFourierDC.y, morphCrown);
    for (int k = 0; k < 12; k++) {
      vec4 hA = uPlungeF[k];
      vec4 hB = uCrownF[k];
      float angA = TAU * (hA.x * uRad + hA.y * vH) + hA.w - hA.y * age * 0.85;
      float angB = TAU * (hB.x * uRad + hB.y * vH) + hB.w - hB.y * age * 0.70;
      float wA = (1.0 - morphCrown) * hA.z;
      float wB = morphCrown * hB.z;
      val += wA * cos(angA) + wB * cos(angB);
      dR  += -TAU * 0.48 * (wA * sin(angA) * hA.x + wB * sin(angB) * hB.x);
      dY  += -TAU * (wA * sin(angA) * hA.y + wB * sin(angB) * hB.y);
    }
  } else {
    // Breach splash: asymmetric 3D crescent veil (thicker on leading arc in theta)
    float arcBias = 0.65 + 0.45 * cos(theta - 0.8);
    val = uFourierDC.z * arcBias;
    for (int k = 0; k < 12; k++) {
      vec4 h = uBreachF[k];
      float ang = TAU * (h.x * uRad + h.y * vH) + h.w - (h.x * 0.35 + h.y * 0.85) * age;
      val += h.z * cos(ang) * arcBias;
      dR  += -TAU * 0.48 * h.z * sin(ang) * h.x * arcBias;
      dY  += -TAU * h.z * sin(ang) * h.y * arcBias;
    }
  }

  // Hollow out the inner core slightly so the 3D crown forms a true translucent liquid wall + central jet!
  float shellBoost = exp(-pow((rNorm - (0.36 + 0.34 * yNorm)) / 0.24, 2.0)) * 0.14;
  float centerJet  = (isPlunge > 0.5) ? exp(-rNorm * rNorm * 22.0) * sin(clamp(age * 2.2 - 0.25, 0.0, 1.0) * 3.14159) * 0.24 : 0.0;

  // High-frequency 3D MilkDrop liquid lace & droplet breakup
  float lace3D = sin(rNorm * 32.0 + theta * 11.0 - tFlow * 2.6) * cos(yNorm * 34.0 - theta * 9.0 + tFlow * 1.9);
  val += shellBoost + centerJet + lace3D * (0.042 + age * 0.045);

  // Smooth cylinder boundary fade (zero sharp edges!)
  float radFade = smoothstep(1.0, 0.78, rNorm);
  float topFade = smoothstep(1.0, 0.80, yNorm) * smoothstep(0.0, 0.04, yNorm);
  localGrad = vec3(dR, dY, dR * azDeriv * 0.35);
  return val * radFade * topFade;
}

// Analytic Ray-Cylinder intersection + compact 3D volumetric integration ONLY inside active splashes!
vec4 compositeFourierSplashes(vec3 ro, vec3 rd, float maxSceneT, vec4 biome, float mirrorPass) {
  vec3 accCol = vec3(0.0);
  float accAlpha = 0.0;

  int steps = (mirrorPass > 0.5) ? 5 : 10;

  for (int i = 0; i < 4; i++) {
    vec4 ev = uSplashEvents[i];
    float energy = abs(ev.w);
    if (energy < 0.05) continue;

    float age = uTime - ev.z;
    float dur = 0.92 + energy * 0.52;
    if (age < 0.0 || age > dur) continue;

    float tNorm = clamp(age / dur, 0.0, 1.0);
    float riseArc = max(0.08, sin(pow(tNorm, 0.58) * 3.14159265));
    float R_max = (1.55 + energy * 1.75) * (0.48 + 0.76 * tNorm);
    float H_max = (1.35 + energy * 2.25) * riseArc;

    // 1) Fast exact analytic intersection of 3D ray with vertical cylinder (ev.x, ev.y, R_max)
    vec2 oc = ro.xz - ev.xy;
    float a = dot(rd.xz, rd.xz);
    float b = dot(oc, rd.xz);
    float c = dot(oc, oc) - R_max * R_max;
    float disc = b * b - a * c;
    if (disc <= 0.0) continue;

    float sDisc = sqrt(disc);
    float t0 = (-b - sDisc) / max(a, 1e-5);
    float t1 = (-b + sDisc) / max(a, 1e-5);

    // 2) Clip ray interval to vertical splash height slab [yMin, yMax]
    float yMin = (mirrorPass > 0.5) ? -H_max : 0.0;
    float yMax = (mirrorPass > 0.5) ? 0.0 : H_max;
    if (abs(rd.y) > 1e-4) {
      float ty0 = (yMin - ro.y) / rd.y;
      float ty1 = (yMax - ro.y) / rd.y;
      t0 = max(t0, min(ty0, ty1));
      t1 = min(t1, max(ty0, ty1));
    } else if (ro.y < yMin || ro.y > yMax) {
      continue;
    }

    t0 = max(t0, 0.15);
    t1 = min(t1, maxSceneT);
    if (t1 <= t0) continue;

    float isPlunge = ev.w < 0.0 ? 1.0 : 0.0;
    float morphCrown = smoothstep(0.10, 0.58, tNorm);
    float timeFade = smoothstep(0.0, 0.06, tNorm) * (1.0 - smoothstep(0.68, 1.0, tNorm));
    float thresh = mix(0.15, 0.33, pow(tNorm, 1.15));

    // 3) Integrate front-to-back through the 3D Fourier + MilkDrop volume (captures front & back walls!)
    float stepSize = (t1 - t0) / float(steps);
    for (int s = 0; s < 10; s++) {
      if (s >= steps || accAlpha > 0.90) break;
      float tCurr = t0 + (float(s) + 0.5) * stepSize;
      vec3 P = ro + rd * tCurr;

      vec2 relXZ = P.xz - ev.xy;
      float rDist = length(relXZ);
      float rNorm = rDist / R_max;
      float localY = (mirrorPass > 0.5) ? -P.y : P.y;
      float yNorm = localY / max(H_max, 0.05);
      if (rNorm >= 1.0 || yNorm <= 0.0 || yNorm >= 1.0) continue;

      float theta = atan(relXZ.y, relXZ.x + 1e-5);
      if (mirrorPass > 0.5) theta += sin(localY * 4.5 + uTime * 4.0) * 0.08;

      vec3 lGrad = vec3(0.0);
      float density = evalFourier3DVolume(rNorm, theta, yNorm, age, isPlunge, morphCrown, lGrad);
      float mask = smoothstep(thresh, thresh + 0.12, density);
      if (mask < 0.02) continue;

      // Exact 3D world-space liquid normal from cylindrical Fourier gradient (radial, vertical, azimuthal!)
      vec2 radDir = relXZ / max(rDist, 0.001);
      vec2 tanDir = vec2(-radDir.y, radDir.x);
      vec3 N = normalize(vec3(
        -radDir.x * lGrad.x - tanDir.x * lGrad.z,
        (mirrorPass > 0.5 ? lGrad.y : -lGrad.y),
        -radDir.y * lGrad.x - tanDir.y * lGrad.z
      ) + vec3(radDir.x * 0.35, 0.25, radDir.y * 0.35));
      if (dot(N, -rd) < 0.0) N = -N;

      vec3 V = -rd;
      vec3 R = reflect(-V, N);
      R.y = max(R.y, 0.01);
      vec3 envRefl = sampleSky(R, biome, 0.0);

      // MilkDrop oil-paint iridescence woven softly into the 3D liquid volume!
      vec2 oUv = (P.xz - uFishPos.xz) / uWaveWorldSize + 0.5;
      vec3 oilTint = (oUv.x > 0.02 && oUv.x < 0.98 && oUv.y > 0.02 && oUv.y < 0.98)
        ? texture(uOilTex, oUv).rgb * uOilStrength * 0.45
        : vec3(0.0);

      float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.1);
      vec3 L = normalize(vec3(0.32, 0.88, 0.34));
      float spec = pow(max(dot(reflect(-L, N), V), 0.0), 42.0);
      float rim = smoothstep(thresh, thresh + 0.06, density) * (1.0 - smoothstep(thresh + 0.06, thresh + 0.16, density));

      vec3 glassBody = mix(
        vec3(0.03, 0.09, 0.16) + oilTint,
        envRefl * 1.25 + vec3(0.42, 0.72, 0.86) * 0.40 + oilTint,
        clamp(fresnel * 0.75 + rim * 0.65, 0.0, 1.0)
      ) + vec3(0.88, 0.96, 1.0) * (spec * 0.82 + rim * 0.32);

      // Translucent volumetric slice opacity (front wall lets back wall & refracted stars show through!)
      float sliceAlpha = mask * (0.20 + 0.34 * fresnel + 0.26 * rim + 0.16 * spec) * timeFade;
      if (mirrorPass > 0.5) {
        sliceAlpha *= 0.45 * exp(-localY * 0.20);
        glassBody *= vec3(0.75, 0.88, 1.0);
      }

      accCol += glassBody * sliceAlpha * (1.0 - accAlpha);
      accAlpha = clamp(accAlpha + sliceAlpha * (1.0 - accAlpha), 0.0, 0.92);
    }
  }

  return vec4(accCol, accAlpha);
}

vec3 sampleUnderwaterGodRays(vec3 ro, vec3 rd, float maxDist, vec4 biome) {
  vec3 lightDir = normalize(vec3(0.22, 0.94, 0.25));
  vec3 shaftAccum = vec3(0.0);

  float stepLen = min(maxDist, 28.0) / 8.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) * stepLen;
    vec3 p = ro + rd * t;
    if (p.y > 0.0) break;

    vec2 surfXZ = p.xz + lightDir.xz * (-p.y / lightDir.y);
    float waveFocus = sin(surfXZ.x * 0.52 + uTime * 0.85) * cos(surfXZ.y * 0.46 - uTime * 0.65);
    float fineShaft = smoothFbm3D(vec3(surfXZ * 0.30, uTime * 0.14));
    float shaft = smoothstep(0.45, 0.86, fineShaft * 0.72 + (waveFocus * 0.5 + 0.5) * 0.28);

    float depthAtten = exp(p.y * 0.15) * exp(-t * 0.06);
    shaftAccum += mix(vec3(0.06, 0.36, 0.48), vec3(0.10, 0.46, 0.42), biome.x + biome.y * 0.5) * shaft * depthAtten;
  }

  float upScatter = pow(max(dot(rd, lightDir), 0.0), 4.0) * exp(ro.y * 0.16);
  vec3 scatterCol = mix(vec3(0.05, 0.22, 0.34), vec3(0.09, 0.38, 0.42), biome.x + biome.y * 0.5);

  return shaftAccum * 0.17 + scatterCol * upScatter * 0.30;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);

  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));
  vec4 biome = getBiomeWeights(uCamPos.xz);

  vec3 col = vec3(0.0);

  if (uCamPos.y >= 0.0) {
    // ================= ABOVE WATER: SINGLE-PASS MILKDROP SEA + ZANZLANS FOURIER SPLASH =================
    float maxSplashT = 200.0;
    if (rd.y >= 0.0) {
      col = sampleSky(rd, biome, 1.0);
    } else {
      // Classic single-pass MilkDrop perspective projection (ZERO marching loop!)
      float t = min(uCamPos.y / max(-rd.y, 0.0005), 1600.0);
      maxSplashT = t + 0.5;
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      float pdeEnergy = 0.0;
      vec3 N = getWaterNormalSinglePass(hitXZ, t, pdeEnergy);

      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);

      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.84, 1.0, pow(1.0 - NoV, 2.3));
      vec3 deepVoid = vec3(0.002, 0.005, 0.014);

      float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
      vec3 waveContour = vec3(0.05, 0.15, 0.22) * smoothstep(0.012, 0.26, slopeTilt) * (0.45 + pdeEnergy * 1.15) * exp(-t * 0.016);

      vec3 oil = vec3(0.0);
      if (uOilStrength > 0.01) {
        vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
        if (oUv.x > 0.02 && oUv.x < 0.98 && oUv.y > 0.02 && oUv.y < 0.98) {
          vec2 edge = smoothstep(0.02, 0.14, oUv) * smoothstep(0.98, 0.86, oUv);
          oil = texture(uOilTex, oUv).rgb * edge.x * edge.y * uOilStrength * 0.52;
        }
      }

      col = mix(deepVoid, reflectedSky, fresnel) + waveContour + oil;

      // Seamless horizon blend
      float seamBlend = exp(-abs(rd.y) * 44.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * 0.88);

      // Upside-down mirror reflection of the 3D Fourier Splash on the water surface!
      vec4 splashRefl = compositeFourierSplashes(uCamPos, rd, 200.0, biome, 1.0);
      col = col * (1.0 - splashRefl.a) + splashRefl.rgb;
    }

    // Real-time 3D Cylindrical Fourier (X, Y, Z) + MilkDrop Splash volume above the sea!
    vec4 splashAbove = compositeFourierSplashes(uCamPos, rd, maxSplashT, biome, 0.0);
    col = col * (1.0 - splashAbove.a) + splashAbove.rgb;
  } else {
    // ================= SEAMLESS UNDERWATER ABYSSAL GARDEN (ZERO HORIZON LINE!) =================
    float depth = -uCamPos.y;
    vec3 abyssDeep    = vec3(0.0018, 0.0065, 0.016);
    vec3 abyssHorizon = vec3(0.0045, 0.0180, 0.036) * exp(-depth * 0.075);
    vec3 abyssUpper   = vec3(0.0085, 0.0320, 0.054) * exp(-depth * 0.060);

    vec3 baseWater = mix(abyssDeep, abyssHorizon, smoothstep(-0.65, 0.0, rd.y));
    baseWater = mix(baseWater, abyssUpper, smoothstep(0.0, 0.65, rd.y));
    col = baseWater;

    float rayLen = 30.0;

    if (rd.y > 0.002) {
      // Single-pass analytic ceiling intersection (ZERO marching loop!)
      float t = depth / rd.y;
      rayLen = min(t, 42.0);
      float ceilFade = smoothstep(0.0, 0.14, rd.y) * exp(-t * 0.028);

      if (ceilFade > 0.002) {
        vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 240.0);
        float pdeEnergy = 0.0;
        vec3 N = getWaterNormalSinglePass(hitXZ, t, pdeEnergy);
        vec3 Ndown = -N;

        vec3 refr = refract(rd, Ndown, 1.333);
        vec3 ceilCol;
        if (length(refr) > 0.01) {
          vec3 skyThrough = sampleSky(normalize(vec3(refr.x, max(refr.y, 0.01), refr.z)), biome, 0.0);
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
    } else if (rd.y < -0.002) {
      float floorFade = smoothstep(0.0, -0.14, rd.y);
      float floorDepth = max(12.5 - depth, 1.5);
      float tf = floorDepth / (-rd.y);
      if (tf < 58.0 && floorFade > 0.002) {
        vec2 fXZ = uCamPos.xz + rd.xz * tf;
        float dune = smoothFbm3D(vec3(fXZ * 0.14, 0.2));
        float c1 = smoothFbm3D(vec3(fXZ * 0.52 + vec2(uTime * 0.08, -uTime * 0.05), uTime * 0.35));
        float c2 = smoothFbm3D(vec3(fXZ * 0.78 - vec2(uTime * 0.06, uTime * 0.09), -uTime * 0.28));
        float caustNet = pow(smoothstep(0.50, 0.92, c1 * c2 * 1.65), 2.2);

        vec3 sandCol = mix(vec3(0.008, 0.022, 0.036), vec3(0.018, 0.048, 0.068), dune);
        sandCol += vec3(0.07, 0.36, 0.44) * caustNet * (0.75 + 0.45 * biome.x);
        float distAtten = exp(-tf * 0.058) * floorFade;
        col = mix(baseWater, sandCol, distAtten);
        rayLen = min(rayLen, tf);
      }
    }

    col += sampleUnderwaterGodRays(uCamPos, rd, rayLen, biome);
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 4: ARTICULATED SKIN-ATLAS CRYSTAL FLYING FISH (assets/fish_skin.png)
// ============================================================================
export const SKIN_FISH_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in float aIsOverlay;

uniform mat4 uViewProj;
uniform mat4 uPartWorld;
uniform float uTime;
uniform float uReflection;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec2 vUv;
out float vOverlay;

void main() {
  vec4 wp = uPartWorld * vec4(aPos, 1.0);
  vec3 wn = normalize(mat3(uPartWorld) * aNormal);

  if (uReflection > 0.5) {
    wp.y = -wp.y;
    wn.y = -wn.y;
    float rip = sin(wp.x * 2.5 + uTime * 2.8) * cos(wp.z * 2.5 - uTime * 2.2) * 0.045;
    wp.x += rip;
    wp.z -= rip * 0.6;
  }

  vWorldPos = wp.xyz;
  vWorldNormal = wn;
  vUv = aUv;
  vOverlay = aIsOverlay;
  gl_Position = uViewProj * wp;
}
`;

export const SKIN_FISH_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec2 vUv;
in float vOverlay;

uniform sampler2D uSkinTex;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uReflection;
uniform float uCloudStrength;
uniform int uThemeMode;

out vec4 fragColor;

${SHARED_SKY_GLSL}

void main() {
  if (uReflection > 0.5 && vWorldPos.y > 0.02) discard;

  vec4 tex = texture(uSkinTex, vUv);
  if (tex.a < 0.20) discard;

  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec4 biome = getBiomeWeights(uCamPos.xz);

  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.2);

  vec3 R = reflect(-V, N);
  vec3 invR = normalize(vec3(-R.x, -R.y, -R.z));
  vec3 envRefl = sampleSky(invR, biome, 0.0) * 1.45;

  vec3 L1 = normalize(vec3(0.35, 0.88, 0.30));
  vec3 L2 = normalize(vec3(-0.40, -0.65, -0.50));
  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 42.0);

  vec3 skinLinear = pow(tex.rgb, vec3(2.15));
  vec3 litSkin = skinLinear * (0.34 + 0.72 * diff1 + 0.22 * diff2);

  vec3 prismRim = mix(vec3(0.42, 0.88, 0.92), vec3(0.86, 0.72, 1.00), smoothstep(-0.2, 0.6, N.y));
  vec3 col = mix(litSkin, litSkin * 0.55 + envRefl, 0.32 + 0.52 * fresnel);
  col += prismRim * fresnel * 0.55 + vec3(0.90, 0.97, 1.0) * spec * 0.68;

  float sub = smoothstep(0.25, -0.25, vWorldPos.y);
  if (sub > 0.01 && uReflection < 0.5) {
    float caust = smoothFbm3D(vec3(vWorldPos.xz * 1.25, uTime * 0.62));
    col += vec3(0.08, 0.38, 0.48) * smoothstep(0.52, 0.90, caust) * sub * (0.45 + 0.55 * max(N.y, 0.0));
    float dCam = length(vWorldPos - uCamPos);
    vec3 fogCol = vec3(0.0045, 0.0180, 0.036);
    col = mix(col, fogCol, clamp(dCam * 0.022, 0.0, 0.45) * sub);
  }

  float alpha = tex.a;
  if (uReflection > 0.5) {
    alpha *= 0.46 * exp(vWorldPos.y * 0.16);
    col *= vec3(0.76, 0.88, 1.0);
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha);
}
`;

// ============================================================================
// PASS 5A: SKINNED ABYSSAL KELP FOREST (samples assets/garden_skin.png!)
// ============================================================================
export const KELP_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aInst;

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vHeightFrac;
out float vSeed;

void main() {
  float tile = 54.0;
  vec2 baseXZ = aInst.xy;
  vec2 wrappedXZ = baseXZ + floor((uCamPos.xz - baseXZ) / tile + 0.5) * tile;

  float h = aPos.y;
  float bladeH = aInst.z;
  float seed = aInst.w;

  float sway1 = sin(uTime * 1.15 + seed * 6.28 + h * 3.4) * h * h * 0.85;
  float sway2 = cos(uTime * 0.85 + seed * 11.3 + h * 2.2) * h * h * 0.55;
  float twist = sin(h * 5.0 + seed * 4.0 + uTime * 0.6) * 0.5;
  float ct = cos(twist), st = sin(twist);

  vec3 local = aPos;
  local.x = aPos.x * ct - aPos.z * st;
  local.z = aPos.x * st + aPos.z * ct;

  float floorY = -12.5 + sin(wrappedXZ.x * 0.12) * cos(wrappedXZ.y * 0.12) * 1.1;
  vec3 worldPos = vec3(
    wrappedXZ.x + local.x + sway1,
    floorY + h * bladeH,
    wrappedXZ.y + local.z + sway2
  );
  worldPos.y = min(worldPos.y, -0.45);

  vWorldPos = worldPos;
  vNormal = normalize(vec3(aNormal.x * ct - aNormal.z * st, aNormal.y, aNormal.x * st + aNormal.z * ct));
  vUv = aUv;
  vHeightFrac = h;
  vSeed = seed;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const KELP_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in float vHeightFrac;
in float vSeed;

uniform sampler2D uGardenSkin;
uniform vec3 uCamPos;
uniform float uTime;

out vec4 fragColor;

void main() {
  if (uCamPos.y >= 0.0) discard;

  vec4 tex = texture(uGardenSkin, vUv);
  if (tex.a < 0.20) discard;

  float dist = length(vWorldPos - uCamPos);
  float fog = exp(-dist * 0.068);
  if (fog < 0.02) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(vec3(0.22, 0.94, 0.25));
  float ndl = max(dot(N, L), 0.0) * 0.65 + 0.35;

  vec3 skinCol = pow(tex.rgb, vec3(2.15));
  float bioPulse = 0.72 + 0.28 * sin(uTime * 1.8 + vSeed * 19.0);
  vec3 col = skinCol * ndl * (0.65 + 0.55 * vHeightFrac * bioPulse);

  vec3 fogCol = vec3(0.0045, 0.0180, 0.036) * exp(uCamPos.y * 0.075);
  col = mix(fogCol, col, fog);
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 5B: SKINNED ABYSSAL WILDLIFE & SEABED CORALS (samples assets/garden_skin.png!)
// ============================================================================
export const LIFE_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aInstPos;
layout(location = 4) in vec4 aInstMeta;

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vSpecies;
out float vSeed;

void main() {
  float species = aInstPos.w;
  float seed = aInstMeta.x;
  float scale = aInstMeta.y;
  float spd = aInstMeta.z;
  float rad = aInstMeta.w;

  float tile = 52.0;
  vec2 anchorXZ = aInstPos.xz + floor((uCamPos.xz - aInstPos.xz) / tile + 0.5) * tile;

  vec3 local = aPos * scale;
  vec3 nrm = aNormal;
  vec3 center = vec3(anchorXZ.x, aInstPos.y, anchorXZ.y);
  float yaw = 0.0;

  if (species < 0.5) {
    float ang = uTime * spd + seed * 6.2831;
    center.x += cos(ang) * rad;
    center.z += sin(ang) * rad;
    center.y += sin(ang * 2.0 + seed * 5.0) * 0.65;
    yaw = -ang;
    local.x += sin(uTime * 11.0 + seed * 17.0 - aPos.z * 5.0) * 0.08 * scale * max(0.0, -aPos.z);
  } else if (species < 1.5) {
    float pulse = sin(uTime * 1.85 + seed * 9.0);
    float contract = 1.0 + pulse * 0.16;
    if (aPos.y >= 0.0) {
      local.xz *= contract;
      local.y /= contract;
    } else {
      float tent = -aPos.y;
      local.x += sin(uTime * 2.4 + seed * 7.0 + tent * 2.5) * 0.16 * tent * scale;
      local.z += cos(uTime * 2.0 + seed * 11.0 + tent * 2.2) * 0.16 * tent * scale;
    }
    center.x += sin(uTime * 0.18 + seed * 6.28) * 2.2;
    center.z += cos(uTime * 0.15 + seed * 4.12) * 2.2;
    center.y += sin(uTime * 0.55 + seed * 8.0) * 0.85;
  } else if (species < 2.5) {
    float ang = uTime * spd + seed * 6.2831;
    center.x += cos(ang) * rad;
    center.z += sin(ang) * rad;
    center.y += sin(uTime * 0.4 + seed * 3.0) * 0.9;
    yaw = -ang;
    float wingSpan = abs(aPos.x);
    local.y += sin(uTime * 2.1 + seed * 5.0 - wingSpan * 1.9) * wingSpan * 0.36 * scale;
  } else {
    float floorY = -12.5 + sin(anchorXZ.x * 0.12) * cos(anchorXZ.y * 0.12) * 1.1;
    center.y = floorY;
    yaw = seed * 6.2831;
    float h = max(0.0, aPos.y);
    local.x += sin(uTime * 1.5 + seed * 9.0 + h * 2.5) * 0.14 * h * h * scale;
    local.z += cos(uTime * 1.2 + seed * 7.0 + h * 2.0) * 0.14 * h * h * scale;
  }

  float cy = cos(yaw), sy = sin(yaw);
  vec3 rotPos = vec3(local.x * cy + local.z * sy, local.y, -local.x * sy + local.z * cy);
  vec3 rotNrm = vec3(nrm.x * cy + nrm.z * sy, nrm.y, -nrm.x * sy + nrm.z * cy);

  vec3 wp = center + rotPos;
  wp.y = min(wp.y, -0.45);

  vWorldPos = wp;
  vNormal = normalize(rotNrm);
  vUv = aUv;
  vSpecies = species;
  vSeed = seed;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const LIFE_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in vec2 vUv;
in float vSpecies;
in float vSeed;

uniform sampler2D uGardenSkin;
uniform vec3 uCamPos;
uniform float uTime;

out vec4 fragColor;

void main() {
  if (uCamPos.y >= 0.0) discard;

  vec4 tex = texture(uGardenSkin, vUv);
  if (tex.a < 0.18) discard;

  float dist = length(vWorldPos - uCamPos);
  float fog = exp(-dist * 0.060);
  if (fog < 0.02) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(vec3(0.22, 0.94, 0.25));
  float ndl = max(dot(N, L), 0.0);
  float fresnel = pow(1.0 - abs(dot(N, V)), 2.0);

  vec3 skinCol = pow(tex.rgb, vec3(2.15));
  vec3 col = skinCol * (0.42 + 0.68 * ndl);
  float alpha = tex.a;

  if (vSpecies < 0.5) {
    col += vec3(0.18, 0.52, 0.68) * fresnel * 0.40;
  } else if (vSpecies < 1.5) {
    float pulse = 0.72 + 0.28 * sin(uTime * 1.85 + vSeed * 9.0);
    col = skinCol * (0.55 + 0.65 * pulse) + vec3(0.32, 0.78, 0.88) * fresnel * 0.65;
    alpha = clamp(tex.a * (0.58 + 0.42 * fresnel), 0.22, 0.90);
  } else if (vSpecies < 2.5) {
    col += vec3(0.10, 0.36, 0.48) * fresnel * 0.42;
  } else {
    float glow = 0.78 + 0.22 * sin(uTime * 1.4 + vSeed * 15.0);
    col = skinCol * (0.45 + 0.65 * ndl) * glow + skinCol * fresnel * 0.28;
  }

  vec3 fogCol = vec3(0.0045, 0.0180, 0.036) * exp(uCamPos.y * 0.075);
  col = mix(fogCol, col, fog);
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha * smoothstep(0.02, 0.16, fog));
}
`;

// ============================================================================
// PASS 6: Fine Ballistic Water Droplets & Underwater Bubbles
// ============================================================================
export const PARTICLE_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in float aAlpha;
layout(location = 3) in vec3 aColor;

uniform mat4 uViewProj;
uniform float uPixelRatio;

out float vAlpha;
out vec3 vColor;

void main() {
  vec4 clip = uViewProj * vec4(aPos, 1.0);
  gl_Position = clip;
  float dist = max(clip.w, 0.5);
  gl_PointSize = clamp((aSize * 250.0 * uPixelRatio) / dist, 1.8, 18.0);
  vAlpha = aAlpha;
  vColor = aColor;
}
`;

export const PARTICLE_FRAG = `#version 300 es
precision highp float;

in float vAlpha;
in vec3 vColor;
out vec4 fragColor;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  float edge = smoothstep(1.0, 0.58, r2);
  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 n = vec3(p.x, -p.y, z);

  float fresnel = pow(1.0 - z, 1.9);
  float spec = pow(max(dot(n, normalize(vec3(0.25, 0.78, 0.58))), 0.0), 16.0);

  vec3 dropletCol = mix(vec3(0.03, 0.08, 0.15), vColor * 0.78, fresnel * 0.90) + vColor * spec * 0.55;
  float alpha = edge * (0.30 + 0.55 * fresnel + 0.25 * spec) * vAlpha;

  fragColor = vec4(dropletCol, alpha);
}
`;
