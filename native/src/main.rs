mod assets;
mod audio;
mod fish;
mod gamepad;
mod math;
mod ocean;
mod renderer;
mod rigs;

use assets::locate_dir;
use audio::CosmicAudio;
use fish::{FlyingFishController, InputState};
use gamepad::GamepadReader;
use glow::HasContext;
use ocean::{OceanState, WindPreset};
use glutin::config::ConfigTemplateBuilder;
use glutin::context::{ContextApi, ContextAttributesBuilder, PossiblyCurrentContext, Version};
use glutin::display::GetGlDisplay;
use glutin::prelude::*;
use glutin::surface::{Surface, SwapInterval, WindowSurface};
use glutin_winit::{DisplayBuilder, GlWindow};
use raw_window_handle::HasWindowHandle;
use renderer::{Renderer, Settings};
use std::ffi::CString;
use std::num::NonZeroU32;
use std::time::{Duration, Instant};
use winit::application::ApplicationHandler;
use winit::dpi::PhysicalSize;
use winit::event::{ElementState, KeyEvent, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop};
use winit::keyboard::{KeyCode, PhysicalKey};
use winit::window::{Fullscreen, Window, WindowId};

const THEME_NAMES: [&str; 6] = [
    "Jornada",
    "Via Lactea",
    "Nebulosa",
    "Ouro Liquido",
    "Indigo",
    "Espelho Estrelado (v1)",
];

enum BenchPhase {
    HopHopMirror, // Phase 1: Low-altitude breach + continuous Water-Skipping (Hop-Hop) in Ondas 1.5m!
    SkyHigh,      // Phase 2: High-altitude Sky gliding (> 5m)
    Diving,       // Phase 3: Transition dive into ocean
    Underwater,   // Phase 4: Deep abyssal underwater exploration
    Done,
}

struct BenchState {
    phase: BenchPhase,
    phase_start: Instant,
    last_frame: Instant,
    hop_dt: Vec<f32>,
    hop_gpu: Vec<f32>,
    hop_cpu: Vec<f32>,
    hop_skips: u32,
    hop_limit_plunged: bool,
    flight_return_skips: u32,
    flight_return_plunged: bool,
    sky_dt: Vec<f32>,
    sky_gpu: Vec<f32>,
    sky_cpu: Vec<f32>,
    under_dt: Vec<f32>,
    under_gpu: Vec<f32>,
    under_cpu: Vec<f32>,
}

fn summarize(dts: &[f32], gpus: &[f32], cpus: &[f32]) -> String {
    if dts.is_empty() {
        return "{}".into();
    }
    let mut s = dts.to_vec();
    s.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let avg = dts.iter().sum::<f32>() / dts.len() as f32;
    let cpu_avg = cpus.iter().sum::<f32>() / cpus.len().max(1) as f32;
    let pct = |v: &[f32], p: f32| v[((v.len() as f32 * p) as usize).min(v.len() - 1)];

    let (gpu_avg, gpu_p95, gpu_fps) = if !gpus.is_empty() {
        let mut gs = gpus.to_vec();
        gs.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let ga = gpus.iter().sum::<f32>() / gpus.len() as f32;
        (ga, pct(&gs, 0.95), 1000.0 / ga.max(0.05))
    } else {
        (avg, pct(&s, 0.95), 1000.0 / avg.max(0.1))
    };

    format!(
        "{{\"frames\":{},\"realFps\":{:.1},\"gpuFps\":{:.1},\"avgWallMs\":{:.2},\"p50Ms\":{:.2},\"p95Ms\":{:.2},\"p99Ms\":{:.2},\"maxMs\":{:.2},\"avgGpuMs\":{:.2},\"p95GpuMs\":{:.2},\"avgCpuMs\":{:.2}}}",
        dts.len(),
        1000.0 / avg.max(0.1),
        gpu_fps,
        avg,
        pct(&s, 0.50),
        pct(&s, 0.95),
        pct(&s, 0.99),
        s[s.len() - 1],
        gpu_avg,
        gpu_p95,
        cpu_avg
    )
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum FpsCap {
    VSync,
    Cap(u32),
    UncappedBench,
}

impl FpsCap {
    fn label(self) -> String {
        match self {
            FpsCap::VSync => "VSync".into(),
            FpsCap::Cap(n) => format!("Cap {n}"),
            FpsCap::UncappedBench => "Bench".into(),
        }
    }
}

const FPS_PRESETS: [FpsCap; 10] = [
    FpsCap::VSync,
    FpsCap::Cap(30),
    FpsCap::Cap(45),
    FpsCap::Cap(60),
    FpsCap::Cap(75),
    FpsCap::Cap(120),
    FpsCap::Cap(144),
    FpsCap::Cap(240),
    FpsCap::Cap(360),
    FpsCap::Cap(500),
];

struct App {
    bench_mode: bool,
    init_size: (u32, u32),
    fps_preset_idx: usize,
    fps_cap: FpsCap,
    next_frame_deadline: Instant,
    window: Option<Window>,
    gl_surface: Option<Surface<WindowSurface>>,
    gl_ctx: Option<PossiblyCurrentContext>,
    gl: Option<glow::Context>,
    renderer: Option<Renderer>,
    gpu_queries: Option<[glow::Query; 2]>,
    gpu_query_idx: usize,
    gpu_query_primed: bool,
    smooth_gpu_ms: f32,
    fish: FlyingFishController,
    ocean: OceanState,
    audio: CosmicAudio,
    gamepad: GamepadReader,
    settings: Settings,
    keys: InputState,
    last_time: Instant,
    elapsed_f64: f64,
    elapsed: f32,
    fps_frames: u32,
    fps_accum: f64,
    smooth_fps: u32,
    bench: Option<BenchState>,
    snap_path: Option<String>,
    snap_hop_mode: bool,
    snap_frames: u32,
}

impl App {
    fn new(bench_mode: bool, init_size: (u32, u32), snap_path: Option<String>, snap_hop_mode: bool) -> Self {
        let mut fish = FlyingFishController::new();
        let mut ocean = OceanState::new();
        if bench_mode || snap_path.is_some() {
            if snap_path.is_some() {
                if snap_hop_mode {
                    fish.pos = [0.0, 1.35, 1.5];
                    fish.vel = [0.0, 3.8, 12.5];
                    fish.speed = 12.5;
                    fish.hop_hop_active = true;
                    fish.skip_combo = 3;
                    fish.cam_pos = [0.0, 1.85, -7.2];
                    fish.cam_target = [0.0, 0.85, 14.0];
                } else {
                    fish.pos = [0.0, 0.95, 2.0];
                    fish.cam_pos = [0.0, 1.95, -8.0];
                    fish.cam_target = [0.0, 0.65, 16.0];
                }
            } else {
                // Start just beneath the wave surface so --bench authentically tests W-only breach -> 6 skips -> plunge!
                fish.pos = [0.0, -0.55, 2.0];
                fish.vel = [0.0, 3.0, 8.5];
                fish.speed = 8.5;
                fish.cam_pos = [0.0, 0.85, -6.0];
                fish.cam_target = [0.0, 0.45, 12.0];
            }
            ocean.wind_preset = WindPreset::Ondas;
            ocean.wind_strength = 1.0;
            if snap_path.is_some() {
                if snap_hop_mode {
                    ocean.push_splash(0.0, -1.8, 0.0, 1.45);
                    ocean.push_splash(0.0, 4.6, 0.12, 1.65);
                } else {
                    // Inject a live 3D splash crater/crown right in front of the camera for visual verification!
                    ocean.push_splash(2.2, 4.5, 0.0, -2.4);
                }
            }
        }
        let now = Instant::now();
        let init_elapsed = if snap_path.is_some() { 0.35 } else { 0.0 };
        Self {
            bench_mode,
            init_size,
            fps_preset_idx: 0,
            fps_cap: if bench_mode { FpsCap::UncappedBench } else { FpsCap::VSync },
            next_frame_deadline: now,
            window: None,
            gl_surface: None,
            gl_ctx: None,
            gl: None,
            renderer: None,
            gpu_queries: None,
            gpu_query_idx: 0,
            gpu_query_primed: false,
            smooth_gpu_ms: 0.0,
            fish,
            ocean,
            audio: CosmicAudio::new(),
            gamepad: GamepadReader::new(),
            settings: Settings::default(),
            keys: InputState::default(),
            last_time: now,
            elapsed_f64: init_elapsed,
            elapsed: init_elapsed as f32,
            fps_frames: 0,
            fps_accum: 0.0,
            smooth_fps: 60,
            bench: if bench_mode {
                Some(BenchState {
                    phase: BenchPhase::HopHopMirror,
                    phase_start: Instant::now(),
                    last_frame: Instant::now(),
                    hop_dt: Vec::new(),
                    hop_gpu: Vec::new(),
                    hop_cpu: Vec::new(),
                    hop_skips: 0,
                    hop_limit_plunged: false,
                    flight_return_skips: 0,
                    flight_return_plunged: false,
                    sky_dt: Vec::new(),
                    sky_gpu: Vec::new(),
                    sky_cpu: Vec::new(),
                    under_dt: Vec::new(),
                    under_gpu: Vec::new(),
                    under_cpu: Vec::new(),
                })
            } else {
                None
            },
            snap_path,
            snap_hop_mode,
            snap_frames: 6,
        }
    }

    fn update_title(&self) {
        if let (Some(win), Some(ren)) = (&self.window, &self.renderer) {
            let theme = THEME_NAMES[self.settings.theme_mode.clamp(0, 5) as usize];
            let pad_tag = if self.gamepad.connected { " | Controle OK" } else { "" };
            let cap_tag = match self.fps_cap {
                FpsCap::VSync => {
                    let hz = win
                        .current_monitor()
                        .and_then(|m| m.refresh_rate_millihertz())
                        .map(|mhz| (mhz as f32 / 1000.0).round() as u32);
                    match hz {
                        Some(h) if h > 0 => format!("VSync {h}Hz"),
                        _ => "VSync".into(),
                    }
                }
                other => other.label(),
            };
            let gpu_tag = if self.smooth_gpu_ms > 0.05 {
                format!(" GPU {:.1}ms", self.smooth_gpu_ms)
            } else {
                String::new()
            };
            let wave_m = self.ocean.max_wave_height * 2.0;
            let domain_lbl = ren.current_domain.label();
            let skip_tag = if self.fish.hop_hop_active {
                format!(" | Hop-Hop {}/6", self.fish.skip_combo)
            } else {
                String::new()
            };
            let flight_tag = if self.fish.in_flight && self.fish.glide_budget > 0.01 {
                format!(" | Voo Nv.{} Parabola {:.1}s", self.fish.last_launch_level, self.fish.glide_budget)
            } else if self.fish.charge_level > 1.08 {
                format!(" | Carga Nv.{:.1}", self.fish.charge_level)
            } else {
                String::new()
            };
            win.set_title(&format!(
                "Star Swimming v8.2 | {} fps ({}{}) [U] | Meio: {} | Mar: {} (~{:.2}m) (V) | Ceu: {} (1-6){}{}{}",
                self.smooth_fps, cap_tag, gpu_tag, domain_lbl, self.ocean.wind_preset.label(), wave_m, theme, skip_tag, flight_tag, pad_tag
            ));
        }
    }
}

impl ApplicationHandler for App {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.window.is_some() {
            return;
        }
        let win_attrs = Window::default_attributes()
            .with_title("Star Swimming v8.2 Native — Mar de Estrelas")
            .with_inner_size(PhysicalSize::new(self.init_size.0, self.init_size.1));

        let template = ConfigTemplateBuilder::new().with_depth_size(24);
        let display_builder = DisplayBuilder::new().with_window_attributes(Some(win_attrs));
        let (window, gl_config) = display_builder
            .build(event_loop, template, |configs| {
                // Pick the leanest 0x MSAA config (avoids 16x MSAA 1GB+ swapchain bloat on integrated GPUs!)
                configs
                    .reduce(|acc, c| if c.num_samples() < acc.num_samples() { c } else { acc })
                    .unwrap()
            })
            .expect("Failed to create OpenGL window");

        let window = window.expect("Window missing");
        let raw_handle = window.window_handle().expect("window handle").as_raw();
        let gl_display = gl_config.display();

        let ctx_attrs = ContextAttributesBuilder::new()
            .with_context_api(ContextApi::OpenGl(Some(Version::new(3, 3))))
            .build(Some(raw_handle));

        let not_current = unsafe { gl_display.create_context(&gl_config, &ctx_attrs).expect("GL 3.3 context") };
        let size = window.inner_size();
        let surf_attrs = window.build_surface_attributes(Default::default()).expect("surface attrs");
        let gl_surface = unsafe { gl_display.create_window_surface(&gl_config, &surf_attrs).expect("GL surface") };
        let gl_ctx = not_current.make_current(&gl_surface).expect("make_current");

        // Use VSync (1) in normal play for tear-free 60 Hz; DontWait in --bench to measure true raw GPU headroom!
        let swap_iv = if self.bench_mode {
            SwapInterval::DontWait
        } else {
            SwapInterval::Wait(NonZeroU32::new(1).unwrap())
        };
        let _ = gl_surface.set_swap_interval(&gl_ctx, swap_iv);

        let gl = unsafe {
            glow::Context::from_loader_function(|s| {
                let cs = CString::new(s).unwrap();
                gl_display.get_proc_address(&cs) as *const _
            })
        };

        let assets_dir = locate_dir(&["assets", "../assets", "../../assets"]);
        let shaders_dir = locate_dir(&["shaders", "native/shaders", "../shaders", "../../shaders"]);

        let renderer = unsafe {
            Renderer::new(&gl, &assets_dir, &shaders_dir, size.width as i32, size.height as i32)
                .expect("Failed to initialize Star Swimming Native renderer")
        };

        // OpenGL 3.3 Core hardware GPU timer queries (GL_TIME_ELAPSED) for real GPU frame timing
        let gpu_queries = unsafe {
            match (gl.create_query(), gl.create_query()) {
                (Ok(q0), Ok(q1)) => Some([q0, q1]),
                _ => None,
            }
        };

        println!(
            "Star Swimming v8.2 Native ready | GPU: {} | Profile: {} | Shader compile: {:.1} ms | Assets: {}",
            renderer.hw.renderer_str,
            renderer.hw.name,
            renderer.startup_compile_ms,
            assets_dir.display()
        );

        self.window = Some(window);
        self.gl_surface = Some(gl_surface);
        self.gl_ctx = Some(gl_ctx);
        self.gl = Some(gl);
        self.renderer = Some(renderer);
        self.gpu_queries = gpu_queries;
        self.last_time = Instant::now();
        if let Some(b) = &mut self.bench {
            b.phase_start = Instant::now();
            b.last_frame = Instant::now();
        }
        self.update_title();
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::Resized(sz) => {
                if sz.width > 0 && sz.height > 0 {
                    if let (Some(surf), Some(ctx)) = (&self.gl_surface, &self.gl_ctx) {
                        surf.resize(ctx, NonZeroU32::new(sz.width).unwrap(), NonZeroU32::new(sz.height).unwrap());
                    }
                    if let (Some(gl), Some(ren)) = (&self.gl, &mut self.renderer) {
                        unsafe { ren.resize(gl, sz.width as i32, sz.height as i32, self.settings.vol_scale); }
                    }
                }
            }
            WindowEvent::KeyboardInput {
                event: KeyEvent { physical_key: PhysicalKey::Code(code), state, repeat: false, .. },
                ..
            } => {
                let down = state == ElementState::Pressed;
                match code {
                    KeyCode::KeyW | KeyCode::ArrowUp => self.keys.forward = down,
                    KeyCode::KeyS | KeyCode::ArrowDown => self.keys.back = down,
                    KeyCode::KeyA | KeyCode::ArrowLeft => self.keys.left = down,
                    KeyCode::KeyD | KeyCode::ArrowRight => self.keys.right = down,
                    KeyCode::Space => self.keys.space = down,
                    KeyCode::ShiftLeft | KeyCode::ShiftRight => self.keys.shift = down,
                    KeyCode::Escape if down => event_loop.exit(),
                    KeyCode::KeyM if down => {
                        let on = self.audio.toggle();
                        println!("[Audio] {}", if on { "ON" } else { "OFF" });
                    }
                    KeyCode::KeyV if down => {
                        self.ocean.wind_preset = self.ocean.wind_preset.next();
                        println!("[Vento] Modo: {}", self.ocean.wind_preset.label());
                        self.update_title();
                    }
                    KeyCode::KeyR if down => {
                        self.settings.vol_scale = if self.settings.vol_scale < 0.75 { 1.0 } else { 0.5 };
                        if let (Some(gl), Some(ren)) = (&self.gl, &mut self.renderer) {
                            unsafe { ren.ensure_vol_rt(gl, self.settings.vol_scale); }
                        }
                        self.update_title();
                    }
                    KeyCode::KeyU if down => {
                        self.fps_preset_idx = (self.fps_preset_idx + 1) % FPS_PRESETS.len();
                        self.fps_cap = FPS_PRESETS[self.fps_preset_idx];
                        self.next_frame_deadline = Instant::now();
                        if let (Some(surf), Some(ctx)) = (&self.gl_surface, &self.gl_ctx) {
                            let iv = match self.fps_cap {
                                FpsCap::VSync => SwapInterval::Wait(NonZeroU32::new(1).unwrap()),
                                FpsCap::Cap(_) | FpsCap::UncappedBench => SwapInterval::DontWait,
                            };
                            let _ = surf.set_swap_interval(ctx, iv);
                        }
                        println!("[FPS] Limite alterado para: {}", self.fps_cap.label());
                        self.update_title();
                    }
                    KeyCode::KeyF | KeyCode::F11 if down => {
                        if let Some(win) = &self.window {
                            if win.fullscreen().is_some() {
                                win.set_fullscreen(None);
                            } else {
                                win.set_fullscreen(Some(Fullscreen::Borderless(None)));
                            }
                        }
                    }
                    KeyCode::Digit1
                    | KeyCode::Digit2
                    | KeyCode::Digit3
                    | KeyCode::Digit4
                    | KeyCode::Digit5
                    | KeyCode::Digit6
                        if down => {
                        self.settings.theme_mode = match code {
                            KeyCode::Digit1 => 0,
                            KeyCode::Digit2 => 1,
                            KeyCode::Digit3 => 2,
                            KeyCode::Digit4 => 3,
                            KeyCode::Digit5 => 4,
                            _ => 5,
                        };
                        if let Some(ren) = &mut self.renderer {
                            ren.force_sky_refresh = true;
                        }
                        self.update_title();
                    }
                    _ => {}
                }
            }
            WindowEvent::RedrawRequested => {
                let cpu_t0 = Instant::now();
                let now = Instant::now();
                // True high-precision f64 delta time (NO 1 ms lower floor -> 100% real-time speed even at 500–3000 FPS!)
                let wall_dt_f64 = (now - self.last_time).as_secs_f64().max(1e-7);
                let dt_f64 = wall_dt_f64.min(0.05);
                let dt = dt_f64 as f32;
                self.last_time = now;
                self.elapsed_f64 += dt_f64;
                self.elapsed = self.elapsed_f64 as f32;

                // Automated 4-phase realistic gameplay benchmark (--bench):
                // 1) HopHopMirror (breach + continuous Water-Skipping splashes in Ondas 1.5m!)
                // 2) SkyHigh (high-altitude gliding > 5m)
                // 3) Diving -> 4) Underwater abyssal garden
                let mut exit_after_bench = false;
                if let Some(b) = &mut self.bench {
                    let wall_ms = (now - b.last_frame).as_secs_f32() * 1000.0;
                    b.last_frame = now;
                    let sec = (now - b.phase_start).as_secs_f32();
                    match b.phase {
                        BenchPhase::HopHopMirror => {
                            // Hold ONLY W (forward) + Shift (sprint), NO Space/RT!
                            // Verifies authentic W-only breach -> 6 skips -> clean plunge after 6th!
                            self.keys.shift = true;
                            self.keys.forward = true;
                            self.keys.back = false;
                            self.keys.space = false;
                            if self.fish.events.skipped {
                                b.hop_skips += 1;
                            }
                            if b.hop_skips >= 6 && self.fish.events.plunged {
                                b.hop_limit_plunged = true;
                            }
                            if sec > 0.35 { b.hop_dt.push(wall_ms); }
                            if b.hop_limit_plunged || sec >= 11.0 {
                                self.keys.forward = false;
                                self.keys.space = true;
                                // Authentic Level-5 Flight Launch into High Sky (> 6m)
                                self.fish.charge_level = 5.0;
                                self.fish.charge_time = 6.0;
                                self.fish.pos[1] = 6.2;
                                self.fish.vel[1] = 8.5;
                                self.fish.cam_pos[1] = 7.2;
                                b.phase = BenchPhase::SkyHigh;
                                b.phase_start = now;
                            }
                        }
                        BenchPhase::SkyHigh => {
                            self.keys.space = true;
                            self.keys.shift = false;
                            self.keys.forward = false;
                            self.keys.left = sec > 1.2 && sec < 2.6;
                            if sec > 0.4 { b.sky_dt.push(wall_ms); }
                            if sec >= 3.2 {
                                self.keys.space = false;
                                self.keys.left = false;
                                b.phase = BenchPhase::Diving;
                                b.phase_start = now;
                            }
                        }
                        BenchPhase::Diving => {
                            // Hold W while returning from flight -> MUST plunge cleanly with 0 accidental skips!
                            if !b.flight_return_plunged {
                                self.keys.forward = true;
                                self.keys.back = false;
                            } else {
                                // Once cleanly plunged, dive down into the abyssal garden for the Underwater benchmark
                                self.keys.forward = false;
                                self.keys.back = true;
                            }
                            self.keys.space = false;
                            if self.fish.events.skipped {
                                b.flight_return_skips += 1;
                            }
                            if self.fish.events.plunged {
                                b.flight_return_plunged = true;
                            }
                            if (b.flight_return_plunged && self.fish.cam_pos[1] < -4.2) || sec >= 5.0 {
                                self.keys.forward = false;
                                self.keys.back = false;
                                b.phase = BenchPhase::Underwater;
                                b.phase_start = now;
                            }
                        }
                        BenchPhase::Underwater => {
                            self.keys.left = true;
                            if sec > 0.4 { b.under_dt.push(wall_ms); }
                            if sec >= 3.5 {
                                self.keys.left = false;
                                b.phase = BenchPhase::Done;
                                exit_after_bench = true;
                            }
                        }
                        BenchPhase::Done => {}
                    }
                }

                // Poll 2.4GHz / XInput / HID gamepad (directional + RT jump/glide + LT sprint)
                if !self.bench_mode {
                    let was_conn = self.gamepad.connected;
                    self.gamepad.poll();
                    self.keys.pad_turn = self.gamepad.turn;
                    self.keys.pad_pitch = self.gamepad.pitch;
                    self.keys.pad_rt = self.gamepad.rt_trigger;
                    self.keys.pad_lt = self.gamepad.lt_trigger;
                    if self.gamepad.connected != was_conn {
                        self.update_title();
                    }
                }

                if self.snap_path.is_some() {
                    self.ocean.update(self.elapsed, 0.016, self.settings.water_strength);
                    if self.snap_hop_mode {
                        self.fish.cam_pos = [0.0, 1.85, -7.2];
                        self.fish.cam_target = [0.0, 0.85, 14.0];
                        self.fish.cam_up = [0.0, 1.0, 0.0];
                        self.fish.pos = [0.0, 1.35, 1.5];
                        self.fish.wing_spread = 0.68;
                    } else {
                        self.fish.cam_pos = [0.0, 2.05, -8.5];
                        self.fish.cam_target = [0.0, 0.55, 16.0];
                        self.fish.cam_up = [0.0, 1.0, 0.0];
                        self.fish.pos = [-1.4, 1.35, 0.5];
                        self.fish.wing_spread = 0.95;
                    }
                } else {
                    self.ocean.update(self.elapsed, dt, self.settings.water_strength);
                    let droplet_scale = self.renderer.as_ref().map(|r| r.hw.droplet_scale).unwrap_or(1.0);
                    self.fish.update(dt, self.elapsed, self.keys, &mut self.ocean, droplet_scale);
                }
                if self.fish.events.breached || self.fish.events.skipped {
                    self.audio.play_splash(true, self.fish.events.impact_intensity);
                }
                if self.fish.events.plunged {
                    self.audio.play_splash(false, self.fish.events.impact_intensity);
                }
                self.audio.update(self.fish.pos[1], self.fish.speed);

                if let (Some(gl), Some(ren), Some(surf), Some(ctx)) =
                    (&self.gl, &mut self.renderer, &self.gl_surface, &self.gl_ctx)
                {
                    let mut measured_gpu_ms: Option<f32> = None;
                    unsafe {
                        if !self.bench_mode {
                            ren.poll_hot_reload(gl);
                        }
                        if let Some(qs) = self.gpu_queries {
                            let cur_q = qs[self.gpu_query_idx];
                            let prev_q = qs[1 - self.gpu_query_idx];
                            if !self.bench_mode && self.gpu_query_primed {
                                let avail = gl.get_query_parameter_u32(prev_q, glow::QUERY_RESULT_AVAILABLE);
                                if avail != 0 {
                                    let ns = gl.get_query_parameter_u32(prev_q, glow::QUERY_RESULT);
                                    let gms = ns as f32 / 1_000_000.0;
                                    self.smooth_gpu_ms = if self.smooth_gpu_ms <= 0.01 {
                                        gms
                                    } else {
                                        self.smooth_gpu_ms * 0.85 + gms * 0.15
                                    };
                                }
                            }
                            gl.begin_query(glow::TIME_ELAPSED, cur_q);
                            ren.render(gl, &self.fish, &self.ocean, &self.settings, self.elapsed, dt);
                            gl.end_query(glow::TIME_ELAPSED);
                            if self.bench_mode {
                                // Synchronous real GPU timing in --bench: wait for full rasterization!
                                // Prevents OpenGL async command-queue inflation (fake 700+ FPS readings).
                                let ns = gl.get_query_parameter_u32(cur_q, glow::QUERY_RESULT);
                                measured_gpu_ms = Some(ns as f32 / 1_000_000.0);
                            } else {
                                self.gpu_query_idx = 1 - self.gpu_query_idx;
                                self.gpu_query_primed = true;
                            }
                        } else {
                            ren.render(gl, &self.fish, &self.ocean, &self.settings, self.elapsed, dt);
                        }
                    }
                    let cpu_ms = cpu_t0.elapsed().as_secs_f32() * 1000.0;
                    let mut snap_done = false;
                    if let (Some(path), Some(win)) = (&self.snap_path, &self.window) {
                        if self.snap_frames == 0 {
                            let sz = win.inner_size();
                            let (w, h) = (sz.width as usize, sz.height as usize);
                            let mut px = vec![0u8; w * h * 4];
                            unsafe {
                                gl.pixel_store_i32(glow::PACK_ALIGNMENT, 1);
                                gl.read_pixels(0, 0, sz.width as i32, sz.height as i32, glow::RGBA, glow::UNSIGNED_BYTE, glow::PixelPackData::Slice(&mut px));
                            }
                            let mut flip = vec![0u8; w * h * 4];
                            for y in 0..h {
                                let src = (h - 1 - y) * w * 4;
                                let dst = y * w * 4;
                                flip[dst..dst + w * 4].copy_from_slice(&px[src..src + w * 4]);
                            }
                            let _ = image::save_buffer(path, &flip, w as u32, h as u32, image::ColorType::Rgba8);
                            println!("OCEAN_SNAPSHOT_SAVED: {path}");
                            snap_done = true;
                        } else {
                            self.snap_frames -= 1;
                        }
                    }
                    let _ = surf.swap_buffers(ctx);
                    if self.bench_mode {
                        // Ensure full GPU completion before recording next frame's wall-clock delta
                        unsafe { gl.finish(); }
                        if let Some(b) = &mut self.bench {
                            let sec = (now - b.phase_start).as_secs_f32();
                            if sec > 0.35 {
                                match b.phase {
                                    BenchPhase::HopHopMirror => {
                                        b.hop_cpu.push(cpu_ms);
                                        if let Some(g) = measured_gpu_ms { b.hop_gpu.push(g); }
                                    }
                                    BenchPhase::SkyHigh => {
                                        b.sky_cpu.push(cpu_ms);
                                        if let Some(g) = measured_gpu_ms { b.sky_gpu.push(g); }
                                    }
                                    BenchPhase::Underwater => {
                                        b.under_cpu.push(cpu_ms);
                                        if let Some(g) = measured_gpu_ms { b.under_gpu.push(g); }
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                    if snap_done {
                        event_loop.exit();
                        return;
                    }
                }

                self.fps_frames += 1;
                self.fps_accum += wall_dt_f64;
                if self.fps_accum >= 0.35 {
                    self.smooth_fps = ((self.fps_frames as f64) / self.fps_accum).round() as u32;
                    self.fps_frames = 0;
                    self.fps_accum = 0.0;
                    self.update_title();
                }

                // Hybrid precision Frame Pacer (sleep + short spin-wait) when a numeric FPS cap (30..500) is active.
                // Keeps dedicated GPUs (RX 6600 / RTX 4090) cool and quiet instead of running 98% at 3000 FPS!
                if let FpsCap::Cap(target_fps) = self.fps_cap {
                    let frame_dur = Duration::from_secs_f64(1.0 / (target_fps as f64));
                    self.next_frame_deadline += frame_dur;
                    let after_swap = Instant::now();
                    if after_swap > self.next_frame_deadline + frame_dur * 2 {
                        self.next_frame_deadline = after_swap;
                    } else {
                        while let Some(rem) = self.next_frame_deadline.checked_duration_since(Instant::now()) {
                            if rem > Duration::from_micros(2500) {
                                std::thread::sleep(rem - Duration::from_micros(2000));
                            } else {
                                std::hint::spin_loop();
                            }
                        }
                    }
                }

                if exit_after_bench {
                    if let (Some(b), Some(ren), Some(win)) = (&self.bench, &self.renderer, &self.window) {
                        let sz = win.inner_size();
                        println!(
                            "{{\"status\":\"BENCHMARK_DONE\",\"version\":\"v8.2-3domain-rust\",\"timingMode\":\"GL_TIME_ELAPSED+glFinish\",\"renderer\":\"{}\",\"dispatcherProfile\":\"{}\",\"seaState\":\"Ondas (1.5m)\",\"startupCompileMs\":{:.1},\"windowPx\":\"{}x{}\",\"hopSkips\":{},\"hopLimitPlunged\":{},\"flightReturnSkips\":{},\"flightReturnPlunged\":{},\"hopHopMirror\":{},\"skyHigh\":{},\"underwater\":{}}}",
                            ren.hw.renderer_str.replace('"', "'"),
                            ren.hw.name,
                            ren.startup_compile_ms,
                            sz.width,
                            sz.height,
                            b.hop_skips,
                            b.hop_limit_plunged,
                            b.flight_return_skips,
                            b.flight_return_plunged,
                            summarize(&b.hop_dt, &b.hop_gpu, &b.hop_cpu),
                            summarize(&b.sky_dt, &b.sky_gpu, &b.sky_cpu),
                            summarize(&b.under_dt, &b.under_gpu, &b.under_cpu)
                        );
                    }
                    event_loop.exit();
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
    let bench_mode = args.iter().any(|a| a == "--bench");
    let init_size = args
        .iter()
        .position(|a| a == "--res")
        .and_then(|i| args.get(i + 1))
        .and_then(|s| s.split_once('x'))
        .and_then(|(w, h)| Some((w.parse::<u32>().ok()?, h.parse::<u32>().ok()?)))
        .unwrap_or((1280, 720));
    let (snap_path, snap_hop_mode) = if let Some(i) = args.iter().position(|a| a == "--snapshot-hop") {
        (args.get(i + 1).cloned(), true)
    } else if let Some(i) = args.iter().position(|a| a == "--snapshot-ocean") {
        (args.get(i + 1).cloned(), false)
    } else {
        (None, false)
    };
    let event_loop = EventLoop::new().expect("EventLoop");
    event_loop.set_control_flow(ControlFlow::Poll);
    let mut app = App::new(bench_mode, init_size, snap_path, snap_hop_mode);
    event_loop.run_app(&mut app).expect("run_app");
}
