// race.js — the running grand prix: grid placement, the countdown, eight karts updating
// in lockstep, live standings, lap events, finish detection and the results table. It owns
// particles too, since they are born from gameplay events.

import { CFG } from './config.js';
import { Kart } from './kart.js';
import { ItemSystem } from './items.js';
import { AIDriver } from './ai.js';
import { mulberry32, clamp } from './util.js';

const COUNTDOWN_SEC = 3.4;

export class Race {
  constructor(track, opts = {}) {
    this.track = track;
    this.opts = opts;
    this.seedNum = opts.seed ?? 20261223;
    this.rng = mulberry32(this.seedNum);
    // A separate stream for look-only effects (spray, ambient), so gameplay randomness
    // (roulette, spins) follows exactly the sequence it would have without them.
    this.vrng = mulberry32((this.seedNum ^ 0x9e3779b9) >>> 0);
    this.time = 0;
    this.countdown = COUNTDOWN_SEC;
    this.state = 'countdown'; // countdown | racing | done
    this.events = [];
    this.particles = [];
    this.banners = [];
    this.cfgRubber = CFG.rubber;
    this.finishOrder = [];
    this.playerFinishedAt = null;

    // Build the field: roster order is grid order reversed — the player starts 8th.
    this.karts = [];
    const gridOrder = [...CFG.roster].reverse(); // player (index 0 in roster) at the back
    gridOrder.forEach((entry, i) => {
      const kart = new Kart(entry, i);
      this.karts.push(kart);
    });
    this.playerIndex = this.karts.findIndex((k) => k.roster.player);

    this.items = new ItemSystem(track, () => this.rng());
    this.drivers = new Map();
    for (const kart of this.karts) {
      if (!kart.roster.player) this.drivers.set(kart, new AIDriver(kart, track));
    }
    if (opts.autopilot) {
      // Screenshot / attract mode: the player kart is driven too.
      const player = this.karts[this.playerIndex];
      this.drivers.set(player, new AIDriver(player, track));
    }
    this.playerDriver = this.drivers.get(this.karts[this.playerIndex]) ?? null;

    this.placeGrid();
  }

  /** Stagger the eight karts on the starting grid behind the finish line. */
  placeGrid() {
    const track = this.track;
    // Finish line arc position: a fixed fraction chosen on the bottom straight.
    const finishFrac = CFG.finishFrac;
    this.finishS = finishFrac * track.L;
    this.karts.forEach((kart, i) => {
      const row = Math.floor(i / 2);
      const col = i % 2 === 0 ? -1 : 1;
      const s = this.finishS - 150 - row * 165;
      const q = track.sampleAt(((s % track.L) + track.L) % track.L);
      const lat = col * 52;
      kart.placeAt(q.x + q.normal.x * lat, q.y + q.normal.y * lat, q.angle);
      kart.lastFrac = (((s % track.L) + track.L) % track.L) / track.L;
      // Behind the line: negative progress until the first crossing starts lap 1.
      kart.lastPos = (kart.lastFrac - finishFrac + 1) % 1;
      kart.progress = kart.lastPos - 1;
      kart.lastSeg = q.i;
      kart.lapStart = 0;
    });
  }

  onEvent(kind, kart, data) {
    this.events.push({ kind, kart, data, t: this.time });
  }

  onLap(kart) {
    if (kart.finished) return;
    if (kart.lap >= CFG.laps) {
      this.finishKart(kart);
    } else if (kart.lap === CFG.laps - 1) {
      // One banner for the player alone: an AI kart starting its last lap raises no
      // banner, so two "FINAL LAP" texts can never stack into a ghost image.
      if (kart.roster.player) this.pushBanner('FINAL LAP!', kart);
      this.onEvent('finallap', kart);
    }
  }

  /** Show a banner, replacing any earlier one with the same words. */
  pushBanner(text, kart) {
    this.banners = this.banners.filter((b) => b.text !== text);
    this.banners.push({ text, t: 0, big: true, kart });
  }

  finishKart(kart) {
    kart.finished = true;
    kart.finishTime = this.time;
    kart.place = this.finishOrder.length + 1;
    this.finishOrder.push(kart);
    if (kart.roster.player) {
      this.playerFinishedAt = this.time;
      this.pushBanner('FINISH!', kart);
    }
    this.onEvent('finish', kart, kart.place);
  }

  finishRoulette(kart) {
    const place = kart.place ?? this.standings().indexOf(kart) + 1;
    kart.item = this.items.rollFor(kart, place, this.karts.length);
    this.onEvent('itemget', kart, kart.item);
  }

  standings() {
    const sorted = [...this.karts];
    sorted.sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    sorted.forEach((k, i) => {
      k.place = i + 1;
    });
    return sorted;
  }

  /** Deterministic per-frame particle helper. */
  spawnBurst(x, y, kind) {
    const n = kind === 'minepop' || kind === 'starhit' ? 16 : 8;
    for (let i = 0; i < n; i += 1) {
      const a = this.rng() * Math.PI * 2;
      const sp = 60 + this.rng() * 180;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        age: 0, life: 0.5 + this.rng() * 0.4, size: 3 + this.rng() * 5, kind,
      });
    }
  }

  update(dt, playerControls) {
    if (this.state === 'countdown') {
      this.countdown -= dt;
      const n = Math.ceil(this.countdown);
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n >= 1 && n <= 3) this.onEvent('count', null, n);
        if (n <= 0) {
          this.onEvent('go', null);
          this.pushBanner('GO!', null);
        }
      }
      if (this.countdown <= 0) this.state = 'racing';
      // Karts hold still; only ambient bits move.
      this.updateAmbient(dt);
      return;
    }
    this.time += dt;

    // Drive each kart: the player by controls (or autopilot), the rest by their drivers.
    for (const kart of this.karts) {
      let controls;
      const driver = this.drivers.get(kart);
      if (kart.roster.player && !this.opts.autopilot && !(this.playerFinishedAt != null)) {
        controls = playerControls;
      } else if (kart.roster.player && this.playerFinishedAt != null && !this.opts.autopilot) {
        // After the player's finish, an autopilot cruises their kart while results show.
        if (!this.postDriver) this.postDriver = new AIDriver(kart, this.track);
        controls = this.postDriver.update(dt, this, this.items);
      } else if (driver) {
        controls = driver.update(dt, this, this.items);
      } else {
        controls = playerControls;
      }
      if (controls && controls.item) this.items.use(kart, this.karts, this);
      kart.update(dt, this.state === 'racing' ? controls : { ...controls, throttle: 0, brake: 1 }, this.track, this);
    }

    // Soft kart-vs-kart collisions: push apart, share a little momentum.
    const r = CFG.physics.kartRadius * 2;
    for (let i = 0; i < this.karts.length; i += 1) {
      for (let j = i + 1; j < this.karts.length; j += 1) {
        const a = this.karts[i];
        const b = this.karts[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < r * r && d2 > 0.01) {
          const d = Math.sqrt(d2);
          const nx = dx / d;
          const ny = dy / d;
          const push = (r - d) * 0.5;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
          const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
          if (rel < 0) {
            const imp = rel * 0.42;
            a.vx += nx * imp;
            a.vy += ny * imp;
            b.vx -= nx * imp;
            b.vy -= ny * imp;
            if (rel < -220) this.onEvent('bump', a);
          }
        }
      }
    }

    this.items.update(dt, this.karts, this.track, this);
    this.standings();
    this.updateAmbient(dt);

    // Trail particles for drifting / boosting / offroad karts, plus water spray thrown
    // up by the wheels of anything moving fast (all from the visual stream).
    for (const kart of this.karts) {
      const spd = Math.hypot(kart.vx, kart.vy);
      if (kart.drifting && this.vrng() < 0.85) {
        const back = 26;
        const bx = kart.x - Math.cos(kart.heading) * back;
        const by = kart.y - Math.sin(kart.heading) * back;
        this.particles.push({
          x: bx, y: by, vx: (this.vrng() - 0.5) * 40, vy: (this.vrng() - 0.5) * 40 - 20,
          age: 0, life: 0.5 + this.vrng() * 0.3, size: 3 + this.vrng() * 4, kind: 'drift',
        });
      }
      if (kart.boostVis > 0.4 && this.vrng() < 0.9) {
        const back = 30;
        this.particles.push({
          x: kart.x - Math.cos(kart.heading) * back + (this.vrng() - 0.5) * 14,
          y: kart.y - Math.sin(kart.heading) * back + (this.vrng() - 0.5) * 14,
          vx: -Math.cos(kart.heading) * 120, vy: -Math.sin(kart.heading) * 120,
          age: 0, life: 0.35, size: 5 + this.vrng() * 5, kind: 'boost',
        });
      }
      if (kart.offroadVis > 0 && spd > 120 && this.vrng() < 0.5) {
        this.particles.push({
          x: kart.x, y: kart.y, vx: (this.vrng() - 0.5) * 60, vy: (this.vrng() - 0.5) * 60,
          age: 0, life: 0.4, size: 3 + this.vrng() * 4, kind: 'sand',
        });
      }
      if (spd > 240 && this.vrng() < clamp(spd / 900, 0.2, 0.8)) {
        // Spray from the rear wheels, flung sideways and slightly back.
        const fwd = { x: Math.cos(kart.heading), y: Math.sin(kart.heading) };
        const side = this.vrng() < 0.5 ? 1 : -1;
        const bx = kart.x - fwd.x * 20 - fwd.y * 18 * side;
        const by = kart.y - fwd.y * 20 + fwd.x * 18 * side;
        const kick = 60 + spd * 0.25;
        this.particles.push({
          x: bx, y: by,
          vx: -fwd.x * kick * 0.5 + fwd.y * kick * side, vy: -fwd.y * kick * 0.5 - fwd.x * kick * side,
          age: 0, life: 0.3 + this.vrng() * 0.25, size: 2.5 + this.vrng() * 3.5, kind: 'spray',
        });
      }
    }
    // Cap the particle pool.
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);

    // Once the player has finished, end the race shortly after everyone else settles.
    if (this.playerFinishedAt != null && this.time - this.playerFinishedAt > 2.2) {
      if (this.finishOrder.length >= this.karts.length || this.time - this.playerFinishedAt > 10) {
        this.state = 'done';
      }
    }
  }

  updateAmbient(dt) {
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.kind === 'drift' || p.kind === 'boost') p.vy -= 26 * dt; // bubbles rise
      if (p.age > p.life) this.particles.splice(i, 1);
    }
    for (let i = this.banners.length - 1; i >= 0; i -= 1) {
      this.banners[i].t += dt;
      if (this.banners[i].t > 2.2) this.banners.splice(i, 1);
    }
    this.events = this.events.splice(-24);
  }

  /** True when the race can show its results panel. */
  get resultsReady() {
    return this.playerFinishedAt != null;
  }

  /** Final standings for the results screen, unfinished karts ranked by progress. */
  results() {
    return this.standings();
  }
}
