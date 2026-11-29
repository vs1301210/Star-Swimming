// GLSL ES 3.00 Shaders for Star Swimming
// Inspired directly by MilkDrop 3.37 presets:
// - Water: martin - Moon Waves (pseudo-3D perspective water plane + sky reflection)
// - Clouds: diatribes - Night Cloud Dance (luminous cosine-octave horizon clouds)
// - Oil Paint: martin - liquid gold (luminance-gradient curl-warped feedback fluid)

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
// World-anchored rolling fluid canvas centered on the flying fish
// ============================================================================
export const OIL_WARP_FRAG = `#version 300 es
precision highp float;

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uPrevOil;
uniform sampler2D uBlurOil;
uniform sampler2D uNoise;
uniform vec2 uTexel;
uniform vec2 uWorldDelta; // shift in oil-UV space as the fish moves across the sea
uniform float uTime;
uniform float uDt;
uniform float uFishSpeed;
uniform float uFishHeight; // y position of fish relative to sea surface (y=0)
uniform float uSplashEnergy;
uniform vec2 uFishHeading; // normalized xz heading
uniform float uOilStrength;

void main() {
  // Re-project UV to keep oil trails anchored to the ocean surface
  vec2 uv = vUv + uWorldDelta;

  // MilkDrop 'liquid gold' style gradient from blurred previous frame (GetBlur1)
  vec2 hor = vec2(uTexel.x * 2.5, 0.0);
  vec2 ver = vec2(0.0, uTexel.y * 2.5);
  float gx = dot(texture(uBlurOil, uv - hor).rgb - texture(uBlurOil, uv + hor).rgb, vec3(0.333));
  float gy = dot(texture(uBlurOil, uv - ver).rgb - texture(uBlurOil, uv + ver).rgb, vec3(0.333));

  // Curl + gradient advection creates thick marbled oil-paint swirls
  vec2 curl = vec2(-gy, gx);
  vec2 n1 = texture(uNoise, uv * 1.8 + vec2(uTime * 0.015, -uTime * 0.011)).rg * 2.0 - 1.0;
  vec2 n2 = texture(uNoise, uv * 4.2 - vec2(uTime * 0.022, uTime * 0.018)).ba * 2.0 - 1.0;
  vec2 flow = (curl * 1.75 + vec2(gx, gy) * 0.35 + (n1 * 0.65 + n2 * 0.35) * 0.0045) * (uDt * 60.0);

  vec2 warpedUv = uv + flow * 0.022;

  // Fade out gracefully near the edges of the rolling world-anchored window
  vec2 edge = smoothstep(0.0, 0.08, warpedUv) * smoothstep(1.0, 0.92, warpedUv);
  float edgeMask = edge.x * edge.y;

  vec3 prev = texture(uPrevOil, clamp(warpedUv, 0.002, 0.998)).rgb;
  vec3 blur = texture(uBlurOil, clamp(warpedUv, 0.002, 0.998)).rgb;

  // MilkDrop crisp - subtle blur sharpening for oil-paint filament ridges
  vec3 col = mix(prev, prev * 1.015 - blur * 0.014, 0.45);
  // Slow organic decay so trails linger contemplatively
  float decay = pow(0.986, uDt * 60.0);
  col *= decay * edgeMask;

  // Inject rich liquid-gold, amber, pearlescent & cosmic-violet oil paint where the fish interacts with the sea
  vec2 p = vUv - vec2(0.5);
  float d = length(p);

  // Proximity to water surface (strongest when swimming near surface or breaching/diving)
  float surfProx = exp(-abs(uFishHeight) * 0.85);
  float wakeRadius = 0.024 + uSplashEnergy * 0.045;
  float wakeMask = exp(-(d * d) / (wakeRadius * wakeRadius));

  // Swirled pigment palette inspired by reference image 4 (gold, amber, pearl, violet)
  float swirlPhase = atan(p.y, p.x) * 2.0 + d * 18.0 - uTime * 1.4;
  float pigmentNoise = texture(uNoise, vUv * 3.0 + vec2(uTime * 0.05, -uTime * 0.03)).r;
  vec3 goldOil   = vec3(1.00, 0.68, 0.22);
  vec3 pearlOil  = vec3(0.94, 0.92, 0.98);
  vec3 violetOil = vec3(0.42, 0.24, 0.68);
  vec3 cyanOil   = vec3(0.26, 0.72, 0.88);

  vec3 pigment = mix(goldOil, pearlOil, smoothstep(0.35, 0.78, sin(swirlPhase) * 0.5 + 0.5));
  pigment = mix(pigment, violetOil, smoothstep(0.45, 0.85, pigmentNoise) * 0.55);
  pigment = mix(pigment, cyanOil, clamp(uSplashEnergy * 0.5, 0.0, 0.45));

  float inject = wakeMask * (surfProx * (0.14 + uFishSpeed * 0.022) + uSplashEnergy * 0.55) * uOilStrength;
  col += pigment * inject * (uDt * 60.0);

  // Subtle ambient oil-paint currents drifting across the sea even far from the fish
  float ambientSwirl = smoothstep(0.66, 0.86, texture(uNoise, vUv * 2.2 + n1 * 0.25 + uTime * 0.008).g);
  col += mix(violetOil, goldOil, pigmentNoise) * ambientSwirl * 0.0035 * uOilStrength * edgeMask;

  col = clamp(col, 0.0, 1.35);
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
uniform vec2 uDir; // (texelX, 0) or (0, texelY)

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
// PASS 3: Main Full-Res Cosmic Sky + MilkDrop Clouds + Pseudo-3D Liquid-Sky Sea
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
uniform int uThemeMode; // 0=Procedural Journey, 1=MilkyWay Gold, 2=Prism Nebula, 3=Liquid Oil, 4=Indigo Arc

// Up to 8 active splash/wake ripple rings: (worldX, worldZ, birthTime, strength)
uniform vec4 uRipples[8];

// --- Fast, smooth tileable FBM using precomputed noise texture (MilkDrop sampler_noise_hq) ---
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

// Crisp procedural hash for pin-sharp multi-layer stars
vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

// Starfield layer on spherical direction
vec3 starLayer(vec3 dir, float scale, float density, float brightness) {
  vec3 p = dir * scale;
  vec3 id = floor(p);
  vec3 f = fract(p) - 0.5;

  vec3 rnd = hash33(id);
  float exists = step(1.0 - density, rnd.z);
  vec3 offset = (rnd - 0.5) * 0.68;
  float d = length(f - offset);

  float size = mix(0.028, 0.085, rnd.x * rnd.x);
  float core = smoothstep(size, 0.0, d);
  float halo = exp(-d * 18.0) * 0.35 * rnd.y;

  // Gentle natural scintillation
  float twinkle = 0.78 + 0.22 * sin(uTime * (1.2 + rnd.y * 2.8) + rnd.x * 62.83);

  // Realistic stellar temperature colors (blue-white, pure white, warm gold, pale peach)
  vec3 starCol = mix(
    vec3(0.68, 0.82, 1.0),
    vec3(1.0, 0.84, 0.64),
    rnd.y
  );
  starCol = mix(starCol, vec3(1.0), 0.38);

  return starCol * (core * core + halo) * exists * twinkle * brightness;
}

// Compute procedural biome weights based on world position or locked theme
vec4 getBiomeWeights(vec2 worldXZ) {
  if (uThemeMode == 1) return vec4(1.0, 0.0, 0.0, 0.0); // Milky Way Gold (Images 1 & 2)
  if (uThemeMode == 2) return vec4(0.0, 1.0, 0.0, 0.0); // Prism Nebula (Image 3)
  if (uThemeMode == 3) return vec4(0.0, 0.0, 1.0, 0.0); // Liquid Gold Oil (Image 4)
  if (uThemeMode == 4) return vec4(0.0, 0.0, 0.0, 1.0); // Indigo Arc (Image 5)

  // Procedural Journey: smooth infinite map across cosmic regions
  float t1 = sin(worldXZ.x * 0.0045 + worldXZ.y * 0.0030) * 0.5 + 0.5;
  float t2 = cos(worldXZ.x * 0.0032 - worldXZ.y * 0.0048 + 1.2) * 0.5 + 0.5;
  float w1 = (1.0 - t1) * (1.0 - t2) + 0.18;
  float w2 = t1 * (1.0 - t2) + 0.12;
  float w3 = (1.0 - t1) * t2 + 0.12;
  float w4 = t1 * t2 + 0.14;
  vec4 w = vec4(w1, w2, w3, w4);
  return w / (w.x + w.y + w.z + w.w);
}

// ============================================================================
// SKY + MILKY WAY GALAXIES + MILKDROP LUMINOUS HORIZON CLOUDS
// ============================================================================
vec3 sampleSky(vec3 rd, vec4 biome, float isReflection) {
  vec3 dir = normalize(rd);
  float elev = max(dir.y, 0.0);

  // Subtle slow celestial drift tied to world exploration
  float drift = uTime * 0.004;
  vec2 worldShift = uCamPos.xz * 0.00025;

  // Deep cosmic zenith-to-horizon gradient per biome
  vec3 zenith1 = vec3(0.015, 0.028, 0.075); // Deep starry navy (Image 1/2)
  vec3 zenith2 = vec3(0.010, 0.036, 0.052); // Cosmic teal-black (Image 3)
  vec3 zenith3 = vec3(0.032, 0.014, 0.050); // Deep oil-violet (Image 4)
  vec3 zenith4 = vec3(0.018, 0.016, 0.068); // Deep indigo (Image 5)

  vec3 horiz1 = vec3(0.075, 0.095, 0.165);
  vec3 horiz2 = vec3(0.045, 0.095, 0.125);
  vec3 horiz3 = vec3(0.110, 0.065, 0.115);
  vec3 horiz4 = vec3(0.065, 0.052, 0.155);

  vec3 zenithCol = zenith1 * biome.x + zenith2 * biome.y + zenith3 * biome.z + zenith4 * biome.w;
  vec3 horizCol  = horiz1  * biome.x + horiz2  * biome.y + horiz3  * biome.z + horiz4  * biome.w;

  vec3 sky = mix(horizCol, zenithCol, pow(elev, 0.52));

  // --- MILKY WAY GALACTIC BAND (Images 1, 3, 5) ---
  // Tilted galactic coordinate frame
  vec3 gAxis = normalize(vec3(0.46, 0.72, -0.52));
  vec3 gTan1 = normalize(cross(gAxis, vec3(0.0, 1.0, 0.0)));
  vec3 gTan2 = cross(gAxis, gTan1);

  float gLat = dot(dir, gAxis); // distance from galactic equator
  float gLon = atan(dot(dir, gTan2), dot(dir, gTan1));

  // Domain-warped galactic cloud coordinates
  vec2 gUv = vec2(gLon * 0.24 + drift * 0.2 + worldShift.x, gLat * 1.15 + worldShift.y);
  float warpA = fbm3(gUv * 1.45 + vec2(0.0, 0.35));
  float warpB = fbm3(gUv * 2.8 + vec2(warpA * 0.65, -warpA * 0.45));

  // Galactic band envelope
  float band = exp(-pow((gLat + (warpA - 0.5) * 0.28) * 3.3, 2.0));
  float coreSpot = exp(-pow(gLat * 4.5, 2.0)) * pow(max(0.0, cos(gLon - 0.65)), 3.0);

  // Dark cosmic dust rifts (signature of Images 1 & 5)
  float dustNoise = fbm4(gUv * 3.6 + vec2(warpB * 0.55));
  float dustRift = smoothstep(0.44, 0.70, dustNoise) * exp(-pow(gLat * 6.5, 2.0));

  // Biome-specific galactic palette
  vec3 mwGold    = vec3(1.00, 0.76, 0.46); // Image 1 warm core
  vec3 mwBlue    = vec3(0.32, 0.52, 0.92); // Image 5 blue-indigo arm
  vec3 mwPrismC  = vec3(0.14, 0.76, 0.88); // Image 3 cyan arm
  vec3 mwPrismR  = vec3(0.95, 0.34, 0.24); // Image 3 crimson dust
  vec3 mwOilGold = vec3(1.00, 0.60, 0.16); // Image 4 amber swirl
  vec3 mwViolet  = vec3(0.56, 0.34, 0.82); // Image 5 purple nebula

  vec3 mwOuter = mix(mwBlue, mwPrismC, biome.y) * (1.0 - biome.z * 0.35) + mwViolet * (biome.w * 0.7 + biome.z * 0.55);
  vec3 mwCore  = mwGold * (biome.x + biome.w * 0.45) + vec3(1.0, 0.78, 0.28) * biome.y + mwOilGold * biome.z;

  float nebDetail = smoothstep(0.28, 0.82, warpB);
  vec3 galaxy = mwOuter * band * (0.42 + 0.75 * nebDetail);
  galaxy += mwCore * (coreSpot * 1.15 + band * pow(nebDetail, 2.2) * 0.55);
  galaxy += mwPrismR * biome.y * band * smoothstep(0.45, 0.78, warpA) * 0.58;

  // Carve realistic dark dust lanes through the glowing Milky Way
  galaxy *= (1.0 - dustRift * 0.76);
  // Softly fade galactic glow right at the horizon mist
  float horizFade = smoothstep(0.0, 0.14, elev);
  sky += galaxy * (0.35 + 0.65 * horizFade);

  // --- MULTI-LAYER CRISP STARFIELD ---
  // Dense faint stars + bright landmark stars + concentrated Milky Way star dust
  vec3 stars = vec3(0.0);
  stars += starLayer(dir, 52.0, 0.20, 1.35);
  stars += starLayer(dir + vec3(0.37, 0.19, 0.71), 108.0, 0.30, 0.92);
  if (isReflection < 0.5) {
    stars += starLayer(dir + vec3(0.81, 0.43, 0.17), 195.0, 0.38, 0.55 + band * 0.85);
  } else {
    // Slightly softer micro-stars in reflection to prevent aliasing shimmer
    stars += starLayer(dir + vec3(0.81, 0.43, 0.17), 140.0, 0.30, 0.45 + band * 0.65);
  }
  sky += stars * smoothstep(0.005, 0.12, elev);

  // --- MILKDROP LUMINOUS HORIZON CLOUDS (Image 2 + diatribes Night Cloud Dance) ---
  if (uCloudStrength > 0.01) {
    // Project ray onto an atmospheric cloud dome near the horizon
    float cloudElev = max(elev, 0.018);
    vec2 cloudUv = dir.xz / (cloudElev + 0.22) * 0.22 + vec2(uTime * 0.006, -uTime * 0.003) + worldShift * 2.2;

    // Cosine-octave MilkDrop turbulent cloud shaping (fast 3-step adaptation of Night Cloud Dance)
    float c1 = fbm4(cloudUv);
    vec2 q = vec2(
      fbm3(cloudUv * 1.35 + vec2(c1 * 0.55, uTime * 0.004)),
      fbm3(cloudUv * 1.35 + vec2(-uTime * 0.003, c1 * 0.55))
    );
    float cDensity = fbm4(cloudUv + q * 0.48);

    // Concentrate majestic glowing cloud bank near the horizon like Image 2
    float horizonBand = exp(-pow((elev - 0.065) * 7.2, 2.0)) * 0.95 + exp(-pow((elev - 0.22) * 3.2, 2.0)) * 0.32;
    float cloudMask = smoothstep(0.42, 0.78, cDensity) * horizonBand * uCloudStrength;

    // Warm golden-peach inner glow (Image 2) blended with cool silver starlight rim
    float innerLight = smoothstep(0.50, 0.84, cDensity) * exp(-pow((elev - 0.055) * 9.0, 2.0));
    float silverRim  = smoothstep(0.42, 0.62, cDensity) * (1.0 - smoothstep(0.62, 0.80, cDensity));

    vec3 warmCloud = mix(vec3(0.95, 0.72, 0.48), vec3(1.00, 0.86, 0.68), innerLight);
    vec3 coolCloud = mix(vec3(0.14, 0.20, 0.34), vec3(0.52, 0.64, 0.82), silverRim);
    vec3 cloudCol  = mix(coolCloud, warmCloud, innerLight * 0.85 + 0.15 * biome.x + 0.20 * biome.z);

    // Soft atmospheric horizon luminescence behind the cloud bank
    float horizGlow = exp(-elev * 9.5) * (0.28 + 0.22 * sin(dir.x * 1.8 + 0.8)) * uCloudStrength;
    sky += mix(vec3(0.58, 0.44, 0.34), vec3(0.32, 0.42, 0.62), biome.w) * horizGlow * 0.55;
    sky = mix(sky, cloudCol, clamp(cloudMask * 0.88, 0.0, 0.92));
  }

  return sky;
}

// ============================================================================
// WATER SURFACE NORMAL (Pseudo-3D Waves + Interactive Fish Splash Ripples)
// ============================================================================
vec3 getWaterNormal(vec2 worldXZ, float dist) {
  float atten = 1.0 / (1.0 + dist * 0.014);
  float amp = (0.042 + 0.095 * uWaterStrength) * atten;

  // 4 directional smooth ocean swells (fast, zero-aliasing, mirror-friendly)
  vec2 p1 = worldXZ * 0.055 + vec2(uTime * 0.042, uTime * 0.028);
  vec2 p2 = worldXZ * 0.125 - vec2(uTime * 0.055, -uTime * 0.036);
  vec2 p3 = worldXZ * 0.260 + vec2(-uTime * 0.068, uTime * 0.052);

  vec4 n1 = nTex4(p1);
  vec4 n2 = nTex4(p2);
  vec4 n3 = nTex4(p3);

  vec2 slope = (n1.rg - 0.5) * 1.0 + (n2.ba - 0.5) * 0.62 + (n3.rg - 0.5) * 0.30;
  slope *= amp * 2.2;

  // Interactive concentric physical ripple rings from flying fish leaps & plunges
  for (int i = 0; i < 8; i++) {
    vec4 rip = uRipples[i];
    if (rip.w <= 0.001) continue;
    float age = uTime - rip.z;
    if (age < 0.0 || age > 7.0) continue;

    vec2 dVec = worldXZ - rip.xy;
    float d = length(dVec);
    float radius = age * 4.8 + 0.35;
    float ringDist = d - radius;
    float env = exp(-ringDist * ringDist * 0.32) * exp(-age * 0.55) * rip.w;
    if (env > 0.001) {
      float wave = cos(ringDist * 3.8 - age * 5.0) * env * 0.28;
      slope += (dVec / max(d, 0.05)) * wave;
    }
  }

  return normalize(vec3(-slope.x, 1.0, -slope.y));
}

// ============================================================================
// MAIN COMPOSITE
// ============================================================================
void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);

  // Camera ray
  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));
  vec4 biome = getBiomeWeights(uCamPos.xz);

  vec3 col = vec3(0.0);

  if (uCamPos.y >= 0.0) {
    // --- ABOVE THE LIQUID SKY ---
    if (rd.y >= 0.0) {
      col = sampleSky(rd, biome, 0.0);
    } else {
      // Pseudo-3D perspective intersection with infinite sea plane y = 0 (martin - Moon Waves math)
      float t = uCamPos.y / max(-rd.y, 0.0008);
      t = min(t, 1400.0);
      vec2 hitXZ = uCamPos.xz + rd.xz * t;

      vec3 N = getWaterNormal(hitXZ, t);

      // Reflect view ray off the liquid surface to mirror the starry sky & clouds
      vec3 R = reflect(rd, N);
      R.y = max(R.y, 0.004);
      vec3 reflectedSky = sampleSky(R, biome, 1.0);

      // Fresnel factor (serene mirror at grazing angles, subtle cosmic depth straight down)
      float NoV = clamp(dot(N, -rd), 0.0, 1.0);
      float fresnel = mix(0.68, 0.99, pow(1.0 - NoV, 3.2));

      // Deep liquid-cosmos tint underneath the mirror reflection
      vec3 deepSea = mix(vec3(0.014, 0.026, 0.068), vec3(0.032, 0.016, 0.058), biome.z + biome.w * 0.5);

      // --- MILKDROP OIL-PAINT MARBLED CURRENTS (Image 4 + martin - liquid gold) ---
      vec3 oilSurface = vec3(0.0);
      if (uOilStrength > 0.01) {
        // 1) Procedural infinite oil-paint marbled veins on the sea
        vec2 oUv = hitXZ * 0.018 + vec2(uTime * 0.006, -uTime * 0.004);
        vec2 oWarp = vec2(
          fbm3(oUv + vec2(0.0, uTime * 0.005)),
          fbm3(oUv + vec2(4.2, -uTime * 0.004))
        );
        float marble = fbm4(oUv * 1.45 + (oWarp - 0.5) * 1.65);
        float vein = smoothstep(0.54, 0.76, marble) * (1.0 - smoothstep(0.76, 0.92, marble));

        vec3 oilGold   = vec3(0.96, 0.62, 0.20);
        vec3 oilPearl  = vec3(0.88, 0.86, 0.96);
        vec3 oilViolet = vec3(0.38, 0.22, 0.64);
        vec3 procOil = mix(oilViolet, oilGold, smoothstep(0.35, 0.72, oWarp.x));
        procOil = mix(procOil, oilPearl, smoothstep(0.62, 0.86, oWarp.y) * 0.55);

        float distFade = exp(-t * 0.009);
        oilSurface += procOil * vein * (0.14 + 0.34 * biome.z) * distFade;

        // 2) Live MilkDrop ping-pong feedback oil-paint wake anchored around the fish!
        vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
        if (oilUv.x > 0.01 && oilUv.x < 0.99 && oilUv.y > 0.01 && oilUv.y < 0.99) {
          vec2 edge = smoothstep(0.01, 0.14, oilUv) * smoothstep(0.99, 0.86, oilUv);
          vec3 liveOil = texture(uOilTex, oilUv).rgb;
          vec3 liveBlur = texture(uOilBlur, oilUv).rgb;
          oilSurface += (liveOil * 0.78 + liveBlur * 0.45) * edge.x * edge.y;
        }
        oilSurface *= uOilStrength;
      }

      // Shimmering starlight glint on ripple crests
      float crest = clamp((1.0 - N.y) * 26.0, 0.0, 1.0);
      vec3 crestGlint = vec3(0.95, 0.86, 0.72) * crest * 0.22 * exp(-t * 0.018);

      col = mix(deepSea, reflectedSky * 0.96, fresnel) + oilSurface * 0.68 + crestGlint;

      // Seamless cosmic horizon mist so sea & sky merge like a dream (Image 2)
      float horizMist = exp(-abs(rd.y) * 22.0);
      vec3 mistTarget = sampleSky(vec3(rd.x, 0.012, rd.z), biome, 1.0);
      col = mix(col, mistTarget, horizMist * 0.72);
    }
  } else {
    // --- SUBMERGED INSIDE THE LIQUID SKY ---
    float depth = -uCamPos.y;
    vec3 abyssCol = mix(vec3(0.015, 0.032, 0.085), vec3(0.036, 0.018, 0.072), biome.z + biome.w * 0.4);

    if (rd.y > 0.0) {
      // Looking up through the liquid sky surface (Snell's window + shimmering waves)
      float t = depth / max(rd.y, 0.002);
      vec2 hitXZ = uCamPos.xz + rd.xz * min(t, 400.0);
      vec3 N = getWaterNormal(hitXZ, t);
      vec3 refr = normalize(rd + vec3(N.x, 0.0, N.z) * 0.45);
      vec3 skyAbove = sampleSky(refr, biome, 1.0);

      // Oil paint glow seen from underneath
      vec2 oilUv = (hitXZ - uFishWorldXZ) / uOilWorldSize + 0.5;
      vec3 liveOil = vec3(0.0);
      if (oilUv.x > 0.02 && oilUv.x < 0.98 && oilUv.y > 0.02 && oilUv.y < 0.98) {
        liveOil = texture(uOilTex, oilUv).rgb * uOilStrength * 0.55;
      }

      float snell = smoothstep(0.02, 0.45, rd.y);
      col = mix(abyssCol, skyAbove * vec3(0.74, 0.88, 1.05) + liveOil, snell * exp(-depth * 0.14));
    } else {
      // Looking down into the cosmic liquid depths (sunken stars & glowing oil nebula)
      vec3 deepStars = starLayer(rd, 65.0, 0.16, 0.55) * vec3(0.55, 0.78, 1.0);
      float neb = fbm3(rd.xz / max(-rd.y + 0.35, 0.15) * 0.35 + uCamPos.xz * 0.015 + uTime * 0.01);
      vec3 deepGlow = mix(vec3(0.04, 0.12, 0.24), vec3(0.32, 0.18, 0.42), neb) * smoothstep(0.35, 0.85, neb);
      col = abyssCol + deepGlow * 0.45 + deepStars;
    }

    // Gentle underwater cosmic fog
    col = mix(col, abyssCol * 1.15, clamp(depth * 0.06, 0.0, 0.55));
  }

  // Gentle cinematic ACES-inspired filmic tonemapping + subtle vignette
  col = (col * (2.51 * col + 0.03)) / (col * (2.43 * col + 0.59) + 0.14);
  float vig = 1.0 - dot(ndc * 0.42, ndc * 0.42);
  col *= clamp(vig, 0.72, 1.0);

  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
`;

// ============================================================================
// PASS 4: 3D Articulated Flying Fish (Body + Translucent Pectoral Wings + Mirror Reflection)
// ============================================================================
export const FISH_VERT = `#version 300 es
precision highp float;

layout(location = 0) in vec3 aPos;    // local fish space: +z nose, -z tail, +y dorsal, +/-x wings
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aAttr;   // x: partId (0=body, 1=pectoral wing, 2=tail/dorsal fin), y: wingSpan (0..1), z: tailFactor (0..1)

uniform mat4 uViewProj;
uniform mat4 uModel;
uniform float uTime;
uniform float uSwimPhase;
uniform float uSwimAmp;
uniform float uWingSpread; // 0.15 folded underwater -> 1.0 wide gliding wings
uniform float uWingFlap;
uniform float uReflection; // 0.0 = real fish, 1.0 = water reflection mirrored across y = 0

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vAttr;
out vec3 vLocalPos;

void main() {
  vec3 pos = aPos;
  vec3 nrm = aNormal;

  // 1) Pectoral wing unfolding & gentle gliding dihedral
  if (aAttr.x > 0.5 && aAttr.x < 1.5) {
    float side = sign(pos.x);
    float span = aAttr.y;
    // Fold back along the body when underwater, unfurl wide when soaring
    float foldAngle = mix(1.12, 0.04, uWingSpread);
    float c = cos(foldAngle);
    float s = sin(foldAngle);
    vec2 pivot = vec2(side * 0.14, 0.12);
    vec2 rel = vec2(pos.x - pivot.x, pos.z - pivot.y);
    float rx = rel.x * c + side * rel.y * s;
    float rz = -side * rel.x * s + rel.y * c;
    pos.x = pivot.x + rx * mix(0.42, 1.0, uWingSpread);
    pos.z = pivot.y + rz;

    // Subtle graceful dihedral + soaring tip flex
    float lift = sin(uTime * 4.2 - span * 2.2) * uWingFlap * span + uWingSpread * 0.16 * span * span;
    pos.y += lift;
  }

  // 2) Fluid sinusoidal spine & tail undulation
  float wave = sin(uSwimPhase - pos.z * 2.75) * uSwimAmp * aAttr.z;
  pos.x += wave;

  // Transform to world space
  vec4 wp = uModel * vec4(pos, 1.0);
  vec3 wn = normalize(mat3(uModel) * nrm);

  // If rendering water mirror reflection, invert across y = 0 and add gentle liquid wave distortion
  if (uReflection > 0.5) {
    wp.y = -wp.y;
    wn.y = -wn.y;
    float rip = sin(wp.x * 2.4 + uTime * 2.8) * cos(wp.z * 2.4 - uTime * 2.2) * 0.06;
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

out vec4 fragColor;

void main() {
  // Clip reflection when fish is submerged, and softly attenuate underwater
  if (uReflection > 0.5 && vWorldPos.y > 0.02) {
    discard;
  }

  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(uCamPos - vWorldPos);
  vec3 L = normalize(vec3(0.35, 0.85, -0.40)); // Starlight / Milky Way key light

  float ndl = max(dot(N, L), 0.0);
  float fresnel = pow(1.0 - abs(dot(N, V)), 2.6);

  // Iridescent flying-fish palette: deep cosmic sapphire back, pearlescent silver belly, liquid-gold wing veins
  float dorsalMask = smoothstep(-0.18, 0.22, vLocalPos.y);
  vec3 bellyCol = vec3(0.86, 0.90, 0.98);
  vec3 backCol  = vec3(0.16, 0.34, 0.68);
  vec3 goldRim  = vec3(1.00, 0.80, 0.42);
  vec3 cyanGlow = vec3(0.42, 0.86, 1.00);

  vec3 baseCol = mix(bellyCol, backCol, dorsalMask);
  float alpha = 1.0;

  if (vAttr.x > 0.5 && vAttr.x < 1.5) {
    // Translucent gossamer pectoral wings with luminous golden-cyan veins
    float span = vAttr.y;
    float veins = pow(abs(sin(vLocalPos.z * 26.0 + span * 9.0)), 10.0);
    float edgeGlow = smoothstep(0.65, 1.0, span);
    baseCol = mix(vec3(0.38, 0.68, 0.96), goldRim, edgeGlow * 0.72 + veins * 0.45);
    baseCol += cyanGlow * veins * 0.45;
    alpha = mix(0.86, 0.48, span) * mix(0.75, 1.0, uWingSpread);
  } else if (vAttr.x >= 1.5) {
    // Forked caudal & dorsal fins
    baseCol = mix(vec3(0.30, 0.58, 0.92), goldRim, vAttr.y * 0.65);
    alpha = mix(0.88, 0.58, vAttr.y);
  }

  // Lighting: soft starlight diffuse + iridescent rim + subtle bioluminescence
  vec3 lit = baseCol * (0.34 + 0.72 * ndl);
  lit += mix(cyanGlow, goldRim, dorsalMask) * fresnel * 0.85;
  lit += vec3(0.10, 0.16, 0.28) * (1.0 - dorsalMask); // subtle sky-sea bounce from below

  if (uReflection > 0.5) {
    // Mirror reflection fades with altitude above sea surface
    float hFade = exp(vWorldPos.y * 0.18);
    lit *= vec3(0.72, 0.82, 0.98);
    alpha *= 0.42 * hFade;
  }

  fragColor = vec4(lit, alpha);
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
