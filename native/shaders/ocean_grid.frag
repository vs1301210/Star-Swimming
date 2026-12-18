#version 330 core
// TIER_DEFINE_INJECTED_HERE

#if defined(TIER_LOW)
  #define MAX_PULSES 6
  #define ENABLE_MICRO_NOISE 0
#elif defined(TIER_HIGH)
  #define MAX_PULSES 12
  #define ENABLE_MICRO_NOISE 1
#else
  #define MAX_PULSES 8
  #define ENABLE_MICRO_NOISE 1
#endif

in vec3 vWorldPos;
in vec2 vBaseXZ;
in float vWaveH;
in float vDistAtten;

out vec4 fragColor;

uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uFishPos;
uniform float uWaveWorldSize;
uniform float uOilStrength;
uniform int uActiveSplashes;

// 2-Cascade JONSWAP IFFT Maps (ZERO sin/cos wave loops in fragment shader!)
// uDisp: (dx, dy, dz, persistent_foam) | uGrad: (slope_x, slope_z, jacobian, height_norm)
uniform sampler2D uDisp0;
uniform sampler2D uGrad0;
uniform sampler2D uDisp1;
uniform sampler2D uGrad1;
uniform vec2 uCascadeL;

uniform sampler2D uWaveTex;
uniform sampler2D uOilTex;
uniform sampler2D uSkyTex;

uniform vec4 uWind;        // (dirX, dirZ, windStrength, waveSteepness)
uniform vec4 uOceanBounds; // (maxWaveH, maxSplashH, bigWaveBlend, 0)
uniform vec4 uSplashEvents[16];

vec3 sampleSkyMap(sampler2D skyTex, vec3 dir) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.002, 0.998));
  return texture(skyTex, uv).rgb;
}

// Roughness-prefiltered sky dome reflection (GGX cone lobe):
// - Razor-sharp 1-tap mirror when calm (blur < 0.002, Sem Vento 0m)
// - Silky soft sheen on active waves -> eliminates neon aurora contour rings completely!
vec3 sampleSkyRough(sampler2D skyTex, vec3 dir, float blur) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.004, 0.996));
  vec3 c0 = texture(skyTex, uv).rgb;
  if (blur < 0.002) return c0;
  vec2 du = vec2(blur * 0.85, blur * 1.15);
  vec3 acc = c0 * 0.28;
  acc += texture(skyTex, vec2(fract(uv.x + du.x), clamp(uv.y + du.y, 0.004, 0.996))).rgb * 0.18;
  acc += texture(skyTex, vec2(fract(uv.x - du.x), clamp(uv.y + du.y, 0.004, 0.996))).rgb * 0.18;
  #if defined(TIER_LOW)
  acc += texture(skyTex, vec2(uv.x, clamp(uv.y - du.y * 1.1, 0.004, 0.996))).rgb * 0.36;
  #else
  acc += texture(skyTex, vec2(fract(uv.x + du.x * 0.8), clamp(uv.y - du.y * 1.0, 0.004, 0.996))).rgb * 0.18;
  acc += texture(skyTex, vec2(fract(uv.x - du.x * 0.8), clamp(uv.y - du.y * 1.0, 0.004, 0.996))).rgb * 0.18;
  #endif
  return acc;
}

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Single C2-continuous Quintic analytical capillary ripple layer (zero triangles/lattices!)
vec3 noised(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u  = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  float k0 = a;
  float k1 = b - a;
  float k2 = c - a;
  float k3 = a - b - c + d;
  return vec3(k0 + k1 * u.x + k2 * u.y + k3 * u.x * u.y, du * vec2(k1 + k3 * u.y, k2 + k3 * u.x));
}

// Acerola PBR GGX Microfacet Specular (D_GGX * G_Smith) — natural sharp glints, never blown-out plastic!
float evalGGX(float NoH, float NoV, float NoL, float roughness) {
  float a = max(roughness * roughness, 0.002);
  float a2 = a * a;
  float dDenom = (NoH * NoH) * (a2 - 1.0) + 1.0;
  float D = a2 / (3.14159265 * dDenom * dDenom + 1e-5);
  float k = (roughness + 1.0);
  k = (k * k) * 0.125;
  float gV = NoV / (NoV * (1.0 - k) + k + 1e-5);
  float gL = NoL / (NoL * (1.0 - k) + k + 1e-5);
  return (D * gV * gL) / max(4.0 * NoV * NoL, 0.02);
}

void main() {
  vec3 toCam = uCamPos - vWorldPos;
  float dist = length(toCam);
  vec3 V = toCam / max(dist, 1e-4);
  vec3 rd = -V;
  vec2 xz = vBaseXZ;

  // =========================================================================
  // 1. 2-CASCADE JONSWAP IFFT SURFACE NORMALS & PERSISTENT JACOBIAN FOAM
  //    Evaluated cleanly per-pixel from bilinear RGBA16F maps -> ZERO polygons!
  // =========================================================================
  vec2 slope = vec2(0.0);
  float fftFoam = 0.0;
  float crestNorm = 0.0;

  if (uWind.z > 0.001) {
    float atten0 = vDistAtten * exp(-dist * 0.0016);
    float atten1 = exp(-dist * 0.0155);

    vec2 uv0 = xz / uCascadeL.x;
    vec2 uv1 = xz / uCascadeL.y;

    vec4 d0 = texture(uDisp0, uv0);
    vec4 g0 = texture(uGrad0, uv0);
    vec4 d1 = texture(uDisp1, uv1);
    vec4 g1 = texture(uGrad1, uv1);

    slope = g0.xy * atten0 + g1.xy * atten1;
    crestNorm = clamp(g0.a * 0.82 + g1.a * 0.22, -1.2, 2.0);
    // Strict upper-crest mask ensures breaking foam sits delicately on wave peaks, never blanketing troughs!
    float crestFoamMask = smoothstep(0.18, 0.88, crestNorm);
    fftFoam = clamp(d0.a * 0.72 + d1.a * 0.36, 0.0, 1.0) * crestFoamMask * atten0;

    // 2-octave organic C2-quintic capillary detail (breaks up waxy smoothness with ZERO triangles!)
    #if ENABLE_MICRO_NOISE
    if (dist < 40.0) {
      float capFade = (1.0 - smoothstep(6.0, 40.0, dist)) * smoothstep(0.03, 0.40, uWind.z);
      vec2 drift = uWind.xy * (uTime * 0.45);
      vec3 nCap1 = noised(xz * 0.72 - drift + vec2(uTime * 0.34, -uTime * 0.26));
      vec3 nCap2 = noised(xz * 1.85 - drift * 1.45 + vec2(-uTime * 0.48, uTime * 0.39));
      slope += (nCap1.yz * 0.068 + nCap2.yz * 0.038 * (1.0 - smoothstep(4.0, 22.0, dist))) * capFade;
    }
    #endif
  }

  // =========================================================================
  // 2. LOCAL FISH PDE WAKE & 16-SLOT ANALYTICAL RICKER SPLASH RINGS (Preserved 100%!)
  // =========================================================================
  float pdeEnergy = 0.0;
  float splashFoam = 0.0;

  vec2 wUv = (vWorldPos.xz - uFishPos.xz) / uWaveWorldSize + 0.5;
  float wRad = length(wUv - vec2(0.5));
  if (wRad < 0.46) {
    float mask = smoothstep(0.46, 0.18, wRad);
    float rawE = texture(uWaveTex, wUv).b;
    float activeGate = smoothstep(0.02, 0.14, rawE) * mask;
    if (activeGate > 0.001) {
      float pe = 2.0 / 256.0;
      float p0 = (texture(uWaveTex, wUv).r - 0.5) * 2.0;
      float pR = (texture(uWaveTex, wUv + vec2(pe, 0.0)).r - 0.5) * 2.0;
      float pU = (texture(uWaveTex, wUv + vec2(0.0, pe)).r - 0.5) * 2.0;
      pdeEnergy = rawE * activeGate;
      slope += vec2(pR - p0, pU - p0) * 2.2 * activeGate;
    }
  }

  if (uActiveSplashes > 0 && dist < 110.0) {
    for (int i = 0; i < MAX_PULSES; i++) {
      vec4 ev = uSplashEvents[i];
      float energy = abs(ev.w);
      if (energy < 0.05) continue;
      float age = uTime - ev.z;
      if (age < 0.0 || age > 5.5) continue;

      vec2 rel = vWorldPos.xz - ev.xy;
      float d2 = dot(rel, rel);
      float ringSpeed = 3.8 + energy * 1.45;
      float maxR = 2.6 + age * ringSpeed + 4.0;
      if (d2 > maxR * maxR) continue;

      float d = sqrt(d2);
      vec2 radDir = rel / max(d, 0.025);
      float eClamp = min(energy, 3.2);
      bool isPlunge = (ev.w < 0.0);

      if (age < 1.65) {
        float sigma = (0.62 + eClamp * 0.34) * (0.76 + age * 0.52);
        float u = d / sigma;
        float u2 = u * u;
        if (u2 < 7.2) {
          float expU = exp(-u2);
          float decay = exp(-age * 1.85);
          float phaseSign = isPlunge ? -1.0 : 0.78;
          float osc = cos(age * (6.8 - min(eClamp, 2.0) * 0.45));
          float A = phaseSign * (0.36 + eClamp * 0.38) * decay * osc;
          float dRicker = A * (-2.0 * u / sigma) * (3.0 - 2.0 * u2) * expU;

          float crownA = exp(-age * 2.5) * (0.28 + eClamp * 0.30);
          float duCrown = u - 0.95;
          float expCrown = exp(-duCrown * duCrown * 6.5);
          float dCrown = crownA * (-13.0 * duCrown / sigma) * expCrown;

          slope += radDir * (dRicker + dCrown);
          float jetPeak = exp(-u2 * 4.2) * max(-osc * phaseSign, 0.0) * decay;
          splashFoam += (expCrown * decay * 0.48 + jetPeak * 0.72) * min(eClamp, 2.2);
          pdeEnergy += (expCrown * decay + jetPeak) * 0.48 * min(eClamp, 2.0);
        }
      }

      float ringR = 0.35 + age * ringSpeed;
      float ringDist = d - ringR;
      float sigmaRing2 = 0.72 + age * 0.70 + eClamp * 0.24;
      float env = exp(-(ringDist * ringDist) / sigmaRing2) * exp(-age * 0.58) * eClamp;
      if (env > 0.002) {
        float kRing = 3.1;
        float wPhase = ringDist * kRing - age * 5.4;
        slope += radDir * (-sin(wPhase) * kRing * env * 0.16);
        pdeEnergy += env * 0.34;
        splashFoam += max(cos(wPhase), 0.0) * env * 0.12 * exp(-age * 0.9);
      }
    }
  }

  float sLen = length(slope);
  if (sLen > 2.2) {
    slope *= (2.2 / sLen);
  }
  vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));
  if (dot(N, V) < 0.025) {
    N = normalize(N + V * (0.04 - dot(N, V)));
  }

  // =========================================================================
  // 3. ACEROLA PBR WATER LIGHTING & REALISTIC REFLECTION RULES
  //    - Physical Schlick Fresnel (F0 = 0.02 on waves; mirror kept ONLY on Sem Vento 0m!)
  //    - Clean Sky Dome Reflection (ZERO screen-space cloud leak, never over-bright!)
  //    - PBR GGX Microfacet Specular + Natural Beer-Lambert Subsurface Scattering
  // =========================================================================
  float NoV = clamp(dot(N, V), 0.0, 1.0);
  // Acerola normal-variance-to-roughness anti-aliasing: distant micro-slopes convert into soft roughness!
  float distRough = smoothstep(12.0, 190.0, dist) * 0.42;
  float roughness = mix(0.04, 0.145, smoothstep(0.0, 1.4, uWind.z)) + distRough;

  // Contemplative cosmic mirror ONLY when dead calm (Sem Vento 0m); true physical F0=0.02 once waves rise!
  float calmMirror = 1.0 - smoothstep(0.0, 0.18, uWind.z);
  float F0 = mix(0.02, 0.58, calmMirror);
  float fresnel = F0 + (1.0 - F0) * pow(1.0 - NoV, 5.0);
  // Roughness softens grazing reflection energy (physically authentic water!)
  fresnel *= (1.0 - roughness * 0.48);

  // Reflect ONLY the true 360-deg sky dome with GGX cone-filtering (silky liquid sheen, zero contour rings!)
  vec3 R = reflect(rd, N);
  R.y = max(R.y, 0.015);
  float reflBlur = mix(0.0, 0.062, clamp(roughness * 1.40, 0.0, 1.0)) * (1.0 - calmMirror);
  vec3 reflectedSky = sampleSkyRough(uSkyTex, R, reflBlur) * mix(0.78, 0.96, calmMirror);

  // Sample ambient zenith/sky energy from 2 broad dome lookups (fast & color-accurate!)
  vec3 ambientSky = 0.55 * texture(uSkyTex, vec2(0.5, 0.82)).rgb + 0.45 * texture(uSkyTex, vec2(0.25, 0.42)).rgb;
  float skyLuma = clamp(dot(ambientSky, vec3(0.299, 0.587, 0.114)), 0.05, 0.65);

  // Key celestial light aligned with sky dome illumination
  vec3 L = normalize(vec3(0.28, 0.68, 0.68));
  vec3 H = normalize(L + V);
  float NoL = clamp(dot(N, L), 0.0, 1.0);
  float NoH = clamp(dot(N, H), 0.0, 1.0);

  // Deep physical ocean water body (Prussian abyss -> rich oceanic slate-teal -> subtle backlit crest SSS)
  float slopeTilt = clamp(1.0 - max(N.y, 0.0), 0.0, 1.0);
  vec3 abyssCol  = vec3(0.004, 0.015, 0.036);
  vec3 bodyCol   = vec3(0.010, 0.056, 0.105);
  vec3 sssCol    = vec3(0.016, 0.245, 0.275);
  vec3 crestCol  = vec3(0.038, 0.390, 0.385);

  // Acerola-style height + view-aligned subsurface scatter strictly in thin upper crests!
  float scatterEnv = clamp(smoothstep(0.10, 1.10, crestNorm) * (0.48 + 0.52 * slopeTilt), 0.0, 1.25);
  vec3 backDir = normalize(L + N * 0.38);
  float backLit = pow(clamp(dot(V, -backDir), 0.0, 1.0), 3.0);
  float skyEnergy = 0.56 + 1.15 * skyLuma;
  float windVis = smoothstep(0.05, 0.58, uWind.z);

  vec3 waterScatter = mix(abyssCol, bodyCol * skyEnergy, smoothstep(-0.65, 0.65, crestNorm) * (0.45 + 0.55 * NoL));
  waterScatter += sssCol * scatterEnv * (0.32 + 0.85 * backLit + 0.25 * NoL) * skyEnergy * windVis;
  waterScatter = mix(waterScatter, crestCol * skyEnergy, clamp(smoothstep(0.70, 1.40, crestNorm) * slopeTilt * 0.34 * windVis, 0.0, 0.38));
  // Soft hemispherical skylight diffuse absorbed into water body
  waterScatter += ambientSky * (0.075 + 0.055 * NoL);

  // PBR GGX Microfacet Specular (clean subtle liquid glints, softened smoothly with distance!)
  float ggx = evalGGX(NoH, NoV, NoL, roughness);
  vec3 lightCol = mix(vec3(0.55, 0.72, 0.92), vec3(0.88, 0.94, 1.00), skyLuma) * (0.44 + 0.65 * skyLuma);
  vec3 specular = lightCol * (ggx * NoL * fresnel * 0.48);

  vec3 col = mix(waterScatter, reflectedSky, clamp(fresnel, 0.0, 0.88)) + specular;

  // =========================================================================
  // 4. LOCALIZED SUBTLE COSMIC OIL WAKE (Strictly around fish wake & splashes — NEVER global!)
  // =========================================================================
  if (uOilStrength > 0.01 && pdeEnergy > 0.015 && wRad < 0.46) {
    float oMask = smoothstep(0.46, 0.16, wRad) * smoothstep(0.015, 0.18, pdeEnergy);
    vec3 oilTex = texture(uOilTex, wUv).rgb;
    col += oilTex * oMask * uOilStrength * 0.28;
  }

  // =========================================================================
  // 5. PERSISTENT JACOBIAN FOAM + SPLASH WHITEWATER (Delicate lacy whitecaps, NEVER snow!)
  // =========================================================================
  float totalFoamSignal = fftFoam * 0.85 + splashFoam * 0.85;
  if (totalFoamSignal > 0.08) {
    vec2 drift = uWind.xy * (uTime * 0.25);
    float n1 = vnoise(xz * 1.35 - drift);
    float n2 = vnoise(xz * 3.80 + vec2(n1 * 2.1, -n1 * 1.6) - drift * 1.5);
    float lace = pow(clamp(1.0 - abs(n2 * 2.0 - 1.0), 0.0, 1.0), 1.75);
    float tex = mix(n1 * n1, n1 * 0.35 + lace * 0.65, exp(-dist * 0.012));

    float fWave = smoothstep(0.28, 0.84, fftFoam * (0.28 + 1.02 * tex));
    float fImp  = smoothstep(0.15, 0.68, splashFoam * (0.38 + 0.95 * tex));
    float waveDistFade = exp(-dist * 0.0085);
    float foamAmt = clamp(max(fWave * 0.76 * waveDistFade, fImp * 0.80 * exp(-dist * 0.0055)), 0.0, 0.82);

    if (foamAmt > 0.01) {
      float fShade = clamp(0.34 + 0.52 * NoL + (lace - 0.45) * 0.62, 0.20, 1.08);
      vec3 fDark = mix(vec3(0.05, 0.12, 0.20), vec3(0.18, 0.30, 0.40), skyLuma);
      vec3 fLit  = mix(vec3(0.46, 0.60, 0.72), vec3(0.84, 0.90, 0.94), skyLuma);
      vec3 foamCol = mix(fDark, fLit, smoothstep(0.20, 0.88, fShade));
      col = mix(col, foamCol, foamAmt);
    }
  }

  // =========================================================================
  // 6. SEAMLESS HORIZON ATMOSPHERIC BLEND (100% synced with sky_bg.frag!)
  // =========================================================================
  float fog = 1.0 - exp(-pow(dist * 0.0025, 1.55));
  if (fog > 0.004) {
    vec3 horizSky = sampleSkyRough(uSkyTex, vec3(rd.x, max(rd.y, 0.012), rd.z), 0.025);
    col = mix(col, horizSky, clamp(fog, 0.0, 0.99));
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
