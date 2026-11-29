// Star Swimming v8.0 — Optimized Hybrid Pipeline (60 FPS Target for Integrated/Celeron GPUs)
// - Pass 1: 256x256 GPU 2D Shallow-Water Wave PDE (auto-hibernates after 5.5s calm/deep!)
// - Pass 2: 256x256 MilkDrop Oil-Paint Feedback (auto-hibernates with PDE!)
// - Pass 2B: 1024x512 Live Hybrid MilkDrop Equirectangular Sky Dome (1-tap reflections everywhere!)
// - Pass 2C: Half-Res (0.5x) / Full-Res (1.0x) Volumetric Clouds & God-Rays (live toggle via R!)
// - Pass 3A / 3B: Separate Surface vs Underwater World Shaders (6s Domain Hysteresis Hibernation!)
// - Pass 4: Abyssal Garden + Bio-Fourier 3D Mantas (13-col) & Moon Jellyfish (skipped when above water!)
// - Pass 5: Articulated Crystal Flying Fish (1-tap uSkyTex reflection — zero sky shader duplication!)
// - Pass 6: Ballistic Water Droplets & Underwater Bubbles
import {
  FULLSCREEN_VERT,
  WAVE_SIM_FRAG,
  OIL_WARP_FRAG,
  SKY_DOME_FRAG,
  VOLUMETRIC_HALF_FRAG,
  WORLD_SURFACE_FRAG,
  WORLD_UNDERWATER_FRAG,
  SKIN_FISH_VERT,
  SKIN_FISH_FRAG,
  KELP_VERT,
  KELP_FRAG,
  LIFE_VERT,
  LIFE_FRAG,
  PARTICLE_VERT,
  PARTICLE_FRAG
} from "./shaders.js?v=26";
import { FlyingFishController } from "./fish.js?v=17";
import {
  ArticulatedFishRig,
  buildKelpForest,
  buildAbyssalWildlife
} from "./fish_rig.js?v=22";
import { CosmicAudio } from "./audio.js?v=17";

function mat4Perspective(out, fovY, aspect, near, far) {
  const f = 1.0 / Math.tan(fovY * 0.5);
  const nf = 1.0 / (near - far);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = (far + near) * nf;
  out[11] = -1;
  out[14] = 2 * far * near * nf;
  return out;
}

function mat4LookAt(out, eye, target, up, basisOut) {
  let fx = target[0] - eye[0];
  let fy = target[1] - eye[1];
  let fz = target[2] - eye[2];
  let fl = Math.hypot(fx, fy, fz) || 1;
  fx /= fl; fy /= fl; fz /= fl;

  let rx = fy * up[2] - fz * up[1];
  let ry = fz * up[0] - fx * up[2];
  let rz = fx * up[1] - fy * up[0];
  let rl = Math.hypot(rx, ry, rz) || 1;
  rx /= rl; ry /= rl; rz /= rl;

  const ux = ry * fz - rz * fy;
  const uy = rz * fx - rx * fz;
  const uz = rx * fy - ry * fx;

  basisOut.forward[0] = fx; basisOut.forward[1] = fy; basisOut.forward[2] = fz;
  basisOut.right[0] = rx;   basisOut.right[1] = ry;   basisOut.right[2] = rz;
  basisOut.up[0] = ux;      basisOut.up[1] = uy;      basisOut.up[2] = uz;

  out[0] = rx; out[1] = ux; out[2] = -fx; out[3] = 0;
  out[4] = ry; out[5] = uy; out[6] = -fy; out[7] = 0;
  out[8] = rz; out[9] = uz; out[10] = -fz; out[11] = 0;
  out[12] = -(rx * eye[0] + ry * eye[1] + rz * eye[2]);
  out[13] = -(ux * eye[0] + uy * eye[1] + uz * eye[2]);
  out[14] = (fx * eye[0] + fy * eye[1] + fz * eye[2]);
  out[15] = 1;
  return out;
}

function mat4Multiply(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const err = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error("Shader compile error: " + err);
  }
  return s;
}

function createProgram(gl, vertSrc, fragSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    throw new Error("Program link error: " + gl.getProgramInfoLog(prog));
  }
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  return prog;
}

function createRenderTarget(gl, width, height, clearR, clearG, clearB, useFloat = false, repeatX = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (useFloat) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeatX ? gl.REPEAT : gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(clearR, clearG, clearB, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, width, height, useFloat, repeatX };
}

function destroyRenderTarget(gl, rt) {
  if (!rt) return;
  gl.deleteFramebuffer(rt.fbo);
  gl.deleteTexture(rt.tex);
}

function loadSmoothSkinTexture(gl, url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      resolve(tex);
    };
    img.onerror = reject;
    img.src = url;
  });
}

// Hardware-Aware Intelligent Resource Dispatcher (keeps FULL visual beauty on every GPU!)
function detectHardwareProfile(gl) {
  const dbg = gl.getExtension("WEBGL_debug_renderer_info");
  const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  const cores = navigator.hardwareConcurrency || 4;
  const rLow = (renderer || "").toLowerCase();

  const isDiscrete = /rtx|gtx|radeon rx|arc a\d/i.test(rLow);
  const isEntryIgpu = /uhd graphics 60|hd graphics|celeron|pentium|swiftshader|llvmpipe|basic render/i.test(rLow);

  if (isDiscrete) {
    return {
      name: "High-GPU",
      renderer,
      cores,
      skyW: 1024,
      skyH: 512,
      skyHzSurface: 60,
      skyHzUnder: 15,
      defaultVolScale: 0.5,
      maxRenderScale: 1.25
    };
  }
  if (isEntryIgpu) {
    return {
      name: "Eco-Smart (iGPU)",
      renderer,
      cores,
      skyW: 512,
      skyH: 256,
      skyHzSurface: 20,
      skyHzUnder: 6,
      defaultVolScale: 0.5,
      maxRenderScale: 1.0
    };
  }
  // Mid Integrated (Intel Iris Xe, AMD Vega/Radeon Integrated, Apple M-series)
  return {
    name: "Balanced (iGPU)",
    renderer,
    cores,
    skyW: 1024,
    skyH: 512,
    skyHzSurface: 30,
    skyHzUnder: 8,
    defaultVolScale: 0.5,
    maxRenderScale: 1.15
  };
}

async function startApp() {
  const tAppStart = performance.now();
  const canvas = document.getElementById("gl-canvas");
  const gl = canvas.getContext("webgl2", {
    antialias: true,
    alpha: false,
    depth: true,
    powerPreference: "high-performance"
  });

  if (!gl) {
    document.body.innerHTML =
      '<div style="padding:32px;color:#e4e6f1;font-family:sans-serif">WebGL2 não está disponível neste navegador.</div>';
    return;
  }

  const hwProfile = detectHardwareProfile(gl);
  const dispatcherEl = document.getElementById("dispatcher-readout");
  if (dispatcherEl) dispatcherEl.textContent = hwProfile.name;

  const [rigJson, fourierJson, mantaBioRig, jellyBioRig, fishSkinTex, gardenSkinTex, mantaBioSkinTex, jellyBioSkinTex] = await Promise.all([
    fetch("assets/fish_rig.json?v=16").then((r) => r.json()),
    fetch("/assets/fourier_splashes.json?v=16").then((r) => r.json()),
    fetch("assets/bio_rigs/active_manta_ray.json?v=22").then((r) => r.json()),
    fetch("assets/bio_rigs/active_jellyfish.json?v=18").then((r) => r.json()),
    loadSmoothSkinTexture(gl, "assets/fish_skin.png?v=16"),
    loadSmoothSkinTexture(gl, "assets/garden_skin.png?v=16"),
    loadSmoothSkinTexture(gl, "assets/skins/manta_bio_skin.png?v=21"),
    loadSmoothSkinTexture(gl, "assets/skins/moon_jelly_bio_skin.png?v=18")
  ]);

  const packFourier = (entry) => {
    const out = new Float32Array(24 * 4);
    for (let i = 0; i < 24; i++) {
      const t = entry.terms[i] || { kx: 0, ky: 0, amp: 0, phase: 0 };
      out[i * 4]     = t.kx;
      out[i * 4 + 1] = t.ky;
      out[i * 4 + 2] = t.amp;
      out[i * 4 + 3] = t.phase;
    }
    return out;
  };
  const plungeFourier = packFourier(fourierJson.twin_plunge);
  const crownFourier  = packFourier(fourierJson.crown_splash);
  const breachFourier = packFourier(fourierJson.curved_breach);
  const fourierDC = new Float32Array([
    fourierJson.twin_plunge.dc,
    fourierJson.crown_splash.dc,
    fourierJson.curved_breach.dc
  ]);

  const tCompileStart = performance.now();
  const progWave = createProgram(gl, FULLSCREEN_VERT, WAVE_SIM_FRAG);
  const progOil = createProgram(gl, FULLSCREEN_VERT, OIL_WARP_FRAG);
  const progSkyDome = createProgram(gl, FULLSCREEN_VERT, SKY_DOME_FRAG);
  const progVolHalf = createProgram(gl, FULLSCREEN_VERT, VOLUMETRIC_HALF_FRAG);
  const progSurface = createProgram(gl, FULLSCREEN_VERT, WORLD_SURFACE_FRAG);
  const progUnder = createProgram(gl, FULLSCREEN_VERT, WORLD_UNDERWATER_FRAG);
  const progSkinFish = createProgram(gl, SKIN_FISH_VERT, SKIN_FISH_FRAG);
  const progKelp = createProgram(gl, KELP_VERT, KELP_FRAG);
  const progLife = createProgram(gl, LIFE_VERT, LIFE_FRAG);
  const progParticles = createProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);
  const startupCompileMs = +(performance.now() - tCompileStart).toFixed(1);

  const emptyVao = gl.createVertexArray();

  const SIM_RES = 256;
  const WAVE_WORLD_SIZE = 96.0;
  const hasHalfFloat = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  const hasFloatLinear = Boolean(gl.getExtension("OES_texture_half_float_linear") || hasHalfFloat);
  const useHdrRt = hasHalfFloat && hasFloatLinear;

  let waveA = createRenderTarget(gl, SIM_RES, SIM_RES, 0.5, 0.5, 0.0, hasHalfFloat);
  let waveB = createRenderTarget(gl, SIM_RES, SIM_RES, 0.5, 0.5, 0.0, hasHalfFloat);
  let oilA = createRenderTarget(gl, SIM_RES, SIM_RES, 0.0, 0.0, 0.0, false);
  let oilB = createRenderTarget(gl, SIM_RES, SIM_RES, 0.0, 0.0, 0.0, false);
  // Live Hybrid MilkDrop Equirectangular Sky Dome (repeatX = true for zero seam!)
  let skyTarget = createRenderTarget(gl, hwProfile.skyW, hwProfile.skyH, 0.0, 0.0, 0.0, useHdrRt, true);
  let volTarget = null;

  const fishRig = new ArticulatedFishRig(gl, rigJson);
  const kelpForest = buildKelpForest(gl);
  const wildlife = buildAbyssalWildlife(gl, { mantaBioRig, jellyBioRig });

  const fish = new FlyingFishController();
  const particleVao = gl.createVertexArray();
  const particleVbo = gl.createBuffer();
  gl.bindVertexArray(particleVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, particleVbo);
  gl.bufferData(gl.ARRAY_BUFFER, fish.particleBuffer.byteLength, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 32, 16);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 3, gl.FLOAT, false, 32, 20);
  gl.bindVertexArray(null);

  const uWave = {
    wavePrev: gl.getUniformLocation(progWave, "uWavePrev"),
    texel: gl.getUniformLocation(progWave, "uTexel"),
    worldDelta: gl.getUniformLocation(progWave, "uWorldDelta"),
    fishHeight: gl.getUniformLocation(progWave, "uFishHeight"),
    fishSpeed: gl.getUniformLocation(progWave, "uFishSpeed"),
    splashImpulse: gl.getUniformLocation(progWave, "uSplashImpulse"),
    splashRadius: gl.getUniformLocation(progWave, "uSplashRadius"),
    time: gl.getUniformLocation(progWave, "uTime")
  };

  const uOil = {
    prevOil: gl.getUniformLocation(progOil, "uPrevOil"),
    waveTex: gl.getUniformLocation(progOil, "uWaveTex"),
    texel: gl.getUniformLocation(progOil, "uTexel"),
    worldDelta: gl.getUniformLocation(progOil, "uWorldDelta"),
    time: gl.getUniformLocation(progOil, "uTime"),
    dt: gl.getUniformLocation(progOil, "uDt"),
    fishHeight: gl.getUniformLocation(progOil, "uFishHeight"),
    fishSpeed: gl.getUniformLocation(progOil, "uFishSpeed"),
    oilStrength: gl.getUniformLocation(progOil, "uOilStrength")
  };

  const uSky = {
    time: gl.getUniformLocation(progSkyDome, "uTime"),
    camPos: gl.getUniformLocation(progSkyDome, "uCamPos"),
    themeMode: gl.getUniformLocation(progSkyDome, "uThemeMode")
  };

  const uVol = {
    res: gl.getUniformLocation(progVolHalf, "uResolution"),
    time: gl.getUniformLocation(progVolHalf, "uTime"),
    camPos: gl.getUniformLocation(progVolHalf, "uCamPos"),
    camForward: gl.getUniformLocation(progVolHalf, "uCamForward"),
    camRight: gl.getUniformLocation(progVolHalf, "uCamRight"),
    camUp: gl.getUniformLocation(progVolHalf, "uCamUp"),
    fov: gl.getUniformLocation(progVolHalf, "uFov"),
    cloudStrength: gl.getUniformLocation(progVolHalf, "uCloudStrength"),
    themeMode: gl.getUniformLocation(progVolHalf, "uThemeMode")
  };

  const uSurf = {
    res: gl.getUniformLocation(progSurface, "uResolution"),
    time: gl.getUniformLocation(progSurface, "uTime"),
    camPos: gl.getUniformLocation(progSurface, "uCamPos"),
    camForward: gl.getUniformLocation(progSurface, "uCamForward"),
    camRight: gl.getUniformLocation(progSurface, "uCamRight"),
    camUp: gl.getUniformLocation(progSurface, "uCamUp"),
    fov: gl.getUniformLocation(progSurface, "uFov"),
    waveTex: gl.getUniformLocation(progSurface, "uWaveTex"),
    oilTex: gl.getUniformLocation(progSurface, "uOilTex"),
    skyTex: gl.getUniformLocation(progSurface, "uSkyTex"),
    volTex: gl.getUniformLocation(progSurface, "uVolTex"),
    fishPos: gl.getUniformLocation(progSurface, "uFishPos"),
    waveWorldSize: gl.getUniformLocation(progSurface, "uWaveWorldSize"),
    waterStrength: gl.getUniformLocation(progSurface, "uWaterStrength"),
    oilStrength: gl.getUniformLocation(progSurface, "uOilStrength"),
    themeMode: gl.getUniformLocation(progSurface, "uThemeMode"),
    activeSplashes: gl.getUniformLocation(progSurface, "uActiveSplashes"),
    splashEvents: gl.getUniformLocation(progSurface, "uSplashEvents") || gl.getUniformLocation(progSurface, "uSplashEvents[0]"),
    plungeF: gl.getUniformLocation(progSurface, "uPlungeF") || gl.getUniformLocation(progSurface, "uPlungeF[0]"),
    crownF: gl.getUniformLocation(progSurface, "uCrownF") || gl.getUniformLocation(progSurface, "uCrownF[0]"),
    breachF: gl.getUniformLocation(progSurface, "uBreachF") || gl.getUniformLocation(progSurface, "uBreachF[0]"),
    fourierDC: gl.getUniformLocation(progSurface, "uFourierDC")
  };

  gl.useProgram(progSurface);
  gl.uniform4fv(uSurf.plungeF, plungeFourier);
  gl.uniform4fv(uSurf.crownF, crownFourier);
  gl.uniform4fv(uSurf.breachF, breachFourier);
  gl.uniform3fv(uSurf.fourierDC, fourierDC);

  const uUnd = {
    res: gl.getUniformLocation(progUnder, "uResolution"),
    time: gl.getUniformLocation(progUnder, "uTime"),
    camPos: gl.getUniformLocation(progUnder, "uCamPos"),
    camForward: gl.getUniformLocation(progUnder, "uCamForward"),
    camRight: gl.getUniformLocation(progUnder, "uCamRight"),
    camUp: gl.getUniformLocation(progUnder, "uCamUp"),
    fov: gl.getUniformLocation(progUnder, "uFov"),
    viewProj: gl.getUniformLocation(progUnder, "uViewProj"),
    waveTex: gl.getUniformLocation(progUnder, "uWaveTex"),
    skyTex: gl.getUniformLocation(progUnder, "uSkyTex"),
    volTex: gl.getUniformLocation(progUnder, "uVolTex"),
    fishPos: gl.getUniformLocation(progUnder, "uFishPos"),
    waveWorldSize: gl.getUniformLocation(progUnder, "uWaveWorldSize"),
    waterStrength: gl.getUniformLocation(progUnder, "uWaterStrength"),
    themeMode: gl.getUniformLocation(progUnder, "uThemeMode"),
    activeSplashes: gl.getUniformLocation(progUnder, "uActiveSplashes"),
    splashEvents: gl.getUniformLocation(progUnder, "uSplashEvents") || gl.getUniformLocation(progUnder, "uSplashEvents[0]")
  };

  const uSkin = {
    viewProj: gl.getUniformLocation(progSkinFish, "uViewProj"),
    partWorld: gl.getUniformLocation(progSkinFish, "uPartWorld"),
    time: gl.getUniformLocation(progSkinFish, "uTime"),
    reflection: gl.getUniformLocation(progSkinFish, "uReflection"),
    skinTex: gl.getUniformLocation(progSkinFish, "uSkinTex"),
    skyTex: gl.getUniformLocation(progSkinFish, "uSkyTex"),
    camPos: gl.getUniformLocation(progSkinFish, "uCamPos"),
    themeMode: gl.getUniformLocation(progSkinFish, "uThemeMode")
  };

  const uKelp = {
    viewProj: gl.getUniformLocation(progKelp, "uViewProj"),
    camPos: gl.getUniformLocation(progKelp, "uCamPos"),
    time: gl.getUniformLocation(progKelp, "uTime"),
    gardenSkin: gl.getUniformLocation(progKelp, "uGardenSkin")
  };

  const uLife = {
    viewProj: gl.getUniformLocation(progLife, "uViewProj"),
    camPos: gl.getUniformLocation(progLife, "uCamPos"),
    time: gl.getUniformLocation(progLife, "uTime"),
    gardenSkin: gl.getUniformLocation(progLife, "uGardenSkin"),
    mantaWing: gl.getUniformLocation(progLife, "uMantaWing") || gl.getUniformLocation(progLife, "uMantaWing[0]"),
    mantaSpine: gl.getUniformLocation(progLife, "uMantaSpine") || gl.getUniformLocation(progLife, "uMantaSpine[0]"),
    mantaDepth: gl.getUniformLocation(progLife, "uMantaDepth") || gl.getUniformLocation(progLife, "uMantaDepth[0]"),
    jellyPulse: gl.getUniformLocation(progLife, "uJellyPulse") || gl.getUniformLocation(progLife, "uJellyPulse[0]"),
    jellyHeave: gl.getUniformLocation(progLife, "uJellyHeave") || gl.getUniformLocation(progLife, "uJellyHeave[0]"),
    jellyDrag: gl.getUniformLocation(progLife, "uJellyDrag") || gl.getUniformLocation(progLife, "uJellyDrag[0]"),
    bioCycleHz: gl.getUniformLocation(progLife, "uBioCycleHz")
  };

  const packBio2D = (series, count) => {
    const out = new Float32Array(count * 4);
    const terms = series?.terms || [];
    for (let i = 0; i < count; i++) {
      const h = terms[i] || { ks: 0, kt: 0, amp: 0, phase: 0 };
      out[i * 4]     = h.ks ?? h.k ?? 0;
      out[i * 4 + 1] = h.kt ?? 0;
      out[i * 4 + 2] = h.amp ?? 0;
      out[i * 4 + 3] = h.phase ?? 0;
    }
    return out;
  };
  gl.useProgram(progLife);
  gl.uniform4fv(uLife.mantaWing,  packBio2D(mantaBioRig.fourierXYZ?.wingY, 6));
  gl.uniform4fv(uLife.mantaSpine, packBio2D(mantaBioRig.fourierXYZ?.spineX, 4));
  gl.uniform4fv(uLife.mantaDepth, packBio2D(mantaBioRig.fourierXYZ?.depthZ, 4));
  gl.uniform4fv(uLife.jellyPulse, packBio2D(jellyBioRig.fourierXYZ?.wingY, 4));
  gl.uniform4fv(uLife.jellyHeave, packBio2D(jellyBioRig.fourierXYZ?.heaveY, 2));
  gl.uniform4fv(uLife.jellyDrag,  packBio2D(jellyBioRig.fourierXYZ?.spineX, 3));
  gl.uniform2f(uLife.bioCycleHz, mantaBioRig.cycleSpeedHz || 0.40, jellyBioRig.cycleSpeedHz || 0.48);

  const uPart = {
    viewProj: gl.getUniformLocation(progParticles, "uViewProj"),
    pixelRatio: gl.getUniformLocation(progParticles, "uPixelRatio")
  };

  const settings = {
    waterStrength: 0.65,
    cloudStrength: 0.75,
    oilStrength: 0.80,
    themeMode: 0,
    volScale: hwProfile.defaultVolScale // 0.5 (half-res) or 1.0 (full-res) — toggleable live!
  };

  let renderScale = Math.min(window.devicePixelRatio || 1, hwProfile.maxRenderScale);
  let width = 1280;
  let height = 720;

  function ensureVolTarget() {
    const vw = Math.max(160, Math.round(width * settings.volScale));
    const vh = Math.max(100, Math.round(height * settings.volScale));
    if (!volTarget || volTarget.width !== vw || volTarget.height !== vh) {
      destroyRenderTarget(gl, volTarget);
      volTarget = createRenderTarget(gl, vw, vh, 0.0, 0.0, 0.0, useHdrRt, false);
    }
  }

  function resize() {
    width = Math.max(320, Math.floor(window.innerWidth * renderScale));
    height = Math.max(200, Math.floor(window.innerHeight * renderScale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ensureVolTarget();
  }
  resize();
  window.addEventListener("resize", resize);

  // Audio & UI bindings
  const audio = new CosmicAudio();
  const btnSound = document.getElementById("btn-sound");
  const iconSound = document.getElementById("icon-sound");
  const btnTune = document.getElementById("btn-tune");
  const btnClosePanel = document.getElementById("btn-close-panel");
  const tunePanel = document.getElementById("tune-panel");
  const btnFullscreen = document.getElementById("btn-fullscreen");
  const iconFullscreen = document.getElementById("icon-fullscreen");
  const controlsHint = document.getElementById("controls-hint");
  const fpsReadout = document.getElementById("fps-readout");
  const btnVolHalf = document.getElementById("btn-vol-half");
  const btnVolFull = document.getElementById("btn-vol-full");

  let hintManuallyHidden = false;
  let interactionTime = 0;
  let forceSkyRefresh = true;

  function setVolScale(scale) {
    settings.volScale = scale;
    ensureVolTarget();
    if (btnVolHalf && btnVolFull) {
      const isHalf = scale < 0.75;
      btnVolHalf.classList.toggle("is-selected", isHalf);
      btnVolHalf.setAttribute("aria-checked", String(isHalf));
      btnVolFull.classList.toggle("is-selected", !isHalf);
      btnVolFull.setAttribute("aria-checked", String(!isHalf));
    }
  }
  btnVolHalf?.addEventListener("click", () => setVolScale(0.5));
  btnVolFull?.addEventListener("click", () => setVolScale(1.0));

  function toggleSound() {
    const next = !audio.enabled;
    audio.setEnabled(next);
    btnSound.setAttribute("aria-pressed", String(next));
    iconSound.src = next ? "/assets/icons/volume_up.svg" : "/assets/icons/volume_off.svg";
  }

  function togglePanel(force) {
    const open = typeof force === "boolean" ? force : tunePanel.hidden;
    tunePanel.hidden = !open;
    btnTune.setAttribute("aria-expanded", String(open));
  }

  function toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  document.addEventListener("fullscreenchange", () => {
    const fs = Boolean(document.fullscreenElement);
    btnFullscreen.setAttribute("aria-pressed", String(fs));
    iconFullscreen.src = fs ? "/assets/icons/fullscreen_exit.svg" : "/assets/icons/fullscreen.svg";
  });

  btnSound.addEventListener("click", toggleSound);
  btnTune.addEventListener("click", () => togglePanel());
  btnClosePanel.addEventListener("click", () => togglePanel(false));
  btnFullscreen.addEventListener("click", toggleFullscreen);

  const bindSlider = (id, valId, key) => {
    const el = document.getElementById(id);
    const valEl = document.getElementById(valId);
    el.addEventListener("input", () => {
      const v = Number(el.value);
      settings[key] = v / 100;
      valEl.textContent = `${v}%`;
    });
  };
  bindSlider("slider-water", "val-water", "waterStrength");
  bindSlider("slider-clouds", "val-clouds", "cloudStrength");
  bindSlider("slider-oil", "val-oil", "oilStrength");

  document.querySelectorAll(".m3-chip[data-theme]").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".m3-chip[data-theme]").forEach((c) => {
        c.classList.remove("is-selected");
        c.setAttribute("aria-checked", "false");
      });
      chip.classList.add("is-selected");
      chip.setAttribute("aria-checked", "true");
      settings.themeMode = Number(chip.dataset.theme);
      forceSkyRefresh = true;
    });
  });

  const keys = { forward: false, back: false, left: false, right: false, space: false, shift: false };
  const keyMap = {
    KeyW: "forward", ArrowUp: "forward",
    KeyS: "back", ArrowDown: "back",
    KeyA: "left", ArrowLeft: "left",
    KeyD: "right", ArrowRight: "right",
    Space: "space",
    ShiftLeft: "shift", ShiftRight: "shift"
  };

  window.addEventListener("keydown", (e) => {
    keys.shift = Boolean(e.shiftKey) || e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift";
    if (keyMap[e.code]) {
      e.preventDefault();
      keys[keyMap[e.code]] = true;
      interactionTime += 0.5;
    } else if (e.code === "KeyM") {
      toggleSound();
    } else if (e.code === "KeyF") {
      toggleFullscreen();
    } else if (e.code === "KeyR") {
      setVolScale(settings.volScale < 0.75 ? 1.0 : 0.5);
    } else if (e.code === "Tab") {
      e.preventDefault();
      togglePanel();
    } else if (e.code === "KeyH") {
      hintManuallyHidden = !hintManuallyHidden;
      controlsHint.classList.toggle("is-faded", hintManuallyHidden);
    } else if (e.code === "Escape" && !tunePanel.hidden) {
      togglePanel(false);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (keyMap[e.code]) keys[keyMap[e.code]] = false;
    if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") keys.shift = false;
    else keys.shift = Boolean(e.shiftKey);
  });

  window.addEventListener("blur", () => {
    keys.forward = keys.back = keys.left = keys.right = keys.space = keys.shift = false;
  });

  const projMat = new Float32Array(16);
  const viewMat = new Float32Array(16);
  const viewProjMat = new Float32Array(16);
  const camBasis = {
    forward: new Float32Array(3),
    right: new Float32Array(3),
    up: new Float32Array(3)
  };

  let lastTime = performance.now() * 0.001;
  let elapsed = 0;
  let prevFishX = fish.pos[0];
  let prevFishZ = fish.pos[2];

  // Domain Hysteresis Hibernation & On-Demand PDE/Splash State
  const HIBERNATE_DELAY_SEC = 6.0;
  let timeInUnderwater = 0;
  let timeInSurface = 0;
  let pdeActiveTimer = 2.0;
  let lastSkyUpdate = -10.0;
  let skyUpdateCount = 0;
  let pdeSkippedFrames = 0;

  let fpsFrames = 0;
  let fpsAccum = 0;
  let smoothFps = 60;

  // Optional built-in live hardware benchmark (?bench=1)
  const benchEnabled = new URLSearchParams(window.location.search).get("bench") === "1";
  const bench = benchEnabled ? (() => {
    const box = document.createElement("pre");
    box.id = "bench-report";
    box.style.cssText = "position:fixed;top:14px;left:14px;z-index:99;margin:0;padding:12px 14px;border-radius:12px;background:rgba(13,16,22,0.92);border:1px solid #343d4f;color:#e4e8f2;font:12px/1.45 'Roboto Mono',monospace;max-width:540px;white-space:pre-wrap;";
    box.textContent = "Benchmark v8.0 iniciando (Fase 1/2: Superfície Otimizada)...";
    document.body.appendChild(box);
    // Start surface phase genuinely ABOVE water so we benchmark the real Surface World Shader!
    fish.pos[1] = 0.35;
    fish.camPos[1] = 1.65;
    const totalBioTris =
      (wildlife.mantaBatch.indexCount / 3) * wildlife.mantaBatch.instanceCount +
      (wildlife.jellyBatch.indexCount / 3) * wildlife.jellyBatch.instanceCount;
    const totalSceneTris =
      totalBioTris +
      (kelpForest.indexCount / 3) * kelpForest.instanceCount +
      (wildlife.coralBatch.indexCount / 3) * wildlife.coralBatch.instanceCount +
      (wildlife.schoolBatch.indexCount / 3) * wildlife.schoolBatch.instanceCount +
      fishRig.parts.reduce((acc, p) => acc + p.indexCount / 3, 0);
    return {
      phase: "surface",
      t0: performance.now(),
      lastFrameMs: performance.now(),
      surfaceDeltas: [],
      surfaceCpu: [],
      underDeltas: [],
      underCpu: [],
      totalBioTris: Math.round(totalBioTris),
      totalSceneTris: Math.round(totalSceneTris),
      box
    };
  })() : null;

  function summarizeDeltas(deltas, cpus) {
    if (!deltas.length) return {};
    const s = [...deltas].sort((a, b) => a - b);
    const avg = deltas.reduce((a, b) => a + b, 0) / deltas.length;
    const cpuAvg = cpus.reduce((a, b) => a + b, 0) / Math.max(cpus.length, 1);
    const pct = (p) => s[Math.min(s.length - 1, Math.floor(s.length * p))];
    return {
      frames: deltas.length,
      avgFps: +(1000 / avg).toFixed(1),
      p50Ms: +pct(0.50).toFixed(2),
      p95Ms: +pct(0.95).toFixed(2),
      p99Ms: +pct(0.99).toFixed(2),
      maxMs: +s[s.length - 1].toFixed(2),
      avgCpuMs: +cpuAvg.toFixed(2)
    };
  }

  function drawFishRig(isReflection) {
    gl.uniform1f(uSkin.reflection, isReflection ? 1.0 : 0.0);
    for (const part of fishRig.parts) {
      gl.bindVertexArray(part.vao);
      gl.uniformMatrix4fv(uSkin.partWorld, false, part.worldMat);
      gl.drawElements(gl.TRIANGLES, part.indexCount, gl.UNSIGNED_SHORT, 0);
    }
  }

  function countActiveSplashes(nowT) {
    let n = 0;
    for (let i = 0; i < 4; i++) {
      const energy = Math.abs(fish.splashEvents[i * 4 + 3]);
      if (energy < 0.05) continue;
      const age = nowT - fish.splashEvents[i * 4 + 2];
      if (age >= 0 && age <= 5.5) n++;
    }
    return n;
  }

  function frame(nowMs) {
    const cpuStart = bench ? performance.now() : 0;
    const now = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, now - lastTime));
    lastTime = now;
    elapsed += dt;

    if (bench && bench.phase !== "done") {
      const wallDt = Math.max(1.0, cpuStart - bench.lastFrameMs);
      bench.lastFrameMs = cpuStart;
      const secInPhase = (cpuStart - bench.t0) * 0.001;
      if (bench.phase === "surface") {
        // Keep fish skimming/leaping on the starry mirror surface during Phase 1!
        keys.space = secInPhase < 1.2;
        if (secInPhase > 0.5) bench.surfaceDeltas.push(wallDt);
        if (secInPhase >= 4.2) {
          keys.space = false;
          bench.phase = "diving";
          bench.t0 = cpuStart;
          bench.box.textContent = "Benchmark v8.0: mergulhando para o Jardim Abissal...";
        }
      } else if (bench.phase === "diving") {
        keys.back = true;
        keys.left = false;
        if (fish.camPos[1] < -5.2 || secInPhase >= 3.2) {
          keys.back = false;
          bench.phase = "underwater";
          bench.t0 = cpuStart;
          bench.box.textContent = "Benchmark v8.0 (Fase 2/2: Submerso — Bio-Fourier 3D + 0.5x God-Rays)...";
        }
      } else if (bench.phase === "underwater") {
        keys.left = true;
        if (secInPhase > 0.4) bench.underDeltas.push(wallDt);
        if (secInPhase >= 4.4) {
          keys.left = false;
          bench.phase = "done";
          const surf = summarizeDeltas(bench.surfaceDeltas, bench.surfaceCpu);
          const und = summarizeDeltas(bench.underDeltas, bench.underCpu);
          const heapMb = performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null;
          const report = {
            status: "BENCHMARK_DONE",
            version: "v8.0",
            dispatcherProfile: hwProfile.name,
            renderer: hwProfile.renderer,
            startupCompileMs,
            canvasPx: `${canvas.width}x${canvas.height}`,
            renderScale: +renderScale.toFixed(2),
            volScale: settings.volScale,
            skyRes: `${hwProfile.skyW}x${hwProfile.skyH}`,
            skyUpdates: skyUpdateCount,
            pdeHibernatedFrames: pdeSkippedFrames,
            surface: surf,
            underwater: und,
            jsHeapMB: heapMb,
            geometry: {
              totalBioFourierTris: bench.totalBioTris,
              totalSceneTris: bench.totalSceneTris
            }
          };
          bench.box.textContent = JSON.stringify(report, null, 2);
        }
      }
    }

    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum >= 0.75) {
      smoothFps = Math.round(fpsFrames / fpsAccum);
      fpsReadout.textContent = `${smoothFps} fps`;
      const maxScale = Math.min(window.devicePixelRatio || 1, hwProfile.maxRenderScale);
      if (smoothFps < 52 && renderScale > 0.72) {
        renderScale = Math.max(0.72, renderScale - 0.06);
        resize();
      } else if (smoothFps >= 58 && renderScale < maxScale) {
        renderScale = Math.min(maxScale, renderScale + 0.04);
        resize();
      }
      fpsFrames = 0;
      fpsAccum = 0;
    }

    if (!hintManuallyHidden && interactionTime > 4.0 && !controlsHint.classList.contains("is-faded")) {
      controlsHint.classList.add("is-faded");
    }

    fish.update(dt, elapsed, keys);
    fishRig.updatePose(fish, elapsed);
    if (fish.events.breached) audio.playSplashChime(true, fish.events.impactIntensity);
    if (fish.events.plunged) audio.playSplashChime(false, fish.events.impactIntensity);
    audio.update(fish.pos[1], fish.speed, keys.space && fish.pos[1] > 0);

    const dxWorld = fish.pos[0] - prevFishX;
    const dzWorld = fish.pos[2] - prevFishZ;
    prevFishX = fish.pos[0];
    prevFishZ = fish.pos[2];

    const camAbove = fish.camPos[1] >= 0.0;
    if (camAbove) {
      timeInSurface += dt;
      timeInUnderwater = 0;
    } else {
      timeInUnderwater += dt;
      timeInSurface = 0;
    }

    const activeSplashes = countActiveSplashes(elapsed);
    const nearSurface = Math.abs(fish.pos[1]) < 2.2 || Math.abs(fish.splashImpulse) > 0.001 || activeSplashes > 0;
    if (nearSurface) {
      pdeActiveTimer = HIBERNATE_DELAY_SEC;
    } else {
      pdeActiveTimer = Math.max(0, pdeActiveTimer - dt);
    }

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(emptyVao);

    // PASS 1 & 2: Wave PDE + MilkDrop Oil (auto-hibernates after 6s calm/deep!)
    if (pdeActiveTimer > 0) {
      gl.useProgram(progWave);
      gl.viewport(0, 0, SIM_RES, SIM_RES);
      gl.uniform2f(uWave.texel, 1 / SIM_RES, 1 / SIM_RES);
      gl.uniform1f(uWave.fishHeight, fish.pos[1]);
      gl.uniform1f(uWave.fishSpeed, fish.speed);
      gl.uniform1f(uWave.time, elapsed);

      for (let step = 0; step < 2; step++) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, waveB.fbo);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, waveA.tex);
        gl.uniform1i(uWave.wavePrev, 0);
        gl.uniform2f(
          uWave.worldDelta,
          step === 0 ? dxWorld / WAVE_WORLD_SIZE : 0.0,
          step === 0 ? dzWorld / WAVE_WORLD_SIZE : 0.0
        );
        gl.uniform1f(uWave.splashImpulse, step === 0 ? fish.splashImpulse : 0.0);
        gl.uniform1f(uWave.splashRadius, fish.splashRadius);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const tmpW = waveA; waveA = waveB; waveB = tmpW;
      }

      if (camAbove || timeInUnderwater < HIBERNATE_DELAY_SEC) {
        gl.useProgram(progOil);
        gl.bindFramebuffer(gl.FRAMEBUFFER, oilB.fbo);
        gl.viewport(0, 0, SIM_RES, SIM_RES);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, oilA.tex);
        gl.uniform1i(uOil.prevOil, 0);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, waveA.tex);
        gl.uniform1i(uOil.waveTex, 1);
        gl.uniform2f(uOil.texel, 1 / SIM_RES, 1 / SIM_RES);
        gl.uniform2f(uOil.worldDelta, dxWorld / WAVE_WORLD_SIZE, dzWorld / WAVE_WORLD_SIZE);
        gl.uniform1f(uOil.time, elapsed);
        gl.uniform1f(uOil.dt, dt);
        gl.uniform1f(uOil.fishHeight, fish.pos[1]);
        gl.uniform1f(uOil.fishSpeed, fish.speed);
        gl.uniform1f(uOil.oilStrength, settings.oilStrength);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const tmpO = oilA; oilA = oilB; oilB = tmpO;
      }
    } else {
      pdeSkippedFrames++;
    }

    // PASS 2B: LIVE HYBRID MILKDROP SKY DOME (cadence controlled by Resource Dispatcher & Domain Hysteresis!)
    const targetSkyHz = camAbove
      ? hwProfile.skyHzSurface
      : (timeInUnderwater > HIBERNATE_DELAY_SEC ? Math.max(4, hwProfile.skyHzUnder * 0.5) : hwProfile.skyHzUnder);
    const skyInterval = 1.0 / targetSkyHz;
    if (forceSkyRefresh || (elapsed - lastSkyUpdate) >= skyInterval) {
      gl.useProgram(progSkyDome);
      gl.bindFramebuffer(gl.FRAMEBUFFER, skyTarget.fbo);
      gl.viewport(0, 0, skyTarget.width, skyTarget.height);
      gl.uniform1f(uSky.time, elapsed);
      gl.uniform3fv(uSky.camPos, fish.camPos);
      gl.uniform1i(uSky.themeMode, settings.themeMode);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      lastSkyUpdate = elapsed;
      forceSkyRefresh = false;
      skyUpdateCount++;
    }

    // Camera matrices
    const aspect = width / Math.max(height, 1);
    const fovRad = (fish.camFovDeg * Math.PI) / 180;
    const tanHalfFov = Math.tan(fovRad * 0.5);
    mat4Perspective(projMat, fovRad, aspect, 0.1, 450.0);
    mat4LookAt(viewMat, fish.camPos, fish.camTarget, fish.camUp, camBasis);
    mat4Multiply(viewProjMat, projMat, viewMat);

    // PASS 2C: HALF-RES (0.5x) / FULL-RES (1.0x) VOLUMETRIC CLOUDS OR UNDERWATER GOD-RAYS
    gl.useProgram(progVolHalf);
    gl.bindFramebuffer(gl.FRAMEBUFFER, volTarget.fbo);
    gl.viewport(0, 0, volTarget.width, volTarget.height);
    gl.uniform2f(uVol.res, volTarget.width, volTarget.height);
    gl.uniform1f(uVol.time, elapsed);
    gl.uniform3fv(uVol.camPos, fish.camPos);
    gl.uniform3fv(uVol.camForward, camBasis.forward);
    gl.uniform3fv(uVol.camRight, camBasis.right);
    gl.uniform3fv(uVol.camUp, camBasis.up);
    gl.uniform1f(uVol.fov, tanHalfFov);
    gl.uniform1f(uVol.cloudStrength, settings.cloudStrength);
    gl.uniform1i(uVol.themeMode, settings.themeMode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 3A OR 3B: SEPARATE SURFACE vs UNDERWATER WORLD SHADER
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.ALWAYS);
    gl.depthMask(true);

    if (camAbove) {
      gl.useProgram(progSurface);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, waveA.tex); gl.uniform1i(uSurf.waveTex, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, oilA.tex);  gl.uniform1i(uSurf.oilTex, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, skyTarget.tex); gl.uniform1i(uSurf.skyTex, 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, volTarget.tex); gl.uniform1i(uSurf.volTex, 3);

      gl.uniform2f(uSurf.res, width, height);
      gl.uniform1f(uSurf.time, elapsed);
      gl.uniform3fv(uSurf.camPos, fish.camPos);
      gl.uniform3fv(uSurf.camForward, camBasis.forward);
      gl.uniform3fv(uSurf.camRight, camBasis.right);
      gl.uniform3fv(uSurf.camUp, camBasis.up);
      gl.uniform1f(uSurf.fov, tanHalfFov);
      gl.uniform3fv(uSurf.fishPos, fish.pos);
      gl.uniform1f(uSurf.waveWorldSize, WAVE_WORLD_SIZE);
      gl.uniform1f(uSurf.waterStrength, settings.waterStrength);
      gl.uniform1f(uSurf.oilStrength, settings.oilStrength);
      gl.uniform1i(uSurf.themeMode, settings.themeMode);
      gl.uniform1i(uSurf.activeSplashes, activeSplashes);
      gl.uniform4fv(uSurf.splashEvents, fish.splashEvents);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    } else {
      gl.useProgram(progUnder);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, waveA.tex); gl.uniform1i(uUnd.waveTex, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, skyTarget.tex); gl.uniform1i(uUnd.skyTex, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, volTarget.tex); gl.uniform1i(uUnd.volTex, 2);

      gl.uniform2f(uUnd.res, width, height);
      gl.uniform1f(uUnd.time, elapsed);
      gl.uniform3fv(uUnd.camPos, fish.camPos);
      gl.uniform3fv(uUnd.camForward, camBasis.forward);
      gl.uniform3fv(uUnd.camRight, camBasis.right);
      gl.uniform3fv(uUnd.camUp, camBasis.up);
      gl.uniform1f(uUnd.fov, tanHalfFov);
      gl.uniformMatrix4fv(uUnd.viewProj, false, viewProjMat);
      gl.uniform3fv(uUnd.fishPos, fish.pos);
      gl.uniform1f(uUnd.waveWorldSize, WAVE_WORLD_SIZE);
      gl.uniform1f(uUnd.waterStrength, settings.waterStrength);
      gl.uniform1i(uUnd.themeMode, settings.themeMode);
      gl.uniform1i(uUnd.activeSplashes, activeSplashes);
      gl.uniform4fv(uUnd.splashEvents, fish.splashEvents);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    gl.depthFunc(gl.LESS);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    // PASS 4: ABYSSAL GARDEN ECOSYSTEM (100% hibernated when camera is above water!)
    if (!camAbove) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, gardenSkinTex);

      gl.useProgram(progKelp);
      gl.uniform1i(uKelp.gardenSkin, 0);
      gl.uniformMatrix4fv(uKelp.viewProj, false, viewProjMat);
      gl.uniform3fv(uKelp.camPos, fish.camPos);
      gl.uniform1f(uKelp.time, elapsed);
      gl.bindVertexArray(kelpForest.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, kelpForest.indexCount, gl.UNSIGNED_SHORT, 0, kelpForest.instanceCount);

      gl.useProgram(progLife);
      gl.uniform1i(uLife.gardenSkin, 0);
      gl.uniformMatrix4fv(uLife.viewProj, false, viewProjMat);
      gl.uniform3fv(uLife.camPos, fish.camPos);
      gl.uniform1f(uLife.time, elapsed);

      gl.bindVertexArray(wildlife.coralBatch.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, wildlife.coralBatch.indexCount, gl.UNSIGNED_SHORT, 0, wildlife.coralBatch.instanceCount);

      gl.bindVertexArray(wildlife.schoolBatch.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, wildlife.schoolBatch.indexCount, gl.UNSIGNED_SHORT, 0, wildlife.schoolBatch.instanceCount);

      gl.bindTexture(gl.TEXTURE_2D, mantaBioSkinTex);
      gl.bindVertexArray(wildlife.mantaBatch.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, wildlife.mantaBatch.indexCount, gl.UNSIGNED_SHORT, 0, wildlife.mantaBatch.instanceCount);

      gl.bindTexture(gl.TEXTURE_2D, jellyBioSkinTex);
      gl.depthMask(false);
      gl.bindVertexArray(wildlife.jellyBatch.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, wildlife.jellyBatch.indexCount, gl.UNSIGNED_SHORT, 0, wildlife.jellyBatch.instanceCount);
      gl.depthMask(true);
    }

    // PASS 5: ARTICULATED CRYSTAL FLYING FISH (1-tap uSkyTex reflection!)
    gl.useProgram(progSkinFish);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, fishSkinTex); gl.uniform1i(uSkin.skinTex, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, skyTarget.tex); gl.uniform1i(uSkin.skyTex, 1);
    gl.uniformMatrix4fv(uSkin.viewProj, false, viewProjMat);
    gl.uniform1f(uSkin.time, elapsed);
    gl.uniform3fv(uSkin.camPos, fish.camPos);
    gl.uniform1i(uSkin.themeMode, settings.themeMode);

    if (camAbove && fish.pos[1] > -0.35) {
      gl.depthMask(false);
      drawFishRig(true);
      gl.depthMask(true);
    }
    drawFishRig(false);

    // PASS 6: Ballistic Water Droplets & Underwater Bubbles
    if (fish.activeParticles > 0) {
      gl.depthMask(false);
      gl.useProgram(progParticles);
      gl.bindVertexArray(particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, particleVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fish.particleBuffer.subarray(0, fish.activeParticles * 8));
      gl.uniformMatrix4fv(uPart.viewProj, false, viewProjMat);
      gl.uniform1f(uPart.pixelRatio, renderScale);
      gl.drawArrays(gl.POINTS, 0, fish.activeParticles);
      gl.depthMask(true);
    }

    if (bench && (bench.phase === "surface" || bench.phase === "underwater")) {
      const cpuMs = performance.now() - cpuStart;
      if (bench.phase === "surface") bench.surfaceCpu.push(cpuMs);
      else bench.underCpu.push(cpuMs);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

startApp().catch((err) => {
  console.error(err);
});
