use gilrs::{Axis, Button, EventType, Gilrs};

/// Clean, low-latency gamepad reader focused exclusively on:
/// - Directional movement (Left Analog Stick with circular deadzone + smooth precision curve, AND D-Pad)
/// - Right Trigger (RT / R2) analog jump & glide
/// - Left Trigger (LT / L2) analog sprint
pub struct GamepadReader {
    gilrs: Option<Gilrs>,
    pub connected: bool,
    pub active_name: String,
    pub turn: f32,         // [-1.0 right .. +1.0 left]
    pub pitch: f32,        // [-1.0 down/dive .. +1.0 up/climb]
    pub rt_trigger: f32,   // [0.0 .. 1.0] Right Trigger analog value (jump/glide)
    pub lt_trigger: f32,   // [0.0 .. 1.0] Left Trigger analog value (sprint)
}

impl GamepadReader {
    pub fn new() -> Self {
        let mut reader = Self {
            gilrs: None,
            connected: false,
            active_name: String::new(),
            turn: 0.0,
            pitch: 0.0,
            rt_trigger: 0.0,
            lt_trigger: 0.0,
        };
        match Gilrs::new() {
            Ok(g) => {
                for (_id, pad) in g.gamepads() {
                    if pad.is_connected() {
                        reader.connected = true;
                        reader.active_name = pad.name().to_string();
                        println!("[Controle] Conectado: {}", reader.active_name);
                        break;
                    }
                }
                reader.gilrs = Some(g);
            }
            Err(e) => {
                eprintln!("[Controle] Aviso ao inicializar gilrs: {e}");
            }
        }
        reader
    }

    /// Apply circular radial deadzone + smooth precision response curve
    /// (tiny stick tilts give surgical angular control; full tilts give agile turns)
    fn shape_stick(raw_x: f32, raw_y: f32) -> (f32, f32) {
        const DEADZONE: f32 = 0.10;
        const OUTER: f32 = 0.96;
        let mag = raw_x.hypot(raw_y);
        if mag <= DEADZONE {
            return (0.0, 0.0);
        }
        let norm_mag = ((mag - DEADZONE) / (OUTER - DEADZONE)).clamp(0.0, 1.0);
        // Smooth hybrid precision curve: linear feel near center + quadratic ramp for fine aiming
        let curved = 0.42 * norm_mag + 0.58 * norm_mag * norm_mag;
        let scale = curved / mag;
        (raw_x * scale, raw_y * scale)
    }

    pub fn poll(&mut self) {
        let Some(g) = &mut self.gilrs else {
            return;
        };

        while let Some(ev) = g.next_event() {
            match ev.event {
                EventType::Connected => {
                    let name = g.gamepad(ev.id).name().to_string();
                    println!("[Controle] Conectado: {name}");
                }
                EventType::Disconnected => {
                    println!("[Controle] Desconectado");
                }
                _ => {}
            }
        }

        let mut any_connected = false;
        let mut best_name = String::new();
        let mut out_turn = 0.0f32;
        let mut out_pitch = 0.0f32;
        let mut out_rt = 0.0f32;
        let mut out_lt = 0.0f32;

        for (_id, pad) in g.gamepads() {
            if !pad.is_connected() {
                continue;
            }
            if !any_connected {
                any_connected = true;
                best_name = pad.name().to_string();
            }

            // 1) Left Analog Stick (360-degree high-precision movement)
            let raw_x = pad.value(Axis::LeftStickX);
            let raw_y = pad.value(Axis::LeftStickY);
            let (sx, sy) = Self::shape_stick(raw_x, raw_y);

            // 2) D-Pad (also supported as directional input, seamlessly blended!)
            let dpad_x: f32 = (if pad.is_pressed(Button::DPadRight) { 1.0 } else { 0.0 })
                - (if pad.is_pressed(Button::DPadLeft) { 1.0 } else { 0.0 });
            let dpad_y: f32 = (if pad.is_pressed(Button::DPadUp) { 1.0 } else { 0.0 })
                - (if pad.is_pressed(Button::DPadDown) { 1.0 } else { 0.0 });
            let (dx, dy) = if dpad_x != 0.0 && dpad_y != 0.0 {
                // Normalize diagonal D-Pad so 45-deg movement matches cardinal speed
                (dpad_x * 0.70710678, dpad_y * 0.70710678)
            } else {
                (dpad_x, dpad_y)
            };

            // Pick whichever directional input (Left Stick or D-Pad) is stronger
            let (final_x, final_y) = if sx.hypot(sy) >= dx.hypot(dy) {
                (sx, sy)
            } else {
                (dx, dy)
            };

            // Fish turn convention: +1 = turn left, -1 = turn right
            let pad_turn = -final_x;
            let pad_pitch = final_y;
            if pad_turn.abs() > out_turn.abs() {
                out_turn = pad_turn;
            }
            if pad_pitch.abs() > out_pitch.abs() {
                out_pitch = pad_pitch;
            }

            // 3) Right Trigger (RT / R2) — Jump & Glide
            let rt_btn = pad
                .button_data(Button::RightTrigger2)
                .map(|d| d.value())
                .unwrap_or_else(|| if pad.is_pressed(Button::RightTrigger2) { 1.0 } else { 0.0 });
            let rt_axis_raw = pad.value(Axis::RightZ);
            let rt_axis = if rt_axis_raw > 0.0 { rt_axis_raw } else { 0.0 };
            let raw_rt = rt_btn.max(rt_axis).clamp(0.0, 1.0);
            let rt_shaped = ((raw_rt - 0.08) / 0.88).clamp(0.0, 1.0);
            if rt_shaped > out_rt {
                out_rt = rt_shaped;
            }

            // 4) Left Trigger (LT / L2) — Analog Sprint
            let lt_btn = pad
                .button_data(Button::LeftTrigger2)
                .map(|d| d.value())
                .unwrap_or_else(|| if pad.is_pressed(Button::LeftTrigger2) { 1.0 } else { 0.0 });
            let lt_axis_raw = pad.value(Axis::LeftZ);
            let lt_axis = if lt_axis_raw > 0.0 { lt_axis_raw } else { 0.0 };
            let raw_lt = lt_btn.max(lt_axis).clamp(0.0, 1.0);
            let lt_shaped = ((raw_lt - 0.08) / 0.88).clamp(0.0, 1.0);
            if lt_shaped > out_lt {
                out_lt = lt_shaped;
            }
        }

        self.connected = any_connected;
        self.active_name = best_name;
        self.turn = out_turn;
        self.pitch = out_pitch;
        self.rt_trigger = out_rt;
        self.lt_trigger = out_lt;
    }
}
