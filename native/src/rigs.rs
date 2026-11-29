use crate::assets::{BioRigJson, BioSpineNode, FishBoxDef, FishRigJson};
use crate::fish::FlyingFishController;
use crate::math::{mat4_from_trs, mat4_identity, mat4_mul, Mat4, SeededRng};
use glow::HasContext;
use std::collections::HashMap;

pub fn as_u8_slice<T>(slice: &[T]) -> &[u8] {
    unsafe { std::slice::from_raw_parts(slice.as_ptr() as *const u8, std::mem::size_of_val(slice)) }
}

struct MeshBuffers {
    positions: Vec<f32>,
    normals: Vec<f32>,
    uvs: Vec<f32>,
    overlays: Vec<f32>,
    indices: Vec<u16>,
}

fn append_skin_box(b: &mut MeshBuffers, box_def: &FishBoxDef, tw: f32, th: f32) {
    let [w, h, d] = box_def.size;
    let [ox, oy, oz] = box_def.offset;
    let [rx, ry, rz] = box_def.rot.unwrap_or([0.0, 0.0, 0.0]);
    let [u, v] = box_def.uv;
    let [uw, uh, ud] = box_def.uv_size;
    let is_ov = if box_def.layer.as_deref() == Some("overlay") { 1.0 } else { 0.0 };

    let (hx, hy, hz) = (w * 0.5, h * 0.5, d * 0.5);
    let m = mat4_from_trs(ox, oy, oz, rx, ry, rz, 1.0);

    let xform_pos = |x: f32, y: f32, z: f32| -> [f32; 3] {
        [
            m[0] * x + m[4] * y + m[8]  * z + m[12],
            m[1] * x + m[5] * y + m[9]  * z + m[13],
            m[2] * x + m[6] * y + m[10] * z + m[14],
        ]
    };
    let xform_nrm = |x: f32, y: f32, z: f32| -> [f32; 3] {
        let nx = m[0] * x + m[4] * y + m[8]  * z;
        let ny = m[1] * x + m[5] * y + m[9]  * z;
        let nz = m[2] * x + m[6] * y + m[10] * z;
        let len = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
        [nx / len, ny / len, nz / len]
    };

    let faces: [([f32; 4], [f32; 3], [[f32; 3]; 4]); 6] = [
        ([u, v + ud, ud, uh], [1.0, 0.0, 0.0], [[hx, hy, hz], [hx, hy, -hz], [hx, -hy, hz], [hx, -hy, -hz]]),
        ([u + ud + uw, v + ud, ud, uh], [-1.0, 0.0, 0.0], [[-hx, hy, -hz], [-hx, hy, hz], [-hx, -hy, -hz], [-hx, -hy, hz]]),
        ([u + ud, v, uw, ud], [0.0, 1.0, 0.0], [[-hx, hy, hz], [hx, hy, hz], [-hx, hy, -hz], [hx, hy, -hz]]),
        ([u + ud + uw, v, uw, ud], [0.0, -1.0, 0.0], [[-hx, -hy, hz], [hx, -hy, hz], [-hx, -hy, -hz], [hx, -hy, -hz]]),
        ([u + ud, v + ud, uw, uh], [0.0, 0.0, 1.0], [[-hx, hy, hz], [hx, hy, hz], [-hx, -hy, hz], [hx, -hy, hz]]),
        ([u + ud + uw + ud, v + ud, uw, uh], [0.0, 0.0, -1.0], [[hx, hy, -hz], [-hx, hy, -hz], [hx, -hy, -hz], [-hx, -hy, -hz]]),
    ];

    let pad_u = 0.5 / tw;
    let pad_v = 0.5 / th;

    for (rect, n_raw, verts) in faces {
        let [rx0, ry0, rw, rh] = rect;
        let u0 = rx0 / tw + pad_u;
        let u1 = (rx0 + rw) / tw - pad_u;
        let v0 = ry0 / th + pad_v;
        let v1 = (ry0 + rh) / th - pad_v;
        let uvs = [[u0, v0], [u1, v0], [u0, v1], [u1, v1]];
        let n = xform_nrm(n_raw[0], n_raw[1], n_raw[2]);
        let base = (b.positions.len() / 3) as u16;

        for i in 0..4 {
            let p = xform_pos(verts[i][0], verts[i][1], verts[i][2]);
            b.positions.extend_from_slice(&p);
            b.normals.extend_from_slice(&n);
            b.uvs.extend_from_slice(&uvs[i]);
            b.overlays.push(is_ov);
        }
        b.indices.extend_from_slice(&[base, base + 2, base + 1, base + 1, base + 2, base + 3]);
        if is_ov > 0.5 {
            b.indices.extend_from_slice(&[base, base + 1, base + 2, base + 1, base + 3, base + 2]);
        }
    }
}

pub struct FishPartNode {
    pub parent: Option<usize>,
    pub pivot: [f32; 3],
    pub rot: [f32; 3],
    pub world_mat: Mat4,
    pub vao: glow::VertexArray,
    pub index_count: i32,
}

pub struct ArticulatedFishRig {
    scale: f32,
    pub parts: Vec<FishPartNode>,
    name_to_idx: HashMap<String, usize>,
}

impl ArticulatedFishRig {
    pub unsafe fn new(gl: &glow::Context, rig: &FishRigJson) -> Result<Self, String> {
        let mut parts = Vec::with_capacity(rig.parts.len());
        let mut name_to_idx = HashMap::new();

        for (idx, pdef) in rig.parts.iter().enumerate() {
            name_to_idx.insert(pdef.name.clone(), idx);
        }

        for pdef in &rig.parts {
            let mut b = MeshBuffers {
                positions: Vec::new(),
                normals: Vec::new(),
                uvs: Vec::new(),
                overlays: Vec::new(),
                indices: Vec::new(),
            };
            for bx in &pdef.boxes {
                append_skin_box(&mut b, bx, rig.texture_width, rig.texture_height);
            }

            let vao = gl.create_vertex_array().map_err(|e| e.to_string())?;
            gl.bind_vertex_array(Some(vao));

            let bind_f32 = |loc: u32, data: &[f32], comps: i32| -> Result<(), String> {
                let buf = gl.create_buffer().map_err(|e| e.to_string())?;
                gl.bind_buffer(glow::ARRAY_BUFFER, Some(buf));
                gl.buffer_data_u8_slice(glow::ARRAY_BUFFER, as_u8_slice(data), glow::STATIC_DRAW);
                gl.enable_vertex_attrib_array(loc);
                gl.vertex_attrib_pointer_f32(loc, comps, glow::FLOAT, false, 0, 0);
                Ok(())
            };

            bind_f32(0, &b.positions, 3)?;
            bind_f32(1, &b.normals, 3)?;
            bind_f32(2, &b.uvs, 2)?;
            bind_f32(3, &b.overlays, 1)?;

            let ibo = gl.create_buffer().map_err(|e| e.to_string())?;
            gl.bind_buffer(glow::ELEMENT_ARRAY_BUFFER, Some(ibo));
            gl.buffer_data_u8_slice(glow::ELEMENT_ARRAY_BUFFER, as_u8_slice(&b.indices), glow::STATIC_DRAW);
            gl.bind_vertex_array(None);

            let parent = pdef.parent.as_ref().and_then(|pn| name_to_idx.get(pn).copied());
            parts.push(FishPartNode {
                parent,
                pivot: pdef.pivot,
                rot: [0.0; 3],
                world_mat: mat4_identity(),
                vao,
                index_count: b.indices.len() as i32,
            });
        }

        Ok(Self {
            scale: rig.scale,
            parts,
            name_to_idx,
        })
    }

    fn set_rot(&mut self, name: &str, rx: f32, ry: f32, rz: f32) {
        if let Some(&idx) = self.name_to_idx.get(name) {
            self.parts[idx].rot = [rx, ry, rz];
        }
    }

    pub fn update_pose(&mut self, fish: &FlyingFishController, time: f32) {
        let root_mat = mat4_from_trs(
            fish.pos[0], fish.pos[1], fish.pos[2],
            -fish.pitch, fish.yaw, fish.roll,
            self.scale,
        );

        let ph = fish.swim_phase;
        let amp = if fish.pos[1] <= 0.0 { 1.0 } else { 0.34 };
        let spread = fish.wing_spread;
        let flap = fish.wing_flap;
        let turn_lag = fish.roll * 0.45;

        for p in &mut self.parts {
            p.rot = [0.0; 3];
        }

        self.set_rot("torso_front", 0.0, ph.sin() * 0.045 * amp, 0.0);
        self.set_rot("head", (time * 2.2).sin() * 0.025, -ph.sin() * 0.05 * amp - turn_lag * 0.25, 0.0);
        self.set_rot("torso_mid", 0.0, (ph - 0.75).sin() * 0.15 * amp + turn_lag * 0.35, 0.0);
        self.set_rot("torso_back", 0.0, (ph - 1.55).sin() * 0.24 * amp + turn_lag * 0.45, 0.0);
        self.set_rot("tail_base", 0.0, (ph - 2.35).sin() * 0.32 * amp + turn_lag * 0.35, 0.0);
        self.set_rot("tail_fin", 0.0, (ph - 3.15).sin() * 0.44 * amp, 0.0);

        let fold_yaw = (1.0 - spread) * 1.42;
        let glide_lift = spread * 0.20 + (time * 4.4).sin() * flap * 2.5;
        let outer_lag = (time * 4.4 - 0.9).sin() * flap * 3.4 + spread * 0.10;
        let outer_fold = (1.0 - spread) * 0.18;

        self.set_rot("wing_left_inner", -0.04 * spread, fold_yaw, glide_lift);
        self.set_rot("wing_left_outer", 0.0, outer_fold, outer_lag);
        self.set_rot("wing_right_inner", -0.04 * spread, -fold_yaw, -glide_lift);
        self.set_rot("wing_right_outer", 0.0, -outer_fold, -outer_lag);

        let pel_fold = (1.0 - spread) * 0.80;
        self.set_rot("pelvic_left", -0.03 * spread, pel_fold, -0.06 + glide_lift * 0.55);
        self.set_rot("pelvic_right", -0.03 * spread, -pel_fold, 0.06 - glide_lift * 0.55);

        for i in 0..self.parts.len() {
            let p = &self.parts[i];
            let local = mat4_from_trs(
                p.pivot[0], p.pivot[1], p.pivot[2],
                p.rot[0], p.rot[1], p.rot[2],
                1.0,
            );
            let parent_mat = if let Some(pi) = p.parent {
                self.parts[pi].world_mat
            } else {
                root_mat
            };
            self.parts[i].world_mat = mat4_mul(&parent_mat, &local);
        }
    }
}

pub struct InstancedBatch {
    pub vao: glow::VertexArray,
    pub index_count: i32,
    pub instance_count: i32,
}

fn build_subdivided_billboard(w_half: f32, y_min: f32, y_max: f32, segs_x: usize, segs_y: usize) -> (Vec<f32>, Vec<f32>, Vec<f32>, Vec<u16>) {
    let (mut pos, mut nrm, mut uvs, mut idx) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for iy in 0..=segs_y {
        let ty = iy as f32 / segs_y as f32;
        let y = y_min + (y_max - y_min) * ty;
        let v = 1.0 - ty;
        for ix in 0..=segs_x {
            let tx = ix as f32 / segs_x as f32;
            let x = (tx * 2.0 - 1.0) * w_half;
            pos.extend_from_slice(&[x, y, 0.0]);
            nrm.extend_from_slice(&[0.0, 0.25, 1.0]);
            uvs.extend_from_slice(&[tx, v]);
        }
    }
    let stride = segs_x + 1;
    for iy in 0..segs_y {
        for ix in 0..segs_x {
            let a = (iy * stride + ix) as u16;
            let b = a + 1;
            let c = a + stride as u16;
            let d = c + 1;
            idx.extend_from_slice(&[a, b, c, b, d, c]);
        }
    }
    (pos, nrm, uvs, idx)
}

unsafe fn create_instanced_life_vao(
    gl: &glow::Context,
    pos: &[f32],
    nrm: &[f32],
    uvs: &[f32],
    idx: &[u16],
    inst_pos: &[f32],
    inst_meta: Option<&[f32]>,
    count: i32,
) -> Result<InstancedBatch, String> {
    let vao = gl.create_vertex_array().map_err(|e| e.to_string())?;
    gl.bind_vertex_array(Some(vao));

    let bind = |loc: u32, data: &[f32], comps: i32, divisor: u32| -> Result<(), String> {
        let buf = gl.create_buffer().map_err(|e| e.to_string())?;
        gl.bind_buffer(glow::ARRAY_BUFFER, Some(buf));
        gl.buffer_data_u8_slice(glow::ARRAY_BUFFER, as_u8_slice(data), glow::STATIC_DRAW);
        gl.enable_vertex_attrib_array(loc);
        gl.vertex_attrib_pointer_f32(loc, comps, glow::FLOAT, false, 0, 0);
        if divisor > 0 {
            gl.vertex_attrib_divisor(loc, divisor);
        }
        Ok(())
    };

    bind(0, pos, 3, 0)?;
    bind(1, nrm, 3, 0)?;
    bind(2, uvs, 2, 0)?;
    bind(3, inst_pos, 4, 1)?;
    if let Some(meta) = inst_meta {
        bind(4, meta, 4, 1)?;
    }

    let ibo = gl.create_buffer().map_err(|e| e.to_string())?;
    gl.bind_buffer(glow::ELEMENT_ARRAY_BUFFER, Some(ibo));
    gl.buffer_data_u8_slice(glow::ELEMENT_ARRAY_BUFFER, as_u8_slice(idx), glow::STATIC_DRAW);
    gl.bind_vertex_array(None);

    Ok(InstancedBatch {
        vao,
        index_count: idx.len() as i32,
        instance_count: count,
    })
}

pub unsafe fn build_kelp_forest(gl: &glow::Context) -> Result<InstancedBatch, String> {
    let (pos, nrm, uvs, idx) = build_subdivided_billboard(0.70, 0.0, 1.0, 1, 10);
    let count = 300usize;
    let mut rng = SeededRng::new(4211);
    let clusters = 36usize;
    let mut centers = Vec::with_capacity(clusters);
    for _ in 0..clusters {
        centers.push([(rng.next_f32() - 0.5) * 84.0, (rng.next_f32() - 0.5) * 84.0]);
    }
    let mut inst = vec![0.0f32; count * 4];
    for i in 0..count {
        let cc = centers[i % clusters];
        inst[i * 4]     = cc[0] + (rng.next_f32() - 0.5) * 8.5;
        inst[i * 4 + 1] = cc[1] + (rng.next_f32() - 0.5) * 8.5;
        inst[i * 4 + 2] = 5.5 + rng.next_f32() * 5.8;
        inst[i * 4 + 3] = rng.next_f32();
    }
    create_instanced_life_vao(gl, &pos, &nrm, &uvs, &idx, &inst, None, count as i32)
}

pub struct AbyssalWildlife {
    pub school: InstancedBatch,
    pub jelly: InstancedBatch,
    pub manta: InstancedBatch,
    pub coral: InstancedBatch,
}

pub unsafe fn build_abyssal_wildlife(
    gl: &glow::Context,
    manta_rig: &BioRigJson,
    jelly_rig: &BioRigJson,
) -> Result<AbyssalWildlife, String> {
    let mut rng = SeededRng::new(7741);

    // 1) Schooling reef fish
    let f_pos: [f32; 24] = [
        0.0, 0.0, 0.55,  0.13, 0.0, 0.05,  -0.13, 0.0, 0.05,  0.0, 0.16, 0.05,
        0.0, -0.14, 0.05,  0.0, 0.0, -0.45,  0.0, 0.24, -0.78,  0.0, -0.24, -0.78,
    ];
    let f_nrm: [f32; 24] = [
        0.0, 0.0, 1.0,  1.0, 0.0, 0.0,  -1.0, 0.0, 0.0,  0.0, 1.0, 0.0,
        0.0, -1.0, 0.0,  0.0, 0.0, -1.0,  1.0, 0.0, 0.0,  1.0, 0.0, 0.0,
    ];
    let f_uvs: [f32; 16] = [
        0.50, 0.625,  0.59, 0.625,  0.59, 0.625,  0.59, 0.505,
        0.59, 0.745,  0.69, 0.625,  0.745, 0.505,  0.745, 0.745,
    ];
    let f_idx: [u16; 27] = [
        0,1,3, 0,3,2, 0,4,1, 0,2,4,
        5,3,1, 5,2,3, 5,1,4, 5,4,2,
        5,6,7,
    ];
    let f_count = 128usize;
    let mut f_inst_pos = vec![0.0f32; f_count * 4];
    let mut f_inst_meta = vec![0.0f32; f_count * 4];
    let schools = 10usize;
    let mut centers = Vec::with_capacity(schools);
    for _ in 0..schools {
        centers.push([
            (rng.next_f32() - 0.5) * 76.0,
            -3.5 - rng.next_f32() * 11.0,
            (rng.next_f32() - 0.5) * 76.0,
            5.2 + rng.next_f32() * 5.2,
            0.28 + rng.next_f32() * 0.20,
        ]);
    }
    for i in 0..f_count {
        let sc = centers[i % schools];
        f_inst_pos[i * 4]     = sc[0] + (rng.next_f32() - 0.5) * 4.5;
        f_inst_pos[i * 4 + 1] = sc[1] + (rng.next_f32() - 0.5) * 2.6;
        f_inst_pos[i * 4 + 2] = sc[2] + (rng.next_f32() - 0.5) * 4.5;
        f_inst_pos[i * 4 + 3] = 0.0;
        f_inst_meta[i * 4]     = (i % schools) as f32 * 0.13 + (rng.next_f32() - 0.5) * 0.06;
        f_inst_meta[i * 4 + 1] = 0.50 + rng.next_f32() * 0.36;
        f_inst_meta[i * 4 + 2] = sc[4];
        f_inst_meta[i * 4 + 3] = sc[3] + (rng.next_f32() - 0.5) * 1.6;
    }
    let school = create_instanced_life_vao(gl, &f_pos, &f_nrm, &f_uvs, &f_idx, &f_inst_pos, Some(&f_inst_meta), f_count as i32)?;

    // 2) Bio-Fourier 3D Moon Jellyfish
    let (mut j_pos, mut j_nrm, mut j_uvs, mut j_idx) = (Vec::new(), Vec::new(), Vec::new(), Vec::<u16>::new());
    let jelly_nodes: Vec<BioSpineNode> = jelly_rig
        .spine
        .as_ref()
        .filter(|s| s.nodes.len() >= 4)
        .map(|s| s.nodes.clone())
        .unwrap_or_else(|| {
            [(0.00, 0.00, 0.19), (0.11, 0.24, 0.54), (0.22, 0.24, 0.74), (0.33, 0.24, 0.79),
             (0.44, 0.24, 0.50), (0.56, 0.24, 0.43), (0.67, 0.24, 0.36), (0.78, 0.24, 0.29),
             (0.89, 0.24, 0.22), (1.00, 0.24, 0.15)]
                .iter()
                .map(|&(s, len, radius)| BioSpineNode { s, len, radius, thickness: 0.0, wing_span: 0.0 })
                .collect()
        });
    let j_segs = 16usize;
    let mut j_ys = Vec::with_capacity(jelly_nodes.len());
    let mut y_cur = 0.72f32;
    for (r, nd) in jelly_nodes.iter().enumerate() {
        if r > 0 { y_cur -= (if nd.len > 0.0 { nd.len } else { 0.24 }) * 0.92; }
        j_ys.push(y_cur);
    }
    for (r, nd) in jelly_nodes.iter().enumerate() {
        let v = nd.s;
        let rad = (nd.radius * 0.92).max(0.04);
        let y = j_ys[r];
        for s in 0..=j_segs {
            let u = s as f32 / j_segs as f32;
            let a = u * std::f32::consts::TAU;
            let scallop = if (0.30..=0.46).contains(&v) { (a * 8.0).sin() * 0.032 } else { 0.0 };
            let (sa, ca) = a.sin_cos();
            let ny = if r == 0 { 0.95 } else if r <= 3 { 0.55 - r as f32 * 0.18 } else { 0.08 };
            let nl = (ca * ca + ny * ny + sa * sa).sqrt().max(1e-6);
            j_pos.extend_from_slice(&[ca * rad, y + scallop, sa * rad]);
            j_nrm.extend_from_slice(&[ca / nl, ny / nl, sa / nl]);
            j_uvs.extend_from_slice(&[u, v]);
        }
    }
    let j_stride = j_segs + 1;
    for r in 0..jelly_nodes.len() - 1 {
        for s in 0..j_segs {
            let a = (r * j_stride + s) as u16;
            let b = a + j_stride as u16;
            j_idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
        }
    }
    for t in 0..6 {
        let u_frac = t as f32 / 6.0;
        let ang = u_frac * std::f32::consts::TAU;
        let (sa, ca) = ang.sin_cos();
        let (tx, tz) = (ca * 0.24, sa * 0.24);
        let base = (j_pos.len() / 3) as u16;
        let t_segs = 6usize;
        for k in 0..=t_segs {
            let frac = k as f32 / t_segs as f32;
            let v = 0.44 + frac * 0.55;
            let y = j_ys[3] - frac * 1.65;
            let w = 0.055 * (1.0 - frac * 0.5);
            let (nx, nz) = (-sa, ca);
            j_pos.extend_from_slice(&[tx - nx * w, y, tz - nz * w, tx + nx * w, y, tz + nz * w]);
            j_nrm.extend_from_slice(&[ca, 0.12, sa, ca, 0.12, sa]);
            j_uvs.extend_from_slice(&[u_frac, v, (u_frac + 0.06).min(0.995), v]);
        }
        for k in 0..t_segs {
            let a = base + (k * 2) as u16;
            j_idx.extend_from_slice(&[a, a + 1, a + 2, a + 1, a + 3, a + 2]);
        }
    }
    let j_count = 32usize;
    let mut j_inst_pos = vec![0.0f32; j_count * 4];
    let mut j_inst_meta = vec![0.0f32; j_count * 4];
    for i in 0..j_count {
        j_inst_pos[i * 4]     = (rng.next_f32() - 0.5) * 80.0;
        j_inst_pos[i * 4 + 1] = -3.0 - rng.next_f32() * 13.5;
        j_inst_pos[i * 4 + 2] = (rng.next_f32() - 0.5) * 80.0;
        j_inst_pos[i * 4 + 3] = 1.0;
        j_inst_meta[i * 4]     = rng.next_f32();
        j_inst_meta[i * 4 + 1] = 0.85 + rng.next_f32() * 0.85;
        j_inst_meta[i * 4 + 2] = 0.16;
        j_inst_meta[i * 4 + 3] = 2.0;
    }
    let jelly = create_instanced_life_vao(gl, &j_pos, &j_nrm, &j_uvs, &j_idx, &j_inst_pos, Some(&j_inst_meta), j_count as i32)?;

    // 3) Bio-Fourier 3D Volumetric 13-Column Manta Ray (dorsal + ventral + mouth + horns + dorsal ridge)
    let (mut m_pos, mut m_nrm, mut m_uvs, mut m_idx) = (Vec::new(), Vec::new(), Vec::new(), Vec::<u16>::new());
    let manta_nodes: Vec<BioSpineNode> = manta_rig
        .spine
        .as_ref()
        .filter(|s| s.nodes.len() >= 4)
        .map(|s| s.nodes.clone())
        .unwrap_or_else(|| {
            [(0.00, 0.00, 0.14, 0.09, 0.24), (0.11, 0.29, 0.22, 0.13, 0.72),
             (0.22, 0.29, 0.34, 0.20, 1.46), (0.33, 0.29, 0.38, 0.22, 1.72),
             (0.44, 0.29, 0.31, 0.18, 1.48), (0.56, 0.29, 0.19, 0.11, 0.86),
             (0.67, 0.29, 0.06, 0.04, 0.22), (0.78, 0.29, 0.03, 0.02, 0.05),
             (0.89, 0.29, 0.02, 0.015, 0.02), (1.00, 0.29, 0.018, 0.012, 0.012)]
                .iter()
                .map(|&(s, len, radius, thickness, wing_span)| BioSpineNode { s, len, radius, thickness, wing_span })
                .collect()
        });
    let lat_cols: [f32; 13] = [-1.0, -0.84, -0.68, -0.52, -0.36, -0.18, 0.0, 0.18, 0.36, 0.52, 0.68, 0.84, 1.0];
    let mut m_zs = Vec::with_capacity(manta_nodes.len());
    let mut z_cur = 1.10f32;
    for (i, nd) in manta_nodes.iter().enumerate() {
        if i > 0 { z_cur -= if nd.len > 0.0 { nd.len } else { 0.29 }; }
        m_zs.push(z_cur);
    }

    let mut append_shell = |is_top: bool| -> usize {
        let base = m_pos.len() / 3;
        let sign = if is_top { 1.0f32 } else { -1.0f32 };
        for (i, nd) in manta_nodes.iter().enumerate() {
            let base_z = m_zs[i];
            for &u_lat in &lat_cols {
                let au = u_lat.abs();
                let span_x = u_lat * (nd.radius * 0.45 + nd.wing_span);
                let sweep_z = -au * nd.wing_span * 0.34;
                let torso_core = (-au * au * 4.6).exp();
                let dorsal_bulge = torso_core * nd.thickness * if is_top { 1.45 } else { 1.16 };
                let wing_foil = (1.0 - au * 0.94).max(0.0).powf(1.45) * nd.thickness * 0.36;
                let camber = torso_core * nd.thickness * 0.22;
                let mouth_zone = (if i == 0 { 1.0 } else if i == 1 { 0.30 } else { 0.0 }) * (1.0 - au / 0.48).max(0.0);
                let mouth_lift = if is_top { mouth_zone * 0.08 } else { -mouth_zone * 0.11 };
                let y = camber + sign * (dorsal_bulge + wing_foil) + mouth_lift;
                let z = base_z + sweep_z - if is_top { 0.0 } else { mouth_zone * 0.05 };
                let nx = u_lat * if is_top { 0.34 } else { -0.28 };
                let ny = sign * (0.90 - au * 0.10);
                let nz = (0.35 - nd.s) * 0.24 * sign;
                let nl = (nx * nx + ny * ny + nz * nz).sqrt().max(1e-6);
                m_pos.extend_from_slice(&[span_x, y, z]);
                m_nrm.extend_from_slice(&[nx / nl, ny / nl, nz / nl]);
                let v_tex = if is_top { nd.s * 0.490 } else { 0.500 + nd.s * 0.490 };
                m_uvs.extend_from_slice(&[(u_lat + 1.0) * 0.5, v_tex]);
            }
        }
        let cols = lat_cols.len();
        for i in 0..manta_nodes.len() - 1 {
            for c in 0..cols - 1 {
                let a = (base + i * cols + c) as u16;
                let b = a + cols as u16;
                if is_top {
                    m_idx.extend_from_slice(&[a, a + 1, b, b, a + 1, b + 1]);
                } else {
                    m_idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
                }
            }
        }
        base
    };

    let top_base = append_shell(true);
    let bot_base = append_shell(false);

    // Recessed 3D Filter-Feeding Mouth Interior
    let mouth_cols = [4usize, 5, 6, 7, 8];
    let m_base = (m_pos.len() / 3) as u16;
    for &ci in &mouth_cols {
        let ti = (top_base + ci) * 3;
        let bi = (bot_base + ci) * 3;
        let ux = (lat_cols[ci] + 1.0) * 0.5;
        let (tx, ty, tz) = (m_pos[ti], m_pos[ti + 1], m_pos[ti + 2]);
        let (bx, by, bz) = (m_pos[bi], m_pos[bi + 1], m_pos[bi + 2]);
        m_pos.extend_from_slice(&[tx, ty, tz, (tx + bx) * 0.44, (ty + by) * 0.50, tz - 0.34, bx, by, bz]);
        m_nrm.extend_from_slice(&[0.0, -0.35, 0.94, 0.0, 0.0, 1.0, 0.0, 0.35, 0.94]);
        m_uvs.extend_from_slice(&[ux, 0.504, ux, 0.526, ux, 0.556]);
    }
    for k in 0..mouth_cols.len() - 1 {
        let a = m_base + (k * 3) as u16;
        let b = a + 3;
        m_idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
        m_idx.extend_from_slice(&[a + 1, b + 1, a + 2, b + 1, b + 2, a + 2]);
    }

    // Curved forward cephalic fins (horns)
    for side in [-1.0f32, 1.0f32] {
        let cb = (m_pos.len() / 3) as u16;
        m_pos.extend_from_slice(&[
            side * 0.19,  0.10, m_zs[0] - 0.02,
            side * 0.38,  0.04, m_zs[0] - 0.14,
            side * 0.25, -0.02, m_zs[0] + 0.50,
            side * 0.21, -0.10, m_zs[0] - 0.04,
        ]);
        m_nrm.extend_from_slice(&[
            0.0, 1.0, 0.2,  side * 0.55, 0.75, 0.2,  -side * 0.25, 0.45, 0.85,  0.0, -1.0, 0.2,
        ]);
        let cu = if side < 0.0 { 0.34 } else { 0.66 };
        m_uvs.extend_from_slice(&[cu, 0.02, cu + side * 0.06, 0.03, cu, 0.005, cu, 0.52]);
        m_idx.extend_from_slice(&[cb, cb + 1, cb + 2, cb, cb + 2, cb + 3, cb + 1, cb + 3, cb + 2]);
    }

    // Dorsal fin ridge at tail base (P5..P6)
    let df = (m_pos.len() / 3) as u16;
    m_pos.extend_from_slice(&[
        0.0, 0.16, m_zs[5],  0.0, 0.34, m_zs[6] + 0.06,  0.0, 0.06, m_zs[6] - 0.12,
    ]);
    m_nrm.extend_from_slice(&[1.0, 0.35, 0.0, 1.0, 0.35, 0.0, 1.0, 0.35, 0.0]);
    m_uvs.extend_from_slice(&[0.50, 0.28, 0.50, 0.32, 0.50, 0.34]);
    m_idx.extend_from_slice(&[df, df + 1, df + 2, df, df + 2, df + 1]);

    let m_count = 5usize;
    let mut m_inst_pos = vec![0.0f32; m_count * 4];
    let mut m_inst_meta = vec![0.0f32; m_count * 4];
    for i in 0..m_count {
        m_inst_pos[i * 4]     = (i as f32 - 2.0) * 16.0;
        m_inst_pos[i * 4 + 1] = -6.5 - i as f32 * 2.2;
        m_inst_pos[i * 4 + 2] = (i as f32 - 2.0) * 13.0;
        m_inst_pos[i * 4 + 3] = 2.0;
        m_inst_meta[i * 4]     = i as f32 * 0.21;
        m_inst_meta[i * 4 + 1] = 1.45 + (i % 3) as f32 * 0.28;
        m_inst_meta[i * 4 + 2] = 0.11 + (i % 3) as f32 * 0.024;
        m_inst_meta[i * 4 + 3] = 12.5 + i as f32 * 3.2;
    }
    let manta = create_instanced_life_vao(gl, &m_pos, &m_nrm, &m_uvs, &m_idx, &m_inst_pos, Some(&m_inst_meta), m_count as i32)?;

    // 4) Oasis Corals & Sea Anemones
    let (c_pos, c_nrm, c_uvs, c_idx) = build_subdivided_billboard(1.20, 0.0, 2.30, 2, 6);
    let c_count = 150usize;
    let mut c_inst_pos = vec![0.0f32; c_count * 4];
    let mut c_inst_meta = vec![0.0f32; c_count * 4];
    for i in 0..c_count {
        c_inst_pos[i * 4]     = (rng.next_f32() - 0.5) * 84.0;
        c_inst_pos[i * 4 + 1] = -14.0;
        c_inst_pos[i * 4 + 2] = (rng.next_f32() - 0.5) * 84.0;
        c_inst_pos[i * 4 + 3] = 3.0;
        c_inst_meta[i * 4]     = rng.next_f32();
        c_inst_meta[i * 4 + 1] = 0.85 + rng.next_f32() * 1.25;
        c_inst_meta[i * 4 + 2] = 0.0;
        c_inst_meta[i * 4 + 3] = 0.0;
    }
    let coral = create_instanced_life_vao(gl, &c_pos, &c_nrm, &c_uvs, &c_idx, &c_inst_pos, Some(&c_inst_meta), c_count as i32)?;

    Ok(AbyssalWildlife { school, jelly, manta, coral })
}
