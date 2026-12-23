// track.js — the circuit as geometry: a closed Catmull-Rom spline resampled to a uniform
// polyline, plus the castle-passage shortcut, surface queries, hazard zones and decor.
// Everything positional (lap progress, AI lines, rendering) asks this module.

import { CFG } from './config.js';
import { TAU, clamp, lerp, pointSegment, mulberry32, dist } from './util.js';

/** Catmull-Rom interpolation across control points p0..p3 at parameter t in [0,1). */
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (
    2 * p1
    + (-p0 + p2) * t
    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2
    + (-p0 + 3 * p1 - 3 * p2 + p3) * t3
  );
}

/** Build a dense, closed polyline from control points by Catmull-Rom sampling. */
function closedSpline(controls, perSegment) {
  const n = controls.length;
  const pts = [];
  for (let i = 0; i < n; i += 1) {
    const p0 = controls[(i - 1 + n) % n];
    const p1 = controls[i];
    const p2 = controls[(i + 1) % n];
    const p3 = controls[(i + 2) % n];
    const steps = perSegment;
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      pts.push({ x: catmull(p0[0], p1[0], p2[0], p3[0], t), y: catmull(p0[1], p1[1], p2[1], p3[1], t) });
    }
  }
  return pts;
}

/** Build an open polyline (shortcut) from control points. */
function openSpline(controls, perSegment) {
  const n = controls.length;
  const pts = [];
  for (let i = 0; i < n - 1; i += 1) {
    const p0 = controls[Math.max(0, i - 1)];
    const p1 = controls[i];
    const p2 = controls[i + 1];
    const p3 = controls[Math.min(n - 1, i + 2)];
    for (let k = 0; k < perSegment; k += 1) {
      const t = k / perSegment;
      pts.push({ x: catmull(p0[0], p1[0], p2[0], p3[0], t), y: catmull(p0[1], p1[1], p2[1], p3[1], t) });
    }
  }
  pts.push({ x: controls[n - 1][0], y: controls[n - 1][1] });
  return pts;
}

/** Resample a polyline to (roughly) uniform spacing. `closed` wraps the last point to
 *  the first; an open polyline stops at its end. Returns {pts, cum} with arc lengths. */
function resample(pts, spacing, closed = true) {
  const dense = [];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const segLen = Math.hypot(b.x - a.x, b.y - a.y);
    const steps = Math.max(1, Math.round(segLen / spacing));
    for (let k = 0; k < steps; k += 1) {
      dense.push({ x: lerp(a.x, b.x, k / steps), y: lerp(a.y, b.y, k / steps) });
    }
  }
  if (!closed) dense.push({ x: pts[pts.length - 1].x, y: pts[pts.length - 1].y });
  const cum = [0];
  for (let i = 1; i <= dense.length; i += 1) {
    const a = dense[i - 1];
    const b = dense[i % dense.length];
    cum.push(cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { pts: dense, cum, length: cum[dense.length] };
}

export function createTrack() {
  const halfW = CFG.roadHalfWidth;

  const main = resample(closedSpline(CFG.control, 26), 9);
  const L = main.length;

  // Per-point unit tangent and normal, and curvature magnitude (for curbs, AI corner speed).
  const tan = [];
  const nor = [];
  const curv = [];
  const P = main.pts;
  for (let i = 0; i < P.length; i += 1) {
    const a = P[(i - 1 + P.length) % P.length];
    const b = P[(i + 1) % P.length];
    let tx = b.x - a.x;
    let ty = b.y - a.y;
    const tl = Math.hypot(tx, ty) || 1;
    tx /= tl;
    ty /= tl;
    tan.push({ x: tx, y: ty });
    nor.push({ x: -ty, y: tx });
  }
  for (let i = 0; i < P.length; i += 1) {
    const t0 = tan[(i - 2 + P.length) % P.length];
    const t1 = tan[(i + 2) % P.length];
    curv.push(Math.abs(Math.atan2(t1.x * t0.y - t1.y * t0.x, t1.x * t0.x + t1.y * t0.y)));
  }
  // Smooth curvature over a window so curbs and AI speed-up maps don't flicker.
  const curvSmooth = curv.map((_, i) => {
    let s = 0;
    for (let k = -6; k <= 6; k += 1) s += curv[(i + k + P.length) % P.length];
    return s / 13;
  });

  // Left/right edge polylines.
  const edgeL = P.map((p, i) => ({ x: p.x + nor[i].x * halfW, y: p.y + nor[i].y * halfW }));
  const edgeR = P.map((p, i) => ({ x: p.x - nor[i].x * halfW, y: p.y - nor[i].y * halfW }));

  // Racing line: cut apexes by offsetting toward the inside of corners, then heavily smoothed.
  let line = P.map((_, i) => {
    const c = curvSmooth[i];
    const off = clamp(c * 260, 0, 1) * (halfW - 34);
    // Which side is inside? The normal points left of travel; curvature sign tells the turn.
    const t0 = tan[i];
    const t1 = tan[(i + 4) % P.length];
    const cross = t0.x * t1.y - t0.y * t1.x; // >0 turning left
    return cross > 0 ? off : -off;
  });
  for (let pass = 0; pass < 3; pass += 1) {
    line = line.map((v, i) => (v + line[(i - 1 + P.length) % P.length] + line[(i + 1) % P.length]) / 3);
  }

  // The shortcut spline (open: it branches off and rejoins further along).
  const sc = resample(openSpline(CFG.shortcutControl, 26), 9, false);
  const scTan = sc.pts.map((_, i) => {
    const a = sc.pts[Math.max(0, i - 1)];
    const b = sc.pts[Math.min(sc.pts.length - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
  });

  // Where the shortcut meets the main loop, in main-loop arc length. Entry near the seaweed
  // slalom, exit on the bottom straight before turn 1.
  const scFirst = sc.pts[0];
  const scLast = sc.pts[sc.pts.length - 1];
  let entryS = nearestArc(main, scFirst.x, scFirst.y, null).s;
  let exitS = nearestArc(main, scLast.x, scLast.y, null).s;
  if (exitS < entryS) exitS += L; // the exit lies past the lap wrap relative to the entry

  // Pearl spots on the main loop (plus the one on the shortcut's midpoint).
  const pearls = [];
  for (const spot of CFG.pearlSpots) {
    if (spot.frac < 0) {
      const mid = sc.pts[Math.floor(sc.pts.length / 2)];
      pearls.push({ x: mid.x, y: mid.y, onShortcut: true, idx: sc.pts.length >> 1 });
    } else {
      const q = sampleAt(spot.frac * L);
      pearls.push({ x: q.x + nor[q.i].x * spot.lat, y: q.y + nor[q.i].y * spot.lat, onShortcut: false, idx: q.i });
    }
  }

  // Decor: corals, seaweed and pebbles scattered on the tank floor with a fixed seed,
  // clear of both roads. The look never changes between runs.
  const decor = scatterDecor();

  function scatterDecor() {
    const rng = mulberry32(0xbadc0ffe);
    const corals = [];
    const weeds = [];
    const pebbles = [];
    const sandPatches = [];
    const wood = [];
    let guard = 0;
    const place = (list, count, minClear, make) => {
      let placed = 0;
      while (placed < count && guard < 300000) {
        guard += 1;
        const x = CFG.tank.x + 90 + rng() * (CFG.tank.w - 180);
        const y = CFG.tank.y + 90 + rng() * (CFG.tank.h - 180);
        if (clearOfRoads(x, y, minClear)) {
          list.push(make(x, y, rng));
          placed += 1;
        }
      }
    };
    place(corals, 36, 95, (x, y, r) => ({
      x, y, type: Math.floor(r() * 4), scale: 0.75 + r() * 0.8,
      hue: Math.floor(r() * 5), rot: (r() - 0.5) * 0.7,
    }));
    place(weeds, 46, 70, (x, y, r) => ({
      x, y, blades: 3 + Math.floor(r() * 3), h: 90 + r() * 170,
      phase: r() * TAU, sway: 0.35 + r() * 0.5, green: r(),
    }));
    place(pebbles, 130, 40, (x, y, r) => ({ x, y, r: 3 + r() * 7, shade: r() }));
    place(sandPatches, 22, 55, (x, y, r) => ({ x, y, r: 60 + r() * 110, rot: r() * TAU }));
    // Driftwood: two landmark pieces plus scattered twigs, all clear of both roads.
    place(wood, 2, 150, (x, y, r) => ({ x, y, scale: 1.15 + r() * 0.35, rot: (r() - 0.5) * 1.2, twigs: 3 }));
    place(wood, 9, 80, (x, y, r) => ({ x, y, scale: 0.55 + r() * 0.4, rot: (r() - 0.5) * 2.4, twigs: 2 }));
    // A seaweed grove right beside the left slalom, for landmark value.
    for (let i = 0; i < 8; i += 1) {
      const x = 560 + (i % 2) * 90 + Math.sin(i * 2.1) * 30;
      const y = 1180 + i * 105;
      if (clearOfRoads(x, y, 60)) weeds.push({ x, y, blades: 4, h: 200 + (i % 3) * 40, phase: i * 0.9, sway: 0.5, green: (i % 3) / 3 });
    }
    // A tall seaweed cluster flanking the castle for framing.
    for (let i = 0; i < 5; i += 1) {
      const x = 1520 + i * 26;
      const y = 1130 + (i % 2) * 40;
      if (clearOfRoads(x, y, 60)) weeds.push({ x, y, blades: 3, h: 150 + i * 22, phase: 1.7 + i * 0.6, sway: 0.45, green: 0.85 - i * 0.1 });
    }
    return { corals, weeds, pebbles, sandPatches, wood };
  }

  function clearOfRoads(x, y, margin) {
    if (Math.abs(nearestArc(main, x, y, null).lat) < halfW + margin) return false;
    if (pointToShortcut(x, y).d < CFG.shortcutHalfWidth + margin) return false;
    const c = CFG.castle;
    if (dist(x, y, c.x, c.y) < 320) return false;
    return true;
  }

  /** Distance from (x,y) to the shortcut centerline. */
  function pointToShortcut(x, y) {
    let best = { d: Infinity, cx: 0, cy: 0, t: 0, seg: 0 };
    for (let i = 0; i < sc.pts.length - 1; i += 1) {
      const a = sc.pts[i];
      const b = sc.pts[i + 1];
      const q = pointSegment(x, y, a.x, a.y, b.x, b.y);
      if (q.d < best.d) best = { ...q, seg: i };
    }
    return best;
  }

  // Public API -------------------------------------------------------------

  /** Sample the main centerline at arc length s (wrapped). */
  function sampleAt(s, out) {
    const ss = ((s % L) + L) % L;
    // Binary search the cum table.
    let lo = 0;
    let hi = P.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (main.cum[mid] <= ss) lo = mid;
      else hi = mid - 1;
    }
    const i = lo;
    const a = P[i];
    const b = P[(i + 1) % P.length];
    const segLen = main.cum[i + 1] - main.cum[i] || 1;
    const t = (ss - main.cum[i]) / segLen;
    const o = out ?? {};
    o.x = lerp(a.x, b.x, t);
    o.y = lerp(a.y, b.y, t);
    o.i = i;
    o.angle = Math.atan2(b.y - a.y, b.x - a.x);
    o.normal = nor[i];
    o.tangent = tan[i];
    o.curv = curvSmooth[i];
    return o;
  }

  /**
   * Nearest point on the main loop. `hint` is a recent segment index: when given, only a
   * window around it is searched (karts move continuously); pass null for a full scan.
   */
  function nearest(x, y, hint) {
    const q = nearestArc(main, x, y, hint);
    const i = q.seg;
    return { ...q, tangent: tan[i], normal: nor[i], curv: curvSmooth[i] };
  }

  /**
   * A kart's lap progress fraction [0,1): on the shortcut it is mapped linearly between the
   * entry and exit arc positions, so sectors and the finish line still work.
   */
  function progressAt(x, y, hint) {
    const scq = pointToShortcut(x, y);
    if (scq.d < CFG.shortcutHalfWidth + 26) {
      const frac = scq.seg / (sc.pts.length - 1);
      return { frac: ((entryS + (exitS - entryS) * frac) % L) / L, onShortcut: true, lat: scq.d, shortcutT: frac };
    }
    const q = nearestArc(main, x, y, hint);
    return { frac: q.s / L, onShortcut: false, lat: q.lat, seg: q.seg };
  }

  /** Surface under a kart: 0 road, 1 shortcut sand, 2 tank floor (slow), from a progress query. */
  function surfaceOf(prog) {
    if (prog.onShortcut && prog.lat <= CFG.shortcutHalfWidth) return 1;
    if (!prog.onShortcut && Math.abs(prog.lat) <= halfW) return 0;
    return 2;
  }

  /** Hazard-zone queries: boost strip hit, slick hit, current force, as one object. */
  function zonesAt(x, y) {
    let boost = false;
    for (const z of CFG.boostStrips) {
      if (pointSegment(x, y, z.x1, z.y1, z.x2, z.y2).d < z.r) { boost = true; break; }
    }
    let slick = false;
    for (const z of CFG.slicks) {
      if (dist(x, y, z.x, z.y) < z.r) { slick = true; break; }
    }
    const cur = CFG.current;
    const inCurrent = x > cur.x && x < cur.x + cur.w && y > cur.y && y < cur.y + cur.h;
    let current = null;
    if (inCurrent) {
      // Force fades near the zone's edges, so a shoved kart can always fight free.
      const edge = 90;
      const fx = Math.min((x - cur.x) / edge, (cur.x + cur.w - x) / edge, 1);
      const fy = Math.min((y - cur.y) / edge, (cur.y + cur.h - y) / edge, 1);
      const fade = Math.max(fx, fy);
      current = { fx: cur.fx * fade, fy: cur.fy * fade };
    }
    return { boost, slick, current };
  }

  return {
    L,
    pts: P,
    cum: main.cum,
    tan,
    nor,
    curv: curvSmooth,
    edgeL,
    edgeR,
    line,
    shortcut: { pts: sc.pts, tan: scTan, length: sc.length, entryS, exitS },
    pearls,
    decor,
    sampleAt,
    nearest,
    progressAt,
    surfaceOf,
    zonesAt,
    sectors: CFG.sectors,
  };
}

/** Shared nearest-arc scan with a hint window. */
function nearestArc(main, x, y, hint) {
  const P = main.pts;
  const n = P.length;
  let best = { d2: Infinity, seg: 0, cx: 0, cy: 0, t: 0 };
  const scan = (i) => {
    const a = P[i];
    const b = P[(i + 1) % n];
    const abx = b.x - a.x;
    const aby = b.y - a.y;
    const len2 = abx * abx + aby * aby || 1;
    const tt = clamp(((x - a.x) * abx + (y - a.y) * aby) / len2, 0, 1);
    const cx = a.x + abx * tt;
    const cy = a.y + aby * tt;
    const dx = x - cx;
    const dy = y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 < best.d2) best = { d2, seg: i, cx, cy, t: tt };
  };
  if (hint == null) {
    for (let i = 0; i < n; i += 1) scan(i);
  } else {
    const win = 42;
    for (let k = -win; k <= win; k += 1) scan(((hint + k) % n + n) % n);
    if (best.d2 > (halfWCheck()) ) {
      // Lost the thread (respawn, big shove): fall back to a full scan.
      for (let i = 0; i < n; i += 1) scan(i);
    }
  }
  const a = P[best.seg];
  const b = P[(best.seg + 1) % n];
  const segLen = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const s = main.cum[best.seg] + segLen * best.t;
  // Signed lateral offset: positive = left of travel direction.
  const tn = { x: (b.x - a.x) / segLen, y: (b.y - a.y) / segLen };
  const lat = (x - best.cx) * -tn.y + (y - best.cy) * tn.x;
  return { s, lat, seg: best.seg, cx: best.cx, cy: best.cy };
}

function halfWCheck() {
  return (CFG.roadHalfWidth * 3.2) ** 2;
}
