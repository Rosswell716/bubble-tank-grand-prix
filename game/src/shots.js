// shots.js — the four screenshot scenes behind ?shot=grid|play|lastlap|results. Each plays
// the real rules forward from a fresh seeded race, every kart on autopilot, until the frame
// the shot wants, then freezes there: the picture is what a real race looks like at that
// moment, and the same seed always renders the same frame.

const STEP = 1 / 60;

export const SHOT_SCENES = {
  // The start: GO! just fired, all eight karts still bunched on the grid slots with the
  // camera pulled back wide enough to hold every one of them in frame.
  grid: { steps: 3.98 * 60, hideResults: true },
  // Mid-race: drifting through traffic with an item in hand, pearls and a mine nearby.
  play: { steps: 41 * 60, giveItem: 'star', drift: true },
  // The final lap banner as the player takes the line into lap 3, finish line in frame.
  lastlap: { steps: 40 * 60 },
  // The full race run to its end: standings table on screen.
  results: { steps: 130 * 60, timeScale: 2.4 },
};

/** Step a race forward synchronously; returns seconds simulated. */
function runSteps(race, steps, timeScale = 1, hooks) {
  const dt = STEP * timeScale;
  for (let i = 0; i < steps; i += 1) {
    if (hooks && hooks.before && hooks.before(race, i)) break;
    race.update(dt, { throttle: 0, brake: 0, steer: 0, drift: false, item: false });
  }
}

export function runShot(scene, race) {
  const cfg = SHOT_SCENES[scene] ?? SHOT_SCENES.grid;

  if (scene === 'grid') {
    // A tick of countdown so lights are lit; karts are still held on the grid.
    runSteps(race, cfg.steps);
    return;
  }

  if (scene === 'play') {
    // Run to mid-race, then stage the moment: the player is placed at the entry of the
    // top esses at speed, item in the slot, and held in a drift for the last 45 steps —
    // sparks, spray, gauge and slide all in frame at the freeze.
    const total = cfg.steps;
    runSteps(race, total - 45);
    const player = race.karts[race.playerIndex];
    player.item = cfg.giveItem;
    player.rouletteT = 0;
    player.shotHoldDrift = true;
    const q = race.track.sampleAt(0.365 * race.track.L); // the esses, mid-corner entry
    player.x = q.x;
    player.y = q.y;
    player.heading = q.angle;
    player.vx = Math.cos(q.angle) * 430;
    player.vy = Math.sin(q.angle) * 430;
    player.lastSeg = q.i;
    player.boostT = 0;
    player.spinT = 0;
    player.invulnT = 0;
    for (let i = 0; i < 45; i += 1) {
      if (player.driftState !== 'drift') {
        player.driftState = 'drift';
        player.driftDir = 1;
        player.driftCharge = 1.8;
      }
      race.update(STEP, { throttle: 0, brake: 0, steer: 0, drift: false, item: false });
      // Keep the slide fed: hold speed along the heading so nothing releases the drift.
      const sp = Math.hypot(player.vx, player.vy);
      if (sp < 360) {
        const f = 400 / (sp || 1);
        player.vx *= f;
        player.vy *= f;
      }
      player.driftCharge = Math.min(2.45, player.driftCharge + STEP);
    }
    return;
  }

  if (scene === 'lastlap') {
    // Race until the player's own FINAL LAP banner fires — the moment they cross the
    // finish line into lap 3 — and freeze just past it, so the checkered line is in
    // frame behind the sprinting field.
    const player = race.karts[race.playerIndex];
    runSteps(race, cfg.steps, 1, {
      before: (r, i) => i > 60 * 24 && r.banners.some((b) => b.text === 'FINAL LAP!' && b.kart === player && b.t > 0.04),
    });
    return;
  }

  if (scene === 'results') {
    // Fast-forward the whole race (all karts driven) until the player has finished
    // and the results panel is well up.
    runSteps(race, cfg.steps, cfg.timeScale, {
      before: (r) => r.playerFinishedAt != null && r.time - r.playerFinishedAt > 2.0,
    });
    return;
  }
}
