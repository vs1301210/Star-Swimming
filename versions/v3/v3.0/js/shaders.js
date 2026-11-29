// GLSL ES 3.00 — Star Swimming (100% Zero-Triangle Mathematical Shader Engine)
// - ZERO 3D polygon meshes: sky, ocean, underwater abyss, god-rays, and crystal flying fish are ALL pure equations!
// - Real 2D Shallow-Water Wave Equation PDE (ping-pong GPU heightfield) for organic liquid splashes & ripples
// - Artifact-free continuous 3D sky (zero grid lines, zero atan seams, zero slice stripes)
// - Underwater night ocean (Snell's window, volumetric starlight god-rays, caustics) <-> Seamless cosmic sky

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
// Encoded in RGBA8 with 0.5 = zero height:
//   R = current height h(t)   [0..1 -> -1..+1]
//   G = previous height h(t-1)[0..1 -> -1..+1]
//   B = surface agitation / foam-caustic energy
//   A = 1.0
// ============================================================================
export const WAVE_SIM_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWavePrev;
uniform vec2 uTexel;
uniform vec2 uWorldDelta;     // UV shift to keep wave field anchored to world ocean
uniform float uFishHeight;    // fish y relative to sea surface (0)
uniform float uFishSpeed;
uniform float uSplashImpulse; // negative crater on plunge, positive push on breach
uniform float uSplashRadius;  // scales with fall height!
uniform float uTime;

float decodeH(float v) { return (v - 0.5) * 2.0; }
float encodeH(float h) { return clamp(h * 0.5 + 0.5, 0.0, 1.0); }

void main() {
  vec2 uv = vUv + uWorldDelta;

  // Outside rolling window -> calm water (height = 0)
  if (uv.x < 0.015 || uv.x > 0.985 || uv.y < 0.015 || uv.y > 0.985) {
    fragColor = vec4(0.5, 0.5, 0.0, 1.0);
    return;
  }

  vec4 c  = texture(uWavePrev, uv);
  float hCurr = decodeH(c.r);
  float hPrev = decodeH(c.g);
  float energy = c.b;

  // 8-neighbor isotropic Laplacian (eliminates diamond/grid wave artifacts!)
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

  // Classic 2D Wave Equation: h(t+1) = 2*h(t) - h(t-1) + c^2 * Laplacian
  float hNext = (2.0 * hCurr - hPrev + laplacian * 1.48) * 0.986;

  // Smooth sponge damping near rolling boundary so waves never reflect off the window box
  vec2 edge = smoothstep(0.015, 0.14, uv) * smoothstep(0.985, 0.86, uv);
  float sponge = edge.x * edge.y;
  hNext *= mix(0.88, 1.0, sponge);

  // Inject smooth Gaussian physical water disturbance at fish world position (center = 0.5, 0.5)
  vec2 p = vUv - vec2(0.5);
  float d2 = dot(p, p);

  // 1) Impact / Breach pressure crater (scales organically with fall height!)
  if (abs(uSplashImpulse) > 0.001) {
    float r = max(uSplashRadius, 0.016);
    float gauss = exp(-d2 / (r * r));
    // Central displacement + gentle outer collar for realistic splash physics
    float rim = exp(-pow(sqrt(d2) - r * 1.35, 2.0) / (r * r * 0.45)) * 0.35;
    hNext += uSplashImpulse * (gauss - rim);
    energy = max(energy, gauss * abs(uSplashImpulse) * 1.15);
  }

  // 2) Continuous gentle wake when swimming near the water surface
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
// PASS 2: MilkDrop Oil-Paint Fluid Feedback (martin - liquid gold curl advection)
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

// Smooth 2D trigonometric flow (zero texture grid artifacts!)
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

  // Advect oil paint using REAL wave gradient from the PDE water simulation!
  float hL = texture(uWaveTex, uv - vec2(uTexel.x * 2.0, 0.0)).r;
  float hR = texture(uWaveTex, uv + vec2(uTexel.x * 2.0, 0.0)).r;
  float hD = texture(uWaveTex, uv - vec2(0.0, uTexel.y * 2.0)).r;
  float hU = texture(uWaveTex, uv + vec2(0.0, uTexel.y * 2.0)).r;
  vec2 waveGrad = vec2(hR - hL, hU - hD);
  vec2 waveCurl = vec2(-waveGrad.y, waveGrad.x);

  // Oil luminance gradient curl (classic MilkDrop liquid-gold marbling)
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

  // Delicate marbled dark-teal / violet / antique-gold oil wake behind fish (ZERO bright flash!)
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
// PASS 3: MAIN ZERO-TRIANGLE WORLD SHADER
// - Continuous 3D Artifact-Free Dynamic Night Sky (Aurora + Timelapse Galaxies + Parallax Stars)
// - Physical 2D PDE Water Surface (mirroring the sky from above, Snell's window + God-rays + Caustics from below!)
// - Zero-Triangle Mathematical SDF Crystal Flying Fish + Reflection!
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
uniform mat3 uFishInvRot; // World-to-Fish-Local orthonormal rotation matrix
uniform float uFishSwimPhase;
uniform float uFishSwimAmp;
uniform float uFishWingSpread;
uniform float uFishWingFlap;

uniform float uWaveWorldSize;
uniform float uWaterStrength;
uniform float uCloudStrength;
uniform float uOilStrength;
uniform int uThemeMode;

// ============================================================================
// ARTIFACT-FREE CONTINUOUS 3D MATHEMATICS (ZERO GRID LINES, ZERO ATAN SEAMS!)
// ============================================================================

// Pure continuous 3D trigonometric FBM (gyroid-inspired — 100% smooth on sphere S^2, zero seams/grids!)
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
  return v * 0.34 + 0.5; // normalized smoothly around [0..1]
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

// ARTIFACT-FREE STARFIELD:
// Offset strictly bounded to +/-0.17 and kernel strictly vanishes by d=0.30 (0.17+0.30 = 0.47 < 0.5)
// => Mathematically IMPOSSIBLE to clip at any voxel edge! Zero square grid artifacts!
vec3 starLayerClean(vec3 dir, float scale, float density, float brightness) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;

  vec3 rnd = hash33(id);
  float exists = step(1.0 - density, rnd.z);
  vec3 offset = (rnd - 0.5) * 0.34; // max +/- 0.17
  float d = length(f - offset);

  // Smooth C2 falloff that hits exact 0.0 before 0.30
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

// ============================================================================
// CONTINUOUS, SEAMLESS, DYNAMIC 3D NIGHT SKY
// - Smooth continuous breathing Aurora Borealis (ZERO horizontal slice lines!)
// - Rotating timelapse galaxies, Black Hole & continuous 3D gyroid Milky Way
// ============================================================================
vec3 sampleSky(vec3 rd, vec4 biome, float detail) {
  vec3 rawDir = normalize(rd);
  float elev = abs(rawDir.y);

  // Pitch-black night void
  vec3 sky = vec3(0.0018, 0.0030, 0.0080);

  // Dynamic celestial timelapse rotation (clearly alive, gently wheeling across the night!)
  vec3 pole = normalize(vec3(0.24, 0.66, 0.71));
  float spinTime = uTime * 0.036;

  // --- GRAVITATIONALLY-LENSED BLACK HOLE (Northeast sky, smooth continuous falloff) ---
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

    // Smooth zero-seam fade at cone edge
    float coneFade = smoothstep(0.72, 0.84, bhDot);

    // Gravitational lensing deflection
    float pull = (ehR * ehR * 1.4) / (r * r + 0.0005) * coneFade;
    vec2 defl = (r > 0.0005) ? (p / r) * min(pull, 0.28) : vec2(0.0);
    vec2 dW = vec2(defl.x * ca + defl.y * sa, -defl.x * sa + defl.y * ca);
    lensedDir = normalize(rawDir - bhRight * dW.x - bhUp * dW.y);

    bhShadow = smoothstep(ehR * 0.96, ehR * 1.06, r);
    float photon = exp(-pow((r - ehR * 1.06) / 0.0042, 2.0));

    // Smooth continuous gyroid swirling disk (ZERO atan seam lines!)
    vec2 dp = vec2(p.x, p.y * 4.4);
    float dr = length(dp);
    float diskMask = smoothstep(0.24, 0.08, dr) * smoothstep(ehR * 0.92, ehR * 1.24, dr);
    float frontHalf = smoothstep(0.012, -0.020, p.y);

    // Rotate disk coords smoothly in 2D (100% periodic, ZERO seam!)
    float angVel = uTime * (0.28 + 0.035 / (dr + 0.045));
    float cSpin = cos(angVel), sSpin = sin(angVel);
    vec2 rotDp = vec2(dp.x * cSpin - dp.y * sSpin, dp.x * sSpin + dp.y * cSpin);
    float swirl = smoothFbm3D(vec3(rotDp * 18.0, uTime * 0.15));
    float diskFil = smoothstep(0.26, 0.82, swirl);

    // Lensed upper/lower halo arch (rotated seamlessly in 2D)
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

  // --- CONTINUOUS 3D GYROID MILKY WAY (100% SEAM-FREE ON THE ENTIRE SPHERE!) ---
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

  // --- ROTATING SPIRAL GALAXY (Northwest sky, 100% seam-free 2D rotation!) ---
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
      // Spiral arms using continuous sin/cos of (2*atan - k*log(r)) — 2*atan is periodic modulo 2pi => ZERO seam!
      float ga = atan(gpT.y, gpT.x + 1e-5);
      float twist = ga * 2.0 - log(gr + 0.016) * 4.8 - uTime * 0.16;
      float arms = pow(0.5 + 0.5 * cos(twist), 2.3);
      // Use rotated 2D coords for dust detail (zero atan seam!)
      float gs = uTime * 0.14;
      vec2 gpRot = vec2(gpT.x * cos(gs) - gpT.y * sin(gs), gpT.x * sin(gs) + gpT.y * cos(gs));
      float detailTex = smoothFbm3D(vec3(gpRot * 24.0, 0.5));
      float env = exp(-gr * 13.5);
      float nuc = exp(-gr * 36.0);

      vec3 armCol = mix(vec3(0.18, 0.50, 0.86), vec3(0.52, 0.26, 0.78), smoothstep(0.05, 0.20, gr));
      sky += (armCol * arms * env * (0.35 + 0.85 * detailTex) * 0.85 + vec3(0.84, 0.66, 0.44) * nuc * 0.72) * gCone;
    }
  }

  // --- MULTI-DEPTH ARTIFACT-FREE 3D PARALLAX STARS ---
  vec3 stars = vec3(0.0);
  stars += starLayerClean(deepDir, 120.0, 0.24, 0.55 + band * 0.35);
  stars += starLayerClean(midDir + vec3(0.37, 0.19, 0.71), 72.0, 0.20, 0.85);
  if (detail > 0.5) {
    stars += starLayerClean(nearDir + vec3(0.61, 0.23, 0.47), 38.0, 0.12, 1.05);
  }
  stars *= (1.0 - dustRift * 0.45);
  sky += stars;

  sky = sky * bhShadow + bhGlow;

  // --- CONTINUOUS BREATHING 3D AURORA BOREALIS (ZERO HORIZONTAL SLICE LINES!) ---
  // Evaluated continuously along the upper dome using 3D perspective coordinates + vertical curtain flow!
  if (elev > 0.015) {
    // Smooth continuous dome projection (no discrete slabs => zero horizontal stripe artifacts!)
    float domeDist = 1.0 / (elev + 0.18);
    vec2 aCoord = rawDir.xz * domeDist * 0.72 + uCamPos.xz * 0.0022;

    // Flowing magnetic waves rippling steadily across the sky in timelapse motion
    float flow1 = smoothFbm3D(vec3(aCoord * 1.15, uTime * 0.085));
    float flow2 = smoothFbm3D(vec3(aCoord * 2.35 + vec2(flow1 * 0.8, -uTime * 0.06), uTime * 0.055));

    // Undulating vertical curtain ribbons
    float ribbonField = sin(aCoord.y * 2.1 + aCoord.x * 0.85 + flow1 * 3.8 + uTime * 0.14);
    float curtain = exp(-pow(ribbonField * 2.4, 2.0));

    // Fine shimmering vertical rays streaking upward toward the zenith
    float rayAngle = smoothFbm3D(vec3(aCoord * 4.8 - vec2(0.0, elev * 1.6), uTime * 0.11));
    float rays = smoothstep(0.28, 0.82, rayAngle * 0.65 + flow2 * 0.35);

    // Smooth vertical altitude envelope (luminous emerald base -> dreamy violet upper veil)
    float vertProfile = smoothstep(0.02, 0.16, elev) * (1.0 - smoothstep(0.38, 0.88, elev));
    float colorGrad = smoothstep(0.10, 0.52, elev + (flow2 - 0.5) * 0.16);

    vec3 aurLow  = mix(vec3(0.06, 0.84, 0.60), vec3(0.14, 0.74, 0.92), biome.y * 0.55);
    vec3 aurHigh = mix(vec3(0.44, 0.18, 0.78), vec3(0.72, 0.24, 0.52), biome.y * 0.45 + biome.w * 0.35);
    vec3 aurCol  = mix(aurLow, aurHigh, colorGrad);

    vec3 aurora = aurCol * curtain * rays * vertProfile * 0.78;
    sky += aurora;

    // Subtle 3D drifting night clouds catching the Aurora glow (MilkDrop Night Cloud Dance)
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

// ============================================================================
// WATER SURFACE HEIGHT & NORMAL (Analytic Gerstner Swells + Real 2D PDE Heightfield!)
// ============================================================================
float samplePdeHeight(vec2 worldXZ) {
  vec2 wUv = (worldXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
  if (wUv.x <= 0.02 || wUv.x >= 0.98 || wUv.y <= 0.02 || wUv.y >= 0.98) return 0.0;
  vec2 edge = smoothstep(0.02, 0.14, wUv) * smoothstep(0.98, 0.86, wUv);
  float h = (texture(uWaveTex, wUv).r - 0.5) * 2.0;
  return h * edge.x * edge.y;
}

vec3 getWaterNormal(vec2 worldXZ, float dist, out float pdeEnergy) {
  float atten = 1.0 / (1.0 + dist * 0.018 + dist * dist * 0.00014);
  float amp = (0.018 + 0.064 * uWaterStrength) * atten;

  // Smooth multi-directional analytical ocean swell harmonics (ZERO grid artifacts!)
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

  // Sample REAL 2D Shallow-Water PDE heightfield gradient for physical wakes & height-based splashes!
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

// ============================================================================
// ZERO-TRIANGLE MATHEMATICAL SDF CRYSTAL FLYING FISH
// Sculpted purely with smooth-minimum (smin) analytical distance equations!
// ============================================================================
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

float sdEllipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 0.0001);
}

// Returns vec2(signedDistance, partId: 0=body, 1=pectoral wing, 2=tail/dorsal)
vec2 mapFishSDF(vec3 pWorld, float mirrorY) {
  vec3 fp = uFishPos;
  if (mirrorY > 0.5) fp.y = -fp.y;
  vec3 q = pWorld - fp;
  if (mirrorY > 0.5) q.y = -q.y;
  vec3 p = uFishInvRot * q;

  // Fluid sinusoidal swimming spine undulation along -z (head at +z, tail at -z)
  float tailT = clamp((0.6 - p.z) / 1.8, 0.0, 1.0);
  p.x -= sin(uFishSwimPhase - p.z * 2.8) * uFishSwimAmp * tailT * tailT;

  // 1) Sleek streamlined fusiform fish body
  vec3 pb = p;
  pb.z -= 0.05;
  // Subtle taper toward the tail
  float taper = mix(1.0, 0.42, clamp(-pb.z * 0.85, 0.0, 1.0));
  float dBody = sdEllipsoid(vec3(pb.x / taper, pb.y / (taper * 1.15), pb.z), vec3(0.16, 0.20, 0.88));

  // 2) Expansive curved gliding pectoral wings (mirrored across x, fold smoothly underwater!)
  vec3 pw = p;
  pw.x = abs(pw.x);
  float foldAng = mix(1.08, 0.05, uFishWingSpread);
  float cf = cos(foldAng), sf = sin(foldAng);
  vec2 wPivot = vec2(0.12, 0.14);
  vec2 wRel = vec2(pw.x - wPivot.x, pw.z - wPivot.y);
  vec2 wRot = vec2(wRel.x * cf - wRel.y * sf, wRel.x * sf + wRel.y * cf);
  float span = clamp(wRot.x / 1.55, 0.0, 1.0);
  float wingY = pw.y - 0.02 - uFishWingSpread * 0.16 * span * span
                - sin(uTime * 4.0 - span * 2.2) * uFishWingFlap * span;
  // Swept-back crescent wing curve
  float wingZ = wRot.y + pow(span, 1.3) * 0.42;
  float wingSpanScale = mix(0.45, 1.0, uFishWingSpread);
  float dWing = sdEllipsoid(
    vec3((wRot.x - 0.72 * wingSpanScale) / wingSpanScale, wingY, wingZ),
    vec3(0.84, 0.022, 0.24 * (1.0 - span * 0.48))
  );

  // Smaller pelvic fins
  float dPelvic = sdEllipsoid(
    vec3(pw.x - 0.26, pw.y + 0.08, pw.z + 0.42 + pw.x * 0.35),
    vec3(0.32 * wingSpanScale, 0.018, 0.12)
  );
  dWing = min(dWing, dPelvic);

  // 3) Forked caudal tail fin (longer lower lobe like real flying fish!)
  vec3 pt = p - vec3(0.0, -0.02, -1.08);
  float lobeY = abs(pt.y + 0.06);
  float dTail = sdEllipsoid(vec3(pt.x, lobeY - 0.20, pt.z + lobeY * 0.48), vec3(0.020, 0.26, 0.30));

  // Sleek dorsal fin
  float dDorsal = sdEllipsoid(p - vec3(0.0, 0.18, -0.35), vec3(0.018, 0.16, 0.26));
  float dFin = min(dTail, dDorsal);

  // Smooth organic blending with smin — ZERO sharp polygon seams!
  float dAll = smin(dBody, dWing, 0.09);
  dAll = smin(dAll, dFin, 0.08);

  float part = 0.0;
  if (dWing < dBody && dWing < dFin) part = 1.0;
  else if (dFin < dBody) part = 2.0;

  return vec2(dAll, part);
}

vec3 calcFishNormal(vec3 p, float mirrorY) {
  vec2 e = vec2(0.004, -0.004);
  return normalize(
    e.xyy * mapFishSDF(p + e.xyy, mirrorY).x +
    e.yyx * mapFishSDF(p + e.yyx, mirrorY).x +
    e.yxy * mapFishSDF(p + e.yxy, mirrorY).x +
    e.xxx * mapFishSDF(p + e.xxx, mirrorY).x
  );
}

// Fast ray-sphere bounding test (skips SDF completely for >90% of screen pixels!)
vec2 intersectSphere(vec3 ro, vec3 rd, vec3 center, float radius) {
  vec3 oc = ro - center;
  float b = dot(oc, rd);
  float c = dot(oc, oc) - radius * radius;
  float h = b * b - c;
  if (h < 0.0) return vec2(-1.0);
  h = sqrt(h);
  return vec2(-b - h, -b + h);
}

// Raymarch the zero-triangle crystal flying fish
vec4 renderCrystalFish(vec3 ro, vec3 rd, float maxT, vec4 biome, float mirrorY) {
  vec3 center = uFishPos;
  if (mirrorY > 0.5) center.y = -center.y;

  vec2 hitB = intersectSphere(ro, rd, center, 2.25);
  if (hitB.y < 0.0 || hitB.x > maxT) return vec4(0.0);

  float t = max(hitB.x, 0.05);
  float tEnd = min(hitB.y, maxT);
  float hitPart = 0.0;
  bool hit = false;

  for (int i = 0; i < 28; i++) {
    vec3 p = ro + rd * t;
    vec2 res = mapFishSDF(p, mirrorY);
    if (res.x < 0.006) {
      hit = true;
      hitPart = res.y;
      break;
    }
    t += max(res.x * 0.85, 0.015);
    if (t > tEnd) break;
  }

  if (!hit) return vec4(0.0);

  vec3 pos = ro + rd * t;
  if (mirrorY > 0.5 && pos.y > 0.02) return vec4(0.0);

  vec3 N = calcFishNormal(pos, mirrorY);
  vec3 V = -rd;
  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.3);

  // Crystal / Inverse-Mirror reflection & chromatic refraction of the surrounding sky & sea!
  vec3 R = reflect(-V, N);
  vec3 invR = normalize(vec3(-R.x, -R.y, -R.z));
  float disp = 0.045 + fresnel * 0.05;

  vec3 envR = sampleSky(normalize(invR + N * disp), biome, 0.0);
  vec3 envG = sampleSky(invR, biome, 0.0);
  vec3 envB = sampleSky(normalize(invR - N * disp), biome, 0.0);
  vec3 crystalCol = vec3(envR.r, envG.g, envB.b) * 1.55;

  // Underwater midnight cyan-emerald caustics shimmering across the crystal body when submerged!
  float subMask = smoothstep(0.15, -0.35, pos.y);
  if (subMask > 0.01 && mirrorY < 0.5) {
    float caust = smoothFbm3D(vec3(pos.xz * 1.4, uTime * 0.65));
    crystalCol += vec3(0.10, 0.44, 0.58) * smoothstep(0.55, 0.90, caust) * subMask * 0.65;
  }

  // Crisp diamond specular highlights from the starlight & surface
  vec3 L1 = normalize(vec3(0.35, 0.85, -0.35));
  float spec = pow(max(dot(reflect(-L1, N), V), 0.0), 46.0);
  vec3 prismRim = mix(vec3(0.45, 0.86, 0.90), vec3(0.84, 0.72, 0.98), smoothstep(-0.3, 0.5, N.y));

  vec3 col = crystalCol + prismRim * (0.14 + 0.72 * fresnel) + vec3(0.88, 0.96, 1.0) * spec * 0.90;

  // Translucent glass-like wings vs solid crystal body
  float alpha = (hitPart > 0.5) ? clamp(0.48 + fresnel * 0.45, 0.42, 0.92) : 0.95;
  if (mirrorY > 0.5) {
    alpha *= 0.45 * exp(pos.y * 0.16);
    col *= vec3(0.76, 0.88, 1.0);
  }
  return vec4(col, alpha);
}

// ============================================================================
// VOLUMETRIC UNDERWATER NIGHT GOD-RAYS & CAUSTICS (Reference Image 1!)
// ============================================================================
vec3 sampleUnderwaterAtmosphere(vec3 ro, vec3 rd, float maxDist, vec4 biome) {
  // Subtle dramatic shafts of moonlight/aurora light piercing downward through the dark night ocean!
  vec3 lightDir = normalize(vec3(0.22, 0.94, 0.25));
  vec3 shaftAccum = vec3(0.0);

  // 8 smooth volumetric steps along the underwater ray (blazing fast at 60 FPS!)
  float stepLen = min(maxDist, 26.0) / 8.0;
  for (int i = 0; i < 8; i++) {
    float t = (float(i) + 0.5) * stepLen;
    vec3 p = ro + rd * t;
    if (p.y > 0.0) break;

    // Project point up along lightDir to the sea surface y = 0
    vec2 surfXZ = p.xz + lightDir.xz * (-p.y / lightDir.y);

    // Light shafts modulated by ocean waves & PDE ripples overhead!
    float waveFocus = sin(surfXZ.x * 0.55 + uTime * 0.8) * cos(surfXZ.y * 0.48 - uTime * 0.65);
    float fineShaft = smoothFbm3D(vec3(surfXZ * 0.34, uTime * 0.14));
    float shaft = smoothstep(0.46, 0.86, fineShaft * 0.72 + (waveFocus * 0.5 + 0.5) * 0.28);

    // Depth attenuation: brightest just beneath the surface, mysterious deep abyss below
    float depthAtten = exp(p.y * 0.16) * exp(-t * 0.065);
    shaftAccum += vec3(0.08, 0.34, 0.46) * shaft * depthAtten;
  }

  // Soft scattering halo around the overhead moon/aurora zenith direction
  float upScatter = pow(max(dot(rd, lightDir), 0.0), 4.0) * exp(ro.y * 0.18);
  vec3 scatterCol = mix(vec3(0.05, 0.22, 0.34), vec3(0.10, 0.38, 0.42), biome.x + biome.y * 0.5);

  return shaftAccum * 0.15 + scatterCol * upScatter * 0.32;
}

// ============================================================================
// MAIN COMPOSITE (100% Zero-Triangle Seamless Underwater <-> Sky Transition!)
// ============================================================================
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);

  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));
  vec4 biome = getBiomeWeights(uCamPos.xz);

  vec3 col = vec3(0.0);
  float sceneMaxT = 1000.0;

  if (uCamPos.y >= 0.0) {
    // ================= ABOVE THE LIQUID SKY =================
    if (rd.y >= 0.0) {
      col = sampleSky(rd, biome, 1.0);
    } else {
      // Intersect infinite sea plane y = 0
      float t = uCamPos.y / max(-rd.y, 0.0005);
      t = min(t, 1600.0);
      sceneMaxT = t;
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      float pdeEnergy = 0.0;
      vec3 N = getWaterNormal(hitXZ, t, pdeEnergy);

      // Reflect sky & dynamic Aurora/galaxies across the rippling PDE water surface
      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);

      // Mirror reflection of the zero-triangle crystal fish in the water!
      vec4 fishRefl = renderCrystalFish(uCamPos, rd, t + 8.0, biome, 1.0);
      reflectedSky = mix(reflectedSky, fishRefl.rgb, fishRefl.a);

      // Refracted glimpse of the underwater fish when swimming just beneath the surface!
      vec3 underCol = vec3(0.002, 0.005, 0.014);
      if (uFishPos.y < 0.35) {
        vec3 refrRd = refract(rd, N, 0.75);
        vec3 entryPos = vec3(hitXZ.x, 0.0, hitXZ.y);
        vec4 subFish = renderCrystalFish(entryPos, refrRd, 18.0, biome, 0.0);
        if (subFish.a > 0.01) {
          underCol = mix(underCol, subFish.rgb * vec3(0.55, 0.82, 0.96), subFish.a * 0.85);
        }
      }

      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.76, 1.0, pow(1.0 - NoV, 2.4));

      // Subtle cool sky-catch on physical PDE wave slopes (ZERO bright flash!)
      float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
      vec3 waveContour = vec3(0.05, 0.14, 0.20) * smoothstep(0.012, 0.25, slopeTilt) * (0.45 + pdeEnergy * 1.2) * exp(-t * 0.016);

      // Delicate MilkDrop marbled oil-paint veins
      vec3 oil = vec3(0.0);
      if (uOilStrength > 0.01) {
        vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
        if (oUv.x > 0.02 && oUv.x < 0.98 && oUv.y > 0.02 && oUv.y < 0.98) {
          vec2 edge = smoothstep(0.02, 0.14, oUv) * smoothstep(0.98, 0.86, oUv);
          oil = texture(uOilTex, oUv).rgb * edge.x * edge.y * uOilStrength * 0.55;
        }
      }

      col = mix(underCol, reflectedSky, fresnel) + waveContour + oil;

      // Seamless, imperceptible horizon transition
      float seamBlend = exp(-abs(rd.y) * 44.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * 0.88);
    }

    // Render the real crystal flying fish above water (zero triangles!)
    vec4 fishCol = renderCrystalFish(uCamPos, rd, sceneMaxT + 2.0, biome, 0.0);
    col = mix(col, fishCol.rgb, fishCol.a);
  } else {
    // ================= INSIDE THE UNDERWATER NIGHT OCEAN (Reference Image 1!) =================
    float depth = -uCamPos.y;
    vec3 abyssDeep = vec3(0.002, 0.008, 0.020);
    vec3 abyssMid  = vec3(0.006, 0.022, 0.044);
    float rayLen = 28.0;

    if (rd.y > 0.0) {
      // Looking UP at the rippling liquid ceiling (Snell's window + Total Internal Reflection!)
      float t = depth / max(rd.y, 0.0015);
      rayLen = min(t, 40.0);
      vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 300.0);

      float pdeEnergy = 0.0;
      vec3 N = getWaterNormal(hitXZ, t, pdeEnergy);
      vec3 Ndown = -N;

      // Real Snell's Law refraction from water (n=1.333) to air (n=1.0)
      vec3 refr = refract(rd, Ndown, 1.333);
      bool totalInternal = (length(refr) < 0.01);

      if (!totalInternal) {
        // Inside Snell's Window: crystal-clear rippling view UP into the Aurora, galaxies & starry sky!
        vec3 skyThrough = sampleSky(normalize(vec3(refr.x, max(refr.y, 0.01), refr.z)), biome, 0.0);
        // Subtle blue-emerald water transmission filter + rippling caustic edge shimmer
        float cosTheta = clamp(dot(-rd, Ndown), 0.0, 1.0);
        float trans = smoothstep(0.0, 0.42, cosTheta);
        float causticRim = pow(1.0 - cosTheta, 3.0) * (0.35 + pdeEnergy * 0.9);
        col = mix(abyssMid, skyThrough * vec3(0.76, 0.96, 1.05) + vec3(0.10, 0.34, 0.42) * causticRim, trans);
      } else {
        // Outside Snell's Window: silky dark liquid-mirror Total Internal Reflection of the ocean depths!
        vec3 tirCol = mix(abyssDeep, abyssMid * 1.45, exp(-t * 0.04));
        float waveSheen = clamp(1.0 - N.y, 0.0, 1.0);
        tirCol += vec3(0.06, 0.24, 0.34) * smoothstep(0.01, 0.20, waveSheen) * (0.7 + pdeEnergy * 1.6);
        col = tirCol;
      }

      // Fade distant ceiling smoothly into deep midnight ocean
      col = mix(abyssDeep, col, exp(-t * 0.022));
    } else {
      // Looking DOWN into the mysterious deep night ocean floor/abyss with subtle dancing caustics
      float abyssGrad = exp(rd.y * 2.8);
      col = mix(abyssDeep, abyssMid, abyssGrad * exp(-depth * 0.12));

      // Subtle deep seabed caustic shimmer far below
      float floorDepth = max(14.0 - depth, 2.0);
      float tf = floorDepth / max(-rd.y, 0.08);
      if (tf < 55.0) {
        vec2 fXZ = uCamPos.xz + rd.xz * tf;
        float caust = smoothFbm3D(vec3(fXZ * 0.45, uTime * 0.32));
        float caustLine = pow(smoothstep(0.56, 0.92, caust), 2.0);
        col += vec3(0.04, 0.22, 0.30) * caustLine * exp(-tf * 0.065) * 0.45;
      }
    }

    // Add volumetric moonlight/starlight underwater god-rays!
    vec3 godRays = sampleUnderwaterAtmosphere(uCamPos, rd, rayLen, biome);
    col += godRays;

    // Render the zero-triangle crystal flying fish swimming INSIDE the underwater ocean!
    vec4 fishCol = renderCrystalFish(uCamPos, rd, rayLen + 4.0, biome, 0.0);
    if (fishCol.a > 0.01) {
      // Subtle underwater absorption & god-ray scatter in front of the fish
      float fishDist = length(uFishPos - uCamPos);
      vec3 tintedFish = mix(fishCol.rgb, abyssMid + godRays * 0.6, clamp(fishDist * 0.032, 0.0, 0.42));
      col = mix(col, tintedFish, fishCol.a);
    }
  }

  // Smooth filmic tonemapping preserving true pitch blacks and luminous Aurora/starlight
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 4: Organic Liquid Splash Droplets (above water) & Drifting Underwater Plankton/Bubbles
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
