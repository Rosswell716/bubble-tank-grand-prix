// hud.js — the overlay the player reads: lap and position, the item slot with its roulette,
// the drift gauge, speed, the minimap, countdown, banners, plus the title and results screens.

import { CFG } from './config.js';
import { TAU, clamp, ordinal, formatTime } from './util.js';
import { driftTierColor } from './render.js';

const PH = CFG.physics;

export class Hud {
  constructor(track) {
    this.track = track;
    this.minimap = null;
    this.itemFlash = 0;
    this.buildMinimap();
  }

  /** Bake the minimap outline once (track + shortcut + finish tick). */
  buildMinimap() {
    const W = 236;
    const H = 172;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    const sx = (W - 18) / CFG.world.w;
    const sy = (H - 18) / CFG.world.h;
    const s = Math.min(sx, sy);
    const ox = (W - CFG.world.w * s) / 2;
    const oy = (H - CFG.world.h * s) / 2;
    this.mmMap = { s, ox, oy };
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = CFG.roadHalfWidth * 2 * s + 1;
    g.beginPath();
    const pts = this.track.pts;
    g.moveTo(ox + pts[0].x * s, oy + pts[0].y * s);
    for (let i = 2; i < pts.length; i += 2) g.lineTo(ox + pts[i].x * s, oy + pts[i].y * s);
    g.closePath();
    g.stroke();
    g.strokeStyle = 'rgba(255,213,79,0.95)';
    g.lineWidth = CFG.shortcutHalfWidth * 2 * s + 1;
    const sp = this.track.shortcut.pts;
    g.beginPath();
    g.moveTo(ox + sp[0].x * s, oy + sp[0].y * s);
    for (let i = 1; i < sp.length; i += 1) g.lineTo(ox + sp[i].x * s, oy + sp[i].y * s);
    g.stroke();
    // Finish tick.
    const q = this.track.sampleAt(CFG.finishFrac * this.track.L);
    g.strokeStyle = '#ffffff';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(ox + (q.x - q.normal.x * 130) * s, oy + (q.y - q.normal.y * 130) * s);
    g.lineTo(ox + (q.x + q.normal.x * 130) * s, oy + (q.y + q.normal.y * 130) * s);
    g.stroke();
    this.minimap = c;
  }

  worldToMini(x, y) {
    return [this.mmMap.ox + x * this.mmMap.s, this.mmMap.oy + y * this.mmMap.s];
  }

  panel(ctx, x, y, w, h, r = 14) {
    ctx.fillStyle = CFG.palette.hudPanel;
    ctx.strokeStyle = 'rgba(255,255,255,0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
    ctx.stroke();
  }

  update(dt) {
    this.itemFlash = Math.max(0, this.itemFlash - dt * 2);
  }

  draw(ctx, race, view, t, opts = {}) {
    const { w, h } = view;
    if (race) {
      // The results overlay goes down first, so the race HUD stays readable on top of
      // it: every screenshot keeps its lap, position, speed and minimap. Banners stop
      // the moment results show — nothing may sit over the title or the standings.
      if (race.resultsReady && !opts.hideResults) this.drawResults(ctx, race, w, h, t);
      this.drawPosition(ctx, race, w);
      this.drawItemSlot(ctx, race, w, h, t);
      this.drawSpeed(ctx, race, w, h, t);
      this.drawMinimap(ctx, race, w);
      if (!race.resultsReady) this.drawBanners(ctx, race, w, h, t);
      if (race.state === 'countdown') this.drawCountdown(ctx, race, w, h);
    }
  }

  drawPosition(ctx, race, w) {
    const k = race.karts[race.playerIndex];
    const lap = clamp(k.lap + 1, 1, CFG.laps);
    const lapT = race.state === 'racing' ? race.time - k.lapStart : 0;
    // Two separate blocks, so the lap lines, the times and the position badge can
    // never sit on one another: a lap/times panel on the left, a position badge right.
    const x = 22;
    const y = 20;
    // Lap + times: one line each, values right-aligned to a shared edge.
    this.panel(ctx, x, y, 200, 116, 14);
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.fillStyle = CFG.palette.hudText;
    ctx.font = '800 30px system-ui, sans-serif';
    ctx.fillText(`LAP ${lap}/${CFG.laps}`, x + 18, y + 40);
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillText('LAP TIME', x + 18, y + 72);
    ctx.fillText('BEST LAP', x + 18, y + 100);
    ctx.textAlign = 'right';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(formatTime(lapT), x + 182, y + 73);
    ctx.fillStyle = '#ffd94d';
    ctx.fillText(formatTime(k.bestLap), x + 182, y + 101);
    // Position badge: its own panel, the ordinal centred, nothing beside it.
    const bx = x + 210;
    const bw = 104;
    this.panel(ctx, bx, y, bw, 116, 14);
    ctx.strokeStyle = 'rgba(255,217,77,0.55)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(bx, y, bw, 116, 14);
    ctx.stroke();
    const place = k.place ?? 8;
    ctx.textAlign = 'center';
    ctx.font = '900 46px system-ui, sans-serif';
    ctx.fillStyle = place === 1 ? '#ffd94d' : '#ffffff';
    ctx.fillText(ordinal(place).toUpperCase(), bx + bw / 2, y + 66);
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.fillText(`OF ${race.karts.length}`, bx + bw / 2, y + 96);
    ctx.textAlign = 'left';
  }

  drawItemSlot(ctx, race, w, h, t) {
    const k = race.karts[race.playerIndex];
    const size = 92;
    const x = 24;
    const y = h - (size + 26) - 12;
    this.panel(ctx, x, y, size + 26, size + 26, 18);
    const cx = x + 13 + size / 2;
    const cy = y + 13 + size / 2;
    if (k.rouletteT > 0) {
      // Roulette: cycle item icons fast, slowing near the end.
      const kinds = Object.keys(CFG.items);
      const speedT = clamp(k.rouletteT / CFG.rouletteSec, 0, 1);
      const idx = Math.floor(t * (6 + 14 * speedT)) % kinds.length;
      drawItemIcon(ctx, kinds[idx], cx, cy, 40, 0.8);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('...', cx, y + size + 15);
      ctx.textAlign = 'left';
    } else if (k.item) {
      const pulse = 1 + Math.sin(t * 6) * 0.05;
      drawItemIcon(ctx, k.item, cx, cy, 42 * pulse, 1);
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(CFG.items[k.item].label.toUpperCase(), cx, y + size + 15);
      ctx.textAlign = 'left';
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.setLineDash([7, 7]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, 34, 0, TAU);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('NO ITEM', cx, cy + 4);
      ctx.textAlign = 'left';
    }
    // Drift gauge arc around the item slot.
    const charge = k.driftVis;
    if (charge > 0.02) {
      const col = driftTierColor(k.driftCharge, PH.driftTiers);
      ctx.strokeStyle = col;
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, size / 2 + 18, -Math.PI / 2, -Math.PI / 2 + TAU * clamp(charge, 0, 1));
      ctx.stroke();
    }
    // Shield timer chip beside the slot.
    if (k.shieldT > 0) {
      ctx.fillStyle = 'rgba(140,220,255,0.9)';
      ctx.beginPath();
      ctx.arc(x + size + 38, y + 14, 9, 0, TAU);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillText(Math.ceil(k.shieldT) + 's', x + size + 52, y + 19);
    }
  }

  drawSpeed(ctx, race, w, h, t) {
    const k = race.karts[race.playerIndex];
    const kmh = Math.round(Math.hypot(k.vx, k.vy) * 0.5);
    const x = w - 208;
    const y = h - 118;
    this.panel(ctx, x, y, 186, 96, 18);
    ctx.textAlign = 'right';
    ctx.fillStyle = k.boostVis > 0.3 ? '#ffd94d' : '#ffffff';
    ctx.font = '900 46px system-ui, sans-serif';
    ctx.fillText(String(kmh), x + 150, y + 56);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText('km/h', x + 166, y + 78);
    // Boost bar.
    const boost01 = k.boostT > 0 ? clamp(k.boostT / 1.2, 0, 1) : (k.allyT > 0 ? clamp(k.allyT / CFG.allyTime, 0, 1) : 0);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.beginPath();
    ctx.roundRect(x + 18, y + 86, 150, 8, 4);
    ctx.fill();
    if (boost01 > 0) {
      ctx.fillStyle = '#ffd94d';
      ctx.beginPath();
      ctx.roundRect(x + 18, y + 86, 150 * boost01, 8, 4);
      ctx.fill();
    }
    ctx.textAlign = 'left';
  }

  drawMinimap(ctx, race, w) {
    const W = 236;
    const H = 172;
    const x = w - W - 22;
    const y = 20;
    this.panel(ctx, x, y, W, H, 16);
    ctx.drawImage(this.minimap, x, y);
    for (const k of race.karts) {
      const [mx, my] = this.worldToMini(k.x, k.y);
      ctx.beginPath();
      ctx.arc(mx, my, k.roster.player ? 6 : 4.4, 0, TAU);
      ctx.fillStyle = k.roster.player ? '#ffffff' : k.color;
      ctx.fill();
      if (k.roster.player) {
        ctx.strokeStyle = k.color;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
  }

  drawBanners(ctx, race, w, h, t) {
    ctx.textAlign = 'center';
    for (const b of race.banners) {
      const age = b.t;
      const a = age < 0.2 ? age / 0.2 : age > 1.7 ? clamp((2.2 - age) / 0.5, 0, 1) : 1;
      const pop = age < 0.25 ? 1 + (1 - age / 0.25) * 0.25 : 1;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(w / 2, h * 0.3);
      ctx.scale(pop, pop);
      ctx.font = '900 92px system-ui, sans-serif';
      ctx.lineWidth = 8;
      ctx.strokeStyle = 'rgba(10,30,55,0.9)';
      ctx.strokeText(b.text, 0, 0);
      ctx.fillStyle = b.text === 'GO!' ? '#7dff9b' : '#ffd94d';
      ctx.fillText(b.text, 0, 0);
      ctx.restore();
    }
    ctx.textAlign = 'left';
  }

  drawCountdown(ctx, race, w, h) {
    const n = Math.ceil(race.countdown);
    const frac = 1 - (race.countdown - Math.floor(race.countdown));
    // Start lights: one red lamp lights per second of the countdown, then all go green.
    const cx = w / 2;
    const cy = h * 0.3;
    this.panel(ctx, cx - 110, cy - 130, 220, 74, 16);
    for (let i = 0; i < 3; i += 1) {
      const litCount = clamp(4 - n, 0, 3); // 3..2..1 lights a lamp each
      let col = 'rgba(255,255,255,0.22)';
      if (n >= 1 && n <= 3) col = i < litCount ? '#ff5964' : col;
      if (n < 1) col = '#7dff9b';
      ctx.beginPath();
      ctx.arc(cx - 60 + i * 60, cy - 93, 20, 0, TAU);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (n >= 1 && n <= 3) {
      const scale = 1 + (1 - frac) * 0.35;
      ctx.save();
      ctx.translate(cx, cy + 40);
      ctx.scale(scale, scale);
      ctx.globalAlpha = clamp(frac + 0.25, 0, 1);
      ctx.font = '900 150px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 18;
      ctx.strokeStyle = 'rgba(10,30,55,0.9)';
      ctx.strokeText(String(n), 0, 0);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(String(n), 0, 0);
      ctx.restore();
      ctx.textAlign = 'left';
    }
    ctx.textAlign = 'center';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('BUBBLE TANK GRAND PRIX', cx, h - 60);
    ctx.textAlign = 'left';
  }

  // ------------------------------------------------------------------ screens

  drawTitle(ctx, view, t, hover) {
    const { w, h } = view;
    ctx.fillStyle = 'rgba(8,40,66,0.44)';
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    // Logo.
    ctx.save();
    ctx.translate(w / 2, h * 0.26);
    ctx.font = '900 88px system-ui, sans-serif';
    ctx.lineWidth = 20;
    ctx.strokeStyle = 'rgba(10,30,55,0.92)';
    ctx.strokeText(CFG.title, 0, 0);
    const grad = ctx.createLinearGradient(0, -70, 0, 20);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(1, '#9adcf8');
    ctx.fillStyle = grad;
    ctx.fillText(CFG.title, 0, 0);
    ctx.restore();
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText(CFG.subtitle.toUpperCase(), w / 2, h * 0.26 + 46);
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillText('3 laps • 8 karts • drift to boost • grab pearls for items', w / 2, h * 0.26 + 78);

    // Control cards.
    const cardW = 380;
    const cardH = 148;
    const cy = h * 0.56;
    this.panel(ctx, w / 2 - cardW - 16, cy, cardW, cardH, 16);
    this.panel(ctx, w / 2 + 16, cy, cardW, cardH, 16);
    ctx.textAlign = 'center';
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillStyle = '#ffd94d';
    ctx.fillText('KEYBOARD', w / 2 - cardW / 2 - 16, cy + 34);
    ctx.fillText('MOUSE', w / 2 + cardW / 2 + 16, cy + 34);
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    const keys = [
      'W / ↑  accelerate      S / ↓  brake',
      'A D / ← →  steer',
      'SPACE hold in a turn: drift, release: boost',
      'SHIFT  use item      M  mute      P  pause',
    ];
    keys.forEach((line, i) => ctx.fillText(line, w / 2 - cardW / 2 - 16, cy + 62 + i * 22));
    const mouse = [
      'Steer with the cursor',
      'Hold LEFT button: accelerate',
      'Hold RIGHT button: drift',
      'Click the item slot or press SHIFT',
    ];
    mouse.forEach((line, i) => ctx.fillText(line, w / 2 + cardW / 2 + 16, cy + 62 + i * 22));

    // Start button.
    const bw = 340;
    const bh = 74;
    const bx = w / 2 - bw / 2;
    const by = cy + cardH + 34;
    const pulse = 1 + Math.sin(t * 3) * 0.02;
    ctx.save();
    ctx.translate(w / 2, by + bh / 2);
    ctx.scale(pulse, pulse);
    ctx.translate(-w / 2, -(by + bh / 2));
    ctx.fillStyle = hover === 'start' ? '#ffd94d' : '#ffb340';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 20);
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,30,55,0.8)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.font = '900 30px system-ui, sans-serif';
    ctx.fillStyle = '#0a1e37';
    ctx.fillText('RACE!  (Enter / click)', w / 2, by + bh / 2 + 11);
    ctx.restore();

    ctx.font = '600 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.66)';
    ctx.fillText('Rumor: a passage runs through the old castle…', w / 2, by + bh + 36);
    ctx.textAlign = 'left';
    this.startRect = { x: bx, y: by, w: bw, h: bh };
  }

  drawResults(ctx, race, w, h, t) {
    const a = clamp((race.time - race.playerFinishedAt - 0.9) / 0.5, 0, 1);
    if (a <= 0) return;
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(8,32,58,0.62)';
    ctx.fillRect(0, 0, w, h);
    // Sized and placed to clear the HUD: left of the minimap, right of the lap panel.
    const pw = 640;
    const phh = 548;
    const px = w / 2 - pw / 2 + 30;
    const py = h / 2 - phh / 2;
    const cx = px + pw / 2;
    this.panel(ctx, px, py, pw, phh, 24);

    const rows = race.standings();
    const player = race.karts[race.playerIndex];

    // Header.
    ctx.textAlign = 'center';
    ctx.font = '900 40px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('FINISH!', cx, py + 44);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(CFG.title.toUpperCase() + ' — ' + CFG.laps + ' LAPS', cx, py + 68);

    // Podium: the top three on their steps, kart badge on each.
    const podiumBase = py + 176;
    const steps = [
      { place: 2, x: cx - 150, hgt: 54 },
      { place: 1, x: cx, hgt: 78 },
      { place: 3, x: cx + 150, hgt: 42 },
    ];
    for (const st of steps) {
      const k = rows[st.place - 1];
      if (!k) continue;
      const sw = 118;
      const top = podiumBase - st.hgt;
      // Step.
      ctx.fillStyle = st.place === 1 ? 'rgba(255,217,77,0.92)' : 'rgba(120,170,215,0.85)';
      ctx.beginPath();
      ctx.roundRect(st.x - sw / 2, top, sw, st.hgt, 8);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.65)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      // Place numeral on the step face.
      ctx.font = '900 30px system-ui, sans-serif';
      ctx.fillStyle = st.place === 1 ? '#0a1e37' : '#ffffff';
      ctx.fillText(String(st.place), st.x, top + st.hgt / 2 + 11);
      // Kart badge riding above its step, gently bobbing.
      const bob = Math.sin(t * 3 + st.place) * 3;
      this.drawKartBadge(ctx, st.x, top - 24 + bob, k, st.place === 1 ? 1.25 : 1);
      // Name under the podium.
      ctx.font = st.place === 1 ? '800 16px system-ui, sans-serif' : '700 14px system-ui, sans-serif';
      ctx.fillStyle = k.roster.player ? '#ffd94d' : 'rgba(255,255,255,0.9)';
      ctx.fillText(k.name, st.x, podiumBase + 20);
      ctx.font = '600 13px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.fillText(k.finished ? formatTime(k.finishTime) : 'racing', st.x, podiumBase + 38);
    }

    // Full standings list, all eight.
    const rowX = px + 46;
    let rowY = py + 232;
    rows.forEach((k, i) => {
      ctx.textAlign = 'left';
      ctx.font = '800 19px system-ui, sans-serif';
      ctx.fillStyle = k.roster.player ? '#ffd94d' : 'rgba(255,255,255,0.85)';
      ctx.fillText(ordinal(i + 1), rowX, rowY + i * 34);
      ctx.fillStyle = k.color;
      ctx.beginPath();
      ctx.roundRect(rowX + 42, rowY - 15 + i * 34, 24, 18, 5);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.font = k.roster.player ? '800 19px system-ui, sans-serif' : '600 19px system-ui, sans-serif';
      ctx.fillStyle = k.roster.player ? '#ffd94d' : '#ffffff';
      ctx.fillText(k.roster.player ? k.name + ' (YOU)' : k.name, rowX + 78, rowY + i * 34);
      ctx.textAlign = 'right';
      ctx.font = '600 17px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      const time = k.finished ? formatTime(k.finishTime) : '+' + Math.round((player.progress - k.progress) * 1000) + 'm';
      ctx.fillText(time, px + pw - 150, rowY + i * 34);
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.font = '600 14px system-ui, sans-serif';
      ctx.fillText(k.bestLap != null ? 'best ' + formatTime(k.bestLap) : '', px + pw - 40, rowY + i * 34);
    });

    ctx.textAlign = 'center';
    ctx.font = '800 20px system-ui, sans-serif';
    ctx.fillStyle = '#7dff9b';
    ctx.fillText('R — race again     ESC — title', cx, py + phh - 24);
    ctx.textAlign = 'left';
    ctx.restore();
  }

  /** A small top-down kart badge for the podium. */
  drawKartBadge(ctx, x, y, kart, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(10,40,70,0.35)';
    ctx.beginPath();
    ctx.ellipse(2, 8, 24, 10, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = kart.roster.dark;
    ctx.beginPath();
    ctx.moveTo(-18, 0);
    ctx.lineTo(-30, -10);
    ctx.lineTo(-26, 0);
    ctx.lineTo(-30, 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = kart.color;
    ctx.strokeStyle = kart.roster.dark;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.quadraticCurveTo(22, -11, 6, -13);
    ctx.quadraticCurveTo(-16, -14, -20, -6);
    ctx.quadraticCurveTo(-23, 0, -20, 6);
    ctx.quadraticCurveTo(-16, 14, 6, 13);
    ctx.quadraticCurveTo(22, 11, 22, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(235,250,255,0.85)';
    ctx.beginPath();
    ctx.arc(9, 0, 7, 0, TAU);
    ctx.fill();
    ctx.fillStyle = kart.roster.dark;
    ctx.beginPath();
    ctx.arc(10, 0, 3.4, 0, TAU);
    ctx.fill();
    ctx.restore();
  }

  /** Pause veil with a mouse-clickable quit button (Esc/P stay as the keyboard way). */
  drawPause(ctx, view, hover) {
    ctx.fillStyle = 'rgba(8,32,58,0.6)';
    ctx.fillRect(0, 0, view.w, view.h);
    ctx.textAlign = 'center';
    ctx.font = '900 64px system-ui, sans-serif';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('PAUSED', view.w / 2, view.h / 2 - 30);
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.fillText('P to resume', view.w / 2, view.h / 2 + 8);

    // Quit button: the mouse player's way back to the title screen.
    const bw = 320;
    const bh = 64;
    const bx = view.w / 2 - bw / 2;
    const by = view.h / 2 + 44;
    ctx.fillStyle = hover === 'quit' ? '#ffd94d' : '#ffb340';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 18);
    ctx.fill();
    ctx.strokeStyle = 'rgba(10,30,55,0.8)';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.font = '900 24px system-ui, sans-serif';
    ctx.fillStyle = '#0a1e37';
    ctx.fillText('QUIT TO TITLE  (ESC)', view.w / 2, by + bh / 2 + 9);
    ctx.textAlign = 'left';
    this.quitRect = { x: bx, y: by, w: bw, h: bh };
  }
}

/** Item icons drawn with paths only (no fonts, no images) — world, HUD and roulette share these. */
export function drawItemIcon(ctx, kind, x, y, size, alpha = 1) {
  ctx.save();
  ctx.translate(x, y);
  ctx.globalAlpha = alpha;
  const s = size / 40;
  ctx.scale(s, s);
  if (kind === 'snail') {
    // Turbo Snail: shell spiral on a speedy body.
    ctx.fillStyle = '#8be08b';
    ctx.beginPath();
    ctx.ellipse(8, 8, 16, 9, -0.3, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#ffd94d';
    ctx.beginPath();
    ctx.arc(-6, -2, 15, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#b98a12';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    for (let a = 0; a < TAU * 1.6; a += 0.2) {
      const r = 3 + a * 2.3;
      const px = -6 + Math.cos(a) * r;
      const py = -2 + Math.sin(a) * r;
      if (a === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    ctx.strokeStyle = '#5aa85a';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(-2, 6);
    ctx.lineTo(-10, 20);
    ctx.moveTo(6, 8);
    ctx.lineTo(4, 22);
    ctx.stroke();
  } else if (kind === 'shield') {
    ctx.fillStyle = 'rgba(150,225,255,0.35)';
    ctx.strokeStyle = '#8cdcff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(-5, -6, 5, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-6, -7, 2.4, 0, TAU);
    ctx.fill();
  } else if (kind === 'mine') {
    ctx.fillStyle = '#e8a13c';
    ctx.beginPath();
    ctx.arc(0, 2, 13, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = '#f7c948';
    ctx.lineWidth = 3.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * TAU;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * 13, 2 + Math.sin(a) * 13);
      ctx.lineTo(Math.cos(a) * 22, 2 + Math.sin(a) * 22);
      ctx.stroke();
    }
    ctx.fillStyle = '#20304a';
    ctx.beginPath();
    ctx.arc(-4, -1, 2.2, 0, TAU);
    ctx.arc(4, -1, 2.2, 0, TAU);
    ctx.fill();
  } else if (kind === 'star') {
    ctx.fillStyle = '#ffdf5e';
    ctx.strokeStyle = '#c9971c';
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const a = (i / 5) * TAU - Math.PI / 2;
      const b = a + TAU / 10;
      ctx.lineTo(Math.cos(a) * 20, Math.sin(a) * 20);
      ctx.lineTo(Math.cos(b) * 9, Math.sin(b) * 9);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (kind === 'ally') {
    ctx.fillStyle = '#bfefff';
    ctx.strokeStyle = '#6db7d8';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.quadraticCurveTo(6, -13, -10, -9);
    ctx.lineTo(-18, -18);
    ctx.lineTo(-14, 0);
    ctx.lineTo(-18, 18);
    ctx.lineTo(-10, 9);
    ctx.quadraticCurveTo(6, 13, 18, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#20304a';
    ctx.beginPath();
    ctx.arc(8, -3, 2.4, 0, TAU);
    ctx.fill();
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 12, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}
