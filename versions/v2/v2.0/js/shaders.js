// GLSL ES 3.00 Shaders for Star Swimming
// - Pitch-black night sky where stars, Milky Way nebulae & subtle clouds bring all color and light
// - Seamless, imperceptible sky-to-liquid-sky mirror boundary
// - MilkDrop 3.37 effects: Water (Moon Waves), Clouds (Night Cloud Dance), Oil Paint (liquid gold)
// - Crystal / Inverse-Mirror 3D Flying Fish reflecting both sky and sea around it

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
// PASS 1: MilkDrop Oil-Paint Fluid Feedback Warp (martin - liquid gold style)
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

  // Curl + gradient advection for swirling marbled oil-paint filaments
  vec2 curl = vec2(-gy, gx);
  vec2 n1 = texture(uNoise, uv * 1.8 + vec2(uTime * 0.012, -uTime * 0.009)).rg * 2.0 - 1.0;
  vec2 n2 = texture(uNoise, uv * 4.2 - vec2(uTime * 0.018, uTime * 0.014)).ba * 2.0 - 1.0;
  vec2 flow = (curl * 1.85 + vec2(gx, gy) * 0.35 + (n1 * 0.65 + n2 * 0.35) * 0.004) * (uDt * 60.0);

  vec2 warpedUv = uv + flow * 0.021;

  vec2 edge = smoothstep(0.0, 0.08, warpedUv) * smoothstep(1.0, 0.92, warpedUv);
  float edgeMask = edge.x * edge.y;

  vec3 prev = texture(uPrevOil, clamp(warpedUv, 0.002, 0.998)).rgb;
  vec3 blur = texture(uBlurOil, clamp(warpedUv, 0.002, 0.998)).rgb;

  vec3 col = mix(prev, prev * 1.016 - blur * 0.015, 0.45);
  float decay = pow(0.985, uDt * 60.0);
  col *= decay * edgeMask;

  // Inject liquid-gold, amber, pearlescent & cosmic-violet oil paint along fish wake & splashes
  vec2 p = vUv - vec2(0.5);
  float d = length(p);

  float surfProx = exp(-abs(uFishHeight) * 0.85);
  float wakeRadius = 0.022 + uSplashEnergy * 0.048;
  float wakeMask = exp(-(d * d) / (wakeRadius * wakeRadius));

  float swirlPhase = atan(p.y, p.x) * 2.0 + d * 18.0 - uTime * 1.2;
  float pigmentNoise = texture(uNoise, vUv * 3.0 + vec2(uTime * 0.04, -uTime * 0.025)).r;
  vec3 goldOil   = vec3(1.00, 0.66, 0.20);
  vec3 pearlOil  = vec3(0.95, 0.94, 1.00);
  vec3 violetOil = vec3(0.45, 0.22, 0.72);
  vec3 cyanOil   = vec3(0.22, 0.76, 0.92);

  vec3 pigment = mix(goldOil, pearlOil, smoothstep(0.35, 0.78, sin(swirlPhase) * 0.5 + 0.5));
  pigment = mix(pigment, violetOil, smoothstep(0.45, 0.85, pigmentNoise) * 0.55);
  pigment = mix(pigment, cyanOil, clamp(uSplashEnergy * 0.5, 0.0, 0.45));

  float inject = wakeMask * (surfProx * (0.14 + uFishSpeed * 0.022) + uSplashEnergy * 0.58) * uOilStrength;
  col += pigment * inject * (uDt * 60.0);

  col = clamp(col, 0.0, 1.4);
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
// SHARED COSMIC SKY & NEBULA GLSL CHUNK (used by both WORLD_FRAG and crystal FISH_FRAG)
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

// Crisp astrophotography pinpoint star layer with gentle, serene scintillation
vec3 starLayer(vec3 dir, float scale, float density, float brightness, float sparkleBoost) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;

  vec3 rnd = hash33(id);
  float exists = step(1.0 - density, rnd.z);
  vec3 offset = (rnd - 0.5) * 0.72;
  vec3 diff = f - offset;
  float d = length(diff);

  // Pin-sharp stellar core + delicate airy halo
  float size = mix(0.022, 0.072, rnd.x * rnd.x * rnd.x);
  float core = smoothstep(size, 0.0, d);
  float halo = exp(-d * 22.0) * (0.28 + 0.35 * rnd.x);

  // Subtle calm scintillation (no frantic flickering)
  float twinkle = 0.84 + 0.16 * sin(uTime * (0.9 + rnd.y * 1.9) + rnd.x * 62.8318);

  // True blackbody star colors (sapphire-white, crisp white, warm gold, pale amber)
  vec3 starCol = mix(
    vec3(0.62, 0.80, 1.00),
    vec3(1.00, 0.82, 0.56),
    rnd.y
  );
  starCol = mix(starCol, vec3(1.0), 0.42);

  float lum = (core * core * 1.35 + halo * sparkleBoost) * exists * twinkle * brightness;
  return starCol * lum;
}

vec4 getBiomeWeights(vec2 worldXZ) {
  if (uThemeMode == 1) return vec4(1.0, 0.0, 0.0, 0.0); // Via Lactea Dourada
  if (uThemeMode == 2) return vec4(0.0, 1.0, 0.0, 0.0); // Nebulosa Prisma
  if (uThemeMode == 3) return vec4(0.0, 0.0, 1.0, 0.0); // Ouro Liquido
  if (uThemeMode == 4) return vec4(0.0, 0.0, 0.0, 1.0); // Arco Indigo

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
// PITCH-BLACK NIGHT SKY + HIGH-CONTRAST MILKY WAY NEBULA + SUBTLE HORIZON CLOUDS
// ============================================================================
vec3 sampleSky(vec3 rd, vec4 biome, float detailLevel) {
  vec3 dir = normalize(rd);
  // Mirror-safe elevation: stays completely continuous at dir.y == 0 so sky & sea have zero seam
  float elev = abs(dir.y);

  // TRUE PITCH-BLACK NIGHT SKY — elements bring all color and luminescence
  vec3 sky = vec3(0.0025, 0.0035, 0.0085);

  // Subtle world parallax as you explore the procedural cosmic map (sky itself stays serene)
  vec2 worldShift = uCamPos.xz * 0.00018;

  // --- MILKY WAY GALACTIC BAND & COLORFUL NEBULAE ---
  // Sweeping diagonal galactic plane crossing the sky and descending seamlessly into the sea
  vec3 gAxis = normalize(vec3(0.42, 0.64, -0.64));
  vec3 gTan1 = normalize(cross(gAxis, vec3(0.0, 1.0, 0.0)));
  vec3 gTan2 = cross(gAxis, gTan1);

  float gLat = dot(dir, gAxis);
  float gLon = atan(dot(dir, gTan2), dot(dir, gTan1));

  vec2 gUv = vec2(gLon * 0.28 + worldShift.x, gLat * 1.15 + worldShift.y);

  // Domain-warped nebula clouds (rich astrophotography filaments)
  float wA = fbm3(gUv * 1.55 + vec2(0.4, 0.2));
  float wB = fbm4(gUv * 2.95 + vec2(wA * 0.72, -wA * 0.54));
  float wC = fbm3(gUv * 5.20 - vec2(wB * 0.50, wA * 0.42));

  // Sweeping galactic band + bright galactic core
  float warpedLat = gLat + (wA - 0.5) * 0.30;
  float band = exp(-pow(warpedLat * 3.1, 2.0));
  float innerBand = exp(-pow(warpedLat * 6.2, 2.0));
  float coreSpot = exp(-pow(warpedLat * 3.8, 2.0)) * pow(max(0.0, cos(gLon - 0.55)), 2.6);

  // Secondary faint nebula wisps away from the Milky Way so the whole sky feels alive
  vec2 nUv = vec2(atan(dir.z, dir.x) * 0.32, elev * 1.4) + worldShift * 0.8;
  float outerNeb = smoothstep(0.56, 0.88, fbm3(nUv * 1.9 + vec2(wA * 0.4)));

  // High-contrast dark cosmic dust rifts (signature of Images 1, 3, 5)
  float dustNoise = fbm4(gUv * 3.9 + vec2(wB * 0.65, -wC * 0.35));
  float dustRift = smoothstep(0.42, 0.68, dustNoise) * exp(-pow(warpedLat * 5.8, 2.0));

  // Luminous nebula palettes per biome on black void
  vec3 mwGold    = vec3(1.00, 0.72, 0.38); // Warm golden Milky Way heart (Images 1 & 3)
  vec3 mwAmber   = vec3(1.00, 0.52, 0.16); // Liquid gold swirl (Image 4)
  vec3 mwSapph   = vec3(0.22, 0.48, 0.96); // Deep cosmic sapphire (Image 5)
  vec3 mwCyan    = vec3(0.12, 0.82, 0.94); // Nebula cyan-teal (Image 3)
  vec3 mwViolet  = vec3(0.58, 0.28, 0.88); // Deep indigo-violet (Image 5)
  vec3 mwCrimson = vec3(0.96, 0.28, 0.26); // Crimson emission nebula (Image 3)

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

  // Carve dramatic dark absorption dust lanes through the Milky Way
  nebula *= (1.0 - dustRift * 0.84);
  sky += nebula;

  // --- CRISP MULTI-LAYER STARFIELD (concentrated in the Milky Way + across the black sky) ---
  vec3 stars = vec3(0.0);
  stars += starLayer(dir, 46.0, 0.16, 1.65, 1.2); // Bright landmark stars
  stars += starLayer(dir + vec3(0.37, 0.19, 0.71), 98.0, 0.28, 1.15, 0.8); // Medium crisp stars
  if (detailLevel > 0.5) {
    // Dense pinpoint star dust + Milky Way star clouds
    stars += starLayer(dir + vec3(0.81, 0.43, 0.17), 185.0, 0.42, 0.62 + band * 1.15, 0.4);
    stars += starLayer(dir + vec3(0.14, 0.67, 0.52), 310.0, 0.48, 0.28 + innerBand * 0.95, 0.2);
  } else {
    stars += starLayer(dir + vec3(0.81, 0.43, 0.17), 145.0, 0.34, 0.52 + band * 0.85, 0.35);
  }
  // Dark dust rifts slightly dim background stars behind them
  stars *= (1.0 - dustRift * 0.45);
  sky += stars;

  // --- SUBTLE LUMINOUS MILKDROP HORIZON CLOUDS (Image 2 + Night Cloud Dance) ---
  // Kept delicate & wispy on black so they glow softly without creating a hard horizon wall
  if (uCloudStrength > 0.01) {
    float cElev = elev + 0.06;
    vec2 cloudUv = dir.xz / (cElev + 0.24) * 0.20 + vec2(uTime * 0.003, -uTime * 0.0015) + worldShift * 1.8;

    float c1 = fbm3(cloudUv);
    vec2 q = vec2(
      fbm3(cloudUv * 1.4 + vec2(c1 * 0.5, 0.12)),
      fbm3(cloudUv * 1.4 + vec2(-0.15, c1 * 0.5))
    );
    float cDensity = fbm4(cloudUv + q * 0.45);

    // Wispy cloud banks floating gently near the horizon (never forming a solid bar)
    float horizonBand = exp(-pow((elev - 0.055) * 8.5, 2.0)) * 0.85 + exp(-pow((elev - 0.18) * 4.0, 2.0)) * 0.22;
    float cloudMask = smoothstep(0.48, 0.82, cDensity) * horizonBand * uCloudStrength;

    float innerLight = smoothstep(0.56, 0.86, cDensity);
    vec3 warmGlow = mix(vec3(0.75, 0.48, 0.28), vec3(1.00, 0.82, 0.58), innerLight);
    vec3 silverEdge = mix(vec3(0.06, 0.09, 0.18), vec3(0.42, 0.56, 0.78), innerLight);
    vec3 cloudCol = mix(silverEdge, warmGlow, innerLight * 0.82 + 0.12 * biome.x + 0.18 * biome.z);

    // Additive-tinted blend keeps the surrounding night sky truly black
    sky = mix(sky, sky * 0.25 + cloudCol * 0.82, clamp(cloudMask * 0.78, 0.0, 0.80));
  }

  return sky;
}
`;

// ============================================================================
// PASS 3: Main Full-Res Cosmic Sky + Seamless Liquid-Sky Mirror Sea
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
// WATER SURFACE NORMAL (Serene Liquid Mirror + Interactive Fish Splash Ripples)
// ============================================================================
vec3 getWaterNormal(vec2 worldXZ, float dist) {
  // Smoothly flattens toward the far horizon so sky & sea become completely imperceptible
  float atten = 1.0 / (1.0 + dist * 0.022 + dist * dist * 0.00018);
  float amp = (0.018 + 0.072 * uWaterStrength) * atten;

  vec2 p1 = worldXZ * 0.055 + vec2(uTime * 0.036, uTime * 0.024);
  vec2 p2 = worldXZ * 0.125 - vec2(uTime * 0.048, -uTime * 0.032);
  vec2 p3 = worldXZ * 0.250 + vec2(-uTime * 0.060, uTime * 0.044);

  vec4 n1 = nTex4(p1);
  vec4 n2 = nTex4(p2);
  vec4 n3 = nTex4(p3);

  vec2 slope = (n1.rg - 0.5) * 1.0 + (n2.ba - 0.5) * 0.60 + (n3.rg - 0.5) * 0.28;
  slope *= amp * 2.0;

  // Interactive concentric physical ripple rings from flying fish leaps, skims & dives
  for (int i = 0; i < 8; i++) {
    vec4 rip = uRipples[i];
    if (rip.w <= 0.001) continue;
    float age = uTime - rip.z;
    if (age < 0.0 || age > 7.5) continue;

    vec2 dVec = worldXZ - rip.xy;
    float d = length(dVec);
    float radius = age * 4.8 + 0.35;
    float ringDist = d - radius;
    float env = exp(-ringDist * ringDist * 0.30) * exp(-age * 0.52) * rip.w;
    if (env > 0.001) {
      float wave = cos(ringDist * 3.8 - age * 5.0) * env * 0.32;
      slope += (dVec / max(d, 0.05)) * wave;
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
      // Pure serene night sky with gentle twinkling stars & nebulae
      col = sampleSky(rd, biome, 1.0);
    } else {
      // Pseudo-3D perspective liquid-sky ocean (martin - Moon Waves)
      float t = uCamPos.y / max(-rd.y, 0.0005);
      t = min(t, 1600.0);
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      vec3 N = getWaterNormal(hitXZ, t);

      // Pure mirror reflection of the starry sky & galaxies
      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.0002);
      vec3 reflectedSky = sampleSky(R, biome, 0.0);

      // Seamless Fresnel: 1.0 at the horizon so the division between sky and sea is imperceptible!
      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.88, 1.0, pow(1.0 - NoV, 2.2));
      vec3 deepVoid = vec3(0.002, 0.003, 0.008);

      // MilkDrop Oil-Paint Marbled Currents (Image 4 + martin - liquid gold)
      vec3 oilSurface = vec3(0.0);
      if (uOilStrength > 0.01) {
        vec2 oUv = hitXZ * 0.018 + vec2(uTime * 0.005, -uTime * 0.0035);
        vec2 oWarp = vec2(
          fbm3(oUv + vec2(0.0, uTime * 0.004)),
          fbm3(oUv + vec2(4.2, -uTime * 0.003))
        );
        float marble = fbm4(oUv * 1.45 + (oWarp - 0.5) * 1.65);
        float vein = smoothstep(0.56, 0.76, marble) * (1.0 - smoothstep(0.76, 0.92, marble));

        vec3 oilGold   = vec3(0.98, 0.62, 0.18);
        vec3 oilPearl  = vec3(0.90, 0.90, 0.98);
        vec3 oilViolet = vec3(0.42, 0.20, 0.68);
        vec3 procOil = mix(oilViolet, oilGold, smoothstep(0.35, 0.72, oWarp.x));
        procOil = mix(procOil, oilPearl, smoothstep(0.62, 0.86, oWarp.y) * 0.50);

        float distFade = exp(-t * 0.012);
        oilSurface += procOil * vein * (0.10 + 0.30 * biome.z) * distFade;

        // Live MilkDrop ping-pong oil-paint wake anchored around the flying fish
        vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
        if (oilUv.x > 0.01 && oilUv.x < 0.99 && oilUv.y > 0.01 && oilUv.y < 0.99) {
          vec2 edge = smoothstep(0.01, 0.14, oilUv) * smoothstep(0.99, 0.86, oilUv);
          vec3 liveOil = texture(uOilTex, oilUv).rgb;
          vec3 liveBlur = texture(uOilBlur, oilUv).rgb;
          oilSurface += (liveOil * 0.82 + liveBlur * 0.45) * edge.x * edge.y;
        }
        oilSurface *= uOilStrength;
      }

      // Delicate starlight glint only on active ripple crests
      float crest = clamp((1.0 - N.y) * 24.0, 0.0, 1.0);
      vec3 crestGlint = vec3(0.96, 0.88, 0.75) * crest * 0.22 * exp(-t * 0.02);

      col = mix(deepVoid, reflectedSky, fresnel) + oilSurface * 0.70 + crestGlint;

      // Ultra-subtle seamless horizon continuity (merges sky & mirror sea into one infinite space)
      float seamBlend = exp(-abs(rd.y) * 42.0);
      vec3 horizonSky = sampleSky(vec3(rd.x, 0.0005, rd.z), biome, 0.0);
      col = mix(col, horizonSky, seamBlend * 0.85);
    }
  } else {
    // --- SUBMERGED INSIDE THE LIQUID COSMOS (when diving with S!) ---
    float depth = -uCamPos.y;
    vec3 abyssCol = vec3(0.003, 0.005, 0.014);

    if (rd.y > 0.0) {
      float t = depth / max(rd.y, 0.002);
      vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 400.0);
      vec3 N = getWaterNormal(hitXZ, t);
      vec3 refr = normalize(rd + vec3(N.x, 0.0, N.z) * 0.42);
      vec3 skyAbove = sampleSky(refr, biome, 0.0);

      vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
      vec3 liveOil = vec3(0.0);
      if (oilUv.x > 0.02 && oilUv.x < 0.98 && oilUv.y > 0.02 && oilUv.y < 0.98) {
        liveOil = texture(uOilTex, oilUv).rgb * uOilStrength * 0.65;
      }

      float snell = smoothstep(0.01, 0.35, rd.y);
      col = mix(abyssCol, skyAbove * vec3(0.84, 0.92, 1.05) + liveOil, snell * exp(-depth * 0.11));
    } else {
      // Sunken cosmic mirror below you
      vec3 deepMirror = sampleSky(vec3(rd.x, -rd.y, rd.z), biome, 0.0) * 0.32;
      col = abyssCol + deepMirror * exp(-depth * 0.18);
    }
  }

  // Filmic tonemapping preserving true deep blacks and luminous stars/nebulae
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
layout(location = 2) in vec3 aAttr; // x: partId (0=body, 1=wing, 2=tail/dorsal), y: wingSpan, z: tailFactor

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

// Sample surrounding environment with inverse crystal-mirror behavior:
// reflects sky inverted into water and water/oil inverted into sky!
vec3 sampleCrystalEnv(vec3 dir, vec4 biome) {
  vec3 invDir = normalize(vec3(-dir.x, -dir.y, -dir.z));
  vec3 env = sampleSky(invDir, biome, 0.0);

  // When looking into the liquid-sea hemisphere of the reflection, weave in live MilkDrop oil-paint glow
  if (dir.y < 0.15 && uOilStrength > 0.01) {
    vec2 oilUv = clamp((vWorldPos.xz - uFishWorldXZ) / uOilWorldSize + 0.5 + dir.xz * 0.12, 0.02, 0.98);
    vec3 oil = texture(uOilTex, oilUv).rgb * uOilStrength;
    env += oil * smoothstep(0.15, -0.35, dir.y) * 0.95;
  }
  return env;
}

void main() {
  if (uReflection > 0.5 && vWorldPos.y > 0.02) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  // Flip normal for double-sided translucent wings when viewed from behind
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);
  vec4 biome = getBiomeWeights(uCamPos.xz);

  float NoV = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 2.4);

  // Subtle crystalline micro-facet shimmer along the body/wings
  vec3 R = reflect(-V, N);
  vec3 refr = refract(-V, N, 0.74);
  if (length(refr) < 0.01) refr = R;

  // Chromatic crystal dispersion (prismatic RGB split like cut quartz/diamond!)
  float disp = 0.045 + fresnel * 0.055;
  vec3 rDir = normalize(R + N * disp);
  vec3 gDir = R;
  vec3 bDir = normalize(R - N * disp);

  vec3 envR = sampleCrystalEnv(rDir, biome);
  vec3 envG = sampleCrystalEnv(gDir, biome);
  vec3 envB = sampleCrystalEnv(bDir, biome);
  vec3 crystalReflect = vec3(envR.r, envG.g, envB.b) * 1.45;

  // Internal crystal refraction of the opposite hemisphere (inverse mirror of sky & sea)
  vec3 crystalRefract = sampleCrystalEnv(-refr, biome) * 1.15;

  // Crisp diamond specular glints from the Milky Way & zenith starlight
  vec3 L1 = normalize(vec3(0.42, 0.80, -0.42));
  vec3 L2 = normalize(vec3(-0.35, -0.70, 0.55)); // Reflected sea starlight from underneath
  float spec1 = pow(max(dot(reflect(-L1, N), V), 0.0), 48.0);
  float spec2 = pow(max(dot(reflect(-L2, N), V), 0.0), 32.0);
  vec3 specCol = vec3(1.0, 0.94, 0.84) * spec1 * 1.25 + vec3(0.68, 0.86, 1.0) * spec2 * 0.75;

  // Prismatic crystal edge rim so the silhouette reads cleanly against the pitch-black starry sky
  vec3 prismRim = mix(vec3(0.72, 0.88, 1.0), vec3(1.0, 0.86, 0.62), smoothstep(-0.3, 0.5, N.y));
  vec3 col = mix(crystalRefract, crystalReflect, 0.45 + 0.55 * fresnel) + specCol;
  col += prismRim * (0.14 + 0.78 * fresnel);

  float alpha = 0.94;

  if (vAttr.x > 0.5 && vAttr.x < 1.5) {
    // Translucent crystal-glass pectoral wings with fine prismatic veins
    float span = vAttr.y;
    float veins = pow(abs(sin(vLocalPos.z * 28.0 + span * 10.0)), 12.0);
    col += prismRim * veins * 0.55;
    alpha = mix(0.76, 0.34, span) + fresnel * 0.42 + veins * 0.18;
    alpha = clamp(alpha * mix(0.8, 1.0, uWingSpread), 0.25, 0.95);
  } else if (vAttr.x >= 1.5) {
    // Crystal tail & dorsal fins
    alpha = clamp(mix(0.84, 0.45, vAttr.y) + fresnel * 0.35, 0.35, 0.95);
  }

  if (uReflection > 0.5) {
    float hFade = exp(vWorldPos.y * 0.16);
    col *= vec3(0.80, 0.88, 1.0);
    alpha *= 0.48 * hFade;
  }

  // Filmic tonemapping to match world shader
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alpha);
}
`;

// ============================================================================
// PASS 5: Bioluminescent Water Droplets & Stardust Trail Particles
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
  gl_PointSize = clamp((aSize * 240.0 * uPixelRatio) / dist, 1.5, 22.0);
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
  float glow = exp(-r2 * 4.5);
  fragColor = vec4(vColor * (0.8 + 0.6 * glow), glow * vAlpha);
}
`;
