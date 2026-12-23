// kart.js — one racer: arcade physics with a drift state machine, boost tiers, spins,
// shields, and lap/sector bookkeeping. A kart never decides anything itself: it integrates
// a Controls object {throttle, brake, steer, drift, item} produced by input.js or ai.js.

import { CFG } from './config.js';
import { TAU, clamp, lerp, angDiff } from './util.js';

const PH = CFG.physics;

export class Kart {
  constructor(rosterEntry, index) {
    this.roster = rosterEntry;
    this.index = index;
    this.name = rosterEntry.name;
    this.color = rosterEntry.color;
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.heading = 0;
    this.steerVis = 0; // visual front-wheel angle
    this.speed = 0; // signed forward speed (derived each step)

    // Drift state machine: 'grip' | 'hop' | 'drift'
    this.driftState = 'grip';
    this.driftDir = 0;
    this.driftCharge = 0;
    this.hopT = 0;

    // Timers, in seconds remaining.
    this.boostT = 0;
    this.boostPower = 1;
    this.spinT = 0;
    this.invulnT = 0;
    this.slickT = 0;
    this.shieldT = 0;
    this.allyT = 0;
    this.hitFlash = 0;

    // Race bookkeeping.
    this.progress = 0; // unwrapped lap progress (lap + fraction)
    this.lastFrac = 0;
    this.lastPos = 0;
    this.lastSeg = null;
    this.sectorA = false;
    this.sectorB = false;
    this.lap = 0; // completed laps
    this.lapStart = 0;
    this.lapTimes = [];
    this.bestLap = null;
    this.finished = false;
    this.finishTime = null;
    this.place = index + 1;
    this.item = null;
    this.rouletteT = 0;

    // Feedback for render/audio.
    this.boostVis = 0;
    this.driftVis = 0;
    this.offroadVis = 0;
    this.slickVis = 0;
    this.wobble = 0;
    this.airT = 0;
    // Foam wake trail (visual only): recent positions, newest last.
    this.wake = [];
    this.wakeTick = 0;
  }

  /** Place a kart on the grid at arc position s with lateral offset and facing angle. */
  placeAt(x, y, angle) {
    this.x = x;
    this.y = y;
    this.heading = angle;
    this.vx = 0;
    this.vy = 0;
  }

  get drifting() {
    return this.driftState === 'drift';
  }

  get spinning() {
    return this.spinT > 0;
  }

  /** Integrate one fixed step. `world` is {track} plus race hooks (applySpin etc.). */
  update(dt, controls, track, race) {
    const stats = this.roster.stats;

    // ---- timers ----
    this.boostT = Math.max(0, this.boostT - dt);
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.slickT = Math.max(0, this.slickT - dt);
    this.shieldT = Math.max(0, this.shieldT - dt);
    this.hitFlash = Math.max(0, this.hitFlash - dt);
    this.allyT = Math.max(0, this.allyT - dt);
    this.boostVis = Math.max(0, this.boostVis - dt * 2.5);
    this.wobble *= Math.exp(-6 * dt);

    if (this.rouletteT > 0) {
      this.rouletteT -= dt;
      if (this.rouletteT <= 0 && this.item === null) {
        race.finishRoulette(this);
      }
    }

    // ---- spin-out: exactly one full rotation, then a beat of recovery ----
    if (this.spinT > 0) {
      const spinTotal = TAU / PH.spinTime;
      this.heading += spinTotal * dt * (this.spinDir ?? 1);
      this.spinT -= dt;
      const drag = Math.exp(-1.8 * dt);
      this.vx *= drag;
      this.vy *= drag;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.updateProgress(track, race);
      return;
    }

    // ---- where are we / what's under us ----
    const prog = track.progressAt(this.x, this.y, this.lastSeg);
    this.lastSeg = prog.seg ?? this.lastSeg;
    this.onShortcut = prog.onShortcut;
    this.lat = prog.lat;
    const surface = track.surfaceOf(prog);
    const zones = track.zonesAt(this.x, this.y);
    this.offroadVis = surface === 2 ? 1 : 0;
    this.slickVis = zones.slick ? 1 : 0;

    if (zones.slick && this.slickT <= 0 && !this.drifting) {
      this.slickT = 0.75;
      this.wobble = (race.rng() - 0.5) * 0.6;
      race.onEvent('slick', this);
    }
    if (zones.boost) {
      if (this.boostVis < 0.35) race.onEvent('strip', this);
      this.boostVis = 1;
    }

    // ---- forward dynamics ----
    let maxSpeed = PH.maxSpeed * stats.top;
    let accel = PH.accel * stats.accel;
    if (surface === 2) { // tank floor sand
      maxSpeed *= PH.offroadMax;
      accel *= PH.offroadAccel;
    } else if (surface === 1) { // castle passage sand — quicker than full offroad
      maxSpeed *= 0.86;
      accel *= 0.9;
    }
    const boosting = this.boostT > 0 || this.allyT > 0;
    if (this.boostT > 0) {
      maxSpeed *= this.boostPower;
      accel *= 1.9;
    }
    if (this.allyT > 0) {
      maxSpeed *= 1.42;
      accel *= 2.4;
    }
    if (zones.boost) {
      maxSpeed = Math.max(maxSpeed, PH.maxSpeed * PH.boostStripMax);
      accel = Math.max(accel, PH.boostStripAccel);
      this.boostVis = 1;
    }

    // Steering authority falls a little at speed; drift multiplies it.
    const spd = Math.hypot(this.vx, this.vy);
    const speedFactor = clamp(spd / 190, 0, 1);
    const steer = clamp(controls.steer, -1, 1);
    this.steerVis = lerp(this.steerVis, steer, clamp(14 * dt, 0, 1));
    let yaw = steer * PH.steerRate * stats.handling * speedFactor * (1 - PH.steerFade * clamp(spd / maxSpeed, 0, 1));

    // ---- drift state machine ----
    if (this.driftState === 'grip') {
      if (controls.drift && Math.abs(steer) > 0.22 && spd > 250 && surface !== 2) {
        this.driftState = 'hop';
        this.hopT = PH.hopTime;
        this.airT = 0.28;
        race.onEvent('hop', this);
      }
    } else if (this.driftState === 'hop') {
      this.hopT -= dt;
      yaw = steer * PH.steerRate * 0.4 * speedFactor;
      if (this.hopT <= 0) {
        this.driftState = 'drift';
        this.driftDir = Math.sign(steer) || 1;
        this.driftCharge = 0;
      }
    } else if (this.driftState === 'drift') {
      this.driftCharge += dt * (1 + 0.5 * Math.max(0, steer * this.driftDir));
      // While drifting the kart keeps carving into its drift direction even with the
      // stick neutral; steering modulates between carving hard and holding wide.
      const carve = 0.55 + 0.45 * clamp(steer * this.driftDir, -1, 1);
      yaw = this.driftDir * PH.steerRate * carve * stats.handling * clamp(spd / 260, 0, 1) * 1.18;
      this.driftVis = Math.min(1, this.driftCharge / PH.driftTiers[2]);
      if (!controls.drift || spd < 150) {
        // Release: tiered boost.
        const tiers = PH.driftTiers;
        let tier = -1;
        if (this.driftCharge >= tiers[1]) tier = 2;
        else if (this.driftCharge >= tiers[0]) tier = 1;
        else if (this.driftCharge > 0.3) tier = 0;
        if (tier >= 0) {
          const b = PH.driftBoost[tier];
          this.boostT = Math.max(this.boostT, b.time);
          this.boostPower = b.power;
          this.boostVis = 1;
          race.onEvent('driftboost', this, tier);
        }
        this.driftState = 'grip';
        this.driftDir = 0;
        this.driftVis = 0;
      }
    }
    this.airT = Math.max(0, this.airT - dt);

    // Ally tow: gently steer along the racing line while active.
    if (this.allyT > 0) {
      const aim = track.sampleAt((prog.frac + 0.045) % 1);
      const want = Math.atan2(aim.y - this.y, aim.x - this.x);
      const d = angDiff(want, this.heading);
      yaw = clamp(d * 6, -PH.steerRate * 1.3, PH.steerRate * 1.3);
    }

    this.heading += yaw * dt * (this.slickT > 0 ? 0.45 : 1);

    // ---- throttle & brake ----
    const fwd = { x: Math.cos(this.heading), y: Math.sin(this.heading) };
    let fSpeed = this.vx * fwd.x + this.vy * fwd.y;
    if (controls.throttle > 0) {
      const headroom = clamp(1 - fSpeed / maxSpeed, 0, 1);
      fSpeed += accel * controls.throttle * headroom * dt;
    } else if (controls.brake > 0) {
      if (fSpeed > 30) fSpeed -= PH.brake * controls.brake * dt;
      else fSpeed = Math.max(-PH.reverseMax, fSpeed - PH.accel * 0.6 * controls.brake * dt);
    } else {
      fSpeed *= Math.exp(-0.55 * dt); // engine braking
    }
    if (fSpeed > maxSpeed && !(zones.boost && fSpeed <= maxSpeed)) {
      fSpeed = lerp(fSpeed, maxSpeed, clamp(2.2 * dt, 0, 1)); // soft cap
    }
    fSpeed *= Math.exp(-(surface === 2 ? PH.sandRoll : 0) * dt);

    // ---- lateral grip: decompose, damp the sideways part ----
    let latSpeed = this.vx * -fwd.y + this.vy * fwd.x;
    let grip = PH.gripRoad;
    if (this.driftState === 'drift') grip = PH.gripDrift;
    if (this.slickT > 0) grip = Math.min(grip, PH.gripSlick);
    if (surface === 2) grip *= 0.8;
    latSpeed *= Math.exp(-grip * dt);
    if (this.driftState === 'drift') {
      // A drifting kart bleeds a bit of forward speed into slide.
      const bleed = clamp(Math.abs(latSpeed) / 420, 0, 0.5);
      fSpeed *= Math.exp(-0.35 * bleed * dt);
      latSpeed += -this.driftDir * 26 * dt * clamp(fSpeed / 400, 0, 1);
    }

    this.vx = fwd.x * fSpeed + -fwd.y * latSpeed;
    this.vy = fwd.y * fSpeed + fwd.x * latSpeed;

    // External forces: filter current.
    if (zones.current) {
      this.vx += zones.current.fx * dt;
      this.vy += zones.current.fy * dt;
    }

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.speed = fSpeed;

    // Wake trail: drop a point every few steps when moving.
    this.wakeTick += dt;
    if (this.wakeTick > 0.033 && spd > 50) {
      this.wakeTick = 0;
      this.wake.push({ x: this.x, y: this.y });
      if (this.wake.length > 16) this.wake.shift();
    } else if (spd <= 50 && this.wake.length > 0 && this.wakeTick > 0.2) {
      this.wake.shift();
    }

    // ---- glass walls & castle towers ----
    this.collideWalls(race);

    // ---- lap bookkeeping ----
    this.updateProgress(track, race);
  }

  collideWalls(race) {
    const t = CFG.tank;
    const r = PH.kartRadius;
    const left = t.x + t.wall;
    const right = t.x + t.w - t.wall;
    const top = t.y + t.wall;
    const bottom = t.y + t.h - t.wall;
    let hit = 0;
    if (this.x < left + r) { this.x = left + r; this.vx = Math.abs(this.vx) * 0.35; hit = Math.abs(this.vx); }
    if (this.x > right - r) { this.x = right - r; this.vx = -Math.abs(this.vx) * 0.35; hit = Math.abs(this.vx); }
    if (this.y < top + r) { this.y = top + r; this.vy = Math.abs(this.vy) * 0.35; hit = Math.abs(this.vy); }
    if (this.y > bottom - r) { this.y = bottom - r; this.vy = -Math.abs(this.vy) * 0.35; hit = Math.abs(this.vy); }
    // Castle gatehouse: two keeps north and south of the passage — the shortcut's road
    // threads the gap between them, under the decorative overhead arch (no collision).
    const c = CFG.castle;
    const towers = [
      [c.x - 130, 1275, 58], [c.x - 130, 1565, 58],
      [c.x + 130, 1275, 58], [c.x + 130, 1565, 58],
    ];
    for (const [tx, ty, tr] of towers) {
      const dx = this.x - tx;
      const dy = this.y - ty;
      const d = Math.hypot(dx, dy);
      if (d < tr + r && d > 0.01) {
        const nx = dx / d;
        const ny = dy / d;
        this.x = tx + nx * (tr + r);
        this.y = ty + ny * (tr + r);
        const vn = this.vx * nx + this.vy * ny;
        if (vn < 0) {
          this.vx -= vn * nx * 1.4;
          this.vy -= vn * ny * 1.4;
          hit = Math.max(hit, -vn);
        }
      }
    }
    if (hit > 320 && this.invulnT <= 0) race.onEvent('wall', this);
  }

  /** Track lap progress with wrap handling and sector validation. */
  updateProgress(track, race) {
    const prog = track.progressAt(this.x, this.y, this.lastSeg);
    this.lastSeg = prog.seg ?? this.lastSeg;
    this.lastFrac = prog.frac;
    // Lap position is measured from the painted start/finish line, so every kart —
    // from whatever grid slot it started — completes a lap at that same line.
    let pos = prog.frac - CFG.finishFrac;
    if (pos < 0) pos += 1;
    let delta = pos - this.lastPos;
    if (delta < -0.5) delta += 1;
    if (delta > 0.5) delta -= 1;
    const prevProgress = this.progress;
    // No clamp at zero: a kart on the grid sits a little behind the line, in
    // negative progress, and that offset is what puts every lap boundary on the line.
    this.progress = Math.max(-1, this.progress + delta);
    this.lastPos = pos;

    // Sector flags must both be set before the line counts a lap.
    for (let k = 0; k < track.sectors.length; k += 1) {
      const mark = (track.sectors[k] - CFG.finishFrac + 1) % 1;
      if (crossedMark(prevProgress, this.progress, Math.floor(prevProgress) + mark)) {
        if (k === 0) this.sectorA = true;
        else this.sectorB = true;
      }
    }
    if (!this.finished && this.progress >= this.lap + 1 && this.sectorA && this.sectorB) {
      this.lap += 1;
      this.sectorA = false;
      this.sectorB = false;
      const lapTime = race.time - this.lapStart;
      if (this.lap > 0 && lapTime > 3) {
        this.lapTimes.push(lapTime);
        if (this.bestLap == null || lapTime < this.bestLap) this.bestLap = lapTime;
      }
      this.lapStart = race.time;
      race.onLap(this);
    } else if (this.progress >= this.lap + 1.6) {
      // Somehow crossed without sectors (should not happen): resync defensively.
      this.lap = Math.floor(this.progress);
      this.sectorA = this.sectorB = true;
    }
  }

  /** Start a spin-out (mine or star): one clean 360° unless shielded. Returns true if hit. */
  spinOut(race) {
    if (this.invulnT > 0 || this.spinT > 0) return false;
    if (this.shieldT > 0) {
      this.shieldT = 0;
      this.invulnT = 1.0;
      this.hitFlash = 0.4;
      race.onEvent('shieldblock', this);
      return false;
    }
    this.spinT = PH.spinTime + PH.spinRecover * 0.4;
    this.spinDir = race.rng() < 0.5 ? -1 : 1;
    this.invulnT = PH.spinTime + PH.invulnTime;
    this.hitFlash = 0.5;
    this.boostT = 0;
    this.allyT = 0;
    this.driftState = 'grip';
    this.driftVis = 0;
    const k = PH.spinSpeedKeep;
    this.vx *= k;
    this.vy *= k;
    race.onEvent('spin', this);
    return true;
  }

  giveBoost(power, time) {
    this.boostPower = power;
    this.boostT = Math.max(this.boostT, time);
    this.boostVis = 1;
  }
}

/** Did the half-open progress interval [a,b) cross the value m? */
function crossedMark(a, b, m) {
  return a < m && b >= m;
}
