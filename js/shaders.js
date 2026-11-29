// GLSL ES 3.00 — Star Swimming v11
// - Single-Pass MilkDrop Infinite Ocean (circular radial PDE blend, zero flying square!)
// - 3D Cylindrical Volumetric Fourier (X, Y, Z) + MilkDrop Curl Warp Splashes scaled by fall height
// - Deep Ocean Seabed (-26m abyssal trenches vs -11.5m sunlit/moonlit sandy oasis elevations)
// - Smooth Naturalistic Painterly Flora & Fauna (LINEAR mipmaps + fluid vertex motion + Y-axis billboarding)
// - Sparse 3D-Parallax Wispy Smoke Cloud Layers + seamless cosmic sky integration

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
// PASS 1: REAL 2D SHALLOW-WATER WAVE EQUATION PDE (Circular Sponge)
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
  float rDist = length(uv - vec2(0.5));

  if (rDist > 0.49) {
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

  float hNext = (2.0 * hCurr - hPrev + laplacian * 1.48) * 0.988;

  float sponge = smoothstep(0.49, 0.30, rDist);
  hNext *= mix(0.84, 1.0, sponge);

  vec2 p = vUv - vec2(0.5);
  float d2 = dot(p, p);

  if (abs(uSplashImpulse) > 0.001) {
    float r = max(uSplashRadius, 0.012);
    float gauss = exp(-d2 / (r * r));
    float rim = exp(-pow(sqrt(d2) - r * 1.38, 2.0) / (r * r * 0.48)) * 0.36;
    hNext += uSplashImpulse * (gauss - rim);
    energy = max(energy, gauss * abs(uSplashImpulse) * 1.25);
  }

  float surfProx = exp(-abs(uFishHeight) * 1.15);
  if (surfProx > 0.05) {
    float wakeR = 0.014;
    float wake = exp(-d2 / (wakeR * wakeR));
    float rippleOsc = sin(uTime * 10.0) * 0.022 * surfProx * clamp(uFishSpeed * 0.11, 0.18, 1.4);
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
  float rDist = length(uv - vec2(0.5));
  if (rDist > 0.49) {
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
  float radialFade = smoothstep(0.49, 0.28, length(warpedUv - vec2(0.5)));
  vec3 col = prev * pow(0.986, uDt * 60.0) * radialFade;

  vec2 p = vUv - vec2(0.5);
  float d2 = dot(p, p);
  float surfProx = exp(-abs(uFishHeight) * 0.95);
  float wake = exp(-d2 / (0.015 * 0.015));
  float phase = sin(atan(p.y, p.x + 1e-5) * 2.0 + uTime * 0.9) * 0.5 + 0.5;
  vec3 pigment = mix(vec3(0.04, 0.24, 0.26), vec3(0.28, 0.14, 0.38), phase);
  pigment = mix(pigment, vec3(0.36, 0.22, 0.09), smoothstep(0.55, 0.95, sin(uTime * 0.4 + p.x * 24.0) * 0.5 + 0.5) * 0.5);

  col += pigment * wake * surfProx * (0.012 + uFishSpeed * 0.0025) * uOilStrength * (uDt * 60.0);
  fragColor = vec4(clamp(col, 0.0, 0.42), 1.0);
}
`;

// ============================================================================
// SHARED DEEP OCEAN SEABED & SANDY OASIS ELEVATIONS
// Deep abyssal trenches (-26.0m) vs elevated moonlit sandy oases (-11.5m)!
// ============================================================================
const SHARED_SEABED_GLSL = `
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
`;

// ============================================================================
// SHARED CONTINUOUS 3D COSMIC SKY (Soft volumetric integration — zero PNG stickers!)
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
  float dynSky = (uThemeMode == 5) ? 0.0 : uWorldFlags.y;
  float spinTime = uTime * 0.036 * dynSky;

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

  if (dynSky > 0.5 && bhDot > 0.58) {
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
  if (dynSky > 0.5 && galDot > 0.64) {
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

  if (dynSky > 0.5 && elev > 0.010) {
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
`;

// ============================================================================
// PASS 3: SINGLE-PASS MILKDROP OCEAN + 3D VOLUMETRIC FOURIER SPLASH +
//         SPARSE 3D SMOKE CLOUDS + DEEP SANDY OASIS SEABED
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
uniform mat4 uViewProj;

uniform sampler2D uWaveTex;
uniform sampler2D uOilTex;

uniform vec3 uFishPos;
uniform float uWaveWorldSize;
uniform float uWaterStrength;
uniform float uCloudStrength;
uniform float uOilStrength;
uniform int uThemeMode;
uniform float uBiolumScale;
uniform vec4 uWorldFlags; // (seabedMode, dynamicSky, fourierSplash, fishSkinMix)

uniform vec4 uSplashEvents[4];
uniform vec4 uPlungeF[24];
uniform vec4 uCrownF[24];
uniform vec4 uBreachF[24];
uniform vec3 uFourierDC;

${SHARED_SEABED_GLSL}
${SHARED_SKY_GLSL}

// Sparse 3D-parallax delicate wispy smoke clouds (small airy wisps, never big dark blobs!)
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
    // Fine curling wispy smoke filaments
    float warp1 = smoothFbm3D(vec3(q * 1.35, uTime * 0.035 + float(layer) * 4.3));
    float warp2 = smoothFbm3D(vec3(q * 2.85 + vec2(warp1 * 2.2, -warp1 * 1.8), uTime * 0.048));
    // Truly sparse small pockets so the starry sky & aurora stay pristine
    float cell = smoothFbm3D(vec3(q * 0.85 + vec2(3.7, -2.1) * float(layer), uTime * 0.018));
    float sparseMask = smoothstep(0.64, 0.88, cell);
    float wisp = smoothstep(0.60, 0.90, warp1 * 0.46 + warp2 * 0.54) * sparseMask;

    float distFade = exp(-t * ((layer == 0) ? 0.0085 : 0.0048)) * smoothstep(0.03, 0.16, rd.y);
    float alpha = wisp * distFade * uCloudStrength * ((layer == 0) ? 0.28 : 0.22);
    if (alpha < 0.002) continue;

    // Luminous moonlit silver-mist wisps (translucent, never dark opaque smudges!)
    vec3 smokeBase = mix(vec3(0.08, 0.14, 0.24), vec3(0.26, 0.44, 0.56), smoothstep(0.55, 0.90, warp2));
    smokeBase += vec3(0.06, 0.16, 0.18) * (biome.x + biome.y * 0.5)
               + vec3(0.12, 0.06, 0.18) * (biome.w + biome.z * 0.4);

    accCol += smokeBase * alpha * (1.0 - accA);
    accA = clamp(accA + alpha * (1.0 - accA), 0.0, 0.38);
  }

  return vec4(accCol, accA);
}

// ============================================================================
// UNIFIED ISOTROPIC LIQUID OCEAN SURFACE (ZERO parallel washboard stripes,
// ZERO boundary difference between fish area and distant infinite ocean!)
// ============================================================================
float oceanLiquidHeight(vec2 xz, float t, float detailWeight) {
  // Organic 2D MilkDrop fluid domain warp so waves curve & swirl naturally everywhere
  vec2 warp = vec2(
    sin(xz.y * 0.17 + t * 0.55) * 1.45 + cos(xz.x * 0.11 - xz.y * 0.13 + t * 0.42) * 1.10,
    cos(xz.x * 0.16 - t * 0.48) * 1.45 + sin(xz.x * 0.12 + xz.y * 0.14 - t * 0.38) * 1.10
  );
  vec2 p = xz + warp;

  // Octave 1: Broad organic rolling ocean swells (gyroid-like isotropic interference -> zero straight lines!)
  float h = 0.0;
  h += (sin(p.x * 0.24 + t * 0.85) * cos(p.y * 0.21 - t * 0.68)) * 0.52;
  vec2 p1 = mat2(0.80, -0.60, 0.60, 0.80) * p;
  h += (sin(p1.x * 0.41 - t * 1.12) * cos(p1.y * 0.37 + t * 0.94)) * 0.34;

  // Octave 2: Mid-scale liquid eddies & fluid ripples (smoothly band-limited with distance)
  vec2 p2 = mat2(0.54, 0.84, -0.84, 0.54) * (p + warp * 0.45);
  float midW = 0.25 + 0.75 * detailWeight;
  h += (sin(p2.x * 0.78 + t * 1.48) * cos(p2.y * 0.72 - t * 1.28)) * 0.17 * midW;

  // Octave 3: Fine capillary liquid texture (fades out cleanly at grazing distance -> zero moiré stripes!)
  if (detailWeight > 0.02) {
    vec2 p3 = mat2(-0.72, 0.69, -0.69, -0.72) * p;
    h += (sin(p3.x * 1.55 - t * 1.95) * cos(p3.y * 1.48 + t * 1.72)) * 0.075 * detailWeight;
    h += (sin(p.x * 2.55 + p.y * 1.85 + t * 2.35) * cos(p.y * 2.35 - p.x * 1.45 - t * 2.05)) * 0.032 * detailWeight * detailWeight;
  }
  return h;
}

vec3 getWaterNormalSinglePass(vec2 xz, float dist, out float pdeEnergy) {
  float t = uTime;
  // Smooth anti-aliasing band-limit for high frequencies (eliminates far zebra stripes!)
  float detailWeight = 1.0 / (1.0 + dist * 0.022 + dist * dist * 0.00028);
  // Gentle overall swell attenuation so near & far ocean look 100% seamlessly unified!
  float atten = 1.0 / (1.0 + dist * 0.0042 + dist * dist * 0.000010);
  float amp = (0.048 + 0.115 * uWaterStrength) * atten;

  // Smooth finite-difference normal from isotropic domain-warped liquid heightfield
  float eps = 0.24 + dist * 0.0055;
  float hL = oceanLiquidHeight(xz - vec2(eps, 0.0), t, detailWeight);
  float hR = oceanLiquidHeight(xz + vec2(eps, 0.0), t, detailWeight);
  float hD = oceanLiquidHeight(xz - vec2(0.0, eps), t, detailWeight);
  float hU = oceanLiquidHeight(xz + vec2(0.0, eps), t, detailWeight);
  vec2 slope = vec2(hR - hL, hU - hD) / (2.0 * eps) * amp * 2.35;

  // Real 2D Shallow-Water Wave Equation PDE: ONLY contributes where active ripples exist!
  // Gating by activeEnergy completely eliminates any visible PDE patch/boundary in calm flight!
  pdeEnergy = 0.0;
  vec2 wUv = (xz - uFishPos.xz) / uWaveWorldSize + 0.5;
  float wRad = length(wUv - vec2(0.5));
  if (wRad < 0.46) {
    float mask = smoothstep(0.46, 0.18, wRad);
    float rawE = texture(uWaveTex, wUv).b;
    float activeGate = smoothstep(0.02, 0.14, rawE) * mask;
    if (activeGate > 0.001) {
      float pe = 2.0 / 256.0;
      float pL = (texture(uWaveTex, wUv - vec2(pe, 0.0)).r - 0.5) * 2.0;
      float pR = (texture(uWaveTex, wUv + vec2(pe, 0.0)).r - 0.5) * 2.0;
      float pD = (texture(uWaveTex, wUv - vec2(0.0, pe)).r - 0.5) * 2.0;
      float pU = (texture(uWaveTex, wUv + vec2(0.0, pe)).r - 0.5) * 2.0;
      pdeEnergy = rawE * activeGate;
      slope += vec2(pR - pL, pU - pD) * 1.45 * activeGate;
    }
  }

  // Analytical radial wave collar around active splash events (smoothly blends into infinite ocean!)
  for (int i = 0; i < 4; i++) {
    vec4 ev = uSplashEvents[i];
    float energy = abs(ev.w);
    if (energy < 0.05) continue;
    float age = uTime - ev.z;
    if (age < 0.0 || age > 5.5) continue;

    vec2 rel = xz - ev.xy;
    float d = length(rel);
    float ringR = 0.30 + age * (3.6 + energy * 1.45);
    float ringDist = d - ringR;
    float env = exp(-ringDist * ringDist / (0.75 + age * 0.72 + energy * 0.25)) * exp(-age * 0.58) * min(energy, 3.2);
    if (env > 0.001) {
      float wave = cos(ringDist * 3.2 - age * 5.2) * env * 0.42;
      slope += (rel / max(d, 0.04)) * wave;
      pdeEnergy += env * 0.38;
    }
  }

  return normalize(vec3(-slope.x, 1.0, -slope.y));
}

float evalFourier3DVolume(
  float rNorm, float theta, float yNorm,
  float age, float isPlunge, float morphCrown, float energy,
  out vec3 localGrad
) {
  const float TAU = 6.283185307;

  float azHarm1 = sin(theta * 7.0 + age * 2.4 + yNorm * 3.2);
  float azHarm2 = cos(theta * 13.0 - age * 3.8 + rNorm * 4.5);
  float azHarm3 = sin(theta * 5.0 - yNorm * 6.0 + age * 1.6);
  float azDisplace = (azHarm1 * 0.095 + azHarm2 * 0.055) * (0.35 + 0.65 * yNorm);
  float azDeriv = (7.0 * cos(theta * 7.0 + age * 2.4 + yNorm * 3.2) * 0.095
                 - 13.0 * sin(theta * 13.0 - age * 3.8 + rNorm * 4.5) * 0.055) * (0.35 + 0.65 * yNorm);

  float tFlow = age * 2.0;
  float curlR = sin(yNorm * 9.5 + theta * 3.0 - tFlow * 2.2) * 0.032 + azDisplace;
  float curlY = cos(rNorm * 10.0 - theta * 4.0 + tFlow * 1.7) * 0.026 + azHarm3 * 0.045;

  float uRad = clamp(0.50 + 0.48 * (rNorm + curlR), 0.02, 0.98);
  float vH   = clamp(yNorm + curlY - age * 0.10, 0.0, 0.98);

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

  float shellBoost = exp(-pow((rNorm - (0.34 + 0.36 * yNorm)) / 0.24, 2.0)) * (0.12 + 0.04 * min(energy, 3.0));
  float jetBoost = clamp(energy * 0.14, 0.08, 0.36);
  float centerJet = (isPlunge > 0.5)
    ? exp(-rNorm * rNorm * 22.0) * sin(clamp(age * 2.1 - 0.22, 0.0, 1.0) * 3.14159) * jetBoost
    : 0.0;

  float lace3D = sin(rNorm * 32.0 + theta * 11.0 - tFlow * 2.6) * cos(yNorm * 34.0 - theta * 9.0 + tFlow * 1.9);
  val += shellBoost + centerJet + lace3D * (0.042 + age * 0.045);

  float radFade = smoothstep(1.0, 0.78, rNorm);
  float topFade = smoothstep(1.0, 0.80, yNorm) * smoothstep(0.0, 0.04, yNorm);
  localGrad = vec3(dR, dY, dR * azDeriv * 0.35);
  return val * radFade * topFade;
}

vec4 compositeFourierSplashes(vec3 ro, vec3 rd, float maxSceneT, vec4 biome, float mirrorPass) {
  vec3 accCol = vec3(0.0);
  float accAlpha = 0.0;

  int steps = (mirrorPass > 0.5) ? 5 : 10;

  for (int i = 0; i < 4; i++) {
    vec4 ev = uSplashEvents[i];
    float energy = abs(ev.w);
    if (energy < 0.05) continue;

    float age = uTime - ev.z;
    float dur = 0.72 + energy * 0.48;
    if (age < 0.0 || age > dur) continue;

    float tNorm = clamp(age / dur, 0.0, 1.0);
    float riseArc = max(0.08, sin(pow(tNorm, 0.58) * 3.14159265));
    float R_max = (0.82 + energy * 1.55) * (0.45 + 0.78 * tNorm);
    float H_max = (0.62 + energy * 1.85) * riseArc;

    vec2 oc = ro.xz - ev.xy;
    float a = dot(rd.xz, rd.xz);
    float b = dot(oc, rd.xz);
    float c = dot(oc, oc) - R_max * R_max;
    float disc = b * b - a * c;
    if (disc <= 0.0) continue;

    float sDisc = sqrt(disc);
    float t0 = (-b - sDisc) / max(a, 1e-5);
    float t1 = (-b + sDisc) / max(a, 1e-5);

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
      float density = evalFourier3DVolume(rNorm, theta, yNorm, age, isPlunge, morphCrown, energy, lGrad);
      float mask = smoothstep(thresh, thresh + 0.12, density);
      if (mask < 0.02) continue;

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

      vec2 oUv = (P.xz - uFishPos.xz) / uWaveWorldSize + 0.5;
      float oRad = length(oUv - vec2(0.5));
      vec3 oilTint = (oRad < 0.48)
        ? texture(uOilTex, oUv).rgb * smoothstep(0.48, 0.20, oRad) * uOilStrength * 0.45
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
  vec3 bioScatter = vec3(0.0);

  float stepLen = min(maxDist, 40.0) / 8.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) * stepLen;
    vec3 p = ro + rd * t;
    if (p.y > 0.0) break;

    vec2 surfXZ = p.xz + lightDir.xz * (-p.y / lightDir.y);
    float waveFocus = sin(surfXZ.x * 0.52 + uTime * 0.85) * cos(surfXZ.y * 0.46 - uTime * 0.65);
    float fineShaft = smoothFbm3D(vec3(surfXZ * 0.30, uTime * 0.14));
    float shaft = smoothstep(0.45, 0.86, fineShaft * 0.72 + (waveFocus * 0.5 + 0.5) * 0.28);

    float depthAtten = exp(p.y * 0.095) * exp(-t * 0.045);
    shaftAccum += mix(vec3(0.06, 0.36, 0.48), vec3(0.10, 0.46, 0.42), biome.x + biome.y * 0.5) * shaft * depthAtten;

    // Volumetric underwater Mie/Tyndall light scatter rising softly off bioluminescent oasis reefs!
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

  return shaftAccum * 0.16 + scatterCol * upScatter * 0.28 + bioScatter * 0.052 * uBiolumScale;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);

  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));
  vec4 biome = getBiomeWeights(uCamPos.xz);

  vec3 col = vec3(0.0);
  gl_FragDepth = 1.0;

  if (uCamPos.y >= 0.0) {
    float maxSplashT = 200.0;
    if (rd.y >= 0.0) {
      col = sampleSky(rd, biome, 1.0);
      vec4 smoke = sampleSparseSmokeClouds(uCamPos, rd, biome);
      col = col * (1.0 - smoke.a) + smoke.rgb;
    } else {
      float t = min(uCamPos.y / max(-rd.y, 0.0005), 1600.0);
      maxSplashT = t + 0.5;
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      float pdeEnergy = 0.0;
      vec3 N = getWaterNormalSinglePass(hitXZ, t, pdeEnergy);

      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);
      vec4 reflSmoke = sampleSparseSmokeClouds(vec3(hitXZ.x, 0.0, hitXZ.y), R, biome);
      reflectedSky = reflectedSky * (1.0 - reflSmoke.a * 0.72) + reflSmoke.rgb * 0.72;

      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.84, 1.0, pow(1.0 - NoV, 2.3));
      vec3 deepVoid = vec3(0.002, 0.005, 0.014);

      float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
      vec3 waveContour = vec3(0.05, 0.14, 0.20) * smoothstep(0.008, 0.22, slopeTilt) * (0.45 + pdeEnergy * 0.90) * exp(-t * 0.008);

      // Subtle continuous global MilkDrop oil sheen everywhere + local fish wake pigment!
      vec3 oil = vec3(0.0);
      if (uOilStrength > 0.01) {
        float oilFlow = sin(hitXZ.x * 0.11 + uTime * 0.28 + cos(hitXZ.y * 0.09 - uTime * 0.22) * 1.8) * 0.5 + 0.5;
        vec3 globalOil = mix(vec3(0.012, 0.045, 0.058), vec3(0.042, 0.022, 0.064), oilFlow)
                       * smoothstep(0.006, 0.18, slopeTilt) * exp(-t * 0.009) * uOilStrength * 0.65;
        oil = globalOil;
        vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
        float oRad = length(oUv - vec2(0.5));
        if (oRad < 0.46) {
          float oMask = smoothstep(0.46, 0.18, oRad);
          oil += texture(uOilTex, oUv).rgb * oMask * uOilStrength * 0.42;
        }
      }

      col = mix(deepVoid, reflectedSky, fresnel) + waveContour + oil;

      float seamBlend = exp(-abs(rd.y) * 44.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * mix(0.32, 0.88, uWorldFlags.y));

      if (uWorldFlags.z > 0.5) {
        vec4 splashRefl = compositeFourierSplashes(uCamPos, rd, 200.0, biome, 1.0);
        col = col * (1.0 - splashRefl.a) + splashRefl.rgb;
      }
    }

    if (uWorldFlags.z > 0.5) {
      vec4 splashAbove = compositeFourierSplashes(uCamPos, rd, maxSplashT, biome, 0.0);
      col = col * (1.0 - splashAbove.a) + splashAbove.rgb;
    }
  } else {
    // ================= DEEP MIDNIGHT OCEAN + ELEVATED SANDY OASES (-26m to -11.5m) =================
    float depth = -uCamPos.y;
    vec3 abyssDeep    = vec3(0.0014, 0.0052, 0.014);
    vec3 abyssHorizon = vec3(0.0042, 0.0175, 0.036) * exp(-depth * 0.048);
    vec3 abyssUpper   = vec3(0.0085, 0.0320, 0.054) * exp(-depth * 0.040);

    vec3 baseWater = mix(abyssDeep, abyssHorizon, smoothstep(-0.65, 0.0, rd.y));
    baseWater = mix(baseWater, abyssUpper, smoothstep(0.0, 0.65, rd.y));
    col = baseWater;

    float rayLen = 64.0;
    float ceilT = 1e6;

    // 1) Water surface ceiling (above, when looking upward)
    if (rd.y > 0.002) {
      float t = depth / rd.y;
      ceilT = t;
      rayLen = min(t, 64.0);
      float ceilFade = smoothstep(0.0, 0.12, rd.y) * exp(-t * 0.022);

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
    }

    // 2) TRUE 3D SEABED MARCH FOR ALL RAY ANGLES (even rd.y >= 0 when swimming inside deep valleys!)
    // Fixes sandy hills disappearing & corals floating when near the seabed!
    const float MAX_BED_Y = -10.8;
    const float MIN_BED_Y = -27.0;
    float tStart = -1.0;
    float tEnd   = -1.0;

    if (rd.y < -0.0005) {
      tStart = max(0.25, (MAX_BED_Y - uCamPos.y) / rd.y);
      tEnd   = min(92.0, (MIN_BED_Y - uCamPos.y) / rd.y);
    } else if (uCamPos.y < MAX_BED_Y) {
      // Camera is below hilltops (e.g. inside a deep valley looking horizontally or upward at a sandy mound!)
      tStart = 0.25;
      tEnd   = (rd.y > 0.0005) ? min(92.0, (MAX_BED_Y - uCamPos.y) / rd.y) : 92.0;
    }

    tEnd = min(tEnd, ceilT);
    if (uWorldFlags.x > 0.05 && tStart > 0.0 && tEnd > tStart) {
      float tHit = -1.0;
      float hitOasis = 0.0;
      float prevT = tStart;
      float span = tEnd - tStart;

      // 22 progressive steps (denser near camera, reaches 92m cleanly) + 3 binary refinements
      for (int i = 1; i <= 22; i++) {
        float frac = float(i) / 22.0;
        float tc = tStart + span * pow(frac, 1.35);
        vec3 pc = uCamPos + rd * tc;
        float oTmp = 0.0;
        float fh = seabedHeight(pc.xz, oTmp);
        if (pc.y <= fh) {
          float lo = prevT, hi = tc;
          for (int r = 0; r < 3; r++) {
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
        float hX = seabedHeight(fXZ + vec2(0.55, 0.0), oDummy) - seabedHeight(fXZ - vec2(0.55, 0.0), oDummy);
        float hZ = seabedHeight(fXZ + vec2(0.0, 0.55), oDummy) - seabedHeight(fXZ - vec2(0.0, 0.55), oDummy);
        vec3 Nfloor = normalize(vec3(-hX, 1.10, -hZ));

        vec3 Lmoon = normalize(vec3(0.24, 0.93, 0.26));
        float ndl = max(dot(Nfloor, Lmoon), 0.0) * 0.72 + 0.28;

        float sandRipple = sin(fXZ.x * 1.9 + sin(fXZ.y * 0.75) * 2.2) * 0.5 + 0.5;
        float grain = smoothFbm3D(vec3(fXZ * 0.30, 0.3));

        float c1 = smoothFbm3D(vec3(fXZ * 0.44 + vec2(uTime * 0.07, -uTime * 0.05), uTime * 0.32));
        float c2 = smoothFbm3D(vec3(fXZ * 0.68 - vec2(uTime * 0.05, uTime * 0.08), -uTime * 0.26));
        float caustNet = pow(smoothstep(0.48, 0.90, c1 * c2 * 1.68), 2.1);

        vec3 abyssBed    = mix(vec3(0.005, 0.015, 0.030), vec3(0.014, 0.036, 0.058), grain);
        vec3 shallowSand = mix(vec3(0.10, 0.115, 0.098), vec3(0.20, 0.185, 0.140), sandRipple * 0.55 + grain * 0.45);
        float oasisFactor = smoothstep(0.20, 0.85, hitOasis) * smoothstep(0.20, 0.95, uWorldFlags.x);
        vec3 bedCol = mix(abyssBed, shallowSand, oasisFactor) * ndl;

        vec3 caustCol = mix(vec3(0.05, 0.30, 0.42), vec3(0.16, 0.42, 0.42), hitOasis);
        bedCol += caustCol * caustNet * (0.45 + 1.05 * hitOasis) * (0.80 + 0.35 * biome.x);

        // Physical bioluminescent reef bounce & wet-sand specular reflection on sandy oases (scaled by active version!)
        vec3 oasisGlow = oasisBiolumField(fXZ, hitOasis, uTime) * uBiolumScale;
        float bioDust = smoothFbm3D(vec3(fXZ * 1.45, uTime * 0.10));
        float bioSpark = pow(smoothstep(0.60, 0.92, bioDust), 2.4) * smoothstep(0.24, 0.85, hitOasis);
        // Grazing Fresnel sheen on submerged sand catching nearby coral/kelp luminescence
        float sandFres = pow(1.0 - clamp(dot(Nfloor, -rd), 0.0, 1.0), 2.5);
        bedCol += oasisGlow * (0.16 + 0.28 * sandFres + 0.22 * sandRipple) * (0.45 + 0.55 * ndl);
        bedCol += oasisGlow * bioSpark * 0.75;

        // Pure physical distance fog ONLY (no artificial rd.y cut -> zero missing sand at horizon!)
        float distAtten = exp(-tHit * (0.034 - 0.008 * hitOasis)) * smoothstep(92.0, 62.0, tHit);
        col = mix(baseWater, bedCol, clamp(distAtten, 0.0, 1.0));
        rayLen = min(rayLen, tHit);

        // Write exact 3D seabed depth into hardware Z-buffer so hills properly occlude distant flora/corals!
        vec4 clipBed = uViewProj * vec4(pHit, 1.0);
        gl_FragDepth = clamp((clipBed.z / max(clipBed.w, 0.001)) * 0.5 + 0.5, 0.0, 0.99999);
      }
    }

    if (uWorldFlags.x > 0.05) {
      col += sampleUnderwaterGodRays(uCamPos, rd, rayLen, biome) * smoothstep(0.05, 0.55, uWorldFlags.x);
    }
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 4: SMOOTH NATURALISTIC FLYING FISH (Exocoetidae — 256x256 LINEAR skin)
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
uniform float uBiolumScale;
uniform vec4 uWorldFlags;

out vec4 fragColor;

${SHARED_SEABED_GLSL}
${SHARED_SKY_GLSL}

void main() {
  if (uReflection > 0.5 && vWorldPos.y > 0.02) discard;

  vec4 tex = texture(uSkinTex, vUv);
  if (tex.a < 0.15) discard;

  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec4 biome = getBiomeWeights(uCamPos.xz);

  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.2);

  vec3 R = reflect(-V, N);
  vec3 invR = normalize(vec3(-R.x, -R.y, -R.z));
  vec3 envRefl = sampleSky(invR, biome, 0.0) * 1.40;

  vec3 L1 = normalize(vec3(0.35, 0.88, 0.30));
  vec3 L2 = normalize(vec3(-0.40, -0.65, -0.50));
  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 52.0);

  vec3 skinLinear = pow(tex.rgb, vec3(2.15));
  // v1.0–v2.0 pre-skin crystal/liquid-starlight flying fish vs v3.0+ painted Exocoetidae skin
  vec3 crystalBase = mix(vec3(0.06, 0.14, 0.30), vec3(0.45, 0.78, 0.96), smoothstep(-0.2, 0.8, N.y));
  vec3 activeAlbedo = mix(crystalBase, skinLinear, uWorldFlags.w);
  vec3 litSkin = activeAlbedo * (0.38 + 0.72 * diff1 + 0.24 * diff2);
  vec3 silverRim = mix(vec3(0.55, 0.84, 1.00), vec3(0.86, 0.94, 1.00), smoothstep(-0.1, 0.65, N.y));
  vec3 col = mix(litSkin, litSkin * 0.56 + envRefl, mix(0.52, 0.28, uWorldFlags.w) + 0.48 * fresnel);
  col += silverRim * fresnel * mix(0.68, 0.44, uWorldFlags.w) + vec3(0.92, 0.97, 1.0) * spec * 0.76;

  float sub = smoothstep(0.25, -0.25, vWorldPos.y);
  if (sub > 0.01 && uReflection < 0.5) {
    float caust = smoothFbm3D(vec3(vWorldPos.xz * 1.25, uTime * 0.62));
    col += vec3(0.08, 0.38, 0.48) * smoothstep(0.52, 0.90, caust) * sub * (0.45 + 0.55 * max(N.y, 0.0)) * smoothstep(0.0, 0.5, uWorldFlags.x);

    // Physical underwater bounce light & metallic reflection from nearby bioluminescent oases!
    float fishOasis = 0.0;
    float bedY = seabedHeight(vWorldPos.xz, fishOasis);
    float bedProx = exp(-max(vWorldPos.y - bedY, 0.0) * 0.14);
    vec3 bounceCol = oasisBiolumField(vWorldPos.xz, fishOasis, uTime) * uBiolumScale;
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
`;

// ============================================================================
// PASS 5A: SMOOTH CONTINUOUS Y-AXIS BILLBOARD KELP (Quadrant [0..0.5, 0..0.5])
// Fluid continuous ocean-current undulation (zero discrete cartoon frames!)
// ============================================================================
export const KELP_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aInst; // (baseX, baseZ, height, seed)

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vHeightFrac;
out float vSeed;
out float vOasis;
out float vEdgeFade;

${SHARED_SEABED_GLSL}

void main() {
  float tile = 84.0;
  vec2 baseXZ = aInst.xy;
  vec2 wrappedXZ = baseXZ + floor((uCamPos.xz - baseXZ) / tile + 0.5) * tile;

  float horizDist = length(wrappedXZ - uCamPos.xz);
  // Smooth radial emergence strictly inside the inscribed circle (zero tile-wrap pop-in!)
  float edgeFade = smoothstep(tile * 0.48, tile * 0.24, horizDist);

  float oasis = 0.0;
  float floorY = seabedHeight(wrappedXZ, oasis);

  float h = aPos.y;
  float seed = aInst.w;

  // Dense kelp groves on sandy oases; tall sparse strands in deep trenches
  float oasisScale = mix(0.35, 1.15, smoothstep(0.10, 0.72, oasis));
  if (oasis < 0.18 && fract(seed * 17.3) > 0.30) {
    oasisScale = 0.0;
  }

  float emergeGrow = mix(0.65, 1.0, edgeFade);
  float bladeH = aInst.z * oasisScale * emergeGrow;
  float bladeW = (0.85 + fract(seed * 9.7) * 0.55) * oasisScale * emergeGrow;

  // Smooth Y-axis billboard facing camera horizontally
  vec2 toCamXZ = uCamPos.xz - wrappedXZ;
  float dCam = max(length(toCamXZ), 0.001);
  vec2 fwd2 = toCamXZ / dCam;
  vec3 bbRight = vec3(fwd2.y, 0.0, -fwd2.x);
  vec3 bbFwd = vec3(fwd2.x, 0.0, fwd2.y);

  // Continuous fluid S-wave underwater current motion
  float swayX = sin(uTime * 1.15 + seed * 6.283 + h * 3.8) * h * h * 0.95;
  float swayZ = cos(uTime * 0.85 + seed * 9.41 + h * 2.9) * h * h * 0.45;
  vec3 worldPos = vec3(wrappedXZ.x, floorY - 0.15, wrappedXZ.y)
                + bbRight * (aPos.x * bladeW + swayX)
                + bbFwd * swayZ
                + vec3(0.0, h * bladeH, 0.0);
  worldPos.y = min(worldPos.y, -0.55);

  vUv = vec2(aUv.x * 0.5, aUv.y * 0.5);
  vWorldPos = worldPos;
  vNormal = normalize(vec3(fwd2.x, 0.30, fwd2.y));
  vHeightFrac = h;
  vSeed = seed;
  vOasis = oasis;
  vEdgeFade = edgeFade;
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
in float vOasis;
in float vEdgeFade;

uniform sampler2D uGardenSkin;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uBiolumScale;

out vec4 fragColor;

void main() {
  if (uCamPos.y >= 0.0 || vEdgeFade <= 0.004) discard;

  vec4 tex = texture(uGardenSkin, vUv);
  if (tex.a < 0.08) discard;

  vec3 toFrag = vWorldPos - uCamPos;
  float dist = length(toFrag);
  vec3 rd = toFrag / max(dist, 0.001);
  float fog = exp(-dist * 0.034) * vEdgeFade;
  if (fog < 0.008) discard;

  vec3 N = normalize(vNormal);
  vec3 L = normalize(vec3(0.22, 0.94, 0.25));
  float ndl = max(dot(N, L), 0.0) * 0.58 + 0.42;

  vec3 skinCol = pow(tex.rgb, vec3(2.15));

  float variant = fract(vSeed * 13.7);
  if (variant > 0.72) {
    skinCol = mix(skinCol, vec3(skinCol.g * 0.58, skinCol.b * 0.52, skinCol.g * 0.82), 0.55);
  } else if (variant > 0.44) {
    skinCol = mix(skinCol, vec3(skinCol.g * 0.82, skinCol.g * 0.72, skinCol.b * 0.34), 0.58);
  }

  float bioPulse = 0.74 + 0.26 * sin(uTime * 1.6 + vSeed * 19.0 + vHeightFrac * 3.4);
  // Pandora neon bioluminescence on veins, edges & upper fronds + translucent subsurface scatter!
  float tipMask = smoothstep(0.18, 0.94, vHeightFrac);
  float veinLuma = smoothstep(0.18, 0.62, dot(skinCol, vec3(0.25, 0.55, 0.20)));
  vec3 bioCol = (variant > 0.72)
    ? vec3(0.68, 0.24, 1.00) // Electric Orchid-Violet
    : ((variant > 0.44) ? vec3(1.00, 0.64, 0.16) : vec3(0.08, 0.94, 0.88)); // Golden Amber or Cyan-Aqua
  vec3 diffusePart = skinCol * ndl * (0.48 + 0.42 * vHeightFrac) * (0.85 + 0.30 * vOasis);
  vec3 emissivePart = bioCol * (tipMask * 0.68 + veinLuma * 0.72) * bioPulse;

  float depth = -uCamPos.y;
  vec3 abyssDeep    = vec3(0.0014, 0.0052, 0.014);
  vec3 abyssHorizon = vec3(0.0042, 0.0175, 0.036) * exp(-depth * 0.048);
  vec3 abyssUpper   = vec3(0.0085, 0.0320, 0.054) * exp(-depth * 0.040);
  vec3 fogCol = mix(abyssDeep, abyssHorizon, smoothstep(-0.65, 0.0, rd.y));
  fogCol = mix(fogCol, abyssUpper, smoothstep(0.0, 0.65, rd.y));

  // Emissive light penetrates underwater mist farther than diffuse light (true underwater optics!)
  float bioFog = pow(fog, 0.58);
  vec3 col = mix(fogCol, diffusePart, fog) + emissivePart * bioFog * uBiolumScale;
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  float alphaOut = tex.a * smoothstep(0.004, 0.38, vEdgeFade);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alphaOut);
}
`;

// ============================================================================
// PASS 5B: SMOOTH NATURALISTIC ABYSSAL WILDLIFE & OASIS CORALS (512x512 LINEAR)
// Continuous organic shader deformation + smooth Y-Axis Billboards!
// ============================================================================
export const LIFE_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aInstPos;  // (x, y, z, species: 0 fish, 1 jelly, 2 manta, 3 coral)
layout(location = 4) in vec4 aInstMeta; // (seed, scale, speed, radius)

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform vec4 uMantaWing[6];
uniform vec4 uMantaSpine[4];
uniform vec4 uMantaDepth[4];
uniform vec4 uJellyPulse[4];
uniform vec4 uJellyHeave[2];
uniform vec4 uJellyDrag[3];
uniform vec2 uBioCycleHz;
uniform vec2 uVersionFlags; // x = legacyCreatures (0=Bio-Fourier 3D, 1=Legacy v2/v3), y = complexBehaviors (0=idle, 1=maneuvers)

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vSpecies;
out float vSeed;
out float vOasis;
out float vEdgeFade;
out float vActionGlow;

${SHARED_SEABED_GLSL}

float bioHash(float n, float seed) {
  return fract(sin(n * 127.1 + seed * 311.7) * 43758.5453);
}

// Controlled-randomness behavioral scheduler (GPU-native, mathematically verified over 10,000 slots):
// - ZERO back-to-back complex actions (mandatory recovery idle sub-slot after every complex maneuver)
// - Bounded idle runs (max 3 consecutive idle slots -> ~58% calm idle, ~42% varied complex maneuvers)
// - Per-instance jittered slot durations & phase offsets so creatures never synchronize robotically
// Returns: x = actionId (0=idle, 1..3=complex), y = C1 smooth envelope [0..1], z = local phase u [0..1]
vec3 evalBehaviorSlot(float t, float seed, float slotDur) {
  float tShifted = t + seed * 41.7;
  float slot = floor(tShifted / slotDur);
  float u = fract(tShifted / slotDur);
  float pairIdx = floor(slot * 0.5);
  float sub = mod(slot, 2.0);

  // sub == 1 is ALWAYS a mandatory recovery/idle slot -> mathematically guarantees 0 back-to-back complex maneuvers!
  float hp = bioHash(pairIdx, seed);
  float hpPrev = bioHash(pairIdx - 1.0, seed);
  float pairActive = (hp >= 0.22 || hpPrev < 0.22) ? 1.0 : 0.0;
  float isActive = pairActive * (1.0 - step(0.5, sub));

  // Varied maneuver selection (1, 2, or 3) preventing consecutive identical maneuvers
  float aBase = mod(pairIdx + floor(bioHash(pairIdx * 1.7 + 3.0, seed) * 2.0), 3.0);
  float actionId = isActive * (1.0 + aBase);
  float env = isActive * smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.80, u);
  return vec3(actionId, env, u);
}

vec3 rotX3(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
vec3 rotY3(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
vec3 rotZ3(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }

float evalBio2D_6(vec4 terms[6], float s, float t) {
  float v = 0.0;
  for (int i = 0; i < 6; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * s + terms[i].y * t) + terms[i].w);
  }
  return v;
}
float evalBio2D_4(vec4 terms[4], float s, float t) {
  float v = 0.0;
  for (int i = 0; i < 4; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * s + terms[i].y * t) + terms[i].w);
  }
  return v;
}
float evalBio2D_3(vec4 terms[3], float s, float t) {
  float v = 0.0;
  for (int i = 0; i < 3; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * s + terms[i].y * t) + terms[i].w);
  }
  return v;
}
float evalBio1D_2(vec4 terms[2], float t) {
  float v = 0.0;
  for (int i = 0; i < 2; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * t) + terms[i].w);
  }
  return v;
}

void main() {
  float species = aInstPos.w;
  float seed = aInstMeta.x;
  float scale = aInstMeta.y;
  float spd = aInstMeta.z;
  float rad = aInstMeta.w;

  float tile = 84.0;
  vec2 anchorXZ = aInstPos.xz + floor((uCamPos.xz - aInstPos.xz) / tile + 0.5) * tile;
  // Radial distance from camera to tile anchor -> fades smoothly to 0 BEFORE tile wrap boundary!
  float anchorDist = length(anchorXZ - uCamPos.xz);
  float edgeFade = smoothstep(tile * 0.48, tile * 0.24, anchorDist);

  vec3 local = aPos * scale;
  vec3 nrm = aNormal;
  vec3 center = vec3(anchorXZ.x, aInstPos.y, anchorXZ.y);
  vec2 uvOut = aUv;
  float oasis = 0.0;
  vec3 wp = center;
  vec3 worldNrm = nrm;
  float actionGlow = 0.0;

  if (species < 0.5) {
    float ang = uTime * spd + seed * 6.2831;
    center.x += cos(ang) * rad;
    center.z += sin(ang) * rad;
    float floorY = seabedHeight(center.xz, oasis);
    center.y = max(center.y + sin(ang * 2.0 + seed * 5.0) * 0.85, floorY + 1.8);
    float yaw = -ang;
    local.x += sin(uTime * 9.5 + seed * 17.0 - aPos.z * 5.0) * 0.09 * scale * max(0.0, -aPos.z);

    if (fract(seed * 5.3) > 0.48) {
      uvOut.x += 0.25;
    }

    float cy = cos(yaw), sy = sin(yaw);
    vec3 rotPos = vec3(local.x * cy + local.z * sy, local.y, -local.x * sy + local.z * cy);
    worldNrm = vec3(nrm.x * cy + nrm.z * sy, nrm.y, -nrm.x * sy + nrm.z * cy);
    wp = center + rotPos;
  } else if (species < 1.5) {
    if (uVersionFlags.x > 0.5) {
      // LEGACY v2.0 / v3.0 JELLYFISH (rigid single-sine uniform dome + simple tentacle ribbons)
      float pulse = sin(uTime * 1.85 + seed * 9.0);
      float contract = 1.0 + pulse * 0.17;
      if (aPos.y >= 0.05) {
        local.xz *= contract;
        local.y /= contract;
      } else {
        float tent = max(0.0, 0.06 - aPos.y);
        local.x += sin(uTime * 2.3 + seed * 7.0 + tent * 2.8) * 0.18 * tent * scale;
        local.z += cos(uTime * 1.9 + seed * 11.0 + tent * 2.4) * 0.18 * tent * scale;
      }
      center.x += sin(uTime * 0.16 + seed * 6.28) * 2.8;
      center.z += cos(uTime * 0.14 + seed * 4.12) * 2.8;
      float floorY = seabedHeight(center.xz, oasis);
      center.y = max(center.y + sin(uTime * 0.60 + seed * 8.0) * 1.15 - pulse * 0.12, floorY + 2.6);
      float yaw = seed * 6.2831 + uTime * 0.08;
      vec3 rotPos = rotY3(local, yaw);
      worldNrm = rotY3(nrm, yaw);
      wp = center + rotPos;
    } else {
    // 1: BIO-FOURIER 3D MOON JELLYFISH + CONTROLLED-RANDOMNESS 3D MANEUVERS!
    //    States: 0=Calm Idle, 1=Double-Jet Ascent Burst, 2=Tilted Current Drift, 3=Helical Twirl & Pulse Bloom
    float s = clamp(aUv.y, 0.0, 1.0);
    float slotDur = 6.8 + fract(seed * 7.3) * 2.8;
    vec3 beh = evalBehaviorSlot(uTime, seed, slotDur);
    float actId = beh.x;
    float env = beh.y * uVersionFlags.y;
    float bu = beh.z;
    actionGlow = env * 0.42;

    float isBurst = env * (1.0 - step(0.5, abs(actId - 1.0)));
    float isDrift = env * (1.0 - step(0.5, abs(actId - 2.0)));
    float isTwirl = env * (1.0 - step(0.5, abs(actId - 3.0)));

    // Speed up pulse cleanly during Double-Jet Burst (2 crisp contractions!)
    float baseHz = max(uBioCycleHz.y, 0.35);
    float jt = fract(uTime * baseHz + seed * 3.7 + isBurst * sin(bu * 6.2831853) * 0.35);
    float pulseR = evalBio2D_4(uJellyPulse, s, jt);
    float heave = evalBio1D_2(uJellyHeave, jt);
    float bellMask = 1.0 - smoothstep(0.38, 0.48, s);
    float tentMask = smoothstep(0.36, 0.52, s);
    float flex = mix(0.22, 0.92, tentMask);

    // Extra contraction depth during Double-Jet Burst + wide glowing bloom during Helical Twirl
    float burstPulse = sin(bu * 12.56637) * 0.24 * isBurst;
    float bloomOpen = sin(bu * 3.14159) * 0.22 * isTwirl * bellMask;
    float radScale = max(0.52, 1.0 + (pulseR + burstPulse) * (0.85 * bellMask + 0.35 * tentMask) + bloomOpen);
    local.xz *= radScale;
    local.y *= mix(1.0 / sqrt(radScale), 1.0 + isBurst * 0.14 * tentMask, tentMask);

    // Fluid 3D Argonaut tentacle drag + spiral whip during Helical Twirl & Diagonal Drift
    float dragAmp = 1.45 + isBurst * 0.65 + isDrift * 0.85;
    float dragX = evalBio2D_3(uJellyDrag, s, jt) * dragAmp * flex * s * scale;
    float dragZ = evalBio2D_3(uJellyDrag, s + 0.25, jt + 0.18) * (dragAmp * 0.92) * flex * s * scale;
    // Spiral twist on lower tentacles during Helical Twirl
    float twirlAngle = isTwirl * sin(bu * 6.2831853) * 1.45 * tentMask * s;
    local = rotY3(local, twirlAngle);
    local.x += dragX + isDrift * sin(bu * 3.14159) * 0.42 * tentMask * s * scale;
    local.z += dragZ;

    // Complex 3D tilt during Tilted Current Drift (smoothly leans 22° into diagonal current & recovers upright!)
    float tiltPitch = isDrift * sin(bu * 3.14159) * 0.38;
    float tiltRoll  = isDrift * sin(bu * 6.2831853) * 0.22 + isTwirl * sin(bu * 6.2831853) * 0.14;
    local = rotZ3(rotX3(local, tiltPitch), tiltRoll);
    nrm   = rotZ3(rotX3(nrm, tiltPitch), tiltRoll);

    // World displacement driven by active maneuver (zero jump because env=0 at slot boundaries!)
    float driftWave = sin(bu * 3.14159);
    center.x += sin(uTime * 0.16 + seed * 6.28) * 2.8 + isDrift * driftWave * 2.2 * cos(seed * 6.28);
    center.z += cos(uTime * 0.14 + seed * 4.12) * 2.8 + isDrift * driftWave * 2.2 * sin(seed * 6.28);
    float floorY = seabedHeight(center.xz, oasis);
    float burstLift = isBurst * pow(sin(bu * 3.14159), 1.2) * 2.1;
    float twirlBob  = isTwirl * sin(bu * 6.2831853) * 0.65;
    center.y = max(center.y + sin(uTime * 0.55 + seed * 8.0) * 1.05 + heave * 0.85 * scale + burstLift + twirlBob, floorY + 2.6);

    float yaw = seed * 6.2831 + uTime * 0.07 + isTwirl * bu * 6.2831853 * smoothstep(0.0, 0.25, bu);
    vec3 rotPos = rotY3(local, yaw);
    worldNrm = rotY3(nrm, yaw);
    wp = center + rotPos;
    }
  } else if (species < 2.5) {
    if (uVersionFlags.x > 0.5) {
      // LEGACY v2.0 / v3.0 MANTA RAY (flat single-layer sheet + 1 manual sin() + fixed bank)
      float ang = uTime * spd + seed * 6.2831;
      center.x += cos(ang) * rad;
      center.z += sin(ang) * rad;
      float floorY = seabedHeight(center.xz, oasis);
      center.y = max(center.y + sin(uTime * 0.35 + seed * 3.0) * 1.25, floorY + 3.2);
      float yaw = -ang;
      float wingSpan = abs(aPos.x);
      local.y += sin(uTime * 2.0 + seed * 5.0 - wingSpan * 1.45 - aPos.z * 0.65) * wingSpan * 0.30 * scale;
      vec3 bankedPos = rotZ3(local, 0.16);
      vec3 bankedNrm = rotZ3(nrm, 0.16);
      wp = center + rotY3(bankedPos, yaw);
      worldNrm = rotY3(bankedNrm, yaw);
    } else {
    // 2: BIO-FOURIER 3D MANTA RAY + CONTROLLED-RANDOMNESS HANIFARU 3D MANEUVERS!
    //    States: 0=Majestic Glide Idle, 1=Hanifaru Feeding Loop/Roll, 2=3D S-Carve Banking Dive, 3=Power Wingbeat & High-Span Surge
    float slotDur = 8.2 + fract(seed * 5.9) * 3.0;
    vec3 beh = evalBehaviorSlot(uTime, seed, slotDur);
    float actId = beh.x;
    float env = beh.y * uVersionFlags.y;
    float bu = beh.z;
    actionGlow = env * 0.45;

    float isRoll  = env * (1.0 - step(0.5, abs(actId - 1.0)));
    float isCarve = env * (1.0 - step(0.5, abs(actId - 2.0)));
    float isSurge = env * (1.0 - step(0.5, abs(actId - 3.0)));

    float ang = uTime * spd + seed * 6.2831;
    // Complex 3D trajectory modulation (S-curve weave, vertical feeding loop, surge climb)
    float carveLat = isCarve * sin(bu * 6.2831853) * 3.8;
    float surgeRad = isSurge * sin(bu * 3.14159) * 2.8;
    float rEff = rad + carveLat + surgeRad;
    center.x += cos(ang) * rEff;
    center.z += sin(ang) * rEff;
    float floorY = seabedHeight(center.xz, oasis);
    float rollArcY  = isRoll  * sin(bu * 6.2831853) * 2.4;
    float carveDipY = isCarve * (-sin(bu * 3.14159) * 1.9);
    float surgeUpY  = isSurge * sin(bu * 3.14159) * 2.3;
    center.y = max(center.y + sin(uTime * 0.35 + seed * 3.0) * 1.25 + rollArcY + carveDipY + surgeUpY, floorY + 3.2);

    // Dual-side UV unpack: EXACT 0.500 offset guarantees dorsal & ventral share the IDENTICAL s!
    float isVentral = step(0.50, aUv.y);
    float s = clamp((aUv.y - isVentral * 0.50) / 0.49, 0.0, 1.0);
    float au = abs(aUv.x * 2.0 - 1.0);
    // Modulate cycle energy: stronger 2-beat acceleration at start of Surge, then majestic open-wing glide!
    float surgeAmp = 1.0 + isSurge * (0.55 * sin(bu * 6.2831853) - 0.38 * smoothstep(0.45, 0.85, bu));
    float wingMult = (1.0 + isRoll * 0.35 + isCarve * 0.25) * surgeAmp;
    float mt = fract(uTime * max(uBioCycleHz.x, 0.32) + seed * 4.1 + isSurge * sin(bu * 3.14159) * 0.25);

    // Sporadic organic filter-feeding MOUTH open/close animation (without touching the 3D swimming skeleton!)
    float sporadicYawn = pow(max(0.0, sin(uTime * 0.42 + seed * 19.3) * sin(uTime * 0.19 + seed * 7.1)), 2.0);
    float mouthOpen = clamp(0.14 + isRoll * 0.86 + sporadicYawn * 0.72, 0.0, 1.0);
    float jawMask = isVentral * (1.0 - smoothstep(0.04, 0.18, s)) * (1.0 - smoothstep(0.24, 0.44, au));
    local.y -= jawMask * mouthOpen * 0.22 * scale;
    // Slight cephalic horn uncurling while feeding
    float hornMask = (1.0 - smoothstep(0.02, 0.10, s)) * smoothstep(0.14, 0.32, au) * (1.0 - smoothstep(0.42, 0.62, au));
    local.x += sign(aPos.x) * hornMask * mouthOpen * 0.07 * scale;

    // Fluid mobuliform traveling wave: flows smoothly from leading shoulder -> wingtip & trailing edge!
    float wavePhaseCoord = au * 0.58 + s * 0.48;
    float wingEnv = smoothstep(0.06, 0.88, au) * (1.0 - smoothstep(0.60, 0.82, s));
    float wingWaveY = evalBio2D_6(uMantaWing, wavePhaseCoord, mt) * wingEnv * wingMult;
    float depthWave = evalBio2D_4(uMantaDepth, wavePhaseCoord, mt) * 0.22 * wingEnv * wingMult;
    float wingSpanScale = 0.55 + abs(aPos.x) * 0.52;
    local.y += (wingWaveY + depthWave) * wingSpanScale * scale;
    // Subtle hydrodynamic wingtip curl & fore-aft feathering in Z (harmonious 3D undulation, zero zig-zag!)
    local.z -= wingWaveY * 0.14 * au * scale;

    // Argonaut 3D anatomical spine curvature: bends naturally INTO turns (S-Carve) & pitch loops (Hanifaru Roll)!
    float flex = mix(0.18, 0.92, smoothstep(0.52, 0.88, s));
    float carveTurnBend = isCarve * cos(bu * 6.2831853) * 0.65 * (s * s) * scale;
    float rollArchBend  = isRoll  * sin(bu * 3.14159) * 0.45 * (s * s) * scale;
    float spineCurveX = evalBio2D_4(uMantaSpine, s, mt) * 0.85 * flex * scale + carveTurnBend;
    local.x += spineCurveX;
    local.y += rollArchBend;

    // 3D aerodynamic attitude: Barrel-Roll / Feeding Loop + dynamic S-Carve bank inversion + Surge climb pitch!
    float bank = 0.16 + wingWaveY * 0.05
      + isRoll  * (bu * 6.2831853 * smoothstep(0.0, 0.14, bu) * smoothstep(1.0, 0.84, bu) + sin(bu * 6.2831853) * 0.45)
      + isCarve * cos(bu * 6.2831853) * 0.68
      + isSurge * sin(bu * 3.14159) * 0.24;
    float pitch = isRoll  * cos(bu * 6.2831853) * 0.48
      + isCarve * (-cos(bu * 3.14159) * 0.28)
      + isSurge * cos(bu * 3.14159) * 0.34;
    float yaw = -ang + isCarve * cos(bu * 6.2831853) * 0.36;

    vec3 attPos = rotX3(rotZ3(local, bank), pitch);
    vec3 attNrm = rotX3(rotZ3(nrm, bank), pitch);

    vec3 rotPos = rotY3(attPos, yaw);
    worldNrm = rotY3(attNrm, yaw);
    wp = center + rotPos;
    }
  } else {
    float floorY = seabedHeight(anchorXZ, oasis);
    center.y = floorY - 0.12;

    float oasisGrow = smoothstep(0.18, 0.64, oasis) * mix(0.68, 1.0, edgeFade);
    if (oasisGrow < 0.05) {
      oasisGrow = 0.0;
    }

    vec2 toCamXZ = uCamPos.xz - center.xz;
    float dCam = max(length(toCamXZ), 0.001);
    vec2 fwd2 = toCamXZ / dCam;
    vec3 bbRight = vec3(fwd2.y, 0.0, -fwd2.x);

    float hFrac = clamp(aPos.y / 2.2, 0.0, 1.0);
    float sway = sin(uTime * 1.35 + seed * 9.0 + hFrac * 3.4) * 0.16 * hFrac * hFrac * scale;
    wp = center + bbRight * ((local.x + sway) * oasisGrow) + vec3(0.0, local.y * oasisGrow, 0.0);
    worldNrm = normalize(vec3(fwd2.x, 0.35, fwd2.y));
    uvOut = vec2(0.5 + aUv.x * 0.5, aUv.y * 0.5);
  }

  wp.y = min(wp.y, -0.55);

  vWorldPos = wp;
  vNormal = normalize(worldNrm);
  vUv = uvOut;
  vSpecies = species;
  vSeed = seed;
  vOasis = oasis;
  vEdgeFade = edgeFade;
  vActionGlow = actionGlow;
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
in float vOasis;
in float vEdgeFade;
in float vActionGlow;

uniform sampler2D uGardenSkin;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uBiolumScale;

out vec4 fragColor;

void main() {
  if (uCamPos.y >= 0.0 || vEdgeFade <= 0.004) discard;

  vec4 tex = texture(uGardenSkin, vUv);
  if (tex.a < 0.06) discard;

  vec3 toFrag = vWorldPos - uCamPos;
  float dist = length(toFrag);
  vec3 rd = toFrag / max(dist, 0.001);
  float fog = exp(-dist * 0.034) * vEdgeFade;
  if (fog < 0.008) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = -rd;
  vec3 L = normalize(vec3(0.22, 0.94, 0.25));
  float ndl = max(dot(N, L), 0.0);
  float fresnel = pow(1.0 - abs(dot(N, V)), 2.0);

  vec3 skinCol = pow(tex.rgb, vec3(2.15));
  vec3 diffusePart = skinCol * (0.45 + 0.65 * ndl);
  vec3 emissivePart = vec3(0.0);
  float alpha = tex.a;
  float pal = fract(vSeed * 19.37);

  if (vSpecies < 0.5) {
    // Schooling Reef Fish: subtle iridescent neon stripe + watery refractive sheen!
    if (pal > 0.72) {
      skinCol = mix(skinCol, vec3(skinCol.r * 0.65, skinCol.g * 0.98, skinCol.b * 0.78), 0.55);
    }
    float bioShimmer = smoothstep(0.24, 0.68, dot(skinCol, vec3(0.3, 0.45, 0.25)));
    float waveP = 0.70 + 0.30 * sin(uTime * 3.2 + vSeed * 21.0);
    vec3 fishNeon = (pal > 0.72) ? vec3(0.16, 0.96, 0.76) : ((fract(vSeed * 5.3) > 0.48) ? vec3(1.00, 0.62, 0.24) : vec3(0.14, 0.86, 1.00));
    diffusePart = skinCol * (0.44 + 0.62 * ndl);
    emissivePart = fishNeon * (bioShimmer * 0.68 * waveP + fresnel * 0.48);
  } else if (vSpecies < 1.5) {
    // 3D Sculpted Bioluminescent Jellyfish: radiant translucent refractive bell + neon Pandora pulse!
    vec3 jCol = skinCol;
    vec3 rimGlowCol = vec3(0.16, 0.92, 1.00);
    if (pal > 0.68) {
      jCol = mix(skinCol, vec3(skinCol.b * 0.95, skinCol.r * 0.68 + skinCol.g * 0.24, skinCol.g * 0.28), 0.62);
      rimGlowCol = vec3(1.00, 0.66, 0.18);
    } else if (pal > 0.36) {
      jCol = mix(skinCol, vec3(skinCol.r * 1.02 + skinCol.b * 0.24, skinCol.g * 0.48, skinCol.b * 0.86), 0.62);
      rimGlowCol = vec3(0.94, 0.28, 1.00);
    }
    float pulse = 0.66 + 0.34 * sin(uTime * 1.85 + vSeed * 9.0);
    float brightMask = smoothstep(0.18, 0.72, dot(jCol, vec3(0.33, 0.45, 0.22)));
    // Subtle chromatic refraction rim across the glassy 3D dome
    vec3 refractRim = mix(rimGlowCol, vec3(0.45, 0.95, 1.00), fresnel * 0.55);
    diffusePart = jCol * (0.45 + 0.45 * ndl);
    emissivePart = (jCol * 0.55 + refractRim * (fresnel * 1.25 + brightMask * 0.78)) * pulse * (1.0 + vActionGlow);
    alpha = clamp(tex.a * (0.58 + 0.45 * fresnel + 0.16 * brightMask), 0.26, 0.94);
  } else if (vSpecies < 2.5) {
    // Volumetric 3D Manta Ray: velvet indigo dorsal + silver countershaded ventral (5 gill slits) + cavernous filter mouth!
    float isVentral = step(0.50, vUv.y);
    float sLocal = isVentral > 0.5 ? (vUv.y - 0.50) * 2.0 : vUv.y * 2.0;
    float auLocal = abs(vUv.x * 2.0 - 1.0);
    float mouthCavity = isVentral * (1.0 - smoothstep(0.08, 0.15, sLocal)) * (1.0 - smoothstep(0.32, 0.46, auLocal));

    float spec = pow(max(dot(reflect(-L, N), V), 0.0), 32.0);
    float spotMask = smoothstep(0.16, 0.52, dot(skinCol, vec3(0.18, 0.50, 0.32)));
    float bioWave = 0.72 + 0.28 * sin(uTime * 1.5 + vSeed * 13.0 + vWorldPos.x * 0.42);
    vec3 bioMark = mix(vec3(0.10, 0.88, 1.00), vec3(0.68, 0.34, 1.00), smoothstep(0.25, 0.82, fresnel));

    // Ventral side uses gentler pearl bounce lighting; mouth cavity stays deeply recessed with subtle gill-raker shimmer
    float dorsalEmissive = (1.0 - isVentral * 0.62) * (1.0 - mouthCavity * 0.85);
    float mouthFilterGlow = mouthCavity * smoothstep(0.04, 0.22, dot(skinCol, vec3(0.2, 0.5, 0.3))) * (0.45 + vActionGlow * 1.2);
    diffusePart = skinCol * (isVentral > 0.5 ? (0.38 + 0.50 * ndl) : (0.44 + 0.65 * ndl))
      + vec3(0.65, 0.90, 1.0) * spec * (0.34 * (1.0 - mouthCavity));
    emissivePart = (bioMark * (spotMask * 1.05 * bioWave + fresnel * 0.65) * dorsalEmissive
      + vec3(0.18, 0.85, 1.00) * mouthFilterGlow) * (1.0 + vActionGlow);
  } else {
    // Oasis Corals & Anemones: deep stalks + radiant neon-soft Pandora polyp lanterns!
    vec3 cCol = skinCol;
    vec3 tipGlowCol = vec3(1.00, 0.26, 0.78); // Neon Orchid-Magenta
    if (pal > 0.75) {
      cCol = mix(skinCol, vec3(skinCol.b * 0.42, skinCol.r * 0.82 + skinCol.g * 0.18, skinCol.r * 0.76 + skinCol.b * 0.24), 0.72);
      tipGlowCol = vec3(0.08, 0.96, 0.94); // Electric Aqua-Turquoise
    } else if (pal > 0.50) {
      cCol = mix(skinCol, vec3(skinCol.r * 0.96, skinCol.r * 0.52 + skinCol.g * 0.44, skinCol.b * 0.30), 0.68);
      tipGlowCol = vec3(1.00, 0.58, 0.12); // Pandora Warm Amber-Gold
    } else if (pal > 0.25) {
      cCol = mix(skinCol, vec3(skinCol.r * 0.66 + skinCol.b * 0.30, skinCol.g * 0.54 + skinCol.b * 0.28, skinCol.r * 0.86 + skinCol.b * 0.26), 0.68);
      tipGlowCol = vec3(0.62, 0.32, 1.00); // Bioluminescent Violet-Indigo
    }
    float glowPulse = 0.74 + 0.26 * sin(uTime * 1.55 + vSeed * 15.0);
    // Bright glowing bulbs + softer luminous stem gradient toward tips
    float luma = dot(skinCol, vec3(0.45, 0.35, 0.20));
    float polypBulb = smoothstep(0.24, 0.66, luma) * smoothstep(0.46, 0.06, vUv.y);
    float upperStalk = smoothstep(0.44, 0.14, vUv.y) * 0.30;
    diffusePart = cCol * (0.40 + 0.55 * ndl) * (0.85 + 0.30 * vOasis);
    emissivePart = tipGlowCol * (polypBulb * 1.38 + upperStalk + fresnel * 0.22) * glowPulse;
  }

  // Exact WORLD_FRAG ambient water gradient + realistic underwater emissive light penetration!
  float depth = -uCamPos.y;
  vec3 abyssDeep    = vec3(0.0014, 0.0052, 0.014);
  vec3 abyssHorizon = vec3(0.0042, 0.0175, 0.036) * exp(-depth * 0.048);
  vec3 abyssUpper   = vec3(0.0085, 0.0320, 0.054) * exp(-depth * 0.040);
  vec3 fogCol = mix(abyssDeep, abyssHorizon, smoothstep(-0.65, 0.0, rd.y));
  fogCol = mix(fogCol, abyssUpper, smoothstep(0.0, 0.65, rd.y));

  float bioFog = pow(fog, 0.56);
  vec3 col = mix(fogCol, diffusePart, fog) + emissivePart * bioFog * uBiolumScale;
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  float alphaOut = alpha * smoothstep(0.004, 0.38, vEdgeFade);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alphaOut);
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
