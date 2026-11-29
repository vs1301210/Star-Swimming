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

export function buildAbyssalWildlife(gl) {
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

  // 2) 3D SCULPTED BIOLUMINESCENT JELLYFISH (restored luminous 3D dome + 7 waving 3D tentacles!)
  //    Bell UVs: u in [0.00..0.50], v in [0.50..0.75] | Tentacles: u in [0.00..0.50], v in [0.75..1.00]
  const jPos = [], jNrm = [], jUvs = [], jIdx = [];
  const jRings = 8, jSegs = 16;
  for (let r = 0; r <= jRings; r++) {
    const v = r / jRings;
    const phi = v * Math.PI * 0.60;
    const scallop = v > 0.75 ? Math.sin(v * Math.PI) : 1.0;
    const rad = Math.sin(phi) * 0.68 * (0.94 + 0.06 * scallop);
    const y = Math.cos(phi) * 0.52;
    for (let s = 0; s <= jSegs; s++) {
      const u = s / jSegs;
      const a = u * Math.PI * 2;
      const waveRim = v > 0.78 ? Math.sin(a * 8.0) * 0.035 * (v - 0.78) * 4.5 : 0.0;
      jPos.push(Math.cos(a) * rad, y + waveRim, Math.sin(a) * rad);
      jNrm.push(Math.cos(a) * Math.sin(phi), Math.cos(phi), Math.sin(a) * Math.sin(phi));
      jUvs.push(u * 0.495, 0.502 + v * 0.244);
    }
  }
  const jStride = jSegs + 1;
  for (let r = 0; r < jRings; r++) {
    for (let s = 0; s < jSegs; s++) {
      const a = r * jStride + s, b = a + jStride;
      jIdx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  // 7 graceful 3D trailing tentacles (6 outer ring + 1 fuller central oral arm)
  for (let t = 0; t < 7; t++) {
    const isCenter = t === 6;
    const ang = isCenter ? 0 : (t / 6) * Math.PI * 2;
    const tx = isCenter ? 0 : Math.cos(ang) * 0.28;
    const tz = isCenter ? 0 : Math.sin(ang) * 0.28;
    const base = jPos.length / 3;
    const tSegs = 7;
    const tLen = isCenter ? 1.95 : 1.75;
    for (let k = 0; k <= tSegs; k++) {
      const frac = k / tSegs;
      const y = 0.06 - frac * tLen;
      const w = (isCenter ? 0.11 : 0.068) * (1.0 - frac * 0.45);
      const nx = isCenter ? 1 : -Math.sin(ang);
      const nz = isCenter ? 0 : Math.cos(ang);
      jPos.push(tx - nx * w, y, tz - nz * w, tx + nx * w, y, tz + nz * w);
      jNrm.push(Math.cos(ang), 0.15, Math.sin(ang), Math.cos(ang), 0.15, Math.sin(ang));
      jUvs.push(0.02, 0.754 + frac * 0.240, 0.48, 0.754 + frac * 0.240);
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

  // 3) VOLUMETRIC 3D ABYSSAL MANTA RAYS (sculpted dorsal+ventral airfoil body, cephalic head lobes & whip tail!)
  //    UVs: u in [0.50..1.00], v in [0.75..1.00]
  const mPos = [], mNrm = [], mUvs = [], mIdx = [];
  const uSteps = 12, vSteps = 7;

  const appendMantaSurface = (isTop) => {
    const base = mPos.length / 3;
    const sign = isTop ? 1.0 : -1.0;
    for (let iu = 0; iu <= uSteps; iu++) {
      const uFrac = iu / uSteps;
      const u = uFrac * 2.0 - 1.0; // -1 left wingtip -> +1 right wingtip
      const au = Math.abs(u);
      for (let iv = 0; iv <= vSteps; iv++) {
        const v = iv / vSteps; // 0 nose/leading edge -> 1 trailing edge
        // Swept graceful manta silhouette with concave trailing edge & pointed wingtips
        const leadZ = 0.92 - Math.pow(au, 1.15) * 0.96;
        const chord = 1.72 * Math.pow(1.0 - au * 0.86, 0.92);
        const z = leadZ - v * chord;
        const x = u * 2.45;
        // Real 3D hydrodynamic thickness: plump arched torso tapering smoothly to thin wingtips!
        const bodyArch = Math.exp(-au * au * 5.2) * Math.sin(v * Math.PI);
        const wingFoil = (1.0 - au) * Math.sin(Math.pow(v, 0.72) * Math.PI);
        const thickness = (bodyArch * 0.28 + wingFoil * 0.09);
        const camber = bodyArch * 0.08;
        const y = camber + sign * thickness;

        // Smooth analytical surface normal so lighting & Fresnel catch the 3D body & curved wings!
        const nx = u * (isTop ? 0.24 : -0.18);
        const ny = sign * (0.94 - au * 0.12);
        const nz = (0.5 - v) * 0.22 * sign;
        const nl = Math.hypot(nx, ny, nz) || 1;
        mPos.push(x, y, z);
        mNrm.push(nx / nl, ny / nl, nz / nl);
        mUvs.push(0.505 + uFrac * 0.49, 0.755 + v * 0.22);
      }
    }
    const row = vSteps + 1;
    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const a = base + iu * row + iv, b = a + row;
        if (isTop) {
          mIdx.push(a, b, a + 1, b, b + 1, a + 1);
        } else {
          mIdx.push(a, a + 1, b, b, a + 1, b + 1);
        }
      }
    }
  };
  appendMantaSurface(true);
  appendMantaSurface(false);

  // Characteristic Manta Ray forward cephalic fins (left & right head horns)
  for (const side of [-1, 1]) {
    const cb = mPos.length / 3;
    mPos.push(
      side * 0.22,  0.04, 0.82,
      side * 0.44,  0.02, 0.74,
      side * 0.30, -0.02, 1.38,
      side * 0.24, -0.05, 0.82
    );
    mNrm.push(0, 1, 0.2,  side * 0.5, 0.8, 0.2,  0, 0.6, 0.8,  0, -1, 0.2);
    mUvs.push(0.72, 0.77,  0.76, 0.77,  0.74, 0.755,  0.72, 0.78);
    mIdx.push(cb, cb + 1, cb + 2,  cb, cb + 2, cb + 3,  cb + 1, cb + 3, cb + 2);
  }

  // Sculpted dorsal fin ridge + long graceful whip tail
  const df = mPos.length / 3;
  mPos.push(0, 0.12, -0.45,  0, 0.30, -0.78,  0, 0.04, -0.88);
  mNrm.push(1, 0.3, 0,  1, 0.3, 0,  1, 0.3, 0);
  mUvs.push(0.75, 0.90,  0.75, 0.94,  0.75, 0.96);
  mIdx.push(df, df + 1, df + 2,  df, df + 2, df + 1);

  const tb = mPos.length / 3;
  mPos.push(-0.08, 0.02, -0.72,  0.08, 0.02, -0.72,  0, -0.04, -0.72,  0, -0.02, -2.95);
  mNrm.push(-0.5, 0.8, 0,  0.5, 0.8, 0,  0, -1, 0,  0, 1, 0);
  mUvs.push(0.74, 0.96,  0.76, 0.96,  0.75, 0.96,  0.75, 0.995);
  mIdx.push(tb, tb + 1, tb + 3,  tb + 1, tb + 2, tb + 3,  tb + 2, tb, tb + 3);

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

  return { schoolBatch, jellyBatch, mantaBatch, coralBatch };
}
