// Bio-Fourier 3D Studio — Pure Interactive 3D Showcase (Argonaut 3D + True 3D Fourier XYZ)
const TAU = Math.PI * 2;

// ============================================================================
// STATE
// ============================================================================
const state = {
  rigsList: [],
  rig: null,
  playing: true,
  phase: 0,
  numHarmonics: 12,
  ampScale: 1.0,
  speedScale: 1.0,
  bendMax: 0.34,
  layers: {
    skeleton: true,
    mesh: true,
    skin: true,
    hiddenSide: true,
    vectors: false,
    swimPath: true,
  },
  prescan: null,
  pickedCandidateIds: new Set(),
  cam: {
    yaw: 0.62,
    pitch: 0.42,
    dist: 5.2,
    targetYaw: 0.62,
    targetPitch: 0.42,
    targetDist: 5.2,
    dragging: false,
    lastX: 0,
    lastY: 0,
  },
  skinCache: new Map(),
  // Live 3D Argonaut spine chain world coordinates
  spinePts: [],
  swimClock: 0,
};

// ============================================================================
// DOM REFS
// ============================================================================
const canvas3d = document.getElementById("viewport-3d");
const ctx3d = canvas3d.getContext("2d");
const epiCanvas = document.getElementById("epicycle-canvas");
const epiCtx = epiCanvas.getContext("2d");

const rigSelector = document.getElementById("rig-selector");
const statVerts = document.getElementById("stat-verts");
const statNodes = document.getElementById("stat-nodes");
const statHarmonics = document.getElementById("stat-harmonics");
const statFps = document.getElementById("stat-fps");
const epicycleCountEl = document.getElementById("epicycle-count");
const phaseReadout = document.getElementById("phase-readout");
const scrubPhase = document.getElementById("scrub-phase");
const btnPlay = document.getElementById("btn-play");
const iconPlay = document.getElementById("icon-play");
const snackbar = document.getElementById("snackbar");

function showToast(msg) {
  snackbar.textContent = msg;
  snackbar.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { snackbar.hidden = true; }, 3200);
}

// ============================================================================
// 3D MATH & CAMERA PROJECTION
// ============================================================================
function vecSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function vecAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function vecScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
function vecDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function vecCross(a, b) {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function vecLen(a) { return Math.hypot(a[0], a[1], a[2]); }
function vecNorm(a) {
  const l = vecLen(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

function getCameraBasis(center) {
  const cy = Math.cos(state.cam.yaw), sy = Math.sin(state.cam.yaw);
  const cp = Math.cos(state.cam.pitch), sp = Math.sin(state.cam.pitch);
  const eye = [
    center[0] + state.cam.dist * cp * sy,
    center[1] + state.cam.dist * sp,
    center[2] + state.cam.dist * cp * cy,
  ];
  const fwd = vecNorm(vecSub(center, eye));
  const worldUp = [0, 1, 0];
  const right = vecNorm(vecCross(fwd, worldUp));
  const up = vecCross(right, fwd);
  return { eye, fwd, right, up };
}

function project3D(p, cam, w, h) {
  const rel = vecSub(p, cam.eye);
  const z = vecDot(rel, cam.fwd);
  if (z <= 0.15) return null;
  const x = vecDot(rel, cam.right);
  const y = vecDot(rel, cam.up);
  const focal = Math.min(w, h) * 0.92;
  return {
    sx: w * 0.5 + (x / z) * focal,
    sy: h * 0.5 - (y / z) * focal,
    z,
    scale: focal / z,
  };
}

// ============================================================================
// FOURIER XYZ EVALUATORS (Direct from extracted rig JSON!)
// ============================================================================
function evalFourier2D(series, s, t, maxTerms) {
  if (!series) return 0;
  let val = series.dc || 0;
  const terms = series.terms || [];
  const lim = Math.min(terms.length, maxTerms);
  for (let i = 0; i < lim; i++) {
    const h = terms[i];
    val += h.amp * Math.cos(TAU * (h.ks * s + h.kt * t) + h.phase);
  }
  return val;
}

function evalFourier1D(series, t, maxTerms) {
  if (!series) return 0;
  let val = series.dc || 0;
  const terms = series.terms || [];
  const lim = Math.min(terms.length, maxTerms);
  for (let i = 0; i < lim; i++) {
    const h = terms[i];
    val += h.amp * Math.cos(TAU * h.k * t + h.phase);
  }
  return val;
}

// ============================================================================
// ARGONAUT CODE 3D INVISIBLE SPINE SOLVER (Distance + 3D Angle Constraints!)
// ============================================================================
function resetArgonautSpine(rig) {
  const nodes = rig.spine.nodes;
  state.spinePts = [];
  let cursor = rig.symmetry === "radial" ? 0.85 : 1.25;
  for (let i = 0; i < nodes.length; i++) {
    if (i > 0) cursor -= nodes[i].len;
    state.spinePts.push(rig.symmetry === "radial" ? [0, cursor, 0] : [0, 0, cursor]);
  }
}

function stepArgonautSpine3D(rig, dt) {
  const nodes = rig.spine.nodes;
  if (state.spinePts.length !== nodes.length) {
    resetArgonautSpine(rig);
  }

  const t = state.phase;
  const heave = evalFourier1D(rig.fourierXYZ.heaveY, t, state.numHarmonics) * state.ampScale;

  if (state.layers.swimPath) {
    // Graceful figure-8 3D swimming trajectory so the user watches the Argonaut 3D chain bend naturally!
    state.swimClock += dt * 0.65 * state.speedScale;
    const sc = state.swimClock;
    const headTarget = rig.symmetry === "radial"
      ? [Math.sin(sc * 0.6) * 0.45, Math.sin(sc * 1.2) * 0.45 + heave, Math.cos(sc * 0.6) * 0.45]
      : [Math.sin(sc) * 1.45, Math.sin(sc * 2.0) * 0.35 + heave, Math.sin(sc * 2.0) * 0.72 + Math.cos(sc) * 0.85];

    const head = state.spinePts[0];
    const follow = 1.0 - Math.exp(-5.0 * dt);
    head[0] += (headTarget[0] - head[0]) * follow;
    head[1] += (headTarget[1] - head[1]) * follow;
    head[2] += (headTarget[2] - head[2]) * follow;

    // Argonaut distance + per-vertebra anatomical 3D angular cone constraint!
    const baseMaxBend = state.bendMax;

    for (let i = 1; i < nodes.length; i++) {
      const prev = state.spinePts[i - 1];
      const curr = state.spinePts[i];
      let dir = vecNorm(vecSub(curr, prev));
      const stiff = nodes[i].stiffness ?? 0.35;
      const segBend = Math.max(0.06, baseMaxBend * (1.15 - stiff * 0.72));
      const cosMax = Math.cos(segBend);

      if (i >= 2) {
        const prevDir = vecNorm(vecSub(prev, state.spinePts[i - 2]));
        const dot = vecDot(dir, prevDir);
        if (dot < cosMax) {
          // Project back onto the anatomical 3D angle-constraint cone (pure Argonaut 3D!)
          const perp = vecNorm(vecSub(dir, vecScale(prevDir, dot)));
          dir = vecNorm(vecAdd(vecScale(prevDir, cosMax), vecScale(perp, Math.sin(segBend))));
        }
      }

      // Add real Fourier lateral wave modulated by anatomical flexibility (rigid pectoral disc, fluid tail!)
      const sFrac = nodes[i].s;
      const flex = 1.0 - stiff * 0.78;
      const latF = evalFourier2D(rig.fourierXYZ.spineX, sFrac, t, state.numHarmonics) * state.ampScale * 0.14 * flex;
      if (rig.symmetry === "radial") {
        const driftZ = evalFourier2D(rig.fourierXYZ.chordZ, sFrac, t, state.numHarmonics) * state.ampScale * 0.12 * flex;
        dir = vecNorm(vecAdd(dir, [latF * dt * 4.5, -dt * (i <= 3 ? 6.5 : 3.2), driftZ * dt * 4.5]));
      } else {
        const rightApprox = vecNorm(vecCross([0, 1, 0], dir));
        dir = vecNorm(vecAdd(dir, vecScale(rightApprox, latF * dt * 6.0)));
      }

      const L = nodes[i].len;
      state.spinePts[i] = [
        prev[0] + dir[0] * L,
        prev[1] + dir[1] * L,
        prev[2] + dir[2] * L,
      ];
    }
  } else {
    // Stationary inspection mode: spine aligned along Z with pure Fourier XYZ locomotion
    let zCur = 1.25;
    for (let i = 0; i < nodes.length; i++) {
      if (i > 0) zCur -= nodes[i].len;
      const sFrac = nodes[i].s;
      const dx = evalFourier2D(rig.fourierXYZ.spineX, sFrac, t, state.numHarmonics) * state.ampScale;
      const dy = heave + (rig.symmetry === "radial" ? -sFrac * 1.4 : 0);
      const dz = evalFourier2D(rig.fourierXYZ.chordZ, sFrac, t, state.numHarmonics) * state.ampScale;
      state.spinePts[i] = rig.symmetry === "radial"
        ? [dx * sFrac, 0.75 - sFrac * 2.1 + heave, dz * sFrac]
        : [dx, dy, zCur + dz];
    }
  }
}

// Compute orthonormal local frame (F, R, U) at each Argonaut spine vertebra
function computeSpineFrames(pts, isRadial) {
  const frames = [];
  for (let i = 0; i < pts.length; i++) {
    let fwd;
    if (i === 0) {
      fwd = vecNorm(vecSub(pts[0], pts[1] || [0, 0, -1]));
    } else if (i === pts.length - 1) {
      fwd = vecNorm(vecSub(pts[i - 1], pts[i]));
    } else {
      fwd = vecNorm(vecSub(pts[i - 1], pts[i + 1]));
    }
    const refUp = Math.abs(fwd[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
    const right = vecNorm(vecCross(fwd, refUp));
    const up = vecCross(right, fwd);
    frames.push({ pos: pts[i], fwd, right, up });
  }
  return frames;
}

// ============================================================================
// PARAMETRIC FOURIER SURFACE BUILDER (Zero 3D Model — pure equation over spine!)
// ============================================================================
function buildParametricSurface(rig, frames) {
  const nodes = rig.spine.nodes;
  const t = state.phase;
  const amp = state.ampScale;
  const N = state.numHarmonics;

  const grid = []; // rows = spine stations, cols = lateral stations
  const forceVectors = [];

  if (rig.symmetry === "radial") {
    // Radial jellyfish dome + trailing tentacles driven directly by radial Fourier!
    const segs = 12;
    for (let i = 0; i < nodes.length; i++) {
      const f = frames[i];
      const nd = nodes[i];
      const pulseR = evalFourier2D(rig.fourierXYZ.wingY, nd.s, t, N) * amp;
      const rad = Math.max(0.03, nd.radius * (1.0 + pulseR));
      const row = [];
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * TAU;
        const c = Math.cos(a), s = Math.sin(a);
        const p = vecAdd(
          f.pos,
          vecAdd(vecScale(f.right, c * rad), vecScale(f.up, s * rad))
        );
        row.push({ p, u: j / segs, v: nd.s });
        if (j % 3 === 0 && i < 4) {
          forceVectors.push({
            from: p,
            to: vecAdd(p, vecAdd(vecScale(f.right, c * pulseR * 0.7), vecScale(f.up, s * pulseR * 0.7))),
          });
        }
      }
      grid.push(row);
    }
  } else {
    // Bilateral aquatic creature (Manta Ray / Flying Fish) with traveling Fourier wingbeat!
    const latCols = [-1.0, -0.72, -0.42, -0.16, 0.0, 0.16, 0.42, 0.72, 1.0];
    for (let i = 0; i < nodes.length; i++) {
      const f = frames[i];
      const nd = nodes[i];
      const row = [];
      for (let cIdx = 0; cIdx < latCols.length; cIdx++) {
        const uLat = latCols[cIdx]; // -1 left tip .. 0 spine .. +1 right tip
        const au = Math.abs(uLat);
        const spanX = uLat * (nd.radius * 0.45 + nd.wingSpan);

        // Fourier traveling wing oscillation in Y + 3D depth camber + natural swept-back delta sweep in Z!
        const wingWaveY = evalFourier2D(rig.fourierXYZ.wingY, au * 0.72 + nd.s * 0.28, t, N) * amp * Math.pow(au, 0.92);
        const depthWave = rig.fourierXYZ.depthZ
          ? evalFourier2D(rig.fourierXYZ.depthZ, au * 0.65 + nd.s * 0.35, t, Math.min(N, 6)) * amp * 0.35 * au
          : 0;
        const bodyArchY = Math.exp(-au * au * 5.2) * nd.thickness * 0.62;
        const localY = bodyArchY + (wingWaveY + depthWave) * (0.40 + nd.wingSpan * 0.58);
        const sweepFactor = rig.creatureType === "manta_ray" ? 0.34 : 0.24;
        const sweepZ = -au * nd.wingSpan * sweepFactor;

        let p = vecAdd(f.pos, vecScale(f.right, spanX));
        p = vecAdd(p, vecScale(f.up, localY));
        p = vecAdd(p, vecScale(f.fwd, sweepZ));

        row.push({ p, u: (uLat + 1) * 0.5, v: nd.s });

        if ((cIdx === 0 || cIdx === latCols.length - 1) && nd.wingSpan > 0.25) {
          forceVectors.push({
            from: p,
            to: vecAdd(p, vecScale(f.up, wingWaveY * 0.9)),
          });
        }
      }
      grid.push(row);
    }
  }

  return { grid, forceVectors };
}

// ============================================================================
// SKIN IMAGE LOADER (for sampling authentic creature colors onto parametric quads)
// ============================================================================
function getSkinPixelSampler(rig) {
  const url = rig.skinUrl;
  if (!url) return null;
  let entry = state.skinCache.get(url);
  if (!entry) {
    entry = { ready: false, data: null, w: 0, h: 0 };
    state.skinCache.set(url, entry);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const oc = document.createElement("canvas");
      oc.width = img.width;
      oc.height = img.height;
      const octx = oc.getContext("2d");
      octx.drawImage(img, 0, 0);
      entry.data = octx.getImageData(0, 0, img.width, img.height).data;
      entry.w = img.width;
      entry.h = img.height;
      entry.ready = true;
    };
    img.src = url;
  }
  return entry.ready ? entry : null;
}

function sampleSkinColor(sampler, uvRect, u, v, shade) {
  if (!sampler) {
    const r = Math.round((40 + 70 * shade) * (1.0 - v * 0.2));
    const g = Math.round(130 + 95 * shade);
    const b = Math.round(195 + 55 * shade);
    return `rgba(${r},${g},${b},0.88)`;
  }
  const [u0, v0, u1, v1] = uvRect || [0, 0, 1, 1];
  const su = Math.max(0, Math.min(0.999, u0 + u * (u1 - u0)));
  const sv = Math.max(0, Math.min(0.999, v0 + v * (v1 - v0)));
  const px = Math.floor(su * sampler.w);
  const py = Math.floor(sv * sampler.h);
  const idx = (py * sampler.w + px) * 4;
  const r = Math.min(255, Math.round(sampler.data[idx] * (0.45 + 0.72 * shade)));
  const g = Math.min(255, Math.round(sampler.data[idx + 1] * (0.45 + 0.72 * shade)));
  const b = Math.min(255, Math.round(sampler.data[idx + 2] * (0.45 + 0.75 * shade)));
  const a = Math.max(0.42, (sampler.data[idx + 3] / 255) * 0.92);
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

// ============================================================================
// RENDER 3D VIEWPORT
// ============================================================================
function render3DScene() {
  const rig = state.rig;
  if (!rig) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const rect = canvas3d.getBoundingClientRect();
  const w = Math.max(200, Math.floor(rect.width * dpr));
  const h = Math.max(200, Math.floor(rect.height * dpr));
  if (canvas3d.width !== w || canvas3d.height !== h) {
    canvas3d.width = w;
    canvas3d.height = h;
  }

  ctx3d.setTransform(1, 0, 0, 1, 0, 0);
  ctx3d.fillStyle = "#0d1016";
  ctx3d.fillRect(0, 0, w, h);

  // Smooth orbit camera easing
  state.cam.yaw += (state.cam.targetYaw - state.cam.yaw) * 0.14;
  state.cam.pitch += (state.cam.targetPitch - state.cam.pitch) * 0.14;
  state.cam.dist += (state.cam.targetDist - state.cam.dist) * 0.14;

  // Track creature center smoothly
  const center = state.spinePts.length > 2 ? state.spinePts[2] : [0, 0, 0];
  const cam = getCameraBasis(center);

  // 1) 3D Reference Floor Grid (y = -1.35)
  ctx3d.strokeStyle = "rgba(122, 132, 153, 0.14)";
  ctx3d.lineWidth = 1;
  const gridY = -1.35;
  for (let g = -4; g <= 4; g++) {
    const a = project3D([g, gridY, -4], cam, w, h);
    const b = project3D([g, gridY, 4], cam, w, h);
    if (a && b) {
      ctx3d.beginPath(); ctx3d.moveTo(a.sx, a.sy); ctx3d.lineTo(b.sx, b.sy); ctx3d.stroke();
    }
    const c = project3D([-4, gridY, g], cam, w, h);
    const d = project3D([4, gridY, g], cam, w, h);
    if (c && d) {
      ctx3d.beginPath(); ctx3d.moveTo(c.sx, c.sy); ctx3d.lineTo(d.sx, d.sy); ctx3d.stroke();
    }
  }

  // World XYZ Axis Triad at origin
  const orig = project3D([0, gridY, 0], cam, w, h);
  if (orig) {
    const axes = [
      { pt: [0.9, gridY, 0], col: "#f28b82", lbl: "X" },
      { pt: [0, gridY + 0.9, 0], col: "#81c995", lbl: "Y" },
      { pt: [0, gridY, 0.9], col: "#9ecaff", lbl: "Z" },
    ];
    ctx3d.font = `600 ${Math.round(11 * dpr)}px "Roboto Mono", monospace`;
    for (const ax of axes) {
      const p2 = project3D(ax.pt, cam, w, h);
      if (!p2) continue;
      ctx3d.strokeStyle = ax.col;
      ctx3d.lineWidth = 1.6 * dpr;
      ctx3d.beginPath(); ctx3d.moveTo(orig.sx, orig.sy); ctx3d.lineTo(p2.sx, p2.sy); ctx3d.stroke();
      ctx3d.fillStyle = ax.col;
      ctx3d.fillText(ax.lbl, p2.sx + 4, p2.sy + 4);
    }
  }

  const frames = computeSpineFrames(state.spinePts, rig.symmetry === "radial");
  const { grid, forceVectors } = buildParametricSurface(rig, frames);
  const sampler = state.layers.skin ? getSkinPixelSampler(rig) : null;

  // Build painter-sorted parametric quads (purely from equation — ~80–120 pts!)
  const quads = [];
  const lightDir = vecNorm([0.35, 0.85, 0.40]);
  let totalPts = 0;
  for (let i = 0; i < grid.length; i++) totalPts += grid[i].length;

  for (let i = 0; i < grid.length - 1; i++) {
    const rA = grid[i];
    const rB = grid[i + 1];
    for (let j = 0; j < rA.length - 1; j++) {
      const v0 = rA[j], v1 = rA[j + 1], v2 = rB[j + 1], v3 = rB[j];
      const p0 = project3D(v0.p, cam, w, h);
      const p1 = project3D(v1.p, cam, w, h);
      const p2 = project3D(v2.p, cam, w, h);
      const p3 = project3D(v3.p, cam, w, h);
      if (!p0 || !p1 || !p2 || !p3) continue;

      const nrm = vecNorm(vecCross(vecSub(v1.p, v0.p), vecSub(v3.p, v0.p)));
      const shade = Math.abs(vecDot(nrm, lightDir)) * 0.72 + 0.28;
      const depth = (p0.z + p1.z + p2.z + p3.z) * 0.25;
      // Highlight which side was reconstructed by AI Hidden-Side 3D symmetry!
      const hSide = typeof rig.reconstructedSide === "string"
        ? rig.reconstructedSide
        : (typeof rig.hiddenSideReconstructed === "string" ? rig.hiddenSideReconstructed : "none");
      const uMid = (v0.u + v2.u) * 0.5;
      const vMid = (v0.v + v2.v) * 0.5;
      const isReconstructed =
        (hSide === "left" && uMid < 0.48) ||
        (hSide === "right" && uMid > 0.52) ||
        (hSide === "rear" && vMid > 0.52) ||
        ((hSide === "ventral" || hSide === "dorsal") && uMid > 0.52 && vMid > 0.12 && vMid < 0.72);
      quads.push({
        pts: [p0, p1, p2, p3],
        u: uMid,
        v: (v0.v + v2.v) * 0.5,
        shade,
        depth,
        isReconstructed,
      });
    }
  }
  quads.sort((a, b) => b.depth - a.depth);

  // 2) Draw Parametric Fourier Skin, AI Reconstructed Hidden Side & Wireframe Equation Surface
  if (state.layers.skin || state.layers.mesh) {
    for (const q of quads) {
      if (q.isReconstructed && !state.layers.hiddenSide) continue;
      ctx3d.beginPath();
      ctx3d.moveTo(q.pts[0].sx, q.pts[0].sy);
      ctx3d.lineTo(q.pts[1].sx, q.pts[1].sy);
      ctx3d.lineTo(q.pts[2].sx, q.pts[2].sy);
      ctx3d.lineTo(q.pts[3].sx, q.pts[3].sy);
      ctx3d.closePath();

      if (state.layers.skin) {
        if (q.isReconstructed && state.layers.hiddenSide) {
          ctx3d.fillStyle = `rgba(186, 152, 255, ${(0.34 + 0.36 * q.shade).toFixed(2)})`;
        } else {
          ctx3d.fillStyle = sampleSkinColor(sampler, rig.skinUvRect, q.u, q.v, q.shade);
        }
        ctx3d.fill();
      }
      if (state.layers.mesh) {
        ctx3d.strokeStyle = q.isReconstructed
          ? "rgba(210, 188, 255, 0.52)"
          : (state.layers.skin ? "rgba(158, 202, 255, 0.26)" : "rgba(158, 202, 255, 0.62)");
        ctx3d.lineWidth = 1.0 * dpr;
        ctx3d.stroke();
      }
    }
  }

  // 3) Draw Fourier Instantaneous Displacement Vectors (ΔX, ΔY, ΔZ)
  if (state.layers.vectors) {
    ctx3d.strokeStyle = "#d2bcff";
    ctx3d.lineWidth = 1.8 * dpr;
    for (const fv of forceVectors) {
      const a = project3D(fv.from, cam, w, h);
      const b = project3D(fv.to, cam, w, h);
      if (!a || !b) continue;
      ctx3d.beginPath(); ctx3d.moveTo(a.sx, a.sy); ctx3d.lineTo(b.sx, b.sy); ctx3d.stroke();
      ctx3d.fillStyle = "#d2bcff";
      ctx3d.beginPath(); ctx3d.arc(b.sx, b.sy, 2.8 * dpr, 0, TAU); ctx3d.fill();
    }
  }

  // 4) Draw Argonaut 3D Invisible Procedural Skeleton (Nodes, Distance Rods & Radius Rings!)
  if (state.layers.skeleton) {
    // Cross-section constraint rings around each vertebra
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const nd = rig.spine.nodes[i];
      const rx = nd.radius;
      const ry = nd.thickness;
      ctx3d.strokeStyle = "rgba(210, 188, 255, 0.50)";
      ctx3d.lineWidth = 1.1 * dpr;
      ctx3d.beginPath();
      let started = false;
      for (let k = 0; k <= 16; k++) {
        const a = (k / 16) * TAU;
        const rp = vecAdd(f.pos, vecAdd(vecScale(f.right, Math.cos(a) * rx), vecScale(f.up, Math.sin(a) * ry)));
        const sp = project3D(rp, cam, w, h);
        if (!sp) continue;
        if (!started) { ctx3d.moveTo(sp.sx, sp.sy); started = true; }
        else ctx3d.lineTo(sp.sx, sp.sy);
      }
      ctx3d.stroke();
    }

    // Distance-constrained spine bones
    ctx3d.strokeStyle = "#ffd57e";
    ctx3d.lineWidth = 2.4 * dpr;
    ctx3d.beginPath();
    let started = false;
    for (let i = 0; i < frames.length; i++) {
      const sp = project3D(frames[i].pos, cam, w, h);
      if (!sp) continue;
      if (!started) { ctx3d.moveTo(sp.sx, sp.sy); started = true; }
      else ctx3d.lineTo(sp.sx, sp.sy);
    }
    ctx3d.stroke();

    // Numbered joints + head forward triad
    ctx3d.font = `600 ${Math.round(10 * dpr)}px "Roboto Mono", monospace`;
    for (let i = 0; i < frames.length; i++) {
      const sp = project3D(frames[i].pos, cam, w, h);
      if (!sp) continue;
      ctx3d.fillStyle = i === 0 ? "#9ecaff" : "#ffd57e";
      ctx3d.beginPath();
      ctx3d.arc(sp.sx, sp.sy, (i === 0 ? 5.2 : 3.6) * dpr, 0, TAU);
      ctx3d.fill();
      ctx3d.fillStyle = "#e4e8f2";
      ctx3d.fillText(`P${i}`, sp.sx + 6 * dpr, sp.sy - 4 * dpr);
    }
  }

  statVerts.textContent = `${totalPts} pts`;
  statNodes.textContent = `${frames.length} nós 3D`;
  statHarmonics.textContent = `${state.numHarmonics} harmônicos`;
}

// ============================================================================
// RENDER 3D FOURIER EPICYCLES (XY Rotating Circles + Real Depth Z Curve!)
// ============================================================================
function renderEpicycles() {
  const rig = state.rig;
  if (!rig) return;
  const terms = (rig.epicycles || []).slice(0, state.numHarmonics);
  const termsZ = rig.epicyclesZ || [];
  epicycleCountEl.textContent = termsZ.length > 0
    ? `${terms.length} XY + ${termsZ.length} Z`
    : `${terms.length} círculos`;

  const w = epiCanvas.width, h = epiCanvas.height;
  epiCtx.clearRect(0, 0, w, h);
  epiCtx.fillStyle = "#0d1016";
  epiCtx.fillRect(0, 0, w, h);

  const cx = w * 0.5, cy = h * 0.5;
  const scale = Math.min(w, h) * 0.39;

  // Draw closed 3D contour colored by real Depth Anything V2 Z (violet=far, cyan=mid, gold=near!)
  const samples = 96;
  let prevPt = null;
  for (let i = 0; i <= samples; i++) {
    const u = i / samples;
    let x = 0, y = 0, z = 0;
    for (const c of terms) {
      const ang = TAU * c.k * u + c.phase;
      x += c.amp * Math.cos(ang);
      y += c.amp * Math.sin(ang);
    }
    for (const cz of termsZ) {
      z += cz.amp * Math.cos(TAU * cz.k * u + cz.phase);
    }
    // Slight 3D tilt when real depth Z is present so the user sees depth curvature directly!
    const sx = cx + (x + z * 0.22) * scale;
    const sy = cy - (y + z * 0.14) * scale;
    if (prevPt) {
      const zn = Math.max(0, Math.min(1, z * 1.4 + 0.5));
      epiCtx.strokeStyle = termsZ.length > 0
        ? `rgb(${Math.round(90 + 160 * zn)}, ${Math.round(145 + 95 * Math.sin(zn * Math.PI))}, ${Math.round(255 - 120 * zn)})`
        : "rgba(158, 202, 255, 0.85)";
      epiCtx.lineWidth = termsZ.length > 0 ? 1.4 + zn * 1.4 : 1.6;
      epiCtx.beginPath();
      epiCtx.moveTo(prevPt[0], prevPt[1]);
      epiCtx.lineTo(sx, sy);
      epiCtx.stroke();
    }
    prevPt = [sx, sy];
  }

  // Live rotating epicycle circles & vector chain at current phase t!
  const uNow = state.phase;
  let rx = 0, ry = 0;
  for (const c of terms) {
    const px = cx + rx * scale;
    const py = cy - ry * scale;
    const rPix = c.amp * scale;

    if (rPix > 1.2) {
      epiCtx.strokeStyle = "rgba(210, 188, 255, 0.24)";
      epiCtx.lineWidth = 1;
      epiCtx.beginPath();
      epiCtx.arc(px, py, rPix, 0, TAU);
      epiCtx.stroke();
    }

    const ang = TAU * c.k * uNow + c.phase;
    rx += c.amp * Math.cos(ang);
    ry += c.amp * Math.sin(ang);

    epiCtx.strokeStyle = "rgba(255, 213, 126, 0.78)";
    epiCtx.lineWidth = 1.2;
    epiCtx.beginPath();
    epiCtx.moveTo(px, py);
    epiCtx.lineTo(cx + rx * scale, cy - ry * scale);
    epiCtx.stroke();
  }

  // Pen tip dot
  epiCtx.fillStyle = "#9ecaff";
  epiCtx.beginPath();
  epiCtx.arc(cx + rx * scale, cy - ry * scale, 3.2, 0, TAU);
  epiCtx.fill();
}

// ============================================================================
// API & PURE SHOWCASE UI WIRING
// ============================================================================
async function refreshRigList(selectName = null) {
  const res = await fetch("/api/rigs");
  const data = await res.json();
  state.rigsList = data.rigs || [];

  rigSelector.innerHTML = "";
  for (const item of state.rigsList) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "m3-rig-pill";
    btn.textContent = item.displayName;
    btn.dataset.name = item.name;
    btn.addEventListener("click", () => selectRig(item.name));
    rigSelector.appendChild(btn);
  }

  const urlRig = new URLSearchParams(window.location.search).get("rig");
  const target = selectName || urlRig || (state.rig ? state.rig.name : state.rigsList[0]?.name);
  if (target) await selectRig(target);
}

async function selectRig(name) {
  const res = await fetch(`/api/rigs/${encodeURIComponent(name)}`);
  if (!res.ok) return;
  state.rig = await res.json();

  document.querySelectorAll(".m3-rig-pill").forEach((el) => {
    el.classList.toggle("is-active", el.dataset.name === name);
  });

  state.bendMax = state.rig.spine?.maxYawRad || 0.34;
  resetArgonautSpine(state.rig);
}

// Layer filter chips
document.querySelectorAll("[data-layer]").forEach((chip) => {
  chip.addEventListener("click", () => {
    const key = chip.dataset.layer;
    state.layers[key] = !state.layers[key];
    chip.classList.toggle("is-selected", state.layers[key]);
    if (key === "swimPath" && state.rig) resetArgonautSpine(state.rig);
  });
});

// Camera angle presets
const camAngles = {
  iso: { yaw: 0.62, pitch: 0.42, dist: 5.2 },
  top: { yaw: 0.0, pitch: 1.48, dist: 5.4 },
  side: { yaw: Math.PI * 0.5, pitch: 0.06, dist: 5.0 },
  front: { yaw: 0.0, pitch: 0.08, dist: 4.8 },
};
document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-cam]").forEach((b) => b.classList.remove("is-active"));
    btn.classList.add("is-active");
    const p = camAngles[btn.dataset.cam];
    state.cam.targetYaw = p.yaw;
    state.cam.targetPitch = p.pitch;
    state.cam.targetDist = p.dist;
  });
});
document.getElementById("btn-reset-cam").addEventListener("click", () => {
  Object.assign(state.cam, { targetYaw: 0.62, targetPitch: 0.42, targetDist: 5.2 });
});

// Orbit & Zoom mouse controls on 3D canvas
canvas3d.addEventListener("pointerdown", (e) => {
  state.cam.dragging = true;
  state.cam.lastX = e.clientX;
  state.cam.lastY = e.clientY;
  canvas3d.setPointerCapture(e.pointerId);
});
canvas3d.addEventListener("pointermove", (e) => {
  if (!state.cam.dragging) return;
  const dx = e.clientX - state.cam.lastX;
  const dy = e.clientY - state.cam.lastY;
  state.cam.lastX = e.clientX;
  state.cam.lastY = e.clientY;
  state.cam.targetYaw -= dx * 0.008;
  state.cam.targetPitch = Math.max(-1.45, Math.min(1.50, state.cam.targetPitch + dy * 0.008));
});
canvas3d.addEventListener("pointerup", () => { state.cam.dragging = false; });
canvas3d.addEventListener("wheel", (e) => {
  e.preventDefault();
  state.cam.targetDist = Math.max(2.2, Math.min(12.0, state.cam.targetDist + e.deltaY * 0.004));
}, { passive: false });

// Keyboard spacebar play/pause
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && e.target.tagName !== "BUTTON" && e.target.tagName !== "INPUT") {
    e.preventDefault();
    btnPlay.click();
  }
});

// Playback controls
btnPlay.addEventListener("click", () => {
  state.playing = !state.playing;
  iconPlay.src = state.playing ? "/icons/pause.svg" : "/icons/play_arrow.svg";
});
scrubPhase.addEventListener("input", () => {
  state.playing = false;
  iconPlay.src = "/icons/play_arrow.svg";
  state.phase = Number(scrubPhase.value) / 1000;
});

// ============================================================================
// MAIN 60 FPS ANIMATION LOOP
// ============================================================================
let lastTs = performance.now();
let fpsFrames = 0;
let fpsAccum = 0;

function tick(ts) {
  const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
  lastTs = ts;

  fpsFrames++;
  fpsAccum += dt;
  if (fpsAccum >= 0.6) {
    statFps.textContent = `${Math.round(fpsFrames / fpsAccum)} fps`;
    fpsFrames = 0;
    fpsAccum = 0;
  }

  if (state.rig) {
    if (state.playing) {
      const hz = (state.rig.cycleSpeedHz || 0.5) * state.speedScale;
      state.phase = (state.phase + dt * hz) % 1.0;
      scrubPhase.value = String(Math.round(state.phase * 1000));
    }
    phaseReadout.textContent = `t = ${state.phase.toFixed(2)}`;
    stepArgonautSpine3D(state.rig, dt);
    render3DScene();
    renderEpicycles();
  }

  requestAnimationFrame(tick);
}

// Boot
async function boot() {
  const h = await fetch("/api/health").then((r) => r.json()).catch(() => null);
  if (h?.capabilities) {
    const capText = h.capabilities.yt_dlp && h.capabilities.ffmpeg ? "Link Vídeo + MCP OK" : "MCP pronto";
    document.getElementById("mcp-status").textContent = capText;
  }
  await refreshRigList();
  requestAnimationFrame(tick);
}
boot();
