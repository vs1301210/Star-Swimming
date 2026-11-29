// GLSL ES 3.00 Shaders for Star Swimming
// - Night-sky timelapse rotation (stars, Milky Way, rotating Black Hole with gravitational lensing, spiral galaxy)
// - Seamless, pitch-black mirror ocean with physically dispersive height-based wave packets (zero impact glow)
// - MilkDrop 3.37 effects: Water (Moon Waves), Clouds (Night Cloud Dance), Oil Paint (liquid gold)
// - Crystal / Inverse-Mirror 3D Flying Fish + realistic translucent liquid splash droplets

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
// PASS 1: MilkDrop Oil-Paint Fluid Feedback Warp (subtle marbled wake, no splash flash)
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

  // Curl + radial outward fluid push on splash (liquid displacement without bright flash)
  vec2 p = vUv - vec2(0.5);
  float d = length(p);
  vec2 radialPush = (d > 0.004) ? normalize(p) * exp(-d * 10.0) * uSplashEnergy * 0.012 : vec2(0.0);

  vec2 curl = vec2(-gy, gx);
  vec2 n1 = texture(uNoise, uv * 1.8 + vec2(uTime * 0.012, -uTime * 0.009)).rg * 2.0 - 1.0;
  vec2 n2 = texture(uNoise, uv * 4.2 - vec2(uTime * 0.018, uTime * 0.014)).ba * 2.0 - 1.0;
  vec2 flow = (curl * 1.85 + vec2(gx, gy) * 0.32 + (n1 * 0.65 + n2 * 0.35) * 0.004) * (uDt * 60.0);

  vec2 warpedUv = uv + flow * 0.021 - radialPush;

  vec2 edge = smoothstep(0.0, 0.08, warpedUv) * smoothstep(1.0, 0.92, warpedUv);
  float edgeMask = edge.x * edge.y;

  vec3 prev = texture(uPrevOil, clamp(warpedUv, 0.002, 0.998)).rgb;
  vec3 blur = texture(uBlurOil, clamp(warpedUv, 0.002, 0.998)).rgb;

  vec3 col = mix(prev, prev * 1.014 - blur * 0.014, 0.45);
  float decay = pow(0.986, uDt * 60.0);
  col *= decay * edgeMask;

  // Delicate marbled oil-paint wake only when swimming/skimming gently (NO bright flash on water impact!)
  float surfProx = exp(-abs(uFishHeight) * 1.15);
  float wakeRadius = 0.022;
  float wakeMask = exp(-(d * d) / (wakeRadius * wakeRadius));

  float swirlPhase = atan(p.y, p.x) * 2.0 + d * 18.0 - uTime * 1.0;
  float pigmentNoise = texture(uNoise, vUv * 3.0 + vec2(uTime * 0.035, -uTime * 0.022)).r;
  vec3 goldOil   = vec3(0.76, 0.46, 0.14);
  vec3 indigoOil = vec3(0.18, 0.24, 0.56);
  vec3 violetOil = vec3(0.36, 0.16, 0.58);

  vec3 pigment = mix(indigoOil, goldOil, smoothstep(0.32, 0.78, sin(swirlPhase) * 0.5 + 0.5));
  pigment = mix(pigment, violetOil, smoothstep(0.42, 0.85, pigmentNoise) * 0.6);

  float inject = wakeMask * surfProx * (0.045 + uFishSpeed * 0.008) * uOilStrength;
  col += pigment * inject * (uDt * 60.0);

  col = clamp(col, 0.0, 0.85);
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
// SHARED DYNAMIC NIGHT-SKY TIMELAPSE GLSL
// - Slow celestial sphere rotation (night timelapse)
// - Gravitationally-lensed Black Hole with slowly swirling accretion disk
// - Slowly rotating Spiral Galaxy
// - Pitch-black sky with crisp twinkling stars, Milky Way dust rifts & subtle clouds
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

// Rodrigues rotation around arbitrary unit axis (for night-sky timelapse wheeling)
vec3 rotateAxis(vec3 v, vec3 axis, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return v * c + cross(axis, v) * s + axis * dot(axis, v) * (1.0 - c);
}

vec3 starLayer(vec3 dir, float scale, float density, float brightness, float sparkleBoost) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;

  vec3 rnd = hash33(id);
  float exists = step(1.0 - density, rnd.z);
  vec3 offset = (rnd - 0.5) * 0.72;
  float d = length(f - offset);

  float size = mix(0.022, 0.072, rnd.x * rnd.x * rnd.x);
  float core = smoothstep(size, 0.0, d);
  float halo = exp(-d * 22.0) * (0.28 + 0.35 * rnd.x);

  float twinkle = 0.84 + 0.16 * sin(uTime * (0.9 + rnd.y * 1.9) + rnd.x * 62.8318);

  vec3 starCol = mix(vec3(0.62, 0.80, 1.00), vec3(1.00, 0.82, 0.56), rnd.y);
  starCol = mix(starCol, vec3(1.0), 0.42);

  float lum = (core * core * 1.35 + halo * sparkleBoost) * exists * twinkle * brightness;
  return starCol * lum;
}

vec4 getBiomeWeights(vec2 worldXZ) {
  if (uThemeMode == 1) return vec4(1.0, 0.0, 0.0, 0.0);
  if (uThemeMode == 2) return vec4(0.0, 1.0, 0.0, 0.0);
  if (uThemeMode == 3) return vec4(0.0, 0.0, 1.0, 0.0);
  if (uThemeMode == 4) return vec4(0.0, 0.0, 0.0, 1.0);

  float t1 = sin(worldXZ.x * 0.0045 + worldXZ.y * 0.0030) * 0.5 + 0.5;
  float t2 = cos(worldXZ.x * 0.0032 - worldXZ.y * 0.0048 + 1.2) * 0.5 + 0.5;
  float w1 = (1.0 - t1) * (1.0 - t2) + 0.16;
  float w2 = t1 * (1.0 - t2) + 0.14;
  float w3 = (1.0 - t1) * t2 + 0.12;
  float w4 = t1 * t2 + 0.14;
  vec4 w = vec4(w1, w2, w3, w4);
  return w / (w.x + w.y + w.z + w.w);
}

// ============================================================================
// DYNAMIC TIMELAPSE NIGHT SKY:
// - Slow celestial rotation (night timelapse)
// - Gravitationally-lensed Black Hole with rotating relativistic accretion disk
// - Rotating grand-design Spiral Galaxy
// - Sweeping Milky Way & crisp stars on pitch-black night void
// ============================================================================
vec3 sampleSky(vec3 rd, vec4 biome, float detailLevel) {
  vec3 rawDir = normalize(rd);
  float elev = abs(rawDir.y);

  // Slow, hypnotic astrophotography night-timelapse rotation of the entire heavens
  vec3 celestialPole = normalize(vec3(0.26, 0.62, 0.74));
  float timelapseAngle = uTime * 0.022;

  // --- BLACK HOLE GRAVITATIONAL LENSING & ROTATING ACCRETION DISK ---
  // Positioned high in the forward-upper sky dome, slowly drifting with the timelapse
  vec3 bhDir = normalize(vec3(
    sin(uTime * 0.007 + 0.25) * 0.42,
    0.34 + 0.04 * cos(uTime * 0.006),
    cos(uTime * 0.007 + 0.25) * 0.84
  ));

  float bhDot = dot(rawDir, bhDir);
  vec3 lensedDir = rawDir;
  float bhShadowMask = 1.0;
  vec3 bhEmission = vec3(0.0);

  if (bhDot > 0.76) {
    // Local orthonormal tangent basis around the Black Hole center
    vec3 bhRight = normalize(cross(vec3(0.0, 1.0, 0.0), bhDir));
    vec3 bhUp = cross(bhDir, bhRight);

    vec2 bPos = vec2(dot(rawDir, bhRight), dot(rawDir, bhUp));
    // Tilt the black hole slightly (~18 deg) for dramatic composition
    float ca = 0.951, sa = -0.309;
    vec2 p = vec2(bPos.x * ca - bPos.y * sa, bPos.x * sa + bPos.y * ca);
    float r = length(p);
    float ehR = 0.052; // Event horizon angular radius

    // 1) Gravitational lensing bends background stars & Milky Way around the event horizon
    float lensPull = (ehR * ehR * 1.45) / (r * r + 0.0006);
    vec2 deflect = (r > 0.0005) ? (p / r) * min(lensPull, 0.35) : vec2(0.0);
    // Un-tilt deflection back to world space
    vec2 dWorld = vec2(deflect.x * ca + deflect.y * sa, -deflect.x * sa + deflect.y * ca);
    lensedDir = normalize(rawDir - bhRight * dWorld.x - bhUp * dWorld.y);

    // Pitch-black event horizon shadow
    bhShadowMask = smoothstep(ehR * 0.96, ehR * 1.06, r);

    // 2) Thin razor-crisp relativistic Photon Ring right around the shadow
    float photonRing = exp(-pow((r - ehR * 1.07) / 0.0055, 2.0));

    // 3) Gravitationally bent upper & lower lensed accretion arches (Interstellar Gargantua effect!)
    float haloR = max(r, ehR * 1.02);
    float archBand = exp(-pow((r - ehR * 1.38) / 0.038, 2.0)) * smoothstep(ehR * 0.95, ehR * 1.15, r);
    float archAngle = atan(p.y, p.x);
    float archSpin = archAngle * 2.0 - uTime * 0.14 + 4.8 / (haloR + 0.06);
    float archTex = fbm3(vec2(archSpin * 0.22, haloR * 14.0 - uTime * 0.05));
    float archDetail = smoothstep(0.28, 0.82, archTex);

    // 4) Main tilted elliptical accretion disk sweeping across the front of the event horizon
    vec2 dp = vec2(p.x, p.y * 4.2); // Foreshortened ~14 deg inclined disk
    float dr = length(dp);
    float diskOuter = smoothstep(0.29, 0.095, dr);
    float diskInner = smoothstep(ehR * 0.92, ehR * 1.28, dr);
    float diskMask = diskOuter * diskInner;

    // Front half of disk passes IN FRONT of the black hole shadow!
    float frontHalf = smoothstep(0.015, -0.025, p.y);
    float diskAngle = atan(dp.y, dp.x);
    // Differential Keplerian rotation: inner plasma orbits slightly faster than outer dust
    float keplerSpin = diskAngle - uTime * (0.20 + 0.025 / (dr + 0.04)) + log(dr + 0.02) * 3.8;
    float swirl1 = fbm3(vec2(keplerSpin * 0.28, dr * 16.0 - uTime * 0.035));
    float swirl2 = nTex(vec2(keplerSpin * 0.55 + swirl1 * 0.4, dr * 28.0));
    float diskFilaments = smoothstep(0.22, 0.85, swirl1 * 0.65 + swirl2 * 0.35);

    // Relativistic Doppler beaming (left approaching side slightly brighter/warmer gold-white)
    float doppler = 0.78 + 0.42 * smoothstep(-0.18, 0.18, -p.x);

    // Accretion disk color palette synced with cosmic biome
    vec3 hotCore   = vec3(1.00, 0.92, 0.76);
    vec3 goldDisk  = mix(vec3(1.00, 0.62, 0.20), vec3(0.45, 0.84, 1.00), biome.y * 0.55);
    vec3 outerDisk = mix(vec3(0.68, 0.24, 0.14), vec3(0.48, 0.24, 0.78), biome.w * 0.7 + biome.z * 0.4);

    vec3 diskCol = mix(outerDisk, goldDisk, smoothstep(0.26, 0.09, dr));
    diskCol = mix(diskCol, hotCore, smoothstep(0.11, ehR * 1.12, dr));

    // Combine front disk (occludes shadow) + lensed arches (outside shadow) + photon ring
    vec3 frontDiskLight = diskCol * diskMask * (0.45 + 1.15 * diskFilaments) * doppler;
    vec3 archLight = mix(outerDisk, goldDisk, archDetail) * archBand * (0.35 + 0.95 * archDetail) * doppler * bhShadowMask;
    vec3 ringLight = hotCore * photonRing * 1.55 * doppler;

    // Front half of the disk passes cleanly in front of the black shadow
    float frontOcclusion = diskMask * frontHalf * smoothstep(0.18, 0.55, diskFilaments + 0.35);
    bhShadowMask = mix(bhShadowMask, 1.0, clamp(frontOcclusion * 0.92, 0.0, 1.0));

    bhEmission = archLight * 0.88 + frontDiskLight * mix(bhShadowMask, 1.0, frontHalf) * 1.15 + ringLight;
  }

  // Apply timelapse rotation to the lensed celestial ray!
  vec3 dir = rotateAxis(lensedDir, celestialPole, timelapseAngle);

  // TRUE PITCH-BLACK NIGHT SKY
  vec3 sky = vec3(0.0022, 0.0032, 0.0078);
  vec2 worldShift = uCamPos.xz * 0.00016;

  // --- MILKY WAY GALACTIC BAND (slowly wheeling in the night timelapse) ---
  vec3 gAxis = normalize(vec3(0.42, 0.64, -0.64));
  vec3 gTan1 = normalize(cross(gAxis, vec3(0.0, 1.0, 0.0)));
  vec3 gTan2 = cross(gAxis, gTan1);

  float gLat = dot(dir, gAxis);
  float gLon = atan(dot(dir, gTan2), dot(dir, gTan1));

  vec2 gUv = vec2(gLon * 0.28 + worldShift.x, gLat * 1.15 + worldShift.y);

  // Gentle internal cosmic nebula drift (timelapse turbulence)
  float nebDrift = uTime * 0.0045;
  float wA = fbm3(gUv * 1.55 + vec2(0.4 + nebDrift, 0.2 - nebDrift * 0.6));
  float wB = fbm4(gUv * 2.95 + vec2(wA * 0.72 - nebDrift * 0.5, -wA * 0.54));
  float wC = fbm3(gUv * 5.20 - vec2(wB * 0.50, wA * 0.42 + nebDrift * 0.4));

  float warpedLat = gLat + (wA - 0.5) * 0.30;
  float band = exp(-pow(warpedLat * 3.1, 2.0));
  float innerBand = exp(-pow(warpedLat * 6.2, 2.0));
  float coreSpot = exp(-pow(warpedLat * 3.8, 2.0)) * pow(max(0.0, cos(gLon - 0.55)), 2.6);

  vec2 nUv = vec2(atan(dir.z, dir.x) * 0.32, abs(dir.y) * 1.4) + worldShift * 0.8;
  float outerNeb = smoothstep(0.56, 0.88, fbm3(nUv * 1.9 + vec2(wA * 0.4)));

  float dustNoise = fbm4(gUv * 3.9 + vec2(wB * 0.65, -wC * 0.35));
  float dustRift = smoothstep(0.42, 0.68, dustNoise) * exp(-pow(warpedLat * 5.8, 2.0));

  vec3 mwGold    = vec3(1.00, 0.72, 0.38);
  vec3 mwAmber   = vec3(1.00, 0.52, 0.16);
  vec3 mwSapph   = vec3(0.22, 0.48, 0.96);
  vec3 mwCyan    = vec3(0.12, 0.82, 0.94);
  vec3 mwViolet  = vec3(0.58, 0.28, 0.88);
  vec3 mwCrimson = vec3(0.96, 0.28, 0.26);

  vec3 outerCol = mix(mwSapph, mwCyan, biome.y) * (1.0 - biome.z * 0.3)
                + mwViolet * (biome.w * 0.85 + biome.z * 0.55 + biome.x * 0.22);
  vec3 coreCol  = mwGold * (biome.x + biome.w * 0.45)
                + vec3(1.00, 0.82, 0.30) * biome.y
                + mwAmber * biome.z;

  float cloudTex = smoothstep(0.24, 0.82, wB);
  float fineFil  = smoothstep(0.35, 0.85, wC);

  vec3 nebula = vec3(0.0);
  nebula += outerCol * band * (0.28 + 0.95 * cloudTex) * 0.72;
  nebula += mix(outerCol, vec3(0.85, 0.90, 1.0), 0.45) * innerBand * fineFil * 0.55;
  nebula += coreCol * (coreSpot * 1.45 + innerBand * pow(cloudTex, 2.0) * 0.82);
  nebula += mwCrimson * (biome.y * 0.85 + biome.x * 0.18 + biome.z * 0.25) * band * smoothstep(0.48, 0.80, wA) * 0.65;
  nebula += outerCol * outerNeb * 0.18;

  nebula *= (1.0 - dustRift * 0.84);
  sky += nebula;

  // --- SLOWLY ROTATING GRAND-DESIGN SPIRAL GALAXY (in a separate sky quadrant) ---
  vec3 galDir = normalize(vec3(-0.68, 0.38, 0.62));
  float galDot = dot(dir, galDir);
  if (galDot > 0.82) {
    vec3 gR = normalize(cross(vec3(0.0, 1.0, 0.0), galDir));
    vec3 gU = cross(galDir, gR);
    vec2 gp = vec2(dot(dir, gR), dot(dir, gU));
    // Tilt galaxy disk for dramatic 3D perspective
    vec2 gpTilt = vec2(gp.x * 0.86 - gp.y * 0.50, (gp.x * 0.50 + gp.y * 0.86) * 2.15);
    float gr = length(gpTilt);
    if (gr < 0.28) {
      float ga = atan(gpTilt.y, gpTilt.x);
      // Logarithmic 2-arm spiral slowly turning like a cosmic timelapse
      float spin = ga * 2.0 - log(gr + 0.012) * 5.2 - uTime * 0.11;
      float arms = pow(0.5 + 0.5 * cos(spin), 2.4);
      float armNoise = fbm3(vec2(spin * 0.22, gr * 14.0));
      float envelope = exp(-gr * 12.5);
      float nucleus = exp(-gr * 34.0);

      vec3 galArmCol = mix(vec3(0.32, 0.62, 1.00), vec3(0.76, 0.42, 0.96), smoothstep(0.06, 0.22, gr));
      vec3 galCoreCol = vec3(1.00, 0.84, 0.58);
      vec3 galCol = galArmCol * arms * envelope * (0.45 + 1.15 * armNoise) * 1.25 + galCoreCol * nucleus * 1.45;
      sky += galCol;
    }
  }

  // --- CRISP MULTI-LAYER STARFIELD (rotating smoothly with the night timelapse) ---
  vec3 stars = vec3(0.0);
  stars += starLayer(dir, 46.0, 0.16, 1.65, 1.2);
  stars += starLayer(dir + vec3(0.37, 0.19, 0.71), 98.0, 0.28, 1.15, 0.8);
  if (detailLevel > 0.5) {
    stars += starLayer(dir + vec3(0.81, 0.43, 0.17), 185.0, 0.42, 0.62 + band * 1.15, 0.4);
    stars += starLayer(dir + vec3(0.14, 0.67, 0.52), 310.0, 0.48, 0.28 + innerBand * 0.95, 0.2);
  } else {
    stars += starLayer(dir + vec3(0.81, 0.43, 0.17), 145.0, 0.34, 0.52 + band * 0.85, 0.35);
  }
  stars *= (1.0 - dustRift * 0.45);
  sky += stars;

  // Apply Black Hole Event Horizon shadow + Accretion Disk emission over background stars
  sky = sky * bhShadowMask + bhEmission;

  // --- SUBTLE LUMINOUS MILKDROP HORIZON CLOUDS ---
  if (uCloudStrength > 0.01) {
    float cElev = elev + 0.06;
    vec2 cloudUv = rawDir.xz / (cElev + 0.24) * 0.20 + vec2(uTime * 0.004, -uTime * 0.002) + worldShift * 1.8;

    float c1 = fbm3(cloudUv);
    vec2 q = vec2(
      fbm3(cloudUv * 1.4 + vec2(c1 * 0.5, 0.12)),
      fbm3(cloudUv * 1.4 + vec2(-0.15, c1 * 0.5))
    );
    float cDensity = fbm4(cloudUv + q * 0.45);

    float horizonBand = exp(-pow((elev - 0.055) * 8.5, 2.0)) * 0.82 + exp(-pow((elev - 0.18) * 4.0, 2.0)) * 0.20;
    float cloudMask = smoothstep(0.49, 0.83, cDensity) * horizonBand * uCloudStrength;

    float innerLight = smoothstep(0.56, 0.86, cDensity);
    vec3 warmGlow = mix(vec3(0.72, 0.46, 0.26), vec3(0.98, 0.80, 0.56), innerLight);
    vec3 silverEdge = mix(vec3(0.05, 0.08, 0.16), vec3(0.38, 0.52, 0.74), innerLight);
    vec3 cloudCol = mix(silverEdge, warmGlow, innerLight * 0.82 + 0.12 * biome.x + 0.18 * biome.z);

    sky = mix(sky, sky * 0.28 + cloudCol * 0.78, clamp(cloudMask * 0.72, 0.0, 0.76));
  }

  return sky;
}
`;

// ============================================================================
// PASS 3: Main Full-Res Dynamic Timelapse Sky + Seamless Mirror Liquid-Sky Sea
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
// - Gentle ambient ocean swells flattening smoothly to the horizon
// - Height-dependent dispersive gravity-capillary wave trains + central rebound cavity
// ============================================================================
vec3 getWaterNormal(vec2 worldXZ, float dist) {
  float atten = 1.0 / (1.0 + dist * 0.022 + dist * dist * 0.00018);
  float amp = (0.016 + 0.068 * uWaterStrength) * atten;

  vec2 p1 = worldXZ * 0.055 + vec2(uTime * 0.036, uTime * 0.024);
  vec2 p2 = worldXZ * 0.125 - vec2(uTime * 0.048, -uTime * 0.032);
  vec2 p3 = worldXZ * 0.250 + vec2(-uTime * 0.060, uTime * 0.044);

  vec4 n1 = nTex4(p1);
  vec4 n2 = nTex4(p2);
  vec4 n3 = nTex4(p3);

  vec2 slope = (n1.rg - 0.5) * 1.0 + (n2.ba - 0.5) * 0.60 + (n3.rg - 0.5) * 0.28;
  slope *= amp * 2.0;

  // Realistic dispersive liquid wave packets scaling strongly with impact height/strength (rip.w)
  for (int i = 0; i < 8; i++) {
    vec4 rip = uRipples[i];
    if (rip.w <= 0.001) continue;
    float age = uTime - rip.z;
    if (age < 0.0 || age > 9.5) continue;

    vec2 dVec = worldXZ - rip.xy;
    float d = length(dVec);
    vec2 dir2 = dVec / max(d, 0.04);

    // Stronger splashes travel slightly faster, have wider wave packets & deeper troughs
    float energy = rip.w;
    float speed = 4.4 + min(energy, 2.2) * 1.45;
    float radius = age * speed + 0.25;
    float ringDist = d - radius;

    // 1) Primary rolling gravity wave packet (multiple dispersive crests behind the front)
    float packetWidth = 0.22 / (1.0 + energy * 0.45 + age * 0.18);
    float env = exp(-ringDist * ringDist * packetWidth) * exp(-age * 0.38) * energy;
    if (env > 0.0008) {
      float k = 3.2 / (1.0 + energy * 0.16);
      float wave = cos(ringDist * k - age * 5.2) * env * 0.46;
      // Fine capillary leading ripples ahead of the main crest
      float capEnv = exp(-pow(ringDist - 0.9, 2.0) * 0.85) * exp(-age * 0.72) * energy;
      float capWave = cos(ringDist * 8.5 - age * 11.0) * capEnv * 0.14;
      slope += dir2 * (wave + capWave);
    }

    // 2) Central cavity & Worthington rebound depression right after a strong plunge
    if (age < 2.2 && d < 3.6) {
      float cavityEnv = exp(-d * d * 0.65) * exp(-age * 1.85) * energy;
      float rebound = sin(age * 7.5) * cavityEnv * 0.42;
      slope += dir2 * (d * rebound);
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

      vec3 N = getWaterNormal(hitXZ, t);

      // Pure mirror reflection of the dynamic rotating night sky, black hole & galaxies!
      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);

      // Seamless Fresnel (no artificial impact glow — ripples show purely through realistic mirror refraction/warping)
      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.88, 1.0, pow(1.0 - NoV, 2.2));
      vec3 deepVoid = vec3(0.002, 0.003, 0.008);

      // Subtle MilkDrop Oil-Paint Marbled Currents (never flashing on impact)
      vec3 oilSurface = vec3(0.0);
      if (uOilStrength > 0.01) {
        vec2 oUv = hitXZ * 0.018 + vec2(uTime * 0.005, -uTime * 0.0035);
        vec2 oWarp = vec2(
          fbm3(oUv + vec2(0.0, uTime * 0.004)),
          fbm3(oUv + vec2(4.2, -uTime * 0.003))
        );
        float marble = fbm4(oUv * 1.45 + (oWarp - 0.5) * 1.65);
        float vein = smoothstep(0.56, 0.76, marble) * (1.0 - smoothstep(0.76, 0.92, marble));

        vec3 oilGold   = vec3(0.92, 0.58, 0.16);
        vec3 oilPearl  = vec3(0.85, 0.86, 0.96);
        vec3 oilViolet = vec3(0.40, 0.18, 0.66);
        vec3 procOil = mix(oilViolet, oilGold, smoothstep(0.35, 0.72, oWarp.x));
        procOil = mix(procOil, oilPearl, smoothstep(0.62, 0.86, oWarp.y) * 0.45);

        float distFade = exp(-t * 0.012);
        oilSurface += procOil * vein * (0.09 + 0.28 * biome.z) * distFade;

        vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
        if (oilUv.x > 0.01 && oilUv.x < 0.99 && oilUv.y > 0.01 && oilUv.y < 0.99) {
          vec2 edge = smoothstep(0.01, 0.14, oilUv) * smoothstep(0.99, 0.86, oilUv);
          vec3 liveOil = texture(uOilTex, oilUv).rgb;
          vec3 liveBlur = texture(uOilBlur, oilUv).rgb;
          oilSurface += (liveOil * 0.58 + liveBlur * 0.30) * edge.x * edge.y;
        }
        oilSurface *= uOilStrength;
      }

      col = mix(deepVoid, reflectedSky, fresnel) + oilSurface * 0.58;

      // Seamless imperceptible horizon continuity
      float seamBlend = exp(-abs(rd.y) * 42.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * 0.85);
    }
  } else {
    // --- SUBMERGED INSIDE THE LIQUID COSMOS ---
    float depth = -uCamPos.y;
    vec3 abyssCol = vec3(0.0025, 0.0045, 0.012);

    if (rd.y > 0.0) {
      float t = depth / max(rd.y, 0.002);
      vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 400.0);
      vec3 N = getWaterNormal(hitXZ, t);
      vec3 refr = normalize(rd + vec3(N.x, 0.0, N.z) * 0.48);
      vec3 skyAbove = sampleSky(refr, biome, 0.0);

      vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
      vec3 liveOil = vec3(0.0);
      if (oilUv.x > 0.02 && oilUv.x < 0.98 && oilUv.y > 0.02 && oilUv.y < 0.98) {
        liveOil = texture(uOilTex, oilUv).rgb * uOilStrength * 0.45;
      }

      float snell = smoothstep(0.01, 0.35, rd.y);
      col = mix(abyssCol, skyAbove * vec3(0.84, 0.92, 1.05) + liveOil, snell * exp(-depth * 0.11));
    } else {
      vec3 deepMirror = sampleSky(vec3(rd.x, -rd.y, rd.z), biome, 0.0) * 0.32;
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
    env += oil * smoothstep(0.15, -0.35, dir.y) * 0.85;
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
  float spec1 = pow(max(dot(reflect(-L1, N), V), 0.0), 48.0);
  float spec2 = pow(max(dot(reflect(-L2, N), V), 0.0), 32.0);
  vec3 specCol = vec3(1.0, 0.94, 0.84) * spec1 * 1.25 + vec3(0.68, 0.86, 1.0) * spec2 * 0.75;

  vec3 prismRim = mix(vec3(0.72, 0.88, 1.0), vec3(1.0, 0.86, 0.62), smoothstep(-0.3, 0.5, N.y));
  vec3 col = mix(crystalRefract, crystalReflect, 0.45 + 0.55 * fresnel) + specCol;
  col += prismRim * (0.14 + 0.78 * fresnel);

  float alpha = 0.94;

  if (vAttr.x > 0.5 && vAttr.x < 1.5) {
    float span = vAttr.y;
    float veins = pow(abs(sin(vLocalPos.z * 28.0 + span * 10.0)), 12.0);
    col += prismRim * veins * 0.52;
    alpha = mix(0.76, 0.34, span) + fresnel * 0.42 + veins * 0.16;
    alpha = clamp(alpha * mix(0.8, 1.0, uWingSpread), 0.25, 0.95);
  } else if (vAttr.x >= 1.5) {
    alpha = clamp(mix(0.84, 0.45, vAttr.y) + fresnel * 0.35, 0.35, 0.95);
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
// PASS 5: Realistic Translucent Liquid Droplets (NO artificial glowing flash!)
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
  gl_PointSize = clamp((aSize * 210.0 * uPixelRatio) / dist, 1.5, 16.0);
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
  // Realistic spherical water droplet: dark liquid body + subtle upper-rim sky reflection (zero neon glow)
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;

  float edge = smoothstep(1.0, 0.65, r2);
  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 n = vec3(p.x, -p.y, z);

  // Subtle Fresnel rim + tiny pinpoint sky glint on the curved water bead
  float fresnel = pow(1.0 - z, 2.2);
  float glint = pow(max(dot(n, normalize(vec3(0.3, 0.7, 0.65))), 0.0), 18.0);

  vec3 dropletCol = mix(vec3(0.04, 0.06, 0.12), vColor * 0.72, fresnel * 0.85) + vColor * glint * 0.55;
  float alpha = edge * (0.28 + 0.52 * fresnel + 0.25 * glint) * vAlpha;

  fragColor = vec4(dropletCol, alpha);
}
`;
