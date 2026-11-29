// Procedural 3D Flying Fish Mesh + True 3D Sculpted Liquid Splash Mesh + Realistic Liquid Physics + Sky-Gazing Camera

export function buildFlyingFishMesh() {
  const positions = [];
  const normals = [];
  const attrs = [];
  const indices = [];

  function pushVertex(x, y, z, nx, ny, nz, partId, wingSpan, tailFactor) {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    const len = Math.hypot(nx, ny, nz) || 1;
    normals.push(nx / len, ny / len, nz / len);
    attrs.push(partId, wingSpan, tailFactor);
    return idx;
  }

  // 1) Streamlined fusiform body
  const rings = 16;
  const segs = 12;
  const bodyStart = 0;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const z = 0.85 - t * 1.80;
    const profile = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const rx = (0.015 + 0.16 * profile) * (1.0 - t * 0.22);
    const ry = (0.015 + 0.21 * profile) * (1.0 - t * 0.18);
    const yOffset = -0.02 * Math.sin(t * Math.PI);
    const tailFactor = Math.pow(t, 1.85);

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2.0;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      pushVertex(ca * rx, sa * ry + yOffset, z, ca / Math.max(rx, 0.02), sa / Math.max(ry, 0.02), (0.5 - t) * 0.35, 0.0, 0.0, tailFactor);
    }
  }

  const stride = segs + 1;
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = bodyStart + i * stride + j;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  function addFinGrid(uSteps, vSteps, partId, evalPoint) {
    const base = positions.length / 3;
    for (let iu = 0; iu <= uSteps; iu++) {
      const u = iu / uSteps;
      for (let iv = 0; iv <= vSteps; iv++) {
        const v = iv / vSteps;
        const pt = evalPoint(u, v);
        pushVertex(pt.x, pt.y, pt.z, pt.nx, pt.ny, pt.nz, partId, pt.span, pt.tail);
      }
    }
    const row = vSteps + 1;
    for (let iu = 0; iu < uSteps; iu++) {
      for (let iv = 0; iv < vSteps; iv++) {
        const a = base + iu * row + iv;
        const b = a + row;
        const c = b + 1;
        const d = a + 1;
        indices.push(a, b, d, b, c, d);
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  // 2) Left & Right expansive gliding pectoral wings
  for (const side of [-1, 1]) {
    addFinGrid(10, 6, 1.0, (u, v) => {
      const spanLen = 1.62;
      const x = side * (0.12 + u * spanLen);
      const leadZ = 0.24 - Math.pow(u, 1.25) * 0.48;
      const chord = (0.48 * (1.0 - u * 0.72)) * Math.sin((0.18 + u * 0.82) * Math.PI * 0.86);
      const z = leadZ - v * Math.max(chord, 0.04);
      const y = 0.02 + Math.sin(v * Math.PI) * 0.045 * (1.0 - u * 0.4) - u * 0.03;
      return { x, y, z, nx: side * 0.08, ny: 0.98, nz: 0.12, span: u, tail: 0.12 + u * 0.08 };
    });
  }

  // 3) Pelvic gliding fins
  for (const side of [-1, 1]) {
    addFinGrid(5, 3, 1.0, (u, v) => {
      const x = side * (0.08 + u * 0.56);
      const leadZ = -0.32 - u * 0.24;
      const chord = 0.26 * (1.0 - u * 0.65);
      const z = leadZ - v * chord;
      const y = -0.07 - u * 0.03;
      return { x, y, z, nx: side * 0.12, ny: 0.96, nz: 0.15, span: u * 0.75, tail: 0.45 + u * 0.15 };
    });
  }

  // 4) Forked Caudal Tail Fin
  addFinGrid(6, 8, 2.0, (u, v) => {
    const lobe = v * 2.0 - 1.0;
    const lowerBoost = lobe < 0 ? 1.32 : 0.92;
    const forkCut = 1.0 - 0.45 * Math.exp(-lobe * lobe * 7.5);
    const z = -0.90 - u * 0.68 * forkCut * lowerBoost;
    const y = lobe * (0.05 + u * 0.42 * lowerBoost);
    return { x: 0.0, y, z, nx: 1.0, ny: 0.0, nz: 0.1, span: u, tail: 0.85 + u * 0.55 };
  });

  // 5) Dorsal Fin
  addFinGrid(5, 3, 2.0, (u, v) => {
    const z = -0.18 - u * 0.56;
    const h = Math.sin(u * Math.PI) * 0.22;
    const y = 0.13 * (1.0 - u * 0.35) + v * h;
    return { x: 0.0, y, z: z - v * 0.14, nx: 1.0, ny: 0.15, nz: 0.0, span: v, tail: 0.35 + u * 0.35 };
  });

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    attrs: new Float32Array(attrs),
    indices: new Uint16Array(indices),
    indexCount: indices.length
  };
}

// ============================================================================
// Parametric 3D Sculpted Liquid Splash Mesh (Fluted Crown Sheet + Worthington Column)
// ============================================================================
export function buildSplashMesh() {
  const params = []; // (angle, heightFrac v, partId: 0=crown, 1=Worthington jet)
  const indices = [];

  function addCylinder(radialSegs, heightSegs, partId) {
    const base = params.length / 3;
    for (let iv = 0; iv <= heightSegs; iv++) {
      const v = iv / heightSegs;
      for (let ia = 0; ia <= radialSegs; ia++) {
        const ang = (ia / radialSegs) * Math.PI * 2.0;
        params.push(ang, v, partId);
      }
    }
    const row = radialSegs + 1;
    for (let iv = 0; iv < heightSegs; iv++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = base + iv * row + ia;
        const b = a + row;
        const c = b + 1;
        const d = a + 1;
        // Double-sided liquid sheet
        indices.push(a, b, d, b, c, d);
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  addCylinder(44, 10, 0.0); // Sculpted erupting crown ring
  addCylinder(20, 10, 1.0); // Central Worthington rebound column

  return {
    params: new Float32Array(params),
    indices: new Uint16Array(indices),
    indexCount: indices.length
  };
}

// ============================================================================
// Flying Fish Controller, Height-Dependent Liquid Splash Physics & Sky Camera
// ============================================================================
export class FlyingFishController {
  constructor() {
    this.pos = [0, -0.14, 0];
    this.vel = [0, 0, 8.5];
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;

    this.speed = 8.5;
    this.swimPhase = 0;
    this.wingSpread = 0.18;
    this.wingFlap = 0.02;

    this.wasSubmerged = true;
    this.splashEnergy = 0;
    this.diveCharge = 0;
    this.peakAltitude = 0;
    this.pendingJet = null;
    this.skimTimer = 0;
    this.spacePrev = false;

    // Camera (3rd-person underwater -> near 1st-person tilted sky-gazing when airborne!)
    this.camPos = [0, 2.8, -8.5];
    this.camTarget = [0, 0.4, 2.0];
    this.airCamBlend = 0;

    // Ring buffer of 8 dispersive ocean wave packets: [x, z, birthTime, strength]
    this.ripples = new Float32Array(8 * 4);
    this.rippleCursor = 0;

    // Pool of up to 4 simultaneous 3D sculpted liquid splash meshes!
    this.activeSplashes = [];

    // Realistic translucent night-water droplets
    this.maxParticles = 420;
    this.particles = [];
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        x: 0, y: -100, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1,
        size: 0.1,
        drag: 0.35,
        r: 0.62, g: 0.88, b: 0.88
      });
    }
    this.particleCursor = 0;
    this.particleBuffer = new Float32Array(this.maxParticles * 8);

    this.events = { breached: false, plunged: false, skimmed: false };
  }

  addRipple(x, z, time, strength) {
    const base = (this.rippleCursor % 8) * 4;
    this.ripples[base] = x;
    this.ripples[base + 1] = z;
    this.ripples[base + 2] = time;
    this.ripples[base + 3] = strength;
    this.rippleCursor++;
  }

  trigger3DSplash(x, z, time, energy, isPlunge) {
    this.activeSplashes.push({
      x,
      z,
      birthTime: time,
      energy: Math.max(0.28, Math.min(2.8, energy)),
      isPlunge: isPlunge ? 1.0 : 0.0,
      maxDur: 1.0 + Math.min(2.8, energy) * 0.58
    });
    if (this.activeSplashes.length > 4) {
      this.activeSplashes.shift();
    }
  }

  spawnParticle(x, y, z, vx, vy, vz, size, maxLife, r, g, b, drag = 0.35) {
    const p = this.particles[this.particleCursor % this.maxParticles];
    this.particleCursor++;
    p.x = x; p.y = y; p.z = z;
    p.vx = vx; p.vy = vy; p.vz = vz;
    p.size = size;
    p.life = maxLife;
    p.maxLife = maxLife;
    p.drag = drag;
    p.r = r; p.g = g; p.b = b;
  }

  // Height-dependent realistic liquid splash droplets (scales dramatically from gentle dip to huge plunge!)
  spawnSplashBurst(x, z, energy, isBreach) {
    const clamped = Math.max(0.25, Math.min(2.8, energy));
    const crownCount = Math.floor((isBreach ? 26 : 42) + clamped * (isBreach ? 32 : 56));
    const sprayCount = Math.floor(clamped * 30);

    // 1) Cohesive liquid crown droplets erupting outward & upward
    for (let i = 0; i < crownCount; i++) {
      const ang = (i / crownCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.22;
      const radialSpeed = (1.6 + Math.random() * 3.2) * (0.65 + clamped * 0.68);
      const upSpeed = (2.6 + Math.random() * 5.2) * (0.68 + clamped * 0.78);
      const rOff = 0.25 + Math.random() * (0.30 + clamped * 0.28);

      // Subtle cool aurora-silver reflection tint on dark liquid beads (zero bright flash)
      const tint = 0.70 + Math.random() * 0.28;
      this.spawnParticle(
        x + Math.cos(ang) * rOff,
        0.06 + Math.random() * 0.22,
        z + Math.sin(ang) * rOff,
        Math.cos(ang) * radialSpeed + this.vel[0] * (isBreach ? 0.32 : 0.16),
        upSpeed,
        Math.sin(ang) * radialSpeed + this.vel[2] * (isBreach ? 0.32 : 0.16),
        0.09 + Math.random() * (0.11 + clamped * 0.055),
        0.72 + Math.random() * (0.72 + clamped * 0.38),
        tint * 0.64, tint * 0.88, tint * 0.92,
        0.38
      );
    }

    // 2) Fine high-velocity liquid spray mist
    for (let i = 0; i < sprayCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const radialSpeed = (2.8 + Math.random() * 5.2) * clamped * 0.68;
      const upSpeed = (3.8 + Math.random() * 5.8) * clamped * 0.68;
      this.spawnParticle(
        x + Math.cos(ang) * 0.22,
        0.08,
        z + Math.sin(ang) * 0.22,
        Math.cos(ang) * radialSpeed + this.vel[0] * 0.12,
        upSpeed,
        Math.sin(ang) * radialSpeed + this.vel[2] * 0.12,
        0.055 + Math.random() * 0.065,
        0.50 + Math.random() * 0.58,
        0.60, 0.84, 0.90,
        1.10
      );
    }
  }

  // Secondary Worthington central rebound droplets shooting up from the collapsing cavity
  spawnWorthingtonJet(x, z, energy) {
    const count = Math.floor(24 + energy * 32);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spread = (0.12 + Math.random() * 0.95) * (0.45 + energy * 0.32);
      const upSpeed = (4.4 + Math.random() * 6.4) * (0.58 + energy * 0.68);
      this.spawnParticle(
        x + Math.cos(ang) * 0.16,
        0.08 + Math.random() * 0.30,
        z + Math.sin(ang) * 0.16,
        Math.cos(ang) * spread,
        upSpeed,
        Math.sin(ang) * spread,
        0.095 + Math.random() * 0.11,
        0.92 + Math.random() * 0.72,
        0.66, 0.88, 0.94,
        0.32
      );
    }
  }

  update(dt, time, keys) {
    this.events.breached = false;
    this.events.plunged = false;
    this.events.skimmed = false;

    const turnInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    const spaceHeld = keys.space;
    const spaceJustPressed = spaceHeld && !this.spacePrev;
    this.spacePrev = spaceHeld;

    const isSubmerged = this.pos[1] <= 0.0;
    const nearSurface = this.pos[1] <= 0.45;

    const turnRate = isSubmerged ? 1.55 : (spaceHeld ? 1.15 : 1.35);
    this.yaw += turnInput * turnRate * dt;

    const targetRoll = -turnInput * (isSubmerged ? 0.38 : 0.58);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 6.0);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);

    if (isSubmerged) {
      // --- SWIMMING & DIVING IN THE LIQUID SKY ---
      const diving = keys.back;
      const targetSpeed = diving ? 10.8 : (8.4 + (keys.forward ? 4.5 : 0.0));
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3.8);
      this.speed = Math.max(4.5, Math.min(16.5, this.speed));

      // Press S to dive deeper underwater and store momentum (diveCharge) for a huge leap!
      if (diving) {
        const desiredDepth = -2.75;
        this.vel[1] += (desiredDepth - this.pos[1]) * 5.2 * dt;
        this.vel[1] *= Math.pow(0.28, dt);
        this.diveCharge = Math.min(1.0, this.diveCharge + dt * 0.88);
      } else {
        const desiredY = keys.forward ? -0.35 : -0.18;
        const riseStrength = 4.6 + this.diveCharge * 4.4;
        this.vel[1] += (desiredY - this.pos[1]) * riseStrength * dt;
        this.vel[1] *= Math.pow(0.24, dt);
        if (this.pos[1] > -0.5) {
          this.diveCharge = Math.max(0.0, this.diveCharge - dt * 0.45);
        }
      }

      // Leap out of the water with Space! Deeper S-dive = massive launch & long glide!
      if (spaceJustPressed || (spaceHeld && this.pos[1] > -1.45 && this.vel[1] >= -1.2)) {
        const boost = this.diveCharge;
        this.vel[1] = 8.8 + boost * 7.2 + (this.speed - 6.0) * 0.28;
        this.speed = Math.min(21.0, this.speed + 2.4 + boost * 4.8);
        this.pos[1] = Math.max(this.pos[1], 0.08);
        this.splashEnergy = Math.max(this.splashEnergy, 0.8 + boost * 0.7);
        this.diveCharge = 0;
      }

      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 5.0);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 5.0);

      this.wingSpread += (0.14 - this.wingSpread) * Math.min(1, dt * 7.0);
      this.wingFlap += (0.015 - this.wingFlap) * Math.min(1, dt * 6.0);

      this.skimTimer += dt;
      if (this.pos[1] > -0.6 && this.skimTimer > 0.34) {
        this.skimTimer = 0;
        this.addRipple(this.pos[0], this.pos[2], time, 0.38);
      }
    } else {
      // --- SOARING & GLIDING OVER THE STARRY SEA ---
      const gliding = spaceHeld;
      const gravity = gliding ? 3.2 : 10.6;
      this.vel[1] -= gravity * dt;

      if (gliding) {
        const lift = Math.min(2.4, this.speed * 0.16);
        this.vel[1] += lift * dt;
        if (keys.back && this.speed > 6.5) {
          this.vel[1] += 2.2 * dt;
          this.speed = Math.max(6.0, this.speed - 1.8 * dt);
        } else if (keys.forward) {
          this.vel[1] -= 2.2 * dt;
          this.speed = Math.min(18.0, this.speed + 2.4 * dt);
        }
        this.vel[1] = Math.max(this.vel[1], -1.65);
        this.speed = Math.max(6.8, this.speed - 0.38 * dt);
      } else {
        if (keys.forward) this.speed = Math.min(17.5, this.speed + 1.4 * dt);
      }

      // Skimming the mirror surface with Space held
      if (gliding && nearSurface && this.vel[1] < 0.2 && this.pos[1] < 0.38) {
        this.vel[1] = Math.max(this.vel[1], 3.2);
        this.speed = Math.min(15.5, this.speed + 1.2);
        this.splashEnergy = Math.max(this.splashEnergy, 0.55);
        this.events.skimmed = true;
        this.skimTimer += dt;
        if (this.skimTimer > 0.16) {
          this.skimTimer = 0;
          this.addRipple(this.pos[0], this.pos[2], time, 0.68);
          this.spawnSplashBurst(this.pos[0], this.pos[2], 0.48, true);
        }
      }

      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 3.2);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 3.2);

      const targetSpread = gliding ? 1.0 : 0.62;
      this.wingSpread += (targetSpread - this.wingSpread) * Math.min(1, dt * 6.5);
      this.wingFlap += ((gliding ? 0.045 : 0.025) - this.wingFlap) * Math.min(1, dt * 5.0);

      // Subtle liquid droplets shedding off wet crystal wings just after breaching
      if (this.pos[1] < 4.5 && this.vel[1] > -1.5 && Math.random() < dt * 16) {
        const side = Math.random() > 0.5 ? 1 : -1;
        const rightX = Math.cos(this.yaw);
        const rightZ = -Math.sin(this.yaw);
        this.spawnParticle(
          this.pos[0] + rightX * side * (0.6 + Math.random() * 0.75),
          this.pos[1] - 0.04,
          this.pos[2] + rightZ * side * (0.6 + Math.random() * 0.75),
          this.vel[0] * 0.25 + (Math.random() - 0.5) * 0.6,
          this.vel[1] * 0.15 - 0.4,
          this.vel[2] * 0.25 + (Math.random() - 0.5) * 0.6,
          0.055 + Math.random() * 0.05,
          0.55 + Math.random() * 0.45,
          0.66, 0.86, 0.92,
          0.52
        );
      }
    }

    // Integrate position
    this.pos[0] += this.vel[0] * dt;
    this.pos[1] += this.vel[1] * dt;
    this.pos[2] += this.vel[2] * dt;
    this.pos[1] = Math.max(-4.8, Math.min(17.5, this.pos[1]));

    // Track peak airborne height for height-dependent liquid splash!
    if (this.pos[1] > 0.0) {
      this.peakAltitude = Math.max(this.peakAltitude, this.pos[1]);
    }

    // Prune expired 3D sculpted liquid splashes
    for (let i = this.activeSplashes.length - 1; i >= 0; i--) {
      if (time - this.activeSplashes[i].birthTime > this.activeSplashes[i].maxDur) {
        this.activeSplashes.splice(i, 1);
      }
    }

    // Trigger delayed Worthington rebound droplets after strong plunge
    if (this.pendingJet) {
      this.pendingJet.delay -= dt;
      if (this.pendingJet.delay <= 0) {
        this.spawnWorthingtonJet(this.pendingJet.x, this.pendingJet.z, this.pendingJet.energy);
        this.addRipple(this.pendingJet.x, this.pendingJet.z, time, this.pendingJet.energy * 0.85);
        this.pendingJet = null;
      }
    }

    // Detect surface crossing (Breach or Height-Dependent Plunge!)
    const nowSubmerged = this.pos[1] <= 0.0;
    if (this.wasSubmerged && !nowSubmerged) {
      this.events.breached = true;
      const breachEnergy = Math.min(1.65, 0.42 + Math.abs(this.vel[1]) * 0.085);
      this.splashEnergy = breachEnergy;
      this.peakAltitude = this.pos[1];
      this.addRipple(this.pos[0], this.pos[2], time, breachEnergy * 1.05);
      this.trigger3DSplash(this.pos[0], this.pos[2], time, breachEnergy * 0.85, false);
      this.spawnSplashBurst(this.pos[0], this.pos[2], breachEnergy, true);
    } else if (!this.wasSubmerged && nowSubmerged) {
      this.events.plunged = true;
      // Height-dependent realistic liquid impact energy!
      const impactSpeed = Math.abs(this.vel[1]);
      const heightEnergy = Math.sqrt(Math.max(0, this.peakAltitude)) * 0.56;
      const impact = Math.max(0.32, Math.min(2.8, heightEnergy + impactSpeed * 0.11));

      this.splashEnergy = Math.max(this.splashEnergy, impact);
      this.addRipple(this.pos[0], this.pos[2], time, impact * 1.25);
      this.trigger3DSplash(this.pos[0], this.pos[2], time, impact, true);
      this.spawnSplashBurst(this.pos[0], this.pos[2], impact, false);

      if (impact > 0.65) {
        this.pendingJet = {
          x: this.pos[0],
          z: this.pos[2],
          energy: impact,
          delay: 0.15
        };
      }

      // Deeper hydrodynamic penetration when plunging from high up!
      this.vel[1] *= 0.62;
      this.peakAltitude = 0;
    }
    this.wasSubmerged = nowSubmerged;
    this.splashEnergy *= Math.pow(0.08, dt);

    // Pitch & undulation
    const horizSpd = Math.hypot(this.vel[0], this.vel[2]) || 1;
    const targetPitch = Math.max(-0.82, Math.min(0.82, Math.atan2(this.vel[1], horizSpd)));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8.0);

    const swimFreq = nowSubmerged ? (5.5 + this.speed * 0.55) : (2.2 + this.speed * 0.12);
    this.swimPhase += swimFreq * dt;

    // Camera:
    // - Underwater/surface: serene 3rd-person framing the crystal fish, mirror sea & splashes
    // - Airborne leap/glide: moves close (near 1st-person) and tilts upward into the 3D Aurora & starry sky!
    const targetAir = nowSubmerged ? 0.0 : Math.min(1.0, Math.max(0.0, (this.pos[1] + 0.1) / 1.35));
    const airRate = targetAir > this.airCamBlend ? 3.4 : 2.6;
    this.airCamBlend += (targetAir - this.airCamBlend) * (1.0 - Math.exp(-airRate * dt));
    const air = this.airCamBlend;

    const waterCamDist = 6.6;
    const airCamDist = 2.35;
    const camDist = waterCamDist + (airCamDist - waterCamDist) * air;

    const waterCamY = Math.max(this.pos[1] + 2.3, this.pos[1] < -1.1 ? this.pos[1] + 1.1 : 1.85);
    const airCamY = Math.max(0.42, this.pos[1] + 0.34);
    const desiredCamY = waterCamY + (airCamY - waterCamY) * air;

    const desiredCamX = this.pos[0] - fwdX * camDist;
    const desiredCamZ = this.pos[2] - fwdZ * camDist;

    const camLerp = 1.0 - Math.exp(-(3.8 + air * 3.0) * dt);
    this.camPos[0] += (desiredCamX - this.camPos[0]) * camLerp;
    this.camPos[1] += (desiredCamY - this.camPos[1]) * camLerp;
    this.camPos[2] += (desiredCamZ - this.camPos[2]) * camLerp;

    const lookDist = 5.5 + air * 4.5;
    const lookX = this.pos[0] + fwdX * lookDist;
    const waterLookY = Math.max(-1.0, this.pos[1] * 0.72 + 0.55);
    const skyTilt = 3.55 + Math.max(-1.6, Math.min(2.2, this.vel[1] * 0.24));
    const airLookY = this.pos[1] + skyTilt;
    const lookY = waterLookY + (airLookY - waterLookY) * air;
    const lookZ = this.pos[2] + fwdZ * lookDist;

    const tgtLerp = 1.0 - Math.exp(-(4.8 + air * 1.8) * dt);
    this.camTarget[0] += (lookX - this.camTarget[0]) * tgtLerp;
    this.camTarget[1] += (lookY - this.camTarget[1]) * tgtLerp;
    this.camTarget[2] += (lookZ - this.camTarget[2]) * tgtLerp;

    // Update realistic liquid splash droplets
    let activeCount = 0;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - 9.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < 0.0) {
        p.life = 0;
        continue;
      }
      const lifeRatio = p.life / p.maxLife;
      const alpha = Math.min(1.0, lifeRatio * 2.5) * Math.min(1.0, (1.0 - lifeRatio) * 10.0 + 0.35);
      const off = activeCount * 8;
      this.particleBuffer[off] = p.x;
      this.particleBuffer[off + 1] = p.y;
      this.particleBuffer[off + 2] = p.z;
      this.particleBuffer[off + 3] = p.size;
      this.particleBuffer[off + 4] = alpha * 0.90;
      this.particleBuffer[off + 5] = p.r;
      this.particleBuffer[off + 6] = p.g;
      this.particleBuffer[off + 7] = p.b;
      activeCount++;
    }
    this.activeParticles = activeCount;
  }

  getModelMatrix(out) {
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

    out[0] = r00; out[1] = r10; out[2] = r20; out[3] = 0;
    out[4] = r01; out[5] = r11; out[6] = r21; out[7] = 0;
    out[8] = r02; out[9] = r12; out[10] = r22; out[11] = 0;
    out[12] = this.pos[0];
    out[13] = this.pos[1];
    out[14] = this.pos[2];
    out[15] = 1;
    return out;
  }
}
