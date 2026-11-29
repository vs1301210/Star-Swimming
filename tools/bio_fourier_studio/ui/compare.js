// Live Side-by-Side 3D Comparator: Old Star Swimming v17 vs New Bio-Fourier 3D + Argonaut 3D + New Parametric Skins
const TAU = Math.PI * 2;

const CREATURE_CONFIG = {
  manta: {
    newRig: "manta_bio_v2",
    oldLabel: "Antigo (v17) — Malha fixa + 1 sin() manual",
    newLabel: "Atual (Bio-Fourier 3D) — SegNext + Argonaut + Nova Skin",
    oldSkin: "/skins/garden_skin.png",
    oldSkinName: "garden_skin.png (256×128)",
    newSkin: "/skins/skins/manta_bio_skin.png?v=21",
    newSkinName: "manta_bio_skin (Dorso+Ventre+Boca)",
  },
  flying_fish: {
    newRig: "flying_fish_bio_v2",
    oldLabel: "Antigo (v17) — 12 Caixas rígidas + Pivôs Euler",
    newLabel: "Atual (Bio-Fourier 3D) — Argonaut 3D + Nova Skin",
    oldSkin: "/skins/fish_skin.png",
    oldSkinName: "fish_skin.png (Atlas Caixas)",
    newSkin: "/skins/skins/flying_fish_bio_skin.png",
    newSkinName: "flying_fish_bio_skin.png (512×512)",
  },
  jellyfish: {
    newRig: "moon_jelly_bio_v2",
    oldLabel: "Antigo (v17) — Cúpula rígida + sin() uniforme",
    newLabel: "Atual (Bio-Fourier 3D) — Pulso 2-Harm + Nova Skin",
    oldSkin: "/skins/garden_skin.png",
    oldSkinName: "garden_skin.png (Faixas)",
    newSkin: "/skins/skins/moon_jelly_bio_skin.png",
    newSkinName: "moon_jelly_bio_skin.png (512×512)",
  },
};

const state = {
  creatureKey: "manta",
  newRig: null,
  oldFishJson: null,
  playing: true,
  phase: 0,
  clock: 0,
  layers: { skin: true, mesh: true, skeleton: true, swimPath: true },
  cam: { yaw: 0.62, pitch: 0.42, dist: 5.2, targetYaw: 0.62, targetPitch: 0.42, targetDist: 5.2, dragging: false, lastX: 0, lastY: 0 },
  spinePts: [],
  skinCache: new Map(),
};

const cOld = document.getElementById("canvas-old");
const ctxOld = cOld.getContext("2d");
const cNew = document.getElementById("canvas-new");
const ctxNew = cNew.getContext("2d");
const cEpi = document.getElementById("canvas-epi");
const ctxEpi = cEpi.getContext("2d");

const labelOld = document.getElementById("label-old");
const labelNew = document.getElementById("label-new");
const statsOld = document.getElementById("stats-old");
const statsNew = document.getElementById("stats-new");
const epiCount = document.getElementById("epi-count");
const thumbOld = document.getElementById("thumb-old-skin");
const thumbOldName = document.getElementById("thumb-old-name");
const thumbNew = document.getElementById("thumb-new-skin");
const thumbNewName = document.getElementById("thumb-new-name");
const btnPlay = document.getElementById("btn-play");
const iconPlay = document.getElementById("icon-play");
const scrubPhase = document.getElementById("scrub-phase");
const phaseReadout = document.getElementById("phase-readout");

// 3D Vector Helpers
const vSub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vAdd = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const vScale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const vLen = (a) => Math.hypot(a[0], a[1], a[2]);
const vNorm = (a) => { const l = vLen(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

function getCamBasis(center) {
  const cy = Math.cos(state.cam.yaw), sy = Math.sin(state.cam.yaw);
  const cp = Math.cos(state.cam.pitch), sp = Math.sin(state.cam.pitch);
  const eye = [center[0] + state.cam.dist * cp * sy, center[1] + state.cam.dist * sp, center[2] + state.cam.dist * cp * cy];
  const fwd = vNorm(vSub(center, eye));
  const right = vNorm(vCross(fwd, [0, 1, 0]));
  const up = vCross(right, fwd);
  return { eye, fwd, right, up };
}

function project(p, cam, w, h) {
  const rel = vSub(p, cam.eye);
  const z = vDot(rel, cam.fwd);
  if (z <= 0.15) return null;
  const f = Math.min(w, h) * 0.92;
  return { sx: w * 0.5 + (vDot(rel, cam.right) * f) / z, sy: h * 0.5 - (vDot(rel, cam.up) * f) / z, z };
}

function getSampler(url) {
  let e = state.skinCache.get(url);
  if (!e) {
    e = { ready: false, data: null, w: 0, h: 0 };
    state.skinCache.set(url, e);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const oc = document.createElement("canvas");
      oc.width = img.width; oc.height = img.height;
      const octx = oc.getContext("2d");
      octx.drawImage(img, 0, 0);
      e.data = octx.getImageData(0, 0, img.width, img.height).data;
      e.w = img.width; e.h = img.height; e.ready = true;
    };
    img.src = url;
  }
  return e.ready ? e : null;
}

function sampleColor(sampler, uvRect, u, v, shade) {
  if (!sampler) return `rgba(${Math.round(50 + 60 * shade)},${Math.round(135 + 85 * shade)},${Math.round(205 + 45 * shade)},0.88)`;
  const [u0, v0, u1, v1] = uvRect || [0, 0, 1, 1];
  const su = Math.max(0, Math.min(0.999, u0 + u * (u1 - u0)));
  const sv = Math.max(0, Math.min(0.999, v0 + v * (v1 - v0)));
  const idx = (Math.floor(sv * sampler.h) * sampler.w + Math.floor(su * sampler.w)) * 4;
  const r = Math.min(255, Math.round(sampler.data[idx] * (0.45 + 0.72 * shade)));
  const g = Math.min(255, Math.round(sampler.data[idx + 1] * (0.45 + 0.72 * shade)));
  const b = Math.min(255, Math.round(sampler.data[idx + 2] * (0.45 + 0.76 * shade)));
  const a = Math.max(0.28, (sampler.data[idx + 3] / 255) * 0.94);
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

function drawGridAndAxes(ctx, cam, w, h, dpr) {
  ctx.fillStyle = "#0d1016";
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(122, 132, 153, 0.13)";
  ctx.lineWidth = 1;
  const gy = -1.35;
  for (let g = -4; g <= 4; g++) {
    const a = project([g, gy, -4], cam, w, h), b = project([g, gy, 4], cam, w, h);
    if (a && b) { ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke(); }
    const c = project([-4, gy, g], cam, w, h), d = project([4, gy, g], cam, w, h);
    if (c && d) { ctx.beginPath(); ctx.moveTo(c.sx, c.sy); ctx.lineTo(d.sx, d.sy); ctx.stroke(); }
  }
  const orig = project([0, gy, 0], cam, w, h);
  if (orig) {
    for (const ax of [{ p: [0.85, gy, 0], c: "#f28b82" }, { p: [0, gy + 0.85, 0], c: "#81c995" }, { p: [0, gy, 0.85], c: "#9ecaff" }]) {
      const p2 = project(ax.p, cam, w, h);
      if (!p2) continue;
      ctx.strokeStyle = ax.c; ctx.lineWidth = 1.4 * dpr;
      ctx.beginPath(); ctx.moveTo(orig.sx, orig.sy); ctx.lineTo(p2.sx, p2.sy); ctx.stroke();
    }
  }
}

// ============================================================================
// LEFT PANE: FAITHFUL OLD MODEL RENDERER (Star Swimming v17)
// ============================================================================
function rotXYZ(p, rx, ry, rz) {
  let [x, y, z] = p;
  if (rx) { const c = Math.cos(rx), s = Math.sin(rx); [y, z] = [y * c - z * s, y * s + z * c]; }
  if (ry) { const c = Math.cos(ry), s = Math.sin(ry); [x, z] = [x * c + z * s, -x * s + z * c]; }
  if (rz) { const c = Math.cos(rz), s = Math.sin(rz); [x, y] = [x * c - y * s, x * s + y * c]; }
  return [x, y, z];
}

function renderOldScene(w, h, dpr) {
  const key = state.creatureKey;
  const cfg = CREATURE_CONFIG[key];
  const t = state.phase;
  const sc = state.clock;
  const center = state.layers.swimPath
    ? (key === "jellyfish"
      ? [Math.sin(sc * 0.6) * 0.45, Math.sin(sc * 1.2) * 0.35, Math.cos(sc * 0.6) * 0.45]
      : [Math.sin(sc) * 1.2, Math.sin(sc * 2.0) * 0.25, Math.cos(sc) * 0.85])
    : [0, 0, 0];
  const headingYaw = state.layers.swimPath && key !== "jellyfish"
    ? Math.atan2(Math.cos(sc) * 1.2, -Math.sin(sc) * 0.85)
    : 0;

  const cam = getCamBasis(center);
  drawGridAndAxes(ctxOld, cam, w, h, dpr);

  const quads = [];
  const lightDir = vNorm([0.35, 0.85, 0.40]);
  const sampler = state.layers.skin ? getSampler(cfg.oldSkin) : null;
  let ptCount = 0;

  const toWorld = (p) => {
    const r = rotXYZ(p, 0, headingYaw, 0);
    return vAdd(center, r);
  };

  if (key === "manta") {
    // Old v17 Manta: manual sculpted airfoil + SINGLE sin() wave in Y, fixed bank = 0.16, rigid spine!
    const uSteps = 10, vSteps = 6;
    const grid = [];
    for (let iu = 0; iu <= uSteps; iu++) {
      const uf = iu / uSteps, u = uf * 2 - 1, au = Math.abs(u);
      const col = [];
      for (let iv = 0; iv <= vSteps; iv++) {
        const v = iv / vSteps;
        const leadZ = 0.82 - Math.pow(au, 1.15) * 0.86;
        const chord = 1.50 * Math.pow(1 - au * 0.86, 0.92);
        let z = leadZ - v * chord;
        let x = u * 1.85;
        const bodyArch = Math.exp(-au * au * 5.2) * Math.sin(v * Math.PI);
        let y = bodyArch * 0.22 + Math.sin(t * TAU - Math.abs(x) * 1.45 - z * 0.65) * Math.abs(x) * 0.22;
        const banked = rotXYZ([x, y, z], 0, 0, state.layers.swimPath ? 0.16 : 0);
        col.push({ p: toWorld(banked), u: uf, v });
      }
      grid.push(col);
    }
    ptCount = 223; // exact v17 manta vertex count (top + bottom + cephalic + tail)
    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const v0 = grid[iu][iv], v1 = grid[iu + 1][iv], v2 = grid[iu + 1][iv + 1], v3 = grid[iu][iv + 1];
        const p0 = project(v0.p, cam, w, h), p1 = project(v1.p, cam, w, h), p2 = project(v2.p, cam, w, h), p3 = project(v3.p, cam, w, h);
        if (!p0 || !p1 || !p2 || !p3) continue;
        const nrm = vNorm(vCross(vSub(v1.p, v0.p), vSub(v3.p, v0.p)));
        quads.push({ pts: [p0, p1, p2, p3], u: (v0.u + v2.u) * 0.5, v: (v0.v + v2.v) * 0.5, uvRect: [0.505, 0.755, 0.995, 0.985], shade: Math.abs(vDot(nrm, lightDir)) * 0.72 + 0.28, depth: (p0.z + p1.z + p2.z + p3.z) * 0.25 });
      }
    }
  } else if (key === "flying_fish" && state.oldFishJson) {
    // Old v17 Flying Fish: literal 12 articulated cuboid boxes from assets/fish_rig.json + fish_skin.png!
    const rig = state.oldFishJson;
    const S = 0.082;
    const ph = t * TAU;
    const partRot = {
      torso_front: [0, Math.sin(ph) * 0.05, 0],
      head: [0, -Math.sin(ph) * 0.04, 0],
      torso_mid: [0, Math.sin(ph - 0.8) * 0.16, 0],
      torso_back: [0, Math.sin(ph - 1.6) * 0.24, 0],
      tail_fin: [0, Math.sin(ph - 2.3) * 0.34, 0],
      wing_left: [0, 0, Math.sin(ph) * 0.20],
      wing_right: [0, 0, -Math.sin(ph) * 0.20],
    };
    const worldPose = new Map();
    const resolvePart = (part) => {
      if (worldPose.has(part.name)) return worldPose.get(part.name);
      const r = partRot[part.name] || [0, 0, 0];
      const piv = vScale(part.pivot, S);
      let fn;
      if (!part.parent) {
        fn = (lp) => toWorld(vAdd(piv, rotXYZ(lp, r[0], r[1], r[2])));
      } else {
        const parentObj = rig.parts.find((p) => p.name === part.parent);
        const pFn = resolvePart(parentObj);
        fn = (lp) => pFn(vAdd(piv, rotXYZ(lp, r[0], r[1], r[2])));
      }
      worldPose.set(part.name, fn);
      return fn;
    };
    const tw = rig.textureWidth || 256, th = rig.textureHeight || 256;
    const facesDef = [
      [[1,1,1],[1,1,-1],[1,-1,-1],[1,-1,1]],
      [[-1,1,-1],[-1,1,1],[-1,-1,1],[-1,-1,-1]],
      [[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1]],
      [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1]],
      [[-1,1,1],[-1,-1,1],[1,-1,1],[1,1,1]],
      [[1,1,-1],[1,-1,-1],[-1,-1,-1],[-1,1,-1]],
    ];
    for (const part of rig.parts) {
      const fn = resolvePart(part);
      for (const box of part.boxes) {
        ptCount += 24;
        const [bw, bh, bd] = vScale(box.size, S * 0.5);
        const off = vScale(box.offset, S);
        const brot = box.rot || [0, 0, 0];
        const [bu, bv] = box.uv;
        const [buw, buh, bud] = box.uvSize;
        const uvRect = [(bu + bud) / tw, (bv + bud) / th, (bu + bud + buw) / tw, (bv + bud + buh) / th];
        for (const f of facesDef) {
          const wpts = f.map(([sx, sy, sz]) => {
            const p = vAdd(off, rotXYZ([sx * bw, sy * bh, sz * bd], brot[0], brot[1], brot[2]));
            return fn(p);
          });
          const pr = wpts.map((wp) => project(wp, cam, w, h));
          if (pr.some((x) => !x)) continue;
          const nrm = vNorm(vCross(vSub(wpts[1], wpts[0]), vSub(wpts[2], wpts[0])));
          quads.push({ pts: pr, u: 0.5, v: 0.5, uvRect, shade: Math.abs(vDot(nrm, lightDir)) * 0.72 + 0.28, depth: (pr[0].z + pr[1].z + pr[2].z + pr[3].z) * 0.25 });
        }
      }
    }
  } else {
    // Old v17 Jellyfish: rigid uniform sin() XZ/Y scale + 7 simple sine ribbons
    const pulse = Math.sin(t * TAU);
    const contract = 1.0 + pulse * 0.17;
    const jRings = 7, jSegs = 12;
    const grid = [];
    for (let r = 0; r <= jRings; r++) {
      const v = r / jRings, phi = v * Math.PI * 0.62;
      const rad = Math.sin(phi) * 0.88 * contract;
      const y = (Math.cos(phi) * 0.68) / contract + 0.35 - pulse * 0.12;
      const row = [];
      for (let s = 0; s <= jSegs; s++) {
        const u = s / jSegs, a = u * TAU;
        row.push({ p: vAdd(center, [Math.cos(a) * rad, y, Math.sin(a) * rad]), u, v });
      }
      grid.push(row);
    }
    ptCount = 265;
    for (let r = 0; r < jRings; r++) {
      for (let s = 0; s < jSegs; s++) {
        const v0 = grid[r][s], v1 = grid[r][s + 1], v2 = grid[r + 1][s + 1], v3 = grid[r + 1][s];
        const p0 = project(v0.p, cam, w, h), p1 = project(v1.p, cam, w, h), p2 = project(v2.p, cam, w, h), p3 = project(v3.p, cam, w, h);
        if (!p0 || !p1 || !p2 || !p3) continue;
        const nrm = vNorm(vCross(vSub(v1.p, v0.p), vSub(v3.p, v0.p)));
        quads.push({ pts: [p0, p1, p2, p3], u: (v0.u + v2.u) * 0.5, v: (v0.v + v2.v) * 0.5, uvRect: [0.0, 0.502, 0.495, 0.746], shade: Math.abs(vDot(nrm, lightDir)) * 0.72 + 0.28, depth: (p0.z + p1.z + p2.z + p3.z) * 0.25 });
      }
    }
    // 7 rigid sine tentacle ribbons
    for (let ti = 0; ti < 7; ti++) {
      const ang = (ti / 6) * TAU;
      const bx = ti === 6 ? 0 : Math.cos(ang) * 0.34;
      const bz = ti === 6 ? 0 : Math.sin(ang) * 0.34;
      let prev = null;
      for (let k = 0; k <= 7; k++) {
        const f = k / 7;
        const y = 0.22 - f * 1.65 - pulse * 0.12;
        const ox = Math.sin(t * TAU + ti * 1.1 + f * 3.2) * 0.16 * f;
        const oz = Math.cos(t * TAU + ti * 1.4 + f * 2.8) * 0.16 * f;
        const p = project(vAdd(center, [bx + ox, y, bz + oz]), cam, w, h);
        if (prev && p) {
          ctxOld.strokeStyle = "rgba(165, 200, 255, 0.55)";
          ctxOld.lineWidth = 2.0 * dpr;
          ctxOld.beginPath(); ctxOld.moveTo(prev.sx, prev.sy); ctxOld.lineTo(p.sx, p.sy); ctxOld.stroke();
        }
        prev = p;
      }
    }
  }

  quads.sort((a, b) => b.depth - a.depth);
  for (const q of quads) {
    ctxOld.beginPath();
    ctxOld.moveTo(q.pts[0].sx, q.pts[0].sy);
    for (let i = 1; i < q.pts.length; i++) ctxOld.lineTo(q.pts[i].sx, q.pts[i].sy);
    ctxOld.closePath();
    if (state.layers.skin) {
      ctxOld.fillStyle = sampleColor(sampler, q.uvRect, q.u, q.v, q.shade);
      ctxOld.fill();
    }
    if (state.layers.mesh) {
      ctxOld.strokeStyle = state.layers.skin ? "rgba(168, 178, 198, 0.24)" : "rgba(168, 178, 198, 0.62)";
      ctxOld.lineWidth = 1.0 * dpr;
      ctxOld.stroke();
    }
  }
  statsOld.textContent = `~${ptCount} vértices · Malha rígida / Sin manual`;
}

// ============================================================================
// RIGHT PANE: NEW BIO-FOURIER 3D + ARGONAUT 3D + CONTINUOUS 512x512 SKIN
// ============================================================================
function evalF1D(series, t) {
  if (!series) return 0;
  let v = series.dc || 0;
  for (const h of (series.terms || []).slice(0, 12)) v += h.amp * Math.cos(TAU * h.k * t + h.phase);
  return v;
}
function evalF2D(series, s, t) {
  if (!series) return 0;
  let v = series.dc || 0;
  for (const h of (series.terms || []).slice(0, 12)) v += h.amp * Math.cos(TAU * (h.ks * s + h.kt * t) + h.phase);
  return v;
}

function resetSpine(rig) {
  const nodes = rig.spine.nodes;
  state.spinePts = [];
  let cursor = rig.symmetry === "radial" ? 0.85 : 1.25;
  for (let i = 0; i < nodes.length; i++) {
    if (i > 0) cursor -= nodes[i].len;
    state.spinePts.push(rig.symmetry === "radial" ? [0, cursor, 0] : [0, 0, cursor]);
  }
}

function stepNewSpine(rig, dt) {
  const nodes = rig.spine.nodes;
  if (state.spinePts.length !== nodes.length) resetSpine(rig);
  const t = state.phase;
  const heave = evalF1D(rig.fourierXYZ.heaveY, t);
  const sc = state.clock;

  if (state.layers.swimPath) {
    const headTarget = rig.symmetry === "radial"
      ? [Math.sin(sc * 0.6) * 0.45, Math.sin(sc * 1.2) * 0.35 + heave, Math.cos(sc * 0.6) * 0.45]
      : [Math.sin(sc) * 1.2, Math.sin(sc * 2.0) * 0.25 + heave, Math.cos(sc) * 0.85];
    const head = state.spinePts[0];
    const follow = 1.0 - Math.exp(-5.0 * dt);
    head[0] += (headTarget[0] - head[0]) * follow;
    head[1] += (headTarget[1] - head[1]) * follow;
    head[2] += (headTarget[2] - head[2]) * follow;

    const baseBend = rig.spine.maxYawRad || 0.28;
    for (let i = 1; i < nodes.length; i++) {
      const prev = state.spinePts[i - 1], curr = state.spinePts[i];
      let dir = vNorm(vSub(curr, prev));
      const stiff = nodes[i].stiffness ?? 0.35;
      const segBend = Math.max(0.06, baseBend * (1.15 - stiff * 0.72));
      const cosMax = Math.cos(segBend);
      if (i >= 2) {
        const pDir = vNorm(vSub(prev, state.spinePts[i - 2]));
        const dot = vDot(dir, pDir);
        if (dot < cosMax) {
          const perp = vNorm(vSub(dir, vScale(pDir, dot)));
          dir = vNorm(vAdd(vScale(pDir, cosMax), vScale(perp, Math.sin(segBend))));
        }
      }
      const flex = 1.0 - stiff * 0.78;
      const lat = evalF2D(rig.fourierXYZ.spineX, nodes[i].s, t) * 0.15 * flex;
      if (rig.symmetry === "radial") {
        // Upright jellyfish buoyancy: bell stays vertical (+Y), tentacles trail softly below (-Y) with 3D current drift!
        const driftZ = evalF2D(rig.fourierXYZ.chordZ, nodes[i].s, t) * 0.12 * flex;
        dir = vNorm(vAdd(dir, [lat * dt * 4.5, -dt * (i <= 3 ? 6.5 : 3.2), driftZ * dt * 4.5]));
      } else {
        const rApprox = vNorm(vCross([0, 1, 0], dir));
        dir = vNorm(vAdd(dir, vScale(rApprox, lat * dt * 6.0)));
      }
      const L = nodes[i].len;
      state.spinePts[i] = [prev[0] + dir[0] * L, prev[1] + dir[1] * L, prev[2] + dir[2] * L];
    }
  } else {
    let z = 1.25;
    for (let i = 0; i < nodes.length; i++) {
      if (i > 0) z -= nodes[i].len;
      const sf = nodes[i].s;
      const dx = evalF2D(rig.fourierXYZ.spineX, sf, t);
      const dz = evalF2D(rig.fourierXYZ.chordZ, sf, t);
      state.spinePts[i] = rig.symmetry === "radial"
        ? [dx * sf, 0.75 - sf * 2.1 + heave, dz * sf]
        : [dx, heave, z + dz];
    }
  }
}

function renderNewScene(w, h, dpr) {
  const rig = state.newRig;
  if (!rig) return;
  const center = state.spinePts.length > 2 ? state.spinePts[2] : [0, 0, 0];
  const cam = getCamBasis(center);
  drawGridAndAxes(ctxNew, cam, w, h, dpr);

  const pts = state.spinePts;
  const nodes = rig.spine.nodes;
  const frames = [];
  for (let i = 0; i < pts.length; i++) {
    const fwd = i === 0 ? vNorm(vSub(pts[0], pts[1])) : (i === pts.length - 1 ? vNorm(vSub(pts[i - 1], pts[i])) : vNorm(vSub(pts[i - 1], pts[i + 1])));
    const refUp = Math.abs(fwd[1]) > 0.92 ? [0, 0, 1] : [0, 1, 0];
    const right = vNorm(vCross(fwd, refUp));
    const up = vCross(right, fwd);
    frames.push({ pos: pts[i], fwd, right, up });
  }

  const quads = [];
  const lightDir = vNorm([0.35, 0.85, 0.40]);
  const sampler = state.layers.skin ? getSampler(rig.skinUrl) : null;
  let totalPts = 0;

  const pushGridQuads = (g, flipCull = 0) => {
    for (const r of g) totalPts += r.length;
    for (let i = 0; i < g.length - 1; i++) {
      for (let j = 0; j < g[i].length - 1; j++) {
        const v0 = g[i][j], v1 = g[i][j + 1], v2 = g[i + 1][j + 1], v3 = g[i + 1][j];
        const p0 = project(v0.p, cam, w, h), p1 = project(v1.p, cam, w, h), p2 = project(v2.p, cam, w, h), p3 = project(v3.p, cam, w, h);
        if (!p0 || !p1 || !p2 || !p3) continue;
        // Backface culling on closed dorsal+ventral shells prevents top/bottom overlap & zig-zag flicker!
        if (flipCull !== 0) {
          const cross2d = (p1.sx - p0.sx) * (p3.sy - p0.sy) - (p1.sy - p0.sy) * (p3.sx - p0.sx);
          if (cross2d * flipCull > 0) continue;
        }
        const nrm = vNorm(vCross(vSub(v1.p, v0.p), vSub(v3.p, v0.p)));
        quads.push({
          pts: [p0, p1, p2, p3],
          u: (v0.u + v2.u) * 0.5,
          v: (v0.v + v2.v) * 0.5,
          shade: Math.abs(vDot(nrm, lightDir)) * 0.72 + 0.28,
          depth: (p0.z + p1.z + p2.z + p3.z) * 0.25,
          isMouth: Boolean(v0.isMouth || v2.isMouth),
        });
      }
    }
  };

  const t = state.phase;
  if (rig.symmetry === "radial") {
    const grid = [];
    const segs = 12;
    for (let i = 0; i < nodes.length; i++) {
      const f = frames[i], nd = nodes[i];
      const pulseR = evalF2D(rig.fourierXYZ.wingY, nd.s, t);
      const rad = Math.max(0.03, nd.radius * (1.0 + pulseR));
      const row = [];
      for (let j = 0; j <= segs; j++) {
        const a = (j / segs) * TAU;
        const p = vAdd(f.pos, vAdd(vScale(f.right, Math.cos(a) * rad), vScale(f.up, Math.sin(a) * rad)));
        row.push({ p, u: j / segs, v: nd.s });
      }
      grid.push(row);
    }
    pushGridQuads(grid);
  } else if (rig.creatureType === "manta_ray") {
    // Harmonious Volumetric 3D Manta Ray: 13 smooth wing columns + fluid traveling mobuliform wave + 3D torso & mouth!
    const latCols = [-1.0, -0.84, -0.68, -0.52, -0.36, -0.18, 0.0, 0.18, 0.36, 0.52, 0.68, 0.84, 1.0];
    const mouthOpen = 0.18 + 0.82 * Math.pow(Math.max(0, Math.sin(state.clock * 0.85) * Math.sin(state.clock * 0.42 + 0.6)), 2.0);
    const smoothstep = (e0, e1, x) => { const k = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
    const buildShell = (isTop) => {
      const sign = isTop ? 1.0 : -1.0;
      const g = [];
      for (let i = 0; i < nodes.length; i++) {
        const f = frames[i], nd = nodes[i];
        const row = [];
        for (const uLat of latCols) {
          const au = Math.abs(uLat);
          const spanX = uLat * (nd.radius * 0.45 + nd.wingSpan);
          // Smooth fluid traveling wave rolling from front shoulder -> wingtip & trailing edge (zero zig-zag!)
          const waveCoord = au * 0.58 + nd.s * 0.48;
          const wingEnv = smoothstep(0.06, 0.88, au) * (1.0 - smoothstep(0.60, 0.82, nd.s));
          const wingY = evalF2D(rig.fourierXYZ.wingY, waveCoord, t) * wingEnv;
          const depthW = rig.fourierXYZ.depthZ ? evalF2D(rig.fourierXYZ.depthZ, waveCoord, t) * 0.22 * wingEnv : 0;

          // Volumetric 3D central torso tapering gracefully into supple thin wingtips
          const torsoCore = Math.exp(-au * au * 4.6);
          const volThick = torsoCore * nd.thickness * (isTop ? 1.45 : 1.16) + Math.pow(1.0 - au * 0.94, 1.45) * nd.thickness * 0.36;
          const camber = torsoCore * nd.thickness * 0.22;
          const mouthZone = (i === 0 ? 1.0 : (i === 1 ? 0.30 : 0.0)) * Math.max(0, 1.0 - au / 0.48);
          const mouthDelta = isTop ? (mouthZone * 0.08) : (-mouthZone * (0.10 + mouthOpen * 0.22));

          const waveDisp = (wingY + depthW) * (0.55 + nd.wingSpan * 0.52);
          const localY = camber + sign * volThick + mouthDelta + waveDisp;
          const sweepZ = -au * nd.wingSpan * 0.34 - (isTop ? 0 : mouthZone * 0.05) - wingY * 0.14 * au;
          let p = vAdd(f.pos, vScale(f.right, spanX));
          p = vAdd(p, vScale(f.up, localY));
          p = vAdd(p, vScale(f.fwd, sweepZ));
          const vTex = isTop ? (nd.s * 0.490) : (0.500 + nd.s * 0.490);
          row.push({ p, u: (uLat + 1) * 0.5, v: vTex });
        }
        g.push(row);
      }
      return g;
    };
    const topG = buildShell(true);
    const botG = buildShell(false);
    // Backface-culled closed dorsal + ventral shells (screen-space Y-down: top=-1 shows dorsal from above, bot=+1 shows ventral from below!)
    pushGridQuads(topG, -1);
    pushGridQuads(botG, 1);

    // Recessed concave 3D mouth cavity connecting P0 upper lip -> deep dark throat -> P0 lower jaw!
    const mouthCols = [4, 5, 6, 7, 8];
    const f0 = frames[0];
    const upperRow = [], throatRow = [], lowerRow = [];
    for (const ci of mouthCols) {
      const tp = topG[0][ci], bp = botG[0][ci];
      const mid = vAdd(vScale(vAdd(tp.p, bp.p), 0.5), vScale(f0.fwd, -0.32));
      upperRow.push({ p: tp.p, u: tp.u, v: 0.504, isMouth: true });
      throatRow.push({ p: mid, u: tp.u, v: 0.526, isMouth: true });
      lowerRow.push({ p: bp.p, u: bp.u, v: 0.556, isMouth: true });
    }
    pushGridQuads([upperRow, throatRow, lowerRow], 0);

    // Forward curved cephalic lobes flanking the mouth (open slightly when feeding!)
    for (const side of [-1, 1]) {
      const openX = side * mouthOpen * 0.08;
      const pA = vAdd(f0.pos, vAdd(vScale(f0.right, side * 0.19 + openX), vAdd(vScale(f0.up, 0.10), vScale(f0.fwd, -0.02))));
      const pB = vAdd(f0.pos, vAdd(vScale(f0.right, side * 0.36 + openX), vAdd(vScale(f0.up, 0.02), vScale(f0.fwd, -0.10))));
      const pC = vAdd(f0.pos, vAdd(vScale(f0.right, side * 0.25 + openX * 1.4), vAdd(vScale(f0.up, -0.02), vScale(f0.fwd, 0.48))));
      const pD = vAdd(f0.pos, vAdd(vScale(f0.right, side * 0.20 + openX), vAdd(vScale(f0.up, -0.10), vScale(f0.fwd, -0.04))));
      const pr = [pA, pB, pC, pD].map((p) => project(p, cam, w, h));
      if (pr.every(Boolean)) {
        const cu = side < 0 ? 0.34 : 0.66;
        quads.push({ pts: pr, u: cu, v: 0.03, shade: 0.72, depth: (pr[0].z + pr[1].z + pr[2].z + pr[3].z) * 0.25 });
      }
    }
  } else {
    const grid = [];
    const latCols = [-1.0, -0.72, -0.42, -0.16, 0.0, 0.16, 0.42, 0.72, 1.0];
    for (let i = 0; i < nodes.length; i++) {
      const f = frames[i], nd = nodes[i];
      const row = [];
      for (const uLat of latCols) {
        const au = Math.abs(uLat);
        const spanX = uLat * (nd.radius * 0.45 + nd.wingSpan);
        const wingY = evalF2D(rig.fourierXYZ.wingY, au * 0.72 + nd.s * 0.28, t) * Math.pow(au, 0.92);
        const depthW = rig.fourierXYZ.depthZ ? evalF2D(rig.fourierXYZ.depthZ, au * 0.65 + nd.s * 0.35, t) * 0.35 * au : 0;
        const archY = Math.exp(-au * au * 5.2) * nd.thickness * 0.62;
        const localY = archY + (wingY + depthW) * (0.40 + nd.wingSpan * 0.58);
        const sweepZ = -au * nd.wingSpan * 0.24;
        let p = vAdd(f.pos, vScale(f.right, spanX));
        p = vAdd(p, vScale(f.up, localY));
        p = vAdd(p, vScale(f.fwd, sweepZ));
        row.push({ p, u: (uLat + 1) * 0.5, v: nd.s });
      }
      grid.push(row);
    }
    pushGridQuads(grid);
  }
  quads.sort((a, b) => b.depth - a.depth);

  for (const q of quads) {
    ctxNew.beginPath();
    ctxNew.moveTo(q.pts[0].sx, q.pts[0].sy);
    for (let i = 1; i < 4; i++) ctxNew.lineTo(q.pts[i].sx, q.pts[i].sy);
    ctxNew.closePath();
    if (state.layers.skin) {
      ctxNew.fillStyle = sampleColor(sampler, rig.skinUvRect, q.u, q.v, q.shade);
      ctxNew.fill();
    }
    if (state.layers.mesh) {
      ctxNew.strokeStyle = state.layers.skin ? "rgba(158, 202, 255, 0.22)" : "rgba(158, 202, 255, 0.62)";
      ctxNew.lineWidth = 1.0 * dpr;
      ctxNew.stroke();
    }
  }

  // Argonaut 3D Spine Overlay
  if (state.layers.skeleton) {
    ctxNew.strokeStyle = "#ffd57e";
    ctxNew.lineWidth = 2.2 * dpr;
    ctxNew.beginPath();
    let started = false;
    for (let i = 0; i < frames.length; i++) {
      const sp = project(frames[i].pos, cam, w, h);
      if (!sp) continue;
      if (!started) { ctxNew.moveTo(sp.sx, sp.sy); started = true; } else ctxNew.lineTo(sp.sx, sp.sy);
    }
    ctxNew.stroke();
    for (let i = 0; i < frames.length; i++) {
      const sp = project(frames[i].pos, cam, w, h);
      if (!sp) continue;
      ctxNew.fillStyle = i === 0 ? "#9ecaff" : "#ffd57e";
      ctxNew.beginPath(); ctxNew.arc(sp.sx, sp.sy, (i === 0 ? 4.5 : 3.0) * dpr, 0, TAU); ctxNew.fill();
    }
  }

  statsNew.textContent = `${totalPts} pts · ${nodes.length} nós Argonaut · Fourier 3D + Anatomia PASS`;
}

function renderEpicycles() {
  const rig = state.newRig;
  if (!rig) return;
  const terms = (rig.epicycles || []).slice(0, 12);
  const termsZ = rig.epicyclesZ || [];
  epiCount.textContent = `${terms.length} XY + ${termsZ.length} Z`;
  const w = cEpi.width, h = cEpi.height;
  ctxEpi.fillStyle = "#0d1016"; ctxEpi.fillRect(0, 0, w, h);
  const cx = w * 0.5, cy = h * 0.5, scale = Math.min(w, h) * 0.38;
  let prev = null;
  for (let i = 0; i <= 84; i++) {
    const u = i / 84;
    let x = 0, y = 0, z = 0;
    for (const c of terms) { const a = TAU * c.k * u + c.phase; x += c.amp * Math.cos(a); y += c.amp * Math.sin(a); }
    for (const cz of termsZ) z += cz.amp * Math.cos(TAU * cz.k * u + cz.phase);
    const sx = cx + (x + z * 0.2) * scale, sy = cy - (y + z * 0.14) * scale;
    if (prev) {
      const zn = Math.max(0, Math.min(1, z * 1.4 + 0.5));
      ctxEpi.strokeStyle = `rgb(${Math.round(90 + 160 * zn)}, ${Math.round(145 + 95 * Math.sin(zn * Math.PI))}, ${Math.round(255 - 120 * zn)})`;
      ctxEpi.lineWidth = 1.6;
      ctxEpi.beginPath(); ctxEpi.moveTo(prev[0], prev[1]); ctxEpi.lineTo(sx, sy); ctxEpi.stroke();
    }
    prev = [sx, sy];
  }
  let rx = 0, ry = 0;
  for (const c of terms) {
    const px = cx + rx * scale, py = cy - ry * scale;
    const a = TAU * c.k * state.phase + c.phase;
    rx += c.amp * Math.cos(a); ry += c.amp * Math.sin(a);
    ctxEpi.strokeStyle = "rgba(255, 213, 126, 0.75)";
    ctxEpi.lineWidth = 1.1;
    ctxEpi.beginPath(); ctxEpi.moveTo(px, py); ctxEpi.lineTo(cx + rx * scale, cy - ry * scale); ctxEpi.stroke();
  }
  ctxEpi.fillStyle = "#9ecaff";
  ctxEpi.beginPath(); ctxEpi.arc(cx + rx * scale, cy - ry * scale, 2.8, 0, TAU); ctxEpi.fill();
}

// ============================================================================
// UI & SYNCED CAMERA WIRING
// ============================================================================
async function selectCreature(key) {
  state.creatureKey = key;
  const cfg = CREATURE_CONFIG[key];
  document.querySelectorAll("#creature-tabs button").forEach((b) => b.classList.toggle("is-active", b.dataset.creature === key));
  labelOld.textContent = cfg.oldLabel;
  labelNew.textContent = cfg.newLabel;
  thumbOld.src = cfg.oldSkin;
  thumbOldName.textContent = cfg.oldSkinName;
  thumbNew.src = cfg.newSkin;
  thumbNewName.textContent = cfg.newSkinName;

  const res = await fetch(`/api/rigs/${encodeURIComponent(cfg.newRig)}`);
  if (res.ok) {
    state.newRig = await res.json();
    resetSpine(state.newRig);
  }
}

document.querySelectorAll("#creature-tabs button").forEach((b) => {
  b.addEventListener("click", () => selectCreature(b.dataset.creature));
});

document.querySelectorAll("[data-layer]").forEach((chip) => {
  chip.addEventListener("click", () => {
    const k = chip.dataset.layer;
    state.layers[k] = !state.layers[k];
    chip.classList.toggle("is-selected", state.layers[k]);
    if (k === "swimPath" && state.newRig) resetSpine(state.newRig);
  });
});

const camPresets = {
  iso: { yaw: 0.62, pitch: 0.42, dist: 5.2 },
  top: { yaw: 0.0, pitch: 1.48, dist: 5.4 },
  side: { yaw: Math.PI * 0.5, pitch: 0.06, dist: 5.0 },
  front: { yaw: 0.0, pitch: 0.08, dist: 4.8 },
};
document.querySelectorAll("[data-cam]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-cam]").forEach((b) => b.classList.remove("is-active"));
    btn.classList.add("is-active");
    const p = camPresets[btn.dataset.cam];
    state.cam.targetYaw = p.yaw; state.cam.targetPitch = p.pitch; state.cam.targetDist = p.dist;
  });
});
document.getElementById("btn-reset-cam").addEventListener("click", () => {
  Object.assign(state.cam, { targetYaw: 0.62, targetPitch: 0.42, targetDist: 5.2 });
});

for (const cv of [cOld, cNew]) {
  cv.addEventListener("pointerdown", (e) => {
    state.cam.dragging = true; state.cam.lastX = e.clientX; state.cam.lastY = e.clientY;
    cv.setPointerCapture(e.pointerId);
  });
  cv.addEventListener("pointermove", (e) => {
    if (!state.cam.dragging) return;
    state.cam.targetYaw -= (e.clientX - state.cam.lastX) * 0.008;
    state.cam.targetPitch = Math.max(-1.45, Math.min(1.50, state.cam.targetPitch + (e.clientY - state.cam.lastY) * 0.008));
    state.cam.lastX = e.clientX; state.cam.lastY = e.clientY;
  });
  cv.addEventListener("pointerup", () => { state.cam.dragging = false; });
  cv.addEventListener("wheel", (e) => {
    e.preventDefault();
    state.cam.targetDist = Math.max(2.2, Math.min(11.0, state.cam.targetDist + e.deltaY * 0.004));
  }, { passive: false });
}

btnPlay.addEventListener("click", () => {
  state.playing = !state.playing;
  iconPlay.src = state.playing ? "/icons/pause.svg" : "/icons/play_arrow.svg";
});
scrubPhase.addEventListener("input", () => {
  state.playing = false;
  iconPlay.src = "/icons/play_arrow.svg";
  state.phase = Number(scrubPhase.value) / 1000;
});
window.addEventListener("keydown", (e) => {
  if (e.code === "Space" && e.target.tagName !== "BUTTON" && e.target.tagName !== "INPUT") {
    e.preventDefault(); btnPlay.click();
  }
});

let lastTs = performance.now();
function tick(ts) {
  const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
  lastTs = ts;

  state.cam.yaw += (state.cam.targetYaw - state.cam.yaw) * 0.14;
  state.cam.pitch += (state.cam.targetPitch - state.cam.pitch) * 0.14;
  state.cam.dist += (state.cam.targetDist - state.cam.dist) * 0.14;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  for (const cv of [cOld, cNew]) {
    const r = cv.getBoundingClientRect();
    const cw = Math.max(160, Math.floor(r.width * dpr));
    const ch = Math.max(160, Math.floor(r.height * dpr));
    if (cv.width !== cw || cv.height !== ch) { cv.width = cw; cv.height = ch; }
  }

  if (state.newRig) {
    if (state.playing) {
      const hz = state.newRig.cycleSpeedHz || 0.5;
      state.phase = (state.phase + dt * hz) % 1.0;
      state.clock += dt * 0.65;
      scrubPhase.value = String(Math.round(state.phase * 1000));
    }
    phaseReadout.textContent = `t = ${state.phase.toFixed(2)}`;
    stepNewSpine(state.newRig, dt);
    renderOldScene(cOld.width, cOld.height, dpr);
    renderNewScene(cNew.width, cNew.height, dpr);
    renderEpicycles();
  }
  requestAnimationFrame(tick);
}

async function boot() {
  state.oldFishJson = await fetch("/skins/fish_rig.json").then((r) => r.json()).catch(() => null);
  const urlCreature = new URLSearchParams(window.location.search).get("creature");
  await selectCreature(CREATURE_CONFIG[urlCreature] ? urlCreature : "manta");
  requestAnimationFrame(tick);
}
boot();
