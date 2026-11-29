// Zero-Triangle Flying Fish Physics:
// - Lives & swims INSIDE the deep midnight underwater ocean (Image 1!)
// - Dive deeper with S to charge a powerful upward breach into the starry sky
// - Camera ZOOMS OUT smoothly when leaping out of the water + expressive WASD follow/banking
// - Feeds real height-dependent impulses into the GPU 2D Shallow-Water Wave Equation PDE

export class FlyingFishController {
  constructor() {
    // Starts submerged inside the mysterious night ocean!
    this.pos = [0, -2.1, 0];
    this.vel = [0, 0, 8.2];
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;

    this.speed = 8.2;
    this.swimPhase = 0;
    this.wingSpread = 0.14;
    this.wingFlap = 0.018;

    this.wasSubmerged = true;
    this.diveCharge = 0;
    this.peakAltitude = 0;
    this.spacePrev = false;

    // One-frame impulse pushed to GPU 2D Wave Equation PDE
    this.splashImpulse = 0;
    this.splashRadius = 0.025;
    this.pendingRebound = null;

    // Active lacy Rayleigh-Taylor water splash ribbon fans (up to 4 simultaneous!)
    this.activeSplashes = [];

    // Expressive WASD-responsive camera + smooth zoom-out when airborne
    this.camPos = [0, -2.5, -5.8];
    this.camTarget = [0, -1.2, 4.5];
    this.camUp = [0, 1, 0];
    this.camFovDeg = 58.0;
    this.airCamBlend = 0;
    this.turnLead = 0;
    this.pitchLead = 0;
    this.camRoll = 0;

    // Organic liquid splash droplets (above water) + delicate underwater bubbles/plankton
    this.maxParticles = 420;
    this.particles = [];
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        x: 0, y: -100, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1,
        size: 0.08,
        drag: 0.4,
        underwater: false,
        r: 0.65, g: 0.88, b: 0.94
      });
    }
    this.particleCursor = 0;
    this.particleBuffer = new Float32Array(this.maxParticles * 8);
    this.activeParticles = 0;

    this.events = { breached: false, plunged: false };
  }

  spawnParticle(x, y, z, vx, vy, vz, size, maxLife, r, g, b, drag, underwater) {
    const p = this.particles[this.particleCursor % this.maxParticles];
    this.particleCursor++;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.drag = drag;
    p.underwater = underwater;
    p.r = r; p.g = g; p.b = b;
  }

  // Organic ballistic liquid droplet spray (scales directly with fall height, ZERO blocky cones!)
  spawnLiquidSpray(x, z, energy, isBreach) {
    const clamped = Math.max(0.25, Math.min(2.6, energy));
    const count = Math.floor((isBreach ? 28 : 42) + clamped * (isBreach ? 28 : 54));

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.28;
      const radial = (1.4 + Math.random() * 3.0) * (0.60 + clamped * 0.62);
      const up = (2.4 + Math.random() * 5.0) * (0.62 + clamped * 0.72);
      const rOff = 0.20 + Math.random() * (0.25 + clamped * 0.25);
      const tint = 0.68 + Math.random() * 0.28;
      this.spawnParticle(
        x + Math.cos(ang) * rOff,
        0.04 + Math.random() * 0.16,
        z + Math.sin(ang) * rOff,
        Math.cos(ang) * radial + this.vel[0] * (isBreach ? 0.30 : 0.15),
        up,
        Math.sin(ang) * radial + this.vel[2] * (isBreach ? 0.30 : 0.15),
        0.075 + Math.random() * (0.085 + clamped * 0.04),
        0.65 + Math.random() * (0.65 + clamped * 0.35),
        tint * 0.62, tint * 0.86, tint * 0.94,
        0.45,
        false
      );
    }

    // Underwater plunge bubbles trailing down into the dark ocean!
    if (!isBreach) {
      const bubbles = Math.floor(16 + clamped * 22);
      for (let i = 0; i < bubbles; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * (0.45 + clamped * 0.35);
        this.spawnParticle(
          x + Math.cos(ang) * rad,
          -0.15 - Math.random() * 0.6,
          z + Math.sin(ang) * rad,
          (Math.random() - 0.5) * 1.4,
          -1.8 * clamped - Math.random() * 1.5,
          (Math.random() - 0.5) * 1.4,
          0.045 + Math.random() * 0.065,
          1.4 + Math.random() * 1.4,
          0.48, 0.82, 0.94,
          1.4,
          true
        );
      }
    }
  }

  update(dt, time, keys) {
    this.events.breached = false;
    this.events.plunged = false;
    this.splashImpulse = 0;
    this.splashRadius = 0.025;

    const turnInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    const pitchInput = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
    const spaceHeld = keys.space;
    const spaceJustPressed = spaceHeld && !this.spacePrev;
    this.spacePrev = spaceHeld;

    const isSubmerged = this.pos[1] <= 0.0;

    // Responsive, fluid yaw & banking roll
    const turnRate = isSubmerged ? 1.65 : (spaceHeld ? 1.18 : 1.38);
    this.yaw += turnInput * turnRate * dt;

    const targetRoll = -turnInput * (isSubmerged ? 0.44 : 0.62);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 6.5);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    if (isSubmerged) {
      // ================= SWIMMING INSIDE THE MIDNIGHT OCEAN =================
      const diving = keys.back;
      const climbing = keys.forward;
      const targetSpeed = diving ? 10.6 : (climbing ? 12.6 : 8.4);
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3.8);
      this.speed = Math.max(4.8, Math.min(16.8, this.speed));

      // Natural underwater cruising depth is y = -2.2m (truly INSIDE the ocean!)
      if (diving) {
        // S dives deeper down into the dark ocean & builds up jump momentum!
        const targetY = -6.2;
        this.vel[1] += (targetY - this.pos[1]) * 3.2 * dt;
        this.vel[1] *= Math.pow(0.32, dt);
        this.diveCharge = Math.min(1.0, this.diveCharge + dt * 0.75);
      } else if (spaceHeld) {
        // Holding Space underwater surges strongly UP toward the shimmering surface to breach!
        const boost = 1.0 + this.diveCharge * 0.72;
        const surgeVy = (8.5 + this.diveCharge * 6.5);
        this.vel[1] += (surgeVy - this.vel[1]) * Math.min(1, dt * 6.5);
        this.speed = Math.min(20.0, this.speed + (3.2 * boost) * dt);
      } else if (climbing) {
        // W swims gently upward toward the upper water layer (y = -0.85m)
        const targetY = -0.85;
        this.vel[1] += (targetY - this.pos[1]) * 2.8 * dt;
        this.vel[1] *= Math.pow(0.30, dt);
      } else {
        // Serene neutral underwater glide around y = -2.2m
        const targetY = -2.2;
        this.vel[1] += (targetY - this.pos[1]) * 1.9 * dt;
        this.vel[1] *= Math.pow(0.32, dt);
        this.diveCharge = Math.max(0.0, this.diveCharge - dt * 0.25);
      }

      // Immediate breach kick if pressing Space near surface
      if (spaceJustPressed && this.pos[1] > -1.8) {
        const boost = this.diveCharge;
        this.vel[1] = Math.max(this.vel[1], 9.2 + boost * 6.8);
        this.speed = Math.min(21.0, this.speed + 2.5 + boost * 4.5);
      }

      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 5.2);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 5.2);

      // Sleek folded pectoral wings underwater
      this.wingSpread += (0.12 - this.wingSpread) * Math.min(1, dt * 7.0);
      this.wingFlap += (0.016 - this.wingFlap) * Math.min(1, dt * 6.0);

      // Delicate underwater drifting bubbles / bioluminescent micro-specs around the swimming fish
      if (Math.random() < dt * 14) {
        this.spawnParticle(
          this.pos[0] + (Math.random() - 0.5) * 6.0 + fwdX * 3.5,
          Math.min(-0.25, this.pos[1] + (Math.random() - 0.5) * 3.5),
          this.pos[2] + (Math.random() - 0.5) * 6.0 + fwdZ * 3.5,
          (Math.random() - 0.5) * 0.3,
          0.25 + Math.random() * 0.35,
          (Math.random() - 0.5) * 0.3,
          0.032 + Math.random() * 0.035,
          1.8 + Math.random() * 1.4,
          0.42, 0.78, 0.88,
          0.8,
          true
        );
      }
    } else {
      // ================= SOARING & GLIDING OVER THE LIQUID SKY =================
      const gliding = spaceHeld;
      const gravity = gliding ? 3.1 : 10.6;
      this.vel[1] -= gravity * dt;

      if (gliding) {
        const lift = Math.min(2.4, this.speed * 0.16);
        this.vel[1] += lift * dt;
        if (keys.back && this.speed > 6.5) {
          // S flares nose up to stay aloft longer
          this.vel[1] += 2.3 * dt;
          this.speed = Math.max(6.2, this.speed - 1.7 * dt);
        } else if (keys.forward) {
          // W pitches nose down into a graceful dive back toward the ocean
          this.vel[1] -= 3.2 * dt;
          this.speed = Math.min(18.5, this.speed + 2.5 * dt);
        }
        this.vel[1] = Math.max(this.vel[1], -1.8);
        this.speed = Math.max(7.0, this.speed - 0.36 * dt);
      } else if (keys.forward) {
        this.vel[1] -= 2.2 * dt;
        this.speed = Math.min(18.5, this.speed + 1.8 * dt);
      }

      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 3.4);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 3.4);

      const targetSpread = gliding ? 1.0 : 0.65;
      this.wingSpread += (targetSpread - this.wingSpread) * Math.min(1, dt * 6.5);
      this.wingFlap += ((gliding ? 0.048 : 0.025) - this.wingFlap) * Math.min(1, dt * 5.0);
    }

    // Integrate position
    this.pos[0] += this.vel[0] * dt;
    this.pos[1] += this.vel[1] * dt;
    this.pos[2] += this.vel[2] * dt;
    this.pos[1] = Math.max(-7.5, Math.min(18.0, this.pos[1]));

    if (this.pos[1] > 0.0) {
      this.peakAltitude = Math.max(this.peakAltitude, this.pos[1]);
    }

    // Prune expired lacy water splash fans
    for (let i = this.activeSplashes.length - 1; i >= 0; i--) {
      if (time - this.activeSplashes[i].birthTime > this.activeSplashes[i].maxDur) {
        this.activeSplashes.splice(i, 1);
      }
    }

    // Secondary Worthington central rebound pulse in the PDE wave equation
    if (this.pendingRebound) {
      this.pendingRebound.delay -= dt;
      if (this.pendingRebound.delay <= 0) {
        this.splashImpulse = this.pendingRebound.impulse;
        this.splashRadius = this.pendingRebound.radius;
        this.pendingRebound = null;
      }
    }

    // Detect surface crossing (Breach or Height-Dependent Plunge!)
    const nowSubmerged = this.pos[1] <= 0.0;
    if (this.wasSubmerged && !nowSubmerged) {
      this.events.breached = true;
      const boost = this.diveCharge;
      // Add stored diveCharge boost right as the fish breaks the water tension!
      this.vel[1] = Math.max(this.vel[1], 8.8) + boost * 4.5;
      this.speed = Math.min(21.0, this.speed + 1.5 + boost * 3.2);
      this.diveCharge = 0;
      this.peakAltitude = this.pos[1];

      const breachE = Math.min(1.8, 0.5 + Math.abs(this.vel[1]) * 0.08);
      this.splashImpulse = 0.42 + breachE * 0.25;
      this.splashRadius = 0.024 + breachE * 0.012;
      this.activeSplashes.push({ x: this.pos[0], z: this.pos[2], birthTime: time, energy: breachE * 0.85, isPlunge: 0.0, maxDur: 0.95 + breachE * 0.45 });
      if (this.activeSplashes.length > 4) this.activeSplashes.shift();
      this.spawnLiquidSpray(this.pos[0], this.pos[2], breachE, true);
    } else if (!this.wasSubmerged && nowSubmerged) {
      this.events.plunged = true;
      const impactSpeed = Math.abs(this.vel[1]);
      const heightEnergy = Math.sqrt(Math.max(0, this.peakAltitude)) * 0.55;
      const impact = Math.max(0.35, Math.min(2.6, heightEnergy + impactSpeed * 0.10));

      // Inject negative physical pressure crater into the 2D Shallow-Water Wave PDE!
      this.splashImpulse = -Math.min(0.95, 0.35 + impact * 0.30);
      this.splashRadius = 0.022 + impact * 0.018;
      this.activeSplashes.push({ x: this.pos[0], z: this.pos[2], birthTime: time, energy: impact, isPlunge: 1.0, maxDur: 0.95 + impact * 0.52 });
      if (this.activeSplashes.length > 4) this.activeSplashes.shift();
      // Schedule organic Worthington rebound crest ~0.16s later
      if (impact > 0.7) {
        this.pendingRebound = {
          delay: 0.16,
          impulse: Math.min(0.75, 0.25 + impact * 0.22),
          radius: 0.018 + impact * 0.010
        };
      }

      this.spawnLiquidSpray(this.pos[0], this.pos[2], impact, false);
      // Natural underwater plunge momentum carries fish deeper into the night ocean!
      this.vel[1] *= 0.68;
      this.peakAltitude = 0;
    }
    this.wasSubmerged = nowSubmerged;

    // Smooth fish pitch & sinusoidal tail undulation
    const horizSpd = Math.hypot(this.vel[0], this.vel[2]) || 1;
    const targetPitch = Math.max(-0.85, Math.min(0.85, Math.atan2(this.vel[1], horizSpd)));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8.0);

    const swimFreq = nowSubmerged ? (5.2 + this.speed * 0.52) : (2.0 + this.speed * 0.12);
    this.swimPhase += swimFreq * dt;

    // ========================================================================
    // EXPRESSIVE WASD-RESPONSIVE CAMERA + SMOOTH ZOOM OUT WHEN LEAVING WATER!
    // ========================================================================
    const targetAir = nowSubmerged ? 0.0 : Math.min(1.0, Math.max(0.0, (this.pos[1] + 0.15) / 1.4));
    const airRate = targetAir > this.airCamBlend ? 2.6 : 2.4;
    this.airCamBlend += (targetAir - this.airCamBlend) * (1.0 - Math.exp(-airRate * dt));
    const air = this.airCamBlend;

    // Smooth WASD camera lead (looks ahead into A/D turns & responds to W/S pitch!)
    const targetTurnLead = turnInput * (1.55 + air * 1.25);
    this.turnLead += (targetTurnLead - this.turnLead) * (1.0 - Math.exp(-4.2 * dt));

    const targetPitchLead = pitchInput * (isSubmerged ? 1.4 : 1.2) + (spaceHeld && isSubmerged ? 1.8 : 0.0);
    this.pitchLead += (targetPitchLead - this.pitchLead) * (1.0 - Math.exp(-3.8 * dt));

    const targetCamRoll = -turnInput * (0.09 + air * 0.07);
    this.camRoll += (targetCamRoll - this.camRoll) * (1.0 - Math.exp(-4.5 * dt));

    // ZOOM OUT when fish leaps out of the water!
    // Underwater: intimate 5.4m, 58 deg FOV -> Airborne: sweeping panoramic 10.8m, 68 deg FOV!
    const camDist = 5.4 + air * 5.4;
    const targetFov = 58.0 + air * 10.5;
    this.camFovDeg += (targetFov - this.camFovDeg) * (1.0 - Math.exp(-3.2 * dt));

    // Underwater camera stays comfortably INSIDE the ocean slightly behind/below the fish (framing Snell's window above!)
    // Airborne camera pulls back & slightly lower to reveal BOTH the vast sky & the mirrored ocean below!
    const waterCamY = Math.min(-0.35, this.pos[1] - 0.35 - this.pitchLead * 0.35);
    const airCamY = Math.max(0.95, this.pos[1] + 0.65);
    const desiredCamY = waterCamY + (airCamY - waterCamY) * air;

    // Slight lateral orbital swing opposite to turnLead so the camera frames the fish dynamically in turns
    const sideSwing = -this.turnLead * 0.55;
    const desiredCamX = this.pos[0] - fwdX * camDist + rightX * sideSwing;
    const desiredCamZ = this.pos[2] - fwdZ * camDist + rightZ * sideSwing;

    const camLerp = 1.0 - Math.exp(-4.2 * dt);
    this.camPos[0] += (desiredCamX - this.camPos[0]) * camLerp;
    this.camPos[1] += (desiredCamY - this.camPos[1]) * camLerp;
    this.camPos[2] += (desiredCamZ - this.camPos[2]) * camLerp;

    // Look target leads forward into WASD turn & looks gracefully toward the sky/surface
    const lookDist = 6.2 + air * 5.0;
    const lookX = this.pos[0] + fwdX * lookDist + rightX * (this.turnLead * 0.95);
    const waterLookY = this.pos[1] + 1.05 + this.pitchLead * 0.75;
    const airLookY = this.pos[1] + 1.65 + Math.max(-1.4, Math.min(2.0, this.vel[1] * 0.16)) + this.pitchLead * 0.65;
    const lookY = waterLookY + (airLookY - waterLookY) * air;
    const lookZ = this.pos[2] + fwdZ * lookDist + rightZ * (this.turnLead * 0.95);

    const tgtLerp = 1.0 - Math.exp(-5.4 * dt);
    this.camTarget[0] += (lookX - this.camTarget[0]) * tgtLerp;
    this.camTarget[1] += (lookY - this.camTarget[1]) * tgtLerp;
    this.camTarget[2] += (lookZ - this.camTarget[2]) * tgtLerp;

    // Gentle banked camera up vector for fluid WASD feel
    const sR = Math.sin(this.camRoll), cR = Math.cos(this.camRoll);
    this.camUp[0] = rightX * sR;
    this.camUp[1] = cR;
    this.camUp[2] = rightZ * sR;

    // Update particles (above-water liquid droplets & underwater rising bubbles)
    let activeCount = 0;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      if (p.underwater) {
        // Gentle buoyant rise for underwater bubbles/plankton
        p.vy = p.vy * damp + 1.15 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y > -0.05) { p.life = 0; continue; }
      } else {
        // True parabolic gravity for realistic liquid splash droplets
        p.vy = p.vy * damp - 9.8 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y < 0.0) { p.life = 0; continue; }
      }
      const lifeRatio = p.life / p.maxLife;
      const alpha = Math.min(1.0, lifeRatio * 2.4) * Math.min(1.0, (1.0 - lifeRatio) * 8.0 + 0.3);
      const off = activeCount * 8;
      this.particleBuffer[off] = p.x;
      this.particleBuffer[off + 1] = p.y;
      this.particleBuffer[off + 2] = p.z;
      this.particleBuffer[off + 3] = p.size;
      this.particleBuffer[off + 4] = alpha * (p.underwater ? 0.55 : 0.88);
      this.particleBuffer[off + 5] = p.r;
      this.particleBuffer[off + 6] = p.g;
      this.particleBuffer[off + 7] = p.b;
      activeCount++;
    }
    this.activeParticles = activeCount;
  }

  // Returns World-to-Fish-Local 3x3 orthonormal inverse rotation matrix (column-major for GLSL mat3)
  getInvRotMatrix3(out) {
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(-this.pitch), sp = Math.sin(-this.pitch);
    const cr = Math.cos(this.roll), sr = Math.sin(this.roll);

    const r00 = cy * cr + sy * sp * sr;
    const r10 = cp * sr;
    const r20 = -sy * cr + cy * sp * sr;

    const r01 = -cy * sr + sy * sp * cr;
    const r11 = cp * cr;
    const r21 = sy * sr + cy * sp * cr;

    const r02 = sy * cp;
    const r12 = -sp;
    const r22 = cy * cp;

    // Transpose of R in column-major order
    out[0] = r00; out[1] = r01; out[2] = r02;
    out[3] = r10; out[4] = r11; out[5] = r12;
    out[6] = r20; out[7] = r21; out[8] = r22;
    return out;
  }
}
