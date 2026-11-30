mod assets;
mod math;

use assets::{load_json, load_smooth_png_texture, locate_dir, pack_bio_series, BioRigJson};
use glow::HasContext;
use glutin::config::ConfigTemplateBuilder;
use glutin::context::{ContextApi, ContextAttributesBuilder, PossiblyCurrentContext, Version};
use glutin::display::GetGlDisplay;
use glutin::prelude::*;
use glutin::surface::{Surface, SwapInterval, WindowSurface};
use glutin_winit::{DisplayBuilder, GlWindow};
use math::{mat4_look_at, mat4_mul, mat4_perspective, CamBasis};
use raw_window_handle::HasWindowHandle;
use std::ffi::CString;
use std::fs;
use std::num::NonZeroU32;
use std::path::{Path, PathBuf};
use std::time::{Instant, SystemTime};
use winit::application::ApplicationHandler;
use winit::dpi::PhysicalSize;
use winit::event::{ElementState, KeyEvent, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Window, WindowId};

fn as_u8_slice<T>(slice: &[T]) -> &[u8] {
    unsafe { std::slice::from_raw_parts(slice.as_ptr() as *const u8, std::mem::size_of_val(slice)) }
}

unsafe fn compile_program(gl: &glow::Context, vpath: &Path, fpath: &Path) -> Result<glow::Program, String> {
    let vsrc = fs::read_to_string(vpath).map_err(|e| format!("{}: {e}", vpath.display()))?;
    let fsrc = fs::read_to_string(fpath).map_err(|e| format!("{}: {e}", fpath.display()))?;

    let vs = gl.create_shader(glow::VERTEX_SHADER).map_err(|e| e.to_string())?;
    gl.shader_source(vs, &vsrc);
    gl.compile_shader(vs);
    if !gl.get_shader_compile_status(vs) {
        let log = gl.get_shader_info_log(vs);
        gl.delete_shader(vs);
        return Err(format!("VERT: {log}"));
    }

    let fs_sh = gl.create_shader(glow::FRAGMENT_SHADER).map_err(|e| e.to_string())?;
    gl.shader_source(fs_sh, &fsrc);
    gl.compile_shader(fs_sh);
    if !gl.get_shader_compile_status(fs_sh) {
        let log = gl.get_shader_info_log(fs_sh);
        gl.delete_shader(vs);
        gl.delete_shader(fs_sh);
        return Err(format!("FRAG: {log}"));
    }

    let prog = gl.create_program().map_err(|e| e.to_string())?;
    gl.attach_shader(prog, vs);
    gl.attach_shader(prog, fs_sh);
    gl.link_program(prog);
    gl.delete_shader(vs);
    gl.delete_shader(fs_sh);
    if !gl.get_program_link_status(prog) {
        let log = gl.get_program_info_log(prog);
        gl.delete_program(prog);
        return Err(format!("LINK: {log}"));
    }
    Ok(prog)
}

fn smoothstep_f(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// Evaluate authentic Mobula birostris (Giant Oceanic Manta Ray) anatomical cross-section at spine s in [0..1]
/// Calibrated directly from real dorsal, frontal, ventral, and lateral swimming reference photos:
/// - Broad terminal head with lateral eye stalks (s = 0.00..0.07)
/// - Subtle neck waist (s = 0.08) flowing into swept falcate/sickle wings peaking at s = 0.33 (wingspan ~4.3x)
/// - Concave curved trailing margin + pair of soft pelvic fins flanking tail base (s = 0.54..0.63)
/// - Long slender whip tail (s = 0.63..1.00)
fn eval_manta_anatomy(s: f32) -> (f32, f32, f32, f32) {
    // Longitudinal Z: head rim (+1.18) -> tail base (-0.88 at s=0.62) -> whip tail tip (-2.28 at s=1.00)
    let z = if s <= 0.62 {
        let u = s / 0.62;
        1.18 - u * 2.06
    } else {
        let u = (s - 0.62) / 0.38;
        -0.88 - u * 1.40
    };

    // Authentic falcate wingspan half-width (Fotos 3, 4 & 8: convex swept leading edge, CONCAVE sickle trailing edge!)
    let half_w = if s < 0.62 {
        // Cranial width + gentle lateral eye-stalk swell around s = 0.035 + organic neck waist at s = 0.095
        let head_w = 0.44 + 0.050 * (-((s - 0.035) / 0.032).powi(2)).exp()
            - 0.055 * (-((s - 0.095) / 0.038).powi(2)).exp();
        // Sweeping falcate pectoral wing: peaks cleanly at s = 0.29, then CONCAVE trailing edge sweeps inward!
        let wing_rise = smoothstep_f(0.08, 0.29, s).powf(0.82);
        let wing_fall = (1.0 - smoothstep_f(0.29, 0.58, s)).powf(1.55); // exponent > 1 => concave sickle trailing margin!
        let wing_peak = wing_rise * wing_fall;
        // Soft rounded pelvic fin lobes flanking tail base (s in [0.51..0.62])
        let pelvic = 0.17 * (-((s - 0.565) / 0.040).powi(2)).exp();
        let body_taper = 1.0 - smoothstep_f(0.45, 0.62, s);
        head_w * (0.24 + 0.76 * body_taper) + 2.02 * wing_peak + pelvic
    } else {
        // Long delicate whip tail
        let u = (s - 0.62) / 0.38;
        0.040 * (1.0 - u).powf(1.35) + 0.006
    };

    // Fusiform hydrodynamic body thickness (sleek ~10% height/span ratio, muscular chest around s = 0.24)
    let thickness = if s < 0.62 {
        let head_th = 0.128 * (1.0 - smoothstep_f(0.0, 0.14, s) * 0.12);
        let chest_arch = 0.092 * (-((s - 0.25) / 0.17).powi(2)).exp();
        let rear_taper = 1.0 - smoothstep_f(0.36, 0.62, s) * 0.80;
        (head_th + chest_arch) * rear_taper
    } else {
        let u = (s - 0.62) / 0.38;
        0.026 * (1.0 - u).powf(1.30) + 0.004
    };

    // Backward wingtip sweep factor (zero at head/tail, graceful sickle curve across pectoral span)
    let sweep_factor = smoothstep_f(0.08, 0.28, s) * (1.0 - smoothstep_f(0.45, 0.62, s));
    (z, half_w, thickness, sweep_factor)
}

/// Build an anatomically authentic 45x33 parametric 3D Mobula birostris mesh:
/// - Falcate swept pectoral wings with concave trailing margin & sealed hydrofoil edges
/// - Lateral eye stalks with glossy spherical eyes
/// - Deep 6-ring terminal filter-feeding mouth tunnel (zero belly clipping, watertight jaw animation)
/// - Broad spoon-shaped rolled cephalic fin lobes emerging seamlessly from the mouth corners
/// - 3D volumetric falcate dorsal fin + pelvic fin lobes + long slender whip tail
unsafe fn build_manta_vao(gl: &glow::Context, _rig: &BioRigJson) -> Result<(glow::VertexArray, i32), String> {
    let (mut pos, mut nrm, mut uvs, mut idx) = (Vec::new(), Vec::new(), Vec::new(), Vec::<u16>::new());

    let n_rows = 45usize;
    let n_cols = 33usize; // 16 columns per wing -> silky falcate leading/trailing curves & wingtips!

    // Non-uniform longitudinal stations: extra density at head/mouth (0..0.14), wings (0.14..0.62), and whip tail
    let mut s_rows = Vec::with_capacity(n_rows);
    for r in 0..n_rows {
        let u = r as f32 / (n_rows - 1) as f32;
        let s = if u < 0.78 {
            // 35 rows for head + wings + pelvic base (s in [0.00..0.62])
            let t = u / 0.78;
            // Slight clustering near head (t=0) and pelvic base (t=1)
            0.62 * (0.88 * t + 0.12 * (0.5 - 0.5 * (t * std::f32::consts::PI).cos()))
        } else {
            // 10 rows for the long whip tail (s in [0.62..1.00])
            let t = (u - 0.78) / 0.22;
            0.62 + 0.38 * t
        };
        s_rows.push(s.clamp(0.0, 1.0));
    }

    let mut lat_cols = Vec::with_capacity(n_cols);
    for c in 0..n_cols {
        let f = (c as f32 / (n_cols - 1) as f32) * 2.0 - 1.0;
        // Strict monotonic [-1..0..+1] with gentle wingtip clustering
        let curved = if f.abs() < 1e-6 {
            0.0
        } else {
            f.signum() * (f.abs() * std::f32::consts::FRAC_PI_2).sin().powf(0.86)
        };
        lat_cols.push(curved);
    }

    let mut append_shell = |is_top: bool| -> usize {
        let base = pos.len() / 3;
        let sign = if is_top { 1.0f32 } else { -1.0f32 };
        let mut grid_pos = vec![[0.0f32; 3]; n_rows * n_cols];

        for (i, &s) in s_rows.iter().enumerate() {
            let (base_z, half_w, thickness, sweep_factor) = eval_manta_anatomy(s);
            for (c, &u_lat) in lat_cols.iter().enumerate() {
                let au = u_lat.abs();
                let span_x = u_lat * half_w;

                // Graceful falcate backward sweep along the wing span (keeps head rim broad & straight/gently curved!)
                let head_curve = -au * au * 0.07 * (1.0 - smoothstep_f(0.0, 0.14, s));
                let wing_sweep = -au.powf(1.52) * (half_w * 0.28) * sweep_factor;
                let mut z = base_z + head_curve + wing_sweep;

                // Subtle backward sickle curl of the extreme wingtips (Fotos 3, 4 & 8!)
                z -= au.powf(3.8) * 0.22 * sweep_factor;

                // Watertight sealed hydrofoil wingtip edge (top & bottom shells meet seamlessly at au = 1.0)
                // Keep a tiny rounded thickness at the front head cheeks (s < 0.08) for the eye stalks!
                let head_mask = 1.0 - smoothstep_f(0.0, 0.10, s);
                let edge_seal = ((1.0 - au.powf(5.0)).max(0.0) + 0.18 * head_mask * (1.0 - au.powf(10.0)).max(0.0)).min(1.0);

                // Fusiform central torso smoothly blending into muscular pectoral roots
                let torso_core = (-au * au * 2.3).exp();
                let dorsal_bulge = torso_core * thickness * if is_top { 0.88 } else { 0.62 };
                let wing_foil = (1.0 - au * 0.94).max(0.0).powf(1.15) * thickness * 0.34;
                let camber = torso_core * thickness * 0.10;

                // Subtle lateral cranial brow ridge above the eye stalks (s ~ 0.035, au ~ 0.82)
                let eye_brow = 0.024 * (-((s - 0.035) / 0.032).powi(2)).exp()
                    * (-((au - 0.85) / 0.18).powi(2)).exp();

                // Wide terminal rectangular-arch mouth opening lip at s in [0..0.09], au in [0..0.76]
                let mouth_lat = 1.0 - smoothstep_f(0.58, 0.84, au);
                let mouth_s = (1.0 - s / 0.09).max(0.0).powf(1.45);
                let mouth_zone = mouth_s * mouth_lat;
                let mouth_lift = if is_top { mouth_zone * 0.036 } else { -mouth_zone * 0.034 };

                let y = camber + sign * ((dorsal_bulge + wing_foil) * edge_seal + eye_brow) + mouth_lift;
                if !is_top {
                    // Lower lip sits gently recessed behind upper lip (smooth chin line, zero crease!)
                    z -= mouth_zone * 0.032;
                }

                // Enforce strict monotonic Z progression along every column (zero self-folding possible)
                if i > 0 {
                    let prev_z = grid_pos[(i - 1) * n_cols + c][2];
                    if z > prev_z - 0.003 {
                        z = prev_z - 0.003;
                    }
                }
                grid_pos[i * n_cols + c] = [span_x, y, z];
            }
        }

        // Compute smooth analytical finite-difference normals across the 45x33 grid
        for i in 0..n_rows {
            let s = s_rows[i];
            for c in 0..n_cols {
                let p = grid_pos[i * n_cols + c];
                let p_l = grid_pos[i * n_cols + c.saturating_sub(1)];
                let p_r = grid_pos[i * n_cols + (c + 1).min(n_cols - 1)];
                let p_f = grid_pos[i.saturating_sub(1) * n_cols + c];
                let p_b = grid_pos[(i + 1).min(n_rows - 1) * n_cols + c];

                let tx = [p_r[0] - p_l[0], p_r[1] - p_l[1], p_r[2] - p_l[2]];
                let tz = [p_f[0] - p_b[0], p_f[1] - p_b[1], p_f[2] - p_b[2]];
                let mut nx = tz[1] * tx[2] - tz[2] * tx[1];
                let mut ny = tz[2] * tx[0] - tz[0] * tx[2];
                let mut nz = tz[0] * tx[1] - tz[1] * tx[0];
                if !is_top { nx = -nx; ny = -ny; nz = -nz; }
                let nl = (nx * nx + ny * ny + nz * nz).sqrt();
                let n = if nl > 1e-6 { [nx / nl, ny / nl, nz / nl] } else { [0.0, sign, 0.0] };

                pos.extend_from_slice(&p);
                nrm.extend_from_slice(&n);
                let v_tex = if is_top { s * 0.490 } else { 0.500 + s * 0.490 };
                uvs.extend_from_slice(&[(lat_cols[c] + 1.0) * 0.5, v_tex]);
            }
        }

        for i in 0..n_rows - 1 {
            for c in 0..n_cols - 1 {
                let a = (base + i * n_cols + c) as u16;
                let b = a + n_cols as u16;
                if is_top {
                    idx.extend_from_slice(&[a, a + 1, b, b, a + 1, b + 1]);
                } else {
                    idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
                }
            }
        }
        base
    };

    let top_base = append_shell(true);
    let bot_base = append_shell(false);

    // =========================================================================
    // DEEP 5-ROW WATERTIGHT TERMINAL FILTER-FEEDING MOUTH CAVITY (Photos 5 & 7)
    // Upper lip (0.4920) -> upper inner palate (0.4935) -> deep gill throat (0.4950)
    // -> lower inner floor (0.4965) -> lower lip (0.4980). Never clips belly!
    // =========================================================================
    let m_rows = 5usize;
    let m_base = (pos.len() / 3) as u16;
    for ci in 0..n_cols {
        let ti = (top_base + ci) * 3;
        let bi = (bot_base + ci) * 3;
        let ux = (lat_cols[ci] + 1.0) * 0.5;
        let au = lat_cols[ci].abs();
        let (tx, ty, tz) = (pos[ti], pos[ti + 1], pos[ti + 2]);
        let (bx, by, bz) = (pos[bi], pos[bi + 1], pos[bi + 2]);

        // Wide open tunnel across au < 0.78, tapering smoothly to sealed cheek corners at au -> 1.0
        let mouth_w = 1.0 - smoothstep_f(0.55, 0.85, au);
        let max_depth = 0.012 + 0.34 * mouth_w;

        for mr in 0..m_rows {
            let f = mr as f32 / (m_rows - 1) as f32; // 0 = top lip, 0.5 = deep throat, 1 = bottom lip
            let arch = (f * std::f32::consts::PI).sin(); // 0 at lips -> 1 at throat center
            let px = tx * (1.0 - f) + bx * f;
            // Gently compress vertical opening deeper inside the throat so tunnel stays strictly inside body!
            let mid_y = (ty + by) * 0.5;
            let raw_y = ty * (1.0 - f) + by * f;
            let py = raw_y * (1.0 - 0.32 * arch) + mid_y * (0.32 * arch);
            let pz = (tz * (1.0 - f) + bz * f) - max_depth * arch.powf(0.85);

            // Smooth inward-facing cavity normal
            let ny = (f - 0.5) * 1.4;
            let nz = 0.85;
            let nl = (ny * ny + nz * nz).sqrt();
            pos.extend_from_slice(&[px, py, pz]);
            nrm.extend_from_slice(&[0.0, ny / nl, nz / nl]);
            // Dedicated mouth cavity UV range [0.4920 .. 0.4980]
            uvs.extend_from_slice(&[ux, 0.4920 + f * 0.0060]);
        }
    }
    for ci in 0..(n_cols - 1) {
        for mr in 0..(m_rows - 1) {
            let a = m_base + (ci * m_rows + mr) as u16;
            let b = m_base + ((ci + 1) * m_rows + mr) as u16;
            idx.extend_from_slice(&[a, b, a + 1,  b, b + 1, a + 1]);
        }
    }

    // =========================================================================
    // AUTHENTIC BROAD SPOON-SHAPED CEPHALIC FIN LOBES (Photos 1, 5, 6 & 7!)
    // Dedicated negative UV band v in [-0.45 .. -0.05] for 100% seamless continuous
    // dark-indigo-outside to pearlescent-white-inside shading (ZERO seam stripes!)
    // =========================================================================
    let (z0, head_half_w, _, _) = eval_manta_anatomy(0.0);
    let l_rings = 18usize;
    let l_segs = 16usize;
    for side in [-1.0f32, 1.0f32] {
        let lb = (pos.len() / 3) as u16;
        for r in 0..=l_rings {
            let t = r as f32 / l_rings as f32; // 0 = anchored in mouth corner cheek -> 1 = smooth rounded spoon tip
            // Smooth root blend inside cheek -> broad spoon paddle -> soft continuous rounded oval tip!
            let root_in = smoothstep_f(0.0, 0.20, t);
            let tip_t = ((1.0 - t) / 0.82).clamp(0.0, 1.0);
            let tip_round = if r == l_rings { 0.0 } else { tip_t.powf(0.52) };
            let width_env = (0.34 + 0.66 * root_in) * tip_round;

            // Path: starts deeply rooted in lateral mouth corner, bows gently forward & curls smoothly INWARD!
            let cx = side * (head_half_w * 0.86 + 0.036 * (t * std::f32::consts::PI).sin() - 0.165 * t.powf(1.75));
            let cy = -0.006 - 0.062 * t.powf(1.30) + 0.010 * (t * std::f32::consts::PI).sin();
            let cz = (z0 - 0.13) + t * 0.54 - 0.035 * t * t;

            // Sleek flattened vertical spoon paddle (smooth oval tip, never square!)
            let rx = 0.018 * (0.40 + 0.60 * width_env);
            let ry = 0.094 * width_env;
            let tilt = side * (0.26 + 0.26 * t);
            let (st, ct) = tilt.sin_cos();

            for s in 0..=l_segs {
                let a = (s as f32 / l_segs as f32) * std::f32::consts::TAU;
                let (sa, ca) = a.sin_cos();
                // Gentle concave spoon curvature cradling water toward the mouth
                let lx = ca * rx - side * (1.0 - sa * sa) * 0.014 * width_env;
                let ly = sa * ry;
                let rx_p = lx * ct - ly * st;
                let ry_p = lx * st + ly * ct;

                let px = cx + rx_p;
                let py = cy + ry_p;
                let pz = cz - ca * side * 0.018 * (1.0 - t * 0.5);
                pos.extend_from_slice(&[px, py, pz]);

                let n_lx = ca;
                let n_ly = sa * 0.48;
                let nx = n_lx * ct - n_ly * st;
                let ny = n_lx * st + n_ly * ct;
                let nz = 0.25 + 0.55 * t * t;
                let nlen = (nx * nx + ny * ny + nz * nz).sqrt();
                nrm.extend_from_slice(&[nx / nlen, ny / nlen, nz / nlen]);

                // Continuous outer-to-inner factor in [0..1]: 1.0 = outer dorsal dark indigo, 0.0 = inner pearlescent white!
                let outer_mix = ((ca * side) * 0.5 + 0.5).clamp(0.0, 1.0);
                // Dedicated cephalic UV range: u = outer_mix in [0..1], v = -0.10 - 0.30 * t (in [-0.40..-0.10])
                uvs.extend_from_slice(&[outer_mix, -0.10 - 0.30 * t]);
            }
        }
        let l_stride = (l_segs + 1) as u16;
        for r in 0..l_rings {
            for s in 0..l_segs {
                let a = lb + (r as u16) * l_stride + (s as u16);
                let b = a + l_stride;
                idx.extend_from_slice(&[a, a + 1, b, b, a + 1, b + 1]);
            }
        }
    }

    // =========================================================================
    // LATERAL EYE STALKS / GLOSSY OBSIDIAN EYES (Photos 1, 5, 6 & 7!)
    // Embedded flush into the lateral cranial corners just above the cephalic root,
    // using dedicated eye UV (v = -0.80) so vertex shader locks them 100% to the head!
    // =========================================================================
    let (ez, e_hw, _, _) = eval_manta_anatomy(0.042);
    let e_rings = 7usize;
    let e_segs = 12usize;
    for side in [-1.0f32, 1.0f32] {
        let eb = (pos.len() / 3) as u16;
        let ecx = side * (e_hw * 0.90);
        let ecy = 0.018;
        let ecz = ez - 0.055; // matches head_curve at au ~ 0.90 -> 100% flush with cranial cheek!
        for r in 0..=e_rings {
            let phi = (r as f32 / e_rings as f32) * std::f32::consts::PI;
            let (sp, cp) = phi.sin_cos();
            for s in 0..=e_segs {
                let th = (s as f32 / e_segs as f32) * std::f32::consts::TAU;
                let (st, ct) = th.sin_cos();
                let nx = sp * ct;
                let ny = cp;
                let nz = sp * st;
                pos.extend_from_slice(&[ecx + nx * 0.032, ecy + ny * 0.024, ecz + nz * 0.032]);
                nrm.extend_from_slice(&[nx, ny, nz]);
                // Dedicated glossy obsidian eye UV (v = -0.80): locked to head, zero tail wobble!
                uvs.extend_from_slice(&[if side < 0.0 { 0.0 } else { 1.0 }, -0.80]);
            }
        }
        let e_stride = (e_segs + 1) as u16;
        for r in 0..e_rings {
            for s in 0..e_segs {
                let a = eb + (r as u16) * e_stride + (s as u16);
                let b = a + e_stride;
                idx.extend_from_slice(&[a, b, a + 1, b, b + 1, a + 1]);
            }
        }
    }

    // =========================================================================
    // 3D VOLUMETRIC FALCATE DORSAL FIN AT TAIL BASE (Photos 1, 2, 5 & 6!)
    // =========================================================================
    let (df_z0, _, df_th0, _) = eval_manta_anatomy(0.53);
    let (df_z1, _, df_th1, _) = eval_manta_anatomy(0.61);
    let df = (pos.len() / 3) as u16;
    // Sleek 3D triangular fin with smooth thickness on left & right flanks
    let y_base0 = df_th0 * 0.85;
    let y_base1 = df_th1 * 0.70;
    let y_tip = y_base0 + 0.145;
    let z_tip = df_z1 + 0.03; // swept gracefully backward!
    let w_fin = 0.020;
    pos.extend_from_slice(&[
        // 0: front root, 1: left base, 2: right base, 3: back root, 4: curved tip
        0.0,    y_base0, df_z0,
       -w_fin,  y_base0 * 0.82, (df_z0 + df_z1) * 0.50,
        w_fin,  y_base0 * 0.82, (df_z0 + df_z1) * 0.50,
        0.0,    y_base1, df_z1,
        0.0,    y_tip,   z_tip,
    ]);
    nrm.extend_from_slice(&[
        0.0, 0.5, 0.86,
       -0.95, 0.3, 0.0,
        0.95, 0.3, 0.0,
        0.0, 0.4, -0.9,
        0.0, 0.8, -0.6,
    ]);
    uvs.extend_from_slice(&[
        0.50, 0.27,  0.48, 0.29,  0.52, 0.29,  0.50, 0.31,  0.50, 0.30,
    ]);
    idx.extend_from_slice(&[
        df, df + 1, df + 4,
        df + 1, df + 3, df + 4,
        df, df + 4, df + 2,
        df + 2, df + 4, df + 3,
    ]);

    let vao = gl.create_vertex_array().map_err(|e| e.to_string())?;
    gl.bind_vertex_array(Some(vao));
    let bind = |loc: u32, data: &[f32], comps: i32| -> Result<(), String> {
        let b = gl.create_buffer().map_err(|e| e.to_string())?;
        gl.bind_buffer(glow::ARRAY_BUFFER, Some(b));
        gl.buffer_data_u8_slice(glow::ARRAY_BUFFER, as_u8_slice(data), glow::STATIC_DRAW);
        gl.enable_vertex_attrib_array(loc);
        gl.vertex_attrib_pointer_f32(loc, comps, glow::FLOAT, false, 0, 0);
        Ok(())
    };
    bind(0, &pos, 3)?;
    bind(1, &nrm, 3)?;
    bind(2, &uvs, 2)?;
    let ibo = gl.create_buffer().map_err(|e| e.to_string())?;
    gl.bind_buffer(glow::ELEMENT_ARRAY_BUFFER, Some(ibo));
    gl.buffer_data_u8_slice(glow::ELEMENT_ARRAY_BUFFER, as_u8_slice(&idx), glow::STATIC_DRAW);
    gl.bind_vertex_array(None);
    Ok((vao, idx.len() as i32))
}

struct SnapshotJob {
    out_path: PathBuf,
    preset: String,
    frames_left: u32,
}

struct MantaLabApp {
    window: Option<Window>,
    gl_surface: Option<Surface<WindowSurface>>,
    gl_ctx: Option<PossiblyCurrentContext>,
    gl: Option<glow::Context>,

    shaders_dir: PathBuf,
    frag_mtime: Option<SystemTime>,
    last_hot_check: Instant,

    prog_bg: Option<glow::Program>,
    prog_manta: Option<glow::Program>,
    empty_vao: Option<glow::VertexArray>,
    manta_vao: Option<glow::VertexArray>,
    manta_idx_count: i32,
    png_skin: Option<glow::Texture>,

    manta_wing: Vec<f32>,
    manta_spine: Vec<f32>,
    manta_depth: Vec<f32>,
    cycle_hz: f32,

    // Orbit camera state
    yaw: f32,
    pitch: f32,
    dist: f32,
    target: [f32; 3],
    left_down: bool,
    right_down: bool,
    last_cursor: Option<(f64, f64)>,

    // Lab controls
    skin_mode: i32,   // 0=Vector SDF+Hex, 1=PNG 512, 2=Hex Overlay
    hex_preset: usize, // 0=Fine(54), 1=Medium(32), 2=Macro(18)
    anim_mode: i32,   // 0=Idle, 1=Hanifaru, 2=S-Carve, 3=Mouth
    paused: bool,
    elapsed: f32,
    last_time: Instant,
    width: i32,
    height: i32,
    snapshot: Option<SnapshotJob>,
}

const HEX_DENSITIES: [f32; 3] = [54.0, 32.0, 18.0];
const HEX_LABELS: [&str; 3] = ["Fino (54)", "Medio (32)", "Macro (18)"];
const SKIN_LABELS: [&str; 3] = ["Vetor SDF + Hexagono", "PNG 512x512 (Antiga)", "Grade Hexagonal (Debug)"];
const ANIM_LABELS: [&str; 4] = ["Onda Idle", "Loop Hanifaru", "Curva S 3D", "Boca Aberta"];

impl MantaLabApp {
    fn new(snapshot: Option<SnapshotJob>) -> Self {
        let mut app = Self {
            window: None,
            gl_surface: None,
            gl_ctx: None,
            gl: None,
            shaders_dir: PathBuf::new(),
            frag_mtime: None,
            last_hot_check: Instant::now(),
            prog_bg: None,
            prog_manta: None,
            empty_vao: None,
            manta_vao: None,
            manta_idx_count: 0,
            png_skin: None,
            manta_wing: vec![0.0; 24],
            manta_spine: vec![0.0; 16],
            manta_depth: vec![0.0; 16],
            cycle_hz: 0.40,
            yaw: 0.62,
            pitch: 0.44,
            dist: 4.1,
            target: [0.0, 0.0, 0.1],
            left_down: false,
            right_down: false,
            last_cursor: None,
            skin_mode: 0,
            hex_preset: 1,
            anim_mode: 0,
            paused: false,
            elapsed: 0.85,
            last_time: Instant::now(),
            width: 1280,
            height: 720,
            snapshot: None,
        };
        if let Some(job) = snapshot {
            match job.preset.as_str() {
                "dorsal" => {
                    app.yaw = 0.55; app.pitch = 0.58; app.dist = 3.7;
                    app.skin_mode = 0; app.hex_preset = 1; app.paused = true; app.elapsed = 0.65;
                }
                "belly" => {
                    app.yaw = 0.35; app.pitch = -0.68; app.dist = 3.3;
                    app.skin_mode = 0; app.hex_preset = 0; app.anim_mode = 3; app.paused = true; app.elapsed = 1.05;
                }
                "hexzoom" => {
                    app.yaw = 0.45; app.pitch = 0.72; app.dist = 1.65;
                    app.target = [0.45, 0.05, 0.25];
                    app.skin_mode = 2; app.hex_preset = 1; app.paused = true; app.elapsed = 0.45;
                }
                "top" => {
                    app.yaw = 0.0; app.pitch = 1.48; app.dist = 4.9;
                    app.target = [0.0, 0.0, -0.15];
                    app.skin_mode = 0; app.hex_preset = 1; app.paused = true; app.elapsed = 0.35;
                }
                "side" => {
                    app.yaw = 1.38; app.pitch = 0.18; app.dist = 4.4;
                    app.target = [0.0, 0.0, -0.10];
                    app.skin_mode = 0; app.hex_preset = 1; app.paused = true; app.elapsed = 0.65;
                }
                "front" => {
                    app.yaw = 0.22; app.pitch = 0.04; app.dist = 2.55;
                    app.target = [0.0, -0.02, 0.78];
                    app.skin_mode = 0; app.hex_preset = 1; app.anim_mode = 3; app.paused = true; app.elapsed = 1.05;
                }
                _ => {}
            }
            app.snapshot = Some(job);
        }
        app
    }

    fn update_title(&self) {
        if let Some(win) = &self.window {
            win.set_title(&format!(
                "MantaLab 3D | [1-3] {} | [H] Hex {} | [M] {} | Mouse: Girar/Zoom | [D/B/F/R] Cameras",
                SKIN_LABELS[self.skin_mode as usize],
                HEX_LABELS[self.hex_preset],
                ANIM_LABELS[self.anim_mode as usize]
            ));
        }
    }

    unsafe fn upload_rig_uniforms(&self, gl: &glow::Context) {
        if let Some(p) = self.prog_manta {
            gl.use_program(Some(p));
            if let Some(l) = gl.get_uniform_location(p, "uMantaWing")  { gl.uniform_4_f32_slice(Some(&l), &self.manta_wing); }
            if let Some(l) = gl.get_uniform_location(p, "uMantaSpine") { gl.uniform_4_f32_slice(Some(&l), &self.manta_spine); }
            if let Some(l) = gl.get_uniform_location(p, "uMantaDepth") { gl.uniform_4_f32_slice(Some(&l), &self.manta_depth); }
            if let Some(l) = gl.get_uniform_location(p, "uCycleHz")    { gl.uniform_1_f32(Some(&l), self.cycle_hz); }
        }
    }

    unsafe fn poll_hot_reload(&mut self, gl: &glow::Context) {
        if self.last_hot_check.elapsed().as_millis() < 350 { return; }
        self.last_hot_check = Instant::now();
        let fp = self.shaders_dir.join("manta_lab.frag");
        if let Ok(md) = fs::metadata(&fp) {
            if let Ok(mt) = md.modified() {
                if self.frag_mtime != Some(mt) {
                    self.frag_mtime = Some(mt);
                    match compile_program(gl, &self.shaders_dir.join("manta_lab.vert"), &fp) {
                        Ok(new_p) => {
                            if let Some(old) = self.prog_manta.replace(new_p) {
                                gl.delete_program(old);
                            }
                            self.upload_rig_uniforms(gl);
                            println!("[MantaLab Hot-Reload] manta_lab.frag atualizado!");
                        }
                        Err(e) => eprintln!("[MantaLab Hot-Reload] Erro: {e}"),
                    }
                }
            }
        }
    }
}

impl ApplicationHandler for MantaLabApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() { return; }
        let win_attrs = Window::default_attributes()
            .with_title("MantaLab 3D — Skin Vetorial SDF + Grade Hexagonal")
            .with_inner_size(PhysicalSize::new(1280u32, 720u32));

        let template = ConfigTemplateBuilder::new().with_depth_size(24);
        let (window, gl_config) = DisplayBuilder::new()
            .with_window_attributes(Some(win_attrs))
            .build(event_loop, template, |configs| {
                configs.reduce(|acc, c| if c.num_samples() < acc.num_samples() { c } else { acc }).unwrap()
            })
            .expect("GL window");
        let window = window.expect("window");
        let raw_handle = window.window_handle().expect("handle").as_raw();
        let gl_display = gl_config.display();

        let ctx_attrs = ContextAttributesBuilder::new()
            .with_context_api(ContextApi::OpenGl(Some(Version::new(3, 3))))
            .build(Some(raw_handle));
        let not_current = unsafe { gl_display.create_context(&gl_config, &ctx_attrs).expect("GL 3.3 ctx") };
        let size = window.inner_size();
        self.width = size.width as i32;
        self.height = size.height as i32;

        let surf_attrs = window.build_surface_attributes(Default::default()).expect("surf attrs");
        let gl_surface = unsafe { gl_display.create_window_surface(&gl_config, &surf_attrs).expect("surf") };
        let gl_ctx = not_current.make_current(&gl_surface).expect("make_current");
        let _ = gl_surface.set_swap_interval(&gl_ctx, SwapInterval::Wait(NonZeroU32::new(1).unwrap()));

        let gl = unsafe {
            glow::Context::from_loader_function(|s| {
                let cs = CString::new(s).unwrap();
                gl_display.get_proc_address(&cs) as *const _
            })
        };

        let assets_dir = locate_dir(&["assets", "../assets", "../../assets"]);
        let shaders_dir = locate_dir(&["shaders", "native/shaders", "../shaders", "../../shaders"]);
        self.shaders_dir = shaders_dir.clone();

        let manta_json: BioRigJson = load_json(&assets_dir.join("bio_rigs").join("active_manta_ray.json"))
            .expect("active_manta_ray.json");
        let mf = manta_json.fourier_xyz.as_ref();
        self.manta_wing  = pack_bio_series(mf.and_then(|x| x.wing_y.as_ref()), 6);
        self.manta_spine = pack_bio_series(mf.and_then(|x| x.spine_x.as_ref()), 4);
        self.manta_depth = pack_bio_series(mf.and_then(|x| x.depth_z.as_ref()), 4);
        self.cycle_hz = manta_json.cycle_speed_hz.unwrap_or(0.40);

        unsafe {
            self.prog_bg = Some(compile_program(&gl, &shaders_dir.join("fullscreen.vert"), &shaders_dir.join("manta_lab_bg.frag")).expect("bg shader"));
            self.prog_manta = Some(compile_program(&gl, &shaders_dir.join("manta_lab.vert"), &shaders_dir.join("manta_lab.frag")).expect("manta shader"));
            self.empty_vao = Some(gl.create_vertex_array().expect("empty vao"));
            let (mvao, midx) = build_manta_vao(&gl, &manta_json).expect("manta vao");
            self.manta_vao = Some(mvao);
            self.manta_idx_count = midx;
            self.png_skin = Some(load_smooth_png_texture(&gl, &assets_dir.join("skins").join("manta_bio_skin.png")).expect("manta png"));
            self.upload_rig_uniforms(&gl);
        }
        self.frag_mtime = fs::metadata(shaders_dir.join("manta_lab.frag")).ok().and_then(|m| m.modified().ok());

        println!("MantaLab 3D pronto! Controles: Mouse Arrastar = Girar 360 | Scroll = Zoom | [1] Vetor SDF+Hex | [2] PNG 512 | [3] Grade Hex | [H] Densidade Hex | [D/B/F/R] Cameras | [M] Animacao | [Espaco] Pausar");

        self.window = Some(window);
        self.gl_surface = Some(gl_surface);
        self.gl_ctx = Some(gl_ctx);
        self.gl = Some(gl);
        self.last_time = Instant::now();
        self.update_title();
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(sz) => {
                if sz.width > 0 && sz.height > 0 {
                    self.width = sz.width as i32;
                    self.height = sz.height as i32;
                    if let (Some(surf), Some(ctx)) = (&self.gl_surface, &self.gl_ctx) {
                        surf.resize(ctx, NonZeroU32::new(sz.width).unwrap(), NonZeroU32::new(sz.height).unwrap());
                    }
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                let down = state == ElementState::Pressed;
                if button == MouseButton::Left { self.left_down = down; }
                if button == MouseButton::Right { self.right_down = down; }
                if !self.left_down && !self.right_down { self.last_cursor = None; }
            }
            WindowEvent::CursorMoved { position, .. } => {
                if self.left_down || self.right_down {
                    if let Some((lx, ly)) = self.last_cursor {
                        let dx = (position.x - lx) as f32;
                        let dy = (position.y - ly) as f32;
                        if self.left_down {
                            self.yaw -= dx * 0.0075;
                            self.pitch = (self.pitch + dy * 0.0065).clamp(-1.42, 1.42);
                        } else if self.right_down {
                            let pan = self.dist * 0.0018;
                            self.target[0] -= dx * pan * self.yaw.cos();
                            self.target[2] += dx * pan * self.yaw.sin();
                            self.target[1] += dy * pan;
                        }
                    }
                    self.last_cursor = Some((position.x, position.y));
                }
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let dy = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y,
                    MouseScrollDelta::PixelDelta(p) => (p.y as f32) * 0.02,
                };
                self.dist = (self.dist * (1.0 - dy * 0.11)).clamp(0.75, 10.5);
            }
            WindowEvent::KeyboardInput {
                event: KeyEvent { physical_key: PhysicalKey::Code(code), state: ElementState::Pressed, repeat: false, .. },
                ..
            } => {
                match code {
                    KeyCode::Escape => event_loop.exit(),
                    KeyCode::Digit1 => { self.skin_mode = 0; self.update_title(); }
                    KeyCode::Digit2 => { self.skin_mode = 1; self.update_title(); }
                    KeyCode::Digit3 => { self.skin_mode = 2; self.update_title(); }
                    KeyCode::KeyH => { self.hex_preset = (self.hex_preset + 1) % HEX_DENSITIES.len(); self.update_title(); }
                    KeyCode::KeyM => { self.anim_mode = (self.anim_mode + 1) % 4; self.update_title(); }
                    KeyCode::Space | KeyCode::KeyP => { self.paused = !self.paused; }
                    KeyCode::KeyQ => { self.dist = (self.dist * 0.85).max(0.75); }
                    KeyCode::KeyE => { self.dist = (self.dist * 1.15).min(10.5); }
                    KeyCode::KeyR => { self.yaw = 0.62; self.pitch = 0.44; self.dist = 4.1; self.target = [0.0, 0.0, 0.1]; }
                    KeyCode::KeyD => { self.yaw = 0.0; self.pitch = 1.25; self.dist = 3.8; self.target = [0.0, 0.0, 0.0]; }
                    KeyCode::KeyB => { self.yaw = 0.25; self.pitch = -1.10; self.dist = 3.4; self.target = [0.0, 0.0, 0.1]; }
                    KeyCode::KeyF => { self.yaw = 0.0; self.pitch = -0.10; self.dist = 2.1; self.target = [0.0, 0.0, 0.85]; self.anim_mode = 3; self.update_title(); }
                    _ => {}
                }
            }
            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let dt = (now - self.last_time).as_secs_f32().clamp(0.001, 0.05);
                self.last_time = now;
                if !self.paused {
                    self.elapsed += dt;
                }

                if let Some(gl) = self.gl.take() {
                    unsafe {
                        if self.snapshot.is_none() {
                            self.poll_hot_reload(&gl);
                        }
                        gl.viewport(0, 0, self.width, self.height);
                        gl.clear(glow::COLOR_BUFFER_BIT | glow::DEPTH_BUFFER_BIT);

                        // 1) Deep ocean studio backdrop
                        gl.disable(glow::DEPTH_TEST);
                        gl.disable(glow::BLEND);
                        gl.use_program(self.prog_bg);
                        gl.bind_vertex_array(self.empty_vao);
                        gl.draw_arrays(glow::TRIANGLES, 0, 3);

                        // 2) 3D Volumetric Bio-Fourier Manta Ray with Vector SDF + Hexagonal Skin!
                        let eye = [
                            self.target[0] + self.dist * self.pitch.cos() * self.yaw.sin(),
                            self.target[1] + self.dist * self.pitch.sin(),
                            self.target[2] + self.dist * self.pitch.cos() * self.yaw.cos(),
                        ];
                        let aspect = self.width as f32 / (self.height.max(1) as f32);
                        let mut basis = CamBasis::default();
                        let proj = mat4_perspective(46.0f32.to_radians(), aspect, 0.05, 80.0);
                        let view = mat4_look_at(eye, self.target, [0.0, 1.0, 0.0], &mut basis);
                        let vp = mat4_mul(&proj, &view);

                        gl.enable(glow::DEPTH_TEST);
                        gl.depth_func(glow::LESS);
                        gl.enable(glow::BLEND);
                        gl.blend_func_separate(glow::SRC_ALPHA, glow::ONE_MINUS_SRC_ALPHA, glow::ZERO, glow::ONE);

                        if let Some(p) = self.prog_manta {
                            gl.use_program(Some(p));
                            gl.active_texture(glow::TEXTURE0);
                            gl.bind_texture(glow::TEXTURE_2D, self.png_skin);
                            if let Some(l) = gl.get_uniform_location(p, "uPngSkin")    { gl.uniform_1_i32(Some(&l), 0); }
                            if let Some(l) = gl.get_uniform_location(p, "uViewProj")   { gl.uniform_matrix_4_f32_slice(Some(&l), false, &vp); }
                            if let Some(l) = gl.get_uniform_location(p, "uCamPos")     { gl.uniform_3_f32(Some(&l), eye[0], eye[1], eye[2]); }
                            if let Some(l) = gl.get_uniform_location(p, "uTime")       { gl.uniform_1_f32(Some(&l), self.elapsed); }
                            if let Some(l) = gl.get_uniform_location(p, "uAnimMode")   { gl.uniform_1_i32(Some(&l), self.anim_mode); }
                            if let Some(l) = gl.get_uniform_location(p, "uSkinMode")   { gl.uniform_1_i32(Some(&l), self.skin_mode); }
                            if let Some(l) = gl.get_uniform_location(p, "uHexDensity") { gl.uniform_1_f32(Some(&l), HEX_DENSITIES[self.hex_preset]); }

                            gl.bind_vertex_array(self.manta_vao);
                            gl.draw_elements(glow::TRIANGLES, self.manta_idx_count, glow::UNSIGNED_SHORT, 0);
                        }

                        // Optional snapshot capture for visual inspection
                        let mut done_snap = false;
                        if let Some(job) = &mut self.snapshot {
                            if job.frames_left == 0 {
                                let (w, h) = (self.width as usize, self.height as usize);
                                let mut pixels = vec![0u8; w * h * 4];
                                gl.pixel_store_i32(glow::PACK_ALIGNMENT, 1);
                                gl.read_pixels(0, 0, self.width, self.height, glow::RGBA, glow::UNSIGNED_BYTE, glow::PixelPackData::Slice(&mut pixels));
                                // Flip vertically (OpenGL origin bottom-left -> PNG top-left)
                                let mut flipped = vec![0u8; w * h * 4];
                                for y in 0..h {
                                    let src_row = (h - 1 - y) * w * 4;
                                    let dst_row = y * w * 4;
                                    flipped[dst_row..dst_row + w * 4].copy_from_slice(&pixels[src_row..src_row + w * 4]);
                                }
                                let _ = image::save_buffer(&job.out_path, &flipped, w as u32, h as u32, image::ColorType::Rgba8);
                                println!("SNAPSHOT_SAVED: {}", job.out_path.display());
                                done_snap = true;
                            } else {
                                job.frames_left -= 1;
                            }
                        }

                        if let (Some(surf), Some(ctx)) = (&self.gl_surface, &self.gl_ctx) {
                            let _ = surf.swap_buffers(ctx);
                        }
                        self.gl = Some(gl);
                        if done_snap {
                            event_loop.exit();
                        }
                    }
                }
            }
            _ => {}
        }
    }

    fn about_to_wait(&mut self, _event_loop: &ActiveEventLoop) {
        if let Some(win) = &self.window {
            win.request_redraw();
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut snapshot = None;
    if let Some(pos) = args.iter().position(|a| a == "--snapshot") {
        if let (Some(path), Some(preset)) = (args.get(pos + 1), args.get(pos + 2)) {
            snapshot = Some(SnapshotJob {
                out_path: PathBuf::from(path),
                preset: preset.clone(),
                frames_left: 4,
            });
        }
    }

    let event_loop = EventLoop::new().expect("EventLoop");
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = MantaLabApp::new(snapshot);
    event_loop.run_app(&mut app).expect("run_app");
}
