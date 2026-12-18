//! Shared analytical ocean physics & dynamic wind system (Single Source of Truth for CPU & GPU).
//!
//! Hybrid Ocean Architecture (v8.3):
//! - Calm Seas (Sem Vento 0m, Brisa 15cm, Moderado 45cm): preserves the original smooth
//!   mirror-like trochoidal swells upgraded with OceanBench C2 quintic organic ripples & lighting.
//! - Larger Waves (Ondas 1.5m, Forte 2.8m, Pesado 4.8m): 2 Weighted Colliding Fourier Systems
//!   (Heavy Swell A vs Crossing Swell B) + Acerola Exponential Wave Shaping + Domain Warping +
//!   Non-Linear Collision Focusing + Beer-Lambert emerald-turquoise SSS & organic lacy foam.
//! - Note: +15m super-waves / breaking barrels are intentionally deferred to keep 60+ FPS on Celeron.

use std::f32::consts::TAU;

pub const NUM_WAVES: usize = 8;
pub const CPU_PHYSICS_WAVES: usize = 4;
pub const RING_SLOTS: usize = 16;

#[derive(Clone, Copy)]
struct BaseWaveDef {
    dir_rad: f32,
    wavelength: f32,
    base_amp: f32, // Half-amplitude at "Ondas" (1.5m) reference
    phase: f32,
    is_sys_b: bool, // System B = lighter crossing/opposing swell colliding with System A
}

// Dual-system open-ocean wave spectrum:
// [0..3] System A (Heavy Dominant Swell, weight ~0.74) aligned with wind heading
// [3]    System B Hero Crossing Swell (weight ~0.26, ~132 deg collision angle) — active in CPU & GPU 3D!
// [4..6] System B Secondary Crossing Modes (GPU normals + spectral detail)
// [6..8] High-frequency wind chop (GPU analytical normals + Spectral LOD)
const BASE_WAVES: [BaseWaveDef; NUM_WAVES] = [
    // [0..3] System A: Primary heavy swells (shared 1:1 CPU physics & GPU 3D heightfield)
    BaseWaveDef { dir_rad: 0.22,  wavelength: 27.0, base_amp: 0.62, phase: 0.40, is_sys_b: false },
    BaseWaveDef { dir_rad: 0.54,  wavelength: 18.5, base_amp: 0.36, phase: 2.15, is_sys_b: false },
    BaseWaveDef { dir_rad: -0.20, wavelength: 13.0, base_amp: 0.22, phase: 4.10, is_sys_b: false },
    // [3] System B primary crossing swell (collides non-linearly with System A on larger waves!)
    BaseWaveDef { dir_rad: 2.48,  wavelength: 16.0, base_amp: 0.24, phase: 1.35, is_sys_b: true  },
    // [4..6] System B secondary crossing & diagonal interference (GPU high-def normals)
    BaseWaveDef { dir_rad: -2.14, wavelength: 9.6,  base_amp: 0.11, phase: 3.05, is_sys_b: true  },
    BaseWaveDef { dir_rad: 1.88,  wavelength: 6.4,  base_amp: 0.068, phase: 5.20, is_sys_b: true },
    // [6..8] Short wind-driven chop (GPU normals + Spectral LOD)
    BaseWaveDef { dir_rad: 0.68,  wavelength: 3.8,  base_amp: 0.042, phase: 0.85, is_sys_b: false },
    BaseWaveDef { dir_rad: -0.92, wavelength: 2.3,  base_amp: 0.025, phase: 2.70, is_sys_b: false },
];

#[derive(Default, Clone, Copy)]
pub struct WaveSample {
    pub height: f32,
    pub dh_dt: f32,
    pub slope_x: f32,
    pub slope_z: f32,
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum WindPreset {
    Auto,
    SemVento, // 0.00 m static obsidian mirror
    Brisa,    // ~0.15 m original gentle ripples
    Moderado, // ~0.45 m calm-to-moderate swell
    Ondas,    // ~1.50 m surfable waves (blends into new 2-Fourier collision)
    Forte,    // ~2.80 m new OceanBench colliding ocean swells
    Pesado,   // ~4.80 m new OceanBench big open-ocean storm swells (Celeron-safe!)
}

impl WindPreset {
    pub fn next(self) -> Self {
        match self {
            Self::Auto => Self::SemVento,
            Self::SemVento => Self::Brisa,
            Self::Brisa => Self::Moderado,
            Self::Moderado => Self::Ondas,
            Self::Ondas => Self::Forte,
            Self::Forte => Self::Pesado,
            Self::Pesado => Self::Auto,
        }
    }

    pub fn label(self) -> &'static str {
        match self {
            Self::Auto => "Auto",
            Self::SemVento => "Sem Vento (0m)",
            Self::Brisa => "Brisa (15cm)",
            Self::Moderado => "Moderado (45cm)",
            Self::Ondas => "Ondas (1.5m)",
            Self::Forte => "Forte (2.8m)",
            Self::Pesado => "Pesado (4.8m)",
        }
    }
}

pub struct OceanState {
    pub wind_preset: WindPreset,
    pub wind_angle: f32,
    pub wind_dir: [f32; 2],      // normalized (wx, wz)
    pub wind_strength: f32,      // smooth [0.00 .. 2.50]
    pub wave_steepness: f32,     // crest peaking [0.0 .. 1.0]
    pub big_wave_blend: f32,     // 0.0 = calm original waves, 1.0 = new OceanBench 2-Fourier collision
    pub collision_focus: f32,    // non-linear vertical focusing where System A & B collide
    pub max_wave_height: f32,    // tight vertical bound for 3D heightfield raymarch
    pub wind_vec: [f32; 2],      // physical air velocity vector (used in gliding)
    /// Packed GPU uniforms: 8 x vec4(kx, kz, omega, effective_amp)
    pub wave_gpu: [f32; NUM_WAVES * 4],
    /// Packed GPU phases: 8 x f32 (uploaded as 2 x vec4)
    pub wave_phases: [f32; NUM_WAVES],
    /// Fixed 16-slot analytical Ring Buffer: 16 x vec4(x, z, birth_time, signed_energy)
    pub splash_ring: [f32; RING_SLOTS * 4],
    ring_cursor: usize,
}

fn smoothstep(edge0: f32, edge1: f32, x: f32) -> f32 {
    let t = ((x - edge0) / (edge1 - edge0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

impl OceanState {
    pub fn new() -> Self {
        let mut s = Self {
            wind_preset: WindPreset::Ondas,
            wind_angle: 0.28,
            wind_dir: [0.28f32.cos(), 0.28f32.sin()],
            wind_strength: 1.00,
            wave_steepness: 0.85,
            big_wave_blend: 0.85,
            collision_focus: 0.45,
            max_wave_height: 1.25,
            wind_vec: [0.0, 0.0],
            wave_gpu: [0.0; NUM_WAVES * 4],
            wave_phases: [0.0; NUM_WAVES],
            splash_ring: [0.0; RING_SLOTS * 4],
            ring_cursor: 0,
        };
        for i in 0..NUM_WAVES {
            s.wave_phases[i] = BASE_WAVES[i].phase;
        }
        s.update(0.0, 0.016, 0.65);
        s
    }

    pub fn update(&mut self, elapsed: f32, dt: f32, _water_strength: f32) {
        // Gentle slow wind heading drift
        self.wind_angle = 0.28 + (elapsed * 0.016).sin() * 0.45;
        self.wind_dir = [self.wind_angle.cos(), self.wind_angle.sin()];

        // Real physical crest-to-trough heights (eliminating deferred +15m super-waves):
        //   0.00 -> 0.00 m (Sem Vento: dead-still obsidian mirror)
        //   0.10 -> ~0.15 m (Brisa: original calm gentle ripples)
        //   0.34 -> ~0.45 m (Moderado: calm-to-moderate original swell)
        //   1.00 -> ~1.50 m (Ondas: transitions smoothly into new OceanBench collision waves)
        //   1.65 -> ~2.80 m (Forte: full new OceanBench 2-Fourier colliding swells)
        //   2.45 -> ~4.80 m (Pesado: big dramatic open-ocean swells, Celeron-friendly!)
        let target_strength = match self.wind_preset {
            WindPreset::Auto => {
                let slow = 0.5 + 0.5 * (elapsed * 0.042 - 0.3).sin();
                let gust = 0.5 + 0.5 * (elapsed * 0.14 + 1.0).sin();
                0.10 + slow * 1.35 + gust * 0.22
            }
            WindPreset::SemVento => 0.0,
            WindPreset::Brisa => 0.10,
            WindPreset::Moderado => 0.34,
            WindPreset::Ondas => 1.00,
            WindPreset::Forte => 1.65,
            WindPreset::Pesado => 2.45,
        };
        self.wind_strength += (target_strength - self.wind_strength) * (1.0 - (-2.2 * dt).exp());
        if self.wind_preset == WindPreset::SemVento && self.wind_strength < 0.004 {
            self.wind_strength = 0.0;
        }

        // Smooth blend between original calm waves (<= 0.35) and new OceanBench 2-Fourier collision (>= 1.0)
        self.big_wave_blend = smoothstep(0.32, 1.05, self.wind_strength);
        self.collision_focus = self.big_wave_blend * 0.58;
        self.wave_steepness = (self.wind_strength * 0.85).clamp(0.0, 1.0);

        let air_speed = self.wind_strength.min(2.2) * 6.5;
        self.wind_vec = [self.wind_dir[0] * air_speed, self.wind_dir[1] * air_speed];

        const G: f32 = 9.81;
        // Slightly lengthen wavelengths on big swells (Forte/Pesado) so 4.8m waves keep authentic 1:11 steepness!
        let wl_scale = 1.0 + 0.42 * smoothstep(0.95, 2.45, self.wind_strength);
        let mut sum_a = 0.0f32;
        let mut sum_b = 0.0f32;

        for (i, w) in BASE_WAVES.iter().enumerate() {
            let wl = w.wavelength * wl_scale;
            let k_mag = TAU / wl;
            // Rotate spectrum smoothly with current wind heading
            let ang = w.dir_rad + (self.wind_angle - 0.28);
            let dx = ang.cos();
            let dz = ang.sin();
            let kx = dx * k_mag;
            let kz = dz * k_mag;
            let omega = (G * k_mag).sqrt() * 0.84;

            // System A carries heavy windward energy (W_A ~ 0.74);
            // System B ramps in cleanly for larger waves (W_B ~ 0.26) so calm seas stay pure & gentle!
            let amp = if w.is_sys_b {
                let sys_b_gate = 0.28 + 0.72 * self.big_wave_blend;
                w.base_amp * self.wind_strength * sys_b_gate
            } else {
                let dot_w = dx * self.wind_dir[0] + dz * self.wind_dir[1];
                let align = 0.32 + 0.68 * dot_w.max(0.0).powi(2);
                w.base_amp * self.wind_strength * align
            };

            if i < CPU_PHYSICS_WAVES {
                if w.is_sys_b {
                    sum_b += amp;
                } else {
                    sum_a += amp;
                }
            }

            let off = i * 4;
            self.wave_gpu[off] = kx;
            self.wave_gpu[off + 1] = kz;
            self.wave_gpu[off + 2] = omega;
            self.wave_gpu[off + 3] = amp;
        }

        // Conservative vertical bound (+exponential crest peaking + non-linear collision focus)
        let peak_mult = 1.0 + 0.32 * self.wave_steepness + 0.16 * self.big_wave_blend;
        let col_boost = self.collision_focus * (sum_a * sum_b).sqrt();
        self.max_wave_height = ((sum_a + sum_b) * peak_mult + col_boost) * 1.16;
    }

    pub fn push_splash(&mut self, x: f32, z: f32, time: f32, signed_energy: f32) {
        let base = (self.ring_cursor % RING_SLOTS) * 4;
        self.splash_ring[base] = x;
        self.splash_ring[base + 1] = z;
        self.splash_ring[base + 2] = time;
        self.splash_ring[base + 3] = signed_energy;
        self.ring_cursor = (self.ring_cursor + 1) % RING_SLOTS;
    }

    pub fn count_active_splashes(&self, now_t: f32) -> i32 {
        let mut n = 0;
        for i in 0..RING_SLOTS {
            let energy = self.splash_ring[i * 4 + 3].abs();
            if energy < 0.05 { continue; }
            let age = now_t - self.splash_ring[i * 4 + 2];
            if (0.0..=5.8).contains(&age) {
                n += 1;
            }
        }
        n
    }

    pub fn pack_hero_splashes(&self, now_t: f32) -> ([f32; 8], f32) {
        let mut best0 = (-1i32, 1e6f32);
        let mut best1 = (-1i32, 1e6f32);
        let mut max_h = 0.0f32;

        for i in 0..RING_SLOTS {
            let energy = self.splash_ring[i * 4 + 3].abs();
            if energy < 0.05 { continue; }
            let age = now_t - self.splash_ring[i * 4 + 2];
            if !(0.0..=1.65).contains(&age) { continue; }

            let peak = (0.42 + energy.min(3.2) * 0.38) * (-age * 1.55).exp();
            if peak > max_h {
                max_h = peak;
            }
            if age < best0.1 {
                best1 = best0;
                best0 = (i as i32, age);
            } else if age < best1.1 {
                best1 = (i as i32, age);
            }
        }

        let mut out = [0.0f32; 8];
        if best0.0 >= 0 {
            let b = (best0.0 as usize) * 4;
            out[0] = self.splash_ring[b];
            out[1] = self.splash_ring[b + 1];
            out[2] = best0.1;
            out[3] = self.splash_ring[b + 3];
        }
        if best1.0 >= 0 {
            let b = (best1.0 as usize) * 4;
            out[4] = self.splash_ring[b];
            out[5] = self.splash_ring[b + 1];
            out[6] = best1.1;
            out[7] = self.splash_ring[b + 3];
        }
        (out, max_h)
    }

    /// Evaluate exact ocean wave height H(x,z,t), dH/dt, and slope grad(H) on CPU.
    /// Mirrors world_surface.frag 1:1 (original calm waves + OceanBench 2-Fourier collision & Acerola shaping)!
    pub fn sample_surface(&self, x: f32, z: f32, time: f32) -> WaveSample {
        if self.wind_strength < 1e-4 {
            return WaveSample::default();
        }
        let steep = self.wave_steepness;
        let big = self.big_wave_blend;
        let skew = 0.34 * steep;
        let sharp_w = 0.85 * steep;

        let mut h_a = 0.0f32;
        let mut h_b = 0.0f32;
        let mut dh_dt = 0.0f32;
        let mut slope_x = 0.0f32;
        let mut slope_z = 0.0f32;
        let mut warp_x = 0.0f32;
        let mut warp_z = 0.0f32;

        for i in 0..CPU_PHYSICS_WAVES {
            let off = i * 4;
            let kx = self.wave_gpu[off];
            let kz = self.wave_gpu[off + 1];
            let omega = self.wave_gpu[off + 2];
            let amp = self.wave_gpu[off + 3];
            if amp < 1e-5 { continue; }

            // World-space Domain Warping on larger waves (daughter waves organically ride Wave 0!)
            let wx = x + warp_x * (0.58 * big);
            let wz = z + warp_z * (0.58 * big);

            let th0 = kx * wx + kz * wz - omega * time + self.wave_phases[i];
            let th = th0 + skew * th0.sin();
            let dth_dth0 = 1.0 + skew * th0.cos();
            let (st, ct) = th.sin_cos();

            // Fast algebraic cubic Acerola crest peaking (100% synced with GPU raymarch, zero exp()!)
            let peak = st * 0.5 + 0.5;
            let p2 = peak * peak;
            let calm_val = (peak + sharp_w * (p2 - peak)) * 2.0 - 1.0;
            let dcalm_dst = 1.0 + sharp_w * (2.0 * peak - 1.0);

            let exp_val = p2 * peak * 2.05 - 0.82;
            let dexp_dst = 3.075 * p2;

            let wave_val = calm_val + (exp_val - calm_val) * big;
            let dwave_dst = dcalm_dst + (dexp_dst - dcalm_dst) * big;

            let h_i = amp * wave_val;
            let dh_dth0 = amp * dwave_dst * ct * dth_dth0;

            if BASE_WAVES[i].is_sys_b {
                h_b += h_i;
            } else {
                h_a += h_i;
            }

            let sx = dh_dth0 * kx;
            let sz = dh_dth0 * kz;
            dh_dt += -dh_dth0 * omega;
            slope_x += sx;
            slope_z += sz;

            // Feed dominant wave slope into domain warp for subsequent modes
            if i < 2 {
                warp_x += sx * 1.45;
                warp_z += sz * 1.45;
            }
        }

        // Non-linear vertical collision focusing where Heavy System A & Crossing System B crests meet!
        let h_col = if self.collision_focus > 0.001 && h_a > 0.0 && h_b > 0.0 {
            self.collision_focus * (h_a * h_b).sqrt() * 0.92
        } else {
            0.0
        };

        WaveSample {
            height: h_a + h_b + h_col,
            dh_dt,
            slope_x,
            slope_z,
        }
    }
}
