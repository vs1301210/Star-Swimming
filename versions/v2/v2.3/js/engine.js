// Star Swimming — WebGL2 Multi-Pass MilkDrop Engine (60 FPS Optimized)
import {
  FULLSCREEN_VERT,
  OIL_WARP_FRAG,
  BLUR_FRAG,
  WORLD_FRAG,
  FISH_VERT,
  FISH_FRAG,
  SPLASH_VERT,
  SPLASH_FRAG,
  PARTICLE_VERT,
  PARTICLE_FRAG
} from "./shaders.js?v=4";
import { buildFlyingFishMesh, buildSplashMesh, FlyingFishController } from "./fish.js?v=4";
import { CosmicAudio } from "./audio.js?v=4";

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

function createRenderTarget(gl, width, height) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

  const fbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, width, height };
}

function createTileableNoiseTexture(gl) {
  const size = 256;
  const grid = 32;
  const lattice = new Float32Array(grid * grid * 4);
  let seed = 133742;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < lattice.length; i++) lattice[i] = rand();

  const sampleSmooth = (u, v, ch, freq) => {
    const x = u * freq;
    const y = v * freq;
    const x0 = Math.floor(x) % grid;
    const y0 = Math.floor(y) % grid;
    const x1 = (x0 + 1) % grid;
    const y1 = (y0 + 1) % grid;
    let fx = x - Math.floor(x);
    let fy = y - Math.floor(y);
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

    const i00 = (y0 * grid + x0) * 4 + ch;
    const i10 = (y0 * grid + x1) * 4 + ch;
    const i01 = (y1 * grid + x0) * 4 + ch;
    const i11 = (y1 * grid + x1) * 4 + ch;

    const nx0 = lattice[i00] * (1 - fx) + lattice[i10] * fx;
    const nx1 = lattice[i01] * (1 - fx) + lattice[i11] * fx;
    return nx0 * (1 - fy) + nx1 * fy;
  };

  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const idx = (y * size + x) * 4;
      for (let ch = 0; ch < 4; ch++) {
        const val =
          sampleSmooth(u, v, ch, 8) * 0.56 +
          sampleSmooth(u, v, (ch + 1) & 3, 16) * 0.28 +
          sampleSmooth(u, v, (ch + 2) & 3, 32) * 0.16;
        data[idx + ch] = Math.max(0, Math.min(255, Math.floor(val * 255)));
      }
    }
  }

  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
  gl.generateMipmap(gl.TEXTURE_2D);
  return tex;
}

function startApp() {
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

  // Compile all shader programs
  const progOil = createProgram(gl, FULLSCREEN_VERT, OIL_WARP_FRAG);
  const progBlur = createProgram(gl, FULLSCREEN_VERT, BLUR_FRAG);
  const progWorld = createProgram(gl, FULLSCREEN_VERT, WORLD_FRAG);
  const progFish = createProgram(gl, FISH_VERT, FISH_FRAG);
  const progSplash = createProgram(gl, SPLASH_VERT, SPLASH_FRAG);
  const progParticles = createProgram(gl, PARTICLE_VERT, PARTICLE_FRAG);

  const emptyVao = gl.createVertexArray();
  const noiseTex = createTileableNoiseTexture(gl);

  // MilkDrop Oil-Paint Ping-Pong FBOs
  const OIL_RES = 384;
  const OIL_WORLD_SIZE = 64.0;
  let oilA = createRenderTarget(gl, OIL_RES, OIL_RES);
  let oilB = createRenderTarget(gl, OIL_RES, OIL_RES);
  const blurTemp = createRenderTarget(gl, OIL_RES / 2, OIL_RES / 2);
  const blurOut = createRenderTarget(gl, OIL_RES / 2, OIL_RES / 2);

  // 3D Flying Fish VAO
  const fishMesh = buildFlyingFishMesh();
  const fishVao = gl.createVertexArray();
  gl.bindVertexArray(fishVao);

  const posBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
  gl.bufferData(gl.ARRAY_BUFFER, fishMesh.positions, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const nrmBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, nrmBuf);
  gl.bufferData(gl.ARRAY_BUFFER, fishMesh.normals, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  const attrBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, attrBuf);
  gl.bufferData(gl.ARRAY_BUFFER, fishMesh.attrs, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, fishMesh.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  // 3D Sculpted Liquid Splash VAO (Crown Sheet + Worthington Column)
  const splashMesh = buildSplashMesh();
  const splashVao = gl.createVertexArray();
  gl.bindVertexArray(splashVao);

  const splashParamBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, splashParamBuf);
  gl.bufferData(gl.ARRAY_BUFFER, splashMesh.params, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const splashIdxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, splashIdxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, splashMesh.indices, gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  // Realistic Liquid Droplet Particles VAO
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

  // Uniform locations
  const uOil = {
    prevOil: gl.getUniformLocation(progOil, "uPrevOil"),
    blurOil: gl.getUniformLocation(progOil, "uBlurOil"),
    noise: gl.getUniformLocation(progOil, "uNoise"),
    texel: gl.getUniformLocation(progOil, "uTexel"),
    worldDelta: gl.getUniformLocation(progOil, "uWorldDelta"),
    time: gl.getUniformLocation(progOil, "uTime"),
    dt: gl.getUniformLocation(progOil, "uDt"),
    fishSpeed: gl.getUniformLocation(progOil, "uFishSpeed"),
    fishHeight: gl.getUniformLocation(progOil, "uFishHeight"),
    splashEnergy: gl.getUniformLocation(progOil, "uSplashEnergy"),
    fishHeading: gl.getUniformLocation(progOil, "uFishHeading"),
    oilStrength: gl.getUniformLocation(progOil, "uOilStrength")
  };

  const uBlur = {
    tex: gl.getUniformLocation(progBlur, "uTex"),
    dir: gl.getUniformLocation(progBlur, "uDir")
  };

  const uWorld = {
    res: gl.getUniformLocation(progWorld, "uResolution"),
    time: gl.getUniformLocation(progWorld, "uTime"),
    camPos: gl.getUniformLocation(progWorld, "uCamPos"),
    camForward: gl.getUniformLocation(progWorld, "uCamForward"),
    camRight: gl.getUniformLocation(progWorld, "uCamRight"),
    camUp: gl.getUniformLocation(progWorld, "uCamUp"),
    fov: gl.getUniformLocation(progWorld, "uFov"),
    noise: gl.getUniformLocation(progWorld, "uNoise"),
    oilTex: gl.getUniformLocation(progWorld, "uOilTex"),
    oilBlur: gl.getUniformLocation(progWorld, "uOilBlur"),
    fishWorldXZ: gl.getUniformLocation(progWorld, "uFishWorldXZ"),
    oilWorldSize: gl.getUniformLocation(progWorld, "uOilWorldSize"),
    waterStrength: gl.getUniformLocation(progWorld, "uWaterStrength"),
    cloudStrength: gl.getUniformLocation(progWorld, "uCloudStrength"),
    oilStrength: gl.getUniformLocation(progWorld, "uOilStrength"),
    themeMode: gl.getUniformLocation(progWorld, "uThemeMode"),
    ripples: gl.getUniformLocation(progWorld, "uRipples") || gl.getUniformLocation(progWorld, "uRipples[0]")
  };

  const uFish = {
    viewProj: gl.getUniformLocation(progFish, "uViewProj"),
    model: gl.getUniformLocation(progFish, "uModel"),
    time: gl.getUniformLocation(progFish, "uTime"),
    swimPhase: gl.getUniformLocation(progFish, "uSwimPhase"),
    swimAmp: gl.getUniformLocation(progFish, "uSwimAmp"),
    wingSpread: gl.getUniformLocation(progFish, "uWingSpread"),
    wingFlap: gl.getUniformLocation(progFish, "uWingFlap"),
    reflection: gl.getUniformLocation(progFish, "uReflection"),
    camPos: gl.getUniformLocation(progFish, "uCamPos"),
    noise: gl.getUniformLocation(progFish, "uNoise"),
    oilTex: gl.getUniformLocation(progFish, "uOilTex"),
    fishWorldXZ: gl.getUniformLocation(progFish, "uFishWorldXZ"),
    oilWorldSize: gl.getUniformLocation(progFish, "uOilWorldSize"),
    cloudStrength: gl.getUniformLocation(progFish, "uCloudStrength"),
    oilStrength: gl.getUniformLocation(progFish, "uOilStrength"),
    themeMode: gl.getUniformLocation(progFish, "uThemeMode")
  };

  const uSplash = {
    viewProj: gl.getUniformLocation(progSplash, "uViewProj"),
    centerXZ: gl.getUniformLocation(progSplash, "uCenterXZ"),
    age: gl.getUniformLocation(progSplash, "uAge"),
    energy: gl.getUniformLocation(progSplash, "uEnergy"),
    isPlunge: gl.getUniformLocation(progSplash, "uIsPlunge"),
    reflection: gl.getUniformLocation(progSplash, "uReflection"),
    camPos: gl.getUniformLocation(progSplash, "uCamPos"),
    time: gl.getUniformLocation(progSplash, "uTime"),
    noise: gl.getUniformLocation(progSplash, "uNoise"),
    cloudStrength: gl.getUniformLocation(progSplash, "uCloudStrength"),
    themeMode: gl.getUniformLocation(progSplash, "uThemeMode")
  };

  const uPart = {
    viewProj: gl.getUniformLocation(progParticles, "uViewProj"),
    pixelRatio: gl.getUniformLocation(progParticles, "uPixelRatio")
  };

  // Settings
  const settings = {
    waterStrength: 0.65,
    cloudStrength: 0.75,
    oilStrength: 0.80,
    themeMode: 0
  };

  // Adaptive DPR targeting locked 60 FPS on Intel Iris Xe
  let renderScale = Math.min(window.devicePixelRatio || 1, 1.25);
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

  // Keyboard Controls
  const keys = { forward: false, back: false, left: false, right: false, space: false };
  const keyMap = {
    KeyW: "forward", ArrowUp: "forward",
    KeyS: "back", ArrowDown: "back",
    KeyA: "left", ArrowLeft: "left",
    KeyD: "right", ArrowRight: "right",
    Space: "space"
  };

  window.addEventListener("keydown", (e) => {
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
    } else if (e.code === "KeyH") {
      hintManuallyHidden = !hintManuallyHidden;
      controlsHint.classList.toggle("is-faded", hintManuallyHidden);
    } else if (e.code === "Escape" && !tunePanel.hidden) {
      togglePanel(false);
    }
  });

  window.addEventListener("keyup", (e) => {
    if (keyMap[e.code]) {
      keys[keyMap[e.code]] = false;
    }
  });

  const projMat = new Float32Array(16);
  const viewMat = new Float32Array(16);
  const viewProjMat = new Float32Array(16);
  const modelMat = new Float32Array(16);
  const camBasis = {
    forward: new Float32Array(3),
    right: new Float32Array(3),
    up: new Float32Array(3)
  };
  const worldUp = [0, 1, 0];
  const FOV_Y = (58 * Math.PI) / 180;
  const TAN_HALF_FOV = Math.tan(FOV_Y * 0.5);

  let lastTime = performance.now() * 0.001;
  let elapsed = 0;
  let prevFishX = fish.pos[0];
  let prevFishZ = fish.pos[2];

  let fpsFrames = 0;
  let fpsAccum = 0;
  let smoothFps = 60;

  function frame(nowMs) {
    const now = nowMs * 0.001;
    const dt = Math.min(0.05, Math.max(0.001, now - lastTime));
    lastTime = now;
    elapsed += dt;

    fpsFrames++;
    fpsAccum += dt;
    if (fpsAccum >= 0.75) {
      smoothFps = Math.round(fpsFrames / fpsAccum);
      fpsReadout.textContent = `${smoothFps} fps`;
      const maxScale = Math.min(window.devicePixelRatio || 1, 1.35);
      if (smoothFps < 52 && renderScale > 0.72) {
        renderScale = Math.max(0.72, renderScale - 0.08);
        resize();
      } else if (smoothFps >= 59 && renderScale < maxScale) {
        renderScale = Math.min(maxScale, renderScale + 0.04);
        resize();
      }
      fpsFrames = 0;
      fpsAccum = 0;
    }

    if (!hintManuallyHidden && interactionTime > 3.5 && !controlsHint.classList.contains("is-faded")) {
      controlsHint.classList.add("is-faded");
    }

    fish.update(dt, elapsed, keys);
    if (fish.events.breached) audio.playSplashChime(true);
    if (fish.events.plunged) audio.playSplashChime(false);
    audio.update(fish.pos[1], fish.speed, keys.space && fish.pos[1] > 0);

    const dxWorld = fish.pos[0] - prevFishX;
    const dzWorld = fish.pos[2] - prevFishZ;
    prevFishX = fish.pos[0];
    prevFishZ = fish.pos[2];

    // PASS 1: MilkDrop Oil-Paint Feedback Warp
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(emptyVao);

    gl.bindFramebuffer(gl.FRAMEBUFFER, oilB.fbo);
    gl.viewport(0, 0, oilB.width, oilB.height);
    gl.useProgram(progOil);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, oilA.tex);
    gl.uniform1i(uOil.prevOil, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, blurOut.tex);
    gl.uniform1i(uOil.blurOil, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(uOil.noise, 2);

    gl.uniform2f(uOil.texel, 1 / oilB.width, 1 / oilB.height);
    gl.uniform2f(uOil.worldDelta, dxWorld / OIL_WORLD_SIZE, dzWorld / OIL_WORLD_SIZE);
    gl.uniform1f(uOil.time, elapsed);
    gl.uniform1f(uOil.dt, dt);
    gl.uniform1f(uOil.fishSpeed, fish.speed);
    gl.uniform1f(uOil.fishHeight, fish.pos[1]);
    gl.uniform1f(uOil.splashEnergy, fish.splashEnergy);
    gl.uniform2f(uOil.fishHeading, Math.sin(fish.yaw), Math.cos(fish.yaw));
    gl.uniform1f(uOil.oilStrength, settings.oilStrength);

    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const tmp = oilA; oilA = oilB; oilB = tmp;

    // PASS 2: Separable Gaussian Blur (GetBlur1)
    gl.useProgram(progBlur);
    gl.bindFramebuffer(gl.FRAMEBUFFER, blurTemp.fbo);
    gl.viewport(0, 0, blurTemp.width, blurTemp.height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, oilA.tex);
    gl.uniform1i(uBlur.tex, 0);
    gl.uniform2f(uBlur.dir, 1.5 / blurTemp.width, 0.0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, blurOut.fbo);
    gl.bindTexture(gl.TEXTURE_2D, blurTemp.tex);
    gl.uniform2f(uBlur.dir, 0.0, 1.5 / blurOut.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 3: Full-Res Multi-Depth 3D Aurora Sky + Seamless Liquid-Sky Ocean
    const aspect = width / Math.max(height, 1);
    mat4Perspective(projMat, FOV_Y, aspect, 0.1, 450.0);
    mat4LookAt(viewMat, fish.camPos, fish.camTarget, worldUp, camBasis);
    mat4Multiply(viewProjMat, projMat, viewMat);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.useProgram(progWorld);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(uWorld.noise, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, oilA.tex);
    gl.uniform1i(uWorld.oilTex, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, blurOut.tex);
    gl.uniform1i(uWorld.oilBlur, 2);

    gl.uniform2f(uWorld.res, width, height);
    gl.uniform1f(uWorld.time, elapsed);
    gl.uniform3fv(uWorld.camPos, fish.camPos);
    gl.uniform3fv(uWorld.camForward, camBasis.forward);
    gl.uniform3fv(uWorld.camRight, camBasis.right);
    gl.uniform3fv(uWorld.camUp, camBasis.up);
    gl.uniform1f(uWorld.fov, TAN_HALF_FOV);
    gl.uniform2f(uWorld.fishWorldXZ, fish.pos[0], fish.pos[2]);
    gl.uniform1f(uWorld.oilWorldSize, OIL_WORLD_SIZE);
    gl.uniform1f(uWorld.waterStrength, settings.waterStrength);
    gl.uniform1f(uWorld.cloudStrength, settings.cloudStrength);
    gl.uniform1f(uWorld.oilStrength, settings.oilStrength);
    gl.uniform1i(uWorld.themeMode, settings.themeMode);
    gl.uniform4fv(uWorld.ripples, fish.ripples);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // PASS 4: Crystal / Inverse-Mirror 3D Flying Fish + Mirror Reflection
    fish.getModelMatrix(modelMat);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(progFish);
    gl.bindVertexArray(fishVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, noiseTex);
    gl.uniform1i(uFish.noise, 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, oilA.tex);
    gl.uniform1i(uFish.oilTex, 1);

    gl.uniformMatrix4fv(uFish.viewProj, false, viewProjMat);
    gl.uniformMatrix4fv(uFish.model, false, modelMat);
    gl.uniform1f(uFish.time, elapsed);
    gl.uniform1f(uFish.swimPhase, fish.swimPhase);
    gl.uniform1f(uFish.swimAmp, fish.pos[1] <= 0 ? 0.14 : 0.055);
    gl.uniform1f(uFish.wingSpread, fish.wingSpread);
    gl.uniform1f(uFish.wingFlap, fish.wingFlap);
    gl.uniform3fv(uFish.camPos, fish.camPos);
    gl.uniform2f(uFish.fishWorldXZ, fish.pos[0], fish.pos[2]);
    gl.uniform1f(uFish.oilWorldSize, OIL_WORLD_SIZE);
    gl.uniform1f(uFish.cloudStrength, settings.cloudStrength);
    gl.uniform1f(uFish.oilStrength, settings.oilStrength);
    gl.uniform1i(uFish.themeMode, settings.themeMode);

    if (fish.camPos[1] > 0.0 && fish.pos[1] > -0.35) {
      gl.depthMask(false);
      gl.uniform1f(uFish.reflection, 1.0);
      gl.drawElements(gl.TRIANGLES, fishMesh.indexCount, gl.UNSIGNED_SHORT, 0);
      gl.depthMask(true);
    }

    gl.uniform1f(uFish.reflection, 0.0);
    gl.drawElements(gl.TRIANGLES, fishMesh.indexCount, gl.UNSIGNED_SHORT, 0);

    // PASS 4.5: True 3D Sculpted Liquid Splash Crowns & Worthington Rebound Columns
    if (fish.activeSplashes.length > 0) {
      gl.useProgram(progSplash);
      gl.bindVertexArray(splashVao);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, noiseTex);
      gl.uniform1i(uSplash.noise, 0);
      gl.uniformMatrix4fv(uSplash.viewProj, false, viewProjMat);
      gl.uniform3fv(uSplash.camPos, fish.camPos);
      gl.uniform1f(uSplash.time, elapsed);
      gl.uniform1f(uSplash.cloudStrength, settings.cloudStrength);
      gl.uniform1i(uSplash.themeMode, settings.themeMode);
      gl.depthMask(false);

      for (const sp of fish.activeSplashes) {
        const age = elapsed - sp.birthTime;
        gl.uniform2f(uSplash.centerXZ, sp.x, sp.z);
        gl.uniform1f(uSplash.age, age);
        gl.uniform1f(uSplash.energy, sp.energy);
        gl.uniform1f(uSplash.isPlunge, sp.isPlunge);

        if (fish.camPos[1] > 0.0) {
          gl.uniform1f(uSplash.reflection, 1.0);
          gl.drawElements(gl.TRIANGLES, splashMesh.indexCount, gl.UNSIGNED_SHORT, 0);
        }
        gl.uniform1f(uSplash.reflection, 0.0);
        gl.drawElements(gl.TRIANGLES, splashMesh.indexCount, gl.UNSIGNED_SHORT, 0);
      }
      gl.depthMask(true);
    }

    // PASS 5: Realistic Translucent Liquid Droplets
    if (fish.activeParticles > 0) {
      gl.depthMask(false);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(progParticles);
      gl.bindVertexArray(particleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, particleVbo);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, fish.particleBuffer.subarray(0, fish.activeParticles * 8));
      gl.uniformMatrix4fv(uPart.viewProj, false, viewProjMat);
      gl.uniform1f(uPart.pixelRatio, renderScale);
      gl.drawArrays(gl.POINTS, 0, fish.activeParticles);
      gl.depthMask(true);
    }

    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

startApp();
