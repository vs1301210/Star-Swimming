// GLSL ES 3.00 — Star Swimming
// - 100% seamless underwater horizon (ZERO horizontal line!) + Abyssal Garden ecosystem
// - Real 2D Shallow-Water Wave Equation PDE (ping-pong GPU heightfield)
// - Artifact-free continuous 3D dynamic night sky (Aurora Borealis, rotating Black Hole & Spiral Galaxy)
// - Articulated Skin-Atlas Crystal Flying Fish (assets/fish_skin.png + crystal inverse-mirror shader)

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

  float hNext = (2.0 * hCurr - hPrev + laplacian * 1.48) * 0.986;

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
    energy = max(energy, gauss * abs(uSplashImpulse) * 1.15);
  }

  float surfProx = exp(-abs(uFishHeight) * 1.1);
  if (surfProx > 0.05) {
    float wakeR = 0.018;
    float wake = exp(-d2 / (wakeR * wakeR));
    float rippleOsc = sin(uTime * 10.0) * 0.022 * surfProx * clamp(uFishSpeed * 0.09, 0.2, 1.4);
    hNext += wake * rippleOsc;
  }

  energy = clamp(energy * 0.955 + abs(laplacian) * 0.65, 0.0, 1.0) * sponge;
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

  // Gravitationally-lensed Black Hole (Northeast)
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

  // Continuous 3D Gyroid Milky Way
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

  // Rotating Spiral Galaxy (Northwest)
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

  // Multi-depth artifact-free 3D parallax stars
  vec3 stars = vec3(0.0);
  stars += starLayerClean(deepDir, 120.0, 0.24, 0.55 + band * 0.35);
  stars += starLayerClean(midDir + vec3(0.37, 0.19, 0.71), 72.0, 0.20, 0.85);
  if (detail > 0.5) {
    stars += starLayerClean(nearDir + vec3(0.61, 0.23, 0.47), 38.0, 0.12, 1.05);
  }
  stars *= (1.0 - dustRift * 0.45);
  sky += stars;

  sky = sky * bhShadow + bhGlow;

  // Continuous Breathing 3D Aurora Borealis
  if (elev > 0.015) {
    float domeDist = 1.0 / (elev + 0.18);
    vec2 aCoord = rawDir.xz * domeDist * 0.72 + uCamPos.xz * 0.0022;

    float flow1 = smoothFbm3D(vec3(aCoord * 1.15, uTime * 0.085));
    float flow2 = smoothFbm3D(vec3(aCoord * 2.35 + vec2(flow1 * 0.8, -uTime * 0.06), uTime * 0.055));

    float ribbonField = sin(aCoord.y * 2.1 + aCoord.x * 0.85 + flow1 * 3.8 + uTime * 0.14);
    float curtain = exp(-pow(ribbonField * 2.4, 2.0));

    float rayAngle = smoothFbm3D(vec3(aCoord * 4.8 - vec2(0.0, elev * 1.6), uTime * 0.11));
    float rays = smoothstep(0.28, 0.82, rayAngle * 0.65 + flow2 * 0.35);

    float vertProfile = smoothstep(0.02, 0.16, elev) * (1.0 - smoothstep(0.38, 0.88, elev));
    float colorGrad = smoothstep(0.10, 0.52, elev + (flow2 - 0.5) * 0.16);

    vec3 aurLow  = mix(vec3(0.06, 0.84, 0.60), vec3(0.14, 0.74, 0.92), biome.y * 0.55);
    vec3 aurHigh = mix(vec3(0.44, 0.18, 0.78), vec3(0.72, 0.24, 0.52), biome.y * 0.45 + biome.w * 0.35);
    vec3 aurCol  = mix(aurLow, aurHigh, colorGrad);

    vec3 aurora = aurCol * curtain * rays * vertProfile * 0.78;
    sky += aurora;

    if (uCloudStrength > 0.01) {
      vec2 cCoord = rawDir.xz / (elev + 0.16) * 0.38 + uCamPos.xz * 0.0035 + vec2(uTime * 0.014, -uTime * 0.008);
      float cDens = smoothFbm3D(vec3(cCoord * 1.6, uTime * 0.025));
      float hBand = exp(-pow((elev - 0.08) * 6.5, 2.0)) * 0.75 + exp(-pow((elev - 0.22) * 3.5, 2.0)) * 0.22;
      float cMask = smoothstep(0.56, 0.86, cDens) * hBand * uCloudStrength;
      vec3 cCol = mix(vec3(0.02, 0.04, 0.09), vec3(0.16, 0.32, 0.40), smoothstep(0.58, 0.85, cDens)) + aurora * 0.45;
      sky = mix(sky, cCol, clamp(cMask * 0.55, 0.0, 0.58));
    }
  }

  return sky;
}
`;

// ============================================================================
// PASS 3: SEAMLESS WORLD SHADER (Zero Underwater Horizon Line + God-Rays + Seabed Caustics)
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

${SHARED_SKY_GLSL}

vec3 getWaterNormal(vec2 worldXZ, float dist, out float pdeEnergy) {
  float atten = 1.0 / (1.0 + dist * 0.018 + dist * dist * 0.00014);
  float amp = (0.018 + 0.064 * uWaterStrength) * atten;

  vec2 slope = vec2(0.0);
  float t = uTime;

  vec2 d1 = vec2(0.84, 0.54);
  slope += d1 * cos(dot(worldXZ, d1) * 0.48 + t * 1.15) * 0.38;
  vec2 d2 = vec2(-0.58, 0.81);
  slope += d2 * cos(dot(worldXZ, d2) * 0.82 - t * 1.45) * 0.28;
  vec2 d3 = vec2(0.32, -0.95);
  slope += d3 * cos(dot(worldXZ, d3) * 1.55 + t * 1.95) * 0.16;
  vec2 d4 = vec2(-0.92, -0.39);
  slope += d4 * cos(dot(worldXZ, d4) * 2.65 - t * 2.40) * 0.09;
  slope *= amp;

  pdeEnergy = 0.0;
  vec2 wUv = (worldXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
  if (wUv.x > 0.02 && wUv.x < 0.98 && wUv.y > 0.02 && wUv.y < 0.98) {
    vec2 edge = smoothstep(0.02, 0.15, wUv) * smoothstep(0.98, 0.85, wUv);
    float mask = edge.x * edge.y;
    float eps = 1.0 / 256.0;
    float hL = (texture(uWaveTex, wUv - vec2(eps, 0.0)).r - 0.5) * 2.0;
    float hR = (texture(uWaveTex, wUv + vec2(eps, 0.0)).r - 0.5) * 2.0;
    float hD = (texture(uWaveTex, wUv - vec2(0.0, eps)).r - 0.5) * 2.0;
    float hU = (texture(uWaveTex, wUv + vec2(0.0, eps)).r - 0.5) * 2.0;
    pdeEnergy = texture(uWaveTex, wUv).b * mask;
    slope += vec2(hR - hL, hU - hD) * 2.6 * mask;
  }

  return normalize(vec3(-slope.x, 1.0, -slope.y));
}

// Volumetric underwater moonlight/aurora shafts (Abyssal Garden style!)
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
    // ================= ABOVE THE LIQUID SKY =================
    if (rd.y >= 0.0) {
      col = sampleSky(rd, biome, 1.0);
    } else {
      float t = uCamPos.y / max(-rd.y, 0.0005);
      t = min(t, 1600.0);
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      float pdeEnergy = 0.0;
      vec3 N = getWaterNormal(hitXZ, t, pdeEnergy);

      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);

      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.84, 1.0, pow(1.0 - NoV, 2.3));
      vec3 deepVoid = vec3(0.002, 0.005, 0.014);

      float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
      vec3 waveContour = vec3(0.05, 0.14, 0.20) * smoothstep(0.012, 0.25, slopeTilt) * (0.45 + pdeEnergy * 1.2) * exp(-t * 0.016);

      vec3 oil = vec3(0.0);
      if (uOilStrength > 0.01) {
        vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
        if (oUv.x > 0.02 && oUv.x < 0.98 && oUv.y > 0.02 && oUv.y < 0.98) {
          vec2 edge = smoothstep(0.02, 0.14, oUv) * smoothstep(0.98, 0.86, oUv);
          oil = texture(uOilTex, oUv).rgb * edge.x * edge.y * uOilStrength * 0.55;
        }
      }

      col = mix(deepVoid, reflectedSky, fresnel) + waveContour + oil;

      float seamBlend = exp(-abs(rd.y) * 44.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * 0.88);
    }
  } else {
    // ================= SEAMLESS UNDERWATER ABYSSAL GARDEN (ZERO HORIZON LINE!) =================
    float depth = -uCamPos.y;
    // Single continuous vertical water-column ambient gradient across rd.y in [-1, +1]
    vec3 abyssDeep    = vec3(0.0018, 0.0065, 0.016);
    vec3 abyssHorizon = vec3(0.0045, 0.0180, 0.036) * exp(-depth * 0.075);
    vec3 abyssUpper   = vec3(0.0085, 0.0320, 0.054) * exp(-depth * 0.060);

    // Smooth continuous base color with ZERO discontinuity at rd.y == 0!
    vec3 baseWater = mix(abyssDeep, abyssHorizon, smoothstep(-0.65, 0.0, rd.y));
    baseWater = mix(baseWater, abyssUpper, smoothstep(0.0, 0.65, rd.y));
    col = baseWater;

    float rayLen = 30.0;

    if (rd.y > 0.001) {
      // Looking UP toward the rippling water ceiling (Snell's Window + TIR)
      float t = depth / rd.y;
      rayLen = min(t, 42.0);
      // Smooth angular + distance fade to EXACTLY 0.0 as rd.y -> 0+ (eliminates horizontal line!)
      float ceilFade = smoothstep(0.0, 0.14, rd.y) * exp(-t * 0.028);

      if (ceilFade > 0.002) {
        vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 240.0);
        float pdeEnergy = 0.0;
        vec3 N = getWaterNormal(hitXZ, t, pdeEnergy);
        vec3 Ndown = -N;

        vec3 refr = refract(rd, Ndown, 1.333);
        vec3 ceilCol;
        if (length(refr) > 0.01) {
          // Inside Snell's window: starry night sky & Aurora refracting through liquid ceiling!
          vec3 skyThrough = sampleSky(normalize(vec3(refr.x, max(refr.y, 0.01), refr.z)), biome, 0.0);
          float cosTheta = clamp(dot(-rd, Ndown), 0.0, 1.0);
          float trans = smoothstep(0.0, 0.45, cosTheta);
          float causticRim = pow(1.0 - cosTheta, 2.8) * (0.30 + pdeEnergy * 0.85);
          ceilCol = mix(baseWater, skyThrough * vec3(0.76, 0.96, 1.06) + vec3(0.08, 0.34, 0.42) * causticRim, trans);
        } else {
          // Outside Snell's window: smooth dark-mirror TIR with organic wave sheen
          float waveSheen = clamp(1.0 - N.y, 0.0, 1.0);
          ceilCol = baseWater + vec3(0.05, 0.22, 0.32) * smoothstep(0.01, 0.22, waveSheen) * (0.65 + pdeEnergy * 1.5);
        }
        col = mix(baseWater, ceilCol, ceilFade);
      }
    } else if (rd.y < -0.001) {
      // Looking DOWN toward the gently rolling Abyssal Garden seabed (y ~ -12.5m)
      float floorFade = smoothstep(0.0, -0.14, rd.y);
      float floorDepth = max(12.5 - depth, 1.5);
      float tf = floorDepth / (-rd.y);
      if (tf < 58.0 && floorFade > 0.002) {
        vec2 fXZ = uCamPos.xz + rd.xz * tf;
        // Rolling organic underwater sand dunes + dual-layer dancing caustics!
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
// PASS 4: ARTICULATED SKIN-ATLAS CRYSTAL FLYING FISH (assets/fish_skin.png + fish_rig.json)
// Combines crisp Lost Memories 2.0 pixel-art skin atlas with live crystal-mirror reflections!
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

  // Inverse-mirror crystal reflection of the Aurora & starry sky blended over the crisp painted skin!
  vec3 R = reflect(-V, N);
  vec3 invR = normalize(vec3(-R.x, -R.y, -R.z));
  vec3 envRefl = sampleSky(invR, biome, 0.0) * 1.45;

  // Starlight & moonlight directional lighting
  vec3 L1 = normalize(vec3(0.35, 0.88, 0.30));
  vec3 L2 = normalize(vec3(-0.40, -0.65, -0.50));
  float diff1 = max(dot(N, L1), 0.0);
  float diff2 = max(dot(N, L2), 0.0);
  float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 42.0);

  vec3 skinLinear = pow(tex.rgb, vec3(2.15));
  vec3 litSkin = skinLinear * (0.34 + 0.72 * diff1 + 0.22 * diff2);

  // Blend crisp skin texture with crystalline mirror reflection & prismatic edge shimmer
  vec3 prismRim = mix(vec3(0.42, 0.88, 0.92), vec3(0.86, 0.72, 1.00), smoothstep(-0.2, 0.6, N.y));
  vec3 col = mix(litSkin, litSkin * 0.55 + envRefl, 0.32 + 0.52 * fresnel);
  col += prismRim * fresnel * 0.55 + vec3(0.90, 0.97, 1.0) * spec * 0.68;

  // Underwater caustics & subtle depth fog when submerged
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
// PASS 5A: ABYSSAL GARDEN — INFINITE SWAYING BIOLUMINESCENT KELP FOREST (Instanced)
// ============================================================================
export const KELP_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;      // blade mesh: x width, y height (0..1), z curve
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aInst;     // xy = world cell offset, z = height scale (5..10m), w = phase/seed

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out float vHeightFrac;
out float vSeed;

void main() {
  // Endless seamless world-wrapping grid (54m tile centered around camera!)
  float tile = 54.0;
  vec2 baseXZ = aInst.xy;
  vec2 wrappedXZ = baseXZ + floor((uCamPos.xz - baseXZ) / tile + 0.5) * tile;

  float h = aPos.y; // 0 at seabed -> 1 at tip
  float bladeH = aInst.z;
  float seed = aInst.w;

  // Fluid underwater current sway (increases gracefully from root to tip!)
  float sway1 = sin(uTime * 1.15 + seed * 6.28 + h * 3.4) * h * h * 0.85;
  float sway2 = cos(uTime * 0.85 + seed * 11.3 + h * 2.2) * h * h * 0.55;
  float twist = sin(h * 5.0 + seed * 4.0 + uTime * 0.6) * 0.5;
  float ct = cos(twist), st = sin(twist);

  vec3 local = aPos;
  local.x = aPos.x * ct - aPos.z * st;
  local.z = aPos.x * st + aPos.z * ct;

  // Rolling seabed anchor height (~ -12.5m)
  float floorY = -12.5 + sin(wrappedXZ.x * 0.12) * cos(wrappedXZ.y * 0.12) * 1.1;
  vec3 worldPos = vec3(
    wrappedXZ.x + local.x + sway1,
    floorY + h * bladeH,
    wrappedXZ.y + local.z + sway2
  );

  // Never poke above sea surface y = -0.35
  worldPos.y = min(worldPos.y, -0.35);

  vWorldPos = worldPos;
  vNormal = normalize(vec3(aNormal.x * ct - aNormal.z * st, aNormal.y, aNormal.x * st + aNormal.z * ct));
  vHeightFrac = h;
  vSeed = seed;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
`;

export const KELP_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in float vHeightFrac;
in float vSeed;

uniform vec3 uCamPos;
uniform float uTime;

out vec4 fragColor;

void main() {
  if (uCamPos.y >= 0.0) discard; // Only visible when submerged in the Abyssal Garden!

  float dist = length(vWorldPos - uCamPos);
  float fog = exp(-dist * 0.068);
  if (fog < 0.02) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 L = normalize(vec3(0.22, 0.94, 0.25));
  float ndl = max(dot(N, L), 0.0) * 0.65 + 0.35;

  // Deep abyssal teal-emerald fronds with soft bioluminescent cyan-gold tips!
  vec3 rootCol = vec3(0.010, 0.042, 0.055);
  vec3 midCol  = vec3(0.018, 0.110, 0.115);
  vec3 tipGlow = mix(vec3(0.08, 0.62, 0.56), vec3(0.55, 0.42, 0.85), fract(vSeed * 3.7));

  vec3 col = mix(rootCol, midCol, vHeightFrac) * ndl;
  float bioPulse = 0.65 + 0.35 * sin(uTime * 1.8 + vSeed * 19.0);
  col += tipGlow * smoothstep(0.68, 1.0, vHeightFrac) * bioPulse * 0.52;

  // Seamless underwater midnight fog matching WORLD_FRAG exactly!
  vec3 fogCol = vec3(0.0045, 0.0180, 0.036) * exp(uCamPos.y * 0.075);
  col = mix(fogCol, col, fog);

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 5B: ABYSSAL GARDEN WILDLIFE (Schooling Fish, Pulsing Jellyfish, Gliding Manta Rays)
// ============================================================================
export const LIFE_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aInstPos;  // xyz = wrapped anchor, w = species (0=school fish, 1=jellyfish, 2=manta ray)
layout(location = 3) in vec4 aInstMeta; // x = phase/seed, y = scale, z = speed, w = orbit radius

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;

out vec3 vWorldPos;
out vec3 vNormal;
out float vSpecies;
out float vSeed;
out float vLocalY;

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
    // 0) Schooling mini bioluminescent fish swimming in graceful curved figure-8 / circular schools!
    float ang = uTime * spd + seed * 6.2831;
    center.x += cos(ang) * rad;
    center.z += sin(ang) * rad;
    center.y += sin(ang * 2.0 + seed * 5.0) * 0.65;
    yaw = -ang;
    // Brisk tail wiggle
    local.x += sin(uTime * 11.0 + seed * 17.0 - aPos.z * 5.0) * 0.08 * scale * max(0.0, -aPos.z);
  } else if (species < 1.5) {
    // 1) Ethereal pulsing bioluminescent Jellyfish drifting slowly!
    float pulse = sin(uTime * 1.85 + seed * 9.0);
    float contract = 1.0 + pulse * 0.16;
    if (aPos.y >= 0.0) {
      // Bell contracts radially and elongates vertically
      local.xz *= contract;
      local.y /= contract;
    } else {
      // Trailing tentacles sway gently behind the pulse
      float tent = -aPos.y;
      local.x += sin(uTime * 2.4 + seed * 7.0 + tent * 2.5) * 0.16 * tent * scale;
      local.z += cos(uTime * 2.0 + seed * 11.0 + tent * 2.2) * 0.16 * tent * scale;
    }
    center.x += sin(uTime * 0.18 + seed * 6.28) * 2.2;
    center.z += cos(uTime * 0.15 + seed * 4.12) * 2.2;
    center.y += sin(uTime * 0.55 + seed * 8.0) * 0.85;
  } else {
    // 2) Shadowy graceful Manta Ray gliding slowly through the deep currents!
    float ang = uTime * spd + seed * 6.2831;
    center.x += cos(ang) * rad;
    center.z += sin(ang) * rad;
    center.y += sin(uTime * 0.4 + seed * 3.0) * 0.9;
    yaw = -ang;
    // Majestic slow manta wing wave
    float wingSpan = abs(aPos.x);
    local.y += sin(uTime * 2.1 + seed * 5.0 - wingSpan * 1.9) * wingSpan * 0.36 * scale;
  }

  float cy = cos(yaw), sy = sin(yaw);
  vec3 rotPos = vec3(local.x * cy + local.z * sy, local.y, -local.x * sy + local.z * cy);
  vec3 rotNrm = vec3(nrm.x * cy + nrm.z * sy, nrm.y, -nrm.x * sy + nrm.z * cy);

  vec3 wp = center + rotPos;
  wp.y = min(wp.y, -0.35);

  vWorldPos = wp;
  vNormal = normalize(rotNrm);
  vSpecies = species;
  vSeed = seed;
  vLocalY = aPos.y;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
`;

export const LIFE_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vNormal;
in float vSpecies;
in float vSeed;
in float vLocalY;

uniform vec3 uCamPos;
uniform float uTime;

out vec4 fragColor;

void main() {
  if (uCamPos.y >= 0.0) discard;

  float dist = length(vWorldPos - uCamPos);
  float fog = exp(-dist * 0.062);
  if (fog < 0.02) discard;

  vec3 N = normalize(vNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(vec3(0.22, 0.94, 0.25));
  float ndl = max(dot(N, L), 0.0);
  float fresnel = pow(1.0 - abs(dot(N, V)), 2.0);

  vec3 col = vec3(0.0);
  float alpha = 1.0;

  if (vSpecies < 0.5) {
    // Shimmering silver-cyan schooling fish
    vec3 base = mix(vec3(0.08, 0.32, 0.44), vec3(0.36, 0.78, 0.88), ndl * 0.7 + fresnel * 0.5);
    col = base * 0.85 + vec3(0.28, 0.72, 0.86) * fresnel * 0.45;
  } else if (vSpecies < 1.5) {
    // Translucent glowing bioluminescent Jellyfish!
    float pulse = 0.65 + 0.35 * sin(uTime * 1.85 + vSeed * 9.0);
    vec3 bellCol = mix(vec3(0.14, 0.62, 0.82), vec3(0.68, 0.28, 0.86), fract(vSeed * 2.3));
    vec3 rimCol  = vec3(0.45, 0.92, 0.96);
    col = bellCol * (0.35 + 0.65 * pulse) + rimCol * fresnel * 0.95;
    alpha = clamp((0.32 + 0.58 * fresnel) * (vLocalY < 0.0 ? 0.68 : 0.88), 0.18, 0.88);
  } else {
    // Majestic dark sapphire-indigo Manta Ray with subtle rim light
    vec3 mantaTop = vec3(0.015, 0.045, 0.085);
    vec3 mantaBelly = vec3(0.08, 0.18, 0.26);
    col = mix(mantaBelly, mantaTop, smoothstep(-0.2, 0.3, N.y)) * (0.45 + 0.65 * ndl);
    col += vec3(0.12, 0.42, 0.54) * fresnel * 0.48;
  }

  vec3 fogCol = vec3(0.0045, 0.0180, 0.036) * exp(uCamPos.y * 0.075);
  col = mix(fogCol, col, fog);
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha * smoothstep(0.02, 0.16, fog));
}
`;

// ============================================================================
// PASS 6A: RAYLEIGH-TAYLOR PERFORATED LACY LIQUID SPLASH RIBBONS
// Simulates real photographed water splashes: curved fluid arcs tearing into lacy webs & finger tips!
// ============================================================================
export const SPLASH_RIBBON_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec2 aUV;     // x: width (-1..+1), y: arc length along ribbon (0=base..1=tip)
layout(location = 1) in vec4 aInst;   // x: azimuth angle, y: launch pitch/curl, z: speed scale, w: seed

uniform mat4 uViewProj;
uniform vec2 uCenterXZ;
uniform float uAge;
uniform float uEnergy;      // Scales dramatically with fall height (0.3 .. 2.8)
uniform float uIsPlunge;    // 1.0 plunge, 0.0 breach
uniform float uReflection;

out vec2 vUV;
out vec3 vWorldPos;
out vec3 vNormal;
out float vFade;
out float vSeed;
out float vTear;

void main() {
  float ang = aInst.x;
  float curl = aInst.y;
  float spdScale = aInst.z;
  float seed = aInst.w;

  float s = aUV.y; // 0 at water surface -> 1 at whipping liquid tip
  float w = aUV.x; // -1..+1 across ribbon width

  // Duration and arc height scale directly with fall height (uEnergy)!
  float dur = 0.75 + uEnergy * 0.45;
  float tNorm = clamp(uAge / dur, 0.0, 1.0);

  // Each ribbon is a physical parabolic liquid trajectory with trailing sheet behind the tip!
  float vRadial = (1.9 + uEnergy * 1.65) * spdScale;
  float vUp = (3.4 + uEnergy * 3.65) * spdScale * (uIsPlunge > 0.5 ? 1.18 : 0.92);
  float grav = 9.2;

  // Point along the erupting fluid arc at effective flight time tSeg
  float tSeg = max(0.0, uAge * (0.28 + 0.72 * s));
  float rDist = 0.22 + vRadial * tSeg;
  float yArc = vUp * tSeg - 0.5 * grav * tSeg * tSeg;

  // Organic curling whip & spiral twist at the leading edge (matches splash photography!)
  float az = ang + curl * s * s * 0.55 + sin(seed * 19.0 + s * 4.5) * 0.14 * s;
  vec3 radialDir = vec3(cos(az), 0.0, sin(az));
  vec3 tangDir = vec3(-sin(az), 0.0, cos(az));

  // Ribbon widens in the middle belly, tapers cleanly into whipping liquid tendrils at the tip
  float widthProfile = sin(pow(s, 0.72) * 3.14159265) * (0.32 + uEnergy * 0.24) * (0.45 + 0.85 * tNorm);
  float ridgeWave = sin(w * 3.14159 + seed * 12.0 + s * 6.0) * 0.08 * widthProfile;

  vec3 pos = vec3(uCenterXZ.x, -0.04, uCenterXZ.y)
           + radialDir * (rDist + ridgeWave)
           + vec3(0.0, yArc, 0.0)
           + tangDir * (w * widthProfile);

  // Tangent approximation for glossy liquid-glass Fresnel normal
  vec3 nrm = normalize(radialDir * 0.65 + vec3(0.0, 0.55 - 0.35 * s, 0.0) + tangDir * (w * 0.45));

  if (uReflection > 0.5) {
    pos.y = -pos.y;
    nrm.y = -nrm.y;
  }

  vUV = vec2(w * 0.5 + 0.5, s);
  vWorldPos = pos;
  vNormal = nrm;
  vSeed = seed;
  // Tearing increases as the liquid sheet stretches out and ages (Rayleigh-Taylor breakup!)
  vTear = clamp(tNorm * 0.82 + s * 0.42, 0.0, 1.0);
  vFade = smoothstep(0.0, 0.07, tNorm) * (1.0 - smoothstep(0.62, 1.0, tNorm));
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const SPLASH_RIBBON_FRAG = `#version 300 es
precision highp float;

in vec2 vUV;
in vec3 vWorldPos;
in vec3 vNormal;
in float vFade;
in float vSeed;
in float vTear;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uReflection;

out vec4 fragColor;

// Fast cellular/gyroid web function that creates authentic lacy water holes & tendrils!
float splashWeb(vec2 p) {
  float a = sin(p.x * 3.1 + sin(p.y * 2.7)) * cos(p.y * 3.3 - cos(p.x * 2.4));
  float b = sin(p.x * 6.7 - p.y * 5.9 + a * 1.4) * cos(p.y * 7.2 + p.x * 4.8);
  return (a * 0.55 + b * 0.45) * 0.5 + 0.5;
}

void main() {
  if (vFade < 0.01) discard;
  if (uReflection < 0.5 && vWorldPos.y < -0.02) discard;
  if (uReflection > 0.5 && vWorldPos.y > 0.02) discard;

  // Anisotropic stretched liquid coordinates along the ballistic arc
  vec2 p = vec2(vUV.x * 2.4 + vSeed * 7.3, vUV.y * 3.8 - uTime * 0.9 + vSeed * 5.1);
  float web = splashWeb(p);
  float fine = splashWeb(p * 2.1 + vec2(1.9, -2.3));

  // Taper edges & tear holes progressively into lacy fluid webs and finger-like tendrils!
  float edgeMask = sin(vUV.x * 3.14159265) * smoothstep(1.0, 0.72, vUV.y);
  float liquidField = web * 0.68 + fine * 0.32 + edgeMask * 0.38;
  float threshold = mix(0.46, 0.94, vTear);
  if (liquidField < threshold) discard;

  // Glossy thick rim along every torn water hole & tendril edge (signature of real water photos!)
  float rimEdge = 1.0 - smoothstep(threshold, threshold + 0.14, liquidField);

  vec3 N = normalize(vNormal + vec3((web - 0.5) * 0.45, (fine - 0.5) * 0.35, (web - fine) * 0.45));
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(vec3(0.32, 0.88, 0.34));

  float fresnel = pow(1.0 - abs(dot(N, V)), 2.0);
  float spec = pow(max(dot(reflect(-L, N), V), 0.0), 36.0);

  // Translucent dark-glass night water interior + crisp silvery-aqua liquid specular edges!
  vec3 glassCore = vec3(0.04, 0.11, 0.19);
  vec3 glassRim  = vec3(0.62, 0.84, 0.96);
  vec3 specCol   = vec3(0.92, 0.97, 1.00);

  vec3 col = mix(glassCore, glassRim, clamp(fresnel * 0.72 + rimEdge * 0.65, 0.0, 1.0)) + specCol * spec * 0.85;
  float alpha = clamp((0.28 + 0.52 * fresnel + 0.45 * rimEdge + 0.35 * spec) * vFade, 0.0, 0.88);

  if (uReflection > 0.5) {
    alpha *= 0.40;
    col *= 0.75;
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha);
}
`;

// ============================================================================
// PASS 6B: Organic Liquid Splash Droplets & Underwater Bubbles / Marine Snow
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
