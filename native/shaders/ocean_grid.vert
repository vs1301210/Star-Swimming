#version 330 core
layout(location = 0) in vec2 aUv;

uniform mat4 uViewProj;
uniform mat4 uProjInvVp;
uniform vec3 uCamPos;
uniform vec4 uGridBounds; // min_x, max_x, min_y, max_y in projector NDC

// 2-Cascade JONSWAP IFFT Displacement Maps: RGBA = (dx, dy, dz, persistent_foam)
uniform sampler2D uDisp0;
uniform sampler2D uDisp1;
uniform vec2 uCascadeL; // (64.0, 15.7)
uniform vec4 uWind;     // (dirX, dirZ, windStrength, waveSteepness)
uniform vec4 uOceanBounds; // (maxWaveH, maxSplashH, bigWaveBlend, 0)
uniform vec4 uHeroSplash[2]; // 3D Ricker craters/crowns right in the ocean mesh!
uniform int uDomainMode;

out vec3 vWorldPos;
out vec2 vBaseXZ;
out float vWaveH;
out float vDistAtten;

float evalOneHeroSplash3D(vec2 xz, vec4 hs) {
  float energy = abs(hs.w);
  if (energy < 0.05) return 0.0;
  float age = hs.z;
  vec2 rel = xz - hs.xy;
  float d2 = dot(rel, rel);
  float eClamp = min(energy, 3.2);
  float sigma = (0.62 + eClamp * 0.34) * (0.76 + age * 0.52);
  float maxR = sigma * 2.6;
  if (d2 > maxR * maxR) return 0.0;

  float u2 = d2 / (sigma * sigma);
  float expU = exp(-u2);
  float decay = exp(-age * 1.85);
  float phaseSign = (hs.w < 0.0) ? -1.0 : 0.78;
  float osc = cos(age * (6.8 - min(eClamp, 2.0) * 0.45));
  float A = phaseSign * (0.36 + eClamp * 0.38) * decay * osc;
  float h = A * (1.0 - 2.0 * u2) * expU;

  float uDist = sqrt(u2) - 0.95;
  h += exp(-uDist * uDist * 6.5) * exp(-age * 2.5) * (0.28 + eClamp * 0.30);
  return h;
}

vec2 projectGridToPlane(vec2 uv) {
  float vShaped = mix(uv.y, uv.y * uv.y, 0.14);
  vec2 pNdc = vec2(
    mix(uGridBounds.x, uGridBounds.y, uv.x),
    mix(uGridBounds.z, uGridBounds.w, vShaped)
  );
  vec4 nearP = uProjInvVp * vec4(pNdc, -1.0, 1.0);
  vec4 farP  = uProjInvVp * vec4(pNdc,  1.0, 1.0);
  vec3 ro = nearP.xyz / nearP.w;
  vec3 rd = normalize(farP.xyz / farP.w - ro);

  float dy = min(rd.y, -0.0020);
  float t = clamp(-ro.y / dy, 0.25, 1450.0);
  vec3 hit = ro + rd * t;

  vec2 rel = hit.xz - uCamPos.xz;
  float r = length(rel);
  if (r > 1380.0) {
    hit.xz = uCamPos.xz + rel * (1380.0 / r);
  }
  return hit.xz;
}

void main() {
  vec2 xz = projectGridToPlane(aUv);
  float dist = length(xz - uCamPos.xz);

  // Smooth distance attenuation prevents distant aliasing & horizon popping
  float atten0 = exp(-dist * 0.0020);
  float atten1 = exp(-dist * 0.0120);

  vec3 disp = vec3(0.0);
  if (uWind.z > 0.001) {
    vec3 d0 = texture(uDisp0, xz / uCascadeL.x).xyz * atten0;
    vec3 d1 = texture(uDisp1, xz / uCascadeL.y).xyz * atten1;
    disp = d0 + d1;
  }

  // Real 3D Ricker Splash Craters & Worthington Jets carved directly into the mesh!
  if (uDomainMode == 1 && uOceanBounds.y > 0.01 && dist < 85.0) {
    disp.y += evalOneHeroSplash3D(xz, uHeroSplash[0]);
    disp.y += evalOneHeroSplash3D(xz, uHeroSplash[1]);
  }

  vec3 worldPos = vec3(xz.x + disp.x, disp.y, xz.y + disp.z);
  vWorldPos = worldPos;
  vBaseXZ = xz;
  vWaveH = disp.y;
  vDistAtten = atten0;

  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
