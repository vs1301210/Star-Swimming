// Articulated Exocoetidae Flying Fish Rig Loader & Animator
// + Smooth Naturalistic Y-Axis Billboard Abyssal Garden Geometry (assets/garden_skin.png 512x512)

function mat4Mul(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

function mat4FromTRS(out, tx, ty, tz, rx, ry, rz, scale = 1.0) {
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  const r00 = (cy * cz + sy * sx * sz) * scale;
  const r10 = (cx * sz) * scale;
  const r20 = (-sy * cz + cy * sx * sz) * scale;

  const r01 = (-cy * sz + sy * sx * cz) * scale;
  const r11 = (cx * cz) * scale;
  const r21 = (sy * sz + cy * sx * cz) * scale;

  const r02 = (sy * cx) * scale;
  const r12 = (-sx) * scale;
  const r22 = (cy * cx) * scale;

  out[0] = r00; out[1] = r10; out[2] = r20; out[3] = 0;
  out[4] = r01; out[5] = r11; out[6] = r21; out[7] = 0;
  out[8] = r02; out[9] = r12; out[10] = r22; out[11] = 0;
  out[12] = tx; out[13] = ty; out[14] = tz; out[15] = 1;
  return out;
}

function appendSkinBox(buffers, box, tw, th) {
  const [w, h, d] = box.size;
  const [ox, oy, oz] = box.offset;
  const [rotX, rotY, rotZ] = box.rot || [0, 0, 0];
  const [u, v] = box.uv;
  const [uw, uh, ud] = box.uvSize;
  const isOv = box.layer === "overlay" ? 1.0 : 0.0;

  const hx = w * 0.5, hy = h * 0.5, hz = d * 0.5;
  const rotMat = mat4FromTRS(new Float32Array(16), ox, oy, oz, rotX, rotY, rotZ, 1.0);

  const transformPos = (x, y, z) => [
    rotMat[0] * x + rotMat[4] * y + rotMat[8]  * z + rotMat[12],
    rotMat[1] * x + rotMat[5] * y + rotMat[9]  * z + rotMat[13],
    rotMat[2] * x + rotMat[6] * y + rotMat[10] * z + rotMat[14]
  ];
  const transformNrm = (x, y, z) => {
    const nx = rotMat[0] * x + rotMat[4] * y + rotMat[8]  * z;
    const ny = rotMat[1] * x + rotMat[5] * y + rotMat[9]  * z;
    const nz = rotMat[2] * x + rotMat[6] * y + rotMat[10] * z;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  };

  const faces = [
    { rect: [u, v + ud, ud, uh], n: [1, 0, 0], verts: [[hx, hy, hz], [hx, hy, -hz], [hx, -hy, hz], [hx, -hy, -hz]] },
    { rect: [u + ud + uw, v + ud, ud, uh], n: [-1, 0, 0], verts: [[-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, -hz], [-hx, -hy, hz]] },
    { rect: [u + ud, v, uw, ud], n: [0, 1, 0], verts: [[-hx, hy, hz], [hx, hy, hz], [-hx, hy, -hz], [hx, hy, -hz]] },
    { rect: [u + ud + uw, v, uw, ud], n: [0, -1, 0], verts: [[-hx, -hy, hz], [hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz]] },
    { rect: [u + ud, v + ud, uw, uh], n: [0, 0, 1], verts: [[-hx, hy, hz], [hx, hy, hz], [-hx, -hy, hz], [hx, -hy, hz]] },
    { rect: [u + ud + uw + ud, v + ud, uw, uh], n: [0, 0, -1], verts: [[hx, hy, -hz], [-hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz]] }
  ];

  // Small half-texel inset avoids linear bleeding across UV island seams
  const padU = 0.5 / tw;
  const padV = 0.5 / th;

  for (const face of faces) {
    const [rx, ry, rw, rh] = face.rect;
    const u0 = rx / tw + padU, u1 = (rx + rw) / tw - padU;
    const v0 = ry / th + padV, v1 = (ry + rh) / th - padV;
    const uvs = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]];
    const n = transformNrm(face.n[0], face.n[1], face.n[2]);
    const base = buffers.positions.length / 3;

    for (let i = 0; i < 4; i++) {
      const p = transformPos(face.verts[i][0], face.verts[i][1], face.verts[i][2]);
      buffers.positions.push(p[0], p[1], p[2]);
      buffers.normals.push(n[0], n[1], n[2]);
      buffers.uvs.push(uvs[i][0], uvs[i][1]);
      buffers.overlays.push(isOv);
    }

    buffers.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    if (isOv > 0.5) {
      buffers.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
}

export class ArticulatedFishRig {
  constructor(gl, rigJson) {
    this.gl = gl;
    this.scale = rigJson.scale || 0.062;
    this.parts = [];
    this.partMap = new Map();
    this.rootMat = new Float32Array(16);

    const tw = rigJson.textureWidth || 256;
    const th = rigJson.textureHeight || 256;

    for (const partDef of rigJson.parts) {
      const buffers = { positions: [], normals: [], uvs: [], overlays: [], indices: [] };
      for (const box of partDef.boxes) {
        appendSkinBox(buffers, box, tw, th);
      }

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);

      const bindAttr = (loc, data, size) => {
        const buf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, buf);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      };

      bindAttr(0, buffers.positions, 3);
      bindAttr(1, buffers.normals, 3);
      bindAttr(2, buffers.uvs, 2);
      bindAttr(3, buffers.overlays, 1);

      const idxBuf = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(buffers.indices), gl.STATIC_DRAW);
      gl.bindVertexArray(null);

      const node = {
        name: partDef.name,
        parent: partDef.parent,
        pivot: partDef.pivot,
        rot: [0, 0, 0],
        localMat: new Float32Array(16),
        worldMat: new Float32Array(16),
        vao,
        indexCount: buffers.indices.length
      };
      this.parts.push(node);
      this.partMap.set(node.name, node);
    }
  }

  updatePose(fish, time) {
    mat4FromTRS(
      this.rootMat,
      fish.pos[0], fish.pos[1], fish.pos[2],
      -fish.pitch, fish.yaw, fish.roll,
      this.scale
    );

    const ph = fish.swimPhase;
    const amp = fish.pos[1] <= 0 ? 1.0 : 0.34;
    const spread = fish.wingSpread;
    const flap = fish.wingFlap;
    const turnLag = fish.roll * 0.45;

    for (const p of this.parts) {
      p.rot[0] = 0; p.rot[1] = 0; p.rot[2] = 0;
    }

    const setRot = (name, rx, ry, rz) => {
      const p = this.partMap.get(name);
      if (p) { p.rot[0] = rx; p.rot[1] = ry; p.rot[2] = rz; }
    };

    setRot("torso_front", 0, Math.sin(ph) * 0.045 * amp, 0);
    setRot("head", Math.sin(time * 2.2) * 0.025, -Math.sin(ph) * 0.05 * amp - turnLag * 0.25, 0);
    setRot("torso_mid", 0, Math.sin(ph - 0.75) * 0.15 * amp + turnLag * 0.35, 0);
    setRot("torso_back", 0, Math.sin(ph - 1.55) * 0.24 * amp + turnLag * 0.45, 0);
    setRot("tail_base", 0, Math.sin(ph - 2.35) * 0.32 * amp + turnLag * 0.35, 0);
    setRot("tail_fin", 0, Math.sin(ph - 3.15) * 0.44 * amp, 0);

    // Sleek tight underwater tuck alongside body (foldYaw=1.42) -> majestic wide swept glide in air!
    const foldYaw = (1.0 - spread) * 1.42;
    const glideLift = spread * 0.20 + Math.sin(time * 4.4) * flap * 2.5;
    const outerLag = Math.sin(time * 4.4 - 0.9) * flap * 3.4 + spread * 0.10;
    const outerFold = (1.0 - spread) * 0.18;

    setRot("wing_left_inner", -0.04 * spread, foldYaw, glideLift);
    setRot("wing_left_outer", 0, outerFold, outerLag);
    setRot("wing_right_inner", -0.04 * spread, -foldYaw, -glideLift);
    setRot("wing_right_outer", 0, -outerFold, -outerLag);

    const pelFold = (1.0 - spread) * 0.80;
    setRot("pelvic_left", -0.03 * spread, pelFold, -0.06 + glideLift * 0.55);
    setRot("pelvic_right", -0.03 * spread, -pelFold, 0.06 - glideLift * 0.55);

    for (const part of this.parts) {
      mat4FromTRS(
        part.localMat,
        part.pivot[0], part.pivot[1], part.pivot[2],
        part.rot[0], part.rot[1], part.rot[2],
        1.0
      );
      if (part.parent && this.partMap.has(part.parent)) {
        mat4Mul(part.worldMat, this.partMap.get(part.parent).worldMat, part.localMat);
      } else {
        mat4Mul(part.worldMat, this.rootMat, part.localMat);
      }
    }
  }
}

// ============================================================================
// SMOOTH NATURALISTIC ABYSSAL GARDEN (assets/garden_skin.png 512x512 LINEAR)
//   [0..0.5, 0..0.5]:     Kelp Frond (subdivided Y-billboard ribbon)
//   [0.5..1.0, 0..0.5]:   Oasis Coral & Sea Anemone (subdivided Y-billboard)
//   [0..0.5, 0.5..1.0]:   Bioluminescent Jellyfish (subdivided pulsing Y-billboard)
//   [0.5..1.0, 0.5..0.75]:Schooling Fish Species A [0.50..0.75] & B [0.75..1.00]
//   [0.5..1.0, 0.75..1.0]:Spotted Abyssal Manta Ray
// ============================================================================
function createSeededRand(seed = 98765) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function buildSubdividedBillboard(wHalf, yMin, yMax, segsX, segsY) {
  const positions = [], normals = [], uvs = [], indices = [];
  for (let iy = 0; iy <= segsY; iy++) {
    const ty = iy / segsY;
    const y = yMin + (yMax - yMin) * ty;
    const v = 1.0 - ty; // top = v=0, bottom = v=1
    for (let ix = 0; ix <= segsX; ix++) {
      const tx = ix / segsX;
      const x = (tx * 2.0 - 1.0) * wHalf;
      positions.push(x, y, 0.0);
      normals.push(0.0, 0.25, 1.0);
      uvs.push(tx, v);
    }
  }
  const stride = segsX + 1;
  for (let iy = 0; iy < segsY; iy++) {
    for (let ix = 0; ix < segsX; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }
  return { positions, normals, uvs, indices };
}

export function buildKelpForest(gl) {
  const geo = buildSubdividedBillboard(0.70, 0.0, 1.0, 1, 10);

  const count = 300;
  const rand = createSeededRand(4211);
  const instData = new Float32Array(count * 4);
  const clusters = 36;
  const clusterCenters = [];
  for (let c = 0; c < clusters; c++) {
    clusterCenters.push([(rand() - 0.5) * 84, (rand() - 0.5) * 84]);
  }
  for (let i = 0; i < count; i++) {
    const cc = clusterCenters[i % clusters];
    instData[i * 4]     = cc[0] + (rand() - 0.5) * 8.5;
    instData[i * 4 + 1] = cc[1] + (rand() - 0.5) * 8.5;
    instData[i * 4 + 2] = 5.5 + rand() * 5.8;
    instData[i * 4 + 3] = rand();
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const pBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.positions), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const nBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.normals), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  const uvBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geo.uvs), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

  const iBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, iBuf);
  gl.bufferData(gl.ARRAY_BUFFER, instData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(3, 1);

  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(geo.indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, indexCount: geo.indices.length, instanceCount: count };
}

function createInstancedLifeVao(gl, positions, normals, uvs, indices, instPos, instMeta, count) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const pb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const nb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, nb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  const uvb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uvb);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, 0, 0);

  const ipb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ipb);
  gl.bufferData(gl.ARRAY_BUFFER, instPos, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(3, 1);

  const imb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, imb);
  gl.bufferData(gl.ARRAY_BUFFER, instMeta, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(4, 1);

  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, indexCount: indices.length, instanceCount: count };
}

export function buildAbyssalWildlife(gl, bioRigs = {}) {
  const rand = createSeededRand(7741);

  // 1) Multi-Species Schooling Reef Fish (u in [0.50..0.75] or +0.25 in shader, v in [0.50..0.75])
  const fishPos = [
    0, 0, 0.55,
    0.13, 0, 0.05,
    -0.13, 0, 0.05,
    0, 0.16, 0.05,
    0, -0.14, 0.05,
    0, 0, -0.45,
    0, 0.24, -0.78,
    0, -0.24, -0.78
  ];
  const fishNrm = [
    0, 0, 1,  1, 0, 0,  -1, 0, 0,  0, 1, 0,
    0, -1, 0,  0, 0, -1,  1, 0, 0,  1, 0, 0
  ];
  const fishUvs = [
    0.50, 0.625,
    0.59, 0.625,
    0.59, 0.625,
    0.59, 0.505,
    0.59, 0.745,
    0.69, 0.625,
    0.745, 0.505,
    0.745, 0.745
  ];
  const fishIdx = [
    0,1,3, 0,3,2, 0,4,1, 0,2,4,
    5,3,1, 5,2,3, 5,1,4, 5,4,2,
    5,6,7
  ];
  const fCount = 128;
  const fInstPos = new Float32Array(fCount * 4);
  const fInstMeta = new Float32Array(fCount * 4);
  const schools = 10;
  const schoolCenters = [];
  for (let s = 0; s < schools; s++) {
    schoolCenters.push([(rand() - 0.5) * 76, -3.5 - rand() * 11.0, (rand() - 0.5) * 76, 5.2 + rand() * 5.2, 0.28 + rand() * 0.20]);
  }
  for (let i = 0; i < fCount; i++) {
    const sc = schoolCenters[i % schools];
    fInstPos[i * 4]     = sc[0] + (rand() - 0.5) * 4.5;
    fInstPos[i * 4 + 1] = sc[1] + (rand() - 0.5) * 2.6;
    fInstPos[i * 4 + 2] = sc[2] + (rand() - 0.5) * 4.5;
    fInstPos[i * 4 + 3] = 0.0;
    fInstMeta[i * 4]     = (i % schools) * 0.13 + (rand() - 0.5) * 0.06;
    fInstMeta[i * 4 + 1] = 0.50 + rand() * 0.36;
    fInstMeta[i * 4 + 2] = sc[4];
    fInstMeta[i * 4 + 3] = sc[3] + (rand() - 0.5) * 1.6;
  }
  const schoolBatch = createInstancedLifeVao(gl, fishPos, fishNrm, fishUvs, fishIdx, fInstPos, fInstMeta, fCount);

  // 2) BIO-FOURIER 3D MOON JELLYFISH (parametric upright radial shell + luminous filaments -> assets/skins/moon_jelly_bio_skin.png)
  //    Continuous polar UV: u in [0..1] (360°), v = nd.s in [0..1] (apex P0 -> margin P3 -> trailing oral column P9)
  const jPos = [], jNrm = [], jUvs = [], jIdx = [];
  const jellyNodes = bioRigs?.jellyBioRig?.spine?.nodes?.length >= 4
    ? bioRigs.jellyBioRig.spine.nodes
    : [
        { s: 0.00, len: 0.00, radius: 0.19, stiffness: 0.78 },
        { s: 0.11, len: 0.24, radius: 0.54, stiffness: 0.71 },
        { s: 0.22, len: 0.24, radius: 0.74, stiffness: 0.65 },
        { s: 0.33, len: 0.24, radius: 0.79, stiffness: 0.58 },
        { s: 0.44, len: 0.24, radius: 0.50, stiffness: 0.24 },
        { s: 0.56, len: 0.24, radius: 0.43, stiffness: 0.21 },
        { s: 0.67, len: 0.24, radius: 0.36, stiffness: 0.18 },
        { s: 0.78, len: 0.24, radius: 0.29, stiffness: 0.15 },
        { s: 0.89, len: 0.24, radius: 0.22, stiffness: 0.12 },
        { s: 1.00, len: 0.24, radius: 0.15, stiffness: 0.09 },
      ];
  const jSegs = 16;
  // Build closed apex cap + parametric radial stations directly from Bio-Fourier spine nodes
  const jStationYs = [];
  let yCur = 0.72;
  for (let r = 0; r < jellyNodes.length; r++) {
    if (r > 0) yCur -= (jellyNodes[r].len || 0.24) * 0.92;
    jStationYs.push(yCur);
  }
  for (let r = 0; r < jellyNodes.length; r++) {
    const nd = jellyNodes[r];
    const v = nd.s;
    const rad = Math.max(0.04, nd.radius * 0.92);
    const y = jStationYs[r];
    for (let s = 0; s <= jSegs; s++) {
      const u = s / jSegs;
      const a = u * Math.PI * 2;
      const scallop = (v >= 0.30 && v <= 0.46) ? Math.sin(a * 8.0) * 0.032 : 0.0;
      const px = Math.cos(a) * rad;
      const pz = Math.sin(a) * rad;
      const ny = r === 0 ? 0.95 : (r <= 3 ? 0.55 - r * 0.18 : 0.08);
      const nl = Math.hypot(Math.cos(a), ny, Math.sin(a)) || 1;
      jPos.push(px, y + scallop, pz);
      jNrm.push(Math.cos(a) / nl, ny / nl, Math.sin(a) / nl);
      jUvs.push(u, v);
    }
  }
  const jStride = jSegs + 1;
  for (let r = 0; r < jellyNodes.length - 1; r++) {
    for (let s = 0; s < jSegs; s++) {
      const a = r * jStride + s, b = a + jStride;
      jIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // 6 delicate inner trailing filaments synchronized to the same continuous polar UV
  for (let t = 0; t < 6; t++) {
    const uFrac = t / 6;
    const ang = uFrac * Math.PI * 2;
    const tx = Math.cos(ang) * 0.24;
    const tz = Math.sin(ang) * 0.24;
    const base = jPos.length / 3;
    const tSegs = 6;
    for (let k = 0; k <= tSegs; k++) {
      const frac = k / tSegs;
      const v = 0.44 + frac * 0.55;
      const y = jStationYs[3] - frac * 1.65;
      const w = 0.055 * (1.0 - frac * 0.5);
      const nx = -Math.sin(ang);
      const nz = Math.cos(ang);
      jPos.push(tx - nx * w, y, tz - nz * w, tx + nx * w, y, tz + nz * w);
      jNrm.push(Math.cos(ang), 0.12, Math.sin(ang), Math.cos(ang), 0.12, Math.sin(ang));
      jUvs.push(uFrac, v, Math.min(0.995, uFrac + 0.06), v);
    }
    for (let k = 0; k < tSegs; k++) {
      const a = base + k * 2;
      jIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const jCount = 32;
  const jInstPos = new Float32Array(jCount * 4);
  const jInstMeta = new Float32Array(jCount * 4);
  for (let i = 0; i < jCount; i++) {
    jInstPos[i * 4]     = (rand() - 0.5) * 80;
    jInstPos[i * 4 + 1] = -3.0 - rand() * 13.5;
    jInstPos[i * 4 + 2] = (rand() - 0.5) * 80;
    jInstPos[i * 4 + 3] = 1.0;
    jInstMeta[i * 4]     = rand();
    jInstMeta[i * 4 + 1] = 0.85 + rand() * 0.85;
    jInstMeta[i * 4 + 2] = 0.16;
    jInstMeta[i * 4 + 3] = 2.0;
  }
  const jellyBatch = createInstancedLifeVao(gl, jPos, jNrm, jUvs, jIdx, jInstPos, jInstMeta, jCount);

  // 3) BIO-FOURIER 3D ABYSSAL MANTA RAYS (Argonaut 10-node anatomy + SegNext 3D Fourier -> assets/skins/manta_bio_skin.png)
  //    Continuous UV: u in [0..1] (left tip -> spine -> right tip), v = nd.s in [0..1] (cephalic P0 -> delta P3 -> whip tail P9)
  const mPos = [], mNrm = [], mUvs = [], mIdx = [];
  const mantaNodes = bioRigs?.mantaBioRig?.spine?.nodes?.length >= 4
    ? bioRigs.mantaBioRig.spine.nodes
    : [
        { s: 0.00, len: 0.00, radius: 0.14, thickness: 0.09, wingSpan: 0.24, stiffness: 0.84 },
        { s: 0.11, len: 0.29, radius: 0.22, thickness: 0.13, wingSpan: 0.72, stiffness: 0.80 },
        { s: 0.22, len: 0.29, radius: 0.34, thickness: 0.20, wingSpan: 1.46, stiffness: 0.72 },
        { s: 0.33, len: 0.29, radius: 0.38, thickness: 0.22, wingSpan: 1.72, stiffness: 0.64 },
        { s: 0.44, len: 0.29, radius: 0.31, thickness: 0.18, wingSpan: 1.48, stiffness: 0.56 },
        { s: 0.56, len: 0.29, radius: 0.19, thickness: 0.11, wingSpan: 0.86, stiffness: 0.48 },
        { s: 0.67, len: 0.29, radius: 0.06, thickness: 0.04, wingSpan: 0.22, stiffness: 0.40 },
        { s: 0.78, len: 0.29, radius: 0.03, thickness: 0.02, wingSpan: 0.05, stiffness: 0.22 },
        { s: 0.89, len: 0.29, radius: 0.02, thickness: 0.015, wingSpan: 0.02, stiffness: 0.16 },
        { s: 1.00, len: 0.29, radius: 0.018, thickness: 0.012, wingSpan: 0.012, stiffness: 0.10 },
      ];

  // 13 smooth lateral columns (6 per wing) -> eliminates polygonal zig-zag on undulating wave crests!
  const latCols = [-1.0, -0.84, -0.68, -0.52, -0.36, -0.18, 0.0, 0.18, 0.36, 0.52, 0.68, 0.84, 1.0];
  const mNodeZs = [];
  let zCur = 1.10;
  for (let i = 0; i < mantaNodes.length; i++) {
    if (i > 0) zCur -= (mantaNodes[i].len || 0.29);
    mNodeZs.push(zCur);
  }

  const appendBioMantaShell = (isTop) => {
    const base = mPos.length / 3;
    const sign = isTop ? 1.0 : -1.0;
    for (let i = 0; i < mantaNodes.length; i++) {
      const nd = mantaNodes[i];
      const baseZ = mNodeZs[i];
      for (let c = 0; c < latCols.length; c++) {
        const uLat = latCols[c];
        const au = Math.abs(uLat);
        const spanX = uLat * (nd.radius * 0.45 + nd.wingSpan);
        const sweepZ = -au * nd.wingSpan * 0.34;

        // Volumetric 3D central torso (au < 0.48) smoothly tapering into supple thin hydrofoil wings!
        const torsoCore = Math.exp(-au * au * 4.6);
        const dorsalBulge = torsoCore * nd.thickness * (isTop ? 1.45 : 1.16);
        const wingFoil = Math.pow(1.0 - au * 0.94, 1.45) * nd.thickness * 0.36;
        const camber = torsoCore * nd.thickness * 0.22;

        // Characteristic front filter-feeding mouth recess at P0 (i === 0, central span |uLat| <= 0.40)
        const mouthZone = (i === 0 ? 1.0 : (i === 1 ? 0.30 : 0.0)) * Math.max(0.0, 1.0 - au / 0.48);
        const mouthLift = isTop ? (mouthZone * 0.08) : (-mouthZone * 0.11);
        const y = camber + sign * (dorsalBulge + wingFoil) + mouthLift;
        const z = baseZ + sweepZ - (isTop ? 0.0 : mouthZone * 0.05);

        const nx = uLat * (isTop ? 0.34 : -0.28);
        const ny = sign * (0.90 - au * 0.10);
        const nz = (0.35 - nd.s) * 0.24 * sign;
        const nl = Math.hypot(nx, ny, nz) || 1;

        mPos.push(spanX, y, z);
        mNrm.push(nx / nl, ny / nl, nz / nl);
        // EXACT 0.500 UV offset between dorsal & ventral so both sides unpack the IDENTICAL wave s!
        const vTex = isTop ? (nd.s * 0.490) : (0.500 + nd.s * 0.490);
        mUvs.push((uLat + 1.0) * 0.5, vTex);
      }
    }
    const cols = latCols.length;
    for (let i = 0; i < mantaNodes.length - 1; i++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = base + i * cols + c;
        const b = a + cols;
        if (isTop) {
          mIdx.push(a, a + 1, b, b, a + 1, b + 1);
        } else {
          mIdx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    return base;
  };
  const topShellBase = appendBioMantaShell(true);
  const botShellBase = appendBioMantaShell(false);

  // Recessed 3D Filter-Feeding Mouth Interior (connects upper P0 lip to lower P0 jaw via concave dark throat!)
  const mouthCols = [4, 5, 6, 7, 8]; // uLat in [-0.36..+0.36] on 13-col grid
  const mBase = mPos.length / 3;
  for (let k = 0; k < mouthCols.length; k++) {
    const ci = mouthCols[k];
    const tIdx = (topShellBase + ci) * 3;
    const bIdx = (botShellBase + ci) * 3;
    const ux = (latCols[ci] + 1.0) * 0.5;
    const tx = mPos[tIdx], ty = mPos[tIdx + 1], tz = mPos[tIdx + 2];
    const bx = mPos[bIdx], by = mPos[bIdx + 1], bz = mPos[bIdx + 2];
    mPos.push(
      tx, ty, tz,
      (tx + bx) * 0.44, (ty + by) * 0.50, tz - 0.34,
      bx, by, bz
    );
    mNrm.push(0, -0.35, 0.94,  0, 0.0, 1.0,  0, 0.35, 0.94);
    mUvs.push(ux, 0.504,  ux, 0.526,  ux, 0.556);
  }
  for (let k = 0; k < mouthCols.length - 1; k++) {
    const a = mBase + k * 3;
    const b = a + 3;
    mIdx.push(a, b, a + 1,  b, b + 1, a + 1);
    mIdx.push(a + 1, b + 1, a + 2,  b + 1, b + 2, a + 2);
  }

  // Sculpted 3D curved forward cephalic fins (left & right horns flanking the filter-feeding mouth!)
  for (const side of [-1, 1]) {
    const cb = mPos.length / 3;
    mPos.push(
      side * 0.19,  0.10, mNodeZs[0] - 0.02,
      side * 0.38,  0.04, mNodeZs[0] - 0.14,
      side * 0.25, -0.02, mNodeZs[0] + 0.50,
      side * 0.21, -0.10, mNodeZs[0] - 0.04
    );
    mNrm.push(0, 1, 0.2,  side * 0.55, 0.75, 0.2,  -side * 0.25, 0.45, 0.85,  0, -1, 0.2);
    const cu = side < 0 ? 0.34 : 0.66;
    mUvs.push(cu, 0.02,  cu + side * 0.06, 0.03,  cu, 0.005,  cu, 0.52);
    mIdx.push(cb, cb + 1, cb + 2,  cb, cb + 2, cb + 3,  cb + 1, cb + 3, cb + 2);
  }

  // Subtle sculpted dorsal fin ridge at tail base (P5..P6) for true 3D profile silhouette
  const df = mPos.length / 3;
  mPos.push(0, 0.16, mNodeZs[5],  0, 0.34, mNodeZs[6] + 0.06,  0, 0.06, mNodeZs[6] - 0.12);
  mNrm.push(1, 0.35, 0,  1, 0.35, 0,  1, 0.35, 0);
  mUvs.push(0.50, 0.28,  0.50, 0.32,  0.50, 0.34);
  mIdx.push(df, df + 1, df + 2,  df, df + 2, df + 1);

  const mCount = 5;
  const mInstPos = new Float32Array(mCount * 4);
  const mInstMeta = new Float32Array(mCount * 4);
  for (let i = 0; i < mCount; i++) {
    mInstPos[i * 4]     = (i - 2) * 16.0;
    mInstPos[i * 4 + 1] = -6.5 - i * 2.2;
    mInstPos[i * 4 + 2] = (i - 2) * 13.0;
    mInstPos[i * 4 + 3] = 2.0;
    mInstMeta[i * 4]     = i * 0.21;
    mInstMeta[i * 4 + 1] = 1.45 + (i % 3) * 0.28;
    mInstMeta[i * 4 + 2] = 0.11 + (i % 3) * 0.024;
    mInstMeta[i * 4 + 3] = 12.5 + i * 3.2;
  }
  const mantaBatch = createInstancedLifeVao(gl, mPos, mNrm, mUvs, mIdx, mInstPos, mInstMeta, mCount);

  // 4) Smooth Subdivided Y-Billboard Oasis Corals & Sea Anemones (gentle fluid swaying in ocean current!)
  const cGeo = buildSubdividedBillboard(1.20, 0.0, 2.30, 2, 6);
  const cCount = 150;
  const cInstPos = new Float32Array(cCount * 4);
  const cInstMeta = new Float32Array(cCount * 4);
  for (let i = 0; i < cCount; i++) {
    cInstPos[i * 4]     = (rand() - 0.5) * 84;
    cInstPos[i * 4 + 1] = -14.0;
    cInstPos[i * 4 + 2] = (rand() - 0.5) * 84;
    cInstPos[i * 4 + 3] = 3.0;
    cInstMeta[i * 4]     = rand();
    cInstMeta[i * 4 + 1] = 0.85 + rand() * 1.25;
    cInstMeta[i * 4 + 2] = 0.0;
    cInstMeta[i * 4 + 3] = 0.0;
  }
  const coralBatch = createInstancedLifeVao(gl, cGeo.positions, cGeo.normals, cGeo.uvs, cGeo.indices, cInstPos, cInstMeta, cCount);

  // 5) AUTHENTIC LEGACY v2.0 / v3.0 MANTA & JELLYFISH BATCHES (for live Version Selector & Split-Screen comparison!)
  //    Uses the exact same instance positions/seeds as the Bio-Fourier 3D batches so Split-Screen wipes align 1:1!
  const ljPos = [], ljNrm = [], ljUvs = [], ljIdx = [];
  const ljRings = 8, ljSegs = 16;
  for (let r = 0; r <= ljRings; r++) {
    const v = r / ljRings;
    const phi = v * Math.PI * 0.60;
    const rad = Math.sin(phi) * 0.68;
    const y = Math.cos(phi) * 0.52;
    for (let s = 0; s <= ljSegs; s++) {
      const u = s / ljSegs, a = u * Math.PI * 2;
      ljPos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
      ljNrm.push(Math.cos(a) * Math.sin(phi), Math.cos(phi), Math.sin(a) * Math.sin(phi));
      ljUvs.push(u * 0.495, 0.502 + v * 0.244);
    }
  }
  for (let r = 0; r < ljRings; r++) {
    for (let s = 0; s < ljSegs; s++) {
      const a = r * (ljSegs + 1) + s, b = a + (ljSegs + 1);
      ljIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  for (let t = 0; t < 7; t++) {
    const isC = t === 6, ang = isC ? 0 : (t / 6) * Math.PI * 2;
    const tx = isC ? 0 : Math.cos(ang) * 0.28, tz = isC ? 0 : Math.sin(ang) * 0.28;
    const base = ljPos.length / 3;
    for (let k = 0; k <= 7; k++) {
      const frac = k / 7, y = 0.06 - frac * (isC ? 1.95 : 1.75);
      const w = (isC ? 0.11 : 0.068) * (1.0 - frac * 0.45);
      const nx = isC ? 1 : -Math.sin(ang), nz = isC ? 0 : Math.cos(ang);
      ljPos.push(tx - nx * w, y, tz - nz * w, tx + nx * w, y, tz + nz * w);
      ljNrm.push(Math.cos(ang), 0.15, Math.sin(ang), Math.cos(ang), 0.15, Math.sin(ang));
      ljUvs.push(0.02, 0.754 + frac * 0.240, 0.48, 0.754 + frac * 0.240);
    }
    for (let k = 0; k < 7; k++) {
      const a = base + k * 2;
      ljIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const legacyJellyBatch = createInstancedLifeVao(gl, ljPos, ljNrm, ljUvs, ljIdx, jInstPos, jInstMeta, jCount);

  const lmPos = [], lmNrm = [], lmUvs = [], lmIdx = [];
  const luSteps = 10, lvSteps = 6;
  for (let iu = 0; iu <= luSteps; iu++) {
    const uf = iu / luSteps, u = uf * 2.0 - 1.0, au = Math.abs(u);
    for (let iv = 0; iv <= lvSteps; iv++) {
      const v = iv / lvSteps;
      const leadZ = 0.92 - Math.pow(au, 1.15) * 0.96;
      const chord = 1.72 * Math.pow(1.0 - au * 0.86, 0.92);
      const z = leadZ - v * chord;
      const x = u * 2.35;
      const y = Math.exp(-au * au * 5.2) * Math.sin(v * Math.PI) * 0.16;
      lmPos.push(x, y, z);
      lmNrm.push(u * 0.2, 0.96, (0.5 - v) * 0.2);
      lmUvs.push(0.505 + uf * 0.49, 0.755 + v * 0.22);
    }
  }
  for (let iu = 0; iu < luSteps; iu++) {
    for (let iv = 0; iv < lvSteps; iv++) {
      const a = iu * (lvSteps + 1) + iv, b = a + (lvSteps + 1);
      lmIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const legacyMantaBatch = createInstancedLifeVao(gl, lmPos, lmNrm, lmUvs, lmIdx, mInstPos, mInstMeta, mCount);

  return { schoolBatch, jellyBatch, mantaBatch, legacyJellyBatch, legacyMantaBatch, coralBatch };
}
