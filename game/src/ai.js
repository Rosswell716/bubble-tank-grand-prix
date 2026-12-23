// ai.js — the seven computer drivers. They chase a point ahead on the racing line with a
// personal lateral bias, brake into corners by upcoming curvature, use items sensibly,
// dodge mines and rubber-band gently against the player so eight-kart races stay close.

import { clamp, lerp, angDiff, dist, mulberry32 } from './util.js';

export class AIDriver {
  constructor(kart, track) {
    this.kart = kart;
    this.track = track;
    // Seeded per driver: the same race seed always unfolds the same way.
    this.rng = mulberry32(0xace11 + kart.index * 613);
    this.bias = (this.rng() - 0.5) * 46; // preferred lateral offset from the line
    this.biasT = 0;
    this.itemDelay = 0.6 + this.rng() * 1.6;
    this.driftHold = 0;
    this.controls = { throttle: 1, brake: 0, steer: 0, drift: false, item: false };
  }

  update(dt, race, items) {
    const kart = this.kart;
    const track = this.track;
    const c = this.controls;
    if (kart.finished) {
      // Cruise politely after finishing.
      c.throttle = 0.55;
      c.brake = 0;
      c.steer = this.steerToward(race, 260);
      c.drift = false;
      c.item = false;
      return c;
    }

    // Slowly wandering lateral bias keeps karts from stacking into a train.
    this.biasT += dt;
    if (this.biasT > 2.5) {
      this.biasT = 0;
      this.bias = clamp(this.bias + (this.rng() - 0.5) * 40, -52, 52);
    }

    // Look-ahead distance grows with speed; aim along the precomputed racing line.
    const speed = Math.hypot(kart.vx, kart.vy);
    const lookAhead = 130 + speed * 0.52;
    const aimS = ((kart.lastFrac * track.L) + lookAhead) % track.L;
    const q = track.sampleAt(aimS);
    const lineOff = track.line[q.i] ?? 0;
    let targetX = q.x + q.normal.x * (lineOff + this.bias);
    let targetY = q.y + q.normal.y * (lineOff + this.bias);

    // Mine avoidance: nudge the aim point away from armed mines near the path.
    for (const m of items.mines) {
      if (m.owner === kart) continue;
      const d = dist(kart.x, kart.y, m.x, m.y);
      if (d < 210) {
        const away = d < 1 ? 1 : 1 / d;
        targetX += (kart.x - m.x) * away * 90;
        targetY += (kart.y - m.y) * away * 90;
      }
    }

    // Filter current: aim upstream of the flow so the shove does not carry us wide.
    const zones = track.zonesAt(kart.x, kart.y);
    if (zones.current) {
      targetX -= zones.current.fx * 0.3;
      targetY -= zones.current.fy * 0.3;
    }

    c.steer = this.steerTo(targetX, targetY);

    // Corner speed: sample curvature a little further ahead and lift if it is sharp.
    const farS = ((kart.lastFrac * track.L) + lookAhead + 170) % track.L;
    const farQ = track.sampleAt(farS);
    const sharp = farQ.curv + track.curv[(farQ.i + 18) % track.pts.length] * 0.6;
    const skill = kart.roster.skill;
    const wantSpeed = lerp(650, 250, clamp(sharp * 2.4, 0, 1)) * skill;
    c.throttle = speed < wantSpeed ? 1 : 0.25;
    c.brake = speed > wantSpeed * 1.28 ? 0.7 : 0;

    // Drift through sustained corners for the boost, like a player would.
    if (kart.drifting) {
      this.driftHold += dt;
    } else if (sharp > 0.30 && speed > 300 && this.driftHold <= 0 && Math.abs(c.steer) > 0.5) {
      c.drift = true;
      this.driftHold = -0.55; // refractory period
    }
    if (kart.drifting && (sharp < 0.16 || this.driftHold > 1.6)) {
      c.drift = false;
      this.driftHold = 0;
    }
    if (kart.driftState === 'grip' && !c.drift) this.driftHold = Math.max(0, this.driftHold - dt);

    // Rubber-band against the player (subtle: a few percent of pace either way).
    const player = race.karts[race.playerIndex];
    if (player && !player.finished) {
      let gap = kart.progress - player.progress;
      const rb = race.cfgRubber;
      if (gap > rb.ahead / track.L) c.throttle *= rb.slow;
      else if (gap < -rb.behind / track.L) c.throttle = 1;
    }

    // Items: simple, decisive policies per kind.
    c.item = false;
    if (kart.item != null) {
      this.itemDelay -= dt;
      if (this.itemDelay <= 0) {
        const kind = kart.item;
        let fire = false;
        if (kind === 'snail') fire = sharp < 0.22;
        else if (kind === 'shield') fire = true;
        else if (kind === 'ally') fire = true;
        else if (kind === 'mine') {
          let chaser = false;
          for (const o of race.karts) {
            if (o === kart) continue;
            let gap = kart.progress - o.progress;
            if (gap < 0) gap += 3;
            if (gap > 0 && gap < 0.045 && dist(o.x, o.y, kart.x, kart.y) < 320) chaser = true;
          }
          fire = chaser || sharp > 0.3;
        } else if (kind === 'star') {
          for (const o of race.karts) {
            if (o === kart) continue;
            let gap = o.progress - kart.progress;
            if (gap < 0) gap += 3;
            if (gap > 0 && gap < 0.25 && dist(o.x, o.y, kart.x, kart.y) < 720) fire = true;
          }
        }
        if (fire) {
          c.item = true;
          this.itemDelay = 0.6 + this.rng() * 1.8;
        }
      }
    }

    // If off the road badly, steer back to the centerline.
    if (Math.abs(kart.lat ?? 0) > 170) {
      const s0 = kart.lastFrac * track.L;
      const q0 = track.sampleAt(s0);
      c.steer = this.steerTo(q0.x, q0.y);
      c.throttle = 0.8;
    }

    // Screenshot hook, last word: a drift the shot staged stays held, over every
    // corner judgement above, so the frame reliably shows sparks and slide.
    if (kart.shotHoldDrift && kart.driftState === 'drift') c.drift = true;
    return c;
  }

  steerTo(x, y) {
    const kart = this.kart;
    const want = Math.atan2(y - kart.y, x - kart.x);
    const d = angDiff(want, kart.heading);
    return clamp(d * 3.2, -1, 1);
  }

  steerToward(race, look) {
    const track = this.track;
    const q = track.sampleAt(((this.kart.lastFrac * track.L) + look) % track.L);
    return this.steerTo(q.x, q.y);
  }
}

/**
 * Autopilot used by attract mode and screenshots: a competent, safe driver with no items
 * of its own, so the same seed always renders the same scene.
 */
export class Autopilot {
  constructor(kart, track, opts = {}) {
    this.kart = kart;
    this.track = track;
    this.opts = opts;
    this.driver = new AIDriver(kart, track);
  }

  update(dt, race, items) {
    const c = this.driver.update(dt, race, items);
    c.item = false; // autopilot never fires items
    return c;
  }
}
