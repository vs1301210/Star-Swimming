// Flying Fish Controller v11:
// - 100% Manual Underwater Depth Control (neutral buoyancy — NEVER auto-surfaces when keys are released!)
// - Calm Contemplative Base Speed + Dedicated SHIFT Speed Boost!
// - Deep Ocean Seabed Awareness (-26m trenches vs -11.5m sandy oasis shoals)
// - True Height-Based Impact Physics (low skim vs high-altitude plunge)

function seabedHeightJS(x, z) {
  const m1 = Math.sin(x * 0.052 + 0.4) * Math.cos(z * 0.048 - 0.3);
  const m2 = Math.sin(x * 0.030 - z * 0.034 + 1.7) * 0.65;
  const m3 = Math.cos(x * 0.090 + z * 0.075 - 0.8) * 0.22;
  const ridge = m1 * 0.52 + m2 * 0.40 + m3 * 0.18;
  const t = Math.max(0, Math.min(1, ((ridge * 0.5 + 0.5) - 0.08) / (0.72 - 0.08)));
  const oasis = t * t * (3 - 2 * t);
  const ripple = Math.sin(x * 0.42 + Math.sin(z * 0.26) * 1.5) * 0.22 * (0.35 + 0.65 * oasis);
  return -26.0 + (-11.5 - -26.0) * oasis + ripple;
}

export class FlyingFishController {
  constructor() {
    this.pos = [0, -3.6, 0];
    this.vel = [0, 0, 4.2];
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;

    this.speed = 4.2;
    this.swimPhase = 0;
    this.wingSpread = 0.14;
    this.wingFlap = 0.018;

    this.wasSubmerged = true;
    this.diveCharge = 0;
    this.peakAltitude = 0;
    this.spacePrev = false;

    this.splashImpulse = 0;
    this.splashRadius = 0.020;
    this.pendingRebound = null;

    this.splashEvents = new Float32Array(4 * 4);
    this.splashCursor = 0;

    this.camPos = [0, -4.0, -5.8];
    this.camTarget = [0, -3.0, 4.5];
    this.camUp = [0, 1, 0];
    this.camFovDeg = 58.0;
    this.airCamBlend = 0;
    this.turnLead = 0;
    this.pitchLead = 0;
    this.camRoll = 0;
    this.impactShake = 0;

    this.maxParticles = 480;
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

    this.events = { breached: false, plunged: false, impactIntensity: 1.0 };
  }

  recordSplashEvent(x, z, time, signedEnergy) {
    const base = (this.splashCursor % 4) * 4;
    this.splashEvents[base] = x;
    this.splashEvents[base + 1] = z;
    this.splashEvents[base + 2] = time;
    this.splashEvents[base + 3] = signedEnergy;
    this.splashCursor++;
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

  spawnLiquidSpray(x, z, energy, isBreach) {
    const clamped = Math.max(0.20, Math.min(3.6, energy));
    const count = Math.floor((isBreach ? 18 : 22) + clamped * (isBreach ? 26 : 58));

    for (let i = 0; i < count; i++) {
      const ang = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.30;
      const radial = (1.1 + Math.random() * 2.8) * (0.45 + clamped * 0.68);
      const up = (1.8 + Math.random() * 4.4) * (0.48 + clamped * 0.78);
      const rOff = 0.14 + Math.random() * (0.20 + clamped * 0.28);
      const tint = 0.68 + Math.random() * 0.28;
      this.spawnParticle(
        x + Math.cos(ang) * rOff,
        0.04 + Math.random() * 0.16,
        z + Math.sin(ang) * rOff,
        Math.cos(ang) * radial + this.vel[0] * (isBreach ? 0.30 : 0.14),
        up,
        Math.sin(ang) * radial + this.vel[2] * (isBreach ? 0.30 : 0.14),
        0.065 + Math.random() * (0.070 + clamped * 0.038),
        0.55 + Math.random() * (0.55 + clamped * 0.36),
        tint * 0.62, tint * 0.86, tint * 0.94,
        0.44,
        false
      );
    }

    if (!isBreach) {
      const bubbles = Math.floor(12 + clamped * 28);
      for (let i = 0; i < bubbles; i++) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.random() * (0.35 + clamped * 0.42);
        this.spawnParticle(
          x + Math.cos(ang) * rad,
          -0.12 - Math.random() * (0.45 + clamped * 0.45),
          z + Math.sin(ang) * rad,
          (Math.random() - 0.5) * (1.0 + clamped * 0.5),
          -1.6 * clamped - Math.random() * (1.2 + clamped * 0.6),
          (Math.random() - 0.5) * (1.0 + clamped * 0.5),
          0.040 + Math.random() * (0.055 + clamped * 0.015),
          1.3 + Math.random() * (1.2 + clamped * 0.45),
          0.48, 0.82, 0.94,
          1.35,
          true
        );
      }
    }
  }

  update(dt, time, keys, opts = null) {
    this.events.breached = false;
    this.events.plunged = false;
    this.splashImpulse = 0;
    this.splashRadius = 0.018;

    const diveMode = opts?.diveMode || "full"; // "surface" (v1.0) | "dip" (v2.0) | "full" (v3.0+)
    const allowBoost = opts?.allowBoost !== false;
    const airSkyCam = opts?.airSkyCam !== false;

    const turnInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    const pitchInput = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
    const spaceHeld = keys.space;
    const shiftHeld = allowBoost && keys.shift;
    const spaceJustPressed = spaceHeld && !this.spacePrev;
    this.spacePrev = spaceHeld;

    const isSubmerged = diveMode === "surface" ? (this.pos[1] <= 0.14) : (this.pos[1] <= 0.0);

    const turnRate = isSubmerged ? (shiftHeld ? 1.55 : 1.25) : (spaceHeld ? 1.15 : 1.32);
    this.yaw += turnInput * turnRate * dt;

    const targetRoll = -turnInput * (isSubmerged ? 0.38 : 0.58);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 6.0);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);

    if (isSubmerged) {
      // ================= UNDERWATER / SURFACE SKIM PHYSICS BY VERSION =================
      const baseSpeed = diveMode === "surface" ? 6.2 : (shiftHeld ? 13.8 : 3.6);
      const targetSpeed = spaceHeld ? Math.max(baseSpeed, shiftHeld ? 15.8 : 8.6) : baseSpeed;
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * (shiftHeld ? 5.6 : 4.2));
      this.speed = Math.max(2.8, Math.min(18.0, this.speed));

      const vertSpeed = shiftHeld ? 7.6 : 3.2;

      if (diveMode === "surface") {
        // v1.0 original MilkDrop prototype: strictly on the starry surface, NO underwater world!
        if (spaceHeld || spaceJustPressed) {
          this.vel[1] = Math.max(this.vel[1], 7.8);
          this.pos[1] = Math.max(this.pos[1], 0.16);
          this.speed = Math.min(13.5, Math.max(this.speed, 7.6));
        } else {
          const targetSurfY = 0.04;
          this.vel[1] += ((targetSurfY - this.pos[1]) * 4.5 - this.vel[1]) * Math.min(1, dt * 6.5);
          this.diveCharge = 0;
        }
      } else if (diveMode === "dip") {
        // v2.0: shallow surface dip on S to charge higher jump boost, auto-buoys back toward surface
        if (spaceHeld) {
          const boost = 1.0 + this.diveCharge * 0.72;
          const surgeVy = 8.4 + this.diveCharge * 6.2;
          this.vel[1] += (surgeVy - this.vel[1]) * Math.min(1, dt * 6.2);
          this.speed = Math.min(15.5, this.speed + (2.6 * boost) * dt);
        } else if (keys.back) {
          const dipTargetY = -2.6;
          const dipVy = this.pos[1] > dipTargetY ? -3.0 : (dipTargetY - this.pos[1]) * 2.5;
          this.vel[1] += (dipVy - this.vel[1]) * Math.min(1, dt * 5.2);
          this.diveCharge = Math.min(1.0, this.diveCharge + dt * 0.65);
        } else {
          // Gentle buoyancy back to shallow skim (-0.42m)
          const buoyVy = (-0.42 - this.pos[1]) * 2.1;
          this.vel[1] += (buoyVy - this.vel[1]) * Math.min(1, dt * 4.0);
          this.diveCharge = Math.max(0.0, this.diveCharge - dt * 0.25);
        }
      } else if (spaceHeld) {
        const boost = 1.0 + this.diveCharge * 0.72 + (shiftHeld ? 0.45 : 0.0);
        const surgeVy = (8.4 + this.diveCharge * 6.2 + (shiftHeld ? 3.4 : 0.0));
        this.vel[1] += (surgeVy - this.vel[1]) * Math.min(1, dt * 6.2);
        this.speed = Math.min(18.5, this.speed + (2.6 * boost) * dt);
      } else if (keys.back) {
        this.vel[1] += (-vertSpeed - this.vel[1]) * Math.min(1, dt * 5.2);
        this.diveCharge = Math.min(1.0, this.diveCharge + dt * (shiftHeld ? 0.90 : 0.55));
      } else if (keys.forward) {
        const nearSurfCap = (this.pos[1] > -0.65 && !shiftHeld) ? 0.35 : 1.0;
        this.vel[1] += (vertSpeed * nearSurfCap - this.vel[1]) * Math.min(1, dt * 5.2);
      } else {
        this.vel[1] *= Math.pow(0.14, dt);
        this.diveCharge = Math.max(0.0, this.diveCharge - dt * 0.18);
      }

      if (diveMode !== "surface" && spaceJustPressed && this.pos[1] > -2.8) {
        const boost = this.diveCharge + (shiftHeld ? 0.45 : 0.0);
        this.vel[1] = Math.max(this.vel[1], 9.0 + boost * 6.2);
        this.speed = Math.min(19.0, this.speed + 2.2 + boost * 3.8);
      }

      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 5.5);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 5.5);

      this.wingSpread += (0.12 - this.wingSpread) * Math.min(1, dt * 7.0);
      this.wingFlap += (0.016 - this.wingFlap) * Math.min(1, dt * 6.0);

      // Visible hydrodynamic bubble stream trailing from tail when SHIFT boost is active!
      if (shiftHeld && Math.random() < dt * 36) {
        this.spawnParticle(
          this.pos[0] - fwdX * 1.15 + (Math.random() - 0.5) * 0.35,
          Math.min(-0.15, this.pos[1] + (Math.random() - 0.5) * 0.25),
          this.pos[2] - fwdZ * 1.15 + (Math.random() - 0.5) * 0.35,
          -fwdX * 1.6 + (Math.random() - 0.5) * 0.6,
          0.35 + Math.random() * 0.45,
          -fwdZ * 1.6 + (Math.random() - 0.5) * 0.6,
          0.038 + Math.random() * 0.042,
          1.1 + Math.random() * 0.8,
          0.55, 0.88, 0.96,
          1.1,
          true
        );
      } else if (Math.random() < dt * 8) {
        this.spawnParticle(
          this.pos[0] + (Math.random() - 0.5) * 6.5 + fwdX * 3.5,
          Math.min(-0.25, this.pos[1] + (Math.random() - 0.5) * 3.8),
          this.pos[2] + (Math.random() - 0.5) * 6.5 + fwdZ * 3.5,
          (Math.random() - 0.5) * 0.25,
          0.20 + Math.random() * 0.30,
          (Math.random() - 0.5) * 0.25,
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
      const gravity = gliding ? 2.85 : 10.6;
      this.vel[1] -= gravity * dt;

      if (gliding) {
        const lift = Math.min(2.45, this.speed * 0.20);
        this.vel[1] += lift * dt;
        if (keys.back && this.speed > 4.2) {
          this.vel[1] += 2.2 * dt;
          this.speed = Math.max(4.0, this.speed - 1.2 * dt);
        } else if (keys.forward) {
          this.vel[1] -= 3.4 * dt;
          this.speed = Math.min(18.5, this.speed + 2.8 * dt);
        }
        if (shiftHeld) {
          this.speed = Math.min(18.0, this.speed + 5.2 * dt);
        }
        this.vel[1] = Math.max(this.vel[1], -1.85);
        this.speed = Math.max(4.6, this.speed - 0.28 * dt);
      } else {
        if (keys.forward) {
          this.vel[1] -= 2.4 * dt;
          this.speed = Math.min(18.5, this.speed + 2.0 * dt);
        }
        if (shiftHeld) {
          this.speed = Math.min(18.0, this.speed + 4.5 * dt);
        }
      }

      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 3.2);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 3.2);

      const targetSpread = gliding ? 1.0 : 0.68;
      this.wingSpread += (targetSpread - this.wingSpread) * Math.min(1, dt * 6.5);
      this.wingFlap += ((gliding ? 0.048 : 0.025) - this.wingFlap) * Math.min(1, dt * 5.0);
    }

    // Integrate position & smoothly respect deep seabed / sandy oasis mounds
    this.pos[0] += this.vel[0] * dt;
    this.pos[1] += this.vel[1] * dt;
    this.pos[2] += this.vel[2] * dt;

    const floorY = seabedHeightJS(this.pos[0], this.pos[2]);
    let minSwimY = Math.max(-24.0, floorY + 1.15);
    if (diveMode === "surface") minSwimY = -0.18;
    else if (diveMode === "dip") minSwimY = -2.85;
    if (this.pos[1] < minSwimY) {
      this.pos[1] = minSwimY;
      if (this.vel[1] < 0) this.vel[1] *= 0.20;
    }
    this.pos[1] = Math.min(19.5, this.pos[1]);

    if (this.pos[1] > 0.0) {
      this.peakAltitude = Math.max(this.peakAltitude, this.pos[1]);
    }

    if (this.pendingRebound) {
      this.pendingRebound.delay -= dt;
      if (this.pendingRebound.delay <= 0) {
        this.splashImpulse = this.pendingRebound.impulse;
        this.splashRadius = this.pendingRebound.radius;
        this.pendingRebound = null;
      }
    }

    // Surface crossing: Breach or HEIGHT-BASED IMPACT PLUNGE
    const nowSubmerged = this.pos[1] <= 0.0;
    if (this.wasSubmerged && !nowSubmerged) {
      this.events.breached = true;
      const boost = this.diveCharge + (shiftHeld ? 0.35 : 0.0);
      this.vel[1] = Math.max(this.vel[1], 8.6) + boost * 4.8;
      this.speed = Math.min(17.5, Math.max(this.speed, 6.8) + 1.2 + boost * 2.5);
      this.diveCharge = 0;
      this.peakAltitude = this.pos[1];

      const breachE = Math.min(1.9, 0.45 + Math.abs(this.vel[1]) * 0.085);
      this.events.impactIntensity = breachE;
      this.splashImpulse = 0.38 + breachE * 0.22;
      this.splashRadius = 0.015 + breachE * 0.008;
      this.recordSplashEvent(this.pos[0], this.pos[2], time, breachE);
      this.spawnLiquidSpray(this.pos[0], this.pos[2], breachE, true);
    } else if (!this.wasSubmerged && nowSubmerged) {
      this.events.plunged = true;
      const impactSpeed = Math.abs(this.vel[1]);

      const heightTerm = this.peakAltitude * 0.22 + Math.sqrt(Math.max(0, this.peakAltitude)) * 0.24;
      const speedTerm = impactSpeed * 0.082;
      const impact = Math.max(0.24, Math.min(3.6, 0.12 + heightTerm + speedTerm));
      this.events.impactIntensity = impact;

      this.splashImpulse = -Math.min(0.98, 0.20 + impact * 0.28);
      this.splashRadius = 0.012 + impact * 0.011;
      this.recordSplashEvent(this.pos[0], this.pos[2], time, -impact);

      if (impact > 0.65) {
        this.pendingRebound = {
          delay: 0.14 + Math.min(0.12, impact * 0.03),
          impulse: Math.min(0.88, 0.18 + impact * 0.22),
          radius: 0.012 + impact * 0.007
        };
      }

      this.spawnLiquidSpray(this.pos[0], this.pos[2], impact, false);

      const retain = Math.min(0.86, 0.36 + impact * 0.16);
      this.vel[1] *= retain;
      this.impactShake = Math.min(0.55, Math.max(0, (impact - 0.55) * 0.18));
      this.peakAltitude = 0;
    }
    this.wasSubmerged = nowSubmerged;

    const horizSpd = Math.hypot(this.vel[0], this.vel[2]) || 1;
    const targetPitch = Math.max(-0.85, Math.min(0.85, Math.atan2(this.vel[1], horizSpd)));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 7.5);

    const swimFreq = nowSubmerged ? (3.6 + this.speed * 0.56) : (1.8 + this.speed * 0.12);
    this.swimPhase += swimFreq * dt;

    // ========================================================================
    // EXPRESSIVE WASD-RESPONSIVE CAMERA + PANORAMIC AIRBORNE ZOOM-OUT
    // ========================================================================
    const targetAir = (diveMode === "surface")
      ? 1.0
      : (nowSubmerged ? 0.0 : Math.min(1.0, Math.max(0.0, (this.pos[1] + 0.15) / 1.4)));
    const airRate = targetAir > this.airCamBlend ? 2.6 : 2.4;
    this.airCamBlend += (targetAir - this.airCamBlend) * (1.0 - Math.exp(-airRate * dt));
    const air = this.airCamBlend;

    this.impactShake *= Math.exp(-6.5 * dt);
    const shakeY = Math.sin(time * 28.0) * this.impactShake * 0.35;
    const shakeX = Math.cos(time * 23.0) * this.impactShake * 0.22;

    const targetTurnLead = turnInput * (1.55 + air * 1.25);
    this.turnLead += (targetTurnLead - this.turnLead) * (1.0 - Math.exp(-4.2 * dt));

    const targetPitchLead = pitchInput * (isSubmerged ? 1.55 : 1.2) + (spaceHeld && isSubmerged ? 1.8 : 0.0);
    this.pitchLead += (targetPitchLead - this.pitchLead) * (1.0 - Math.exp(-3.8 * dt));

    const targetCamRoll = -turnInput * (0.08 + air * 0.07);
    this.camRoll += (targetCamRoll - this.camRoll) * (1.0 - Math.exp(-4.5 * dt));

    const speedRatio = Math.max(0, Math.min(1, (this.speed - 4.0) / 10.0));
    const camDist = 5.4 + speedRatio * 1.8 + air * (airSkyCam ? 5.6 : 1.4);
    const targetFov = 56.0 + speedRatio * 10.0 + air * (airSkyCam ? 10.5 : 2.5);
    this.camFovDeg += (targetFov - this.camFovDeg) * (1.0 - Math.exp(-4.0 * dt));

    const waterCamY = Math.min(-0.35, Math.max(minSwimY + 0.35, this.pos[1] - 0.30 - this.pitchLead * 0.40));
    const airCamY = (diveMode === "surface")
      ? Math.max(1.35, this.pos[1] + 1.25)
      : Math.max(0.95, this.pos[1] + 0.65);
    const desiredCamY = waterCamY + (airCamY - waterCamY) * air + shakeY;

    const sideSwing = -this.turnLead * 0.55 + shakeX;
    const desiredCamX = this.pos[0] - fwdX * camDist + rightX * sideSwing;
    const desiredCamZ = this.pos[2] - fwdZ * camDist + rightZ * sideSwing;

    const camLerp = 1.0 - Math.exp(-4.2 * dt);
    this.camPos[0] += (desiredCamX - this.camPos[0]) * camLerp;
    this.camPos[1] += (desiredCamY - this.camPos[1]) * camLerp;
    this.camPos[2] += (desiredCamZ - this.camPos[2]) * camLerp;

    const lookDist = 6.2 + air * (airSkyCam ? 5.0 : 2.0);
    const lookX = this.pos[0] + fwdX * lookDist + rightX * (this.turnLead * 0.95);
    const waterLookY = this.pos[1] + 0.75 + this.pitchLead * 0.95;
    const airLookY = airSkyCam
      ? (this.pos[1] + 1.65 + Math.max(-1.4, Math.min(2.0, this.vel[1] * 0.16)) + this.pitchLead * 0.65)
      : (this.pos[1] + 0.55);
    const lookY = waterLookY + (airLookY - waterLookY) * air;
    const lookZ = this.pos[2] + fwdZ * lookDist + rightZ * (this.turnLead * 0.95);

    const tgtLerp = 1.0 - Math.exp(-5.4 * dt);
    this.camTarget[0] += (lookX - this.camTarget[0]) * tgtLerp;
    this.camTarget[1] += (lookY - this.camTarget[1]) * tgtLerp;
    this.camTarget[2] += (lookZ - this.camTarget[2]) * tgtLerp;

    const sR = Math.sin(this.camRoll), cR = Math.cos(this.camRoll);
    this.camUp[0] = rightX * sR;
    this.camUp[1] = cR;
    this.camUp[2] = rightZ * sR;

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
        p.vy = p.vy * damp + 1.15 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        if (p.y > -0.05) { p.life = 0; continue; }
      } else {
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
}
