// Procedural 3D Flying Fish Mesh + Contemplative Swimming/Leaping/Gliding Physics + Camera + Particles

export function buildFlyingFishMesh() {
  const positions = [];
  const normals = [];
  const attrs = []; // (partId, wingSpan, tailFactor)
  const indices = [];

  function pushVertex(x, y, z, nx, ny, nz, partId, wingSpan, tailFactor) {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    const len = Math.hypot(nx, ny, nz) || 1;
    normals.push(nx / len, ny / len, nz / len);
    attrs.push(partId, wingSpan, tailFactor);
    return idx;
  }

  // 1) Streamlined fusiform body (z from +0.85 nose to -0.95 tail base)
  const rings = 16;
  const segs = 12;
  const bodyStart = 0;

  for (let i = 0; i <= rings; i++) {
    const t = i / rings; // 0 = nose, 1 = tail peduncle
    const z = 0.85 - t * 1.80;
    // Sleek flying-fish silhouette: pointed snout, full chest, tapered tail
    const profile = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const rx = (0.015 + 0.16 * profile) * (1.0 - t * 0.22);
    const ry = (0.015 + 0.21 * profile) * (1.0 - t * 0.18);
    const yOffset = -0.02 * Math.sin(t * Math.PI);
    const tailFactor = Math.pow(t, 1.85);

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2.0;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const x = ca * rx;
      const y = sa * ry + yOffset;
      const nx = ca / Math.max(rx, 0.02);
      const ny = sa / Math.max(ry, 0.02);
      const nz = (0.5 - t) * 0.35;
      pushVertex(x, y, z, nx, ny, nz, 0.0, 0.0, tailFactor);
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

  // Helper for double-sided curved fin/wing grids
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
        // Double-sided triangles for translucent wings/fins
        indices.push(a, b, d, b, c, d);
        indices.push(a, d, b, b, d, c);
      }
    }
  }

  // 2) Left & Right expansive gliding pectoral wings (partId = 1.0)
  for (const side of [-1, 1]) {
    addFinGrid(10, 6, 1.0, (u, v) => {
      // u = spanwise (0 at body -> 1 at wingtip), v = chordwise (0 leading edge -> 1 trailing edge)
      const spanLen = 1.62;
      const x = side * (0.12 + u * spanLen);
      // Graceful swept-back crescent wing planform
      const leadZ = 0.24 - Math.pow(u, 1.25) * 0.48;
      const chord = (0.48 * (1.0 - u * 0.72)) * Math.sin((0.18 + u * 0.82) * Math.PI * 0.86);
      const z = leadZ - v * Math.max(chord, 0.04);
      // Gentle camber
      const y = 0.02 + Math.sin(v * Math.PI) * 0.045 * (1.0 - u * 0.4) - u * 0.03;
      return {
        x, y, z,
        nx: side * 0.08,
        ny: 0.98,
        nz: 0.12,
        span: u,
        tail: 0.12 + u * 0.08
      };
    });
  }

  // 3) Smaller pelvic gliding fins (partId = 1.0, shorter span)
  for (const side of [-1, 1]) {
    addFinGrid(5, 3, 1.0, (u, v) => {
      const x = side * (0.08 + u * 0.56);
      const leadZ = -0.32 - u * 0.24;
      const chord = 0.26 * (1.0 - u * 0.65);
      const z = leadZ - v * chord;
      const y = -0.07 - u * 0.03;
      return {
        x, y, z,
        nx: side * 0.12,
        ny: 0.96,
        nz: 0.15,
        span: u * 0.75,
        tail: 0.45 + u * 0.15
      };
    });
  }

  // 4) Forked Caudal Tail Fin (partId = 2.0) — longer lower lobe like real flying fish!
  addFinGrid(6, 8, 2.0, (u, v) => {
    // u = 0 (tail base) -> 1 (fin tip), v = 0 (lower lobe) -> 1 (upper lobe)
    const lobe = v * 2.0 - 1.0; // -1..+1
    const lowerBoost = lobe < 0 ? 1.32 : 0.92;
    const forkCut = 1.0 - 0.45 * Math.exp(-lobe * lobe * 7.5);
    const z = -0.90 - u * 0.68 * forkCut * lowerBoost;
    const y = lobe * (0.05 + u * 0.42 * lowerBoost);
    return {
      x: 0.0,
      y,
      z,
      nx: 1.0,
      ny: 0.0,
      nz: 0.1,
      span: u,
      tail: 0.85 + u * 0.55
    };
  });

  // 5) Sleek Dorsal Fin (partId = 2.0)
  addFinGrid(5, 3, 2.0, (u, v) => {
    const z = -0.18 - u * 0.56;
    const h = Math.sin(u * Math.PI) * 0.22;
    const y = 0.13 * (1.0 - u * 0.35) + v * h;
    return {
      x: 0.0,
      y,
      z: z - v * 0.14,
      nx: 1.0,
      ny: 0.15,
      nz: 0.0,
      span: v,
      tail: 0.35 + u * 0.35
    };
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
// Flying Fish Controller, Contemplative Physics, Ripples & Particles
// ============================================================================
export class FlyingFishController {
  constructor() {
    this.pos = [0, -0.12, 0];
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
    this.diveCharge = 0; // Builds up when diving with S to unleash a bigger breach & glide boost!
    this.peakAltitude = 0; // Tracks max height during a jump for realistic height-based plunge splash!
    this.pendingJet = null; // Delayed central Worthington liquid rebound jet on big plunges
    this.skimTimer = 0;
    this.spacePrev = false;

    // Smooth spring-damped chase camera (shifts toward near-first-person sky view when airborne!)
    this.camPos = [0, 2.8, -8.5];
    this.camTarget = [0, 0.4, 2.0];
    this.airCamBlend = 0;

    // Ring buffer of 8 water splash/wake ripples: [x, z, birthTime, strength]
    this.ripples = new Float32Array(8 * 4);
    this.rippleCursor = 0;

    // Realistic liquid splash droplets & subtle mist beads
    this.maxParticles = 360;
    this.particles = [];
    for (let i = 0; i < this.maxParticles; i++) {
      this.particles.push({
        x: 0, y: -100, z: 0,
        vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1,
        size: 0.1,
        drag: 0.35,
        r: 0.75, g: 0.84, b: 0.96
      });
    }
    this.particleCursor = 0;
    this.particleBuffer = new Float32Array(this.maxParticles * 8); // pos3, size1, alpha1, col3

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

  // Height-dependent realistic liquid splash: crown ring + fine spray + optional Worthington rebound jet
  spawnSplashBurst(x, z, energy, isBreach) {
    const clamped = Math.max(0.25, Math.min(2.4, energy));
    // Scales dramatically from low dip (~20 droplets) to huge high-altitude plunge (~115 droplets!)
    const crownCount = Math.floor((isBreach ? 24 : 34) + clamped * (isBreach ? 26 : 44));
    const sprayCount = Math.floor(clamped * 22);

    // 1) Liquid Crown Splash (angled ~50-65 deg outward & upward in a cohesive water ring)
    for (let i = 0; i < crownCount; i++) {
      const ang = (i / crownCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const radialSpeed = (1.4 + Math.random() * 2.8) * (0.65 + clamped * 0.62);
      const upSpeed = (2.2 + Math.random() * 4.4) * (0.65 + clamped * 0.72);
      const rOff = 0.25 + Math.random() * (0.28 + clamped * 0.25);

      // Liquid droplets pick up subtle starlight/silver-indigo tint (no bright neon glow)
      const tint = 0.72 + Math.random() * 0.25;
      this.spawnParticle(
        x + Math.cos(ang) * rOff,
        0.05 + Math.random() * 0.18,
        z + Math.sin(ang) * rOff,
        Math.cos(ang) * radialSpeed + this.vel[0] * (isBreach ? 0.32 : 0.18),
        upSpeed,
        Math.sin(ang) * radialSpeed + this.vel[2] * (isBreach ? 0.32 : 0.18),
        0.07 + Math.random() * (0.09 + clamped * 0.045),
        0.65 + Math.random() * (0.65 + clamped * 0.35),
        tint * 0.80, tint * 0.88, tint * 1.0,
        0.42
      );
    }

    // 2) Fine high-velocity liquid spray mist on stronger impacts
    for (let i = 0; i < sprayCount; i++) {
      const ang = Math.random() * Math.PI * 2;
      const radialSpeed = (2.6 + Math.random() * 4.6) * clamped * 0.65;
      const upSpeed = (3.4 + Math.random() * 5.2) * clamped * 0.65;
      this.spawnParticle(
        x + Math.cos(ang) * 0.2,
        0.08,
        z + Math.sin(ang) * 0.2,
        Math.cos(ang) * radialSpeed + this.vel[0] * 0.12,
        upSpeed,
        Math.sin(ang) * radialSpeed + this.vel[2] * 0.12,
        0.045 + Math.random() * 0.055,
        0.45 + Math.random() * 0.55,
        0.74, 0.82, 0.94,
        1.15 // High air drag on fine spray droplets
      );
    }
  }

  // Secondary Worthington central rebound column after a high-altitude plunge
  spawnWorthingtonJet(x, z, energy) {
    const count = Math.floor(18 + energy * 24);
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spread = (0.15 + Math.random() * 0.85) * (0.5 + energy * 0.3);
      const upSpeed = (3.8 + Math.random() * 5.6) * (0.55 + energy * 0.62);
      this.spawnParticle(
        x + Math.cos(ang) * 0.15,
        0.06 + Math.random() * 0.25,
        z + Math.sin(ang) * 0.15,
        Math.cos(ang) * spread,
        upSpeed,
        Math.sin(ang) * spread,
        0.075 + Math.random() * 0.10,
        0.85 + Math.random() * 0.65,
        0.78, 0.86, 0.98,
        0.35
      );
    }
  }

  update(dt, time, keys) {
    this.events.breached = false;
    this.events.plunged = false;
    this.events.skimmed = false;

    const turnInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0);
    const accelInput = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
    const spaceHeld = keys.space;
    const spaceJustPressed = spaceHeld && !this.spacePrev;
    this.spacePrev = spaceHeld;

    const isSubmerged = this.pos[1] <= 0.0;
    const nearSurface = this.pos[1] <= 0.45;

    // Smooth steering & banking
    const turnRate = isSubmerged ? 1.55 : (spaceHeld ? 1.15 : 1.35);
    this.yaw += turnInput * turnRate * dt;

    const targetRoll = -turnInput * (isSubmerged ? 0.38 : 0.58);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 6.0);

    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);

    if (isSubmerged) {
      // --- SWIMMING & DIVING IN THE LIQUID SKY ---
      const diving = keys.back;
      const targetSpeed = diving ? 10.6 : (8.4 + (keys.forward ? 4.4 : 0.0));
      this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 3.8);
      this.speed = Math.max(4.5, Math.min(16.5, this.speed));

      // Press S to dive deeper underwater and store momentum (diveCharge) for a huge breach!
      if (diving) {
        const desiredDepth = -2.65;
        this.vel[1] += (desiredDepth - this.pos[1]) * 5.2 * dt;
        this.vel[1] *= Math.pow(0.28, dt);
        this.diveCharge = Math.min(1.0, this.diveCharge + dt * 0.85);
      } else {
        // When releasing S after a deep dive, surge naturally back toward the surface with momentum!
        const desiredY = keys.forward ? -0.35 : -0.18;
        const riseStrength = 4.6 + this.diveCharge * 4.2;
        this.vel[1] += (desiredY - this.pos[1]) * riseStrength * dt;
        this.vel[1] *= Math.pow(0.24, dt);
        // Slowly bleed unused charge only when cruising near the surface
        if (this.pos[1] > -0.5) {
          this.diveCharge = Math.max(0.0, this.diveCharge - dt * 0.45);
        }
      }

      // Leap out of the water with Space! Deeper S-dive = much higher launch & faster glide!
      if (spaceJustPressed || (spaceHeld && this.pos[1] > -1.35 && this.vel[1] >= -1.2)) {
        const boost = this.diveCharge;
        this.vel[1] = 8.4 + boost * 6.4 + (this.speed - 6.0) * 0.28;
        this.speed = Math.min(20.5, this.speed + 2.4 + boost * 4.6);
        this.pos[1] = Math.max(this.pos[1], 0.08);
        this.splashEnergy = Math.max(this.splashEnergy, 0.9 + boost * 0.6);
        this.diveCharge = 0;
      }

      // Smooth forward velocity alignment
      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 5.0);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 5.0);

      // Fold wings sleekly while swimming/diving
      this.wingSpread += (0.14 - this.wingSpread) * Math.min(1, dt * 7.0);
      this.wingFlap += (0.015 - this.wingFlap) * Math.min(1, dt * 6.0);

      // Gentle surface wake ripples as the fish swims near the top
      this.skimTimer += dt;
      if (this.pos[1] > -0.6 && this.skimTimer > 0.32) {
        this.skimTimer = 0;
        this.addRipple(this.pos[0], this.pos[2], time, 0.42);
      }
    } else {
      // --- SOARING & GLIDING OVER THE STARRY SEA ---
      const gliding = spaceHeld;
      const gravity = gliding ? 3.2 : 10.2;
      this.vel[1] -= gravity * dt;

      if (gliding) {
        // Aerodynamic glide lift & gentle pitch flare with S / dive with W
        const lift = Math.min(2.4, this.speed * 0.16);
        this.vel[1] += lift * dt;
        if (keys.back && this.speed > 6.5) {
          this.vel[1] += 2.2 * dt;
          this.speed = Math.max(6.0, this.speed - 1.8 * dt);
        } else if (keys.forward) {
          this.vel[1] -= 2.0 * dt;
          this.speed = Math.min(17.5, this.speed + 2.4 * dt);
        }
        // Terminal graceful glide sink rate
        this.vel[1] = Math.max(this.vel[1], -1.65);
        this.speed = Math.max(6.8, this.speed - 0.38 * dt);
      } else {
        // Free ballistic arc back into the liquid sky
        if (keys.forward) this.speed = Math.min(17.0, this.speed + 1.4 * dt);
      }

      // Skimming the mirror surface with Space held gives a playful tail-kick boost!
      if (gliding && nearSurface && this.vel[1] < 0.2 && this.pos[1] < 0.38) {
        this.vel[1] = Math.max(this.vel[1], 3.2);
        this.speed = Math.min(15.5, this.speed + 1.2);
        this.splashEnergy = Math.max(this.splashEnergy, 0.65);
        this.events.skimmed = true;
        this.skimTimer += dt;
        if (this.skimTimer > 0.14) {
          this.skimTimer = 0;
          this.addRipple(this.pos[0], this.pos[2], time, 0.72);
          this.spawnSplashBurst(this.pos[0], this.pos[2], 0.55, true);
        }
      }

      // Air steering
      this.vel[0] += (fwdX * this.speed - this.vel[0]) * Math.min(1, dt * 3.2);
      this.vel[2] += (fwdZ * this.speed - this.vel[2]) * Math.min(1, dt * 3.2);

      // Unfurl translucent wings wide when gliding!
      const targetSpread = gliding ? 1.0 : 0.62;
      this.wingSpread += (targetSpread - this.wingSpread) * Math.min(1, dt * 6.5);
      this.wingFlap += ((gliding ? 0.045 : 0.025) - this.wingFlap) * Math.min(1, dt * 5.0);

      // Subtle liquid water droplets shedding from the wet crystal wings right after breaching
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
          0.045 + Math.random() * 0.045,
          0.55 + Math.random() * 0.45,
          0.74, 0.84, 0.96,
          0.55
        );
      }
    }

    // Integrate position
    this.pos[0] += this.vel[0] * dt;
    this.pos[1] += this.vel[1] * dt;
    this.pos[2] += this.vel[2] * dt;
    // Soft altitude ceiling & abyss floor
    this.pos[1] = Math.max(-4.5, Math.min(14.5, this.pos[1]));

    // Track peak airborne height for height-dependent liquid plunge physics
    if (this.pos[1] > 0.0) {
      this.peakAltitude = Math.max(this.peakAltitude, this.pos[1]);
    }

    // Trigger delayed Worthington rebound jet after strong plunge
    if (this.pendingJet) {
      this.pendingJet.delay -= dt;
      if (this.pendingJet.delay <= 0) {
        this.spawnWorthingtonJet(this.pendingJet.x, this.pendingJet.z, this.pendingJet.energy);
        this.addRipple(this.pendingJet.x, this.pendingJet.z, time, this.pendingJet.energy * 0.72);
        this.pendingJet = null;
      }
    }

    // Detect surface crossing (Breach or Height-Dependent Plunge!)
    const nowSubmerged = this.pos[1] <= 0.0;
    if (this.wasSubmerged && !nowSubmerged) {
      this.events.breached = true;
      const breachEnergy = Math.min(1.6, 0.45 + Math.abs(this.vel[1]) * 0.08);
      this.splashEnergy = breachEnergy;
      this.peakAltitude = this.pos[1];
      this.addRipple(this.pos[0], this.pos[2], time, breachEnergy * 0.95);
      this.spawnSplashBurst(this.pos[0], this.pos[2], breachEnergy, true);
    } else if (!this.wasSubmerged && nowSubmerged) {
      this.events.plunged = true;
      // Realistic liquid impact energy scales strongly with fall height (peakAltitude) & vertical entry speed!
      const impactSpeed = Math.abs(this.vel[1]);
      const heightEnergy = Math.sqrt(Math.max(0, this.peakAltitude)) * 0.48;
      const impact = Math.max(0.32, Math.min(2.4, heightEnergy + impactSpeed * 0.095));

      this.splashEnergy = Math.max(this.splashEnergy, impact);
      this.addRipple(this.pos[0], this.pos[2], time, impact * 1.15);
      this.spawnSplashBurst(this.pos[0], this.pos[2], impact, false);

      // Schedule secondary central Worthington liquid jet for medium/high falls
      if (impact > 0.75) {
        this.pendingJet = {
          x: this.pos[0],
          z: this.pos[2],
          energy: impact,
          delay: 0.16
        };
      }

      // Realistic hydrodynamic penetration: higher falls carry the fish deeper before buoyancy slows it
      this.vel[1] *= 0.58;
      this.peakAltitude = 0;
    }
    this.wasSubmerged = nowSubmerged;
    this.splashEnergy *= Math.pow(0.08, dt);

    // Compute pitch smoothly from velocity vector
    const horizSpd = Math.hypot(this.vel[0], this.vel[2]) || 1;
    const targetPitch = Math.max(-0.78, Math.min(0.78, Math.atan2(this.vel[1], horizSpd)));
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 8.0);

    // Undulation phase: brisk in water, serene slow shimmer while gliding
    const swimFreq = nowSubmerged ? (5.5 + this.speed * 0.55) : (2.2 + this.speed * 0.12);
    this.swimPhase += swimFreq * dt;

    // Smooth contemplative camera:
    // - Underwater/surface: serene 3rd-person view showing the crystal fish & mirror ocean
    // - Airborne leap/glide: pulls close (near 1st-person over the wings) and tilts upward to showcase the dynamic night sky!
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

    // Update realistic liquid splash droplets (gravity + aerodynamic drag + water absorption)
    let activeCount = 0;
    for (let i = 0; i < this.maxParticles; i++) {
      const p = this.particles[i];
      if (p.life <= 0) continue;
      p.life -= dt;
      if (p.life <= 0) continue;
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - 9.8 * dt; // True gravity for realistic liquid arc!
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      // Droplets merge cleanly back into the liquid surface when falling below y = 0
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
      this.particleBuffer[off + 4] = alpha * 0.85;
      this.particleBuffer[off + 5] = p.r;
      this.particleBuffer[off + 6] = p.g;
      this.particleBuffer[off + 7] = p.b;
      activeCount++;
    }
    this.activeParticles = activeCount;
  }

  getModelMatrix(out) {
    // Model = Translate(pos) * RotY(yaw) * RotX(-pitch) * RotZ(roll)
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    const cp = Math.cos(-this.pitch), sp = Math.sin(-this.pitch);
    const cr = Math.cos(this.roll), sr = Math.sin(this.roll);

    // R = Ry * Rx * Rz (column-major for WebGL)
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
