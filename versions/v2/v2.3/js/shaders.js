// GLSL ES 3.00 Shaders for Star Swimming
// - Multi-depth 3D night sky with true parallax (no flat PNG feel, no overexposed white clumps)
// - Volumetric 3D Aurora Borealis curtains reflecting seamlessly in the pitch-black mirror ocean
// - Slowly rotating timelapse celestial bodies (well-spaced Black Hole, Spiral Galaxy, subtle Milky Way)
// - Realistic height-based 3D liquid splash crown & Worthington jet + dispersive ocean wave physics (zero impact flash)
// - Crystal / Inverse-Mirror 3D Flying Fish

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
// PASS 1: MilkDrop Oil-Paint Fluid Feedback Warp
// Pure fluid advection & subtle dark-marbled currents (ZERO bright flash on water impact!)
// ============================================================================
export const OIL_WARP_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrevOil;
uniform sampler2D uBlurOil;
uniform sampler2D uNoise;
uniform vec2 uTexel;
uniform vec2 uWorldDelta;
uniform float uTime;
uniform float uDt;
uniform float uFishSpeed;
uniform float uFishHeight;
uniform float uSplashEnergy;
uniform vec2 uFishHeading;
uniform float uOilStrength;

void main() {
  vec2 uv = vUv + uWorldDelta;

  // MilkDrop 'liquid gold' gradient from blurred previous frame (GetBlur1)
  vec2 hor = vec2(uTexel.x * 2.5, 0.0);
  vec2 ver = vec2(0.0, uTexel.y * 2.5);
  float gx = dot(texture(uBlurOil, uv - hor).rgb - texture(uBlurOil, uv + hor).rgb, vec3(0.333));
  float gy = dot(texture(uBlurOil, uv - ver).rgb - texture(uBlurOil, uv + ver).rgb, vec3(0.333));

  // Physical radial liquid push outward from splash point (displaces fluid without adding brightness)
  vec2 p = vUv - vec2(0.5);
  float d = length(p);
  vec2 radialPush = (d > 0.005) ? normalize(p) * exp(-d * 9.0) * uSplashEnergy * 0.016 : vec2(0.0);

  vec2 curl = vec2(-gy, gx);
  vec2 n1 = texture(uNoise, uv * 1.8 + vec2(uTime * 0.011, -uTime * 0.008)).rg * 2.0 - 1.0;
  vec2 n2 = texture(uNoise, uv * 4.0 - vec2(uTime * 0.016, uTime * 0.013)).ba * 2.0 - 1.0;
  vec2 flow = (curl * 1.9 + vec2(gx, gy) * 0.28 + (n1 * 0.65 + n2 * 0.35) * 0.004) * (uDt * 60.0);

  vec2 warpedUv = uv + flow * 0.020 - radialPush;

  vec2 edge = smoothstep(0.0, 0.09, warpedUv) * smoothstep(1.0, 0.91, warpedUv);
  float edgeMask = edge.x * edge.y;

  vec3 prev = texture(uPrevOil, clamp(warpedUv, 0.002, 0.998)).rgb;
  vec3 blur = texture(uBlurOil, clamp(warpedUv, 0.002, 0.998)).rgb;

  vec3 col = mix(prev, prev * 1.012 - blur * 0.012, 0.45);
  float decay = pow(0.982, uDt * 60.0);
  col *= decay * edgeMask;

  // Ultra-subtle dark oil-paint sheen ribbon trailing behind the swimming fish (never a bright spot!)
  float swimmingCalm = smoothstep(0.45, 0.0, uSplashEnergy); // Suppress completely during impact!
  float surfProx = exp(-abs(uFishHeight) * 1.6);
  vec2 tailPos = p + uFishHeading * 0.025;
  float td = length(tailPos);
  float wakeMask = exp(-(td * td) / (0.016 * 0.016));

  float pigmentNoise = texture(uNoise, vUv * 3.2 + vec2(uTime * 0.03, -uTime * 0.02)).r;
  vec3 deepTeal   = vec3(0.06, 0.24, 0.26);
  vec3 mutedGold  = vec3(0.32, 0.20, 0.08);
  vec3 deepViolet = vec3(0.18, 0.09, 0.30);

  vec3 pigment = mix(deepTeal, deepViolet, pigmentNoise);
  pigment = mix(pigment, mutedGold, smoothstep(0.55, 0.85, pigmentNoise) * 0.55);

  float inject = wakeMask * surfProx * swimmingCalm * (0.016 + uFishSpeed * 0.0025) * uOilStrength;
  col += pigment * inject * (uDt * 60.0);

  col = clamp(col, 0.0, 0.38);
  fragColor = vec4(col, 1.0);
}
`;

// ============================================================================
// PASS 2: Separable Gaussian Blur (MilkDrop GetBlur1)
// ============================================================================
export const BLUR_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uTex;
uniform vec2 uDir;

void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.227027;
  c += texture(uTex, vUv + uDir * 1.384615).rgb * 0.316216;
  c += texture(uTex, vUv - uDir * 1.384615).rgb * 0.316216;
  c += texture(uTex, vUv + uDir * 3.230769).rgb * 0.070270;
  c += texture(uTex, vUv - uDir * 3.230769).rgb * 0.070270;
  fragColor = vec4(c, 1.0);
}
`;

// ============================================================================
// SHARED MULTI-DEPTH 3D COSMIC SKY + VOLUMETRIC AURORA BOREALIS
// - Distinct 3D depth levels with true flight parallax (no flat PNG look!)
// - Balanced, spacious composition with NO overexposed bright white blobs
// ============================================================================
const SHARED_SKY_GLSL = `
float nTex(vec2 p) {
  return texture(uNoise, p).r;
}

vec4 nTex4(vec2 p) {
  return texture(uNoise, p);
}

float fbm3(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += a * nTex(p);
    p = rot * p * 2.04 + vec2(0.17, 0.31);
    a *= 0.50;
  }
  return v;
}

float fbm4(vec2 p) {
  float v = 0.0;
  float a = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 4; i++) {
    v += a * nTex(p);
    p = rot * p * 2.03 + vec2(0.13, 0.29);
    a *= 0.50;
  }
  return v;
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

// Well-spaced, crisp pinpoint stars (restrained luminance, never clumping into white blobs)
vec3 starLayer(vec3 dir, float scale, float density, float brightness) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;

  vec3 rnd = hash33(id);
  float exists = step(1.0 - density, rnd.z);
  vec3 offset = (rnd - 0.5) * 0.72;
  float d = length(f - offset);

  float size = mix(0.018, 0.056, rnd.x * rnd.x * rnd.x);
  float core = smoothstep(size, 0.0, d);
  float halo = exp(-d * 28.0) * 0.20 * rnd.x;

  // Serene gentle scintillation
  float twinkle = 0.82 + 0.18 * sin(uTime * (0.85 + rnd.y * 1.8) + rnd.x * 62.8318);

  // Tasteful stellar tint (ice-blue, warm amber, pale rose-lavender — never harsh pure white)
  vec3 starCol = mix(vec3(0.56, 0.76, 1.00), vec3(1.00, 0.78, 0.54), rnd.y);
  starCol = mix(starCol, vec3(0.88, 0.90, 0.98), 0.28);

  return starCol * (core * core + halo) * exists * twinkle * brightness;
}

vec4 getBiomeWeights(vec2 worldXZ) {
  if (uThemeMode == 1) return vec4(1.0, 0.0, 0.0, 0.0); // Aurora & Via Lactea
  if (uThemeMode == 2) return vec4(0.0, 1.0, 0.0, 0.0); // Nebulosa Prisma
  if (uThemeMode == 3) return vec4(0.0, 0.0, 1.0, 0.0); // Ouro Liquido
  if (uThemeMode == 4) return vec4(0.0, 0.0, 0.0, 1.0); // Arco Indigo

  float t1 = sin(worldXZ.x * 0.0042 + worldXZ.y * 0.0028) * 0.5 + 0.5;
  float t2 = cos(worldXZ.x * 0.0030 - worldXZ.y * 0.0045 + 1.1) * 0.5 + 0.5;
  float w1 = (1.0 - t1) * (1.0 - t2) + 0.22;
  float w2 = t1 * (1.0 - t2) + 0.14;
  float w3 = (1.0 - t1) * t2 + 0.12;
  float w4 = t1 * t2 + 0.14;
  vec4 w = vec4(w1, w2, w3, w4);
  return w / (w.x + w.y + w.z + w.w);
}

// ============================================================================
// TRUE 3D VOLUMETRIC AURORA BOREALIS CURTAINS (6 real altitude strata with parallax!)
// ============================================================================
vec3 sampleAurora3D(vec3 dir, vec3 eyePos, vec4 biome, float detailLevel) {
  float dy = abs(dir.y);
  if (dy < 0.025) return vec3(0.0);

  // Subtle horizontal parallax from actual camera/fish 3D travel!
  vec2 baseXZ = eyePos.xz * 0.0045;
  vec3 acc = vec3(0.0);

  // 6 volumetric altitude slices (42m to 132m) create authentic 3D vertical shimmering curtains!
  int steps = detailLevel > 0.5 ? 6 : 4;
  float fSteps = float(steps);

  for (int i = 0; i < 6; i++) {
    if (i >= steps) break;
    float frac = (float(i) + 0.5) / fSteps; // 0 = bottom emerald edge, 1 = top violet tip
    float layerH = mix(38.0, 128.0, frac);

    // Real 3D ray-plane intersection at altitude layerH
    float dist = layerH / max(dy, 0.055);
    if (dist > 1400.0) continue;

    vec2 hitXZ = baseXZ + dir.xz * (dist * 0.0045);

    // Flowing sinusoidal ribbon path that ripples slowly like a real night timelapse
    float wavePath = sin(hitXZ.x * 1.15 + uTime * 0.09) * 0.65
                   + cos(hitXZ.x * 0.55 - hitXZ.y * 0.45 + uTime * 0.06) * 0.55;
    float ribbonCoord = hitXZ.y * 0.85 + wavePath;

    // Two graceful spaced-out aurora ribbons (prevents cluttering one spot)
    float r1 = exp(-pow(sin(ribbonCoord * 1.15) * 3.8, 2.0));
    float r2 = exp(-pow(sin(ribbonCoord * 0.72 + 1.7 + hitXZ.x * 0.22) * 4.4, 2.0)) * 0.65;

    // Fine vertical magnetic-field striations along the curtain
    float curtainFlow = fbm3(vec2(hitXZ.x * 1.8 - uTime * 0.035, ribbonCoord * 0.55 + frac * 0.18));
    float rays = smoothstep(0.30, 0.82, curtainFlow);
    float fineStreaks = 0.55 + 0.45 * nTex(vec2(hitXZ.x * 7.5 + curtainFlow * 0.9, frac * 0.35 - uTime * 0.02));

    // Authentic atmospheric altitude gradient:
    // Lower edge: crisp emerald-teal; middle: glowing cyan-turquoise; upper tips: dreamy violet-magenta
    vec3 lowCol  = mix(vec3(0.08, 0.82, 0.58), vec3(0.16, 0.76, 0.92), biome.y * 0.6);
    vec3 midCol  = mix(vec3(0.10, 0.56, 0.74), vec3(0.74, 0.46, 0.18), biome.z * 0.55);
    vec3 highCol = mix(vec3(0.46, 0.18, 0.76), vec3(0.76, 0.24, 0.54), biome.y * 0.5 + biome.w * 0.3);

    vec3 sliceCol = mix(lowCol, midCol, smoothstep(0.15, 0.55, frac));
    sliceCol = mix(sliceCol, highCol, smoothstep(0.50, 0.95, frac));

    // Vertical density bell (sharpest near bottom edge, soft wispy fade at top)
    float vertEnv = smoothstep(0.0, 0.22, frac) * (1.0 - smoothstep(0.55, 1.0, frac));
    float distFade = exp(-dist * 0.0014) * smoothstep(0.025, 0.14, dy);

    float density = (r1 + r2) * rays * fineStreaks * vertEnv * distFade;
    acc += sliceCol * density;
  }

  return acc * (0.48 / fSteps) * 4.2;
}

// ============================================================================
// MULTI-DEPTH 3D NIGHT SKY (Parallax Stars + Aurora + Spaced Galaxies & Black Hole)
// ============================================================================
vec3 sampleSky(vec3 rd, vec4 biome, float detailLevel) {
  vec3 rawDir = normalize(rd);
  float elev = abs(rawDir.y);

  // TRUE PITCH-BLACK NIGHT VOID
  vec3 sky = vec3(0.0018, 0.0026, 0.0068);

  // Slow astrophotography timelapse wheeling
  vec3 celestialPole = normalize(vec3(0.24, 0.64, 0.73));
  float timelapseAngle = uTime * 0.020;

  // --- DEPTH LEVEL 4 (Far Cosmos): WELL-SPACED CELESTIAL BODIES ---
  // 4A) Black Hole placed in the Northeast sky (well separated from Galaxy & Milky Way core!)
  vec3 bhDir = normalize(vec3(
    0.52 * cos(uTime * 0.006) + 0.18,
    0.36 + 0.03 * sin(uTime * 0.005),
    0.72
  ));

  float bhDot = dot(rawDir, bhDir);
  vec3 lensedDir = rawDir;
  float bhShadowMask = 1.0;
  vec3 bhEmission = vec3(0.0);

  if (bhDot > 0.80) {
    vec3 bhRight = normalize(cross(vec3(0.0, 1.0, 0.0), bhDir));
    vec3 bhUp = cross(bhDir, bhRight);

    vec2 bPos = vec2(dot(rawDir, bhRight), dot(rawDir, bhUp));
    float ca = 0.94, sa = -0.34;
    vec2 p = vec2(bPos.x * ca - bPos.y * sa, bPos.x * sa + bPos.y * ca);
    float r = length(p);
    float ehR = 0.046;

    // Gravitational lensing bends distant starlight smoothly around the event horizon
    float lensPull = (ehR * ehR * 1.35) / (r * r + 0.0005);
    vec2 deflect = (r > 0.0005) ? (p / r) * min(lensPull, 0.30) : vec2(0.0);
    vec2 dWorld = vec2(deflect.x * ca + deflect.y * sa, -deflect.x * sa + deflect.y * ca);
    lensedDir = normalize(rawDir - bhRight * dWorld.x - bhUp * dWorld.y);

    bhShadowMask = smoothstep(ehR * 0.96, ehR * 1.06, r);

    // Subtle, refined relativistic photon ring (warm copper-gold, NEVER harsh blinding white!)
    float photonRing = exp(-pow((r - ehR * 1.06) / 0.0045, 2.0));

    // Gravitationally bent lensed arches
    float haloR = max(r, ehR * 1.02);
    float archBand = exp(-pow((r - ehR * 1.34) / 0.032, 2.0)) * smoothstep(ehR * 0.95, ehR * 1.15, r);
    float archAngle = atan(p.y, p.x);
    float archSpin = archAngle * 2.0 - uTime * 0.13 + 4.5 / (haloR + 0.06);
    float archDetail = smoothstep(0.32, 0.82, fbm3(vec2(archSpin * 0.22, haloR * 14.0 - uTime * 0.04)));

    // Foreshortened rotating accretion disk
    vec2 dp = vec2(p.x, p.y * 4.4);
    float dr = length(dp);
    float diskMask = smoothstep(0.24, 0.085, dr) * smoothstep(ehR * 0.92, ehR * 1.24, dr);
    float frontHalf = smoothstep(0.014, -0.022, p.y);
    float diskAngle = atan(dp.y, dp.x);
    float keplerSpin = diskAngle - uTime * (0.18 + 0.022 / (dr + 0.04)) + log(dr + 0.02) * 3.6;
    float swirl = fbm3(vec2(keplerSpin * 0.28, dr * 15.0 - uTime * 0.03));
    float diskFil = smoothstep(0.28, 0.84, swirl);

    float doppler = 0.72 + 0.34 * smoothstep(-0.16, 0.16, -p.x);

    // Tasteful deep amber, burnt copper & twilight-indigo tones (no clipped white!)
    vec3 innerRing = vec3(0.92, 0.68, 0.42);
    vec3 midDisk   = mix(vec3(0.84, 0.42, 0.14), vec3(0.24, 0.64, 0.84), biome.y * 0.45);
    vec3 outerDisk = vec3(0.38, 0.14, 0.36);

    vec3 diskCol = mix(outerDisk, midDisk, smoothstep(0.22, 0.08, dr));
    diskCol = mix(diskCol, innerRing, smoothstep(0.095, ehR * 1.12, dr));

    vec3 frontDiskLight = diskCol * diskMask * (0.35 + 0.75 * diskFil) * doppler;
    vec3 archLight = mix(outerDisk, midDisk, archDetail) * archBand * (0.28 + 0.65 * archDetail) * doppler * bhShadowMask;
    vec3 ringLight = innerRing * photonRing * 0.82 * doppler;

    float frontOcclusion = diskMask * frontHalf * smoothstep(0.20, 0.58, diskFil + 0.32);
    bhShadowMask = mix(bhShadowMask, 1.0, clamp(frontOcclusion * 0.90, 0.0, 1.0));

    bhEmission = archLight * 0.68 + frontDiskLight * mix(bhShadowMask, 1.0, frontHalf) * 0.82 + ringLight;
  }

  // Apply timelapse rotation for deep-sky objects
  vec3 deepDir = rotateAxis(lensedDir, celestialPole, timelapseAngle);

  // Subtle 3D parallax offset for mid-sky nebula vs far-sky stars (breaks the "flat PNG" feel!)
  vec3 midParallaxDir = normalize(deepDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00055);
  vec3 nearStarDir    = normalize(deepDir + vec3(uCamPos.x, 0.0, uCamPos.z) * 0.00145);

  // --- DEPTH LEVEL 3: SPACIOUS, VELVET MILKY WAY (low contrast, dark dust rifts, NO white blobs) ---
  vec3 gAxis = normalize(vec3(-0.36, 0.72, 0.59)); // Sweeps diagonally overhead, separate from Black Hole
  vec3 gTan1 = normalize(cross(gAxis, vec3(0.0, 1.0, 0.0)));
  vec3 gTan2 = cross(gAxis, gTan1);

  float gLat = dot(midParallaxDir, gAxis);
  float gLon = atan(dot(midParallaxDir, gTan2), dot(midParallaxDir, gTan1));
  vec2 gUv = vec2(gLon * 0.26, gLat * 1.10);

  float nebDrift = uTime * 0.0035;
  float wA = fbm3(gUv * 1.45 + vec2(0.4 + nebDrift, 0.2));
  float wB = fbm4(gUv * 2.75 + vec2(wA * 0.65, -wA * 0.48));

  float warpedLat = gLat + (wA - 0.5) * 0.32;
  float band = exp(-pow(warpedLat * 3.4, 2.0));
  float dustNoise = fbm4(gUv * 3.8 + vec2(wB * 0.60));
  float dustRift = smoothstep(0.40, 0.66, dustNoise) * exp(-pow(warpedLat * 5.6, 2.0));

  vec3 mwIndigo = vec3(0.14, 0.24, 0.58);
  vec3 mwTeal   = vec3(0.08, 0.42, 0.56);
  vec3 mwViolet = vec3(0.32, 0.14, 0.54);
  vec3 mwAmber  = vec3(0.58, 0.36, 0.20);

  vec3 mwCol = mix(mwIndigo, mwTeal, biome.y * 0.7 + biome.x * 0.25) + mwViolet * (biome.w * 0.75 + biome.z * 0.5);
  float nebClouds = smoothstep(0.28, 0.84, wB);
  vec3 milkyWay = mwCol * band * (0.18 + 0.52 * nebClouds) * 0.55;
  milkyWay += mwAmber * band * pow(nebClouds, 2.4) * (0.22 + 0.25 * biome.z);
  milkyWay *= (1.0 - dustRift * 0.88);
  sky += milkyWay;

  // --- DEPTH LEVEL 4B: ROTATING SPIRAL GALAXY (spaced in the Northwest sky!) ---
  vec3 galDir = normalize(vec3(-0.68, 0.44, 0.58));
  float galDot = dot(deepDir, galDir);
  if (galDot > 0.84) {
    vec3 gR = normalize(cross(vec3(0.0, 1.0, 0.0), galDir));
    vec3 gU = cross(galDir, gR);
    vec2 gp = vec2(dot(deepDir, gR), dot(deepDir, gU));
    vec2 gpTilt = vec2(gp.x * 0.86 - gp.y * 0.50, (gp.x * 0.50 + gp.y * 0.86) * 2.2);
    float gr = length(gpTilt);
    if (gr < 0.24) {
      float ga = atan(gpTilt.y, gpTilt.x);
      float spin = ga * 2.0 - log(gr + 0.015) * 5.0 - uTime * 0.10;
      float arms = pow(0.5 + 0.5 * cos(spin), 2.5);
      float armNoise = fbm3(vec2(spin * 0.22, gr * 14.0));
      float envelope = exp(-gr * 14.0);
      float nucleus = exp(-gr * 38.0);

      vec3 galArmCol  = mix(vec3(0.20, 0.48, 0.86), vec3(0.54, 0.28, 0.76), smoothstep(0.05, 0.20, gr));
      vec3 galCoreCol = vec3(0.86, 0.66, 0.44); // Soft warm core, never clipped white!
      sky += galArmCol * arms * envelope * (0.35 + 0.85 * armNoise) * 0.82 + galCoreCol * nucleus * 0.75;
    }
  }

  // --- MULTI-DEPTH 3D PARALLAX STARFIELD (3 distinct distance strata!) ---
  vec3 stars = vec3(0.0);
  // Far background stars (deepest layer)
  stars += starLayer(deepDir, 155.0, 0.28, 0.52 + band * 0.35);
  // Mid-depth parallax stars
  stars += starLayer(midParallaxDir + vec3(0.37, 0.19, 0.71), 88.0, 0.22, 0.82);
  // Nearest 3D floating landmark stars (visibly shift in depth as you soar!)
  if (detailLevel > 0.5) {
    stars += starLayer(nearStarDir + vec3(0.61, 0.23, 0.47), 44.0, 0.11, 1.05);
  }
  stars *= (1.0 - dustRift * 0.50);
  sky += stars;

  // Composite Black Hole shadow + subtle accretion ring over deep stars
  sky = sky * bhShadowMask + bhEmission;

  // --- DEPTH LEVEL 1 (Closest 3D Volumetric Layer): AURORA BOREALIS CURTAINS! ---
  vec3 aurora = sampleAurora3D(rawDir, uCamPos, biome, detailLevel);
  sky += aurora;

  // --- DEPTH LEVEL 2 (3D Parallax Night Clouds — MilkDrop Night Cloud Dance) ---
  if (uCloudStrength > 0.01 && elev > 0.015) {
    // True 3D cloud plane at y = 26m so wisps drift past with genuine flight parallax!
    float cDist = 26.0 / max(elev, 0.075);
    vec2 cloudUv = (uCamPos.xz + rawDir.xz * min(cDist, 420.0)) * 0.0042 + vec2(uTime * 0.004, -uTime * 0.002);

    float c1 = fbm3(cloudUv);
    vec2 q = vec2(fbm3(cloudUv * 1.4 + vec2(c1 * 0.45, 0.12)), fbm3(cloudUv * 1.4 + vec2(-0.14, c1 * 0.45)));
    float cDensity = fbm4(cloudUv + q * 0.42);

    float horizonBand = exp(-pow((elev - 0.07) * 7.5, 2.0)) * 0.75 + exp(-pow((elev - 0.24) * 3.5, 2.0)) * 0.22;
    float cloudMask = smoothstep(0.54, 0.86, cDensity) * horizonBand * uCloudStrength;

    // Soft silver-aurora-lit dark night clouds (never overexposed white!)
    float rim = smoothstep(0.56, 0.84, cDensity);
    vec3 cloudCol = mix(vec3(0.03, 0.05, 0.10), vec3(0.24, 0.42, 0.48), rim);
    cloudCol += aurora * 0.35; // Clouds softly catch the Aurora glow from above!
    sky = mix(sky, cloudCol, clamp(cloudMask * 0.58, 0.0, 0.62));
  }

  return sky;
}
`;

// ============================================================================
// PASS 3: Main Full-Res 3D Multi-Depth Night Sky + Seamless Mirror Liquid Ocean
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

uniform sampler2D uNoise;
uniform sampler2D uOilTex;
uniform sampler2D uOilBlur;

uniform vec2 uFishWorldXZ;
uniform float uOilWorldSize;

uniform float uWaterStrength;
uniform float uCloudStrength;
uniform float uOilStrength;
uniform int uThemeMode;
uniform vec4 uRipples[8];

${SHARED_SKY_GLSL}

// ============================================================================
// REALISTIC LIQUID SURFACE NORMAL
// - Bold height-dependent dispersive wave packets & central cavity rebound
// ============================================================================
vec3 getWaterNormal(vec2 worldXZ, float dist, out float waveDisplacement) {
  float atten = 1.0 / (1.0 + dist * 0.020 + dist * dist * 0.00016);
  float amp = (0.016 + 0.068 * uWaterStrength) * atten;

  vec2 p1 = worldXZ * 0.055 + vec2(uTime * 0.036, uTime * 0.024);
  vec2 p2 = worldXZ * 0.125 - vec2(uTime * 0.048, -uTime * 0.032);
  vec2 p3 = worldXZ * 0.250 + vec2(-uTime * 0.060, uTime * 0.044);

  vec4 n1 = nTex4(p1);
  vec4 n2 = nTex4(p2);
  vec4 n3 = nTex4(p3);

  vec2 slope = (n1.rg - 0.5) * 1.0 + (n2.ba - 0.5) * 0.60 + (n3.rg - 0.5) * 0.28;
  slope *= amp * 2.0;

  waveDisplacement = 0.0;

  // Height-dependent dispersive gravity-capillary wave trains
  for (int i = 0; i < 8; i++) {
    vec4 rip = uRipples[i];
    if (rip.w <= 0.001) continue;
    float age = uTime - rip.z;
    if (age < 0.0 || age > 10.5) continue;

    vec2 dVec = worldXZ - rip.xy;
    float d = length(dVec);
    vec2 dir2 = dVec / max(d, 0.04);

    float energy = rip.w;
    float speed = 4.6 + min(energy, 2.6) * 1.65;
    float radius = age * speed + 0.30;
    float ringDist = d - radius;

    // 1) Bold multi-crest rolling gravity wave train
    float packetWidth = 0.18 / (1.0 + energy * 0.55 + age * 0.20);
    float env = exp(-ringDist * ringDist * packetWidth) * exp(-age * 0.34) * energy;
    if (env > 0.0008) {
      float k = 2.8 / (1.0 + energy * 0.18);
      float wave = cos(ringDist * k - age * 5.6) * env * 0.72;
      float capEnv = exp(-pow(ringDist - 1.1, 2.0) * 0.75) * exp(-age * 0.65) * energy;
      float capWave = cos(ringDist * 7.8 - age * 10.5) * capEnv * 0.22;
      slope += dir2 * (wave + capWave);
      waveDisplacement += abs(wave) + abs(capWave);
    }

    // 2) Deep central impact crater & Worthington rebound oscillation
    if (age < 2.6 && d < 4.5) {
      float cavityEnv = exp(-d * d * (0.55 / (1.0 + energy * 0.35))) * exp(-age * 1.55) * energy;
      float rebound = sin(age * 6.8) * cavityEnv * 0.68;
      slope += dir2 * (d * rebound);
      waveDisplacement += abs(rebound) * 0.7;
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

  vec3 col = vec3(0.0);

  if (uCamPos.y >= 0.0) {
    if (rd.y >= 0.0) {
      col = sampleSky(rd, biome, 1.0);
    } else {
      // Pseudo-3D perspective liquid-sky ocean
      float t = uCamPos.y / max(-rd.y, 0.0005);
      t = min(t, 1600.0);
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      float waveDisp = 0.0;
      vec3 N = getWaterNormal(hitXZ, t, waveDisp);

      // Mirror reflection of the 3D Aurora, rotating Black Hole, Spiral Galaxy & parallax stars!
      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);

      // Subtle grazing liquid contour on physical wave slopes (cool dark-indigo sky-catch, NEVER bright glow!)
      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.88, 1.0, pow(1.0 - NoV, 2.2));
      vec3 deepVoid = vec3(0.0018, 0.0028, 0.0075);

      // Physical liquid wave slope shading: catches subtle cool aurora/zenith sky-light on steep physical waves
      float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
      vec3 liquidContour = vec3(0.06, 0.14, 0.20) * smoothstep(0.015, 0.28, slopeTilt) * (0.4 + min(waveDisp, 1.5)) * exp(-t * 0.014);

      // Subtle dark-marbled MilkDrop oil-paint currents (zero bright flash)
      vec3 oilSurface = vec3(0.0);
      if (uOilStrength > 0.01) {
        vec2 oUv = hitXZ * 0.018 + vec2(uTime * 0.005, -uTime * 0.0035);
        vec2 oWarp = vec2(fbm3(oUv + vec2(0.0, uTime * 0.004)), fbm3(oUv + vec2(4.2, -uTime * 0.003)));
        float marble = fbm4(oUv * 1.45 + (oWarp - 0.5) * 1.65);
        float vein = smoothstep(0.58, 0.78, marble) * (1.0 - smoothstep(0.78, 0.92, marble));

        vec3 oilGold   = vec3(0.54, 0.34, 0.12);
        vec3 oilTeal   = vec3(0.08, 0.36, 0.36);
        vec3 oilViolet = vec3(0.28, 0.14, 0.46);
        vec3 procOil = mix(oilViolet, oilTeal, smoothstep(0.32, 0.72, oWarp.x));
        procOil = mix(procOil, oilGold, smoothstep(0.62, 0.86, oWarp.y) * (0.35 + 0.45 * biome.z));

        float distFade = exp(-t * 0.012);
        oilSurface += procOil * vein * (0.08 + 0.22 * biome.z) * distFade;

        vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
        if (oilUv.x > 0.01 && oilUv.x < 0.99 && oilUv.y > 0.01 && oilUv.y < 0.99) {
          vec2 edge = smoothstep(0.01, 0.14, oilUv) * smoothstep(0.99, 0.86, oilUv);
          vec3 liveOil = texture(uOilTex, oilUv).rgb;
          vec3 liveBlur = texture(uOilBlur, oilUv).rgb;
          oilSurface += (liveOil * 0.42 + liveBlur * 0.22) * edge.x * edge.y;
        }
        oilSurface *= uOilStrength;
      }

      col = mix(deepVoid, reflectedSky, fresnel) + liquidContour + oilSurface * 0.48;

      // Seamless imperceptible horizon continuity
      float seamBlend = exp(-abs(rd.y) * 42.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * 0.86);
    }
  } else {
    // --- SUBMERGED INSIDE THE LIQUID COSMOS ---
    float depth = -uCamPos.y;
    vec3 abyssCol = vec3(0.002, 0.004, 0.011);

    if (rd.y > 0.0) {
      float t = depth / max(rd.y, 0.002);
      vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 400.0);
      float dummyDisp = 0.0;
      vec3 N = getWaterNormal(hitXZ, t, dummyDisp);
      vec3 refr = normalize(rd + vec3(N.x, 0.0, N.z) * 0.52);
      vec3 skyAbove = sampleSky(refr, biome, 0.0);

      float snell = smoothstep(0.01, 0.35, rd.y);
      col = mix(abyssCol, skyAbove * vec3(0.80, 0.92, 1.02), snell * exp(-depth * 0.11));
    } else {
      vec3 deepMirror = sampleSky(vec3(rd.x, -rd.y, rd.z), biome, 0.0) * 0.28;
      col = abyssCol + deepMirror * exp(-depth * 0.18);
    }
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 4: Crystal / Inverse-Mirror 3D Articulated Flying Fish
// ============================================================================
export const FISH_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aAttr;

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uTime;
uniform float uSwimPhase;
uniform float uSwimAmp;
uniform float uWingSpread;
uniform float uWingFlap;
uniform float uReflection;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vAttr;
out vec3 vLocalPos;

void main() {
  vec3 pos = aPos;
  vec3 nrm = aNormal;

  if (aAttr.x > 0.5 && aAttr.x < 1.5) {
    float side = sign(pos.x);
    float span = aAttr.y;
    float foldAngle = mix(1.12, 0.04, uWingSpread);
    float c = cos(foldAngle);
    float s = sin(foldAngle);
    vec2 pivot = vec2(side * 0.14, 0.12);
    vec2 rel = vec2(pos.x - pivot.x, pos.z - pivot.y);
    float rx = rel.x * c + side * rel.y * s;
    float rz = -side * rel.x * s + rel.y * c;
    pos.x = pivot.x + rx * mix(0.42, 1.0, uWingSpread);
    pos.z = pivot.y + rz;

    float lift = sin(uTime * 4.2 - span * 2.2) * uWingFlap * span + uWingSpread * 0.16 * span * span;
    pos.y += lift;
  }

  float wave = sin(uSwimPhase - pos.z * 2.75) * uSwimAmp * aAttr.z;
  pos.x += wave;

  vec4 wp = uModel * vec4(pos, 1.0);
  vec3 wn = normalize(mat3(uModel) * nrm);

  if (uReflection > 0.5) {
    wp.y = -wp.y;
    wn.y = -wn.y;
    float rip = sin(wp.x * 2.4 + uTime * 2.8) * cos(wp.z * 2.4 - uTime * 2.2) * 0.05;
    wp.x += rip;
    wp.z -= rip * 0.6;
  }

  vWorldPos = wp.xyz;
  vWorldNormal = wn;
  vAttr = aAttr;
  vLocalPos = pos;
  gl_Position = uViewProj * wp;
}
`;

export const FISH_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vAttr;
in vec3 vLocalPos;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uReflection;
uniform float uWingSpread;

uniform sampler2D uNoise;
uniform sampler2D uOilTex;
uniform vec2 uFishWorldXZ;
uniform float uOilWorldSize;
uniform float uCloudStrength;
uniform float uOilStrength;
uniform int uThemeMode;

out vec4 fragColor;

${SHARED_SKY_GLSL}

vec3 sampleCrystalEnv(vec3 dir, vec4 biome) {
  vec3 invDir = normalize(vec3(-dir.x, -dir.y, -dir.z));
  vec3 env = sampleSky(invDir, biome, 0.0);

  if (dir.y < 0.15 && uOilStrength > 0.01) {
    vec2 oilUv = clamp((vWorldPos.xz - uFishWorldXZ) / uOilWorldSize + 0.5 + dir.xz * 0.12, 0.02, 0.98);
    vec3 oil = texture(uOilTex, oilUv).rgb * uOilStrength;
    env += oil * smoothstep(0.15, -0.35, dir.y) * 0.65;
  }
  return env;
}

void main() {
  if (uReflection > 0.5 && vWorldPos.y > 0.02) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec4 biome = getBiomeWeights(uCamPos.xz);

  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.4);

  vec3 R = reflect(-V, N);
  vec3 refr = refract(-V, N, 0.74);
  if (length(refr) < 0.01) refr = R;

  float disp = 0.045 + fresnel * 0.055;
  vec3 rDir = normalize(R + N * disp);
  vec3 gDir = R;
  vec3 bDir = normalize(R - N * disp);

  vec3 envR = sampleCrystalEnv(rDir, biome);
  vec3 envG = sampleCrystalEnv(gDir, biome);
  vec3 envB = sampleCrystalEnv(bDir, biome);
  vec3 crystalReflect = vec3(envR.r, envG.g, envB.b) * 1.45;
  vec3 crystalRefract = sampleCrystalEnv(-refr, biome) * 1.15;

  vec3 L1 = normalize(vec3(0.42, 0.80, -0.42));
  vec3 L2 = normalize(vec3(-0.35, -0.70, 0.55));
  float spec1 = pow(max(dot(reflect(-L1, N), V), 0.0), 52.0);
  float spec2 = pow(max(dot(reflect(-L2, N), V), 0.0), 34.0);
  vec3 specCol = vec3(0.86, 0.96, 0.94) * spec1 * 0.95 + vec3(0.54, 0.82, 0.96) * spec2 * 0.55;

  vec3 prismRim = mix(vec3(0.48, 0.84, 0.88), vec3(0.86, 0.76, 0.96), smoothstep(-0.3, 0.5, N.y));
  vec3 col = mix(crystalRefract, crystalReflect, 0.45 + 0.55 * fresnel) + specCol;
  col += prismRim * (0.12 + 0.68 * fresnel);

  float alpha = 0.94;

  if (vAttr.x > 0.5 && vAttr.x < 1.5) {
    float span = vAttr.y;
    float veins = pow(abs(sin(vLocalPos.z * 28.0 + span * 10.0)), 12.0);
    col += prismRim * veins * 0.42;
    alpha = mix(0.76, 0.32, span) + fresnel * 0.42 + veins * 0.14;
    alpha = clamp(alpha * mix(0.8, 1.0, uWingSpread), 0.24, 0.94);
  } else if (vAttr.x >= 1.5) {
    alpha = clamp(mix(0.84, 0.44, vAttr.y) + fresnel * 0.35, 0.34, 0.94);
  }

  if (uReflection > 0.5) {
    float hFade = exp(vWorldPos.y * 0.16);
    col *= vec3(0.80, 0.88, 1.0);
    alpha *= 0.48 * hFade;
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha);
}
`;

// ============================================================================
// PASS 4.5: True 3D Sculpted Liquid Splash Crown & Worthington Rebound Column
// Physically ballistic water sheet reflecting the real sky & Aurora (ZERO glow flash!)
// ============================================================================
export const SPLASH_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aParam; // x: angle (0..2pi), y: heightFrac v (0..1), z: partId (0=crown, 1=Worthington column)

uniform mat4 uViewProj;
uniform vec2 uCenterXZ;
uniform float uAge;
uniform float uEnergy;      // Scales dramatically with fall height (0.3 .. 2.8)
uniform float uIsPlunge;    // 1.0 on plunge (enables Worthington rebound jet), 0.0 on breach
uniform float uReflection;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out float vHeightFrac;
out float vAlphaFade;

void main() {
  float ang = aParam.x;
  float v = aParam.y;
  float isJet = aParam.z;

  float ca = cos(ang);
  float sa = sin(ang);

  vec3 pos = vec3(uCenterXZ.x, -5.0, uCenterXZ.y);
  vec3 nrm = vec3(ca, 0.35, sa);
  float fade = 0.0;

  if (isJet < 0.5) {
    // --- ERUPTING LIQUID CROWN SHEET (ballistic rise + outward flare + gravity collapse) ---
    float dur = 0.72 + uEnergy * 0.42;
    float tNorm = clamp(uAge / dur, 0.0, 1.0);
    // Ballistic arc: fast upward eruption, graceful stall, smooth liquid collapse back into sea
    float ballistic = max(0.0, sin(pow(tNorm, 0.68) * 3.14159265));

    // Irregular organic fluted crown tips (like high-speed photography of water impact!)
    float tips = 1.0 + 0.34 * sin(ang * 9.0 + uEnergy * 3.0) * v
                     + 0.22 * cos(ang * 15.0 - uAge * 4.0) * v * v;

    float baseRadius = 0.42 + uEnergy * 0.32 + uAge * (1.85 + uEnergy * 1.15);
    float flareOut = v * v * (0.45 + uEnergy * 0.65) * (0.45 + tNorm * 0.85);
    float r = baseRadius + flareOut * tips;

    float maxH = (0.65 + uEnergy * 1.85) * ballistic * tips;
    float y = v * maxH - 0.06;

    pos = vec3(uCenterXZ.x + ca * r, y, uCenterXZ.y + sa * r);
    nrm = normalize(vec3(ca * (1.0 - v * 0.35), 0.28 + v * 0.45, sa * (1.0 - v * 0.35)));
    fade = smoothstep(0.0, 0.08, tNorm) * (1.0 - smoothstep(0.65, 1.0, tNorm)) * smoothstep(1.0, 0.82, v);
  } else if (uIsPlunge > 0.5 && uEnergy > 0.55) {
    // --- CENTRAL WORTHINGTON REBOUND LIQUID COLUMN (rises right after cavity collapse!) ---
    float jetAge = uAge - 0.14;
    float jetDur = 0.78 + uEnergy * 0.48;
    if (jetAge > 0.0 && jetAge < jetDur) {
      float tNorm = jetAge / jetDur;
      float ballistic = max(0.0, sin(pow(tNorm, 0.65) * 3.14159265));
      float jetH = (0.95 + uEnergy * 2.55) * ballistic;
      float pinch = mix(0.46 + uEnergy * 0.16, 0.08, pow(v, 0.72));
      float wobble = 1.0 + 0.14 * sin(v * 10.0 - jetAge * 9.0 + ang * 3.0);
      float r = pinch * wobble;
      float y = v * jetH - 0.05;

      pos = vec3(uCenterXZ.x + ca * r, y, uCenterXZ.y + sa * r);
      nrm = normalize(vec3(ca, 0.25 + v * 0.55, sa));
      fade = smoothstep(0.0, 0.10, tNorm) * (1.0 - smoothstep(0.68, 1.0, tNorm));
    }
  }

  if (uReflection > 0.5) {
    pos.y = -pos.y;
    nrm.y = -nrm.y;
  }

  vWorldPos = pos;
  vWorldNormal = nrm;
  vHeightFrac = v;
  vAlphaFade = fade;
  gl_Position = uViewProj * vec4(pos, 1.0);
}
`;

export const SPLASH_FRAG = `#version 300 es
precision highp float;

in vec3 vWorldPos;
in vec3 vWorldNormal;
in float vHeightFrac;
in float vAlphaFade;

uniform vec3 uCamPos;
uniform float uTime;
uniform float uReflection;
uniform sampler2D uNoise;
uniform float uCloudStrength;
uniform int uThemeMode;

out vec4 fragColor;

${SHARED_SKY_GLSL}

void main() {
  if (vAlphaFade < 0.01) discard;
  if (uReflection < 0.5 && vWorldPos.y < -0.02) discard;
  if (uReflection > 0.5 && vWorldPos.y > 0.02) discard;

  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec4 biome = getBiomeWeights(uCamPos.xz);

  // Subtle organic liquid ripples across the sculpted water sheet
  float rip = nTex(vWorldPos.xz * 1.4 + vec2(vWorldPos.y * 0.9, uTime * 0.8)) - 0.5;
  N = normalize(N + vec3(rip * 0.32, rip * 0.18, -rip * 0.32));

  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.2);

  // Reflect the real dynamic Aurora & night sky on the erupting liquid surface (NO bright white flash!)
  vec3 R = reflect(-V, N);
  R.y = max(R.y, 0.02);
  vec3 envReflect = sampleSky(R, biome, 0.0);

  // Dark refractive night-water interior + translucent Fresnel liquid rim
  vec3 darkWater = vec3(0.012, 0.024, 0.048);
  vec3 subtleEdge = vec3(0.24, 0.42, 0.50) * (0.25 + 0.55 * vHeightFrac);

  vec3 col = mix(darkWater, envReflect * 1.15 + subtleEdge * 0.42, 0.35 + 0.65 * fresnel);
  float alpha = clamp((0.26 + 0.58 * fresnel + 0.18 * vHeightFrac) * vAlphaFade, 0.0, 0.84);

  if (uReflection > 0.5) {
    alpha *= 0.42;
    col *= 0.78;
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha);
}
`;

// ============================================================================
// PASS 5: Realistic Translucent Liquid Splash Droplets (refractive night-water beads)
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
  gl_PointSize = clamp((aSize * 270.0 * uPixelRatio) / dist, 2.0, 20.0);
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

  float edge = smoothstep(1.0, 0.62, r2);
  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 n = vec3(p.x, -p.y, z);

  // Realistic translucent night-water bead: dark liquid core + crisp silver/aurora Fresnel rim
  float fresnel = pow(1.0 - z, 1.8);
  float spec = pow(max(dot(n, normalize(vec3(0.25, 0.75, 0.60))), 0.0), 14.0);

  vec3 dropletCol = mix(vec3(0.03, 0.07, 0.13), vColor * 0.78, fresnel * 0.90) + vColor * spec * 0.55;
  float alpha = edge * (0.34 + 0.56 * fresnel + 0.25 * spec) * vAlpha;

  fragColor = vec4(dropletCol, alpha);
}
`;
