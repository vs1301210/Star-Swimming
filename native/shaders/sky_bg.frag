#version 330 core
in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uFov;

uniform sampler2D uSkyTex;
uniform sampler2D uVolTex;

vec3 sampleSkyMap(sampler2D skyTex, vec3 dir) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.002, 0.998));
  return texture(skyTex, uv).rgb;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);
  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));

  vec3 sky = sampleSkyMap(uSkyTex, rd);
  vec4 volCloud = texture(uVolTex, vUv);
  vec3 col = sky * (1.0 - volCloud.a) + volCloud.rgb;

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
