// items.js — power pearls, the roulette, mines and thrown stars. Owns every item effect:
// pickups on the track, who rolls what, and the hazards a used item leaves behind.

import { CFG } from './config.js';
import { itemWeights } from './config.js';
import { dist } from './util.js';

/** A pearl triplet on the track that respawns a few seconds after being collected. */
class PearlSpot {
  constructor(base) {
    this.base = base;
    this.pearls = [];
    this.respawnT = 0;
    this.reset();
  }

  reset() {
    this.pearls = [{}, {}, {}];
    this.layout();
  }

  /** Lay the three pearls in a short arc along the road at this spot. */
  layout() {
    const b = this.base;
    for (let i = 0; i < 3; i += 1) {
      this.pearls[i] = { x: b.x + (b.dx ?? 0) * (i - 1) * 46, y: b.y + (b.dy ?? 0) * (i - 1) * 46, taken: false, bob: i * 0.6 };
    }
  }

  update(dt) {
    if (this.allTaken()) {
      this.respawnT -= dt;
      if (this.respawnT <= 0) this.reset();
    }
  }

  allTaken() {
    return this.pearls.every((p) => p.taken);
  }
}

export class ItemSystem {
  constructor(track, rng) {
    this.track = track;
    this.rng = rng;
    this.spots = [];
    this.mines = [];
    this.stars = [];

    // Lay out each configured spot with a tangent so pearls string along the road.
    for (const spot of track.pearls) {
      const base = { x: spot.x, y: spot.y };
      let dx = 1;
      let dy = 0;
      if (spot.onShortcut) {
        const i = spot.idx;
        const t = track.shortcut.tan[i] ?? { x: 1, y: 0 };
        dx = t.x;
        dy = t.y;
      } else {
        const t = track.tan[spot.i] ?? { x: 1, y: 0 };
        dx = t.x;
        dy = t.y;
      }
      base.dx = dx;
      base.dy = dy;
      this.spots.push(new PearlSpot(base));
    }
  }

  /** Roll an item for a kart given its current place. */
  rollFor(kart, place, total) {
    const w = itemWeights(place, total);
    let sum = 0;
    for (const k of Object.keys(w)) sum += w[k];
    let pick = this.rng() * sum;
    for (const k of Object.keys(w)) {
      pick -= w[k];
      if (pick <= 0) return k;
    }
    return 'snail';
  }

  update(dt, karts, track, race) {
    for (const spot of this.spots) spot.update(dt);

    // Pearl pickups.
    for (const spot of this.spots) {
      if (spot.allTaken()) continue;
      for (const kart of karts) {
        if (kart.item != null || kart.rouletteT > 0 || kart.finished) continue;
        for (const p of spot.pearls) {
          if (p.taken) continue;
          if (dist(kart.x, kart.y, p.x, p.y) < 30) {
            p.taken = true;
            if (spot.allTaken()) spot.respawnT = CFG.pearlRespawnSec;
            kart.rouletteT = CFG.rouletteSec;
            kart.rouletteFrom = race.time;
            race.spawnBurst(p.x, p.y, 'pearlget');
            race.onEvent('pickup', kart);
          }
        }
      }
    }

    // Mines: sit, pulse, and spin the first kart that touches one.
    for (let i = this.mines.length - 1; i >= 0; i -= 1) {
      const m = this.mines[i];
      m.age += dt;
      m.arm = Math.min(1, m.arm + dt * 2);
      let dead = m.age > CFG.mineLifetime;
      if (m.age > 0.5) {
        for (const kart of karts) {
          if (kart === m.owner && m.age < 2.5) continue; // grace for the dropper
          if (dist(kart.x, kart.y, m.x, m.y) < 34) {
            if (kart.spinOut(race)) {
              race.spawnBurst(m.x, m.y, 'minepop');
            }
            dead = true;
            break;
          }
        }
      }
      if (dead) this.mines.splice(i, 1);
    }

    // Stars: fly forward, home mildly onto the next kart ahead, spin on hit.
    for (let i = this.stars.length - 1; i >= 0; i -= 1) {
      const st = this.stars[i];
      st.age += dt;
      if (st.target && !st.target.finished) {
        const want = Math.atan2(st.target.y - st.y, st.target.x - st.x);
        let d = (want - st.a) % (Math.PI * 2);
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        st.a += Math.max(-4.2 * dt, Math.min(4.2 * dt, d));
      }
      st.x += Math.cos(st.a) * CFG.starSpeed * dt;
      st.y += Math.sin(st.a) * CFG.starSpeed * dt;
      let dead = st.age > CFG.starLifetime;
      const t = CFG.tank;
      if (st.x < t.x || st.x > t.x + t.w || st.y < t.y || st.y > t.y + t.h) dead = true;
      if (!dead) {
        for (const kart of karts) {
          if (kart === st.owner) continue;
          if (dist(kart.x, kart.y, st.x, st.y) < 34) {
            if (kart.spinOut(race)) {
              race.spawnBurst(st.x, st.y, 'starhit');
            }
            dead = true;
            break;
          }
        }
      }
      if (dead) this.stars.splice(i, 1);
    }
  }

  /** Apply a used item. Returns true when the item actually fired. */
  use(kart, karts, race) {
    const kind = kart.item;
    if (kind == null || kart.rouletteT > 0) return false;
    kart.item = null;
    // A visible pop at the moment of use, right on the kart.
    race.spawnBurst(kart.x, kart.y, kind === 'shield' ? 'shieldpop' : 'boost');
    switch (kind) {
      case 'snail':
        kart.giveBoost(1.3, 1.25);
        race.onEvent('boost', kart);
        return true;
      case 'shield':
        kart.shieldT = CFG.shieldTime;
        race.onEvent('shield', kart);
        return true;
      case 'mine': {
        const back = { x: -Math.cos(kart.heading), y: -Math.sin(kart.heading) };
        this.mines.push({
          x: kart.x + back.x * 55, y: kart.y + back.y * 55, age: 0, arm: 0,
          owner: kart, born: race.time,
        });
        if (this.mines.length > 7) this.mines.shift();
        race.onEvent('dropmine', kart);
        return true;
      }
      case 'star': {
        // Home onto the nearest kart strictly ahead on the road.
        let target = null;
        let bestGap = Infinity;
        for (const other of karts) {
          if (other === kart) continue;
          let gap = other.progress - kart.progress;
          if (gap < 0) gap += 3;
          if (gap > 0 && gap < 0.6 && gap < bestGap) { bestGap = gap; target = other; }
        }
        this.stars.push({ x: kart.x, y: kart.y, a: kart.heading, age: 0, owner: kart, target });
        race.onEvent('starthrow', kart);
        return true;
      }
      case 'ally':
        kart.allyT = CFG.allyTime;
        kart.boostVis = 1;
        race.onEvent('ally', kart);
        return true;
      default:
        return false;
    }
  }
}
