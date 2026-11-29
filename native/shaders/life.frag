#version 330 core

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
  vec3 col = mix(fogCol, diffusePart, fog) + emissivePart * bioFog;
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  float alphaOut = alpha * smoothstep(0.004, 0.38, vEdgeFade);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alphaOut);
}
