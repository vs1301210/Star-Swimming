#version 330 core
// Realistic Nocturnal Liquid Micro-Droplets & Underwater Bubbles
// Matches the exact obsidian-mirror optics of the ocean surface (ZERO cartoonish cyan glow!)

in vec2 vQuadUv;
in vec3 vWorldCenter;
in vec3 vRightAxis;
in vec3 vUpAxis;
in float vAlpha;
in float vUnderwater;

uniform sampler2D uSkyTex;
uniform vec3 uCamPos;

out vec4 fragColor;

vec3 sampleSkyMap(sampler2D skyTex, vec3 dir) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.002, 0.998));
  return texture(skyTex, uv).rgb;
}

void main() {
  float r2 = dot(vQuadUv, vQuadUv);
  if (r2 > 1.0) discard;

  float z = sqrt(max(0.0, 1.0 - r2));
  float edgeAA = smoothstep(1.0, 0.68, r2);

  vec3 V = normalize(uCamPos - vWorldCenter);
  vec3 worldN = normalize(vRightAxis * vQuadUv.x + vUpAxis * vQuadUv.y + V * z);

  float fresnel = pow(1.0 - z, 2.6);
  vec3 L = normalize(vec3(0.28, 0.88, 0.36));
  float spec = pow(max(dot(reflect(-L, worldN), V), 0.0), 72.0);

  if (vUnderwater < 0.5) {
    // Pure dark-mirror nocturnal seawater droplet: exact same obsidian + starlight reflection as the ocean itself!
    vec3 R = reflect(-V, worldN);
    R.y = max(R.y, 0.005);
    vec3 envRefl = sampleSkyMap(uSkyTex, R);

    vec3 T = refract(-V, worldN, 1.0 / 1.333);
    vec3 envRefr = sampleSkyMap(uSkyTex, vec3(T.x, max(abs(T.y), 0.01), T.z)) * 0.35;

    vec3 waterBody = vec3(0.003, 0.008, 0.018) + envRefr * 0.55;
    vec3 liquidCol = mix(waterBody, envRefl * 1.15, clamp(0.22 + fresnel * 0.78, 0.0, 1.0));
    liquidCol += vec3(0.92, 0.96, 1.00) * spec * 1.05;

    // ACES tone-mapping + gamma identical to world_surface.frag
    liquidCol = (liquidCol * (2.51 * liquidCol + 0.02)) / (liquidCol * (2.43 * liquidCol + 0.59) + 0.14);
    liquidCol = pow(max(liquidCol, 0.0), vec3(1.0 / 2.15));

    // Delicate transparent water spray with razor-sharp specular glints
    float alpha = edgeAA * clamp(0.18 + 0.66 * fresnel + 0.52 * spec, 0.0, 0.92) * vAlpha;
    fragColor = vec4(liquidCol, alpha);
  } else {
    // Subtle translucent underwater air bubble
    vec3 bubbleCol = mix(vec3(0.03, 0.14, 0.24), vec3(0.32, 0.72, 0.88), fresnel)
                   + vec3(0.85, 0.95, 1.00) * spec * 0.85;
    float alpha = edgeAA * clamp(0.08 + 0.62 * fresnel + 0.45 * spec, 0.0, 0.82) * vAlpha;
    fragColor = vec4(bubbleCol, alpha);
  }
}
