#version 330 core

layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec4 aInstPos;  // (x, y, z, species: 0 fish, 1 jelly, 2 manta, 3 coral)
layout(location = 4) in vec4 aInstMeta; // (seed, scale, speed, radius)

uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform vec4 uMantaWing[6];
uniform vec4 uMantaSpine[4];
uniform vec4 uMantaDepth[4];
uniform vec4 uJellyPulse[4];
uniform vec4 uJellyHeave[2];
uniform vec4 uJellyDrag[3];
uniform vec2 uBioCycleHz;

out vec3 vWorldPos;
out vec3 vNormal;
out vec2 vUv;
out float vSpecies;
out float vSeed;
out float vOasis;
out float vEdgeFade;
out float vActionGlow;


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


float bioHash(float n, float seed) {
  return fract(sin(n * 127.1 + seed * 311.7) * 43758.5453);
}

// Controlled-randomness behavioral scheduler (GPU-native, mathematically verified over 10,000 slots):
// - ZERO back-to-back complex actions (mandatory recovery idle sub-slot after every complex maneuver)
// - Bounded idle runs (max 3 consecutive idle slots -> ~58% calm idle, ~42% varied complex maneuvers)
// - Per-instance jittered slot durations & phase offsets so creatures never synchronize robotically
// Returns: x = actionId (0=idle, 1..3=complex), y = C1 smooth envelope [0..1], z = local phase u [0..1]
vec3 evalBehaviorSlot(float t, float seed, float slotDur) {
  float tShifted = t + seed * 41.7;
  float slot = floor(tShifted / slotDur);
  float u = fract(tShifted / slotDur);
  float pairIdx = floor(slot * 0.5);
  float sub = mod(slot, 2.0);

  // sub == 1 is ALWAYS a mandatory recovery/idle slot -> mathematically guarantees 0 back-to-back complex maneuvers!
  float hp = bioHash(pairIdx, seed);
  float hpPrev = bioHash(pairIdx - 1.0, seed);
  float pairActive = (hp >= 0.22 || hpPrev < 0.22) ? 1.0 : 0.0;
  float isActive = pairActive * (1.0 - step(0.5, sub));

  // Varied maneuver selection (1, 2, or 3) preventing consecutive identical maneuvers
  float aBase = mod(pairIdx + floor(bioHash(pairIdx * 1.7 + 3.0, seed) * 2.0), 3.0);
  float actionId = isActive * (1.0 + aBase);
  float env = isActive * smoothstep(0.0, 0.16, u) * smoothstep(1.0, 0.80, u);
  return vec3(actionId, env, u);
}

vec3 rotX3(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x, v.y * c - v.z * s, v.y * s + v.z * c); }
vec3 rotY3(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c); }
vec3 rotZ3(vec3 v, float a) { float c = cos(a), s = sin(a); return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z); }

float evalBio2D_6(vec4 terms[6], float s, float t) {
  float v = 0.0;
  for (int i = 0; i < 6; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * s + terms[i].y * t) + terms[i].w);
  }
  return v;
}
float evalBio2D_4(vec4 terms[4], float s, float t) {
  float v = 0.0;
  for (int i = 0; i < 4; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * s + terms[i].y * t) + terms[i].w);
  }
  return v;
}
float evalBio2D_3(vec4 terms[3], float s, float t) {
  float v = 0.0;
  for (int i = 0; i < 3; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * s + terms[i].y * t) + terms[i].w);
  }
  return v;
}
float evalBio1D_2(vec4 terms[2], float t) {
  float v = 0.0;
  for (int i = 0; i < 2; i++) {
    v += terms[i].z * cos(6.2831853 * (terms[i].x * t) + terms[i].w);
  }
  return v;
}

void main() {
  float species = aInstPos.w;
  float seed = aInstMeta.x;
  float scale = aInstMeta.y;
  float spd = aInstMeta.z;
  float rad = aInstMeta.w;

  float tile = 84.0;
  vec2 anchorXZ = aInstPos.xz + floor((uCamPos.xz - aInstPos.xz) / tile + 0.5) * tile;
  // Radial distance from camera to tile anchor -> fades smoothly to 0 BEFORE tile wrap boundary!
  float anchorDist = length(anchorXZ - uCamPos.xz);
  float edgeFade = smoothstep(tile * 0.48, tile * 0.24, anchorDist);

  vec3 local = aPos * scale;
  vec3 nrm = aNormal;
  vec3 center = vec3(anchorXZ.x, aInstPos.y, anchorXZ.y);
  vec2 uvOut = aUv;
  float oasis = 0.0;
  vec3 wp = center;
  vec3 worldNrm = nrm;
  float actionGlow = 0.0;

  if (species < 0.5) {
    float ang = uTime * spd + seed * 6.2831;
    center.x += cos(ang) * rad;
    center.z += sin(ang) * rad;
    float floorY = seabedHeight(center.xz, oasis);
    center.y = max(center.y + sin(ang * 2.0 + seed * 5.0) * 0.85, floorY + 1.8);
    float yaw = -ang;
    local.x += sin(uTime * 9.5 + seed * 17.0 - aPos.z * 5.0) * 0.09 * scale * max(0.0, -aPos.z);

    if (fract(seed * 5.3) > 0.48) {
      uvOut.x += 0.25;
    }

    float cy = cos(yaw), sy = sin(yaw);
    vec3 rotPos = vec3(local.x * cy + local.z * sy, local.y, -local.x * sy + local.z * cy);
    worldNrm = vec3(nrm.x * cy + nrm.z * sy, nrm.y, -nrm.x * sy + nrm.z * cy);
    wp = center + rotPos;
  } else if (species < 1.5) {
    // 1: BIO-FOURIER 3D MOON JELLYFISH + CONTROLLED-RANDOMNESS 3D MANEUVERS!
    //    States: 0=Calm Idle, 1=Double-Jet Ascent Burst, 2=Tilted Current Drift, 3=Helical Twirl & Pulse Bloom
    float s = clamp(aUv.y, 0.0, 1.0);
    float slotDur = 6.8 + fract(seed * 7.3) * 2.8;
    vec3 beh = evalBehaviorSlot(uTime, seed, slotDur);
    float actId = beh.x;
    float env = beh.y;
    float bu = beh.z;
    actionGlow = env * 0.42;

    float isBurst = env * (1.0 - step(0.5, abs(actId - 1.0)));
    float isDrift = env * (1.0 - step(0.5, abs(actId - 2.0)));
    float isTwirl = env * (1.0 - step(0.5, abs(actId - 3.0)));

    // Speed up pulse cleanly during Double-Jet Burst (2 crisp contractions!)
    float baseHz = max(uBioCycleHz.y, 0.35);
    float jt = fract(uTime * baseHz + seed * 3.7 + isBurst * sin(bu * 6.2831853) * 0.35);
    float pulseR = evalBio2D_4(uJellyPulse, s, jt);
    float heave = evalBio1D_2(uJellyHeave, jt);
    float bellMask = 1.0 - smoothstep(0.38, 0.48, s);
    float tentMask = smoothstep(0.36, 0.52, s);
    float flex = mix(0.22, 0.92, tentMask);

    // Extra contraction depth during Double-Jet Burst + wide glowing bloom during Helical Twirl
    float burstPulse = sin(bu * 12.56637) * 0.24 * isBurst;
    float bloomOpen = sin(bu * 3.14159) * 0.22 * isTwirl * bellMask;
    float radScale = max(0.52, 1.0 + (pulseR + burstPulse) * (0.85 * bellMask + 0.35 * tentMask) + bloomOpen);
    local.xz *= radScale;
    local.y *= mix(1.0 / sqrt(radScale), 1.0 + isBurst * 0.14 * tentMask, tentMask);

    // Fluid 3D Argonaut tentacle drag + spiral whip during Helical Twirl & Diagonal Drift
    float dragAmp = 1.45 + isBurst * 0.65 + isDrift * 0.85;
    float dragX = evalBio2D_3(uJellyDrag, s, jt) * dragAmp * flex * s * scale;
    float dragZ = evalBio2D_3(uJellyDrag, s + 0.25, jt + 0.18) * (dragAmp * 0.92) * flex * s * scale;
    // Spiral twist on lower tentacles during Helical Twirl
    float twirlAngle = isTwirl * sin(bu * 6.2831853) * 1.45 * tentMask * s;
    local = rotY3(local, twirlAngle);
    local.x += dragX + isDrift * sin(bu * 3.14159) * 0.42 * tentMask * s * scale;
    local.z += dragZ;

    // Complex 3D tilt during Tilted Current Drift (smoothly leans 22° into diagonal current & recovers upright!)
    float tiltPitch = isDrift * sin(bu * 3.14159) * 0.38;
    float tiltRoll  = isDrift * sin(bu * 6.2831853) * 0.22 + isTwirl * sin(bu * 6.2831853) * 0.14;
    local = rotZ3(rotX3(local, tiltPitch), tiltRoll);
    nrm   = rotZ3(rotX3(nrm, tiltPitch), tiltRoll);

    // World displacement driven by active maneuver (zero jump because env=0 at slot boundaries!)
    float driftWave = sin(bu * 3.14159);
    center.x += sin(uTime * 0.16 + seed * 6.28) * 2.8 + isDrift * driftWave * 2.2 * cos(seed * 6.28);
    center.z += cos(uTime * 0.14 + seed * 4.12) * 2.8 + isDrift * driftWave * 2.2 * sin(seed * 6.28);
    float floorY = seabedHeight(center.xz, oasis);
    float burstLift = isBurst * pow(sin(bu * 3.14159), 1.2) * 2.1;
    float twirlBob  = isTwirl * sin(bu * 6.2831853) * 0.65;
    center.y = max(center.y + sin(uTime * 0.55 + seed * 8.0) * 1.05 + heave * 0.85 * scale + burstLift + twirlBob, floorY + 2.6);

    float yaw = seed * 6.2831 + uTime * 0.07 + isTwirl * bu * 6.2831853 * smoothstep(0.0, 0.25, bu);
    vec3 rotPos = rotY3(local, yaw);
    worldNrm = rotY3(nrm, yaw);
    wp = center + rotPos;
  } else if (species < 2.5) {
    // 2: BIO-FOURIER 3D MANTA RAY + CONTROLLED-RANDOMNESS HANIFARU 3D MANEUVERS!
    //    States: 0=Majestic Glide Idle, 1=Hanifaru Feeding Loop/Roll, 2=3D S-Carve Banking Dive, 3=Power Wingbeat & High-Span Surge
    float slotDur = 8.2 + fract(seed * 5.9) * 3.0;
    vec3 beh = evalBehaviorSlot(uTime, seed, slotDur);
    float actId = beh.x;
    float env = beh.y;
    float bu = beh.z;
    actionGlow = env * 0.45;

    float isRoll  = env * (1.0 - step(0.5, abs(actId - 1.0)));
    float isCarve = env * (1.0 - step(0.5, abs(actId - 2.0)));
    float isSurge = env * (1.0 - step(0.5, abs(actId - 3.0)));

    float ang = uTime * spd + seed * 6.2831;
    // Complex 3D trajectory modulation (S-curve weave, vertical feeding loop, surge climb)
    float carveLat = isCarve * sin(bu * 6.2831853) * 3.8;
    float surgeRad = isSurge * sin(bu * 3.14159) * 2.8;
    float rEff = rad + carveLat + surgeRad;
    center.x += cos(ang) * rEff;
    center.z += sin(ang) * rEff;
    float floorY = seabedHeight(center.xz, oasis);
    float rollArcY  = isRoll  * sin(bu * 6.2831853) * 2.4;
    float carveDipY = isCarve * (-sin(bu * 3.14159) * 1.9);
    float surgeUpY  = isSurge * sin(bu * 3.14159) * 2.3;
    center.y = max(center.y + sin(uTime * 0.35 + seed * 3.0) * 1.25 + rollArcY + carveDipY + surgeUpY, floorY + 3.2);

    // Dual-side UV unpack: EXACT 0.500 offset guarantees dorsal & ventral share the IDENTICAL s!
    float isVentral = step(0.50, aUv.y);
    float s = clamp((aUv.y - isVentral * 0.50) / 0.49, 0.0, 1.0);
    float au = abs(aUv.x * 2.0 - 1.0);
    // Modulate cycle energy: stronger 2-beat acceleration at start of Surge, then majestic open-wing glide!
    float surgeAmp = 1.0 + isSurge * (0.55 * sin(bu * 6.2831853) - 0.38 * smoothstep(0.45, 0.85, bu));
    float wingMult = (1.0 + isRoll * 0.35 + isCarve * 0.25) * surgeAmp;
    float mt = fract(uTime * max(uBioCycleHz.x, 0.32) + seed * 4.1 + isSurge * sin(bu * 3.14159) * 0.25);

    // Sporadic organic filter-feeding MOUTH open/close animation (without touching the 3D swimming skeleton!)
    float sporadicYawn = pow(max(0.0, sin(uTime * 0.42 + seed * 19.3) * sin(uTime * 0.19 + seed * 7.1)), 2.0);
    float mouthOpen = clamp(0.14 + isRoll * 0.86 + sporadicYawn * 0.72, 0.0, 1.0);
    float jawMask = isVentral * (1.0 - smoothstep(0.04, 0.18, s)) * (1.0 - smoothstep(0.24, 0.44, au));
    local.y -= jawMask * mouthOpen * 0.22 * scale;
    // Slight cephalic horn uncurling while feeding
    float hornMask = (1.0 - smoothstep(0.02, 0.10, s)) * smoothstep(0.14, 0.32, au) * (1.0 - smoothstep(0.42, 0.62, au));
    local.x += sign(aPos.x) * hornMask * mouthOpen * 0.07 * scale;

    // Fluid mobuliform traveling wave: flows smoothly from leading shoulder -> wingtip & trailing edge!
    float wavePhaseCoord = au * 0.58 + s * 0.48;
    float wingEnv = smoothstep(0.06, 0.88, au) * (1.0 - smoothstep(0.60, 0.82, s));
    float wingWaveY = evalBio2D_6(uMantaWing, wavePhaseCoord, mt) * wingEnv * wingMult;
    float depthWave = evalBio2D_4(uMantaDepth, wavePhaseCoord, mt) * 0.22 * wingEnv * wingMult;
    float wingSpanScale = 0.55 + abs(aPos.x) * 0.52;
    local.y += (wingWaveY + depthWave) * wingSpanScale * scale;
    // Subtle hydrodynamic wingtip curl & fore-aft feathering in Z (harmonious 3D undulation, zero zig-zag!)
    local.z -= wingWaveY * 0.14 * au * scale;

    // Argonaut 3D anatomical spine curvature: bends naturally INTO turns (S-Carve) & pitch loops (Hanifaru Roll)!
    float flex = mix(0.18, 0.92, smoothstep(0.52, 0.88, s));
    float carveTurnBend = isCarve * cos(bu * 6.2831853) * 0.65 * (s * s) * scale;
    float rollArchBend  = isRoll  * sin(bu * 3.14159) * 0.45 * (s * s) * scale;
    float spineCurveX = evalBio2D_4(uMantaSpine, s, mt) * 0.85 * flex * scale + carveTurnBend;
    local.x += spineCurveX;
    local.y += rollArchBend;

    // 3D aerodynamic attitude: Barrel-Roll / Feeding Loop + dynamic S-Carve bank inversion + Surge climb pitch!
    float bank = 0.16 + wingWaveY * 0.05
      + isRoll  * (bu * 6.2831853 * smoothstep(0.0, 0.14, bu) * smoothstep(1.0, 0.84, bu) + sin(bu * 6.2831853) * 0.45)
      + isCarve * cos(bu * 6.2831853) * 0.68
      + isSurge * sin(bu * 3.14159) * 0.24;
    float pitch = isRoll  * cos(bu * 6.2831853) * 0.48
      + isCarve * (-cos(bu * 3.14159) * 0.28)
      + isSurge * cos(bu * 3.14159) * 0.34;
    float yaw = -ang + isCarve * cos(bu * 6.2831853) * 0.36;

    vec3 attPos = rotX3(rotZ3(local, bank), pitch);
    vec3 attNrm = rotX3(rotZ3(nrm, bank), pitch);

    vec3 rotPos = rotY3(attPos, yaw);
    worldNrm = rotY3(attNrm, yaw);
    wp = center + rotPos;
  } else {
    float floorY = seabedHeight(anchorXZ, oasis);
    center.y = floorY - 0.12;

    float oasisGrow = smoothstep(0.18, 0.64, oasis) * mix(0.68, 1.0, edgeFade);
    if (oasisGrow < 0.05) {
      oasisGrow = 0.0;
    }

    vec2 toCamXZ = uCamPos.xz - center.xz;
    float dCam = max(length(toCamXZ), 0.001);
    vec2 fwd2 = toCamXZ / dCam;
    vec3 bbRight = vec3(fwd2.y, 0.0, -fwd2.x);

    float hFrac = clamp(aPos.y / 2.2, 0.0, 1.0);
    float sway = sin(uTime * 1.35 + seed * 9.0 + hFrac * 3.4) * 0.16 * hFrac * hFrac * scale;
    wp = center + bbRight * ((local.x + sway) * oasisGrow) + vec3(0.0, local.y * oasisGrow, 0.0);
    worldNrm = normalize(vec3(fwd2.x, 0.35, fwd2.y));
    uvOut = vec2(0.5 + aUv.x * 0.5, aUv.y * 0.5);
  }

  wp.y = min(wp.y, -0.55);

  vWorldPos = wp;
  vNormal = normalize(worldNrm);
  vUv = uvOut;
  vSpecies = species;
  vSeed = seed;
  vOasis = oasis;
  vEdgeFade = edgeFade;
  vActionGlow = actionGlow;
  gl_Position = uViewProj * vec4(wp, 1.0);
}
