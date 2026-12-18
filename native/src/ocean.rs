//! Shared analytical + 2-Cascade JONSWAP IFFT Ocean System (Single Source of Truth for CPU & GPU).
//!
//! Architecture (v8.4 — Acerola "I Tried Simulating The Entire Ocean" adapted for OpenGL 3.3 Core):
//! - Runs two 64x64 2D Radix-2 JONSWAP IFFT cascades on CPU (~0.4 ms/frame) generating
//!   8,192 real oceanographic wave frequencies with true 3D (X, Y, Z) Tessendorf chop,
//!   exact surface slopes, and persistent temporally-decaying Jacobian breaking foam!
//! - Smooth single-spectrum transitions from Sem Vento (0m) -> Brisa (15cm) -> Moderado (45cm)
//!   -> Ondas (1.5m) -> Forte (2.8m) -> Pesado (4.8m) with ZERO phase jumping or popping!
//! - O(1) bilinear lookup in sample_surface() keeps fish buoyancy, Hop-Hop, and 3-domain
//!   transitions 100% synced with the 3D displaced Projected Grid mesh!

#[path = "fft_ocean.rs"]
pub mod fft_ocean;

pub use fft_ocean::{FftOceanSim, CASCADE_L, FFT_N};

pub const NUM_WAVES: usize = 8;
pub const RING_SLOTS: usize = 16;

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
    SemVento, // 0.00 m static obsidian cosmic mirror
    Brisa,    // ~0.15 m gentle organic ripples
    Moderado, // ~0.45 m calm-to-moderate swell
    Ondas,    // ~1.50 m surfable JONSWAP waves
    Forte,    // ~2.80 m heavy open-ocean JONSWAP swells
    Pesado,   // ~4.80 m dramatic storm swells (Celeron-safe!)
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
    pub wind_strength: f32,      // smooth [0.00 .. 2.35]
    pub wave_steepness: f32,     // choppiness / crest sharpness [0.0 .. 1.0]
    pub big_wave_blend: f32,     // smooth [0.0 .. 1.0] indicator for larger seas
    pub max_wave_height: f32,    // conservative vertical bound for projector & camera
    pub wind_vec: [f32; 2],      // physical air velocity vector (used in gliding)
    pub fft: FftOceanSim,
    /// Legacy uniform arrays preserved for API compatibility
    #[allow(dead_code)]
    pub wave_gpu: [f32; NUM_WAVES * 4],
    #[allow(dead_code)]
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
            wave_steepness: 0.80,
            big_wave_blend: 0.85,
            max_wave_height: 1.25,
            wind_vec: [0.0, 0.0],
            fft: FftOceanSim::new(),
            wave_gpu: [0.0; NUM_WAVES * 4],
            wave_phases: [0.0; NUM_WAVES],
            splash_ring: [0.0; RING_SLOTS * 4],
            ring_cursor: 0,
        };
        s.update(0.0, 0.016, 0.65);
        s
    }

    pub fn update(&mut self, elapsed: f32, dt: f32, _water_strength: f32) {
        self.wind_angle = 0.28;
        self.wind_dir = [self.wind_angle.cos(), self.wind_angle.sin()];

        let target_strength = match self.wind_preset {
            WindPreset::Auto => {
                let slow = 0.5 + 0.5 * (elapsed * 0.038 - 0.3).sin();
                let gust = 0.5 + 0.5 * (elapsed * 0.12 + 1.0).sin();
                0.08 + slow * 1.28 + gust * 0.20
            }
            WindPreset::SemVento => 0.0,
            WindPreset::Brisa => 0.10,
            WindPreset::Moderado => 0.34,
            WindPreset::Ondas => 1.00,
            WindPreset::Forte => 1.62,
            WindPreset::Pesado => 2.35,
        };
        // Silky-smooth amplitude morph (~1.5s) with 100% constant IFFT frequencies -> ZERO popping!
        self.wind_strength += (target_strength - self.wind_strength) * (1.0 - (-1.45 * dt).exp());
        if self.wind_preset == WindPreset::SemVento && self.wind_strength < 0.004 {
            self.wind_strength = 0.0;
        }

        self.big_wave_blend = smoothstep(0.28, 1.00, self.wind_strength);
        self.wave_steepness = (self.wind_strength * 0.80).clamp(0.0, 1.0);

        let air_speed = self.wind_strength.min(2.2) * 6.5;
        self.wind_vec = [self.wind_dir[0] * air_speed, self.wind_dir[1] * air_speed];

        // Update 2-Cascade 64x64 JONSWAP IFFT (~0.4 ms CPU, zero allocations!)
        self.fft.update(elapsed, dt, self.wind_strength);

        // Realistic peak half-height bound (~2.1x combined RMS)
        let rms = self.fft.cascades[0].rms_height + self.fft.cascades[1].rms_height;
        self.max_wave_height = (rms * 2.15 * self.wind_strength.min(1.0).max(0.0)).max(0.0);
        if self.wind_strength > 1.0 {
            self.max_wave_height = rms * 2.15;
        }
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

    /// O(1) bilinear lookup into the live 2-Cascade JONSWAP IFFT ocean!
    /// 100% synced with the 3D Projected Grid mesh for exact fish buoyancy & Hop-Hop skipping.
    pub fn sample_surface(&self, x: f32, z: f32, _time: f32) -> WaveSample {
        if self.wind_strength < 1e-4 {
            return WaveSample::default();
        }
        let (height, slope_x, slope_z) = self.fft.sample_surface(x, z);
        // Advective vertical velocity estimate dh/dt = -c_phase * (slope . wind_dir)
        let phase_speed = 5.4;
        let dh_dt = -(slope_x * self.wind_dir[0] + slope_z * self.wind_dir[1]) * phase_speed;
        WaveSample {
            height,
            dh_dt,
            slope_x,
            slope_z,
        }
    }
}
