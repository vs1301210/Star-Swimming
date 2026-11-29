use crate::math::SeededRng;

#[derive(Default, Clone, Copy)]
pub struct InputState {
    pub forward: bool,
    pub back: bool,
    pub left: bool,
    pub right: bool,
    pub space: bool,
    pub shift: bool,
}

#[derive(Default, Clone, Copy)]
pub struct FishEvents {
    pub breached: bool,
    pub plunged: bool,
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
    r: f32, g: f32, b: f32,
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

    was_submerged: bool,
    dive_charge: f32,
    peak_altitude: f32,
    space_prev: bool,

    pub splash_impulse: f32,
    pub splash_radius: f32,
    pending_rebound: Option<PendingRebound>,

    pub splash_events: [f32; 16],
    splash_cursor: usize,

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
        let max_p = 480;
        let particles = vec![
            Particle {
                x: 0.0, y: -100.0, z: 0.0,
                vx: 0.0, vy: 0.0, vz: 0.0,
                life: 0.0, max_life: 1.0,
                size: 0.08, drag: 0.4,
                underwater: false,
                r: 0.65, g: 0.88, b: 0.94,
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
            was_submerged: true,
            dive_charge: 0.0,
            peak_altitude: 0.0,
            space_prev: false,
            splash_impulse: 0.0,
            splash_radius: 0.020,
            pending_rebound: None,
            splash_events: [0.0; 16],
            splash_cursor: 0,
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
            particle_buffer: vec![0.0; max_p * 8],
            active_particles: 0,
            events: FishEvents::default(),
            rng: SeededRng::new(13379),
        }
    }

    fn record_splash_event(&mut self, x: f32, z: f32, time: f32, signed_energy: f32) {
        let base = (self.splash_cursor % 4) * 4;
        self.splash_events[base] = x;
        self.splash_events[base + 1] = z;
        self.splash_events[base + 2] = time;
        self.splash_events[base + 3] = signed_energy;
        self.splash_cursor += 1;
    }

    #[allow(clippy::too_many_arguments)]
    fn spawn_particle(
        &mut self,
        x: f32, y: f32, z: f32,
        vx: f32, vy: f32, vz: f32,
        size: f32, max_life: f32,
        r: f32, g: f32, b: f32,
        drag: f32, underwater: bool,
    ) {
        let len = self.particles.len();
        let p = &mut self.particles[self.particle_cursor % len];
        self.particle_cursor += 1;
        p.x = x; p.y = y; p.z = z;
        p.vx = vx; p.vy = vy; p.vz = vz;
        p.size = size; p.life = max_life; p.max_life = max_life;
        p.drag = drag; p.underwater = underwater;
        p.r = r; p.g = g; p.b = b;
    }

    fn spawn_liquid_spray(&mut self, x: f32, z: f32, energy: f32, is_breach: bool) {
        let clamped = energy.clamp(0.20, 3.6);
        let count = ((if is_breach { 18.0 } else { 22.0 }) + clamped * (if is_breach { 26.0 } else { 58.0 })) as usize;
        let vx_base = self.vel[0] * if is_breach { 0.30 } else { 0.14 };
        let vz_base = self.vel[2] * if is_breach { 0.30 } else { 0.14 };

        for i in 0..count {
            let r1 = self.rng.next_f32();
            let r2 = self.rng.next_f32();
            let r3 = self.rng.next_f32();
            let r4 = self.rng.next_f32();
            let r5 = self.rng.next_f32();
            let r6 = self.rng.next_f32();
            let r7 = self.rng.next_f32();

            let ang = (i as f32 / count as f32) * std::f32::consts::TAU + (r1 - 0.5) * 0.30;
            let radial = (1.1 + r2 * 2.8) * (0.45 + clamped * 0.68);
            let up = (1.8 + r3 * 4.4) * (0.48 + clamped * 0.78);
            let r_off = 0.14 + r4 * (0.20 + clamped * 0.28);
            let tint = 0.68 + r5 * 0.28;
            self.spawn_particle(
                x + ang.cos() * r_off,
                0.04 + r6 * 0.16,
                z + ang.sin() * r_off,
                ang.cos() * radial + vx_base,
                up,
                ang.sin() * radial + vz_base,
                0.065 + r7 * (0.070 + clamped * 0.038),
                0.55 + r1 * (0.55 + clamped * 0.36),
                tint * 0.62, tint * 0.86, tint * 0.94,
                0.44,
                false,
            );
        }

        if !is_breach {
            let bubbles = (12.0 + clamped * 28.0) as usize;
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
                    -0.12 - r1 * (0.45 + clamped * 0.45),
                    z + ang.sin() * rad,
                    (r2 - 0.5) * (1.0 + clamped * 0.5),
                    -1.6 * clamped - r3 * (1.2 + clamped * 0.6),
                    (r4 - 0.5) * (1.0 + clamped * 0.5),
                    0.040 + r5 * (0.055 + clamped * 0.015),
                    1.3 + r6 * (1.2 + clamped * 0.45),
                    0.48, 0.82, 0.94,
                    1.35,
                    true,
                );
            }
        }
    }

    pub fn count_active_splashes(&self, now_t: f32) -> i32 {
        let mut n = 0;
        for i in 0..4 {
            let energy = self.splash_events[i * 4 + 3].abs();
            if energy < 0.05 { continue; }
            let age = now_t - self.splash_events[i * 4 + 2];
            if (0.0..=5.5).contains(&age) {
                n += 1;
            }
        }
        n
    }

    pub fn update(&mut self, dt: f32, time: f32, keys: InputState) {
        self.events.breached = false;
        self.events.plunged = false;
        self.splash_impulse = 0.0;
        self.splash_radius = 0.018;

        let turn_input = (if keys.left { 1.0 } else { 0.0 }) - (if keys.right { 1.0 } else { 0.0 });
        let pitch_input = (if keys.forward { 1.0 } else { 0.0 }) - (if keys.back { 1.0 } else { 0.0 });
        let space_held = keys.space;
        let shift_held = keys.shift;
        let space_just_pressed = space_held && !self.space_prev;
        self.space_prev = space_held;

        let is_submerged = self.pos[1] <= 0.0;
        let turn_rate = if is_submerged {
            if shift_held { 1.55 } else { 1.25 }
        } else if space_held {
            1.15
        } else {
            1.32
        };
        self.yaw += turn_input * turn_rate * dt;

        let target_roll = -turn_input * if is_submerged { 0.38 } else { 0.58 };
        self.roll += (target_roll - self.roll) * (dt * 6.0).min(1.0);

        let (fwd_x, fwd_z) = (self.yaw.sin(), self.yaw.cos());
        let (right_x, right_z) = (self.yaw.cos(), -self.yaw.sin());

        if is_submerged {
            let base_speed: f32 = if shift_held { 13.8 } else { 3.6 };
            let target_speed = if space_held {
                base_speed.max(if shift_held { 15.8 } else { 8.2 })
            } else {
                base_speed
            };
            self.speed += (target_speed - self.speed) * (dt * if shift_held { 5.6 } else { 4.2 }).min(1.0);
            self.speed = self.speed.clamp(2.8, 18.0);

            let vert_speed = if shift_held { 7.6 } else { 3.2 };

            if space_held {
                let boost = 1.0 + self.dive_charge * 0.72 + if shift_held { 0.45 } else { 0.0 };
                let surge_vy = 8.4 + self.dive_charge * 6.2 + if shift_held { 3.4 } else { 0.0 };
                self.vel[1] += (surge_vy - self.vel[1]) * (dt * 6.2).min(1.0);
                self.speed = (self.speed + 2.6 * boost * dt).min(18.5);
            } else if keys.back {
                self.vel[1] += (-vert_speed - self.vel[1]) * (dt * 5.2).min(1.0);
                self.dive_charge = (self.dive_charge + dt * if shift_held { 0.90 } else { 0.55 }).min(1.0);
            } else if keys.forward {
                let near_surf_cap = if self.pos[1] > -0.65 && !shift_held { 0.35 } else { 1.0 };
                self.vel[1] += (vert_speed * near_surf_cap - self.vel[1]) * (dt * 5.2).min(1.0);
            } else {
                self.vel[1] *= 0.14f32.powf(dt);
                self.dive_charge = (self.dive_charge - dt * 0.18).max(0.0);
            }

            if space_just_pressed && self.pos[1] > -2.4 {
                let boost = self.dive_charge + if shift_held { 0.45 } else { 0.0 };
                self.vel[1] = self.vel[1].max(9.0 + boost * 6.2);
                self.speed = (self.speed + 2.2 + boost * 3.8).min(19.0);
            }

            let l = (dt * 5.5).min(1.0);
            self.vel[0] += (fwd_x * self.speed - self.vel[0]) * l;
            self.vel[2] += (fwd_z * self.speed - self.vel[2]) * l;

            self.wing_spread += (0.12 - self.wing_spread) * (dt * 7.0).min(1.0);
            self.wing_flap += (0.016 - self.wing_flap) * (dt * 6.0).min(1.0);

            if shift_held && self.rng.next_f32() < dt * 36.0 {
                let (r1, r2, r3, r4, r5, r6, r7, r8) = (
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                );
                self.spawn_particle(
                    self.pos[0] - fwd_x * 1.15 + (r1 - 0.5) * 0.35,
                    (self.pos[1] + (r2 - 0.5) * 0.25).min(-0.15),
                    self.pos[2] - fwd_z * 1.15 + (r3 - 0.5) * 0.35,
                    -fwd_x * 1.6 + (r4 - 0.5) * 0.6,
                    0.35 + r5 * 0.45,
                    -fwd_z * 1.6 + (r6 - 0.5) * 0.6,
                    0.038 + r7 * 0.042,
                    1.1 + r8 * 0.8,
                    0.55, 0.88, 0.96, 1.1, true,
                );
            } else if self.rng.next_f32() < dt * 8.0 {
                let (r1, r2, r3, r4, r5, r6, r7, r8) = (
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                    self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(), self.rng.next_f32(),
                );
                self.spawn_particle(
                    self.pos[0] + (r1 - 0.5) * 6.5 + fwd_x * 3.5,
                    (self.pos[1] + (r2 - 0.5) * 3.8).min(-0.25),
                    self.pos[2] + (r3 - 0.5) * 6.5 + fwd_z * 3.5,
                    (r4 - 0.5) * 0.25,
                    0.20 + r5 * 0.30,
                    (r6 - 0.5) * 0.25,
                    0.032 + r7 * 0.035,
                    1.8 + r8 * 1.4,
                    0.42, 0.78, 0.88, 0.8, true,
                );
            }
        } else {
            let gliding = space_held;
            let gravity = if gliding { 2.85 } else { 10.6 };
            self.vel[1] -= gravity * dt;

            if gliding {
                let lift = (self.speed * 0.20).min(2.45);
                self.vel[1] += lift * dt;
                if keys.back && self.speed > 4.2 {
                    self.vel[1] += 2.2 * dt;
                    self.speed = (self.speed - 1.2 * dt).max(4.0);
                } else if keys.forward {
                    self.vel[1] -= 3.4 * dt;
                    self.speed = (self.speed + 2.8 * dt).min(18.5);
                }
                if shift_held {
                    self.speed = (self.speed + 5.2 * dt).min(18.0);
                }
                self.vel[1] = self.vel[1].max(-1.85);
                self.speed = (self.speed - 0.28 * dt).max(4.6);
            } else {
                if keys.forward {
                    self.vel[1] -= 2.4 * dt;
                    self.speed = (self.speed + 2.0 * dt).min(18.5);
                }
                if shift_held {
                    self.speed = (self.speed + 4.5 * dt).min(18.0);
                }
            }

            let l = (dt * 3.2).min(1.0);
            self.vel[0] += (fwd_x * self.speed - self.vel[0]) * l;
            self.vel[2] += (fwd_z * self.speed - self.vel[2]) * l;

            let target_spread = if gliding { 1.0 } else { 0.68 };
            self.wing_spread += (target_spread - self.wing_spread) * (dt * 6.5).min(1.0);
            self.wing_flap += ((if gliding { 0.048 } else { 0.025 }) - self.wing_flap) * (dt * 5.0).min(1.0);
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
        self.pos[1] = self.pos[1].min(19.5);

        if self.pos[1] > 0.0 {
            self.peak_altitude = self.peak_altitude.max(self.pos[1]);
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

        let now_submerged = self.pos[1] <= 0.0;
        if self.was_submerged && !now_submerged {
            self.events.breached = true;
            let boost = self.dive_charge + if shift_held { 0.35 } else { 0.0 };
            self.vel[1] = self.vel[1].max(8.6) + boost * 4.8;
            self.speed = (self.speed.max(6.8) + 1.2 + boost * 2.5).min(17.5);
            self.dive_charge = 0.0;
            self.peak_altitude = self.pos[1];

            let breach_e = (0.45 + self.vel[1].abs() * 0.085).min(1.9);
            self.events.impact_intensity = breach_e;
            self.splash_impulse = 0.38 + breach_e * 0.22;
            self.splash_radius = 0.015 + breach_e * 0.008;
            self.record_splash_event(self.pos[0], self.pos[2], time, breach_e);
            self.spawn_liquid_spray(self.pos[0], self.pos[2], breach_e, true);
        } else if !self.was_submerged && now_submerged {
            self.events.plunged = true;
            let impact_speed = self.vel[1].abs();
            let height_term = self.peak_altitude * 0.22 + self.peak_altitude.max(0.0).sqrt() * 0.24;
            let speed_term = impact_speed * 0.082;
            let impact = (0.12 + height_term + speed_term).clamp(0.24, 3.6);
            self.events.impact_intensity = impact;

            self.splash_impulse = -(0.20 + impact * 0.28).min(0.98);
            self.splash_radius = 0.012 + impact * 0.011;
            self.record_splash_event(self.pos[0], self.pos[2], time, -impact);

            if impact > 0.65 {
                self.pending_rebound = Some(PendingRebound {
                    delay: 0.14 + (impact * 0.03).min(0.12),
                    impulse: (0.18 + impact * 0.22).min(0.88),
                    radius: 0.012 + impact * 0.007,
                });
            }
            self.spawn_liquid_spray(self.pos[0], self.pos[2], impact, false);

            let retain = (0.36 + impact * 0.16).min(0.86);
            self.vel[1] *= retain;
            self.impact_shake = ((impact - 0.55) * 0.18).clamp(0.0, 0.55);
            self.peak_altitude = 0.0;
        }
        self.was_submerged = now_submerged;

        let horiz_spd = self.vel[0].hypot(self.vel[2]).max(1e-4);
        let target_pitch = self.vel[1].atan2(horiz_spd).clamp(-0.85, 0.85);
        self.pitch += (target_pitch - self.pitch) * (dt * 7.5).min(1.0);

        let swim_freq = if now_submerged { 3.6 + self.speed * 0.56 } else { 1.8 + self.speed * 0.12 };
        self.swim_phase += swim_freq * dt;

        // Expressive WASD camera + panoramic airborne zoom-out
        let target_air = if now_submerged { 0.0 } else { ((self.pos[1] + 0.15) / 1.4).clamp(0.0, 1.0) };
        let air_rate = if target_air > self.air_cam_blend { 2.6 } else { 2.4 };
        self.air_cam_blend += (target_air - self.air_cam_blend) * (1.0 - (-air_rate * dt).exp());
        let air = self.air_cam_blend;

        self.impact_shake *= (-6.5 * dt).exp();
        let shake_y = (time * 28.0).sin() * self.impact_shake * 0.35;
        let shake_x = (time * 23.0).cos() * self.impact_shake * 0.22;

        let target_turn_lead = turn_input * (1.55 + air * 1.25);
        self.turn_lead += (target_turn_lead - self.turn_lead) * (1.0 - (-4.2 * dt).exp());

        let target_pitch_lead = pitch_input * (if is_submerged { 1.55 } else { 1.2 })
            + if space_held && is_submerged { 1.8 } else { 0.0 };
        self.pitch_lead += (target_pitch_lead - self.pitch_lead) * (1.0 - (-3.8 * dt).exp());

        let target_cam_roll = -turn_input * (0.08 + air * 0.07);
        self.cam_roll += (target_cam_roll - self.cam_roll) * (1.0 - (-4.5 * dt).exp());

        let speed_ratio = ((self.speed - 4.0) / 10.0).clamp(0.0, 1.0);
        let cam_dist = 5.4 + speed_ratio * 1.8 + air * 5.6;
        let target_fov = 56.0 + speed_ratio * 10.0 + air * 10.5;
        self.cam_fov_deg += (target_fov - self.cam_fov_deg) * (1.0 - (-4.0 * dt).exp());

        let water_cam_y = (self.pos[1] - 0.30 - self.pitch_lead * 0.40).max(min_swim_y + 0.35).min(-0.35);
        let air_cam_y = (self.pos[1] + 0.65).max(0.95);
        let desired_cam_y = water_cam_y + (air_cam_y - water_cam_y) * air + shake_y;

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

        let mut active = 0usize;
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
                if p.y > -0.05 { p.life = 0.0; continue; }
            } else {
                p.vy = p.vy * damp - 9.8 * dt;
                p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
                if p.y < 0.0 { p.life = 0.0; continue; }
            }
            let lr = p.life / p.max_life;
            let alpha = (lr * 2.4).min(1.0) * ((1.0 - lr) * 8.0 + 0.3).min(1.0);
            let off = active * 8;
            self.particle_buffer[off] = p.x;
            self.particle_buffer[off + 1] = p.y;
            self.particle_buffer[off + 2] = p.z;
            self.particle_buffer[off + 3] = p.size;
            self.particle_buffer[off + 4] = alpha * if p.underwater { 0.55 } else { 0.88 };
            self.particle_buffer[off + 5] = p.r;
            self.particle_buffer[off + 6] = p.g;
            self.particle_buffer[off + 7] = p.b;
            active += 1;
        }
        self.active_particles = active;
    }
}
