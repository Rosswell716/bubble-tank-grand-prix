// input.js — keyboard and mouse, both first-class. Keyboard: WASD/arrows, SPACE drift,
// SHIFT item. Mouse: steer toward the cursor, hold LEFT to accelerate, hold RIGHT to drift.
// The two can be mixed freely; whichever moved last is what the on-screen hints reflect.

import { clamp, angDiff, TAU } from './util.js';

const KEY_THROTTLE = new Set(['KeyW', 'ArrowUp']);
const KEY_BRAKE = new Set(['KeyS', 'ArrowDown']);
const KEY_LEFT = new Set(['KeyA', 'ArrowLeft']);
const KEY_RIGHT = new Set(['KeyD', 'ArrowRight']);
const KEY_DRIFT = new Set(['Space']);
const KEY_ITEM = new Set(['ShiftLeft', 'ShiftRight', 'KeyE', 'ControlLeft', 'ControlRight']);

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.mouse = { x: 0, y: 0, left: false, right: false, inside: false };
    this.mode = 'keys';
    this.onFirstGesture = null;
    this.onPress = null; // (action) => void for menus: 'start', 'again', 'pause', 'mute', 'item'
    this.clicks = [];

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.gesture();
      if (this.onPress) {
        if (e.code === 'Enter') this.onPress('start');
        if (e.code === 'KeyR') this.onPress('again');
        if (e.code === 'Escape') this.onPress('title');
        if (e.code === 'KeyP') this.onPress('pause');
        if (e.code === 'KeyM') this.onPress('mute');
      }
      if (KEY_DRIFT.has(e.code) || KEY_ITEM.has(e.code)) e.preventDefault();
      if (KEY_THROTTLE.has(e.code) || KEY_BRAKE.has(e.code) ||
        KEY_LEFT.has(e.code) || KEY_RIGHT.has(e.code)) this.mode = 'keys';
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    canvas.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      this.mouse.x = (e.clientX - r.left) * (canvas.width / r.width);
      this.mouse.y = (e.clientY - r.top) * (canvas.height / r.height);
      this.mouse.inside = true;
      this.mode = 'mouse';
    });
    canvas.addEventListener('mouseleave', () => {
      this.mouse.inside = false;
    });
    canvas.addEventListener('mousedown', (e) => {
      this.gesture();
      if (e.button === 0) {
        this.mouse.left = true;
        this.clicks.push({ x: this.mouse.x, y: this.mouse.y });
        this.mode = 'mouse';
      }
      if (e.button === 2) {
        this.mouse.right = true;
        e.preventDefault();
      }
      if (e.button === 1) {
        if (this.onPress) this.onPress('item');
        e.preventDefault();
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouse.left = false;
      if (e.button === 2) this.mouse.right = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  gesture() {
    if (this.onFirstGesture) {
      const fn = this.onFirstGesture;
      this.onFirstGesture = null;
      fn();
    }
  }

  /** Take any queued canvas clicks (menu buttons). */
  takeClicks() {
    const c = this.clicks;
    this.clicks = [];
    return c;
  }

  /**
   * Build the Controls object for the player kart. `cam` is the current camera (world point
   * at the view center + zoom) so the cursor's world position can be worked out.
   */
  controls(view, cam) {
    let throttle = 0;
    let brake = 0;
    let steer = 0;
    let drift = false;
    let item = false;

    for (const k of this.keys) {
      if (KEY_THROTTLE.has(k)) throttle = 1;
      if (KEY_BRAKE.has(k)) brake = 1;
      if (KEY_LEFT.has(k)) steer -= 1;
      if (KEY_RIGHT.has(k)) steer += 1;
      if (KEY_DRIFT.has(k)) drift = true;
      if (KEY_ITEM.has(k)) item = true;
    }

    if (this.mouse.inside && cam) {
      // World position of the cursor.
      const wx = cam.x + (this.mouse.x - view.w / 2) / cam.zoom;
      const wy = cam.y + (this.mouse.y - view.h / 2) / cam.zoom;
      const dx = wx - this.px;
      const dy = wy - this.py;
      if (dx * dx + dy * dy > 26 * 26) {
        const want = Math.atan2(dy, dx);
        const d = angDiff(want, this.pheading);
        steer = clamp(d * 2.4, -1, 1);
      }
      if (this.mouse.left) throttle = 1;
      if (this.mouse.right) drift = true;
    }

    return { throttle, brake, steer: clamp(steer, -1, 1), drift, item };
  }

  /** The renderer tells input where the kart is each frame (for mouse steering). */
  trackKart(kart) {
    this.px = kart.x;
    this.py = kart.y;
    this.pheading = kart.heading;
  }
}
