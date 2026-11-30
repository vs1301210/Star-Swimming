#version 330 core

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;

uniform mat4 uViewProj;
uniform float uTime;
uniform int uAnimMode;       // 0 = Smooth Idle, 1 = Hanifaru Loop, 2 = S-Carve, 3 = Mouth Showcase
uniform vec4 uMantaWing[6];  // (ks, kt, amp, phase) from real Hanifaru Bay video (XQs3AdFoKC0)
uniform vec4 uMantaSpine[4];
uniform vec4 uMantaDepth[4];
uniform float uCycleHz;

out vec3 vWorldPos;
out vec3 vWorldNormal;
out vec3 vLocalRestPos;
out vec2 vUv;
out float vMouthOpen;
out float vWingFlex;

const float TAU = 6.283185307;

float evalBio2D(vec4 terms[6], int count, float s, float phase) {
  float acc = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= count) break;
    vec4 h = terms[i];
    if (abs(h.z) < 1e-5) continue;
    acc += h.z * cos(TAU * (h.x * s + h.y * phase) + h.w);
  }
  return acc;
}

float evalBio2D4(vec4 terms[4], int count, float s, float phase) {
  float acc = 0.0;
  for (int i = 0; i < 4; i++) {
    if (i >= count) break;
    vec4 h = terms[i];
    if (abs(h.z) < 1e-5) continue;
    acc += h.z * cos(TAU * (h.x * s + h.y * phase) + h.w);
  }
  return acc;
}

// Smooth mobuliform displacement at (uLat, s) — evaluated with finite differences for artifact-free normals!
// Calibrated for authentic Mobula birostris cartilaginous flight (Foto 2 + Hanifaru Bio-Fourier wave!)
float evalWingY(float uLat, float s, float phase, float flapAmp) {
  float wingDist = abs(uLat);
  // Real Hanifaru mobuliform traveling wave: propagates BOTH front->back (s) AND root->tip (wingDist)!
  float delayedPhase = phase - wingDist * 0.24;
  float bioWave = evalBio2D(uMantaWing, 6, s, delayedPhase);
  float harmonicTravel = sin(TAU * delayedPhase - s * 3.15) * 0.24;
  float wave = bioWave * 0.58 + harmonicTravel;

  // Cartilaginous pectoral envelope: cranial head (s < 0.09) stays steady & level;
  // graceful sweeping flight arc across pectoral wings (s = 0.10..0.58);
  // long slender whip tail (s > 0.62) trails in a silky secondary S-wave!
  float headLock = smoothstep(0.07, 0.22, s);
  float tailFade = 1.0 - smoothstep(0.50, 0.68, s);
  float wingEnv = pow(wingDist, 1.32) * headLock * tailFade;
  float tailFollow = sin(TAU * phase - s * 4.6 + 0.6) * 0.22 * smoothstep(0.52, 1.0, s);
  return (wave * wingEnv * 1.58 + tailFollow) * flapAmp;
}

void main() {
  vec3 pos = aPos;
  vec3 nrm = normalize(aNormal);

  // Dedicated UV markers:
  // - v < -0.60: lateral glossy obsidian eyes (s = 0.035 locked to head!)
  // - v in [-0.50 .. -0.05]: broad spoon-shaped cephalic fin lobes (s = 0.0 locked at root, unfurl at tip!)
  // - v in [0.4905 .. 0.4995]: watertight 5-row terminal filter-feeding mouth cavity (s = 0.0)
  bool isEye = (aUv.y < -0.60);
  bool isCephalic = (aUv.y >= -0.60 && aUv.y < -0.02);
  bool isMouthPouch = (aUv.y > 0.4905 && aUv.y < 0.4995);

  float s = (isEye || isCephalic || isMouthPouch)
    ? 0.0
    : clamp((aUv.y >= 0.5 ? (aUv.y - 0.5) : aUv.y) / 0.490, 0.0, 1.0);
  float uLat = (isEye || isCephalic)
    ? clamp(aPos.x * 0.5, -1.0, 1.0)
    : (aUv.x * 2.0 - 1.0);
  float wingDist = abs(uLat);

  float cycleSpeed = (uAnimMode == 3) ? 0.26 : uCycleHz;
  float phase = fract(uTime * cycleSpeed);

  float pitchBody = 0.0;
  float rollBody = 0.0;
  float heaveY = 0.0;
  float flapAmp = 1.0;

  // Fluid counter-phase body heave & subtle pitch (conservation of momentum on wing downstroke!)
  float midStroke = evalBio2D(uMantaWing, 6, 0.33, phase);
  float naturalHeave = -midStroke * 0.18;
  float naturalPitch = -midStroke * 0.085;

  if (uAnimMode == 1) {
    float t = fract(uTime * 0.14);
    float env = sin(t * 3.14159265);
    rollBody = t * TAU * smoothstep(0.05, 0.95, t);
    pitchBody = sin(t * TAU) * 0.32 + naturalPitch;
    heaveY = sin(t * TAU) * 0.22 + naturalHeave;
    flapAmp = 1.0 + 0.28 * env;
  } else if (uAnimMode == 2) {
    float t = uTime * 0.85;
    rollBody = sin(t) * 0.46;
    pitchBody = cos(t * 0.7) * 0.22 + naturalPitch;
    heaveY = sin(t * 0.7) * 0.18 + naturalHeave;
    flapAmp = 1.12;
  } else if (uAnimMode == 3) {
    heaveY = naturalHeave * 0.6;
    pitchBody = naturalPitch * 0.5;
    flapAmp = 0.68;
  } else {
    heaveY = naturalHeave;
    pitchBody = naturalPitch;
  }

  float dy = evalWingY(uLat, s, phase, flapAmp);
  // True finite-difference slope of the wave -> 100% smooth normals, ZERO shimmer bands!
  float eps = 0.03;
  float dDy_du = (evalWingY(clamp(uLat + eps, -1.0, 1.0), s, phase, flapAmp) -
                  evalWingY(clamp(uLat - eps, -1.0, 1.0), s, phase, flapAmp)) / (2.0 * eps);
  float dDy_ds = (evalWingY(uLat, clamp(s + eps, 0.0, 1.0), phase, flapAmp) -
                  evalWingY(uLat, clamp(s - eps, 0.0, 1.0), phase, flapAmp)) / (2.0 * eps);

  // Cartilage arc-length conservation: wingtips curve gracefully inward as they sweep up/down (Foto 2)!
  float arcPullX = -sign(uLat) * (dy * dy) * 0.17 * smoothstep(0.14, 0.90, wingDist) * (1.0 - smoothstep(0.54, 0.68, s));
  float spineSway = evalBio2D4(uMantaSpine, 4, s, phase) * 0.20 * smoothstep(0.45, 1.0, s)
                  + sin(TAU * phase - s * 3.8) * 0.14 * smoothstep(0.60, 1.0, s);
  float depthShift = evalBio2D4(uMantaDepth, 4, s, phase) * 0.08 * smoothstep(0.15, 0.90, wingDist);

  // Sporadic / showcase filter-feeding mouth opening + coordinated cephalic lobe unfurl (Fotos 5, 6 & 7)!
  float mouthCycle = (uAnimMode == 3)
    ? (0.5 + 0.5 * sin(uTime * 1.5))
    : smoothstep(0.55, 0.92, sin(uTime * 0.65) * 0.5 + 0.5);
  // Watertight lower-jaw drop: upper lip (0.492) = 0.0 -> deep throat (0.495) = 0.5 -> lower lip (0.498) & ventral front = 1.0!
  float jawWeight = 0.0;
  if (isMouthPouch) {
    jawWeight = clamp((aUv.y - 0.492) / 0.006, 0.0, 1.0);
  } else if (!isEye && !isCephalic && aUv.y >= 0.500 && s < 0.095) {
    jawWeight = smoothstep(0.095, 0.0, s);
  }
  float jawLat = smoothstep(0.78, 0.28, wingDist);
  float jawDrop = jawWeight * jawLat * mouthCycle * 0.105;

  // Broad cephalic lobes: root stays 100% locked into cheek corners,
  // while the scoops gently unfurl outward & downward into a feeding funnel when mouth opens!
  float hornMask = isCephalic ? smoothstep(1.14, 1.62, aPos.z) : 0.0;
  float hornFlareX = sign(aPos.x) * hornMask * mouthCycle * 0.075;
  float hornLiftY  = hornMask * (sin(TAU * phase) * 0.016 - mouthCycle * 0.050);

  pos.x += arcPullX + spineSway + hornFlareX;
  pos.y += dy - jawDrop + hornLiftY;
  pos.z += depthShift;

  // Smoothly tilt vertex normal by continuous wave slope (scaled by physical span/chord ratio)
  nrm = normalize(nrm + vec3(-dDy_du * 0.28, 0.0, dDy_ds * 0.16));

  // Apply organic body pitch & roll
  float cp = cos(pitchBody), sp = sin(pitchBody);
  float cr = cos(rollBody), sr = sin(rollBody);
  mat3 rotR = mat3(
    cr, sr, 0.0,
   -sr, cr, 0.0,
    0.0, 0.0, 1.0
  );
  mat3 rotP = mat3(
    1.0, 0.0, 0.0,
    0.0, cp, sp,
    0.0, -sp, cp
  );
  mat3 bodyRot = rotP * rotR;
  pos = bodyRot * pos + vec3(0.0, heaveY, 0.0);
  nrm = normalize(bodyRot * nrm);

  vWorldPos = pos;
  vWorldNormal = nrm;
  vLocalRestPos = aPos;
  vUv = aUv;
  vMouthOpen = mouthCycle;
  vWingFlex = dy;

  gl_Position = uViewProj * vec4(pos, 1.0);
}
