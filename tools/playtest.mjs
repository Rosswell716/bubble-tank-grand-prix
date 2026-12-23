// tools/playtest.mjs — a real end-to-end drive of the game through Chrome DevTools
// Protocol: launches headless Chrome, loads the game, sends genuine keyboard and mouse
// events, and asserts the race reacts (throttle, steering, drift+boost, mouse mode,
// restart, and lap counting on the title screen's attract race).
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const CHROME = 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe';
const PORT = 9333;
const URL = 'http://localhost:8264/';
// A fresh profile dir per run: a reused one left over from a hard kill swallows input.
const PROFILE = `C:/Users/dell/AppData/Local/Temp/claude/chrome-playtest-${Date.now()}`;

const log = (...a) => console.log('[playtest]', ...a);
let failures = 0;
function check(name, ok, detail = '') {
  if (ok) log(`PASS ${name} ${detail}`);
  else { failures += 1; log(`FAIL ${name} ${detail}`); }
}

const chrome = spawn(CHROME, [
  '--headless=new', '--disable-gpu', '--no-first-run',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${PROFILE}`,
  '--force-device-scale-factor=1', '--window-size=1280,720', URL,
], { stdio: 'ignore' });

async function findTarget() {
  for (let i = 0; i < 40; i += 1) {
    await sleep(500);
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      const list = await res.json();
      const page = list.find((t) => t.type === 'page' && t.url.startsWith('http://localhost'));
      if (page) return page.webSocketDebuggerUrl;
    } catch { /* not up yet */ }
  }
  throw new Error('chrome target not found');
}

const ws = new WebSocket(await findTarget());
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
};
function send(method, params = {}) {
  msgId += 1;
  const id = msgId;
  return new Promise((res) => {
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
  });
}
async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true });
  return r.result?.result?.value;
}
const keyDown = (k, code, vk) => send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const keyUp = (k, code, vk) => send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
const mouse = (type, x, y, button = 'left', extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button, ...extra });
async function toView(x, y) {
    const r = await evalJs('(() => { const r = document.getElementById(game).getBoundingClientRect(); return { l: r.left, t: r.top, w: r.width, h: r.height }; })()');
    return { x: Math.round(r.l + x * r.w / 1280), y: Math.round(r.t + y * r.h / 720) };
  }
  const playerSnap = () => evalJs('(() => { const r = window.__btgp.state.race; const k = r.karts[r.playerIndex]; return { sp: Math.hypot(k.vx, k.vy), h: k.heading, drift: k.driftState, boost: k.boostT, lap: k.lap, x: k.x, y: k.y, lat: k.lat }; })()');

try {
  // Let the page boot (bake, attract race).
  await sleep(3000);
  let st = await evalJs('window.__btgp ? window.__btgp.state.screen : "no-handle"');
  check('boots to title', st === 'title', `screen=${st}`);

  // Start a player race with Enter.
  await keyDown('Enter', 'Enter', 13);
  await keyUp('Enter', 'Enter', 13);
  await sleep(300);
  st = await evalJs('window.__btgp.state.screen');
  check('Enter starts race', st === 'race', `screen=${st}`);
  let race = await evalJs('window.__btgp.state.race');
  check('countdown begins', race?.state === 'countdown', `state=${race?.state}`);

  // Wait for GO.
  await sleep(3600);
  race = await evalJs('window.__btgp.state.race');
  check('race goes live', race?.state === 'racing', `state=${race?.state}`);

  // Throttle only, straight ahead: speed must build.
  await keyDown('ArrowUp', 'ArrowUp', 38);
  await sleep(1300);
  let p = await playerSnap();
  check('throttle builds speed', p.sp > 250, `speed=${p.sp.toFixed(0)}`);

  // A short steering tap turns the kart (measured before the correcting tap).
  const h0 = (await playerSnap()).h;
  await keyDown('ArrowRight', 'ArrowRight', 39);
  await sleep(350);
  await keyUp('ArrowRight', 'ArrowRight', 39);
  p = await playerSnap();
  const dh = Math.abs(p.h - h0);
  check('steering turns kart', dh > 0.15 && dh < 5.5, `|Δheading|=${dh.toFixed(2)} rad`);
  await keyDown('ArrowLeft', 'ArrowLeft', 37);
  await sleep(320);
  await keyUp('ArrowLeft', 'ArrowLeft', 37);

  // Controlled drift: place the kart on the bottom straight at speed, then hold Space
  // while turning — the state is set up through the debug handle so the check is stable.
  await evalJs('(() => { const r = window.__btgp.state.race; const k = r.karts[r.playerIndex]; const q = r.track.sampleAt(1250); k.x = q.x; k.y = q.y; k.heading = q.angle; k.vx = Math.cos(q.angle) * 430; k.vy = Math.sin(q.angle) * 430; k.lastSeg = q.i; k.driftState = "grip"; k.boostT = 0; k.spinT = 0; k.invulnT = 0; return 1; })()');
  await keyDown('ArrowRight', 'ArrowRight', 39);
  await keyDown(' ', 'Space', 32);
  await sleep(850);
  p = await playerSnap();
  check('space initiates drift', p.drift === 'drift', `state=${p.drift}`);
  await keyUp(' ', 'Space', 32);
  await keyUp('ArrowRight', 'ArrowRight', 39);
  await sleep(250);
  p = await playerSnap();
  check('drift release boosts', p.boost > 0.2, `boostT=${p.boost?.toFixed(2)}`);
  await keyUp('ArrowLeft', 'ArrowLeft', 37);
  await keyUp('ArrowUp', 'ArrowUp', 38);

  // Controlled mouse check: kart on the straight at modest speed, cursor placed ahead.
  await evalJs('(() => { const r = window.__btgp.state.race; const k = r.karts[r.playerIndex]; const q = r.track.sampleAt(1400); k.x = q.x; k.y = q.y; k.heading = q.angle; k.vx = Math.cos(q.angle) * 90; k.vy = Math.sin(q.angle) * 90; k.lastSeg = q.i; k.boostT = 0; return 1; })()');
  const aim = await evalJs('(() => { const s = window.__btgp.state; const k = s.race.karts[s.race.playerIndex]; const c = window.__btgp.debug().cam; const hx = Math.cos(k.heading), hy = Math.sin(k.heading); return { x: 640 + (k.x + hx * 300 - c.x) * c.zoom, y: 360 + (k.y + hy * 300 - c.y) * c.zoom }; })()');
  const mx = Math.max(40, Math.min(1240, Math.round(aim.x)));
  const my = Math.max(40, Math.min(680, Math.round(aim.y)));
  await mouse('mouseMoved', mx, my);
  await sleep(400);
  const before = (await playerSnap()).sp;
  await mouse('mousePressed', mx, my, 'left', { clickCount: 1 });
  await sleep(1200);
  p = await playerSnap();
  await mouse('mouseReleased', mx, my, 'left', { clickCount: 1 });
  check('mouse button accelerates', p.sp > before + 100, `before=${before.toFixed(0)} after=${p.sp.toFixed(0)}`);

  // Back to the title screen; the attract race there proves lap counting in-browser.
  await keyDown('Escape', 'Escape', 27);
  await keyUp('Escape', 'Escape', 27);
  await sleep(400);
  st = await evalJs('window.__btgp.state.screen');
  check('Escape returns to title', st === 'title', `screen=${st}`);

  // Pause overlay's quit button: a mouse player's way out of a race.
  await keyDown('Enter', 'Enter', 13);
  await keyUp('Enter', 'Enter', 13);
  await sleep(4000);
  await keyDown('p', 'KeyP', 80);
  await keyUp('p', 'KeyP', 80);
  await sleep(350);
  const paused = await evalJs('window.__btgp.state.paused');
  check('P pauses the race', paused === true, `paused=${paused}`);
  // Button rect is fixed by the layout: 320x64 centred at (640, 436).
  const qv = await toView(640, 436);
  await mouse('mouseMoved', qv.x, qv.y);
  await sleep(150);
  await mouse('mousePressed', qv.x, qv.y, 'left', { clickCount: 1 });
  await mouse('mouseReleased', qv.x, qv.y, 'left', { clickCount: 1 });
  await sleep(350);
  st = await evalJs('window.__btgp.state.screen');
  check('quit button returns to title', st === 'title', `screen=${st}`);

  let attractLap = 0;
  for (let i = 0; i < 24; i += 1) {
    await sleep(2000);
    attractLap = await evalJs('Math.max(...window.__btgp.state.race.karts.map(k => k.lap))');
    if (attractLap >= 1) break;
  }
  check('laps are counted (attract race)', attractLap >= 1, `best lap=${attractLap}`);

  const errs = await evalJs('window.__errs || 0');
  const boots = await evalJs('window.__bootCount || 0');
  check('single boot, no runtime errors', errs === 0 && boots === 1, `errs=${errs} boots=${boots}`);
} finally {
  log(failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`);
  ws.close();
  chrome.kill();
  process.exit(failures === 0 ? 0 : 1);
}
