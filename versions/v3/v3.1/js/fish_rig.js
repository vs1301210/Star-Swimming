// Articulated Skin-Atlas Flying Fish Rig Loader & Animator (Lost Memories 2.0 box-UV convention)
// + Procedural Instanced Abyssal Garden Geometry Builders (Kelp Forest, Schooling Fish, Jellyfish, Manta Rays)

function mat4Identity(out) {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
}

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

  // R = Ry * Rx * Rz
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

// Build a UV-mapped box matching Minecraft / Lost Memories 2.0 box-net layout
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

  // Standard 6-face UV rects matching generate_fish_skin.py
  const faces = [
    { // +X right
      rect: [u, v + ud, ud, uh],
      n: [1, 0, 0],
      verts: [[hx, hy, hz], [hx, hy, -hz], [hx, -hy, hz], [hx, -hy, -hz]]
    },
    { // -X left
      rect: [u + ud + uw, v + ud, ud, uh],
      n: [-1, 0, 0],
      verts: [[-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, -hz], [-hx, -hy, hz]]
    },
    { // +Y top
      rect: [u + ud, v, uw, ud],
      n: [0, 1, 0],
      verts: [[-hx, hy, hz], [hx, hy, hz], [-hx, hy, -hz], [hx, hy, -hz]]
    },
    { // -Y bottom
      rect: [u + ud + uw, v, uw, ud],
      n: [0, -1, 0],
      verts: [[-hx, -hy, hz], [hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz]]
    },
    { // +Z front
      rect: [u + ud, v + ud, uw, uh],
      n: [0, 0, 1],
      verts: [[-hx, hy, hz], [hx, hy, hz], [-hx, -hy, hz], [hx, -hy, hz]]
    },
    { // -Z back
      rect: [u + ud + uw + ud, v + ud, uw, uh],
      n: [0, 0, -1],
      verts: [[hx, hy, -hz], [-hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz]]
    }
  ];

  for (const face of faces) {
    const [rx, ry, rw, rh] = face.rect;
    // Slight inset avoids neighbor bleed on mip/linear transitions while staying crisp on NEAREST
    const u0 = rx / tw, u1 = (rx + rw) / tw;
    const v0 = ry / th, v1 = (ry + rh) / th;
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
    // Overlay fins & wings render double-sided cleanly
    if (isOv > 0.5) {
      buffers.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  }
}

export class ArticulatedFishRig {
  constructor(gl, rigJson) {
    this.gl = gl;
    this.scale = rigJson.scale || 0.068;
    this.parts = [];
    this.partMap = new Map();
    this.rootMat = new Float32Array(16);
    this.tmpMat = new Float32Array(16);

    const tw = rigJson.textureWidth || 128;
    const th = rigJson.textureHeight || 128;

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

  // Update hierarchical joint articulation from swimming/gliding physics!
  updatePose(fish, time) {
    // Root world transform (pos + yaw/pitch/roll + rig unit scale)
    mat4FromTRS(
      this.rootMat,
      fish.pos[0], fish.pos[1], fish.pos[2],
      -fish.pitch, fish.yaw, fish.roll,
      this.scale
    );

    const ph = fish.swimPhase;
    const amp = fish.pos[1] <= 0 ? 1.0 : 0.38;
    const spread = fish.wingSpread; // 0.12 folded underwater -> 1.0 wide gliding wings
    const flap = fish.wingFlap;
    const turnLag = fish.roll * 0.45;

    // Reset rotations
    for (const p of this.parts) {
      p.rot[0] = 0; p.rot[1] = 0; p.rot[2] = 0;
    }

    // 1) Fluid traveling spine wave with phase lag down the vertebrae!
    const setRot = (name, rx, ry, rz) => {
      const p = this.partMap.get(name);
      if (p) { p.rot[0] = rx; p.rot[1] = ry; p.rot[2] = rz; }
    };

    setRot("torso_front", 0, Math.sin(ph) * 0.05 * amp, 0);
    setRot("head", Math.sin(time * 2.2) * 0.03, -Math.sin(ph) * 0.06 * amp - turnLag * 0.25, 0);
    setRot("torso_mid", 0, Math.sin(ph - 0.75) * 0.16 * amp + turnLag * 0.35, 0);
    setRot("torso_back", 0, Math.sin(ph - 1.55) * 0.24 * amp + turnLag * 0.45, 0);
    setRot("tail_base", 0, Math.sin(ph - 2.35) * 0.32 * amp + turnLag * 0.35, 0);
    setRot("tail_fin", 0, Math.sin(ph - 3.15) * 0.42 * amp, 0);

    // 2) Articulated 2-joint pectoral wings (fold smoothly back underwater, unfurl wide to soar!)
    const foldYaw = (1.0 - spread) * 1.18;
    const glideLift = spread * 0.14 + Math.sin(time * 4.2) * flap * 2.6;
    const outerLag = Math.sin(time * 4.2 - 1.0) * flap * 3.8 + spread * 0.12;
    const outerFold = (1.0 - spread) * 0.35;

    setRot("wing_left_inner", 0.05 * spread, -foldYaw, glideLift);
    setRot("wing_left_outer", 0, -outerFold, outerLag);
    setRot("wing_right_inner", 0.05 * spread, foldYaw, -glideLift);
    setRot("wing_right_outer", 0, outerFold, -outerLag);

    // 3) Rear pelvic gliding fins
    const pelFold = (1.0 - spread) * 0.75;
    setRot("pelvic_left", 0, -pelFold, -0.10 + glideLift * 0.5);
    setRot("pelvic_right", 0, pelFold, 0.10 - glideLift * 0.5);

    // Evaluate parent -> child matrix chain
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
// ABYSSAL GARDEN INSTANCED GEOMETRY BUILDERS (Kelp, Schooling Fish, Jellyfish, Manta Rays)
// ============================================================================
function createSeededRand(seed = 98765) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function buildKelpForest(gl) {
  // Single graceful multi-segment tapering kelp frond (10 vertical segments)
  const segs = 10;
  const positions = [];
  const normals = [];
  const indices = [];

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const w = (0.34 * Math.sin(Math.pow(t, 0.65) * Math.PI * 0.92) + 0.05) * (1.0 - t * 0.35);
    const waveZ = Math.sin(t * 9.0) * 0.14;
    positions.push(-w, t, waveZ, w, t, -waveZ);
    normals.push(-0.2, 0.2, 1.0, 0.2, 0.2, 1.0);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    indices.push(a, b, c, b, d, c);
  }

  // 180 instanced kelp fronds distributed in clusters across a 54m x 54m endless tile
  const count = 180;
  const rand = createSeededRand(4211);
  const instData = new Float32Array(count * 4);
  const clusters = 24;
  const clusterCenters = [];
  for (let c = 0; c < clusters; c++) {
    clusterCenters.push([(rand() - 0.5) * 52, (rand() - 0.5) * 52]);
  }
  for (let i = 0; i < count; i++) {
    const cc = clusterCenters[i % clusters];
    const x = cc[0] + (rand() - 0.5) * 5.5;
    const z = cc[1] + (rand() - 0.5) * 5.5;
    const h = 4.8 + rand() * 6.4;
    const seed = rand();
    instData[i * 4] = x;
    instData[i * 4 + 1] = z;
    instData[i * 4 + 2] = h;
    instData[i * 4 + 3] = seed;
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const pBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(positions), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);

  const nBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(normals), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 0, 0);

  const iBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, iBuf);
  gl.bufferData(gl.ARRAY_BUFFER, instData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(2, 1);

  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, indexCount: indices.length, instanceCount: count };
}

function createInstancedLifeVao(gl, positions, normals, indices, instPos, instMeta, count) {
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

  const ipb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, ipb);
  gl.bufferData(gl.ARRAY_BUFFER, instPos, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(2, 1);

  const imb = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, imb);
  gl.bufferData(gl.ARRAY_BUFFER, instMeta, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(3, 1);

  const ib = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, indexCount: indices.length, instanceCount: count };
}

export function buildAbyssalWildlife(gl) {
  const rand = createSeededRand(7741);

  // 1) Schooling mini fish (96 instances across 6 graceful underwater schools!)
  const fishPos = [
    0, 0, 0.55,    // nose
    0.13, 0, 0.05, // right
    -0.13, 0, 0.05,// left
    0, 0.16, 0.05, // dorsal
    0, -0.14, 0.05,// belly
    0, 0, -0.45,   // tail base
    0, 0.22, -0.75,// tail top
    0, -0.22, -0.75// tail bottom
  ];
  const fishNrm = [
    0, 0, 1,  1, 0, 0,  -1, 0, 0,  0, 1, 0,
    0, -1, 0,  0, 0, -1,  1, 0, 0,  1, 0, 0
  ];
  const fishIdx = [
    0,1,3, 0,3,2, 0,4,1, 0,2,4,
    5,3,1, 5,2,3, 5,1,4, 5,4,2,
    5,6,7
  ];
  const fCount = 96;
  const fInstPos = new Float32Array(fCount * 4);
  const fInstMeta = new Float32Array(fCount * 4);
  const schools = 6;
  const schoolCenters = [];
  for (let s = 0; s < schools; s++) {
    schoolCenters.push([(rand() - 0.5) * 44, -2.5 - rand() * 6.5, (rand() - 0.5) * 44, 4.5 + rand() * 4.5, 0.35 + rand() * 0.25]);
  }
  for (let i = 0; i < fCount; i++) {
    const sc = schoolCenters[i % schools];
    fInstPos[i * 4]     = sc[0] + (rand() - 0.5) * 3.8;
    fInstPos[i * 4 + 1] = sc[1] + (rand() - 0.5) * 2.2;
    fInstPos[i * 4 + 2] = sc[2] + (rand() - 0.5) * 3.8;
    fInstPos[i * 4 + 3] = 0.0; // species 0
    fInstMeta[i * 4]     = (i % schools) * 0.17 + (rand() - 0.5) * 0.09;
    fInstMeta[i * 4 + 1] = 0.42 + rand() * 0.34;
    fInstMeta[i * 4 + 2] = sc[4];
    fInstMeta[i * 4 + 3] = sc[3] + (rand() - 0.5) * 1.4;
  }
  const schoolBatch = createInstancedLifeVao(gl, fishPos, fishNrm, fishIdx, fInstPos, fInstMeta, fCount);

  // 2) Bioluminescent Jellyfish (18 instances — smooth translucent bell + 6 trailing tentacles)
  const jPos = [], jNrm = [], jIdx = [];
  const jRings = 6, jSegs = 12;
  for (let r = 0; r <= jRings; r++) {
    const v = r / jRings;
    const phi = v * Math.PI * 0.58;
    const rad = Math.sin(phi) * 0.62;
    const y = Math.cos(phi) * 0.48;
    for (let s = 0; s <= jSegs; s++) {
      const a = (s / jSegs) * Math.PI * 2;
      jPos.push(Math.cos(a) * rad, y, Math.sin(a) * rad);
      jNrm.push(Math.cos(a) * Math.sin(phi), Math.cos(phi), Math.sin(a) * Math.sin(phi));
    }
  }
  const jStride = jSegs + 1;
  for (let r = 0; r < jRings; r++) {
    for (let s = 0; s < jSegs; s++) {
      const a = r * jStride + s, b = a + jStride;
      jIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // 6 flowing tentacles hanging below bell (y from 0 down to -1.7)
  for (let t = 0; t < 6; t++) {
    const ang = (t / 6) * Math.PI * 2;
    const tx = Math.cos(ang) * 0.24, tz = Math.sin(ang) * 0.24;
    const base = jPos.length / 3;
    for (let k = 0; k <= 5; k++) {
      const frac = k / 5;
      const y = -frac * 1.65;
      const w = 0.032 * (1.0 - frac * 0.65);
      jPos.push(tx - w, y, tz, tx + w, y, tz);
      jNrm.push(Math.cos(ang), 0, Math.sin(ang), Math.cos(ang), 0, Math.sin(ang));
    }
    for (let k = 0; k < 5; k++) {
      const a = base + k * 2;
      jIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const jCount = 18;
  const jInstPos = new Float32Array(jCount * 4);
  const jInstMeta = new Float32Array(jCount * 4);
  for (let i = 0; i < jCount; i++) {
    jInstPos[i * 4]     = (rand() - 0.5) * 48;
    jInstPos[i * 4 + 1] = -2.2 - rand() * 7.2;
    jInstPos[i * 4 + 2] = (rand() - 0.5) * 48;
    jInstPos[i * 4 + 3] = 1.0; // species 1
    jInstMeta[i * 4]     = rand();
    jInstMeta[i * 4 + 1] = 0.72 + rand() * 0.75;
    jInstMeta[i * 4 + 2] = 0.2;
    jInstMeta[i * 4 + 3] = 2.0;
  }
  const jellyBatch = createInstancedLifeVao(gl, jPos, jNrm, jIdx, jInstPos, jInstMeta, jCount);

  // 3) Shadowy Abyssal Manta Rays (3 majestic gliding silhouettes in the deep ocean!)
  const mPos = [], mNrm = [], mIdx = [];
  const uSteps = 8, vSteps = 5;
  for (let iu = 0; iu <= uSteps; iu++) {
    const u = (iu / uSteps) * 2.0 - 1.0; // -1..+1 wingtip to wingtip
    const au = Math.abs(u);
    for (let iv = 0; iv <= vSteps; iv++) {
      const v = iv / vSteps; // 0 nose -> 1 tail
      const leadZ = 0.85 - au * 0.75;
      const chord = 1.55 * (1.0 - au * 0.82);
      const z = leadZ - v * chord;
      const x = u * 2.15;
      const y = (1.0 - au) * Math.sin(v * Math.PI) * 0.18;
      mPos.push(x, y, z);
      mNrm.push(u * 0.12, 0.98, 0.08);
    }
  }
  const mRow = vSteps + 1;
  for (let iu = 0; iu < uSteps; iu++) {
    for (let iv = 0; iv < vSteps; iv++) {
      const a = iu * mRow + iv, b = a + mRow;
      mIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // Slender manta whip tail
  const tb = mPos.length / 3;
  mPos.push(-0.04, 0, -0.65, 0.04, 0, -0.65, 0, -0.02, -2.55);
  mNrm.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  mIdx.push(tb, tb + 1, tb + 2);

  const mCount = 3;
  const mInstPos = new Float32Array(mCount * 4);
  const mInstMeta = new Float32Array(mCount * 4);
  for (let i = 0; i < mCount; i++) {
    mInstPos[i * 4]     = (i - 1) * 16.0;
    mInstPos[i * 4 + 1] = -6.2 - i * 1.4;
    mInstPos[i * 4 + 2] = (i - 1) * 12.0;
    mInstPos[i * 4 + 3] = 2.0; // species 2
    mInstMeta[i * 4]     = i * 0.33;
    mInstMeta[i * 4 + 1] = 1.25 + i * 0.22;
    mInstMeta[i * 4 + 2] = 0.14 + i * 0.03;
    mInstMeta[i * 4 + 3] = 11.0 + i * 3.5;
  }
  const mantaBatch = createInstancedLifeVao(gl, mPos, mNrm, mIdx, mInstPos, mInstMeta, mCount);

  return { schoolBatch, jellyBatch, mantaBatch };
}

// ============================================================================
// RAYLEIGH-TAYLOR LACY WATER SPLASH RIBBON FAN (18 organic curved liquid ribbons!)
// ============================================================================
export function buildSplashRibbonBatch(gl) {
  const segsU = 4;  // across ribbon width
  const segsV = 12; // along parabolic flight arc
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= segsV; iv++) {
    const v = iv / segsV;
    for (let iu = 0; iu <= segsU; iu++) {
      const u = (iu / segsU) * 2.0 - 1.0; // -1..+1
      uvs.push(u, v);
    }
  }
  const row = segsU + 1;
  for (let iv = 0; iv < segsV; iv++) {
    for (let iu = 0; iu < segsU; iu++) {
      const a = iv * row + iu, b = a + row;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  // 18 organic staggered liquid arc ribbons radiating around the splash impact!
  const count = 18;
  const rand = createSeededRand(31415);
  const inst = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2.0 + (rand() - 0.5) * 0.25;
    const curl = (rand() - 0.5) * 1.4;
    const spdScale = 0.68 + rand() * 0.58;
    const seed = rand();
    inst[i * 4]     = ang;
    inst[i * 4 + 1] = curl;
    inst[i * 4 + 2] = spdScale;
    inst[i * 4 + 3] = seed;
  }

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);

  const uvBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, uvBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uvs), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const instBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
  gl.bufferData(gl.ARRAY_BUFFER, inst, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);

  const idxBuf = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idxBuf);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  gl.bindVertexArray(null);

  return { vao, indexCount: indices.length, instanceCount: count };
}
