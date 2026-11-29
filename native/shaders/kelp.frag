#version 330 core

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
  vec3 col = mix(fogCol, diffusePart, fog) + emissivePart * bioFog;
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  float alphaOut = tex.a * smoothstep(0.004, 0.38, vEdgeFade);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), alphaOut);
}
