// render.js — everything the player sees of the fishbowl: a baked static world layer
// (tank glass, water, sand, track ribbon, castle, corals) drawn once, then per-frame
// caustics, seaweed sway, items, karts and particles under a chasing camera.

import { CFG } from './config.js';
import { TAU, clamp, lerp } from './util.js';

export class Renderer {
  constructor(track) {
    this.track = track;
    this.canvas = document.createElement('canvas');
    this.canvas.width = CFG.world.w;
    this.canvas.height = CFG.world.h;
    this.ctx = this.canvas.getContext('2d');
    this.causticT = 0;
    this.bake();
  }

  // ---------------------------------------------------------------- world baking

  bake() {
    const g = this.ctx;
    const { w, h } = CFG.world;
    const pal = CFG.palette;
    const t = CFG.tank;

    // Water body inside the glass, a soft radial gradient for depth.
    g.fillStyle = pal.pageBg;
    g.fillRect(0, 0, w, h);
    const grad = g.createRadialGradient(w * 0.5, h * 0.38, 300, w * 0.5, h * 0.55, h * 1.05);
    grad.addColorStop(0, pal.waterTop);
    grad.addColorStop(0.62, pal.waterBottom);
    grad.addColorStop(1, pal.waterDeep);
    this.roundRect(t.x, t.y, t.w, t.h, 90);
    g.fillStyle = grad;
    g.fill();

    // Water-surface light: a bright band under the top edge and slanted shafts of
    // sunlight raking down into the tank, as if the surface sat just above the glass.
    g.save();
    this.roundRect(t.x, t.y, t.w, t.h, 90);
    g.clip();
    const surf = g.createLinearGradient(0, t.y, 0, t.y + 340);
    surf.addColorStop(0, 'rgba(255,255,255,0.34)');
    surf.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = surf;
    g.fillRect(t.x, t.y, t.w, 340);
    const shafts = [
      { x: t.x + 560, w: 130, a: 0.085 }, { x: t.x + 1480, w: 210, a: 0.06 },
      { x: t.x + 2380, w: 150, a: 0.075 }, { x: t.x + 2980, w: 180, a: 0.055 },
    ];
    for (const s of shafts) {
      const sg = g.createLinearGradient(0, t.y, 0, t.y + t.h * 0.9);
      sg.addColorStop(0, `rgba(255,255,255,${s.a})`);
      sg.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = sg;
      g.beginPath();
      g.moveTo(s.x, t.y);
      g.lineTo(s.x + s.w, t.y);
      g.lineTo(s.x + s.w + 460, t.y + t.h * 0.95);
      g.lineTo(s.x + 300, t.y + t.h * 0.95);
      g.closePath();
      g.fill();
    }
    g.restore();

    // Faint sand patches on the tank floor for texture.
    for (const p of this.track.decor.sandPatches) {
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.rot);
      g.fillStyle = 'rgba(236,217,164,0.5)';
      g.beginPath();
      g.ellipse(0, 0, p.r, p.r * 0.66, 0, 0, TAU);
      g.fill();
      g.restore();
    }

    // Pebbles.
    for (const p of this.track.decor.pebbles) {
      g.fillStyle = p.shade > 0.6 ? 'rgba(120,96,64,0.55)' : 'rgba(240,228,196,0.8)';
      g.beginPath();
      g.ellipse(p.x, p.y, p.r, p.r * 0.78, p.shade * 3, 0, TAU);
      g.fill();
    }

    // ---- the track ribbon, then the castle passage ----
    this.bakeRoad(g, this.track.pts.map((p, i) => ({
      x: p.x, y: p.y,
    })), CFG.roadHalfWidth, pal.trackFill, pal.trackEdge, true);
    this.bakeRoad(g, this.track.shortcut.pts, CFG.shortcutHalfWidth, pal.shortcutFill, pal.trackEdge, false);

    // Curbs: red/white striping along the outside of sharp corners.
    this.bakeCurbs(g);

    // Boost strips are drawn live each frame (glowing, with flowing chevrons); here only
    // a faint sunken bed is baked so the strip reads on the static layer too.
    for (const z of CFG.boostStrips) {
      const a = Math.atan2(z.y2 - z.y1, z.x2 - z.x1);
      g.save();
      g.translate((z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2);
      g.rotate(a);
      const len = Math.hypot(z.x2 - z.x1, z.y2 - z.y1) + z.r * 2;
      g.fillStyle = 'rgba(46,89,125,0.30)';
      this.roundRect(-len / 2, -z.r * 0.8, len, z.r * 1.6, z.r * 0.8);
      g.fill();
      g.restore();
    }

    // Algae slicks: dark wobbling blobs with lighter fringes.
    for (const s of CFG.slicks) {
      g.save();
      g.translate(s.x, s.y);
      g.fillStyle = 'rgba(46,102,42,0.85)';
      g.beginPath();
      for (let a = 0; a <= 24; a += 1) {
        const ang = (a / 24) * TAU;
        const rr = s.r * (0.86 + 0.14 * Math.sin(ang * 3 + s.x));
        const px = Math.cos(ang) * rr;
        const py = Math.sin(ang) * rr * 0.82;
        if (a === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
      g.fillStyle = 'rgba(122,190,102,0.6)';
      g.beginPath();
      g.ellipse(-s.r * 0.2, -s.r * 0.15, s.r * 0.5, s.r * 0.34, 0.4, 0, TAU);
      g.fill();
      g.restore();
    }

    // Filter outflow zone: streaming arrows to read the current before it hits.
    const cur = CFG.current;
    g.save();
    g.fillStyle = 'rgba(255,255,255,0.10)';
    g.fillRect(cur.x, cur.y, cur.w, cur.h);
    g.strokeStyle = 'rgba(255,255,255,0.55)';
    g.lineWidth = 5;
    g.lineCap = 'round';
    const ang = Math.atan2(cur.fy, cur.fx);
    for (let i = 0; i < 9; i += 1) {
      const x = cur.x + ((i * 61) % cur.w);
      const y = cur.y + ((i * 97) % cur.h);
      g.save();
      g.translate(x, y);
      g.rotate(ang);
      g.beginPath();
      g.moveTo(-26, 0);
      g.lineTo(14, 0);
      g.moveTo(6, -8);
      g.lineTo(16, 0);
      g.lineTo(6, 8);
      g.stroke();
      g.restore();
    }
    g.restore();

    // Start grid slots + finish line.
    this.bakeStartFinish(g);

    // Corals and driftwood.
    for (const c of this.track.decor.corals) {
      this.drawCoral(g, c.x, c.y, c.type, c.scale, c.hue, c.rot);
    }
    for (const wd of this.track.decor.wood) {
      this.drawDriftwood(g, wd.x, wd.y, wd.scale, wd.rot, wd.twigs);
    }

    // Castle (the shortcut runs through its arch).
    this.drawCastle(g, CFG.castle.x, CFG.castle.y);

    // Glass walls on top of everything at the border.
    this.bakeGlass(g);

    // Two soft diagonal reflections across the whole tank, like light through glass.
    g.save();
    this.roundRect(t.x, t.y, t.w, t.h, 90);
    g.clip();
    g.globalAlpha = 0.07;
    g.fillStyle = '#ffffff';
    g.save();
    g.translate(w * 0.32, 0);
    g.rotate(0.5);
    g.fillRect(-120, -h, 300, h * 3);
    g.restore();
    g.save();
    g.translate(w * 0.78, 0);
    g.rotate(0.5);
    g.fillRect(-90, -h, 160, h * 3);
    g.restore();
    g.restore();
  }

  /** Stroke a road ribbon along a polyline: fill, soft shoulder, pebbled edges. */
  bakeRoad(g, pts, halfW, fill, edgeColor, withEdges) {
    // Shoulder shadow first: a slightly wider darker stroke.
    g.lineJoin = 'round';
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) g.lineTo(pts[i].x, pts[i].y);
    if (withEdges) g.closePath();
    g.strokeStyle = 'rgba(46,89,125,0.35)';
    g.lineWidth = halfW * 2 + 26;
    g.stroke();
    g.strokeStyle = edgeColor;
    g.lineWidth = halfW * 2 + 12;
    g.stroke();
    // Sandy surface with a hint of grain.
    g.strokeStyle = fill;
    g.lineWidth = halfW * 2;
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.25)';
    g.lineWidth = halfW * 0.7;
    g.stroke();

    if (!withEdges) return;
    // Pebble borders along both edges.
    const track = this.track;
    const pebble = (edge) => {
      g.fillStyle = 'rgba(146,108,58,0.9)';
      for (let i = 0; i < edge.length; i += 2) {
        const jitter = ((i * 2654435761) % 97) / 97;
        const a = jitter * TAU;
        g.beginPath();
        g.arc(edge[i].x + Math.cos(a) * 3, edge[i].y + Math.sin(a) * 3, 3.4 + jitter * 2.6, 0, TAU);
        g.fill();
      }
    };
    pebble(track.edgeL);
    pebble(track.edgeR);
  }

  bakeCurbs(g) {
    const track = this.track;
    const pal = CFG.palette;
    // Stripe wherever smoothed curvature is high, on the inside edge.
    for (let i = 0; i < track.pts.length; i += 4) {
      const c = track.curv[i];
      if (c < 0.13) continue;
      const p = track.pts[i];
      const n = track.nor[i];
      const t0 = track.tan[i];
      const cross = t0.x * track.tan[(i + 4) % track.pts.length].y - t0.y * track.tan[(i + 4) % track.pts.length].x;
      const side = cross > 0 ? -1 : 1; // outside of the corner
      const x = p.x + n.x * (CFG.roadHalfWidth + 8) * side;
      const y = p.y + n.y * (CFG.roadHalfWidth + 8) * side;
      g.save();
      g.translate(x, y);
      g.rotate(Math.atan2(t0.y, t0.x));
      g.fillStyle = (i >> 2) % 2 === 0 ? pal.trackCurbA : pal.trackCurbB;
      g.fillRect(-20, -12, 40, 24);
      g.restore();
    }
  }

  bakeStartFinish(g) {
    const track = this.track;
    // The finish line sits at finishS on the main loop; find it via a dummy race-free query.
    // Race places it at 0.155 * L; draw checkers across the road there.
    const s = 0.155 * track.L;
    const q = track.sampleAt(s);
    g.save();
    g.translate(q.x, q.y);
    g.rotate(q.angle);
    const halfW = CFG.roadHalfWidth;
    const rows = 2;
    const cols = 9;
    for (let r = 0; r < rows; r += 1) {
      for (let cIdx = 0; cIdx < cols; cIdx += 1) {
        g.fillStyle = (r + cIdx) % 2 === 0 ? '#20304a' : '#f5f8ff';
        g.fillRect(-26 + r * 26, -halfW + (cIdx * (halfW * 2)) / cols, 26, (halfW * 2) / cols + 0.5);
      }
    }
    g.restore();

    // Grid slot markers behind the line.
    for (let i = 0; i < 8; i += 1) {
      const row = Math.floor(i / 2);
      const col = i % 2 === 0 ? -1 : 1;
      const gs = s - 150 - row * 165;
      const gq = track.sampleAt(((gs % track.L) + track.L) % track.L);
      const lat = col * 52;
      g.save();
      g.translate(gq.x + gq.normal.x * lat, gq.y + gq.normal.y * lat);
      g.rotate(gq.angle);
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(-34, -40 * col);
      g.lineTo(-34, -12 * col);
      g.moveTo(26, -40 * col);
      g.lineTo(26, -12 * col);
      g.stroke();
      g.fillStyle = 'rgba(255,255,255,0.9)';
      g.font = '700 26px system-ui, sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(String(i + 1), 0, 0);
      g.restore();
    }
  }

  drawCoral(g, x, y, type, scale, hue, rot) {
    const hues = ['#ff8fb0', '#ffb37a', '#c79bff', '#8ff0d8', '#ffd0f7'];
    const color = hues[hue % hues.length];
    const deep = 'rgba(70,40,90,0.35)';
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.scale(scale, scale);
    // Soft shadow.
    g.fillStyle = 'rgba(30,60,90,0.30)';
    g.beginPath();
    g.ellipse(4, 10, 52, 30, 0, 0, TAU);
    g.fill();
    if (type === 0) {
      // Branching coral.
      g.strokeStyle = color;
      g.lineCap = 'round';
      for (let b = 0; b < 5; b += 1) {
        const a = -Math.PI / 2 + (b - 2) * 0.42;
        g.lineWidth = 11 - b * 0.8;
        g.beginPath();
        g.moveTo(0, 6);
        const mx = Math.cos(a) * 34;
        const my = Math.sin(a) * 34;
        g.quadraticCurveTo(mx * 0.6, my + 12, mx, my - 16);
        g.stroke();
        g.beginPath();
        g.moveTo(mx * 0.8, my - 2);
        g.lineTo(mx * 0.8 + Math.cos(a - 0.5) * 18, my - 2 + Math.sin(a - 0.5) * 18);
        g.stroke();
      }
    } else if (type === 1) {
      // Brain coral: concentric wobbly rings.
      g.fillStyle = color;
      g.beginPath();
      g.ellipse(0, 0, 46, 36, 0, 0, TAU);
      g.fill();
      g.strokeStyle = deep;
      g.lineWidth = 4;
      for (let r = 10; r < 42; r += 10) {
        g.beginPath();
        g.ellipse(0, 0, r, r * 0.76, 0.3, 0, TAU);
        g.stroke();
      }
    } else if (type === 2) {
      // Fan coral.
      g.fillStyle = color;
      g.globalAlpha = 0.9;
      g.beginPath();
      g.moveTo(0, 10);
      g.quadraticCurveTo(-44, -30, -20, -58);
      g.quadraticCurveTo(0, -70, 20, -58);
      g.quadraticCurveTo(44, -30, 0, 10);
      g.closePath();
      g.fill();
      g.globalAlpha = 1;
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.lineWidth = 2;
      for (let b = -2; b <= 2; b += 1) {
        g.beginPath();
        g.moveTo(0, 8);
        g.lineTo(b * 16, -52);
        g.stroke();
      }
    } else {
      // Tube corals.
      g.fillStyle = color;
      for (let b = 0; b < 4; b += 1) {
        const bx = (b - 1.5) * 20;
        const bh = 34 + ((b * 37) % 24);
        g.beginPath();
        g.roundRect(bx - 9, 8 - bh, 18, bh, 8);
        g.fill();
      }
    }
    g.restore();
  }

  /** A piece of driftwood: a worn log with stubs of branches and a little moss. */
  drawDriftwood(g, x, y, scale, rot, twigs) {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.scale(scale, scale);
    // Soft shadow on the sand.
    g.fillStyle = 'rgba(30,60,90,0.30)';
    g.beginPath();
    g.ellipse(6, 14, 120, 34, 0.06, 0, TAU);
    g.fill();
    const bark = '#8a5a36';
    const barkDark = '#63402a';
    const barkLight = '#a5754b';
    // Main log.
    g.fillStyle = bark;
    g.strokeStyle = barkDark;
    g.lineWidth = 6;
    g.beginPath();
    g.roundRect(-115, -26, 230, 52, 24);
    g.fill();
    g.stroke();
    // Branch stubs.
    for (let i = 0; i < twigs; i += 1) {
      const bx = -70 + i * 62;
      const dir = i % 2 === 0 ? -1 : 1;
      g.save();
      g.translate(bx, dir * -18);
      g.rotate(dir * -0.7);
      g.fillStyle = bark;
      g.beginPath();
      g.roundRect(-9, -46, 18, 56, 9);
      g.fill();
      g.strokeStyle = barkDark;
      g.lineWidth = 4;
      g.stroke();
      g.restore();
    }
    // Grain lines and cut-end rings.
    g.strokeStyle = barkDark;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(-96, -8);
    g.quadraticCurveTo(0, 4, 96, -6);
    g.moveTo(-90, 10);
    g.quadraticCurveTo(10, 18, 92, 10);
    g.stroke();
    g.fillStyle = barkLight;
    g.beginPath();
    g.ellipse(112, 0, 9, 22, 0, 0, TAU);
    g.fill();
    g.strokeStyle = barkDark;
    g.lineWidth = 2;
    g.beginPath();
    g.ellipse(112, 0, 5, 12, 0, 0, TAU);
    g.stroke();
    // Moss specks.
    g.fillStyle = 'rgba(102,187,106,0.8)';
    for (let i = 0; i < 6; i += 1) {
      g.beginPath();
      g.arc(-80 + i * 30, -18 + (i % 3) * 12, 3.5, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  drawCastle(g, x, y) {
    g.save();
    g.translate(x, y);
    // Sandy plinth.
    g.fillStyle = 'rgba(46,89,125,0.30)';
    g.beginPath();
    g.ellipse(6, 14, 250, 150, 0, 0, TAU);
    g.fill();
    const wall = '#e8d6a8';
    const wallDark = '#c9b183';
    const wallDeep = '#b89c6d';
    const roof = '#e08b5f';
    const roofDark = '#b96a45';
    const gate = '#20415e';

    const keep = (kx, ky) => {
      g.save();
      g.translate(kx, ky);
      // Body.
      g.fillStyle = wall;
      g.strokeStyle = wallDark;
      g.lineWidth = 6;
      g.beginPath();
      g.roundRect(-70, -100, 140, 200, 12);
      g.fill();
      g.stroke();
      // Stone courses.
      g.strokeStyle = 'rgba(160,135,95,0.5)';
      g.lineWidth = 2.5;
      for (let r = 0; r < 5; r += 1) {
        g.beginPath();
        g.moveTo(-62, -70 + r * 34);
        g.lineTo(62, -70 + r * 34);
        g.stroke();
      }
      for (let r = 0; r < 4; r += 1) {
        g.beginPath();
        g.moveTo(-62 + (r % 2 ? 0 : 34), -70 + r * 34);
        g.lineTo(-62 + (r % 2 ? 0 : 34), -36 + r * 34);
        g.stroke();
      }
      // Crenellated crown.
      g.fillStyle = wall;
      g.strokeStyle = wallDark;
      g.lineWidth = 4;
      for (let i = 0; i < 4; i += 1) {
        g.beginPath();
        g.roundRect(-64 + i * 36, -132, 26, 34, 5);
        g.fill();
        g.stroke();
      }
      // Roof turret.
      g.fillStyle = roof;
      g.beginPath();
      g.moveTo(-52, -100);
      g.lineTo(0, -168);
      g.lineTo(52, -100);
      g.closePath();
      g.fill();
      g.strokeStyle = roofDark;
      g.lineWidth = 5;
      g.stroke();
      // Window and banner.
      g.fillStyle = gate;
      g.beginPath();
      g.arc(0, -30, 14, 0, TAU);
      g.fill();
      g.fillStyle = '#ff5964';
      g.beginPath();
      g.moveTo(30, -92);
      g.lineTo(30, -58);
      g.lineTo(48, -48);
      g.lineTo(66, -58);
      g.lineTo(66, -92);
      g.closePath();
      g.fill();
      g.strokeStyle = wallDeep;
      g.lineWidth = 3;
      g.stroke();
      g.restore();
    };

    // The two keeps, north and south of the passage; the road threads the canyon
    // between their walls.
    keep(-130, -128);
    keep(130, 168);

    // The gateway's shadow lying across the passage floor: reads as driving through
    // the deep gate between the keeps.
    g.fillStyle = 'rgba(32,65,94,0.30)';
    g.beginPath();
    g.roundRect(-104, -40, 208, 100, 10);
    g.fill();
    // Portcullis teeth hinting at the old gate, raised against the north wall.
    g.fillStyle = 'rgba(90,74,52,0.85)';
    for (let i = 0; i < 6; i += 1) {
      g.fillRect(-88 + i * 34, -44, 10, 18);
    }

    // Barnacle specks on the keeps.
    g.fillStyle = 'rgba(255,255,255,0.28)';
    for (let i = 0; i < 14; i += 1) {
      const bx = -190 + ((i * 61) % 380);
      const by = -95 + ((i * 83) % 250);
      if (Math.abs(bx) < 108) continue; // keep the passage faces clean
      g.beginPath();
      g.arc(bx, by, 4 + (i % 3) * 2, 0, TAU);
      g.fill();
    }
    g.restore();
  }

  bakeGlass(g) {
    const t = CFG.tank;
    const pal = CFG.palette;
    g.save();
    // Outer rim: the dark trim the glass sits in.
    g.lineWidth = 16;
    g.strokeStyle = '#0d3c5c';
    this.roundRect(t.x - t.wall - 8, t.y - t.wall - 8, t.w + (t.wall + 8) * 2, t.h + (t.wall + 8) * 2, 100);
    g.stroke();
    // The glass band itself, a vertical sheen.
    const band = g.createLinearGradient(0, t.y - t.wall, 0, t.y + t.h + t.wall);
    band.addColorStop(0, '#eefaff');
    band.addColorStop(0.35, '#bfe6f7');
    band.addColorStop(0.65, '#9fd3ee');
    band.addColorStop(1, '#d8f0fb');
    g.lineWidth = t.wall;
    g.strokeStyle = band;
    this.roundRect(t.x, t.y, t.w, t.h, 90);
    g.stroke();
    // Bright inner edge, then a soft shadow the glass casts into the water.
    g.lineWidth = t.wall * 0.3;
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    this.roundRect(t.x + t.wall * 0.34, t.y + t.wall * 0.34, t.w - t.wall * 0.68, t.h - t.wall * 0.68, 80);
    g.stroke();
    g.save();
    this.roundRect(t.x + t.wall, t.y + t.wall, t.w - t.wall * 2, t.h - t.wall * 2, 76);
    g.clip();
    g.lineWidth = 46;
    g.strokeStyle = 'rgba(14,64,100,0.30)';
    this.roundRect(t.x + t.wall + 10, t.y + t.wall + 10, t.w - (t.wall + 10) * 2, t.h - (t.wall + 10)*2, 70);
    g.stroke();
    g.restore();
    // Corner speculars: light catching the glass joints.
    g.strokeStyle = 'rgba(255,255,255,0.95)';
    g.lineWidth = 11;
    g.lineCap = 'round';
    const corners = [
      [t.x + 96, t.y + 48, t.x + 200, t.y + 40],
      [t.x + t.w - 96, t.y + t.h - 48, t.x + t.w - 200, t.y + t.h - 40],
      [t.x + 60, t.y + t.h - 170, t.x + 52, t.y + t.h - 300],
      [t.x + t.w - 60, t.y + 170, t.x + t.w - 52, t.y + 300],
    ];
    for (const [x1, y1, x2, y2] of corners) {
      g.beginPath();
      g.moveTo(x1, y1);
      g.lineTo(x2, y2);
      g.stroke();
    }
    // Tiny air bubbles caught on the underside of the glass.
    g.strokeStyle = 'rgba(255,255,255,0.5)';
    g.lineWidth = 2.5;
    for (let i = 0; i < 22; i += 1) {
      const bx = t.x + 60 + ((i * 197) % (t.w - 120));
      const by = t.y + t.wall * 0.55 + ((i * 71) % 12);
      g.beginPath();
      g.arc(bx, by, 2.5 + (i % 3), 0, TAU);
      g.stroke();
    }
    g.restore();
  }

  roundRect(x, y, w, h, r) {
    const g = this.ctx;
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath();
  }

  // ---------------------------------------------------------------- per-frame

  /** Race events the renderer shakes for: hits that should thump. */
  shakeOn(kind) {
    if (kind === 'spin') this.shake = Math.min(14, (this.shake ?? 0) + 9);
    else if (kind === 'minepop' || kind === 'starhit') this.shake = Math.min(14, (this.shake ?? 0) + 11);
    else if (kind === 'wall' || kind === 'bump') this.shake = Math.min(14, (this.shake ?? 0) + 5);
  }

  update(dt) {
    this.causticT += dt;
    if (this.shake) this.shake *= Math.exp(-6 * dt);
  }

  /** Camera chases its target with velocity look-ahead and clamps to the world.
   *  During the countdown and the first beat after GO it pulls back, so the whole
   *  starting grid of eight karts fits in frame. */
  camera(race, viewW, viewH, dt, snap) {
    const k = race.karts[race.playerIndex];
    const sp = Math.hypot(k.vx, k.vy);
    const aimX = k.x + k.vx * 0.34;
    const aimY = k.y + k.vy * 0.34;
    if (!this.cam) this.cam = { x: aimX, y: aimY, zoom: 1 };
    const rate = snap ? 1 : clamp(5 * dt, 0, 1);
    this.cam.x = lerp(this.cam.x, aimX, rate);
    this.cam.y = lerp(this.cam.y, aimY, rate);
    const gridZoom = race.state === 'countdown' || (race.state === 'racing' && race.time < 1.4) ? 0.62 : 1;
    const wantZoom = gridZoom < 1 ? gridZoom : (k.boostVis > 0.3 ? 0.9 : 1);
    this.cam.zoom = lerp(this.cam.zoom, wantZoom, snap ? 1 : clamp(2.2 * dt, 0, 1));
    const zoom = this.cam.zoom;
    let x = clamp(this.cam.x, viewW / (2 * zoom) - 40, CFG.world.w - viewW / (2 * zoom) + 40);
    let y = clamp(this.cam.y, viewH / (2 * zoom) - 40, CFG.world.h - viewH / (2 * zoom) + 40);
    if (viewW / zoom > CFG.world.w) x = CFG.world.w / 2;
    if (viewH / zoom > CFG.world.h) y = CFG.world.h / 2;
    return { x, y, zoom };
  }

  draw(ctx, race, view, t) {
    const { w, h } = view;
    const cam = this.camera(race, w, h, view.dt ?? 1 / 60, view.snap);
    const zoom = cam.zoom;
    ctx.save();
    ctx.fillStyle = CFG.palette.pageBg;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x, -cam.y);
    // Screen shake: a quick decaying jitter on big hits.
    if (this.shake > 0.2) {
      ctx.translate(Math.sin(t * 91) * this.shake, Math.cos(t * 83) * this.shake * 0.8);
    }

    // Static world.
    ctx.drawImage(this.canvas, 0, 0);

    // Boost strips: glowing jets with chevrons flowing forward.
    this.drawBoostStrips(ctx, t);

    // Caustic light dapples: three drifting soft blobs.
    this.drawCaustics(ctx, t);

    // Seaweed swaying over the baked floor.
    this.drawSeaweed(ctx, t);

    // Rising stray bubbles for life.
    this.drawAmbientBubbles(ctx, t);

    // Items on the track.
    this.drawItems(ctx, race, t);

    // Wakes first, so every kart rides on top of its own trail.
    const sorted = [...race.karts].sort((a, b) => a.y - b.y);
    for (const kart of race.karts) this.drawWake(ctx, kart);
    for (const kart of sorted) this.drawKart(ctx, kart, t);

    // Particles on top of karts.
    this.drawParticles(ctx, race);

    ctx.restore();
    return cam;
  }

  /** Bubble boost strips, drawn live: an electric-blue glow with flowing chevrons. */
  drawBoostStrips(ctx, t) {
    for (const z of CFG.boostStrips) {
      const a = Math.atan2(z.y2 - z.y1, z.x2 - z.x1);
      const len = Math.hypot(z.x2 - z.x1, z.y2 - z.y1) + z.r * 2;
      ctx.save();
      ctx.translate((z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2);
      ctx.rotate(a);
      // Glow bed.
      ctx.fillStyle = 'rgba(90,214,255,0.42)';
      ctx.strokeStyle = 'rgba(230,250,255,0.95)';
      ctx.lineWidth = 4;
      ctx.shadowColor = 'rgba(120,225,255,0.95)';
      ctx.shadowBlur = 26;
      this.roundRectOn(ctx, -len / 2, -z.r * 0.72, len, z.r * 1.44, z.r * 0.7);
      ctx.fill();
      ctx.stroke();
      ctx.shadowBlur = 0;
      // Chevrons flowing forward along the strip.
      const spacing = 52;
      const flow = (t * 190) % spacing;
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      for (let x = -len / 2 - spacing + flow; x < len / 2; x += spacing) {
        ctx.beginPath();
        ctx.moveTo(x, -z.r * 0.5);
        ctx.lineTo(x + 22, 0);
        ctx.lineTo(x, z.r * 0.5);
        ctx.closePath();
        ctx.fill();
      }
      // Rising sparkle bubbles inside the strip.
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i += 1) {
        const bx = -len / 2 + ((i * 97 + t * 60) % len);
        const by = Math.sin(t * 3 + i) * z.r * 0.4;
        ctx.beginPath();
        ctx.arc(bx, by, 3 + (i % 3), 0, TAU);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  /** roundRect helper that works on any 2D context (the baked one is this.ctx). */
  roundRectOn(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  drawCaustics(ctx, t) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 4; i += 1) {
      const ph = i * 1.9;
      const x = CFG.world.w * (0.22 + 0.2 * i) + Math.sin(t * 0.21 + ph) * 180;
      const y = CFG.world.h * (0.24 + 0.19 * i) + Math.cos(t * 0.17 + ph) * 140;
      const r = 320 + i * 90 + Math.sin(t * 0.4 + ph) * 30;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.10)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
    // Caustic web: drifting wavy ripple lines, the light pattern a water surface casts.
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i += 1) {
      const yBase = 260 + i * 380;
      ctx.beginPath();
      for (let k = 0; k <= 26; k += 1) {
        const x = (k / 26) * CFG.world.w;
        const y = yBase
          + Math.sin(x * 0.004 + t * (0.5 + i * 0.13) + i * 2.1) * 60
          + Math.sin(x * 0.011 - t * 0.8 + i) * 26;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSeaweed(ctx, t) {
    for (const wgt of this.track.decor.weeds) {
      ctx.save();
      ctx.translate(wgt.x, wgt.y);
      const greens = ['#2f9e57', '#3cb371', '#57c96f', '#2b8a4e'];
      const col = greens[Math.floor(wgt.green * greens.length) % greens.length];
      ctx.strokeStyle = col;
      ctx.lineCap = 'round';
      for (let b = 0; b < wgt.blades; b += 1) {
        const bx = (b - (wgt.blades - 1) / 2) * 13;
        const bh = wgt.h * (0.72 + 0.28 * Math.sin(b * 2.3 + wgt.phase));
        const sway = Math.sin(t * wgt.sway + wgt.phase + b * 0.7) * (14 + bh * 0.1);
        ctx.lineWidth = 10 - b * 0.6;
        ctx.beginPath();
        ctx.moveTo(bx, 6);
        ctx.quadraticCurveTo(bx + sway * 0.5, -bh * 0.5, bx + sway, -bh);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(30,60,90,0.25)';
      ctx.beginPath();
      ctx.ellipse(2, 10, 26, 12, 0, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
  }

  drawAmbientBubbles(ctx, t) {
    ctx.save();
    for (let i = 0; i < 46; i += 1) {
      const seedX = (i * 1731) % CFG.world.w;
      const speed = 26 + (i * 37 % 30) + (i % 5) * 6;
      const y = CFG.world.h - ((t * speed + i * 471) % (CFG.world.h + 200));
      const x = seedX + Math.sin(t * 0.7 + i) * 16;
      const r = 2 + (i % 5);
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();
      // A highlight so each bubble reads as glassy.
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.beginPath();
      ctx.arc(x - r * 0.35, y - r * 0.35, Math.max(1, r * 0.28), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  drawItems(ctx, race, t) {
    const items = race.items;
    // Pearls: a soft halo so they read as pickups at a glance.
    for (const spot of items.spots) {
      for (const p of spot.pearls) {
        if (p.taken) continue;
        const bob = Math.sin(t * 2.4 + p.bob) * 4;
        ctx.save();
        ctx.translate(p.x, p.y + bob);
        const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 30);
        halo.addColorStop(0, 'rgba(255,244,252,0.55)');
        halo.addColorStop(1, 'rgba(255,244,252,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(30,60,90,0.25)';
        ctx.beginPath();
        ctx.ellipse(2, 12, 14, 6, 0, 0, TAU);
        ctx.fill();
        const g = ctx.createRadialGradient(-4, -5, 2, 0, 0, 15);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.5, '#f3e6f0');
        g.addColorStop(1, '#cfa8c8');
        ctx.fillStyle = g;
        ctx.shadowColor = 'rgba(255,228,246,0.9)';
        ctx.shadowBlur = 12;
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, TAU);
        ctx.fill();
        ctx.shadowBlur = 0;
        ctx.strokeStyle = 'rgba(120,70,110,0.55)';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.beginPath();
        ctx.arc(-4, -5, 3, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
    // Puffer mines: a warning glow, pulsing.
    for (const m of items.mines) {
      const pulse = 1 + Math.sin(t * 6 + m.x) * 0.08;
      ctx.save();
      ctx.translate(m.x, m.y);
      const halo = ctx.createRadialGradient(0, 0, 6, 0, 0, 40);
      halo.addColorStop(0, 'rgba(255,196,90,0.4)');
      halo.addColorStop(1, 'rgba(255,196,90,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 40, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(30,60,90,0.3)';
      ctx.beginPath();
      ctx.ellipse(2, 12, 18, 7, 0, 0, TAU);
      ctx.fill();
      ctx.scale(pulse, pulse);
      ctx.strokeStyle = '#f7c948';
      ctx.shadowColor = 'rgba(255,205,100,0.9)';
      ctx.shadowBlur = 10;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let i = 0; i < 10; i += 1) {
        const a = (i / 10) * TAU + t * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * 15, Math.sin(a) * 15);
        ctx.lineTo(Math.cos(a) * 24, Math.sin(a) * 24);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
      ctx.fillStyle = '#e8a13c';
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = '#b97a1e';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#20304a';
      ctx.beginPath();
      ctx.arc(-5, -3, 2.6, 0, TAU);
      ctx.arc(5, -3, 2.6, 0, TAU);
      ctx.fill();
      ctx.restore();
    }
    // Thrown stars: streaking gold with a bright rim.
    for (const st of items.stars) {
      ctx.save();
      ctx.translate(st.x, st.y);
      const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
      halo.addColorStop(0, 'rgba(255,223,94,0.5)');
      halo.addColorStop(1, 'rgba(255,223,94,0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, TAU);
      ctx.fill();
      ctx.rotate(t * 9);
      ctx.fillStyle = '#ffdf5e';
      ctx.strokeStyle = '#fff3c4';
      ctx.shadowColor = 'rgba(255,220,90,0.95)';
      ctx.shadowBlur = 14;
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
      ctx.restore();
    }
  }

  /** The foam wake trailing a kart: a tapering ribbon of stirred water. */
  drawWake(ctx, kart) {
    const wake = kart.wake;
    if (!wake || wake.length < 3) return;
    const speed = Math.hypot(kart.vx, kart.vy);
    if (speed < 60) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const strength = clamp(speed / 420, 0.25, 1);
    for (let i = 1; i < wake.length; i += 1) {
      const a = wake[i - 1];
      const b = wake[i];
      const age = i / wake.length; // 1 = newest
      ctx.strokeStyle = `rgba(232,248,255,${(0.34 * strength * age).toFixed(3)})`;
      ctx.lineWidth = 4 + 22 * age * strength;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawKart(ctx, kart, t) {
    const blink = kart.invulnT > 0 && Math.floor(t * 12) % 2 === 0;
    const hop = kart.airT > 0 ? Math.sin((1 - kart.airT / 0.28) * Math.PI) * 10 : 0;
    ctx.save();
    ctx.translate(kart.x, kart.y);

    // The player's pulsing gold ring: find your kart at a glance.
    if (kart.roster.player) {
      ctx.strokeStyle = 'rgba(255,217,77,' + (0.55 + 0.3 * Math.sin(t * 5)).toFixed(2) + ')';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, 44, 0, TAU);
      ctx.stroke();
    }

    // Soft drop shadow that sinks with the hop and reads on any surface.
    ctx.save();
    ctx.translate(5 + hop * 0.4, 12 + hop * 0.5);
    ctx.scale(1 + hop * 0.012, 1 + hop * 0.012);
    const sh = ctx.createRadialGradient(0, 0, 6, 0, 0, 44);
    sh.addColorStop(0, 'rgba(10,40,70,0.44)');
    sh.addColorStop(1, 'rgba(10,40,70,0)');
    ctx.fillStyle = sh;
    ctx.beginPath();
    ctx.ellipse(0, 0, 44, 28, 0, 0, TAU);
    ctx.fill();
    ctx.restore();

    // Boost jets: flickering gold-and-white plumes off the rear while boosting.
    const jetting = kart.boostVis > 0.25 || kart.allyT > 0;
    if (jetting) {
      for (const jy of [-11, 11]) {
        const len = 30 + kart.boostVis * 26 + Math.sin(t * 42 + jy) * 7;
        ctx.save();
        ctx.translate(-32, jy);
        // Outer plume.
        ctx.fillStyle = 'rgba(255,224,130,0.8)';
        ctx.beginPath();
        ctx.moveTo(0, -7);
        ctx.quadraticCurveTo(-len * 0.6, -4, -len, 0);
        ctx.quadraticCurveTo(-len * 0.6, 4, 0, 7);
        ctx.closePath();
        ctx.fill();
        // Hot core.
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.beginPath();
        ctx.moveTo(0, -3.6);
        ctx.quadraticCurveTo(-len * 0.45, -2, -len * 0.62, 0);
        ctx.quadraticCurveTo(-len * 0.45, 2, 0, 3.6);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    ctx.rotate(kart.heading + kart.wobble);
    ctx.translate(0, -hop);
    if (blink) ctx.globalAlpha = 0.45;

    const c = kart.color;
    const dark = kart.roster.dark;
    const accent = kart.roster.accent;

    // Wheels.
    ctx.fillStyle = '#1c2c44';
    const wheel = (wx, wy, steer) => {
      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(steer);
      ctx.beginPath();
      ctx.roundRect(-9, -6, 18, 12, 4);
      ctx.fill();
      ctx.restore();
    };
    const steerA = kart.steerVis * 0.35;
    wheel(16, -21, steerA);
    wheel(16, 21, steerA);
    wheel(-19, -22, 0);
    wheel(-19, 22, 0);

    // Body leans into the turn: a touch of roll from the steering lock.
    ctx.save();
    ctx.rotate(kart.steerVis * 0.12);
    ctx.scale(1, 1 - Math.abs(kart.steerVis) * 0.06);

    // Tail fin.
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(-26, 0);
    ctx.lineTo(-44, -16);
    ctx.lineTo(-38, 0);
    ctx.lineTo(-44, 16);
    ctx.closePath();
    ctx.fill();

    // Body: a fish-faced capsule.
    ctx.fillStyle = c;
    ctx.strokeStyle = dark;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(34, 0);
    ctx.quadraticCurveTo(34, -17, 10, -20);
    ctx.quadraticCurveTo(-24, -22, -30, -10);
    ctx.quadraticCurveTo(-34, 0, -30, 10);
    ctx.quadraticCurveTo(-24, 22, 10, 20);
    ctx.quadraticCurveTo(34, 17, 34, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Racing stripe.
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(30, -3);
    ctx.quadraticCurveTo(-16, -6, -28, -2);
    ctx.lineTo(-28, 3);
    ctx.quadraticCurveTo(-16, 7, 30, 4);
    ctx.closePath();
    ctx.fill();

    // Side fins.
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(4, -20);
    ctx.lineTo(-6, -34);
    ctx.lineTo(-14, -20);
    ctx.closePath();
    ctx.moveTo(4, 20);
    ctx.lineTo(-6, 34);
    ctx.lineTo(-14, 20);
    ctx.closePath();
    ctx.fill();

    // Bubble canopy with the driver fish inside.
    ctx.fillStyle = 'rgba(235,250,255,0.75)';
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(14, 0, 12, 0, TAU);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.arc(16, 0, 5.5, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(6, -4);
    ctx.lineTo(6, 4);
    ctx.closePath();
    ctx.fill();

    // Headlight eye on the nose.
    ctx.fillStyle = '#20304a';
    ctx.beginPath();
    ctx.arc(29, -6, 2.4, 0, TAU);
    ctx.fill();
    ctx.restore(); // body roll

    // Shield bubble.
    if (kart.shieldT > 0) {
      ctx.strokeStyle = 'rgba(140,220,255,0.9)';
      ctx.lineWidth = 3;
      ctx.fillStyle = 'rgba(160,225,255,0.18)';
      ctx.beginPath();
      ctx.arc(0, 0, 42 + Math.sin(t * 5) * 2, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    // Ally tow: an angelfish ahead.
    if (kart.allyT > 0) {
      ctx.save();
      ctx.translate(78, Math.sin(t * 7) * 4);
      ctx.fillStyle = '#bfefff';
      ctx.strokeStyle = '#6db7d8';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(20, 0);
      ctx.quadraticCurveTo(8, -14, -12, -10);
      ctx.lineTo(-20, -20);
      ctx.lineTo(-16, 0);
      ctx.lineTo(-20, 20);
      ctx.lineTo(-12, 10);
      ctx.quadraticCurveTo(8, 14, 20, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      // tow line
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(30, 0);
      ctx.lineTo(60, 0);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    // Name tag and the player's bobbing chevron (unrotated).
    ctx.save();
    ctx.translate(kart.x, kart.y - 44 - hop);
    ctx.font = '700 15px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = kart.roster.player ? 'YOU' : kart.name;
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(10,30,55,0.85)';
    ctx.strokeText(label, 0, 0);
    ctx.fillStyle = kart.roster.player ? '#ffd94d' : '#ffffff';
    ctx.fillText(label, 0, 0);
    if (kart.roster.player) {
      const bob = Math.sin(t * 4) * 3;
      ctx.translate(0, -26 + bob);
      ctx.fillStyle = '#ffd94d';
      ctx.strokeStyle = 'rgba(10,30,55,0.85)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-11, -12);
      ctx.lineTo(11, -12);
      ctx.lineTo(0, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }

  drawParticles(ctx, race) {
    for (const p of race.particles) {
      const a = 1 - p.age / p.life;
      ctx.save();
      ctx.globalAlpha = a;
      if (p.kind === 'drift') {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.stroke();
      } else if (p.kind === 'boost') {
        ctx.fillStyle = p.size > 7 ? 'rgba(255,224,130,0.95)' : 'rgba(255,255,255,0.9)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * a, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'sand') {
        ctx.fillStyle = 'rgba(214,190,140,0.9)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'spray') {
        // Water thrown up by the wheels: bright droplets with a fleck of foam.
        ctx.fillStyle = `rgba(226,246,255,${(0.85 * a).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.6 + 0.4 * a), 0, TAU);
        ctx.fill();
        if (p.size > 4) {
          ctx.fillStyle = 'rgba(255,255,255,0.9)';
          ctx.beginPath();
          ctx.arc(p.x - p.size * 0.2, p.y - p.size * 0.2, p.size * 0.3 * a, 0, TAU);
          ctx.fill();
        }
      } else if (p.kind === 'pearlget' || p.kind === 'shieldpop') {
        // Pickup and shield pops: pearly white sparkles.
        ctx.fillStyle = `rgba(255,248,252,${(0.9 * a).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(p.x, p.y, (p.kind === 'shieldpop' ? p.size + 3 : p.size) * a + 2, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = p.kind === 'minepop' ? 'rgba(255,196,90,0.95)' : 'rgba(255,236,120,0.95)';
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size + 2, 0, TAU);
        ctx.fill();
      }
      ctx.restore();
    }
  }
}

/** Drift spark color by charge tier — used by both renderer and HUD gauge. */
export function driftTierColor(charge, tiers) {
  if (charge >= tiers[2]) return '#ff5ec4';
  if (charge >= tiers[1]) return '#ffa726';
  if (charge >= tiers[0]) return '#4dd2ff';
  return 'rgba(255,255,255,0.7)';
}
