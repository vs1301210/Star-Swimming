#version 330 core

in vec3 vWorldPos;
in vec3 vWorldNormal;
in vec3 vLocalRestPos;
in vec2 vUv;
in float vMouthOpen;
in float vWingFlex;

uniform sampler2D uPngSkin;
uniform vec3 uCamPos;
uniform float uTime;
uniform int uSkinMode;      // 0 = Vector SDF + Hex Scales, 1 = Classic PNG 512x512, 2 = Hex Grid Inspection Overlay
uniform float uHexDensity;  // e.g. 52.0 (Fine), 30.0 (Medium), 18.0 (Macro)

out vec4 fragColor;

// ============================================================================
// INFINITE-RESOLUTION VECTOR SDF + HEXAGONAL "BESTAGON" MICRO-SCALE SHADER
// Zero pixels at ANY zoom level (100x close-up stays razor smooth!)
// ============================================================================

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

// Smooth signed distance to a rounded line segment (capsule)
float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return length(pa - ba * h);
}

// Smooth signed distance to an ellipse (analytical, zero pixelation)
float sdEllipseApprox(vec2 p, vec2 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-6);
}

// ============================================================================
// ANALYTICAL HEXAGONAL TESSELLATION (Beehive / Goldberg micro-scales!)
// Returns:
//   xy = local coordinates inside the nearest hexagon cell
//   z  = exact Euclidean distance to the hexagon border (0 at border, 0.5 at center)
//   w  = unique cell ID hash in [0..1]
// ============================================================================
vec4 hexGrid(vec2 p, out vec2 cellId) {
  const vec2 s = vec2(1.0, 1.7320508);
  vec2 hC = floor(vec2(p.x, p.y / 1.7320508));
  vec2 a = mod(p, s) - s * 0.5;
  vec2 b = mod(p - s * 0.5, s) - s * 0.5;

  vec2 gv = (dot(a, a) < dot(b, b)) ? a : b;
  cellId = p - gv;

  // Exact flat-top hexagon SDF distance from center to border
  vec2 ap = abs(gv);
  float hexRadius = max(dot(ap, normalize(s)), ap.x);
  float edgeDist = 0.5 - hexRadius;
  float idHash = hash21(floor(cellId * 10.0 + 0.5));
  return vec4(gv.x, gv.y, edgeDist, idHash);
}

// Evaluate infinite-resolution Vector SDF + Hexagonal Manta Ray Skin
void evalVectorMantaSkin(
  vec2 uv,
  out vec3 albedo,
  out vec3 emissive,
  out vec2 microBump,
  out float roughness,
  out float hexEdgeMask
) {
  // Dedicated Glossy Obsidian Lateral Eyes (v < -0.60)
  if (uv.y < -0.60) {
    albedo = vec3(0.006, 0.010, 0.020);
    emissive = vec3(0.0);
    microBump = vec2(0.0);
    roughness = 0.08;
    hexEdgeMask = 0.0;
    return;
  }

  // Dedicated Broad Spoon-Shaped Cephalic Fin Lobes (v in [-0.50 .. -0.02]):
  // 100% seamless gradient from dark dorsal indigo outer shell (uv.x -> 1) to bright pearlescent white inner scoop (uv.x -> 0)!
  if (uv.y < -0.02) {
    float outerBand = smoothstep(0.36, 0.64, uv.x);
    vec3 innerPearl = vec3(0.66, 0.72, 0.78);
    vec3 outerIndigo = vec3(0.016, 0.028, 0.064);
    vec3 baseLobe = mix(innerPearl, outerIndigo, outerBand);
    // Subtle dark edge trim along very rim of scoop (authentic Photo 6 detail!)
    float tTip = clamp((-uv.y - 0.10) / 0.30, 0.0, 1.0);
    baseLobe = mix(baseLobe, vec3(0.022, 0.036, 0.075), smoothstep(0.86, 1.0, tTip) * 0.35);
    vec2 hexSpaceL = vLocalRestPos.xz * (uHexDensity * 0.42);
    vec2 cidL = vec2(0.0);
    vec4 hxL = hexGrid(hexSpaceL, cidL);
    float aaL = max(fwidth(hxL.z), 0.003);
    float mfL = 1.0 - smoothstep(0.18, 0.46, aaL * 2.5);
    hexEdgeMask = (1.0 - smoothstep(0.032, 0.032 + aaL * 2.0, hxL.z)) * mfL;
    albedo = baseLobe * (1.0 - hexEdgeMask * 0.08 * outerBand);
    emissive = vec3(0.0);
    microBump = hxL.xy * (0.65 * mfL * outerBand);
    roughness = mix(0.28, 0.22, outerBand);
    return;
  }

  // Dedicated watertight filter-feeding mouth cavity (Fotos 5 & 7: bright pearlescent inner rim +
  // deep dark cavern with 5 curved analytical SDF gill-raker filter arches converging to center!)
  if (uv.y > 0.4905 && uv.y < 0.4995) {
    float f = clamp((uv.y - 0.4920) / 0.0060, 0.0, 1.0); // 0 = upper lip, 0.5 = deep throat, 1 = lower lip
    float throatDepth = sin(f * 3.14159265);              // 0 at lips -> 1 at deepest center
    float uSymM = abs(uv.x - 0.5) * 2.0;                  // 0 center -> 1 outer cheek
    float insideOpen = 1.0 - smoothstep(0.56, 0.80, uSymM);

    // Outer fleshy white-blue lip rim -> deep cool-slate marine pharynx
    vec3 outerLip   = vec3(0.42, 0.50, 0.60);
    vec3 innerWall  = vec3(0.14, 0.21, 0.30);
    vec3 deepAbyss  = vec3(0.010, 0.018, 0.036);
    vec3 baseM = mix(outerLip, innerWall, smoothstep(0.05, 0.42, throatDepth));
    baseM = mix(baseM, deepAbyss, smoothstep(0.42, 0.96, throatDepth) * insideOpen);

    // 5 curved V-shaped gill-raker arches inside the deep cavern (exact Photo 5 & Photo 7 anatomy!)
    float archMask = 0.0;
    vec2 mp = vec2(uSymM, abs(f - 0.50) * 2.0); // mp.x in [0..1], mp.y = distance from deep center
    for (int g = 0; g < 5; g++) {
      float gf = float(g);
      float yArch = 0.14 + gf * 0.145;
      // Gently curved filter-arch bar radiating outward from central ridge
      float dArch = sdSegment(mp, vec2(0.05, yArch), vec2(0.56 - gf * 0.04, yArch + 0.08));
      float bar = 1.0 - smoothstep(0.022, 0.036, dArch);
      archMask = max(archMask, bar);
    }
    // Deep dark slits BETWEEN pale cartilage gill arches!
    float deepMask = smoothstep(0.35, 0.82, throatDepth) * insideOpen;
    vec3 archCol = vec3(0.30, 0.38, 0.48) * (0.45 + 0.55 * vMouthOpen);
    albedo = mix(baseM, archCol, archMask * deepMask * 0.72);
    // Keep outer cheek corners seamlessly dark indigo like dorsal rim
    albedo = mix(vec3(0.020, 0.034, 0.068), albedo, insideOpen);
    emissive = vec3(0.0);
    microBump = vec2(0.0);
    roughness = 0.62;
    hexEdgeMask = 0.0;
    return;
  }

  bool isVentral = uv.y >= 0.4995;
  float s = clamp((isVentral ? (uv.y - 0.500) : uv.y) / 0.490, 0.0, 1.0);
  float uSym = abs(uv.x - 0.5) * 2.0; // 0 at spine -> 1 at wingtip
  vec2 symP = vec2(uSym, s);          // symmetric dorsal/ventral coordinates

  // ZERO-STRETCH 3D PHYSICAL SURFACE HEXAGONS (uses rest-pose XZ in world meters so EVERY hexagon is 100% equilateral!)
  vec2 hexSpace = vLocalRestPos.xz * (uHexDensity * 0.42);
  vec2 cellId = vec2(0.0);
  vec4 hx = hexGrid(hexSpace, cellId);
  float edgeDist = hx.z;
  float cellRand = hx.w;

  // Screen-space anti-aliased analytical border width (zero shimmering / moire at distance, razor crisp at 100x zoom!)
  float aa = max(fwidth(edgeDist), 0.003);
  float moireFade = 1.0 - smoothstep(0.18, 0.46, aa * 2.5);
  hexEdgeMask = (1.0 - smoothstep(0.032, 0.032 + aa * 2.0, edgeDist)) * moireFade;

  // Smooth domed micro-normal per hexagonal dermal scale (gives living iridescent glint!)
  float dome = smoothstep(0.0, 0.42, edgeDist);
  microBump = hx.xy * (1.20 * dome * moireFade) + (vec2(cellRand, fract(cellRand * 17.3)) - 0.5) * 0.16 * moireFade;

  emissive = vec3(0.0);
  roughness = 0.28;

  if (!isVentral) {
    // ================= DORSAL SIDE (Authentic Mobula birostris — Fotos 3, 4, 5 & 8!) =================
    vec3 spineCol   = vec3(0.014, 0.024, 0.056);
    vec3 wingMid    = vec3(0.028, 0.052, 0.112);
    vec3 wingTip    = vec3(0.016, 0.030, 0.068);
    vec3 baseCol = mix(spineCol, wingMid, smoothstep(0.10, 0.58, uSym));
    baseCol = mix(baseCol, wingTip, smoothstep(0.68, 0.96, uSym));
    baseCol = mix(baseCol, vec3(0.008, 0.015, 0.034), smoothstep(0.58, 0.92, s)); // whip tail

    // Authentic Mobula birostris "T-Chevron" triangular shoulder patches (Fotos 3, 4, 5 & 8!):
    // Broad at anterior shoulder, sweeping inward & tapering back, leaving a crisp dark V on the nape!
    float dArmTop  = sdSegment(symP, vec2(0.14, 0.125), vec2(0.46, 0.165));
    float dArmDiag = sdSegment(symP, vec2(0.36, 0.175), vec2(0.13, 0.305));
    float dChev = min(dArmTop - 0.042, dArmDiag - 0.036);
    // Smooth organic blend between shoulder bar and sweeping inner triangle
    float k = 0.045;
    float h = clamp(0.5 + 0.5 * ((dArmDiag - 0.036) - (dArmTop - 0.042)) / k, 0.0, 1.0);
    float dChevron = mix(dArmDiag - 0.036, dArmTop - 0.042, h) - k * h * (1.0 - h);
    // Keep clean dark midnight-indigo center stripe down spine (uSym < 0.075)
    float centerSplit = smoothstep(0.055, 0.125, uSym);
    float chevMask = (1.0 - smoothstep(-0.014, 0.032, dChevron)) * centerSplit * (1.0 - smoothstep(0.34, 0.42, s));
    float chevCore = (1.0 - smoothstep(-0.045, 0.008, dChevron)) * centerSplit;

    vec3 chevCol = mix(vec3(0.30, 0.46, 0.62), vec3(0.64, 0.78, 0.88), chevCore);
    baseCol = mix(baseCol, chevCol, chevMask * 0.86);

    // Authentic subtle pale silver-grey sweep near the falcate wingtips (Fotos 3, 4 & 5!)
    float dTipGlow = sdSegment(symP, vec2(0.72, 0.36), vec2(0.96, 0.34));
    float tipPale = (1.0 - smoothstep(0.02, 0.11, dTipGlow)) * smoothstep(0.64, 0.88, uSym);
    baseCol = mix(baseCol, vec3(0.38, 0.50, 0.62), tipPale * 0.55);

    // Subtle lower-back V-flank highlights (visible in Photo 8!)
    float dRearV = sdSegment(symP, vec2(0.16, 0.42), vec2(0.06, 0.53));
    float rearHighlight = 1.0 - smoothstep(0.012, 0.055, dRearV);
    baseCol = mix(baseCol, vec3(0.16, 0.28, 0.42), rearHighlight * 0.45);

    // Sleek Star-Swimming bioluminescent cyan contour ribbon tracing the swept falcate wings (pure SDF!)
    float dArc1 = sdSegment(symP, vec2(0.20, 0.16), vec2(0.56, 0.26));
    float dArc2 = sdSegment(symP, vec2(0.56, 0.26), vec2(0.90, 0.34));
    float dRibbon = min(dArc1, dArc2);
    float ribbonLine = 1.0 - smoothstep(0.0035, 0.013, dRibbon);
    float ribbonHalo = exp(-dRibbon * 30.0) * 0.28;

    // Subtle organic dorsal bioluminescent spots along mid-wing (pure analytical circles!)
    float spots = 0.0;
    vec2 spCenters[5] = vec2[5](
      vec2(0.36, 0.34), vec2(0.49, 0.37), vec2(0.62, 0.39), vec2(0.44, 0.43), vec2(0.28, 0.42)
    );
    float spRads[5] = float[5](0.020, 0.017, 0.015, 0.013, 0.016);
    for (int i = 0; i < 5; i++) {
      float ds = length(symP - spCenters[i]) - spRads[i];
      spots = max(spots, 1.0 - smoothstep(-0.004, 0.007, ds));
    }

    // Subtle hexagonal dermal denticle tinting (velvety organic look, never noisy!)
    float scaleStrength = (1.0 - smoothstep(0.60, 0.90, s)) * (0.45 + 0.55 * dome);
    vec3 hexTint = mix(vec3(0.84, 0.92, 1.04), vec3(1.10, 1.05, 0.96), cellRand);
    albedo = baseCol * mix(vec3(1.0), hexTint, 0.16 * scaleStrength);
    // Subtle dark groove between hexagonal scales
    albedo *= 1.0 - hexEdgeMask * 0.14 * scaleStrength;

    // Soft bioluminescent pulse on dorsal markings & faint cyan edge shimmer
    float pulse = 0.78 + 0.22 * sin(uTime * 1.4 - uSym * 2.5);
    vec3 bioCyan = vec3(0.10, 0.78, 0.96);
    vec3 bioIce  = vec3(0.52, 0.88, 1.00);
    albedo = mix(albedo, bioIce * 0.75, spots * 0.55);
    emissive = bioCyan * (ribbonLine * 0.68 + ribbonHalo * 0.40 + spots * 0.50) * pulse;
    emissive += vec3(0.08, 0.30, 0.48) * chevCore * 0.12;
    roughness = mix(0.28, 0.18, chevMask * 0.5 + dome * 0.3);
  } else {
    // ================= VENTRAL SIDE (Pearlescent Silver Belly + 5 Razor-Sharp SDF Gill Slits + Mouth!) =================
    vec3 bellyCenter = vec3(0.62, 0.68, 0.74);
    vec3 bellyEdge   = vec3(0.14, 0.20, 0.30);
    vec3 marginDark  = vec3(0.035, 0.055, 0.105);

    // Pearlescent white-silver belly transitioning smoothly to charcoal trailing margin
    float marginMask = smoothstep(0.52, 0.95, uSym) * smoothstep(0.18, 0.55, s);
    vec3 baseCol = mix(bellyCenter, bellyEdge, smoothstep(0.45, 0.92, uSym) * 0.55);
    baseCol = mix(baseCol, marginDark, marginMask * 0.82);
    baseCol = mix(baseCol, vec3(0.04, 0.06, 0.11), smoothstep(0.60, 0.88, s));

    // Characteristic subtle recessed shadow along ventral front lower lip (s < 0.055, uSym < 0.44)
    float dMouth = sdEllipseApprox(symP - vec2(0.0, 0.008), vec2(0.36, 0.038));
    float mouthMask = 1.0 - smoothstep(-0.012, 0.024, dMouth);
    float mouthDeep = 1.0 - smoothstep(-0.030, 0.004, dMouth);
    vec3 mouthCol = mix(vec3(0.065, 0.088, 0.135), vec3(0.016, 0.024, 0.048), mouthDeep);
    baseCol = mix(baseCol, mouthCol, mouthMask * 0.85);

    // 5 RAZOR-SHARP ANALYTICAL SDF GILL SLITS PER SIDE (10 gills total — ZERO pixels at 100x zoom!)
    float gillGroove = 0.0;
    float gillRim = 0.0;
    for (int g = 0; g < 5; g++) {
      float gf = float(g);
      float y0 = 0.145 + gf * 0.048;
      float xInner = 0.105 + gf * 0.006;
      float xOuter = 0.275 - gf * 0.018;
      vec2 a = vec2(xInner, y0);
      vec2 b = vec2(xOuter, y0 + 0.014);
      float dg = sdSegment(symP, a, b);
      float gWidth = mix(0.0085, 0.0060, gf / 4.0);
      float aaG = max(fwidth(dg), 0.0012);
      float slit = 1.0 - smoothstep(gWidth - aaG, gWidth + aaG * 1.6, dg);
      float lip  = smoothstep(gWidth, gWidth + 0.007, dg) * (1.0 - smoothstep(gWidth + 0.007, gWidth + 0.016, dg));
      gillGroove = max(gillGroove, slit);
      gillRim = max(gillRim, lip);
    }
    baseCol = mix(baseCol, vec3(0.028, 0.040, 0.070), gillGroove * 0.92);
    baseCol += vec3(0.07, 0.09, 0.12) * gillRim * 0.65;
    // Slight normal crease inside the 5 gill slits
    microBump.y += gillGroove * 1.1;

    // Characteristic unique ventral belly fingerprint spots (below the 5 gill rows, pure SDF!)
    float bSpots = 0.0;
    vec2 bsP[4] = vec2[4](vec2(0.08, 0.41), vec2(0.17, 0.45), vec2(0.11, 0.50), vec2(0.24, 0.42));
    float bsR[4] = float[4](0.020, 0.015, 0.016, 0.012);
    for (int i = 0; i < 4; i++) {
      float d = length(symP - bsP[i]) - bsR[i];
      bSpots = max(bSpots, 1.0 - smoothstep(-0.004, 0.006, d));
    }
    baseCol = mix(baseCol, vec3(0.18, 0.23, 0.31), bSpots * 0.68);

    // Finer pearlescent hexagonal skin texture on belly
    float vScale = (1.0 - mouthMask) * (1.0 - gillGroove) * 0.35;
    albedo = baseCol * (1.0 - hexEdgeMask * 0.06 * vScale);
    albedo *= mix(vec3(0.97, 0.99, 1.02), vec3(1.03, 1.00, 0.97), cellRand * vScale);
    roughness = mix(0.32, 0.55, mouthMask);
  }
}

void main() {
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(uCamPos - vWorldPos);

  vec3 albedo = vec3(0.0);
  vec3 emissive = vec3(0.0);
  vec2 microBump = vec2(0.0);
  float roughness = 0.30;
  float hexEdgeMask = 0.0;

  bool isMouthInterior = (vUv.y > 0.4905 && vUv.y < 0.4995);

  if (uSkinMode == 1) {
    // Classic 512x512 PNG Skin for side-by-side / live A-B comparison
    vec2 pngUv = vUv;
    if (vUv.y < -0.60) {
      albedo = vec3(0.01, 0.015, 0.03);
    } else if (vUv.y < -0.02) {
      pngUv = vec2(vUv.x > 0.5 ? 0.08 : 0.50, vUv.x > 0.5 ? 0.05 : 0.72);
      vec4 png = texture(uPngSkin, pngUv);
      albedo = pow(png.rgb, vec3(2.15));
    } else {
      vec4 png = texture(uPngSkin, clamp(pngUv, vec2(0.0), vec2(1.0)));
      if (png.a < 0.08) discard;
      albedo = pow(png.rgb, vec3(2.15));
      float cyanMask = clamp((png.g + png.b) - png.r * 1.7, 0.0, 1.0);
      emissive = vec3(0.08, 0.72, 0.92) * cyanMask * 0.45;
    }
  } else {
    evalVectorMantaSkin(vUv, albedo, emissive, microBump, roughness, hexEdgeMask);
    if (!isMouthInterior) {
      // 100% CONTINUOUS Gram-Schmidt tangent frame with safe singularity guard at N = (0,0,+-1)
      // (ZERO threshold flip on flexing wings -> eliminates water-like reflection seam!)
      vec3 refAxis = vec3(0.0, 0.0, 1.0);
      vec3 proj = refAxis - N * dot(refAxis, N);
      if (dot(proj, proj) < 1e-4) {
        proj = vec3(1.0, 0.0, 0.0) - N * N.x;
      }
      vec3 T = normalize(cross(proj, N));
      vec3 B = normalize(cross(N, T));
      N = normalize(N + (T * microBump.x + B * microBump.y) * 0.065);
    }
  }

  // Soft, velvety deep-ocean 3-point lighting (organic marine skin sheen, never harsh water-like glare!)
  vec3 Lkey  = normalize(vec3(0.32, 0.88, 0.36));
  vec3 Lfill = normalize(vec3(-0.58, -0.62, 0.48));
  vec3 Lrim  = normalize(vec3(-0.18, 0.42, -0.88));

  float ndlKey  = max(dot(N, Lkey), 0.0);
  float ndlFill = max(dot(N, Lfill), 0.0);
  float ndlRim  = max(dot(N, Lrim), 0.0);
  float NoV     = clamp(dot(N, V), 0.0, 1.0);
  float fresnel = pow(1.0 - NoV, 3.0);

  // Broad, silky dermal specular (eliminates sharp caustic-like wing reflection band!)
  float specExp = mix(28.0, 12.0, roughness);
  float specKey = pow(max(dot(reflect(-Lkey, N), V), 0.0), specExp);
  float specRim = pow(max(dot(reflect(-Lrim, N), V), 0.0), 18.0);

  // Occlude outer ocean rim/spec inside the deep dark filter-feeding mouth cavity & glossy dark eyes!
  bool isEyeFrag = (vUv.y < -0.60);
  float cavityOcc = isMouthInterior ? 0.08 : (isEyeFrag ? 0.16 : 1.0);

  vec3 ambient = albedo * vec3(0.28, 0.38, 0.52);
  vec3 keyLit  = albedo * vec3(0.95, 1.02, 1.12) * ndlKey * 0.92;
  vec3 fillLit = albedo * vec3(0.24, 0.58, 0.74) * ndlFill * 0.56;
  vec3 rimGlow = vec3(0.22, 0.68, 0.92) * (fresnel * 0.42 + ndlRim * fresnel * 0.24) * cavityOcc;
  vec3 specCol = vec3(0.78, 0.90, 0.98) * (specKey * 0.24 + specRim * 0.12) * cavityOcc;

  vec3 col = ambient + keyLit + fillLit + rimGlow + specCol + emissive;

  // Mode 2: Hexagonal Lattice Inspection Overlay (highlights the exact Bestagon tiling cleanly!)
  if (uSkinMode == 2) {
    vec3 goldHex = vec3(0.94, 0.78, 0.38);
    col = mix(col, goldHex, hexEdgeMask * 0.82);
  }

  // ACES filmic tone-mapping + gamma
  col = (col * (2.51 * col + 0.02)) / (col * (2.43 * col + 0.59) + 0.14);
  fragColor = vec4(pow(max(col, 0.0), vec3(1.0 / 2.15)), 1.0);
}
