use crate::math::SeededRng;
use crate::ocean::OceanState;

#[derive(Default, Clone, Copy)]
pub struct InputState {
    pub forward: bool,
    pub back: bool,
    pub left: bool,
    pub right: bool,
    pub space: bool,
    pub shift: bool,
    /// Continuous analog directional steering from gamepad (Left Stick or D-Pad): -1.0 right .. +1.0 left
    pub pad_turn: f32,
    /// Continuous analog directional pitch from gamepad (Left Stick or D-Pad): -1.0 down/dive .. +1.0 up/climb
    pub pad_pitch: f32,
    /// Continuous analog Right Trigger (RT / R2) for charge jump & glide: 0.0 .. 1.0
    pub pad_rt: f32,
    /// Continuous analog Left Trigger (LT / L2) for sprint: 0.0 .. 1.0
    pub pad_lt: f32,
}

#[derive(Default, Clone, Copy)]
pub struct FishEvents {
    pub breached: bool,
    pub plunged: bool,
    pub skipped: bool,
    pub impact_intensity: f32,
}

#[derive(Clone, Copy)]
struct PendingRebound {
    delay: f32,
    impulse: f32,
    radius: f32,
}

#[derive(Clone, Copy)]
struct Particle {
    x: f32, y: f32, z: f32,
    vx: f32, vy: f32, vz: f32,
    life: f32, max_life: f32,
    size: f32, drag: f32,
    underwater: bool,
}

pub fn seabed_height(x: f32, z: f32) -> f32 {
    let m1 = (x * 0.052 + 0.4).sin() * (z * 0.048 - 0.3).cos();
    let m2 = (x * 0.030 - z * 0.034 + 1.7).sin() * 0.65;
    let m3 = (x * 0.090 + z * 0.075 - 0.8).cos() * 0.22;
    let ridge = m1 * 0.52 + m2 * 0.40 + m3 * 0.18;
    let t = (((ridge * 0.5 + 0.5) - 0.08) / (0.72 - 0.08)).clamp(0.0, 1.0);
    let oasis = t * t * (3.0 - 2.0 * t);
    let ripple = (x * 0.42 + (z * 0.26).sin() * 1.5).sin() * 0.22 * (0.35 + 0.65 * oasis);
    -26.0 + (-11.5 - -26.0) * oasis + ripple
}

fn smoothstep(e0: f32, e1: f32, x: f32) -> f32 {
    let t = ((x - e0) / (e1 - e0)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

/// 9 floats per instanced 3D droplet/bubble: [x, y, z, vx, vy, vz, size, alpha, underwater]
pub const PARTICLE_STRIDE_FLOATS: usize = 9;

pub struct FlyingFishController {
    pub pos: [f32; 3],
    pub vel: [f32; 3],
    pub yaw: f32,
    pub pitch: f32,
    pub roll: f32,

    pub speed: f32,
    pub swim_phase: f32,
    pub wing_spread: f32,
    pub wing_flap: f32,

    /// Jump Charge (Levels 1..5, ~1.5s per level while holding RT/Space underwater)
    pub charge_time: f32,
    pub charge_level: f32,
    pub last_launch_level: u8,
    /// Airborne "Parabola Time" glide budget (prevents infinite flight while keeping fluid aerial steering!)
    pub glide_budget: f32,
    pub glide_budget_max: f32,
    /// Water-Skipping ("Hop-Hop") state — exclusively activated & sustained by holding W / Directional Up!
    pub hop_hop_active: bool,
    /// True whenever airborne from a Flight Impulse (Space / RT); prevents accidental Hop-Hop on landing!
    pub in_flight: bool,
    /// Water-Skipping ("Hop-Hop") combo counter (1..=6 bounces per sequence)
    pub skip_combo: u8,
    skip_grace_timer: f32,
    /// Requires releasing W / Up after finishing a 6-skip combo or returning from flight before starting a new Hop-Hop
    hop_rearm_required: bool,
    /// Brief plunge lock after diving back into water so wave crests don't re-breach immediately
    plunge_dive_lock: f32,

    was_submerged: bool,
    dive_charge: f32,
    peak_altitude: f32,
    space_prev: bool,
    smooth_turn: f32,
    smooth_pitch: f32,

    pub splash_impulse: f32,
    pub splash_radius: f32,
    pending_rebound: Option<PendingRebound>,
    last_splash_time: f32,

    pub cam_pos: [f32; 3],
    pub cam_target: [f32; 3],
    pub cam_up: [f32; 3],
    pub cam_fov_deg: f32,
    air_cam_blend: f32,
    turn_lead: f32,
    pitch_lead: f32,
    cam_roll: f32,
    impact_shake: f32,

    particles: Vec<Particle>,
    particle_cursor: usize,
    pub particle_buffer: Vec<f32>,
    pub active_particles: usize,

    pub events: FishEvents,
    rng: SeededRng,
}

impl FlyingFishController {
    pub fn new() -> Self {
        let max_p = 512;
        let particles = vec![
            Particle {
                x: 0.0, y: -100.0, z: 0.0,
                vx: 0.0, vy: 0.0, vz: 0.0,
                life: 0.0, max_life: 1.0,
                size: 0.08, drag: 0.4,
                underwater: false,
            };
            max_p
        ];
        Self {
            pos: [0.0, -3.6, 0.0],
            vel: [0.0, 0.0, 4.2],
            yaw: 0.0,
            pitch: 0.0,
            roll: 0.0,
            speed: 4.2,
            swim_phase: 0.0,
            wing_spread: 0.14,
            wing_flap: 0.018,
            charge_time: 0.0,
            charge_level: 1.0,
            last_launch_level: 1,
            glide_budget: 0.0,
            glide_budget_max: 1.5,
            hop_hop_active: false,
            in_flight: false,
            skip_combo: 0,
            skip_grace_timer: 0.0,
            hop_rearm_required: false,
            plunge_dive_lock: 0.0,
            was_submerged: true,
            dive_charge: 0.0,
            peak_altitude: 0.0,
            space_prev: false,
            smooth_turn: 0.0,
            smooth_pitch: 0.0,
            splash_impulse: 0.0,
            splash_radius: 0.020,
            pending_rebound: None,
            last_splash_time: -10.0,
            cam_pos: [0.0, -4.0, -5.8],
            cam_target: [0.0, -3.0, 4.5],
            cam_up: [0.0, 1.0, 0.0],
            cam_fov_deg: 58.0,
            air_cam_blend: 0.0,
            turn_lead: 0.0,
            pitch_lead: 0.0,
            cam_roll: 0.0,
            impact_shake: 0.0,
            particles,
            particle_cursor: 0,
            particle_buffer: vec![0.0; max_p * PARTICLE_STRIDE_FLOATS],
            active_particles: 0,
            events: FishEvents::default(),
            rng: SeededRng::new(13379),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn spawn_particle(
        &mut self,
        x: f32, y: f32, z: f32,
        vx: f32, vy: f32, vz: f32,
        size: f32, max_life: f32,
        drag: f32, underwater: bool,
    ) {
        let len = self.particles.len();
        let p = &mut self.particles[self.particle_cursor % len];
        self.particle_cursor += 1;
        p.x = x; p.y = y; p.z = z;
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.size = size; p.life = max_life; p.max_life = max_life;
        p.drag = drag; p.underwater = underwater;
    }

    /// Spawn realistic fine nocturnal liquid spray detaching from the 3D Ricker water crown & Worthington jet!
    fn spawn_liquid_spray(&mut self, x: f32, water_y: f32, z: f32, energy: f32, is_breach: bool, density_scale: f32) {
        let clamped = energy.clamp(0.20, 3.6);
        let crown_count = (((if is_breach { 24.0 } else { 32.0 }) + clamped * (if is_breach { 26.0 } else { 44.0 })) * density_scale) as usize;
        let vx_base = self.vel[0] * if is_breach { 0.36 } else { 0.12 };
        let vz_base = self.vel[2] * if is_breach { 0.36 } else { 0.12 };

        // 1) Fine Realistic Liquid Spray Detaching Directly from the 3D Rising Water Crown Rim
        let crown_radius = 0.42 + clamped * 0.24;
        for i in 0..crown_count {
            let r1 = self.rng.next_f32();
            let r2 = self.rng.next_f32();
            let r3 = self.rng.next_f32();
            let r4 = self.rng.next_f32();
            let r5 = self.rng.next_f32();
            let r6 = self.rng.next_f32();

            let ang = (i as f32 / crown_count.max(1) as f32) * std::f32::consts::TAU + (r1 - 0.5) * 0.35;
            let radial = (1.15 + r2 * 2.65) * (0.45 + clamped * 0.60);
            let up = (1.85 + r3 * 4.45) * (0.48 + clamped * 0.72);
            let r_off = crown_radius * (0.55 + r4 * 0.65);
            // Fine realistic droplet radii (1.8cm .. 4.8cm) instead of oversized cartoon blobs!
            let drop_size = 0.017 + (r6 * r6) * (0.026 + clamped * 0.010);
            self.spawn_particle(
                x + ang.cos() * r_off,
                water_y + 0.02 + r5 * 0.14,
                z + ang.sin() * r_off,
                ang.cos() * radial + vx_base,
                up,
                ang.sin() * radial + vz_base,
                drop_size,
                0.42 + r1 * (0.46 + clamped * 0.32),
                0.35,
                false,
            );
        }

        // 2) Fine Central Worthington Rebound Spray on plunge impacts
        if !is_breach {
            let jet_count = ((12.0 + clamped * 16.0) * density_scale) as usize;
            for _ in 0..jet_count {
                let ang = self.rng.next_f32() * std::f32::consts::TAU;
                let r1 = self.rng.next_f32();
                let r2 = self.rng.next_f32();
                let r3 = self.rng.next_f32();
                let spread = (0.14 + r1 * 0.48) * (0.55 + clamped * 0.35);
                let up = (2.8 + r2 * 4.6) * (0.52 + clamped * 0.70);
                let drop_size = 0.019 + (r3 * r3) * (0.028 + clamped * 0.009);
                self.spawn_particle(
                    x + ang.cos() * r1 * 0.14,
                    water_y + 0.04 + r2 * 0.18,
                    z + ang.sin() * r1 * 0.14,
                    ang.cos() * spread + vx_base * 0.35,
                    up,
                    ang.sin() * spread + vz_base * 0.35,
                    drop_size,
                    0.48 + r2 * (0.45 + clamped * 0.28),
                    0.30,
                    false,
                );
            }

            let bubbles = ((12.0 + clamped * 20.0) * density_scale) as usize;
            for _ in 0..bubbles {
                let ang = self.rng.next_f32() * std::f32::consts::TAU;
                let rad = self.rng.next_f32() * (0.35 + clamped * 0.42);
                let r1 = self.rng.next_f32();
                let r2 = self.rng.next_f32();
                let r3 = self.rng.next_f32();
                let r4 = self.rng.next_f32();
                let r5 = self.rng.next_f32();
                let r6 = self.rng.next_f32();
                self.spawn_particle(
                    x + ang.cos() * rad,
                    water_y - 0.14 - r1 * (0.45 + clamped * 0.45),
                    z + ang.sin() * rad,
                    (r2 - 0.5) * (1.0 + clamped * 0.5),
                    -1.6 * clamped - r3 * (1.2 + clamped * 0.6),
                    (r4 - 0.5) * (1.0 + clamped * 0.5),
                    0.028 + r5 * (0.036 + clamped * 0.012),
                    1.3 + r6 * (1.2 + clamped * 0.45),
                    1.35,
                    true,
                );
            }
        }
    }

    pub fn update(&mut self, dt: f32, time: f32, keys: InputState, ocean: &mut OceanState, droplet_tier_scale: f32) {
        self.events.breached = false;
        self.events.plunged = false;
        self.events.skipped = false;
        self.splash_impulse = 0.0;
        self.splash_radius = 0.018;
        self.skip_grace_timer = (self.skip_grace_timer - dt).max(0.0);
        self.plunge_dive_lock = (self.plunge_dive_lock - dt).max(0.0);

        // Sample exact analytical ocean wave at fish's horizontal position (100% synced with GPU!)
        let wave = ocean.sample_surface(self.pos[0], self.pos[2], time);
        let water_y = wave.height;

        let kb_turn: f32 = (if keys.left { 1.0 } else { 0.0 }) - (if keys.right { 1.0 } else { 0.0 });
        let kb_pitch: f32 = (if keys.forward { 1.0 } else { 0.0 }) - (if keys.back { 1.0 } else { 0.0 });

        let raw_turn = if keys.pad_turn.abs() >= kb_turn.abs() { keys.pad_turn } else { kb_turn };
        let raw_pitch = if keys.pad_pitch.abs() >= kb_pitch.abs() { keys.pad_pitch } else { kb_pitch };

        let turn_resp = if raw_turn.abs() > self.smooth_turn.abs() { 13.5 } else { 9.5 };
        self.smooth_turn += (raw_turn - self.smooth_turn) * (1.0 - (-turn_resp * dt).exp());
        let pitch_resp = if raw_pitch.abs() > self.smooth_pitch.abs() { 12.5 } else { 8.5 };
        self.smooth_pitch += (raw_pitch - self.smooth_pitch) * (1.0 - (-pitch_resp * dt).exp());

        let turn_input = self.smooth_turn;
        let pitch_input = self.smooth_pitch;

        // Explicit Hop-Hop control: ONLY W / ArrowUp / Directional Up (^)
        let hold_up = keys.forward || keys.pad_pitch > 0.25;
        if !hold_up {
            self.hop_rearm_required = false;
        }

        // RT / Space = Exclusively Flight Impulse (Charge Jump underwater + Parabola Glide airborne)
        let jump_strength = if keys.space { 1.0 } else { keys.pad_rt.clamp(0.0, 1.0) };
        let space_held = jump_strength > 0.08;
        // LT / Shift = Analog Sprint
        let sprint_strength = if keys.shift { 1.0 } else { keys.pad_lt.clamp(0.0, 1.0) };
        let shift_held = sprint_strength > 0.08;
        let space_just_pressed = space_held && !self.space_prev;
        self.space_prev = space_held;

        let is_submerged = self.pos[1] <= water_y;
        let turn_rate = if is_submerged {
            1.48 + 0.17 * sprint_strength
        } else if space_held && self.glide_budget > 0.0 {
            1.30
        } else {
            1.42
        };
        self.yaw += turn_input * turn_rate * dt;

        let (fwd_x, fwd_z) = (self.yaw.sin(), self.yaw.cos());
        let (right_x, right_z) = (self.yaw.cos(), -self.yaw.sin());

        // Gentle wave-slope roll bias near the ocean surface
        let surf_prox = if is_submerged {
            (1.0 - (water_y - self.pos[1]).max(0.0) / 3.0).clamp(0.0, 1.0)
        } else {
            0.0
        };
        let wave_cross_slope = wave.slope_x * right_x + wave.slope_z * right_z;
        let target_roll = -turn_input * (if is_submerged { 0.42 } else { 0.62 })
            + wave_cross_slope * 0.22 * surf_prox;
        self.roll += (target_roll - self.roll) * (1.0 - (-7.5 * dt).exp());

        if is_submerged {
            // =====================================================================
            // SUBMERGED: Charge Jump Levels 1..5 (~1.5s per level) + Wave Physics!
            // =====================================================================
            if space_held {
                // Holding RT/Space underwater builds jump charge: 1.5s per level from 1 -> 5
                // (slightly accelerated up to 1.3x when combining with LT sprint or deep dive!)
                let charge_rate = (0.55 + 0.45 * jump_strength) * (1.0 + 0.22 * sprint_strength + 0.12 * self.dive_charge);
                self.charge_time = (self.charge_time + dt * charge_rate).min(6.0);
            } else {
                // Gentle decay when releasing RT underwater so brief adjustments don't instantly wipe charge
                self.charge_time = (self.charge_time - dt * 1.15).max(0.0);
            }
            self.charge_level = (1.0 + self.charge_time / 1.5).clamp(1.0, 5.0);
            let charge_norm = ((self.charge_level - 1.0) / 4.0).clamp(0.0, 1.0);

            let base_speed: f32 = 3.9 + (13.8 - 3.9) * sprint_strength;
            let charge_speed = base_speed + (4.2 + 5.8 * charge_norm) * jump_strength;
            let target_speed = if space_held {
                charge_speed
            } else {
                base_speed + (pitch_input.abs() * 0.55)
            };
            let accel_rate = 4.6 + 1.4 * sprint_strength + 0.8 * charge_norm;
            self.speed += (target_speed - self.speed) * (dt * accel_rate).min(1.0);
            self.speed = self.speed.clamp(2.8, 18.8);

            let vert_speed = 3.85 + (7.6 - 3.85) * sprint_strength;

            if space_held && self.plunge_dive_lock <= 0.0 {
                if pitch_input < -0.15 {
                    // Holding directional DOWN while holding RT lets you stay submerged to charge up to Level 5!
                    let dive_mag = (-pitch_input).clamp(0.0, 1.0);
                    let target_vy = -vert_speed * dive_mag * 0.95;
                    self.vel[1] += (target_vy - self.vel[1]) * (1.0 - (-5.8 * dt).exp());
                    self.dive_charge = (self.dive_charge + dt * dive_mag * 0.65).min(1.0);
                } else {
                    // Climbing surge toward the wave surface scaled cleanly by Charge Level 1..5!
                    let rt_power = 0.45 + 0.55 * jump_strength;
                    let surge_vy = (7.2 + charge_norm * 7.8 + self.dive_charge * 3.8 + 2.2 * sprint_strength) * rt_power;
                    self.vel[1] += (surge_vy - self.vel[1]) * (dt * 6.4).min(1.0);
                }
            } else if pitch_input < -0.02 {
                let dive_mag = (-pitch_input).clamp(0.0, 1.0);
                let target_vy = -vert_speed * dive_mag * 1.12;
                self.vel[1] += (target_vy - self.vel[1]) * (1.0 - (-6.2 * dt).exp());
                let charge_rate = 0.62 + 0.28 * sprint_strength;
                self.dive_charge = (self.dive_charge + dt * dive_mag * charge_rate).min(1.0);
            } else if pitch_input > 0.02 && self.plunge_dive_lock <= 0.0 {
                let climb_mag = pitch_input.clamp(0.0, 1.0);
                if self.hop_rearm_required && self.pos[1] > water_y - 0.65 {
                    // Holding W nonstop after a 6-skip combo or flight plunge keeps you smoothly below the wave
                    // until you release W/^ to re-arm a fresh Hop-Hop (or press Space/RT to launch into flight).
                    self.vel[1] += (-1.2 - self.vel[1]) * (1.0 - (-6.5 * dt).exp());
                } else {
                    // Crisp, effortless climb with W / ^ to breach cleanly into Hop-Hop even in 1.5m waves!
                    let breach_assist = if hold_up && self.pos[1] > water_y - 1.55 { 1.38 } else { 1.24 };
                    let target_vy = vert_speed * climb_mag * breach_assist + if hold_up && self.pos[1] > water_y - 1.35 { 1.65 } else { 0.0 };
                    self.vel[1] += (target_vy - self.vel[1]) * (1.0 - (-7.2 * dt).exp());
                }
            } else {
                self.vel[1] *= 0.14f32.powf(dt);
                self.dive_charge = (self.dive_charge - dt * 0.18).max(0.0);
            }

            // Gentle surface-wave buoyancy & orbital swell coupling (real light water physics!)
            if surf_prox > 0.01 {
                self.vel[1] += wave.dh_dt * 0.55 * surf_prox * dt;
            }

            // Crisp immediate hop-kick when tapping RT near the surface
            if space_just_pressed && self.pos[1] > water_y - 2.8 && pitch_input >= -0.15 {
                let boost = self.dive_charge * 0.7 + 0.35 * sprint_strength;
                let rt_kick = 0.70 + 0.30 * jump_strength;
                self.vel[1] = self.vel[1].max((7.8 + boost * 4.8) * rt_kick);
                self.speed = (self.speed + (1.8 + boost * 2.8) * rt_kick).min(19.0);
            }

            let l = (dt * 6.2).min(1.0);
            self.vel[0] += (fwd_x * self.speed - self.vel[0]) * l;
            self.vel[2] += (fwd_z * self.speed - self.vel[2]) * l;

            self.wing_spread += (0.12 - self.wing_spread) * (dt * 7.0).min(1.0);
            self.wing_flap += (0.016 - self.wing_flap) * (dt * 6.0).min(1.0);

            // Visual charge / sprint bubble trail (more energetic as Charge Level climbs 1 -> 5!)
            let bubble_rate = if space_held {
                12.0 + charge_norm * 34.0
            } else if shift_held {
                14.0 + 24.0 * sprint_strength
            } else {
                0.0
            };
            if bubble_rate > 0.0 && self.rng.next_f32() < dt * bubble_rate * droplet_tier_scale {
                let (r1, r2, r3, r4, r5, r6, r7, r8) = (
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                );
                self.spawn_particle(
                    self.pos[0] - fwd_x * 1.15 + (r1 - 0.5) * (0.35 + charge_norm * 0.25),
                    (self.pos[1] + (r2 - 0.5) * 0.25).min(water_y - 0.15),
                    self.pos[2] - fwd_z * 1.15 + (r3 - 0.5) * (0.35 + charge_norm * 0.25),
                    -fwd_x * (1.6 + charge_norm * 1.8) + (r4 - 0.5) * 0.6,
                    0.35 + r5 * 0.45,
                    -fwd_z * (1.6 + charge_norm * 1.8) + (r6 - 0.5) * 0.6,
                    0.036 + r7 * (0.038 + charge_norm * 0.025),
                    1.0 + r8 * 0.75,
                    1.1,
                    true,
                );
            } else if self.rng.next_f32() < dt * 7.0 * droplet_tier_scale {
                let (r1, r2, r3, r4, r5, r6, r7, r8) = (
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                );
                self.spawn_particle(
                    self.pos[0] + (r1 - 0.5) * 6.5 + fwd_x * 3.5,
                    (self.pos[1] + (r2 - 0.5) * 3.8).min(water_y - 0.25),
                    self.pos[2] + (r3 - 0.5) * 6.5 + fwd_z * 3.5,
                    (r4 - 0.5) * 0.25,
                    0.20 + r5 * 0.30,
                    (r6 - 0.5) * 0.25,
                    0.032 + r7 * 0.035,
                    1.8 + r8 * 1.4,
                    0.8,
                    true,
                );
            }
        } else {
            // =====================================================================
            // AIRBORNE: Distinct HOP-HOP (W / ^) vs. FLIGHT IMPULSE (Space / RT)!
            // =====================================================================
            if self.hop_hop_active {
                if !hold_up {
                    // Releasing W / ^ immediately cancels Hop-Hop -> next water touch plunges cleanly!
                    self.hop_hop_active = false;
                    self.skip_combo = 0;
                    self.skip_grace_timer = 0.0;
                } else if space_held {
                    // Pressing Space / RT mid-Hop-Hop converts momentum into real Flight!
                    // Once in_flight = true, returning to the water NEVER triggers Hop-Hop.
                    let combo_bonus = self.skip_combo as f32;
                    self.hop_hop_active = false;
                    self.in_flight = true;
                    self.skip_combo = 0;
                    self.skip_grace_timer = 0.0;
                    let launch_vy = (7.2 + combo_bonus * 0.75 + sprint_strength * 1.2).clamp(7.0, 12.6);
                    self.vel[1] = self.vel[1].max(launch_vy);
                    let parabola_secs = (1.75 + combo_bonus * 0.48 + sprint_strength * 0.45).clamp(1.75, 5.2);
                    self.glide_budget_max = parabola_secs;
                    self.glide_budget = parabola_secs;
                    self.last_launch_level = (1.0 + combo_bonus * 0.65).round().clamp(1.0, 5.0) as u8;
                } else {
                    // Sustaining Hop-Hop while holding W / ^ -> keep camera locked in WaterMirror!
                    self.skip_grace_timer = self.skip_grace_timer.max(0.30);
                }
            } else if space_held {
                // Any Space / RT input while airborne marks this arc as Flight (never Hop-Hop on landing)
                self.in_flight = true;
            }

            // Invisible Wind aerodynamic influence (tail = speed, head = extra lift, cross = gentle drift)
            let tail_wind = fwd_x * ocean.wind_vec[0] + fwd_z * ocean.wind_vec[1];
            let cross_wind = right_x * ocean.wind_vec[0] + right_z * ocean.wind_vec[1];

            let glide_power: f32;
            if self.hop_hop_active {
                // Rhythmic, agile Water-Skipping ("Hop-Hop") arc while holding W / ^:
                // No harsh nose-dive penalty from holding W/^, crisp low ballistic wave-skimming!
                glide_power = 0.0;
                let hop_gravity = 10.2;
                self.vel[1] -= hop_gravity * dt;
                let target_skim_speed = (8.4 + (self.skip_combo as f32) * 1.05 + sprint_strength * 3.8).min(20.5);
                self.speed += (target_skim_speed - self.speed) * (dt * 2.4).min(1.0);
                self.speed = (self.speed + tail_wind * 0.16 * dt).clamp(7.4, 20.8);
            } else {
                // Real Flight (Space / RT Parabola-Time Limited Glide) or Free-Fall Return
                let budget_frac = (self.glide_budget / self.glide_budget_max.max(0.4)).clamp(0.0, 1.0);
                // Smooth fade-out across final 28% of parabola time -> graceful return to the ocean (zero infinite flight!)
                let parabola_fade = smoothstep(0.0, 0.28, budget_frac);
                let can_glide = space_held && self.glide_budget > 0.0;
                glide_power = if can_glide {
                    (0.35 + 0.65 * jump_strength) * parabola_fade
                } else {
                    0.0
                };

                // Drain parabola timer: flaring nose up spends faster; diving forward conserves; free-fall still ticks gently
                let drain_rate = if can_glide {
                    if pitch_input < -0.10 {
                        1.35
                    } else if pitch_input > 0.15 {
                        0.72
                    } else {
                        1.0
                    }
                } else {
                    0.55
                };
                self.glide_budget = (self.glide_budget - drain_rate * dt).max(0.0);

                // Real gravity increases smoothly back to 10.6 m/s^2 as parabola time runs out!
                let gravity = 10.6 - (10.6 - 3.10) * glide_power;
                self.vel[1] -= gravity * dt;

                if can_glide {
                    let head_wind_lift = (-tail_wind).max(0.0) * 0.26 * glide_power;
                    let lift = ((self.speed * 0.18).min(2.25) + head_wind_lift) * glide_power;
                    self.vel[1] += lift * dt;

                    // Expressive aerial pitch steering while parabola energy remains
                    if pitch_input < -0.02 && self.speed > 4.2 {
                        let pull = (-pitch_input).clamp(0.0, 1.0);
                        self.vel[1] += 2.35 * pull * parabola_fade * dt;
                        self.speed = (self.speed - 1.35 * pull * dt).max(4.0);
                    } else if pitch_input > 0.02 {
                        let push = pitch_input.clamp(0.0, 1.0);
                        self.vel[1] -= 3.6 * push * dt;
                        self.speed = (self.speed + 3.0 * push * dt).min(19.5);
                    }
                    // Gentle wind push on airspeed
                    self.speed = (self.speed + tail_wind * 0.34 * dt).clamp(4.2, 20.5);
                    if shift_held {
                        self.speed = (self.speed + 4.4 * sprint_strength * parabola_fade * dt).min(19.5);
                    }
                    let min_sink = -1.95 - (1.0 - glide_power) * 6.5;
                    self.vel[1] = self.vel[1].max(min_sink);
                    self.speed = (self.speed - 0.32 * dt).max(4.4);
                } else {
                    // Free parabola descent (still steerable!)
                    if pitch_input > 0.02 {
                        let push = pitch_input.clamp(0.0, 1.0);
                        self.vel[1] -= 2.6 * push * dt;
                        self.speed = (self.speed + 2.2 * push * dt).min(19.5);
                    }
                    self.speed = (self.speed + tail_wind * 0.18 * dt).clamp(4.0, 20.5);
                }
            }

            let l = (dt * 3.8).min(1.0);
            let wind_drift = cross_wind * (0.10 + 0.16 * glide_power);
            self.vel[0] += (fwd_x * self.speed + right_x * wind_drift - self.vel[0]) * l;
            self.vel[2] += (fwd_z * self.speed + right_z * wind_drift - self.vel[2]) * l;

            // Wings visibly spread during parabola glide, sleek semi-spread during Hop-Hop skips!
            let target_spread = if self.hop_hop_active { 0.64 } else { 0.56 + 0.44 * glide_power };
            self.wing_spread += (target_spread - self.wing_spread) * (dt * 6.8).min(1.0);
            self.wing_flap += ((0.022 + 0.026 * glide_power) - self.wing_flap) * (dt * 5.2).min(1.0);
        }

        self.pos[0] += self.vel[0] * dt;
        self.pos[1] += self.vel[1] * dt;
        self.pos[2] += self.vel[2] * dt;

        let floor_y = seabed_height(self.pos[0], self.pos[2]);
        let min_swim_y = (-24.0f32).max(floor_y + 1.15);
        if self.pos[1] < min_swim_y {
            self.pos[1] = min_swim_y;
            if self.vel[1] < 0.0 { self.vel[1] *= 0.20; }
        }
        self.pos[1] = self.pos[1].min(21.0);

        // Re-evaluate exact wave surface at new horizontal position for breach/plunge detection!
        let new_wave = ocean.sample_surface(self.pos[0], self.pos[2], time);
        let new_water_y = new_wave.height;

        if self.pos[1] > new_water_y {
            self.peak_altitude = self.peak_altitude.max(self.pos[1] - new_water_y);
        }

        if let Some(mut rb) = self.pending_rebound {
            rb.delay -= dt;
            if rb.delay <= 0.0 {
                self.splash_impulse = rb.impulse;
                self.splash_radius = rb.radius;
                self.pending_rebound = None;
            } else {
                self.pending_rebound = Some(rb);
            }
        }

        let mut now_submerged = self.pos[1] <= new_water_y;
        let splash_dt = time - self.last_splash_time;
        if self.was_submerged && !now_submerged {
            // ================= BREACH: FLIGHT LAUNCH (Space/RT) vs. HOP-HOP START (W/^) =================
            self.events.breached = true;
            self.skip_combo = 0;

            let is_flight_launch = space_held || self.charge_level > 1.12;
            let is_hop_hop_start = !is_flight_launch && hold_up && !self.hop_rearm_required;

            if is_flight_launch {
                // REAL FLIGHT LAUNCH (Space / RT): Charge Level 1..5 + Tempo da Parabola
                self.hop_hop_active = false;
                self.in_flight = true;
                self.skip_grace_timer = 0.0;

                let norm_lvl = ((self.charge_level - 1.0) / 4.0).clamp(0.0, 1.0);
                self.last_launch_level = self.charge_level.floor().clamp(1.0, 5.0) as u8;

                // Wave ramp bonus: breaching on a rising wave crest gives natural extra lift!
                let wave_ramp = (new_wave.dh_dt * 1.45).clamp(0.0, 2.6);
                let launch_vy = 7.4 + norm_lvl * 7.8 + self.dive_charge * 2.2 + sprint_strength * 1.4 + wave_ramp;
                self.vel[1] = self.vel[1].max(launch_vy);
                self.speed = (self.speed.max(6.4) + 1.2 + norm_lvl * 6.8 + sprint_strength * 2.2).min(20.5);

                let parabola_secs = ((2.0 * self.vel[1] / 9.81) * (0.95 + 1.15 * norm_lvl)).clamp(1.25, 7.6);
                self.glide_budget_max = parabola_secs;
                self.glide_budget = parabola_secs;
            } else if is_hop_hop_start {
                // HOP-HOP ENTRY (W / ^ ONLY): Crisp athletic low dolphin-pop into WaterMirror!
                self.hop_hop_active = true;
                self.in_flight = false;
                self.skip_grace_timer = 0.85;
                self.glide_budget = 0.0;
                self.glide_budget_max = 0.0;

                let wave_ramp = (new_wave.dh_dt * 1.10).clamp(0.0, 1.8);
                let hop_vy = (5.8 + sprint_strength * 1.3 + wave_ramp).clamp(5.6, 8.2);
                self.vel[1] = self.vel[1].max(hop_vy);
                self.speed = self.speed.max(8.2 + sprint_strength * 3.4).min(19.5);
            } else {
                // Passive surface pop (e.g. wave trough exposed the fish without holding W or Space)
                self.hop_hop_active = false;
                self.in_flight = false;
                self.skip_grace_timer = 0.0;
                self.glide_budget = 0.0;
                self.glide_budget_max = 0.0;
                self.vel[1] = self.vel[1].max(2.2);
            }

            self.charge_time = 0.0;
            self.charge_level = 1.0;
            self.dive_charge = 0.0;
            self.peak_altitude = (self.pos[1] - new_water_y).max(0.0);

            let breach_e = (0.45 + self.vel[1].abs() * 0.085).min(2.1);
            self.events.impact_intensity = breach_e;
            if splash_dt >= 0.16 {
                let spray_scale = (if splash_dt < 0.50 { 0.55 } else { 1.0 }) * droplet_tier_scale;
                self.splash_impulse = 0.38 + breach_e * 0.22;
                self.splash_radius = 0.015 + breach_e * 0.008;
                ocean.push_splash(self.pos[0], self.pos[2], time, breach_e);
                self.spawn_liquid_spray(self.pos[0], new_water_y, self.pos[2], breach_e, true, spray_scale);
                self.last_splash_time = time;
            }
        } else if !self.was_submerged && now_submerged {
            // ================= WATER SKIPPING ("HOP-HOP") vs. REAL UNDERWATER PLUNGE =================
            // Strict rules:
            //   1) ONLY active if Hop-Hop was started by exiting with W/^ and W/^ was NEVER released.
            //   2) NEVER active when returning from Flight (in_flight == true) or holding Space/RT.
            //   3) Strictly capped at 6 bounces (skip_combo: 1..=6); touch after #6 plunges cleanly!
            let impact_vy = (self.vel[1] - new_wave.dh_dt).abs();
            let wants_skip = self.hop_hop_active
                && !self.in_flight
                && hold_up
                && !space_held
                && self.skip_combo < 6;

            if wants_skip {
                // WATER SKIP ("HOP-HOP" COMBO 1..=6!): crisp hydrodynamic bounce across the wave surface!
                self.events.skipped = true;
                self.skip_combo = (self.skip_combo + 1).min(6);
                self.skip_grace_timer = 0.85; // keeps camera locked cleanly in Water Mirror domain!
                now_submerged = false;

                let combo_f = self.skip_combo as f32;
                let finale_kick = if self.skip_combo == 6 { 0.85 } else { 0.0 };
                let wave_ramp = (new_wave.dh_dt * 1.15).clamp(0.0, 2.0);
                let bounce_vy = (5.6 + combo_f * 0.36 + finale_kick + sprint_strength * 1.15).max(impact_vy * 0.56) + wave_ramp;
                self.pos[1] = new_water_y + 0.12;
                self.vel[1] = bounce_vy.clamp(5.6, 9.6);
                self.speed = (self.speed + 1.05 + 0.18 * combo_f).clamp(8.4, 20.5);

                self.glide_budget = 0.0;
                self.glide_budget_max = 0.0;
                self.peak_altitude = 0.12;

                let skip_e = (0.50 + impact_vy * 0.075 + combo_f * 0.07).clamp(0.50, 1.75);
                self.events.impact_intensity = skip_e;
                if splash_dt >= 0.16 {
                    let spray_scale = 0.58 * droplet_tier_scale;
                    self.splash_impulse = 0.26 + skip_e * 0.18;
                    self.splash_radius = 0.014 + skip_e * 0.007;
                    ocean.push_splash(self.pos[0], self.pos[2], time, skip_e);
                    self.spawn_liquid_spray(self.pos[0], new_water_y, self.pos[2], skip_e, true, spray_scale);
                    self.last_splash_time = time;
                }
            } else {
                // REAL PLUNGE INTO UNDERWATER DOMAIN!
                let hit_skip_limit = self.hop_hop_active && self.skip_combo >= 6;
                let returned_from_flight = self.in_flight;

                self.events.plunged = true;
                self.hop_hop_active = false;
                self.in_flight = false;
                self.skip_combo = 0;
                self.skip_grace_timer = 0.0;
                self.glide_budget = 0.0;
                self.glide_budget_max = 0.0;
                self.plunge_dive_lock = if hit_skip_limit { 0.45 } else { 0.32 };
                if (hit_skip_limit || returned_from_flight) && hold_up {
                    // Require releasing W/^ before starting a brand-new Hop-Hop sequence
                    self.hop_rearm_required = true;
                }

                let height_term = self.peak_altitude * 0.22 + self.peak_altitude.max(0.0).sqrt() * 0.24;
                let speed_term = impact_vy * 0.082;
                let impact = (0.14 + height_term + speed_term).clamp(0.28, 3.6);
                self.events.impact_intensity = impact;

                if splash_dt >= 0.16 {
                    let spray_scale = (if splash_dt < 0.50 { 0.55 } else { 1.0 }) * droplet_tier_scale;
                    self.splash_impulse = -(0.20 + impact * 0.28).min(0.98);
                    self.splash_radius = 0.012 + impact * 0.011;
                    ocean.push_splash(self.pos[0], self.pos[2], time, -impact);

                    if impact > 0.65 && splash_dt >= 0.42 {
                        self.pending_rebound = Some(PendingRebound {
                            delay: 0.14 + (impact * 0.03).min(0.12),
                            impulse: (0.18 + impact * 0.22).min(0.88),
                            radius: 0.012 + impact * 0.007,
                        });
                    }
                    self.spawn_liquid_spray(self.pos[0], new_water_y, self.pos[2], impact, false, spray_scale);
                    self.last_splash_time = time;
                }

                let retain = (0.36 + impact * 0.16).min(0.86);
                self.vel[1] = (self.vel[1] * retain).min(-2.8);
                self.impact_shake = ((impact - 0.55) * 0.18).clamp(0.0, 0.55);
                self.peak_altitude = 0.0;
            }
        }
        self.was_submerged = now_submerged;

        let horiz_spd = self.vel[0].hypot(self.vel[2]).max(1e-4);
        let target_pitch = self.vel[1].atan2(horiz_spd).clamp(-0.85, 0.85);
        self.pitch += (target_pitch - self.pitch) * (dt * 7.5).min(1.0);

        let charge_tail_boost = if now_submerged && space_held { (self.charge_level - 1.0) * 1.4 } else { 0.0 };
        let swim_freq = if now_submerged { 3.6 + self.speed * 0.56 + charge_tail_boost } else { 1.8 + self.speed * 0.12 };
        self.swim_phase += swim_freq * dt;

        // Expressive camera + panoramic airborne zoom-out
        let alt_above_wave = self.pos[1] - new_water_y;
        let target_air = if now_submerged { 0.0 } else { ((alt_above_wave + 0.15) / 1.4).clamp(0.0, 1.0) };
        let air_rate = if target_air > self.air_cam_blend { 2.6 } else { 2.4 };
        self.air_cam_blend += (target_air - self.air_cam_blend) * (1.0 - (-air_rate * dt).exp());
        let air = self.air_cam_blend;

        self.impact_shake *= (-6.5 * dt).exp();
        let shake_y = (time * 28.0).sin() * self.impact_shake * 0.35;
        let shake_x = (time * 23.0).cos() * self.impact_shake * 0.22;

        let target_turn_lead = turn_input * (1.55 + air * 1.25);
        self.turn_lead += (target_turn_lead - self.turn_lead) * (1.0 - (-4.2 * dt).exp());

        let target_pitch_lead = pitch_input * (if is_submerged { 1.55 } else { 1.2 })
            + if space_held && is_submerged && pitch_input >= -0.15 { 1.6 } else { 0.0 };
        self.pitch_lead += (target_pitch_lead - self.pitch_lead) * (1.0 - (-3.8 * dt).exp());

        let target_cam_roll = -turn_input * (0.08 + air * 0.07);
        self.cam_roll += (target_cam_roll - self.cam_roll) * (1.0 - (-4.5 * dt).exp());

        let speed_ratio = ((self.speed - 4.0) / 10.0).clamp(0.0, 1.0);
        let cam_dist = 5.4 + speed_ratio * 1.8 + air * 5.6;
        let target_fov = 56.0 + speed_ratio * 10.0 + air * 10.5;
        self.cam_fov_deg += (target_fov - self.cam_fov_deg) * (1.0 - (-4.0 * dt).exp());

        let water_cam_y = (self.pos[1] - 0.30 - self.pitch_lead * 0.40).max(min_swim_y + 0.35).min(new_water_y - 0.35);
        // During Water Mirror skipping ("hop-hop"), keep camera smoothly skating just above the wave crests!
        let air_cam_y = (self.pos[1] + 0.65).max(new_water_y + if self.skip_grace_timer > 0.0 { 1.35 } else { 1.05 });
        let desired_cam_y = if self.skip_grace_timer > 0.0 {
            air_cam_y + shake_y
        } else {
            water_cam_y + (air_cam_y - water_cam_y) * air + shake_y
        };

        let side_swing = -self.turn_lead * 0.55 + shake_x;
        let desired_cam_x = self.pos[0] - fwd_x * cam_dist + right_x * side_swing;
        let desired_cam_z = self.pos[2] - fwd_z * cam_dist + right_z * side_swing;

        let cam_lerp = 1.0 - (-4.2 * dt).exp();
        self.cam_pos[0] += (desired_cam_x - self.cam_pos[0]) * cam_lerp;
        self.cam_pos[1] += (desired_cam_y - self.cam_pos[1]) * cam_lerp;
        self.cam_pos[2] += (desired_cam_z - self.cam_pos[2]) * cam_lerp;

        let look_dist = 6.2 + air * 5.0;
        let look_x = self.pos[0] + fwd_x * look_dist + right_x * (self.turn_lead * 0.95);
        let water_look_y = self.pos[1] + 0.75 + self.pitch_lead * 0.95;
        let air_look_y = self.pos[1] + 1.65 + (self.vel[1] * 0.16).clamp(-1.4, 2.0) + self.pitch_lead * 0.65;
        let look_y = water_look_y + (air_look_y - water_look_y) * air;
        let look_z = self.pos[2] + fwd_z * look_dist + right_z * (self.turn_lead * 0.95);

        let tgt_lerp = 1.0 - (-5.4 * dt).exp();
        self.cam_target[0] += (look_x - self.cam_target[0]) * tgt_lerp;
        self.cam_target[1] += (look_y - self.cam_target[1]) * tgt_lerp;
        self.cam_target[2] += (look_z - self.cam_target[2]) * tgt_lerp;

        let (sr, cr) = self.cam_roll.sin_cos();
        self.cam_up = [right_x * sr, cr, right_z * sr];

        // Update ballistic 3D liquid droplets & underwater bubbles (affected subtly by wind in the air!)
        let mut active = 0usize;
        let wind_ax = ocean.wind_vec[0] * 0.45;
        let wind_az = ocean.wind_vec[1] * 0.45;
        for p in &mut self.particles {
            if p.life <= 0.0 { continue; }
            p.life -= dt;
            if p.life <= 0.0 { continue; }
            let damp = (-p.drag * dt).exp();
            p.vx *= damp;
            p.vz *= damp;
            if p.underwater {
                p.vy = p.vy * damp + 1.15 * dt;
                p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                if p.y > new_water_y - 0.04 { p.life = 0.0; continue; }
            } else {
                p.vx += wind_ax * dt;
                p.vz += wind_az * dt;
                p.vy = p.vy * damp - 9.81 * dt;
                p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                if p.y < new_water_y - 0.08 { p.life = 0.0; continue; }
            }
            let lr = p.life / p.max_life;
            let alpha = (lr * 2.4).min(1.0) * ((1.0 - lr) * 10.0 + 0.35).min(1.0);
            let off = active * PARTICLE_STRIDE_FLOATS;
            self.particle_buffer[off] = p.x;
            self.particle_buffer[off + 1] = p.y;
            self.particle_buffer[off + 2] = p.z;
            self.particle_buffer[off + 3] = p.vx;
            self.particle_buffer[off + 4] = p.vy;
            self.particle_buffer[off + 5] = p.vz;
            self.particle_buffer[off + 6] = p.size;
            self.particle_buffer[off + 7] = alpha * if p.underwater { 0.72 } else { 0.96 };
            self.particle_buffer[off + 8] = if p.underwater { 1.0 } else { 0.0 };
            active += 1;
        }
        self.active_particles = active;
    }
}
