#version 330 core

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
