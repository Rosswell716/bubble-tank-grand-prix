// audio.js — every sound is synthesized with WebAudio at run time: no files, no network.
// The engine is a pair of detuned oscillators whose pitch follows the player's speed;
// effects are one-shot envelopes; the finish is a little jingle. Starts on first gesture.

export class AudioSys {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.ready = false;
    this.engine = null;
    this.ambT = 0;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext ?? window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.42;
      this.master.connect(this.ctx.destination);
      this.buildEngine();
      this.ready = true;
    } catch {
      // No audio: the game plays on in silence.
    }
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.42;
  }

  buildEngine() {
    const ctx = this.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 900;
    filter.Q.value = 1.1;
    const o1 = ctx.createOscillator();
    o1.type = 'sawtooth';
    o1.frequency.value = 70;
    const o2 = ctx.createOscillator();
    o2.type = 'square';
    o2.frequency.value = 35;
    const o2g = ctx.createGain();
    o2g.gain.value = 0.5;
    o1.connect(filter);
    o2.connect(o2g).connect(filter);
    filter.connect(gain).connect(this.master);
    o1.start();
    o2.start();
    this.engine = { o1, o2, gain, filter };
  }

  /** Call every frame with the player's normalized speed. */
  update(dt, speed01, boosting, racing) {
    if (!this.ready) return;
    const e = this.engine;
    const target = racing ? 0.10 + speed01 * 0.14 + (boosting ? 0.05 : 0) : 0;
    e.gain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
    const f = 62 + speed01 * 190 + (boosting ? 40 : 0);
    e.o1.frequency.setTargetAtTime(f, this.ctx.currentTime, 0.05);
    e.o2.frequency.setTargetAtTime(f * 0.5, this.ctx.currentTime, 0.05);
    e.filter.frequency.setTargetAtTime(500 + speed01 * 2100, this.ctx.currentTime, 0.1);

    // Soft ambient bubble pops.
    this.ambT -= dt;
    if (this.ambT <= 0) {
      this.ambT = 2 + Math.random() * 4;
      this.blip(300 + Math.random() * 500, 0.03, 0.05, 'sine');
    }
  }

  /** Simple one-shot tone. */
  blip(freq, dur, vol, type = 'square', slide = 0) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    o.connect(g).connect(this.master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }

  noise(dur, vol, freqFrom, freqTo) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.9;
    f.frequency.setValueAtTime(freqFrom, t0);
    f.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t0);
  }

  /** Race event → sound. */
  event(kind, data) {
    if (!this.ready) return;
    switch (kind) {
      case 'count': this.blip(392, 0.14, 0.2); break;
      case 'go': this.blip(784, 0.34, 0.24); break;
      case 'pickup': this.blip(880, 0.07, 0.16, 'sine'); this.blip(1318, 0.1, 0.14, 'sine'); break;
      case 'itemget': this.blip(660, 0.09, 0.16, 'triangle'); this.blip(990, 0.14, 0.14, 'triangle'); break;
      case 'boost':
      case 'driftboost': this.noise(0.5, 0.3, 400, 3600); this.blip(300, 0.4, 0.1, 'sawtooth', 500); break;
      case 'strip': this.noise(0.35, 0.22, 900, 2600); break;
      case 'hop': this.blip(240, 0.08, 0.1, 'sine', 120); break;
      case 'spin': this.blip(520, 0.5, 0.2, 'sawtooth', -360); break;
      case 'shieldblock': this.blip(1200, 0.12, 0.18, 'sine'); this.blip(800, 0.2, 0.14, 'sine'); break;
      case 'shield': this.blip(1000, 0.16, 0.14, 'sine'); break;
      case 'dropmine': this.blip(180, 0.12, 0.16, 'square'); break;
      case 'starthrow': this.noise(0.3, 0.2, 2000, 700); break;
      case 'minepop': this.noise(0.4, 0.4, 300, 120); this.blip(140, 0.3, 0.24, 'square', -60); break;
      case 'starhit': this.blip(700, 0.25, 0.2, 'sawtooth', -400); break;
      case 'wall': case 'bump': this.noise(0.16, 0.24, 500, 180); break;
      case 'slick': this.noise(0.4, 0.14, 2200, 500); break;
      case 'finallap': this.blip(660, 0.14, 0.2, 'square'); this.blip(880, 0.2, 0.2, 'square'); break;
      case 'finish': this.jingle([523, 659, 784, 1047]); break;
      default: break;
    }
  }

  jingle(notes) {
    if (!this.ready) return;
    notes.forEach((f, i) => {
      setTimeout(() => this.blip(f, 0.22, 0.2, 'triangle'), i * 130);
    });
  }
}
