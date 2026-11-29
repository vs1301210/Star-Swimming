#version 330 core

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
