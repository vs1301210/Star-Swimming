// Star Swimming — WebGL2 Engine (60 FPS)
// - Pass 1: 256x256 GPU 2D Shallow-Water Wave Equation PDE
// - Pass 2: 256x256 MilkDrop Oil-Paint Fluid Feedback
// - Pass 3: Seamless World with CONDITIONAL 3D HEIGHTFIELD WATER PHYSICS (water surface itself deforms, craters & splashes!)
// - Pass 4: 100% Skinned Abyssal Garden Ecosystem (Kelp, Schooling Fish, Jellyfish, Manta Rays, Seabed Corals -> assets/garden_skin.png)
// - Pass 5: Articulated 12-Joint Skin-Atlas Crystal Flying Fish (assets/fish_skin.png + fish_rig.json)
// - Pass 6: Ballistic Water Droplets & Underwater Bubbles
import {
  FULLSCREEN_VERT,
  WAVE_SIM_FRAG,
  OIL_WARP_FRAG,
  WORLD_FRAG,
  SKIN_FISH_VERT,
  SKIN_FISH_FRAG,
  KELP_VERT,
  KELP_FRAG,
  LIFE_VERT,
  LIFE_FRAG,
  PARTICLE_VERT,
  PARTICLE_FRAG
} from "./shaders.js?v=24";
import { FlyingFishController } from "./fish.js?v=24";
import {
  ArticulatedFishRig,
  buildKelpForest,
  buildAbyssalWildlife
} from "./fish_rig.js?v=23";
import { CosmicAudio } from "./audio.js?v=17";
import { GAME_VERSIONS, LATEST_VERSION_ID, getVersionById } from "./versions.js?v=24";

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

function createRenderTarget(gl, width, height, clearR, clearG, clearB, useFloat = false) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  if (useFloat) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(clearR, clearG, clearB, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, width, height };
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

async function startApp() {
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

  // Load Skin Atlases + Fish Rig JSON + Zanzlanz Splashes + Bio-Fourier 3D Manta & Jellyfish Rigs & Skins!
  const [rigJson, fourierJson, mantaBioRig, jellyBioRig, fishSkinTex, gardenSkinTex, mantaBioSkinTex, jellyBioSkinTex] = await Promise.all([
    fetch("assets/fish_rig.json?v=16").then((r) => r.json()),
    fetch("assets/fourier_splashes.json?v=16").then((r) => r.json()),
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

  const progWave = createProgram(gl, FULLSCREEN_VERT, WAVE_SIM_FRAG);
  const progOil = createProgram(gl, FULLSCREEN_VERT, OIL_WARP_FRAG);
  const progWorld = createProgram(gl, FULLSCREEN_VERT, WORLD_FRAG);
  const progSkinFish = createProgram(gl, SKIN_FISH_VERT, SKIN_FISH_FRAG);
  const progKelp = createProgram(gl, KELP_VERT, KELP_FRAG);
  const progLife = createProgram(gl, LIFE_VERT, LIFE_FRAG);
  const progParticles = createProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);

  const emptyVao = gl.createVertexArray();

  const SIM_RES = 256;
  const WAVE_WORLD_SIZE = 96.0;
  // Use 16-bit half-float wave PDE render targets when supported (eliminates 8-bit staircase artifacts!)
  const hasHalfFloat = Boolean(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"));
  let waveA = createRenderTarget(gl, SIM_RES, SIM_RES, 0.5, 0.5, 0.0, hasHalfFloat);
  let waveB = createRenderTarget(gl, SIM_RES, SIM_RES, 0.5, 0.5, 0.0, hasHalfFloat);
  let oilA = createRenderTarget(gl, SIM_RES, SIM_RES, 0.0, 0.0, 0.0, false);
  let oilB = createRenderTarget(gl, SIM_RES, SIM_RES, 0.0, 0.0, 0.0, false);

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

  const uWorld = {
    res: gl.getUniformLocation(progWorld, "uResolution"),
    time: gl.getUniformLocation(progWorld, "uTime"),
    camPos: gl.getUniformLocation(progWorld, "uCamPos"),
    camForward: gl.getUniformLocation(progWorld, "uCamForward"),
    camRight: gl.getUniformLocation(progWorld, "uCamRight"),
    camUp: gl.getUniformLocation(progWorld, "uCamUp"),
    fov: gl.getUniformLocation(progWorld, "uFov"),
    viewProj: gl.getUniformLocation(progWorld, "uViewProj"),
    waveTex: gl.getUniformLocation(progWorld, "uWaveTex"),
    oilTex: gl.getUniformLocation(progWorld, "uOilTex"),
    fishPos: gl.getUniformLocation(progWorld, "uFishPos"),
    waveWorldSize: gl.getUniformLocation(progWorld, "uWaveWorldSize"),
    waterStrength: gl.getUniformLocation(progWorld, "uWaterStrength"),
    cloudStrength: gl.getUniformLocation(progWorld, "uCloudStrength"),
    oilStrength: gl.getUniformLocation(progWorld, "uOilStrength"),
    themeMode: gl.getUniformLocation(progWorld, "uThemeMode"),
    biolumScale: gl.getUniformLocation(progWorld, "uBiolumScale"),
    worldFlags: gl.getUniformLocation(progWorld, "uWorldFlags"),
    splashEvents: gl.getUniformLocation(progWorld, "uSplashEvents") || gl.getUniformLocation(progWorld, "uSplashEvents[0]"),
    plungeF: gl.getUniformLocation(progWorld, "uPlungeF") || gl.getUniformLocation(progWorld, "uPlungeF[0]"),
    crownF: gl.getUniformLocation(progWorld, "uCrownF") || gl.getUniformLocation(progWorld, "uCrownF[0]"),
    breachF: gl.getUniformLocation(progWorld, "uBreachF") || gl.getUniformLocation(progWorld, "uBreachF[0]"),
    fourierDC: gl.getUniformLocation(progWorld, "uFourierDC")
  };

  // Upload static Zanzlanz 2D Fourier Sine-Wave Harmonics to WORLD_FRAG once!
  gl.useProgram(progWorld);
  gl.uniform4fv(uWorld.plungeF, plungeFourier);
  gl.uniform4fv(uWorld.crownF, crownFourier);
  gl.uniform4fv(uWorld.breachF, breachFourier);
  gl.uniform3fv(uWorld.fourierDC, fourierDC);

  const uSkin = {
    viewProj: gl.getUniformLocation(progSkinFish, "uViewProj"),
    partWorld: gl.getUniformLocation(progSkinFish, "uPartWorld"),
    time: gl.getUniformLocation(progSkinFish, "uTime"),
    reflection: gl.getUniformLocation(progSkinFish, "uReflection"),
    skinTex: gl.getUniformLocation(progSkinFish, "uSkinTex"),
    camPos: gl.getUniformLocation(progSkinFish, "uCamPos"),
    cloudStrength: gl.getUniformLocation(progSkinFish, "uCloudStrength"),
    themeMode: gl.getUniformLocation(progSkinFish, "uThemeMode"),
    biolumScale: gl.getUniformLocation(progSkinFish, "uBiolumScale"),
    worldFlags: gl.getUniformLocation(progSkinFish, "uWorldFlags")
  };

  const uKelp = {
    viewProj: gl.getUniformLocation(progKelp, "uViewProj"),
    camPos: gl.getUniformLocation(progKelp, "uCamPos"),
    time: gl.getUniformLocation(progKelp, "uTime"),
    gardenSkin: gl.getUniformLocation(progKelp, "uGardenSkin"),
    biolumScale: gl.getUniformLocation(progKelp, "uBiolumScale")
  };

  const uLife = {
    viewProj: gl.getUniformLocation(progLife, "uViewProj"),
    camPos: gl.getUniformLocation(progLife, "uCamPos"),
    time: gl.getUniformLocation(progLife, "uTime"),
    gardenSkin: gl.getUniformLocation(progLife, "uGardenSkin"),
    biolumScale: gl.getUniformLocation(progLife, "uBiolumScale"),
    versionFlags: gl.getUniformLocation(progLife, "uVersionFlags"),
    mantaWing: gl.getUniformLocation(progLife, "uMantaWing") || gl.getUniformLocation(progLife, "uMantaWing[0]"),
    mantaSpine: gl.getUniformLocation(progLife, "uMantaSpine") || gl.getUniformLocation(progLife, "uMantaSpine[0]"),
    mantaDepth: gl.getUniformLocation(progLife, "uMantaDepth") || gl.getUniformLocation(progLife, "uMantaDepth[0]"),
    jellyPulse: gl.getUniformLocation(progLife, "uJellyPulse") || gl.getUniformLocation(progLife, "uJellyPulse[0]"),
    jellyHeave: gl.getUniformLocation(progLife, "uJellyHeave") || gl.getUniformLocation(progLife, "uJellyHeave[0]"),
    jellyDrag: gl.getUniformLocation(progLife, "uJellyDrag") || gl.getUniformLocation(progLife, "uJellyDrag[0]"),
    bioCycleHz: gl.getUniformLocation(progLife, "uBioCycleHz")
  };

  // Pack & upload Bio-Fourier 3D harmonics for Manta Ray & Moon Jellyfish ONCE to GPU!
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
    themeMode: 0
  };

  let renderScale = Math.min(window.devicePixelRatio || 1, 1.20);
  let width = 1280;
  let height = 720;

  function resize() {
    width = Math.max(320, Math.floor(window.innerWidth * renderScale));
    height = Math.max(200, Math.floor(window.innerHeight * renderScale));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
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

  let hintManuallyHidden = false;
  let interactionTime = 0;

  // ============================================================================
  // IN-GAME VERSION SELECTOR, PRESENTATION CARD & LIVE SPLIT-SCREEN STATE
  // ============================================================================
  const urlParams = new URLSearchParams(window.location.search);
  const splitParam = urlParams.get("split");
  const verState = {
    activeId: getVersionById(urlParams.get("version") || LATEST_VERSION_ID).id,
    splitEnabled: Boolean(splitParam),
    splitLeftId: splitParam ? getVersionById(splitParam.split(",")[0]).id : "v1.0",
    splitRightId: splitParam ? getVersionById(splitParam.split(",")[1] || LATEST_VERSION_ID).id : LATEST_VERSION_ID,
    splitRatio: 0.50,
    draggingSplit: false,
    liftedByPreUnderwater: false,
  };

  function onVersionSelected(prevId, nextId) {
    if (verState.splitEnabled) return;
    const prevProf = getVersionById(prevId).profile;
    const nextProf = getVersionById(nextId).profile;
    if (nextProf.diveMode === "surface") {
      if (fish.pos[1] < -0.2) verState.liftedByPreUnderwater = true;
      fish.pos[1] = Math.max(fish.pos[1], 0.08);
      fish.vel[1] = Math.max(0, fish.vel[1]);
      fish.camPos[1] = Math.max(fish.camPos[1], 1.45);
      fish.camTarget[1] = Math.max(fish.camTarget[1], 0.65);
    } else if (nextProf.diveMode === "dip") {
      if (fish.pos[1] < -2.6) {
        verState.liftedByPreUnderwater = true;
        fish.pos[1] = -0.55;
        fish.camPos[1] = Math.max(fish.camPos[1], 1.15);
      }
    } else if (nextProf.diveMode === "full" && prevProf.diveMode !== "full" && verState.liftedByPreUnderwater) {
      // Return seamlessly to the underwater Abyssal Garden when stepping forward from v1.0/v2.0
      verState.liftedByPreUnderwater = false;
      fish.pos[1] = -3.6;
      fish.vel[1] = 0;
      fish.camPos[1] = -3.9;
      fish.camTarget[1] = -3.0;
    }
  }

  const btnVerPanel = document.getElementById("btn-version-panel");
  const activeVerBadge = document.getElementById("active-version-badge");
  const btnVerPrev = document.getElementById("btn-ver-prev");
  const btnVerNext = document.getElementById("btn-ver-next");
  const btnSplitMode = document.getElementById("btn-split-mode");
  const versionPanel = document.getElementById("version-panel");
  const btnCloseVersion = document.getElementById("btn-close-version");
  const verPanelHeading = document.getElementById("ver-panel-heading");
  const verSingleView = document.getElementById("ver-single-view");
  const verSplitView = document.getElementById("ver-split-view");
  const verPillsEl = document.getElementById("ver-pills");
  const verTitleEl = document.getElementById("ver-title");
  const verTagsEl = document.getElementById("ver-tags");
  const verSummaryEl = document.getElementById("ver-summary");
  const verChangesEl = document.getElementById("ver-changes");
  const btnCardPrev = document.getElementById("btn-card-prev");
  const btnCardNext = document.getElementById("btn-card-next");
  const btnCardSplit = document.getElementById("btn-card-split");
  const splitPillsLeft = document.getElementById("split-pills-left");
  const splitPillsRight = document.getElementById("split-pills-right");
  const splitDescLeft = document.getElementById("split-desc-left");
  const splitDescRight = document.getElementById("split-desc-right");
  const btnExitSplit = document.getElementById("btn-exit-split");
  const splitOverlay = document.getElementById("split-overlay");
  const splitDivider = document.getElementById("split-divider");
  const splitTagLeft = document.getElementById("split-tag-left");
  const splitTagRight = document.getElementById("split-tag-right");

  function renderVersionUI() {
    const activeVer = getVersionById(verState.activeId);
    const activeIdx = GAME_VERSIONS.findIndex((v) => v.id === activeVer.id);
    const leftVer = getVersionById(verState.splitLeftId);
    const rightVer = getVersionById(verState.splitRightId);

    activeVerBadge.textContent = verState.splitEnabled
      ? `${leftVer.shortLabel} | ${rightVer.shortLabel}`
      : activeVer.shortLabel;
    btnSplitMode.setAttribute("aria-pressed", String(verState.splitEnabled));
    btnVerPrev.disabled = verState.splitEnabled || activeIdx <= 0;
    btnVerNext.disabled = verState.splitEnabled || activeIdx >= GAME_VERSIONS.length - 1;

    verPanelHeading.textContent = verState.splitEnabled ? "Comparação Split (Ao Vivo)" : "Evolução do Jogo";
    verSingleView.hidden = verState.splitEnabled;
    verSplitView.hidden = !verState.splitEnabled;
    splitOverlay.hidden = !verState.splitEnabled;

    // Update single-version presentation card
    verPillsEl.innerHTML = "";
    for (const v of GAME_VERSIONS) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `ver-pill${v.id === activeVer.id ? " is-active" : ""}`;
      b.textContent = v.shortLabel;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", String(v.id === activeVer.id));
      b.addEventListener("click", () => {
        const prev = verState.activeId;
        verState.activeId = v.id;
        onVersionSelected(prev, v.id);
        renderVersionUI();
      });
      verPillsEl.appendChild(b);
    }
    verTitleEl.textContent = `${activeVer.shortLabel} — ${activeVer.title}`;
    verTagsEl.innerHTML = activeVer.tags.map((t) => `<span class="ver-tag">${t}</span>`).join("");
    verSummaryEl.textContent = activeVer.summary;
    verChangesEl.innerHTML = activeVer.changes.map((c) => `<li>${c}</li>`).join("");
    btnCardPrev.disabled = activeIdx <= 0;
    btnCardNext.disabled = activeIdx >= GAME_VERSIONS.length - 1;

    // Update Split-Screen pickers & live side tags
    const buildSplitPills = (container, selectedId, onPick) => {
      container.innerHTML = "";
      for (const v of GAME_VERSIONS) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `ver-pill${v.id === selectedId ? " is-active" : ""}`;
        b.textContent = v.shortLabel;
        b.addEventListener("click", () => onPick(v.id));
        container.appendChild(b);
      }
    };
    buildSplitPills(splitPillsLeft, leftVer.id, (id) => { verState.splitLeftId = id; renderVersionUI(); });
    buildSplitPills(splitPillsRight, rightVer.id, (id) => { verState.splitRightId = id; renderVersionUI(); });
    splitDescLeft.textContent = `${leftVer.title} — ${leftVer.summary}`;
    splitDescRight.textContent = `${rightVer.title} — ${rightVer.summary}`;

    splitDivider.style.left = `${(verState.splitRatio * 100).toFixed(2)}%`;
    splitTagLeft.textContent = `◀ ${leftVer.shortLabel} · ${leftVer.title}`;
    splitTagRight.textContent = `${rightVer.shortLabel} · ${rightVer.title} ▶`;
  }

  function stepVersion(delta) {
    if (verState.splitEnabled) return;
    const prev = verState.activeId;
    const idx = GAME_VERSIONS.findIndex((v) => v.id === verState.activeId);
    const next = Math.max(0, Math.min(GAME_VERSIONS.length - 1, idx + delta));
    verState.activeId = GAME_VERSIONS[next].id;
    onVersionSelected(prev, verState.activeId);
    renderVersionUI();
  }

  function setVersionPanelOpen(open) {
    versionPanel.hidden = !open;
    btnVerPanel.setAttribute("aria-expanded", String(open));
  }

  function setSplitEnabled(enabled) {
    verState.splitEnabled = enabled;
    if (enabled && verState.splitLeftId === verState.splitRightId) {
      verState.splitLeftId = "v1.0";
      verState.splitRightId = LATEST_VERSION_ID;
    }
    renderVersionUI();
  }

  btnVerPanel.addEventListener("click", () => setVersionPanelOpen(versionPanel.hidden));
  btnCloseVersion.addEventListener("click", () => setVersionPanelOpen(false));
  btnVerPrev.addEventListener("click", () => stepVersion(-1));
  btnVerNext.addEventListener("click", () => stepVersion(1));
  btnCardPrev.addEventListener("click", () => stepVersion(-1));
  btnCardNext.addEventListener("click", () => stepVersion(1));
  btnSplitMode.addEventListener("click", () => setSplitEnabled(!verState.splitEnabled));
  btnCardSplit.addEventListener("click", () => setSplitEnabled(true));
  btnExitSplit.addEventListener("click", () => setSplitEnabled(false));

  // Draggable split divider (pointer + keyboard arrows!)
  splitDivider.addEventListener("pointerdown", (e) => {
    verState.draggingSplit = true;
    splitDivider.setPointerCapture(e.pointerId);
  });
  splitDivider.addEventListener("pointermove", (e) => {
    if (!verState.draggingSplit) return;
    verState.splitRatio = Math.max(0.10, Math.min(0.90, e.clientX / Math.max(window.innerWidth, 1)));
    splitDivider.style.left = `${(verState.splitRatio * 100).toFixed(2)}%`;
  });
  splitDivider.addEventListener("pointerup", () => { verState.draggingSplit = false; });
  splitDivider.addEventListener("keydown", (e) => {
    if (e.key === "ArrowLeft") {
      verState.splitRatio = Math.max(0.10, verState.splitRatio - 0.04);
      splitDivider.style.left = `${(verState.splitRatio * 100).toFixed(2)}%`;
    } else if (e.key === "ArrowRight") {
      verState.splitRatio = Math.min(0.90, verState.splitRatio + 0.04);
      splitDivider.style.left = `${(verState.splitRatio * 100).toFixed(2)}%`;
    }
  });

  if (urlParams.get("bench") === "1") setVersionPanelOpen(false);
  if (!verState.splitEnabled && getVersionById(verState.activeId).profile.diveMode === "surface") {
    onVersionSelected(LATEST_VERSION_ID, verState.activeId);
  }
  renderVersionUI();

  function toggleSound() {
    const next = !audio.enabled;
    audio.setEnabled(next);
    btnSound.setAttribute("aria-pressed", String(next));
    iconSound.src = next ? "assets/icons/volume_up.svg" : "assets/icons/volume_off.svg";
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
    iconFullscreen.src = fs ? "assets/icons/fullscreen_exit.svg" : "assets/icons/fullscreen.svg";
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

  document.querySelectorAll(".m3-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      document.querySelectorAll(".m3-chip").forEach((c) => {
        c.classList.remove("is-selected");
        c.setAttribute("aria-checked", "false");
      });
      chip.classList.add("is-selected");
      chip.setAttribute("aria-checked", "true");
      settings.themeMode = Number(chip.dataset.theme);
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
    } else if (e.code === "Tab") {
      e.preventDefault();
      togglePanel();
    } else if (e.code === "KeyV") {
      setVersionPanelOpen(versionPanel.hidden);
    } else if (e.code === "KeyH") {
      hintManuallyHidden = !hintManuallyHidden;
      controlsHint.classList.toggle("is-faded", hintManuallyHidden);
    } else if (e.code === "Escape") {
      if (!tunePanel.hidden) togglePanel(false);
      if (!versionPanel.hidden) setVersionPanelOpen(false);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (keyMap[e.code]) {
      keys[keyMap[e.code]] = false;
    }
    if (e.code === "ShiftLeft" || e.code === "ShiftRight" || e.key === "Shift") {
      keys.shift = false;
    } else {
      keys.shift = Boolean(e.shiftKey);
    }
  });

  window.addEventListener("blur", () => {
    keys.forward = false;
    keys.back = false;
    keys.left = false;
    keys.right = false;
    keys.space = false;
    keys.shift = false;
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

  let fpsFrames = 0;
  let fpsAccum = 0;
  let smoothFps = 60;

  // Optional built-in live hardware benchmark (?bench=1) — zero cost during normal play
  const benchEnabled = new URLSearchParams(window.location.search).get("bench") === "1";
  const bench = benchEnabled ? (() => {
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    const box = document.createElement("pre");
    box.id = "bench-report";
    box.style.cssText = "position:fixed;top:14px;left:14px;z-index:99;margin:0;padding:12px 14px;border-radius:12px;background:rgba(13,16,22,0.92);border:1px solid #343d4f;color:#e4e8f2;font:12px/1.45 'Roboto Mono',monospace;max-width:520px;white-space:pre-wrap;";
    box.textContent = "Benchmark iniciando (Fase 1/2: Superfície)...";
    document.body.appendChild(box);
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
      renderer,
      mantaTrisPerInst: Math.round(wildlife.mantaBatch.indexCount / 3),
      mantaCount: wildlife.mantaBatch.instanceCount,
      jellyTrisPerInst: Math.round(wildlife.jellyBatch.indexCount / 3),
      jellyCount: wildlife.jellyBatch.instanceCount,
      totalBioTris: Math.round(totalBioTris),
      totalSceneTris: Math.round(totalSceneTris),
      box,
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
      avgCpuMs: +cpuAvg.toFixed(2),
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
        if (secInPhase > 0.5) bench.surfaceDeltas.push(wallDt);
        if (secInPhase >= 4.0) {
          bench.phase = "diving";
          bench.t0 = cpuStart;
          bench.box.textContent = "Benchmark: mergulhando para o Jardim Abissal...";
        }
      } else if (bench.phase === "diving") {
        keys.back = true;
        keys.left = false;
        if (fish.camPos[1] < -5.2 || secInPhase >= 3.0) {
          keys.back = false;
          bench.phase = "underwater";
          bench.t0 = cpuStart;
          bench.box.textContent = "Benchmark (Fase 2/2: Submerso — Bio-Fourier 3D + Manobras)...";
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
            renderer: bench.renderer,
            canvasPx: `${canvas.width}x${canvas.height}`,
            renderScale: +renderScale.toFixed(2),
            surface: surf,
            underwater: und,
            jsHeapMB: heapMb,
            geometry: {
              mantaTrisPerInst: bench.mantaTrisPerInst,
              mantaInstances: bench.mantaCount,
              jellyTrisPerInst: bench.jellyTrisPerInst,
              jellyInstances: bench.jellyCount,
              totalBioFourierTris: bench.totalBioTris,
              totalSceneTris: bench.totalSceneTris,
              drawCallsUnderwater: 21,
            },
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
      const maxScale = Math.min(window.devicePixelRatio || 1, 1.30);
      if (smoothFps < 52 && renderScale > 0.70) {
        renderScale = Math.max(0.70, renderScale - 0.08);
        resize();
      } else if (smoothFps >= 59 && renderScale < maxScale) {
        renderScale = Math.min(maxScale, renderScale + 0.04);
        resize();
      }
      fpsFrames = 0;
      fpsAccum = 0;
    }

    if (!hintManuallyHidden && interactionTime > 4.0 && !controlsHint.classList.contains("is-faded")) {
      controlsHint.classList.add("is-faded");
    }

    const activeProfile = getVersionById(verState.activeId).profile;
    const fishOpts = verState.splitEnabled
      ? { diveMode: "full", allowBoost: true, airSkyCam: true }
      : {
          diveMode: activeProfile.diveMode,
          allowBoost: activeProfile.allowBoost,
          airSkyCam: activeProfile.airSkyCam
        };
    fish.update(dt, elapsed, keys, fishOpts);
    fishRig.updatePose(fish, elapsed);
    if (fish.events.breached) audio.playSplashChime(true, fish.events.impactIntensity);
    if (fish.events.plunged) audio.playSplashChime(false, fish.events.impactIntensity);
    audio.update(fish.pos[1], fish.speed, keys.space && fish.pos[1] > 0);

    const dxWorld = fish.pos[0] - prevFishX;
    const dzWorld = fish.pos[2] - prevFishZ;
    prevFishX = fish.pos[0];
    prevFishZ = fish.pos[2];

    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(emptyVao);

    // PASS 1: 2D Shallow-Water Wave Equation PDE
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

    // PASS 2: MilkDrop Oil-Paint Fluid Feedback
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

    // PASS 3: SEAMLESS WORLD WITH CONDITIONAL 3D HEIGHTFIELD WATER PHYSICS
    const aspect = width / Math.max(height, 1);
    const fovRad = (fish.camFovDeg * Math.PI) / 180;
    const tanHalfFov = Math.tan(fovRad * 0.5);

    mat4Perspective(projMat, fovRad, aspect, 0.1, 450.0);
    mat4LookAt(viewMat, fish.camPos, fish.camTarget, fish.camUp, camBasis);
    mat4Multiply(viewProjMat, projMat, viewMat);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);

    const renderVersionViewport = (verObj) => {
      const prof = verObj.profile;
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.ALWAYS);
      gl.depthMask(true);

      gl.useProgram(progWorld);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, waveA.tex);
      gl.uniform1i(uWorld.waveTex, 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, oilA.tex);
      gl.uniform1i(uWorld.oilTex, 1);

      gl.uniform2f(uWorld.res, width, height);
      gl.uniform1f(uWorld.time, elapsed);
      gl.uniform3fv(uWorld.camPos, fish.camPos);
      gl.uniform3fv(uWorld.camForward, camBasis.forward);
      gl.uniform3fv(uWorld.camRight, camBasis.right);
      gl.uniform3fv(uWorld.camUp, camBasis.up);
      gl.uniform1f(uWorld.fov, tanHalfFov);
      gl.uniformMatrix4fv(uWorld.viewProj, false, viewProjMat);
      gl.uniform3fv(uWorld.fishPos, fish.pos);
      gl.uniform1f(uWorld.waveWorldSize, WAVE_WORLD_SIZE);
      gl.uniform1f(uWorld.waterStrength, settings.waterStrength);
      gl.uniform1f(uWorld.cloudStrength, settings.cloudStrength);
      gl.uniform1f(uWorld.oilStrength, settings.oilStrength);
      gl.uniform1i(uWorld.themeMode, settings.themeMode);
      gl.uniform1f(uWorld.biolumScale, prof.oasisGlow);
      gl.uniform4f(
        uWorld.worldFlags,
        prof.seabedMode,
        prof.dynamicSky ? 1.0 : 0.0,
        prof.fourierSplash ? 1.0 : 0.0,
        prof.fishSkinMix
      );
      gl.uniform4fv(uWorld.splashEvents, fish.splashEvents);

      gl.bindVertexArray(emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);

      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

      // PASS 4: ABYSSAL GARDEN ECOSYSTEM (skipped in v1.0; Legacy v1 vs Bio-Fourier 3D in v2..v5!)
      if (fish.camPos[1] < 0.0 && prof.wildlife) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, gardenSkinTex);

        gl.useProgram(progKelp);
        gl.uniform1i(uKelp.gardenSkin, 0);
        gl.uniformMatrix4fv(uKelp.viewProj, false, viewProjMat);
        gl.uniform3fv(uKelp.camPos, fish.camPos);
        gl.uniform1f(uKelp.time, elapsed);
        gl.uniform1f(uKelp.biolumScale, prof.biolum);
        gl.bindVertexArray(kelpForest.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, kelpForest.indexCount, gl.UNSIGNED_SHORT, 0, kelpForest.instanceCount);

        gl.useProgram(progLife);
        gl.uniform1i(uLife.gardenSkin, 0);
        gl.uniformMatrix4fv(uLife.viewProj, false, viewProjMat);
        gl.uniform3fv(uLife.camPos, fish.camPos);
        gl.uniform1f(uLife.time, elapsed);
        gl.uniform1f(uLife.biolumScale, prof.biolum);
        gl.uniform2f(uLife.versionFlags, prof.legacyCreatures ? 1.0 : 0.0, prof.complexBehaviors ? 1.0 : 0.0);

        gl.bindVertexArray(wildlife.coralBatch.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, wildlife.coralBatch.indexCount, gl.UNSIGNED_SHORT, 0, wildlife.coralBatch.instanceCount);

        gl.bindVertexArray(wildlife.schoolBatch.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, wildlife.schoolBatch.indexCount, gl.UNSIGNED_SHORT, 0, wildlife.schoolBatch.instanceCount);

        // Manta Rays: Legacy flat v1 (gardenSkinTex) vs Bio-Fourier 3D volumetric (mantaBioSkinTex)
        const mBatch = prof.legacyCreatures ? wildlife.legacyMantaBatch : wildlife.mantaBatch;
        gl.bindTexture(gl.TEXTURE_2D, prof.legacyCreatures ? gardenSkinTex : mantaBioSkinTex);
        gl.bindVertexArray(mBatch.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, mBatch.indexCount, gl.UNSIGNED_SHORT, 0, mBatch.instanceCount);

        // Moon Jellyfish: Legacy dome v1 (gardenSkinTex) vs Bio-Fourier 3D (jellyBioSkinTex)
        const jBatch = prof.legacyCreatures ? wildlife.legacyJellyBatch : wildlife.jellyBatch;
        gl.bindTexture(gl.TEXTURE_2D, prof.legacyCreatures ? gardenSkinTex : jellyBioSkinTex);
        gl.depthMask(false);
        gl.bindVertexArray(jBatch.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, jBatch.indexCount, gl.UNSIGNED_SHORT, 0, jBatch.instanceCount);
        gl.depthMask(true);
      }

      // PASS 5: ARTICULATED 12-JOINT CRYSTAL FLYING FISH
      gl.useProgram(progSkinFish);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fishSkinTex);
      gl.uniform1i(uSkin.skinTex, 0);
      gl.uniformMatrix4fv(uSkin.viewProj, false, viewProjMat);
      gl.uniform1f(uSkin.time, elapsed);
      gl.uniform3fv(uSkin.camPos, fish.camPos);
      gl.uniform1f(uSkin.cloudStrength, settings.cloudStrength);
      gl.uniform1i(uSkin.themeMode, settings.themeMode);
      gl.uniform1f(uSkin.biolumScale, prof.oasisGlow);
      gl.uniform4f(
        uSkin.worldFlags,
        prof.seabedMode,
        prof.dynamicSky ? 1.0 : 0.0,
        prof.fourierSplash ? 1.0 : 0.0,
        prof.fishSkinMix
      );

      if (fish.camPos[1] > 0.0 && fish.pos[1] > -0.35) {
        gl.depthMask(false);
        drawFishRig(true);
        gl.depthMask(true);
      }
      drawFishRig(false);

      // PASS 6: Fine Ballistic Water Droplets & Underwater Bubbles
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
    };

    if (verState.splitEnabled) {
      const splitPx = Math.max(1, Math.min(width - 1, Math.round(width * verState.splitRatio)));
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, 0, splitPx, height);
      renderVersionViewport(getVersionById(verState.splitLeftId));
      gl.scissor(splitPx, 0, width - splitPx, height);
      renderVersionViewport(getVersionById(verState.splitRightId));
      gl.disable(gl.SCISSOR_TEST);
    } else {
      renderVersionViewport(getVersionById(verState.activeId));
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
