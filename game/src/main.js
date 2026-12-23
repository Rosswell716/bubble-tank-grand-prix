// main.js — bootstraps Bubble Tank Grand Prix: the canvas, the loop, and the screen state
// machine (title → race → results). ?shot=<scene>&seed=<n> renders one deterministic frame
// for screenshots instead of running the game live.

import { CFG } from './config.js';
import { createTrack } from './track.js';
import { Race } from './race.js';
import { Renderer } from './render.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { AudioSys } from './audio.js';
import { runShot } from './shots.js';
import { hashSeed, clamp } from './util.js';

const VIEW_W = 1280;
const VIEW_H = 720;
const STEP = 1 / 60;

function boot() {
  // Runtime error counter a playtest can read.
  window.__errs = 0;
  window.__bootCount = (window.__bootCount || 0) + 1;
  window.addEventListener('error', () => { window.__errs += 1; });

  const canvas = document.getElementById('game');
  canvas.width = VIEW_W;
  canvas.height = VIEW_H;
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('status');

  const params = new URLSearchParams(location.search);
  const shotMode = params.get('shot');
  const seedText = params.get('seed') ?? 'bubble';
  const seed = hashSeed(seedText);

  const track = createTrack();
  const renderer = new Renderer(track);
  const hud = new Hud(track);
  const input = new Input(canvas);
  const audio = new AudioSys();
  input.onFirstGesture = () => audio.unlock();

  const view = { w: VIEW_W, h: VIEW_H, dt: STEP };
  let screen = 'title'; // title | race
  let race = null;
  let paused = false;
  let time = 0;
  let acc = 0;
  let lastNow = performance.now();
  let hover = null;

  function newRace(opts = {}) {
    const r = new Race(track, { seed, ...opts });
    screen = 'race';
    paused = false;
    return r;
  }

  // Attract mode: an AI-only race drifts behind the title.
  race = newRace({ autopilot: true });
  screen = 'title';

  function startPlayerRace() {
    race = newRace({ seed: hashSeed(seedText + String(Date.now())) });
    audio.event('click', null);
  }

  function quitToTitle() {
    race = newRace({ autopilot: true });
    screen = 'title';
    paused = false;
  }

  input.onPress = (action) => {
    if (action === 'start') {
      if (screen === 'title') startPlayerRace();
    } else if (action === 'again') {
      if (screen === 'race' && race.resultsReady) startPlayerRace();
    } else if (action === 'title') {
      if (screen === 'race') quitToTitle();
    } else if (action === 'pause') {
      if (screen === 'race' && !race.resultsReady) paused = !paused;
    } else if (action === 'mute') {
      audio.setMuted(!audio.muted);
    } else if (action === 'item') {
      // Middle-click item use.
      if (screen === 'race' && race && !race.opts.autopilot) {
        race.items.use(race.karts[race.playerIndex], race.karts, race);
      }
    }
  };

  // Button clicks: title start, pause quit, results restart, item slot.
  function handleClicks() {
    for (const c of input.takeClicks()) {
      if (screen === 'title' && hud.startRect) {
        const r = hud.startRect;
        if (c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h) startPlayerRace();
      }
      if (screen === 'race' && paused && hud.quitRect) {
        const r = hud.quitRect;
        if (c.x >= r.x && c.x <= r.x + r.w && c.y >= r.y && c.y <= r.y + r.h) {
          quitToTitle();
          continue;
        }
      }
      if (screen === 'race' && race.resultsReady) {
        // Click anywhere on the results panel area to race again.
        if (c.y > VIEW_H / 2 + 130) startPlayerRace();
      } else if (screen === 'race') {
        // Clicking the item slot fires the item (mouse-only play).
        const k = race.karts[race.playerIndex];
        const x = 24;
        const y = VIEW_H - 92 - 26 - 12;
        if (c.x >= x && c.x <= x + 118 && c.y >= y && c.y <= y + 118) {
          race.items.use(k, race.karts, race);
        }
      }
    }
  }

  // ------------------------------------------------------------------ loop

  function frame(now) {
    const dt = clamp((now - lastNow) / 1000, 0, 0.1);
    lastNow = now;
    time += dt;
    acc += dt;
    while (acc >= STEP) {
      step(STEP);
      acc -= STEP;
    }
    render();
    requestAnimationFrame(frame);
  }

  function step(dt) {
    renderer.update(dt);
    hud.update(dt);
    if (screen === 'title') {
      // Attract race runs itself; camera follows the leader.
      race.update(dt, IDLE);
      return;
    }
    if (paused) return;
    const player = race.karts[race.playerIndex];
    input.trackKart(player);
    const controls = input.controls(view, lastCam);
    race.update(dt, controls);
    // Sound: engine + events.
    const speed01 = clamp(Math.hypot(player.vx, player.vy) / CFG.physics.maxSpeed, 0, 1.2);
    audio.update(dt, speed01, player.boostVis > 0.3 || player.allyT > 0, race.state === 'racing');
    for (const ev of race.events) {
      audio.event(ev.kind, ev.data);
      renderer.shakeOn(ev.kind);
    }
    race.events.length = 0;
    // Status line for screen readers.
    if (status && race.state === 'racing' && Math.floor(time) % 2 === 0) {
      status.textContent = `Lap ${clamp(player.lap + 1, 1, CFG.laps)} of ${CFG.laps}, position ${player.place} of 8.`;
    }
  }

  let lastCam = null;

  function render() {
    const opts = {};
    if (screen === 'title') opts.hideResults = true;
    const cam = renderer.draw(ctx, race, { ...view, snap: lastCam == null }, time);
    lastCam = cam;
    if (screen === 'title') {
      hud.drawTitle(ctx, view, time, hover);
    } else {
      hud.draw(ctx, race, view, time, opts);
      if (paused) hud.drawPause(ctx, view, hover);
    }
    if (audio.muted) {
      ctx.font = '700 14px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText('MUTED (M)', VIEW_W - 90, VIEW_H - 14);
    }
    if (screen === 'title') {
      // Button hover state for the mouse.
      hover = input.mouse.inside && hud.startRect &&
        input.mouse.x >= hud.startRect.x && input.mouse.x <= hud.startRect.x + hud.startRect.w &&
        input.mouse.y >= hud.startRect.y && input.mouse.y <= hud.startRect.y + hud.startRect.h ? 'start' : null;
      canvas.style.cursor = hover === 'start' ? 'pointer' : 'default';
    } else if (paused) {
      hover = input.mouse.inside && hud.quitRect &&
        input.mouse.x >= hud.quitRect.x && input.mouse.x <= hud.quitRect.x + hud.quitRect.w &&
        input.mouse.y >= hud.quitRect.y && input.mouse.y <= hud.quitRect.y + hud.quitRect.h ? 'quit' : null;
      canvas.style.cursor = hover === 'quit' ? 'pointer' : 'default';
    } else {
      hover = null;
      canvas.style.cursor = 'default';
    }
    handleClicks();
  }

  // ------------------------------------------------------------------ screenshots

  if (shotMode) {
    // Deterministic single frame: run the scene synchronously, draw once, stop.
    race = new Race(track, { seed, autopilot: true });
    runShot(shotMode, race);
    time = race.time || 3;
    renderer.draw(ctx, race, { ...view, snap: true }, time);
    hud.draw(ctx, race, view, time, { hideResults: shotMode === 'grid' });
    return;
  }

  // A read-only handle for playtests: lets a driver (or a curious player in devtools)
  // watch the live state without touching the game loop.
  window.__btgp = {
    get state() {
      return { screen, race, paused, time };
    },
    debug() {
      return {
        keys: [...input.keys],
        mode: input.mode,
        controls: input.controls(view, lastCam),
        cam: lastCam,
      };
    },
  };

  requestAnimationFrame(frame);
}

const IDLE = { throttle: 0, brake: 0, steer: 0, drift: false, item: false };

boot();
