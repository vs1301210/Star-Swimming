#version 330 core

in vec2 vUv;
out vec4 fragColor;

uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamForward;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uFov;

uniform sampler2D uWaveTex;
uniform sampler2D uOilTex;
uniform sampler2D uSkyTex;
uniform sampler2D uVolTex;

uniform vec3 uFishPos;
uniform float uWaveWorldSize;
uniform float uWaterStrength;
uniform float uOilStrength;
uniform int uThemeMode;
uniform int uActiveSplashes;

uniform vec4 uSplashEvents[4];
uniform vec4 uPlungeF[24];
uniform vec4 uCrownF[24];
uniform vec4 uBreachF[24];
uniform vec3 uFourierDC;


float gyroidNoise(vec3 p) {
  return dot(sin(p), cos(p.yzx));
}

float smoothFbm3D(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * gyroidNoise(p);
    p = mat3(
      0.80, -0.48,  0.36,
      0.60,  0.64, -0.48,
      0.00,  0.60,  0.80
    ) * (p * 1.92) + vec3(1.7, -2.3, 1.1);
    a *= 0.48;
  }
  return v * 0.34 + 0.5;
}

vec4 getBiomeWeights(vec2 worldXZ) {
  if (uThemeMode == 1) return vec4(1.0, 0.0, 0.0, 0.0);
  if (uThemeMode == 2) return vec4(0.0, 1.0, 0.0, 0.0);
  if (uThemeMode == 3) return vec4(0.0, 0.0, 1.0, 0.0);
  if (uThemeMode == 4) return vec4(0.0, 0.0, 0.0, 1.0);
  float t1 = sin(worldXZ.x * 0.004 + worldXZ.y * 0.003) * 0.5 + 0.5;
  float t2 = cos(worldXZ.x * 0.003 - worldXZ.y * 0.0045 + 1.1) * 0.5 + 0.5;
  vec4 w = vec4((1.0 - t1) * (1.0 - t2) + 0.25, t1 * (1.0 - t2) + 0.14, (1.0 - t1) * t2 + 0.12, t1 * t2 + 0.15);
  return w / (w.x + w.y + w.z + w.w);
}

// 1-tap lookup into the LIVE hybrid MilkDrop Equirectangular Sky Dome (upper hemisphere [-0.04..PI/2])
vec3 sampleSkyMap(sampler2D skyTex, vec3 dir) {
  vec3 d = normalize(dir);
  float az = atan(d.z, d.x);
  float elev = asin(clamp(d.y, -0.04, 1.0));
  vec2 uv = vec2(az * 0.15915494 + 0.5, clamp((elev + 0.04) / 1.6107963, 0.002, 0.998));
  return texture(skyTex, uv).rgb;
}


float oceanLiquidHeight(vec2 xz, float t, float detailWeight) {
  vec2 warp = vec2(
    sin(xz.y * 0.17 + t * 0.55) * 1.45 + cos(xz.x * 0.11 - xz.y * 0.13 + t * 0.42) * 1.10,
    cos(xz.x * 0.16 - t * 0.48) * 1.45 + sin(xz.x * 0.12 + xz.y * 0.14 - t * 0.38) * 1.10
  );
  vec2 p = xz + warp;

  float h = 0.0;
  h += (sin(p.x * 0.24 + t * 0.85) * cos(p.y * 0.21 - t * 0.68)) * 0.52;
  vec2 p1 = mat2(0.80, -0.60, 0.60, 0.80) * p;
  h += (sin(p1.x * 0.41 - t * 1.12) * cos(p1.y * 0.37 + t * 0.94)) * 0.34;

  vec2 p2 = mat2(0.54, 0.84, -0.84, 0.54) * (p + warp * 0.45);
  float midW = 0.25 + 0.75 * detailWeight;
  h += (sin(p2.x * 0.78 + t * 1.48) * cos(p2.y * 0.72 - t * 1.28)) * 0.17 * midW;

  if (detailWeight > 0.02) {
    vec2 p3 = mat2(-0.72, 0.69, -0.69, -0.72) * p;
    h += (sin(p3.x * 1.55 - t * 1.95) * cos(p3.y * 1.48 + t * 1.72)) * 0.075 * detailWeight;
    h += (sin(p.x * 2.55 + p.y * 1.85 + t * 2.35) * cos(p.y * 2.35 - p.x * 1.45 - t * 2.05)) * 0.032 * detailWeight * detailWeight;
  }
  return h;
}

vec3 getWaterNormalSinglePass(vec2 xz, float dist, out float pdeEnergy) {
  float t = uTime;
  float detailWeight = 1.0 / (1.0 + dist * 0.022 + dist * dist * 0.00028);
  float atten = 1.0 / (1.0 + dist * 0.0042 + dist * dist * 0.000010);
  float amp = (0.048 + 0.115 * uWaterStrength) * atten;

  float eps = 0.24 + dist * 0.0055;
  float hL = oceanLiquidHeight(xz - vec2(eps, 0.0), t, detailWeight);
  float hR = oceanLiquidHeight(xz + vec2(eps, 0.0), t, detailWeight);
  float hD = oceanLiquidHeight(xz - vec2(0.0, eps), t, detailWeight);
  float hU = oceanLiquidHeight(xz + vec2(0.0, eps), t, detailWeight);
  vec2 slope = vec2(hR - hL, hU - hD) / (2.0 * eps) * amp * 2.35;

  pdeEnergy = 0.0;
  vec2 wUv = (xz - uFishPos.xz) / uWaveWorldSize + 0.5;
  float wRad = length(wUv - vec2(0.5));
  if (wRad < 0.46) {
    float mask = smoothstep(0.46, 0.18, wRad);
    float rawE = texture(uWaveTex, wUv).b;
    float activeGate = smoothstep(0.02, 0.14, rawE) * mask;
    if (activeGate > 0.001) {
      float pe = 2.0 / 256.0;
      float pL = (texture(uWaveTex, wUv - vec2(pe, 0.0)).r - 0.5) * 2.0;
      float pR = (texture(uWaveTex, wUv + vec2(pe, 0.0)).r - 0.5) * 2.0;
      float pD = (texture(uWaveTex, wUv - vec2(0.0, pe)).r - 0.5) * 2.0;
      float pU = (texture(uWaveTex, wUv + vec2(0.0, pe)).r - 0.5) * 2.0;
      pdeEnergy = rawE * activeGate;
      slope += vec2(pR - pL, pU - pD) * 1.45 * activeGate;
    }
  }

  if (uActiveSplashes > 0) {
    for (int i = 0; i < 4; i++) {
      vec4 ev = uSplashEvents[i];
      float energy = abs(ev.w);
      if (energy < 0.05) continue;
      float age = uTime - ev.z;
      if (age < 0.0 || age > 5.5) continue;

      vec2 rel = xz - ev.xy;
      float d = length(rel);
      float ringR = 0.30 + age * (3.6 + energy * 1.45);
      float ringDist = d - ringR;
      float env = exp(-ringDist * ringDist / (0.75 + age * 0.72 + energy * 0.25)) * exp(-age * 0.58) * min(energy, 3.2);
      if (env > 0.001) {
        float wave = cos(ringDist * 3.2 - age * 5.2) * env * 0.42;
        slope += (rel / max(d, 0.04)) * wave;
        pdeEnergy += env * 0.38;
      }
    }
  }

  return normalize(vec3(-slope.x, 1.0, -slope.y));
}


float evalFourier3DVolume(
  float rNorm, float theta, float yNorm,
  float age, float isPlunge, float morphCrown, float energy,
  out vec3 localGrad
) {
  const float TAU = 6.283185307;
  float azHarm1 = sin(theta * 7.0 + age * 2.4 + yNorm * 3.2);
  float azHarm2 = cos(theta * 13.0 - age * 3.8 + rNorm * 4.5);
  float azHarm3 = sin(theta * 5.0 - yNorm * 6.0 + age * 1.6);
  float azDisplace = (azHarm1 * 0.095 + azHarm2 * 0.055) * (0.35 + 0.65 * yNorm);
  float azDeriv = (7.0 * cos(theta * 7.0 + age * 2.4 + yNorm * 3.2) * 0.095
                 - 13.0 * sin(theta * 13.0 - age * 3.8 + rNorm * 4.5) * 0.055) * (0.35 + 0.65 * yNorm);

  float tFlow = age * 2.0;
  float curlR = sin(yNorm * 9.5 + theta * 3.0 - tFlow * 2.2) * 0.032 + azDisplace;
  float curlY = cos(rNorm * 10.0 - theta * 4.0 + tFlow * 1.7) * 0.026 + azHarm3 * 0.045;

  float uRad = clamp(0.50 + 0.48 * (rNorm + curlR), 0.02, 0.98);
  float vH   = clamp(yNorm + curlY - age * 0.10, 0.0, 0.98);

  float val = 0.0;
  float dR = 0.0;
  float dY = 0.0;

  if (isPlunge > 0.5) {
    val = mix(uFourierDC.x, uFourierDC.y, morphCrown);
    for (int k = 0; k < 12; k++) {
      vec4 hA = uPlungeF[k];
      vec4 hB = uCrownF[k];
      float angA = TAU * (hA.x * uRad + hA.y * vH) + hA.w - hA.y * age * 0.85;
      float angB = TAU * (hB.x * uRad + hB.y * vH) + hB.w - hB.y * age * 0.70;
      float wA = (1.0 - morphCrown) * hA.z;
      float wB = morphCrown * hB.z;
      val += wA * cos(angA) + wB * cos(angB);
      dR  += -TAU * 0.48 * (wA * sin(angA) * hA.x + wB * sin(angB) * hB.x);
      dY  += -TAU * (wA * sin(angA) * hA.y + wB * sin(angB) * hB.y);
    }
  } else {
    float arcBias = 0.65 + 0.45 * cos(theta - 0.8);
    val = uFourierDC.z * arcBias;
    for (int k = 0; k < 12; k++) {
      vec4 h = uBreachF[k];
      float ang = TAU * (h.x * uRad + h.y * vH) + h.w - (h.x * 0.35 + h.y * 0.85) * age;
      val += h.z * cos(ang) * arcBias;
      dR  += -TAU * 0.48 * h.z * sin(ang) * h.x * arcBias;
      dY  += -TAU * h.z * sin(ang) * h.y * arcBias;
    }
  }

  float shellBoost = exp(-pow((rNorm - (0.34 + 0.36 * yNorm)) / 0.24, 2.0)) * (0.12 + 0.04 * min(energy, 3.0));
  float jetBoost = clamp(energy * 0.14, 0.08, 0.36);
  float centerJet = (isPlunge > 0.5)
    ? exp(-rNorm * rNorm * 22.0) * sin(clamp(age * 2.1 - 0.22, 0.0, 1.0) * 3.14159) * jetBoost
    : 0.0;

  float lace3D = sin(rNorm * 32.0 + theta * 11.0 - tFlow * 2.6) * cos(yNorm * 34.0 - theta * 9.0 + tFlow * 1.9);
  val += shellBoost + centerJet + lace3D * (0.042 + age * 0.045);

  float radFade = smoothstep(1.0, 0.78, rNorm);
  float topFade = smoothstep(1.0, 0.80, yNorm) * smoothstep(0.0, 0.04, yNorm);
  localGrad = vec3(dR, dY, dR * azDeriv * 0.35);
  return val * radFade * topFade;
}

vec4 compositeFourierSplashes(vec3 ro, vec3 rd, float maxSceneT, float mirrorPass) {
  vec3 accCol = vec3(0.0);
  float accAlpha = 0.0;
  int steps = (mirrorPass > 0.5) ? 5 : 9;

  for (int i = 0; i < 4; i++) {
    vec4 ev = uSplashEvents[i];
    float energy = abs(ev.w);
    if (energy < 0.05) continue;

    float age = uTime - ev.z;
    float dur = 0.72 + energy * 0.48;
    if (age < 0.0 || age > dur) continue;

    float tNorm = clamp(age / dur, 0.0, 1.0);
    float riseArc = max(0.08, sin(pow(tNorm, 0.58) * 3.14159265));
    float R_max = (0.82 + energy * 1.55) * (0.45 + 0.78 * tNorm);
    float H_max = (0.62 + energy * 1.85) * riseArc;

    vec2 oc = ro.xz - ev.xy;
    float a = dot(rd.xz, rd.xz);
    float b = dot(oc, rd.xz);
    float c = dot(oc, oc) - R_max * R_max;
    float disc = b * b - a * c;
    if (disc <= 0.0) continue;

    float sDisc = sqrt(disc);
    float t0 = (-b - sDisc) / max(a, 1e-5);
    float t1 = (-b + sDisc) / max(a, 1e-5);

    float yMin = (mirrorPass > 0.5) ? -H_max : 0.0;
    float yMax = (mirrorPass > 0.5) ? 0.0 : H_max;
    if (abs(rd.y) > 1e-4) {
      float ty0 = (yMin - ro.y) / rd.y;
      float ty1 = (yMax - ro.y) / rd.y;
      t0 = max(t0, min(ty0, ty1));
      t1 = min(t1, max(ty0, ty1));
    } else if (ro.y < yMin || ro.y > yMax) {
      continue;
    }

    t0 = max(t0, 0.15);
    t1 = min(t1, maxSceneT);
    if (t1 <= t0) continue;

    float isPlunge = ev.w < 0.0 ? 1.0 : 0.0;
    float morphCrown = smoothstep(0.10, 0.58, tNorm);
    float timeFade = smoothstep(0.0, 0.06, tNorm) * (1.0 - smoothstep(0.68, 1.0, tNorm));
    float thresh = mix(0.15, 0.33, pow(tNorm, 1.15));

    float stepSize = (t1 - t0) / float(steps);
    for (int s = 0; s < 9; s++) {
      if (s >= steps || accAlpha > 0.90) break;
      float tCurr = t0 + (float(s) + 0.5) * stepSize;
      vec3 P = ro + rd * tCurr;

      vec2 relXZ = P.xz - ev.xy;
      float rDist = length(relXZ);
      float rNorm = rDist / R_max;
      float localY = (mirrorPass > 0.5) ? -P.y : P.y;
      float yNorm = localY / max(H_max, 0.05);
      if (rNorm >= 1.0 || yNorm <= 0.0 || yNorm >= 1.0) continue;

      float theta = atan(relXZ.y, relXZ.x + 1e-5);
      if (mirrorPass > 0.5) theta += sin(localY * 4.5 + uTime * 4.0) * 0.08;

      vec3 lGrad = vec3(0.0);
      float density = evalFourier3DVolume(rNorm, theta, yNorm, age, isPlunge, morphCrown, energy, lGrad);
      float mask = smoothstep(thresh, thresh + 0.12, density);
      if (mask < 0.02) continue;

      vec2 radDir = relXZ / max(rDist, 0.001);
      vec2 tanDir = vec2(-radDir.y, radDir.x);
      vec3 N = normalize(vec3(
        -radDir.x * lGrad.x - tanDir.x * lGrad.z,
        (mirrorPass > 0.5 ? lGrad.y : -lGrad.y),
        -radDir.y * lGrad.x - tanDir.y * lGrad.z
      ) + vec3(radDir.x * 0.35, 0.25, radDir.y * 0.35));
      if (dot(N, -rd) < 0.0) N = -N;

      vec3 V = -rd;
      vec3 R = reflect(-V, N);
      R.y = max(R.y, 0.01);
      // 1-tap lookup into live Sky Dome instead of running sampleSky() inside raymarch loop!
      vec3 envRefl = sampleSkyMap(uSkyTex, R);

      vec2 oUv = (P.xz - uFishPos.xz) / uWaveWorldSize + 0.5;
      float oRad = length(oUv - vec2(0.5));
      vec3 oilTint = (oRad < 0.48)
        ? texture(uOilTex, oUv).rgb * smoothstep(0.48, 0.20, oRad) * uOilStrength * 0.45
        : vec3(0.0);

      float fresnel = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.1);
      vec3 L = normalize(vec3(0.32, 0.88, 0.34));
      float spec = pow(max(dot(reflect(-L, N), V), 0.0), 42.0);
      float rim = smoothstep(thresh, thresh + 0.06, density) * (1.0 - smoothstep(thresh + 0.06, thresh + 0.16, density));

      vec3 glassBody = mix(
        vec3(0.03, 0.09, 0.16) + oilTint,
        envRefl * 1.25 + vec3(0.42, 0.72, 0.86) * 0.40 + oilTint,
        clamp(fresnel * 0.75 + rim * 0.65, 0.0, 1.0)
      ) + vec3(0.88, 0.96, 1.0) * (spec * 0.82 + rim * 0.32);

      float sliceAlpha = mask * (0.20 + 0.34 * fresnel + 0.26 * rim + 0.16 * spec) * timeFade;
      if (mirrorPass > 0.5) {
        sliceAlpha *= 0.45 * exp(-localY * 0.20);
        glassBody *= vec3(0.75, 0.88, 1.0);
      }

      accCol += glassBody * sliceAlpha * (1.0 - accAlpha);
      accAlpha = clamp(accAlpha + sliceAlpha * (1.0 - accAlpha), 0.0, 0.92);
    }
  }
  return vec4(accCol, accAlpha);
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 screen = vec2(ndc.x * aspect, ndc.y);
  vec3 rd = normalize(uCamForward + uCamRight * (screen.x * uFov) + uCamUp * (screen.y * uFov));

  vec3 col = vec3(0.0);
  gl_FragDepth = 1.0;
  float maxSplashT = 200.0;
  vec4 volCloud = texture(uVolTex, vUv);

  if (rd.y >= 0.0) {
    col = sampleSkyMap(uSkyTex, rd);
    col = col * (1.0 - volCloud.a) + volCloud.rgb;
  } else {
    float t = min(uCamPos.y / max(-rd.y, 0.0005), 1600.0);
    maxSplashT = t + 0.5;
    vec2 hitXZ = uCamPos.xz + rd.xz * t;

    float pdeEnergy = 0.0;
    vec3 N = getWaterNormalSinglePass(hitXZ, t, pdeEnergy);

    vec3 R = reflect(rd, N);
    R.y = max(R.y, 0.0002);
    vec3 reflectedSky = sampleSkyMap(uSkyTex, R);
    reflectedSky = reflectedSky * (1.0 - volCloud.a) + volCloud.rgb;

    float NoV = clamp(dot(N, -rd), 0.0, 1.0);
    float fresnel = mix(0.84, 1.0, pow(1.0 - NoV, 2.3));
    vec3 deepVoid = vec3(0.002, 0.005, 0.014);

    float slopeTilt = clamp(1.0 - N.y, 0.0, 1.0);
    vec3 waveContour = vec3(0.05, 0.14, 0.20) * smoothstep(0.008, 0.22, slopeTilt) * (0.45 + pdeEnergy * 0.90) * exp(-t * 0.008);

    vec3 oil = vec3(0.0);
    if (uOilStrength > 0.01) {
      float oilFlow = sin(hitXZ.x * 0.11 + uTime * 0.28 + cos(hitXZ.y * 0.09 - uTime * 0.22) * 1.8) * 0.5 + 0.5;
      vec3 globalOil = mix(vec3(0.012, 0.045, 0.058), vec3(0.042, 0.022, 0.064), oilFlow)
                     * smoothstep(0.006, 0.18, slopeTilt) * exp(-t * 0.009) * uOilStrength * 0.65;
      oil = globalOil;
      vec2 oUv = (hitXZ - uFishPos.xz) / uWaveWorldSize + 0.5;
      float oRad = length(oUv - vec2(0.5));
      if (oRad < 0.46) {
        float oMask = smoothstep(0.46, 0.18, oRad);
        oil += texture(uOilTex, oUv).rgb * oMask * uOilStrength * 0.42;
      }
    }

    col = mix(deepVoid, reflectedSky, fresnel) + waveContour + oil;

    float seamBlend = exp(-abs(rd.y) * 44.0);
    vec3 horizonSky = sampleSkyMap(uSkyTex, vec3(rd.x, 0.0005, rd.z));
    col = mix(col, horizonSky, seamBlend * 0.88);

    if (uActiveSplashes > 0) {
      vec4 splashRefl = compositeFourierSplashes(uCamPos, rd, 200.0, 1.0);
      col = col * (1.0 - splashRefl.a) + splashRefl.rgb;
    }
  }

  if (uActiveSplashes > 0) {
    vec4 splashAbove = compositeFourierSplashes(uCamPos, rd, maxSplashT, 0.0);
    col = col * (1.0 - splashAbove.a) + splashAbove.rgb;
  }

  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
