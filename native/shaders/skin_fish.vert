#version 330 core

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
