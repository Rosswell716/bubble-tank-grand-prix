// shots.js — the four screenshot scenes behind ?shot=grid|play|lastlap|results. Each plays
// the real rules forward from a fresh seeded race, every kart on autopilot, until the frame
// the shot wants, then freezes there: the picture is what a real race looks like at that
// moment, and the same seed always renders the same frame.

const STEP = 1 / 60;

export const SHOT_SCENES = {
  // The starting grid: karts locked on their slots under the countdown lights.
  grid: { steps: 1.1 * 60, hideResults: true },
  // Mid-race: drifting through traffic with an item in hand, pearls and a mine nearby.
  play: { steps: 41 * 60, giveItem: 'star', drift: true },
  // The final lap banner with a fight for the lead.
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
    // Run to mid-race, then make the moment sing: give the player an item and
    // hold a drift for the last 46 steps so sparks and slide are in frame.
    const total = cfg.steps;
    runSteps(race, total - 46);
    const player = race.karts[race.playerIndex];
    player.item = cfg.giveItem;
    player.rouletteT = 0;
    player.shotHoldDrift = true;
    for (let i = 0; i < 46; i += 1) {
      if (i === 8 && player.driftState !== 'drift') {
        player.driftState = 'drift';
        player.driftDir = 1;
        player.driftCharge = 1.6;
      }
      race.update(STEP, { throttle: 0, brake: 0, steer: 0, drift: false, item: false });
    }
    return;
  }

  if (scene === 'lastlap') {
    // Race until the player's own FINAL LAP banner is well up, so the frame has the
    // banner, a packed field and a lap or two of gap-free racing behind it.
    const player = race.karts[race.playerIndex];
    runSteps(race, cfg.steps, 1, {
      before: (r, i) => i > 60 * 24 && r.banners.some((b) => b.text === 'FINAL LAP!' && b.kart === player && b.t > 0.2),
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
