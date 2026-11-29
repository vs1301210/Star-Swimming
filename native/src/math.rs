pub type Mat4 = [f32; 16];

pub struct CamBasis {
    pub forward: [f32; 3],
    pub right: [f32; 3],
    pub up: [f32; 3],
}

impl Default for CamBasis {
    fn default() -> Self {
        Self {
            forward: [0.0, 0.0, 1.0],
            right: [1.0, 0.0, 0.0],
            up: [0.0, 1.0, 0.0],
        }
    }
}

pub fn mat4_identity() -> Mat4 {
    [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ]
}

pub fn mat4_mul(a: &Mat4, b: &Mat4) -> Mat4 {
    let mut out = [0.0f32; 16];
    for c in 0..4 {
        let b0 = b[c * 4];
        let b1 = b[c * 4 + 1];
        let b2 = b[c * 4 + 2];
        let b3 = b[c * 4 + 3];
        out[c * 4]     = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
        out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
        out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
        out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    out
}

pub fn mat4_from_trs(tx: f32, ty: f32, tz: f32, rx: f32, ry: f32, rz: f32, scale: f32) -> Mat4 {
    let (sx, cx) = rx.sin_cos();
    let (sy, cy) = ry.sin_cos();
    let (sz, cz) = rz.sin_cos();

    let r00 = (cy * cz + sy * sx * sz) * scale;
    let r10 = (cx * sz) * scale;
    let r20 = (-sy * cz + cy * sx * sz) * scale;

    let r01 = (-cy * sz + sy * sx * cz) * scale;
    let r11 = (cx * cz) * scale;
    let r21 = (sy * sz + cy * sx * cz) * scale;

    let r02 = (sy * cx) * scale;
    let r12 = (-sx) * scale;
    let r22 = (cy * cx) * scale;

    [
        r00, r10, r20, 0.0,
        r01, r11, r21, 0.0,
        r02, r12, r22, 0.0,
        tx,  ty,  tz,  1.0,
    ]
}

pub fn mat4_perspective(fov_y: f32, aspect: f32, near: f32, far: f32) -> Mat4 {
    let f = 1.0 / (fov_y * 0.5).tan();
    let nf = 1.0 / (near - far);
    let mut out = [0.0f32; 16];
    out[0] = f / aspect.max(0.01);
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1.0;
    out[14] = 2.0 * far * near * nf;
    out
}

pub fn mat4_look_at(eye: [f32; 3], target: [f32; 3], up: [f32; 3], basis: &mut CamBasis) -> Mat4 {
    let mut fx = target[0] - eye[0];
    let mut fy = target[1] - eye[1];
    let mut fz = target[2] - eye[2];
    let fl = (fx * fx + fy * fy + fz * fz).sqrt().max(1e-6);
    fx /= fl; fy /= fl; fz /= fl;

    let mut rx = fy * up[2] - fz * up[1];
    let mut ry = fz * up[0] - fx * up[2];
    let mut rz = fx * up[1] - fy * up[0];
    let rl = (rx * rx + ry * ry + rz * rz).sqrt().max(1e-6);
    rx /= rl; ry /= rl; rz /= rl;

    let ux = ry * fz - rz * fy;
    let uy = rz * fx - rx * fz;
    let uz = rx * fy - ry * fx;

    basis.forward = [fx, fy, fz];
    basis.right = [rx, ry, rz];
    basis.up = [ux, uy, uz];

    [
        rx, ux, -fx, 0.0,
        ry, uy, -fy, 0.0,
        rz, uz, -fz, 0.0,
        -(rx * eye[0] + ry * eye[1] + rz * eye[2]),
        -(ux * eye[0] + uy * eye[1] + uz * eye[2]),
         (fx * eye[0] + fy * eye[1] + fz * eye[2]),
        1.0,
    ]
}

pub struct SeededRng {
    s: u32,
}

impl SeededRng {
    pub fn new(seed: u32) -> Self {
        Self { s: seed }
    }
    pub fn next_f32(&mut self) -> f32 {
        self.s = self.s.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.s as f64 / 4294967296.0) as f32
    }
}
