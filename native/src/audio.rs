use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use std::sync::{Arc, Mutex};

struct AudioParams {
    enabled: bool,
    submerged: f32,
    speed: f32,
    splash_amp: f32,
    splash_freq: f32,
    phase1: f32,
    phase2: f32,
    phase3: f32,
    splash_phase: f32,
    noise_seed: u32,
}

pub struct CosmicAudio {
    params: Arc<Mutex<AudioParams>>,
    _stream: Option<cpal::Stream>,
}

impl CosmicAudio {
    pub fn new() -> Self {
        let params = Arc::new(Mutex::new(AudioParams {
            enabled: false,
            submerged: 1.0,
            speed: 4.0,
            splash_amp: 0.0,
            splash_freq: 320.0,
            phase1: 0.0,
            phase2: 0.0,
            phase3: 0.0,
            splash_phase: 0.0,
            noise_seed: 987654321,
        }));

        let stream = Self::init_stream(params.clone());
        Self { params, _stream: stream }
    }

    fn init_stream(params: Arc<Mutex<AudioParams>>) -> Option<cpal::Stream> {
        let host = cpal::default_host();
        let device = host.default_output_device()?;
        let config = device.default_output_config().ok()?;
        let sr = config.sample_rate().0 as f32;
        let channels = config.channels() as usize;

        let err_fn = |err| eprintln!("[audio] stream error: {err}");
        let stream = match config.sample_format() {
            cpal::SampleFormat::F32 => device
                .build_output_stream(
                    &config.into(),
                    move |data: &mut [f32], _| {
                        let mut p = match params.lock() {
                            Ok(g) => g,
                            Err(_) => return,
                        };
                        if !p.enabled {
                            for s in data.iter_mut() { *s = 0.0; }
                            return;
                        }
                        let inv_sr = 1.0 / sr;
                        for frame in data.chunks_mut(channels) {
                            let sub = p.submerged;
                            let f1 = 110.0 * (1.0 - sub * 0.22);
                            let f2 = 164.81 * (1.0 - sub * 0.18);
                            let f3 = 220.0 + p.speed * 1.4;
                            p.phase1 = (p.phase1 + f1 * inv_sr) % 1.0;
                            p.phase2 = (p.phase2 + f2 * inv_sr) % 1.0;
                            p.phase3 = (p.phase3 + f3 * inv_sr) % 1.0;

                            let pad = ((p.phase1 * std::f32::consts::TAU).sin() * 0.45
                                + (p.phase2 * std::f32::consts::TAU).sin() * 0.30
                                + (p.phase3 * std::f32::consts::TAU).sin() * 0.15)
                                * 0.055;

                            let mut splash = 0.0;
                            if p.splash_amp > 0.0005 {
                                p.noise_seed = p.noise_seed.wrapping_mul(1664525).wrapping_add(1013904223);
                                let white = (p.noise_seed as f32 / u32::MAX as f32) * 2.0 - 1.0;
                                p.splash_phase = (p.splash_phase + p.splash_freq * inv_sr) % 1.0;
                                let chime = (p.splash_phase * std::f32::consts::TAU).sin();
                                splash = (white * 0.35 + chime * 0.65) * p.splash_amp * 0.16;
                                p.splash_amp *= 1.0 - (3.8 * inv_sr);
                            }

                            let out = (pad + splash).clamp(-0.35, 0.35);
                            for ch in frame.iter_mut() {
                                *ch = out;
                            }
                        }
                    },
                    err_fn,
                    None,
                )
                .ok()?,
            _ => return None,
        };
        let _ = stream.play();
        Some(stream)
    }

    pub fn toggle(&self) -> bool {
        if let Ok(mut p) = self.params.lock() {
            p.enabled = !p.enabled;
            return p.enabled;
        }
        false
    }

    pub fn update(&self, fish_y: f32, speed: f32) {
        if let Ok(mut p) = self.params.lock() {
            p.submerged = if fish_y <= 0.0 { 1.0 } else { 0.0 };
            p.speed = speed;
        }
    }

    pub fn play_splash(&self, is_breach: bool, intensity: f32) {
        if let Ok(mut p) = self.params.lock() {
            if !p.enabled { return; }
            p.splash_amp = (0.35 + intensity * 0.35).min(1.0);
            p.splash_freq = if is_breach { 440.0 + intensity * 90.0 } else { 220.0 + intensity * 55.0 };
        }
    }
}
