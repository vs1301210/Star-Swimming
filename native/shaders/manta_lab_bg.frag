#version 330 core

in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r = length(p * vec2(1.15, 1.0));
  vec3 topCol = vec3(0.020, 0.042, 0.088);
  vec3 midCol = vec3(0.010, 0.024, 0.052);
  vec3 botCol = vec3(0.004, 0.010, 0.024);
  vec3 bg = mix(botCol, topCol, smoothstep(-1.0, 1.0, p.y));
  bg += vec3(0.018, 0.052, 0.082) * exp(-r * r * 1.45);
  bg = mix(midCol, bg, 0.85);
  fragColor = vec4(bg, 1.0);
}
