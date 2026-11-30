#version 330 core

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aVel;
layout(location = 2) in float aSize;
layout(location = 3) in float aAlpha;
layout(location = 4) in float aUnderwater;

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vQuadUv;
out vec3 vWorldCenter;
out vec3 vRightAxis;
out vec3 vUpAxis;
out float vAlpha;
out float vUnderwater;

const vec2 QUAD_VERTS[6] = vec2[6](
  vec2(-1.0, -1.0), vec2( 1.0, -1.0), vec2( 1.0,  1.0),
  vec2(-1.0, -1.0), vec2( 1.0,  1.0), vec2(-1.0,  1.0)
);

void main() {
  vec2 q = QUAD_VERTS[gl_VertexID];
  vQuadUv = q;
  vWorldCenter = aPos;
  vAlpha = aAlpha;
  vUnderwater = aUnderwater;

  vec3 toCam = normalize(uCamPos - aPos);
  vec3 axisUp = uCamUp;
  vec3 axisRight = uCamRight;
  float stretch = 1.0;

  if (aUnderwater < 0.5) {
    vec3 vProj = aVel - toCam * dot(aVel, toCam);
    float vLen = length(vProj);
    if (vLen > 0.45) {
      axisUp = vProj / vLen;
      axisRight = normalize(cross(axisUp, toCam));
      // Subtle realistic aerodynamic teardrop stretch (no exaggerated cartoon blobs!)
      stretch = 1.0 + clamp(vLen * 0.105, 0.0, 1.55);
    }
  }

  float r = aSize * 0.95;
  vec3 worldPos = aPos + axisRight * (q.x * r) + axisUp * (q.y * r * stretch);
  vRightAxis = axisRight;
  vUpAxis = axisUp;
  gl_Position = uViewProj * vec4(worldPos, 1.0);
}
