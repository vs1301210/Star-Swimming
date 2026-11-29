#version 330 core

in vec2 vUv;
out vec4 fragColor;

uniform sampler2D uWavePrev;
uniform vec2 uTexel;
uniform vec2 uWorldDelta;
uniform float uFishHeight;
uniform float uFishSpeed;
uniform float uSplashImpulse;
uniform float uSplashRadius;
uniform float uTime;

float decodeH(float v) { return (v - 0.5) * 2.0; }
float encodeH(float h) { return clamp(h * 0.5 + 0.5, 0.0, 1.0); }

void main() {
  vec2 uv = vUv + uWorldDelta;
  float rDist = length(uv - vec2(0.5));

  if (rDist > 0.49) {
    fragColor = vec4(0.5, 0.5, 0.0, 1.0);
    return;
  }

  vec4 c  = texture(uWavePrev, uv);
  float hCurr = decodeH(c.r);
  float hPrev = decodeH(c.g);
  float energy = c.b;

  float hL  = decodeH(texture(uWavePrev, uv - vec2(uTexel.x, 0.0)).r);
  float hR  = decodeH(texture(uWavePrev, uv + vec2(uTexel.x, 0.0)).r);
  float hD  = decodeH(texture(uWavePrev, uv - vec2(0.0, uTexel.y)).r);
  float hU  = decodeH(texture(uWavePrev, uv + vec2(0.0, uTexel.y)).r);

  float hLD = decodeH(texture(uWavePrev, uv + vec2(-uTexel.x, -uTexel.y)).r);
  float hRD = decodeH(texture(uWavePrev, uv + vec2( uTexel.x, -uTexel.y)).r);
  float hLU = decodeH(texture(uWavePrev, uv + vec2(-uTexel.x,  uTexel.y)).r);
  float hRU = decodeH(texture(uWavePrev, uv + vec2( uTexel.x,  uTexel.y)).r);

  float avg = (hL + hR + hD + hU) * 0.20 + (hLD + hRD + hLU + hRU) * 0.05;
  float laplacian = avg - hCurr;

  float hNext = (2.0 * hCurr - hPrev + laplacian * 1.48) * 0.988;

  float sponge = smoothstep(0.49, 0.30, rDist);
  hNext *= mix(0.84, 1.0, sponge);

  vec2 p = vUv - vec2(0.5);
  float d2 = dot(p, p);

  if (abs(uSplashImpulse) > 0.001) {
    float r = max(uSplashRadius, 0.012);
    float gauss = exp(-d2 / (r * r));
    float rim = exp(-pow(sqrt(d2) - r * 1.38, 2.0) / (r * r * 0.48)) * 0.36;
    hNext += uSplashImpulse * (gauss - rim);
    energy = max(energy, gauss * abs(uSplashImpulse) * 1.25);
  }

  float surfProx = exp(-abs(uFishHeight) * 1.15);
  if (surfProx > 0.05) {
    float wakeR = 0.014;
    float wake = exp(-d2 / (wakeR * wakeR));
    float rippleOsc = sin(uTime * 10.0) * 0.022 * surfProx * clamp(uFishSpeed * 0.11, 0.18, 1.4);
    hNext += wake * rippleOsc;
  }

  energy = clamp(energy * 0.955 + abs(laplacian) * 0.72, 0.0, 1.0) * sponge;
  hNext = clamp(hNext, -0.98, 0.98);

  fragColor = vec4(encodeH(hNext), encodeH(hCurr), energy, 1.0);
}
