// Procedural audio: every sound and the orchestral soundtrack are synthesized live with WebAudio.
import { SfxBank } from './sfxbank.js';
import { Orchestra } from './music.js';
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
export class Audio {
  constructor() {
    this.ctx = null; this.muted = localStorage.getItem('fc_muted') === '1'; this.musicOn = localStorage.getItem('fc_music') !== '0'; this.intensity = 0;
    // Performance: busy 80-nation games fire hundreds of sounds a second. A voice pool caps
    // concurrent one-shot voices, and every public sound is rate limited per name.
    this.voices = []; this.maxVoices = 40; this._rate = new Map();
    const SKIP = new Set(['constructor', 'init', 'play', 'mood', 'cinematic', 'musicTitle', 'stopMusic', 'resumeMusic', 'endCinematic', 'airSiren', 'glitch', 'crowdRoar', 'say', 'volley', 'mgBurst', 'incoming', 'setMuted', 'setMusic', 'tone', 'noise', 'bed', 'startMusic', 'at', 'kick', 'snare', 'hat', 'bump', '_band', 'power', 'bassN', 'leadN', 'clean', 'piano', 'crash', 'tom', 'radio', 'boogie', 'anthem', 'surf', 'weatherAmbience', '_voice', '_room', '_allow']);
    const LIMIT = { capture: 3, blip: 2, shot: 3, tick: 2, hover: 1, reelTick: 2, click: 2, coin: 2, thud: 2, plant: 2, fire: 2, attack: 2, place: 3, arm: 1, flak: 2 };
    for (const k of Object.getOwnPropertyNames(Audio.prototype)) {
      const d = Object.getOwnPropertyDescriptor(Audio.prototype, k);
      if (SKIP.has(k) || typeof d.value !== 'function') continue;
      const f = d.value, n = LIMIT[k] ?? 1;
      this[k] = function (...a) { if (!this._allow(k, n)) return; return f.apply(this, a); };
    }
  }
  // allow at most n calls of the same sound per 100ms window
  _allow(k, n) {
    const now = performance.now(); let r = this._rate.get(k);
    if (!r || now - r.t > 100) { r = { t: now, n: 0 }; this._rate.set(k, r); }
    return ++r.n <= n;
  }
  // make room for a new voice of loudness vol; false = drop it (pool full of louder voices)
  _room(vol) {
    const now = this.ctx.currentTime, v = this.voices;
    if (v.length >= this.maxVoices) { let w = 0; for (let i = 0; i < v.length; i++) if (v[i].end > now) v[w++] = v[i]; v.length = w; }
    if (v.length < this.maxVoices) return true;
    let k = -1; for (let i = 0; i < v.length; i++) if (v[i].vol <= vol && (k < 0 || v[i].start < v[k].start)) k = i;
    if (k < 0) return false;
    const old = v[k]; v.splice(k, 1);
    try { old.g.gain.cancelScheduledValues(now); old.g.gain.setTargetAtTime(0.0001, now, 0.012); old.src.stop(now + 0.06); } catch (e) {}
    return true;
  }
  _voice(src, g, start, end, vol) { this.voices.push({ src, g, start, end, vol }); }
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.55;
    const comp = this.ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    this.master.connect(comp).connect(this.ctx.destination);
    this.sfx = this.ctx.createGain(); this.sfx.gain.value = 0.9; this.sfx.connect(this.master);
    this.music = this.ctx.createGain(); this.music.gain.value = this.musicOn ? 0.8 : 0; this.music.connect(this.master);
    if (!Audio._noise || Audio._noise.sampleRate !== this.ctx.sampleRate) {
      const len = this.ctx.sampleRate; const buf = this.ctx.createBuffer(1, len, len); const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      Audio._noise = buf;
    }
    this.noiseBuf = Audio._noise;
    // an outdoor reverb so shots and blasts sit in a landscape
    this.fxRev = this.ctx.createConvolver(); this.fxRev.buffer = Orchestra.hall(this.ctx, 2.4);
    this.fxWet = this.ctx.createGain(); this.fxWet.gain.value = 0.5; this.fxWet.connect(this.fxRev).connect(this.sfx);
    this.bank = new SfxBank(this.ctx); this.bank.build();
    this.startMusic();
  }
  setMuted(m) { this.muted = m; localStorage.setItem('fc_muted', m ? '1' : '0'); if (this.master) this.master.gain.value = m ? 0 : 0.55; }
  setMusic(on) { this.musicOn = on; localStorage.setItem('fc_music', on ? '1' : '0'); if (this.music) this.music.gain.value = on ? 0.8 : 0; }
  get t() { return this.ctx.currentTime; }

  tone(freq, dur, { type = 'sine', vol = 0.3, at = 0, slide = 0, dest = this.sfx, attack = 0.005 } = {}) {
    if (!this.ctx || this.muted) return;
    if (dest === this.sfx && !this._room(vol)) return;
    const t = this.t + at; const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
    if (dest === this.sfx) this._voice(o, g, t, t + dur + 0.05, vol);
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, { vol = 0.3, at = 0, freq = 1000, q = 1, type = 'bandpass', dest = this.sfx, slide = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    if (dest === this.sfx && !this._room(vol)) return;
    const t = this.t + at; const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (slide) f.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(vol, t);
    if (dest === this.sfx) this._voice(s, g, t, t + dur + 0.05, vol); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  click() { this.tone(900, 0.05, { type: 'square', vol: 0.06 }); }
  coin(n = 1) { for (let i = 0; i < Math.min(n, 8); i++) { this.tone(1567, 0.08, { type: 'square', vol: 0.07, at: i * 0.07 }); this.tone(2093, 0.2, { type: 'square', vol: 0.07, at: i * 0.07 + 0.06 }); } }
  reelTick() { this.tone(1300 + Math.random() * 200, 0.03, { type: 'triangle', vol: 0.08 }); }
  reelStop() { this.tone(140, 0.15, { type: 'square', vol: 0.18, slide: 0.5 }); this.noise(0.06, { vol: 0.2, freq: 2500 }); }
  win(tier = 1) {
    const notes = [523, 659, 784, 1047, 1319, 1568];
    for (let i = 0; i < 3 + tier; i++) this.tone(notes[i % notes.length] * (i >= 6 ? 2 : 1), 0.25, { type: 'square', vol: 0.09, at: i * 0.08 });
    this.coin(2 + tier * 2);
  }
  lose() { this.tone(300, 0.4, { type: 'sawtooth', vol: 0.12, slide: 0.4 }); this.tone(200, 0.5, { type: 'sawtooth', vol: 0.1, at: 0.15, slide: 0.4 }); }
  jackpot() {
    const seq = [523, 659, 784, 1047, 784, 1047, 1319, 1568, 2093];
    seq.forEach((f, i) => { this.tone(f, 0.35, { type: 'square', vol: 0.12, at: i * 0.11 }); this.tone(f / 2, 0.35, { type: 'triangle', vol: 0.15, at: i * 0.11 }); });
    for (let i = 0; i < 24; i++) this.tone(2000 + Math.random() * 2500, 0.12, { type: 'sine', vol: 0.06, at: 0.4 + i * 0.06 });
    this.boom(0.6);
  }
  boom(vol = 0.5, at = 0) {
    if (this.play(vol > 0.75 ? 'bigboom' : 'boom', { vol: Math.min(1, vol * 1.1), at, pan: (Math.random() - 0.5) * 0.8, wet: 0.35 })) return; this.tone(120, 0.6, { type: 'sine', vol, slide: 0.25, at }); this.noise(0.8, { vol: vol * 0.7, freq: 600, slide: 0.2, type: 'lowpass', at }); }
  capture() { this.noise(0.05, { vol: 0.05, freq: 3000 + Math.random() * 2000 }); }
  horn() { [196, 247, 294, 392].forEach((f, i) => this.tone(f, 0.6, { type: 'sawtooth', vol: 0.07, at: i * 0.12, attack: 0.05 })); }
  levelUp() { [392, 523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.3, { type: 'triangle', vol: 0.15, at: i * 0.07 })); this.coin(3); }
  crate(r) { const base = { common: 400, rare: 500, epic: 600, legendary: 700 }[r] || 400; for (let i = 0; i < 6; i++) this.tone(base * Math.pow(1.122, i), 0.2, { type: 'square', vol: 0.08, at: i * 0.06 }); if (r === 'legendary' || r === 'epic') this.jackpot(); else this.coin(4); }
  alarm() { for (let i = 0; i < 3; i++) this.tone(880, 0.15, { type: 'square', vol: 0.1, at: i * 0.25, slide: 0.7 }); }
  dice() { for (let i = 0; i < 8; i++) this.noise(0.03, { vol: 0.2, freq: 1800 + Math.random() * 1500, at: i * 0.05 + Math.random() * 0.02 }); }

  // ------------- action feedback -------------
  drum(at = 0, f = 90, vol = 0.5) { this.tone(f, 0.35, { type: 'sine', vol, slide: 0.45, at }); this.noise(0.12, { vol: vol * 0.4, freq: 900, at }); }
  whoosh(vol = 0.25, at = 0, up = true) { this.noise(0.35, { vol, freq: up ? 400 : 3000, slide: up ? 8 : 0.15, q: 2, at }); }
  attack(size = 0.3, risky = false) {
    if (this.bank?.ready) {
      // an order shouted down the line, the men answer it, rifles open up; big pushes bring the guns and a roar
      const now = performance.now();
      if (!this._lastOrder || now - this._lastOrder > 900) { this._lastOrder = now; this.say(['charge', 'forward', 'gogogo', 'move', 'fire'][(Math.random() * 5) | 0], { vol: 0.5, far: 0.1 }); }
      if (size > 0.35 && (!this._lastRoar || now - this._lastRoar > 2500)) { this._lastRoar = now; this.crowdRoar(0.25 + size * 0.35, 0.25); }
      this.volley(3 + Math.round(size * 8), 0.22 + size * 0.2, 0.15, 0.25);
      if (size > 0.25) this.mgBurst(0.2 + size * 0.15, 0.3 + Math.random() * 0.4, 0.35);
      if (size > 0.5) this.incoming(0.4 + size * 0.3, 0.2);
      if (risky) this.dice();
      this.bump(0.1 + size * 0.25);
      return;
    }
    // war horn stab + drums: bigger armies hit harder
    this.whoosh(0.18 + size * 0.25);
    this.drum(0, 80, 0.35 + size * 0.4); this.drum(0.09, 70, 0.25 + size * 0.3);
    if (size > 0.45) this.drum(0.18, 60, 0.5);
    [146.8, 220, 293.7].forEach((f, i) => this.tone(f, 0.28 + size * 0.3, { type: 'sawtooth', vol: 0.05 + size * 0.05, at: 0.02 + i * 0.015, attack: 0.02 }));
    if (risky) this.dice();
    this.bump(0.1 + size * 0.25);
  }
  blip(step) { const f = 440 * Math.pow(2, Math.min(step, 36) / 12); this.tone(f, 0.07, { type: 'square', vol: 0.05 }); this.tone(f * 1.5, 0.05, { type: 'sine', vol: 0.04, at: 0.02 }); }
  thud(vol = 0.5) { this.tone(70, 0.5, { type: 'sine', vol, slide: 0.5 }); this.noise(0.2, { vol: vol * 0.5, freq: 300, type: 'lowpass' }); }
  plant() { this.thud(0.7); [261.6, 329.6, 392, 523.3].forEach((f, i) => this.tone(f, 0.5, { type: 'triangle', vol: 0.12, at: 0.08 + i * 0.06 })); }
  cash() { this.noise(0.04, { vol: 0.25, freq: 5000 }); this.tone(2637, 0.12, { type: 'square', vol: 0.06, at: 0.04 }); this.tone(3520, 0.3, { type: 'square', vol: 0.06, at: 0.1 }); this.coin(3); }
  siren() { for (let i = 0; i < 2; i++) { this.tone(600, 0.45, { type: 'sawtooth', vol: 0.06, slide: 1.6, at: i * 0.5 }); this.tone(960, 0.45, { type: 'sawtooth', vol: 0.06, slide: 0.62, at: i * 0.5 + 0.25 }); } }
  sting() { [622, 587, 554, 415].forEach((f, i) => this.tone(f, 0.4, { type: 'sawtooth', vol: 0.09, at: i * 0.09, slide: 0.98 })); this.boom(0.35, 0.3); }
  hammer() { for (let i = 0; i < 3; i++) { this.tone(1800, 0.06, { type: 'square', vol: 0.07, at: i * 0.12 }); this.noise(0.05, { vol: 0.3, freq: 3500, q: 4, at: i * 0.12 }); } this.thud(0.3); }
  swoosh() { this.whoosh(0.1, 0, true); }
  hover() { this.tone(1800, 0.025, { type: 'sine', vol: 0.025 }); }
  tick() { this.tone(2400, 0.02, { type: 'square', vol: 0.025 }); }
  lever() { this.tone(220, 0.15, { type: 'square', vol: 0.12, slide: 0.5 }); this.noise(0.1, { vol: 0.25, freq: 900, q: 3, at: 0.05 }); }
  drumroll(dur = 1.2) { const n = Math.floor(dur / 0.045); for (let i = 0; i < n; i++) this.noise(0.05, { vol: 0.08 + i / n * 0.2, freq: 1800, q: 1, at: i * 0.045 }); this.tone(1200, 0.8, { type: 'triangle', vol: 0.0001 }); }
  cymbal(at = 0) { this.noise(1.2, { vol: 0.35, freq: 6000, type: 'highpass', at }); }
  megaphone() { this.tone(300, 0.6, { type: 'square', vol: 0.06, slide: 1.4 }); this.noise(0.6, { vol: 0.12, freq: 1500, q: 6 }); this.horn(); }
  fire() { this.noise(1.4, { vol: 0.4, freq: 300, slide: 6, type: 'lowpass' }); this.boom(0.5, 0.15); }
  underAttack() {
    if (this.bank?.ready) { this.say(Math.random() < 0.5 ? 'hold' : 'medic', { vol: 0.45, far: 0.2 }); this.volley(5, 0.25, 0.2, 0.4); this.incoming(0.4, 0.3); return; } this.tone(330, 0.18, { type: 'square', vol: 0.09 }); this.tone(247, 0.25, { type: 'square', vol: 0.09, at: 0.18 }); this.drum(0, 60, 0.4); }
  loss() { this.tone(110, 0.25, { type: 'sawtooth', vol: 0.06, slide: 0.6 }); }
  fanfare() { [[523, 0], [523, .15], [523, .3], [659, .45], [784, .75], [659, 1.0], [784, 1.15], [1047, 1.45]].forEach(([f, a]) => { this.tone(f, 0.5, { type: 'sawtooth', vol: 0.08, at: a, attack: 0.02 }); this.tone(f / 2, 0.5, { type: 'triangle', vol: 0.12, at: a }); }); this.cymbal(1.45); this.boom(0.6, 1.45); }
  dirge() { [[220, 0], [207.7, .5], [196, 1.0], [146.8, 1.5]].forEach(([f, a]) => this.tone(f, 0.9, { type: 'sawtooth', vol: 0.08, at: a, attack: 0.1 })); this.boom(0.5, 1.5); }

  airRaid() {
    if (this.ctx && this.bank?.ready) { this.airSiren(7, 0.11); return; } for (let i = 0; i < 3; i++) { this.tone(420, 0.9, { type: 'sawtooth', vol: 0.07, slide: 1.9, at: i * 1.1, attack: 0.2 }); this.tone(800, 0.2, { type: 'sawtooth', vol: 0.05, slide: 0.55, at: i * 1.1 + 0.9 }); } }
  drone(dur = 4) { this.tone(70, dur, { type: 'sawtooth', vol: 0.05, attack: 0.8 }); this.tone(73, dur, { type: 'sawtooth', vol: 0.05, attack: 0.8 }); this.noise(dur, { vol: 0.06, freq: 300, type: 'lowpass', slide: 1.5 }); }
  rumble(dur = 3, vol = 0.6) { this.noise(dur, { vol, freq: 120, type: 'lowpass', q: 0.5 }); this.tone(40, dur, { type: 'sine', vol: vol * 0.8, slide: 0.6 }); }
  // nuclear detonation: crack of the flash, delayed pressure wave, long rolling thunder, debris and the rising cloud's roar
  nuke() {
    if (!this.ctx) return;
    if (this.play('nuke', { vol: 1, wet: 0.6 })) { this.tone(50, 4, { type: "sine", vol: 0.5, slide: 0.5 }); this.bump(1); return; }
    // 1. instant crack: broadband snap with a bright transient
    this.noise(0.12, { vol: 0.9, freq: 6000, type: 'highpass', q: 0.5 });
    this.noise(0.35, { vol: 0.6, freq: 2500, slide: 0.15, type: 'lowpass' });
    this.tone(1800, 0.08, { type: 'square', vol: 0.12, slide: 0.2 });
    // 2. delayed pressure wave: massive sub-bass thump that slides down, with a body of low noise
    const w = 0.7 + Math.random() * 0.2;
    this.tone(70, 2.2, { type: 'sine', vol: 0.95, at: w, slide: 0.3, attack: 0.02 });
    this.tone(38, 3.5, { type: 'sine', vol: 0.8, at: w, slide: 0.6, attack: 0.04 });
    this.tone(110, 0.9, { type: 'triangle', vol: 0.35, at: w, slide: 0.25 });
    this.noise(1.6, { vol: 0.85, at: w, freq: 900, slide: 0.08, type: 'lowpass' });
    // 3. long rolling rumble (~7s) that swells and decays, with slow wobble
    this.bed(7.5, { vol: 0.6, at: w + 0.1, freq: 140, q: 0.8, attack: 0.5, slide: 0.45, lfo: 0.7, lfoDepth: 0.35 });
    this.tone(28, 7, { type: 'sine', vol: 0.45, at: w + 0.2, attack: 0.8, slide: 0.85 });
    // debris hiss: crumbling, falling material
    this.bed(5, { vol: 0.16, at: w + 0.4, freq: 3500, q: 0.6, type: 'bandpass', attack: 0.6, lfo: 3, lfoDepth: 0.4 });
    for (let k = 0; k < 10; k++) this.noise(0.05 + Math.random() * 0.12, { vol: 0.12 + Math.random() * 0.1, at: w + 0.5 + Math.random() * 4, freq: 1500 + Math.random() * 3500, q: 2 });
    // distant secondary booms echoing off terrain
    for (let k = 0; k < 4; k++) this.boom(0.35 - k * 0.06, w + 1.4 + k * (0.9 + Math.random() * 0.6));
    // 4. low wind roar as the mushroom cloud climbs: rising filtered noise
    this.bed(6, { vol: 0.3, at: w + 1.2, freq: 220, q: 1.2, type: 'bandpass', attack: 2, slide: 2.6, lfo: 0.25, lfoDepth: 0.5 });
    this.bump?.(1);
  }
  shot(vol = 0.08) {
    if (this.play('rifle', { vol: Math.min(0.6, vol * 3), pan: (Math.random() - 0.5) * 1.2, wet: 0.3, lp: 7000 })) return; this.tone(110 + Math.random() * 40, 0.25, { type: 'sine', vol, slide: 0.4 }); this.noise(0.15, { vol: vol * 0.9, freq: 700, type: 'lowpass' }); }
  research() { [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.35, { type: 'triangle', vol: 0.1, at: i * 0.06 })); this.tone(2093, 0.8, { type: 'sine', vol: 0.05, at: 0.32 }); }
  register() { this.noise(0.05, { vol: 0.3, freq: 4000 }); this.tone(1760, 0.1, { type: 'square', vol: 0.05, at: 0.05 }); this.tone(2637, 0.25, { type: 'square', vol: 0.05, at: 0.12 }); }
  // ---- navy & space ----
  torpedo() {
    this.tone(55, 0.7, { type: 'sine', vol: 0.45, slide: 0.5 });
    this.noise(0.5, { vol: 0.35, freq: 220, type: 'lowpass', q: 0.7 });
    for (let i = 0; i < 9; i++) this.tone(300 + Math.random() * 500, 0.06, { type: 'sine', vol: 0.04, slide: 1.8, at: 0.15 + i * 0.07 + Math.random() * 0.04 });
    this.noise(1.1, { vol: 0.12, freq: 900, q: 2, slide: 0.4, at: 0.1 });
  }
  barrage() {
    if (this.bank?.ready) { for (let i = 0; i < 6; i++) this.incoming(0.35 + Math.random() * 0.25, i * 0.25 + Math.random() * 0.15); this.play('arty', { vol: 0.4, at: 0.3, wet: 0.5 }); return; }
    for (let i = 0; i < 6; i++) {
      const a = i * 0.22 + Math.random() * 0.08;
      this.tone(70 + Math.random() * 25, 0.6, { type: 'sine', vol: 0.4, slide: 0.35, at: a });
      this.noise(0.45, { vol: 0.35, freq: 500, type: 'lowpass', at: a });
      this.noise(0.08, { vol: 0.2, freq: 2500, at: a });
    }
    this.rumble(2, 0.25);
  }
  laser() {
    this.tone(200, 1.1, { type: 'sawtooth', vol: 0.06, slide: 8, attack: 0.9 });
    this.tone(203, 1.1, { type: 'sine', vol: 0.08, slide: 8, attack: 0.9 });
    this.tone(3200, 0.25, { type: 'square', vol: 0.09, slide: 0.15, at: 1.1 });
    this.noise(0.3, { vol: 0.3, freq: 5000, slide: 0.1, at: 1.1 });
    this.tone(45, 1.4, { type: 'sine', vol: 0.5, slide: 0.6, at: 1.15 });
    this.noise(1.2, { vol: 0.35, freq: 160, type: 'lowpass', at: 1.15 });
  }
  rocket() {
    this.noise(0.4, { vol: 0.4, freq: 300, type: 'lowpass' });
    this.noise(2.6, { vol: 0.25, freq: 400, slide: 6, q: 0.6, at: 0.1 });
    this.tone(60, 2.4, { type: 'sawtooth', vol: 0.08, slide: 3, attack: 0.3, at: 0.1 });
    this.rumble(2.2, 0.3);
  }
  sonar() { this.tone(1480, 0.9, { type: 'sine', vol: 0.12, attack: 0.01 }); this.tone(1480, 0.7, { type: 'sine', vol: 0.04, at: 0.45 }); this.tone(1480, 0.5, { type: 'sine', vol: 0.015, at: 0.9 }); }
  // ------------- world events (looping noise beds so long sounds don't cut off) -------------
  // fronts: troops marching up to the line
  reinforce() {
    if (!this.ctx) return;
    if (this.bank?.ready) {
      // boots on gravel, a sergeant's order, distant engines
      for (let i = 0; i < 16; i++) this.noise(0.06, { vol: 0.1 + (i % 2) * 0.05, freq: 1200 + Math.random() * 600, q: 1.5, at: i * 0.11 + Math.random() * 0.02 });
      this.say(Math.random() < 0.5 ? 'move' : 'forward', { vol: 0.4, at: 0.3, far: 0.2 });
      this.bed(2, { vol: 0.12, freq: 140, attack: 0.5 });
      return;
    }
    for (let i = 0; i < 10; i++) this.noise(0.07, { vol: 0.12 + (i % 2) * 0.05, freq: 1800, q: 2, at: i * 0.06 });
    this.drum(0.65, 95, 0.4); this.drum(0.95, 95, 0.4);
    [[392, 0.7], [523, 0.85], [659, 1.0]].forEach(([f, a]) => { this.tone(f, 0.28, { type: 'sawtooth', vol: 0.06, at: a, attack: 0.03 }); this.tone(f / 2, 0.28, { type: 'triangle', vol: 0.08, at: a }); });
  }
  // the line breaks: charging fanfare with cannon hits
  breakthrough() {
    if (!this.ctx) return;
    if (this.bank?.ready) { this.crowdRoar(0.6); this.say('hurrah', { vol: 0.5, at: 0.2, far: 0.1 }); this.say('gogogo', { vol: 0.4, at: 0.9, far: 0.3 }); this.volley(10, 0.35, 0.3, 0.2); this.mgBurst(0.3, 0.6, 0.3); this.incoming(0.6, 0.4); return; }
    [[392, 0], [392, 0.12], [523, 0.24], [659, 0.4], [784, 0.6], [1047, 0.85]].forEach(([f, a]) => { this.tone(f, 0.4, { type: 'sawtooth', vol: 0.08, at: a, attack: 0.02 }); this.tone(f / 2, 0.4, { type: 'triangle', vol: 0.11, at: a }); });
    this.boom(0.45, 0.05); this.boom(0.5, 0.45); this.boom(0.6, 0.85); this.cymbal?.(0.85);
  }
  // continuous distant battle ambience; call about once a second with level 0..1
  battle(level = 0) {
    if (!this.ctx) return;
    level = Math.max(0, Math.min(1, level));
    if (!this.battleBed) {
      const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 110; f.Q.value = 0.7;
      const g = this.ctx.createGain(); g.gain.value = 0.0001;
      src.connect(f).connect(g).connect(this.sfx); src.start();
      this.battleBed = g;
    }
    const now = this.t;
    this.battleBed.gain.cancelScheduledValues(now);
    this.battleBed.gain.setTargetAtTime(Math.max(0.0001, level * 0.14), now, 0.6);
    if (level < 0.02 || !this.bank?.ready) return;
    // rifles near and far
    const n = Math.round(1 + level * 7 * Math.random() + level * 3);
    for (let i = 0; i < n; i++) { const far = 0.3 + Math.random() * 0.7; this.play(Math.random() < 0.15 ? 'pistol' : 'rifle', { vol: (0.06 + Math.random() * 0.14) * (0.4 + level) * (1.2 - far), at: Math.random(), pan: (Math.random() - 0.5) * 1.8, lp: 8000 - far * 6500, wet: 0.2 + far * 0.6 }); }
    if (Math.random() < 0.25 + level * 0.5) this.mgBurst(0.08 + level * 0.12, Math.random() * 0.6, 0.5 + Math.random() * 0.5);
    if (Math.random() < 0.2 + level * 0.45) this.play('arty', { vol: 0.12 + level * 0.25, at: Math.random(), pan: (Math.random() - 0.5) * 1.6, wet: 0.5 });
    if (Math.random() < level * 0.22) this.incoming(0.15 + level * 0.25, Math.random() * 0.4);
    if (Math.random() < 0.12 + level * 0.25) this.say(['charge', 'forward', 'gogogo', 'move', 'fire', 'hold', 'medic', 'cry'][(Math.random() * 8) | 0], { vol: 0.18 + level * 0.15, at: Math.random(), far: 0.5 + Math.random() * 0.5 });
    if (level > 0.6 && Math.random() < 0.08) this.crowdRoar(0.15, Math.random());
  }
  bed(dur, { vol = 0.3, at = 0, freq = 400, q = 0.7, type = 'lowpass', slide = 0, attack = 0.3, lfo = 0, lfoDepth = 0 } = {}) {
    if (!this.ctx || this.muted) return;
    if (!this._room(vol)) return;
    const t = this.t + at, s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t);
    if (slide) f.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    if (lfo) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.value = lfo; g.gain.value = freq * lfoDepth; o.connect(g).connect(f.frequency); o.start(t); o.stop(t + dur + 0.1); }
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    this._voice(s, g, t, t + dur + 0.1, vol);
    s.connect(f).connect(g).connect(this.sfx); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.1);
  }
  quake() {
    this.bed(3.5, { vol: 0.55, freq: 90, attack: 0.4 }); this.tone(32, 3.2, { type: 'sine', vol: 0.4, attack: 0.3, slide: 0.8 });
    for (let k = 0; k < 7; k++) this.noise(0.08 + Math.random() * 0.1, { vol: 0.25, at: 0.3 + Math.random() * 2.5, freq: 1800 + Math.random() * 2500, q: 3 });
  }
  tsunami() { this.bed(4, { vol: 0.5, freq: 250, slide: 8, attack: 2.2, q: 0.5 }); this.bed(3, { vol: 0.2, at: 1.6, freq: 3000, type: 'highpass', attack: 0.8 }); this.tone(45, 3.5, { vol: 0.25, attack: 1.5 }); }
  wildfire() {
    this.bed(3, { vol: 0.22, freq: 700, type: 'bandpass', q: 0.4, attack: 0.5 });
    for (let k = 0; k < 18; k++) this.noise(0.03 + Math.random() * 0.04, { vol: 0.12 + Math.random() * 0.12, at: Math.random() * 2.7, freq: 2000 + Math.random() * 3000, q: 2 });
  }
  plague() { for (const [f, d] of [[110, 0], [116.5, 0.4], [155.6, 0.9], [164.8, 1.3]]) this.tone(f, 3.2 - d, { type: 'triangle', vol: 0.07, at: d, attack: 0.8 }); this.bed(3, { vol: 0.06, freq: 500, type: 'bandpass', lfo: 0.4, lfoDepth: 0.6 }); }
  volcano() { this.boom(1); this.noise(0.6, { vol: 0.5, freq: 200, type: 'lowpass' }); this.bed(4.5, { vol: 0.5, at: 0.3, freq: 110, attack: 0.5 }); this.tone(30, 4, { vol: 0.35, at: 0.2, attack: 0.4 }); }
  hurricane() { this.bed(4, { vol: 0.32, freq: 700, type: 'bandpass', q: 3, lfo: 0.35, lfoDepth: 0.7, attack: 1 }); this.bed(4, { vol: 0.25, freq: 300, attack: 1.2 }); }
  drought() { this.bed(3, { vol: 0.14, freq: 4500, type: 'highpass', attack: 1, lfo: 0.2, lfoDepth: 0.3 }); this.tone(220, 2.5, { type: 'sine', vol: 0.03, attack: 1, slide: 0.9 }); }
  discovery() { [784, 988, 1175, 1568, 1976].forEach((f, k) => { this.tone(f, 0.5, { type: 'triangle', vol: 0.09, at: k * 0.08 }); this.tone(f * 2, 0.35, { type: 'sine', vol: 0.03, at: k * 0.08 }); }); this.coin(3); }
  crisisFixed() { for (const [f, d] of [[261.6, 0], [329.6, 0.05], [392, 0.1], [523.3, 0.15]]) this.tone(f, 1.4, { type: 'triangle', vol: 0.08, at: d, attack: 0.05 }); }
  shipHorn() { for (const [f, v] of [[73, 0.12], [110, 0.08], [146, 0.04]]) this.tone(f, 1.6, { type: 'sawtooth', vol: v, attack: 0.15 }); this.noise(1.5, { vol: 0.04, freq: 200, type: 'lowpass' }); }

  // ------------- round 6: air power, cataclysm, weather ambience -------------
  eruption() { this.rumble(4, 0.7); this.boom?.(0.8); }
  collapse() { this.rumble(5, 0.8); }
  jets() {
    // Two fast jets pass overhead: a pitch-dropping doppler whine over a roaring noise swell.
    if (!this.ctx) return;
    for (const [d, f0] of [[0, 1900], [0.35, 1650]]) {
      const t = this.t + d, o = this.ctx.createOscillator(), g = this.ctx.createGain(), p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      o.type = 'sawtooth'; o.frequency.setValueAtTime(f0, t); o.frequency.setValueAtTime(f0, t + 0.7); o.frequency.exponentialRampToValueAtTime(f0 * 0.42, t + 1.5);
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.75); g.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
      let n = o.connect(lp).connect(g); if (p) { p.pan.setValueAtTime(-0.8, t); p.pan.linearRampToValueAtTime(0.8, t + 2.2); n = n.connect(p); }
      n.connect(this.sfx); o.start(t); o.stop(t + 2.5);
      this.bed(2.4, { vol: 0.42, at: d, freq: 900, q: 0.6, type: 'bandpass', attack: 0.75, slide: 0.3 });
      this.bed(2.2, { vol: 0.3, at: d + 0.1, freq: 160, attack: 0.7 });
    }
  }
  bombs(n = 6) {
    // A stick of bombs: falling whistles, then a walking string of explosions.
    if (!this.ctx) return;
    if (this.bank?.ready) { for (let k = 0; k < n; k++) this.incoming(0.4 + Math.random() * 0.3, k * (0.13 + Math.random() * 0.08)); return; }
    for (let k = 0; k < 3; k++) this.tone(2400 - k * 260, 1.3, { type: 'sine', vol: 0.045, at: k * 0.12, slide: 0.35, attack: 0.2 });
    const land = 1.35;
    for (let k = 0; k < n; k++) {
      const at = land + k * (0.13 + Math.random() * 0.08), v = 0.4 + Math.random() * 0.25;
      this.boom(v, at); this.noise(0.09, { vol: v * 0.5, freq: 1600 + Math.random() * 1200, q: 1.2, at });
    }
    this.bed(2.8, { vol: 0.35, at: land + 0.1, freq: 120, attack: 0.3 });
    for (let k = 0; k < 8; k++) this.noise(0.03, { vol: 0.08, freq: 3000 + Math.random() * 2500, q: 2, at: land + 0.6 + Math.random() * 1.6 });
  }
  cataclysm() {
    // A volcano tears apart and the land slides into the sea: eruption, deep collapse rumble, rushing water (~6s).
    if (!this.ctx) return;
    this.boom(1); this.boom(0.8, 0.25); this.noise(0.9, { vol: 0.6, freq: 220, type: 'lowpass' });
    this.tone(28, 5.5, { type: 'sine', vol: 0.5, attack: 0.3, slide: 0.7 });
    this.bed(3.5, { vol: 0.55, at: 0.1, freq: 150, q: 0.7, attack: 0.25, slide: 0.5, lfo: 6, lfoDepth: 0.35 });
    for (let k = 0; k < 10; k++) this.noise(0.1 + Math.random() * 0.2, { vol: 0.22, at: 0.4 + Math.random() * 3, freq: 400 + Math.random() * 1200, q: 1.5, type: 'bandpass' });
    for (let k = 0; k < 5; k++) this.boom(0.3 + Math.random() * 0.2, 0.8 + k * 0.55 + Math.random() * 0.2);
    this.bed(4, { vol: 0.5, at: 2, freq: 260, q: 0.5, attack: 1.4, slide: 7 });
    this.bed(3.8, { vol: 0.28, at: 2.4, freq: 2500, type: 'highpass', attack: 1, lfo: 0.5, lfoDepth: 0.3 });
    this.tone(48, 3.5, { type: 'sine', vol: 0.25, at: 2.2, attack: 1.2, slide: 0.8 });
  }
  // One persistent graph: looping noise -> low / mid / high filtered layers + a shimmer oscillator.
  // Call ~1/s with the weather key under the camera and 0..1 intensity; parameters glide (crossfade).
  weatherAmbience(key = 'clear', intensity = 0) {
    if (!this.ctx) return;
    const c = this.ctx, now = c.currentTime;
    if (!this.wx) {
      const out = c.createGain(); out.gain.value = 0; out.connect(this.sfx);
      const src = c.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
      const mk = (type) => { const f = c.createBiquadFilter(); f.type = type; const g = c.createGain(); g.gain.value = 0; src.connect(f).connect(g).connect(out); return { f, g }; };
      const low = mk('lowpass'), mid = mk('bandpass'), high = mk('highpass');
      const lfo = c.createOscillator(), lfoG = c.createGain(); lfo.frequency.value = 0.2; lfoG.gain.value = 0; lfo.connect(lfoG).connect(mid.f.frequency);
      const sh = c.createOscillator(), shG = c.createGain(), am = c.createOscillator(), amG = c.createGain();
      sh.type = 'triangle'; sh.frequency.value = 4200; shG.gain.value = 0; am.frequency.value = 18; amG.gain.value = 0;
      am.connect(amG).connect(shG.gain); sh.connect(shG).connect(out);
      src.start(); lfo.start(); sh.start(); am.start();
      this.wx = { out, low, mid, high, lfo, lfoG, sh, shG, amG, key: 'clear', thunderAt: 0 };
    }
    const w = this.wx;
    // [lowFreq, lowVol, midFreq, midQ, midVol, highFreq, highVol, lfoHz, lfoDepth, shimmer, patter, thunder]
    const P = {
      clear:     [200, 0, 800, 1, 0, 6000, 0, 0.2, 0, 0, 0, 0],
      rain:      [400, 0.10, 2600, 0.7, 0.16, 5500, 0.10, 0.3, 0.1, 0, 5, 0],
      storm:     [300, 0.20, 2200, 0.6, 0.22, 5000, 0.14, 0.4, 0.25, 0, 8, 0.25],
      monsoon:   [450, 0.28, 2000, 0.5, 0.30, 4500, 0.18, 0.3, 0.15, 0, 12, 0.12],
      snow:      [250, 0.06, 600, 2.5, 0.10, 8000, 0.02, 0.15, 0.4, 0, 0, 0],
      blizzard:  [220, 0.18, 750, 4, 0.30, 6000, 0.08, 0.35, 0.55, 0, 0, 0],
      sandstorm: [300, 0.16, 1600, 1.2, 0.24, 3500, 0.16, 0.25, 0.4, 0, 0, 0],
      heatwave:  [200, 0.02, 3000, 1, 0.02, 9000, 0.02, 0.1, 0, 0.012, 0, 0],
      fog:       [180, 0.12, 400, 0.8, 0.04, 8000, 0, 0.08, 0.2, 0, 0, 0],
      ashfall:   [160, 0.14, 500, 6, 0.12, 7000, 0.02, 0.07, 0.5, 0, 0, 0],
    }[key] || null;
    const p = P || [200, 0, 800, 1, 0, 6000, 0, 0.2, 0, 0, 0, 0];
    const k = Math.max(0, Math.min(1, intensity)) * (P ? 1 : 0), tc = 0.8;
    w.out.gain.setTargetAtTime(k > 0 ? 0.9 : 0, now, k > 0 ? tc : 1.2);
    w.low.f.frequency.setTargetAtTime(p[0], now, tc); w.low.g.gain.setTargetAtTime(p[1] * k, now, tc);
    w.mid.f.frequency.setTargetAtTime(p[2], now, tc); w.mid.f.Q.setTargetAtTime(p[3], now, tc); w.mid.g.gain.setTargetAtTime(p[4] * k, now, tc);
    w.high.f.frequency.setTargetAtTime(p[5], now, tc); w.high.g.gain.setTargetAtTime(p[6] * k, now, tc);
    w.lfo.frequency.setTargetAtTime(p[7], now, tc); w.lfoG.gain.setTargetAtTime(p[2] * p[8], now, tc);
    w.shG.gain.setTargetAtTime(p[9] * k, now, tc); w.amG.gain.setTargetAtTime(p[9] * k, now, tc);
    w.sh.frequency.setTargetAtTime(3800 + Math.random() * 900, now, 0.5);
    w.key = key;
    if (k <= 0.02 || this.muted) return;
    // raindrop patter: a few tiny ticks scattered across the next second
    for (let i = 0; i < Math.round(p[10] * k); i++) this.noise(0.015 + Math.random() * 0.02, { vol: 0.03 + Math.random() * 0.04 * k, at: Math.random(), freq: 2500 + Math.random() * 4000, q: 3 });
    // distant/near thunder
    if (p[11] && now > w.thunderAt && Math.random() < p[11] * k) {
      w.thunderAt = now + 4 + Math.random() * 6;
      const near = Math.random() < 0.35, at = Math.random() * 0.8;
      if (near) this.noise(0.25, { vol: 0.35 * k, at, freq: 2500, type: 'highpass' });
      this.bed(3 + Math.random() * 2, { vol: (near ? 0.5 : 0.28) * k, at: at + (near ? 0.05 : 0.4), freq: near ? 220 : 120, attack: near ? 0.05 : 0.5, slide: 0.5, lfo: 3 + Math.random() * 4, lfoDepth: 0.4 });
    }
  }

  // ------------- music: a synthesized rock and roll band -------------
  // Four tunes rotate: "Underground Radio" (slow, clean guitar), "Liberation Boogie" (shuffled 12-bar rock'n'roll),
  // "Barricade Anthem" (driving power chords) and "Last Train Out" (fast surf rock). Combat intensity adds crashes,
  // double kicks and lead guitar; quiet stretches let the calmer tune come back.
  _band() {
    if (this._bandBus) return;
    const C = this.ctx;
    // slapback echo for the whole band
    const echo = C.createDelay(1); echo.delayTime.value = 0.16;
    const fb = C.createGain(); fb.gain.value = 0.22; const ef = C.createBiquadFilter(); ef.type = 'lowpass'; ef.frequency.value = 2600;
    const wet = C.createGain(); wet.gain.value = 0.22;
    this.music.connect(echo); echo.connect(ef).connect(fb).connect(echo); ef.connect(wet).connect(this.master);
    // overdriven guitar: waveshaper into a speaker-cabinet filter
    const sh = C.createWaveShaper(), n = 1024, curve = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; curve[i] = Math.tanh(x * 6) * 0.8; }
    sh.curve = curve; sh.oversample = '2x';
    const pre = C.createGain(); pre.gain.value = 1.6;
    const hp = C.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 110;
    const cab = C.createBiquadFilter(); cab.type = 'lowpass'; cab.frequency.value = 3600; cab.Q.value = 0.9;
    const mid = C.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 900; mid.gain.value = 3; mid.Q.value = 0.8;
    const out = C.createGain(); out.gain.value = 0.16;
    pre.connect(sh).connect(hp).connect(mid).connect(cab).connect(out).connect(this.music);
    this.gtr = pre;
    this._bandBus = true;
  }
  // power chord or dyad through the amp (iv = intervals in semitones above the root)
  power(t, midi, dur, vol = 0.5, iv = [0, 7, 12], mute = false) {
    const C = this.ctx, g = C.createGain(), f = C.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = mute ? 900 : 5000;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(vol * (mute ? 0.05 : 0.5), t + (mute ? 0.09 : dur * 0.6)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(this.gtr);
    for (const s of iv) for (const d of [-6, 6]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(midi + s); o.detune.value = d; o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
  }
  bassN(t, midi, dur, vol = 0.22) {
    const C = this.ctx, o = C.createOscillator(), s = C.createOscillator(), g = C.createGain(), f = C.createBiquadFilter();
    o.type = 'sawtooth'; s.type = 'sine'; o.frequency.value = s.frequency.value = mtof(midi);
    f.type = 'lowpass'; f.frequency.setValueAtTime(1100, t); f.frequency.exponentialRampToValueAtTime(380, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(vol * 0.6, t + dur * 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); s.connect(g); f.connect(g).connect(this.music); o.start(t); s.start(t); o.stop(t + dur + 0.05); s.stop(t + dur + 0.05);
  }
  // singing lead guitar with vibrato and an optional slide into the note
  leadN(t, midi, dur, vol = 0.32, slide = 0, trem = false) {
    const C = this.ctx, o = C.createOscillator(), g = C.createGain(), lfo = C.createOscillator(), lg = C.createGain();
    o.type = 'square';
    const f = mtof(midi); if (slide) { o.frequency.setValueAtTime(mtof(midi - slide), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07); } else o.frequency.setValueAtTime(f, t);
    lfo.frequency.value = 5.5; lg.gain.value = f * 0.012; lfo.connect(lg).connect(o.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.setTargetAtTime(vol * 0.55, t + 0.05, 0.15); g.gain.setTargetAtTime(0.0001, t + dur * 0.85, 0.04);
    if (trem) { const tl = C.createOscillator(), tg = C.createGain(); tl.type = 'square'; tl.frequency.value = 14; tg.gain.value = vol * 0.45; tl.connect(tg).connect(g.gain); tl.start(t); tl.stop(t + dur + 0.1); }
    o.connect(g).connect(this.gtr); o.start(t); lfo.start(t); o.stop(t + dur + 0.1); lfo.stop(t + dur + 0.1);
  }
  // clean, plucked guitar note (no amp)
  clean(t, midi, dur, vol = 0.07) {
    const C = this.ctx, o = C.createOscillator(), o2 = C.createOscillator(), g = C.createGain(), f = C.createBiquadFilter();
    o.type = 'triangle'; o2.type = 'sawtooth'; o.frequency.value = mtof(midi); o2.frequency.value = mtof(midi) * 1.002;
    f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(700, t + dur);
    const g2 = C.createGain(); g2.gain.value = 0.25;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); o2.connect(g2).connect(f); f.connect(g).connect(this.music); o.start(t); o2.start(t); o.stop(t + dur + 0.05); o2.stop(t + dur + 0.05);
  }
  // boogie-woogie piano stab
  piano(t, notes, dur, vol = 0.035) {
    const C = this.ctx, g = C.createGain(), f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g).connect(this.music);
    for (const m of notes) { const o = C.createOscillator(); o.type = 'triangle'; o.frequency.value = mtof(m); o.connect(f); o.start(t); o.stop(t + dur + 0.05); }
  }
  crash(t, v = 0.16) { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 4500; const g = this.ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6); s.connect(f).connect(g).connect(this.music); s.start(t, Math.random() * 0.3); s.stop(t + 1.7); }
  tom(t, f0 = 140, v = 0.35) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f0 * 0.55, t + 0.2); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28); o.connect(g).connect(this.music); o.start(t); o.stop(t + 0.3); }

  startMusic() {
    this.orch = new Orchestra(this.ctx, this.music, this.noiseBuf);
    if (this._pendingMood) this.orch.mood(this._pendingMood);
  }
  // choose the soundtrack for the state of the world: 'menu', 'rebel', 'empire', 'ashfall'
  mood(set) { if (this.orch) this.orch.mood(set); else this._pendingMood = set; }
  musicTitle() { return this.orch?.title || ''; }
  cinematic() { this.init(); if (this.ctx?.state === 'suspended') this.ctx.resume(); this.orch?.cinematic(); }
  stopMusic() { this.orch?.stopAll(); }
  endCinematic() { if (this.orch) { this.orch.queue = []; this.orch.resume('menu'); } }
  resumeMusic(set) { this.orch?.resume(set); }
  // play a bank sound: vol, delay (s), playback rate, pan -1..1, low-pass (Hz), reverb send
  play(k, { vol = 0.5, at = 0, rate = 1, pan = 0, lp = 0, wet = 0.25 } = {}) {
    if (!this.ctx || this.muted || !this.bank?.ready) return false;
    const buf = this.bank.get(k); if (!buf) return false;
    if (!this._room(vol)) return false;
    const C = this.ctx, t = this.t + at, s = C.createBufferSource(), g = C.createGain();
    s.buffer = buf; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12); g.gain.value = vol;
    let n = s;
    if (lp) { const f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; n = n.connect(f); }
    n = n.connect(g);
    if (C.createStereoPanner) { const pn = C.createStereoPanner(); pn.pan.value = Math.max(-1, Math.min(1, pan)); n = n.connect(pn); }
    n.connect(this.sfx); if (wet > 0) { const w = C.createGain(); w.gain.value = wet; n.connect(w).connect(this.fxWet); }
    s.start(t); this._voice(s, g, t, t + buf.duration / rate, vol);
    return true;
  }
  // a soldier's shout, near or far
  say(word, { vol = 0.35, at = 0, far = 0.3 } = {}) { return this.play('w_' + word, { vol: vol * (1 - far * 0.6), at, pan: (Math.random() - 0.5) * 1.4, lp: 6000 - far * 4000, wet: 0.2 + far * 0.5, rate: 0.95 + Math.random() * 0.12 }); }
  crowdRoar(vol = 0.4, at = 0) { return this.play('crowd', { vol, at, wet: 0.45, lp: 3500 }); }
  // a ragged rifle volley: several shooters, slightly out of step
  volley(n = 6, vol = 0.3, at = 0, far = 0.3) { for (let i = 0; i < n; i++) this.play(Math.random() < 0.2 ? 'pistol' : 'rifle', { vol: vol * (0.5 + Math.random() * 0.5), at: at + Math.random() * 0.5, pan: (Math.random() - 0.5) * 1.6, lp: 9000 - far * 6000, wet: 0.15 + far * 0.6 }); }
  mgBurst(vol = 0.25, at = 0, far = 0.4) { const n = 5 + ((Math.random() * 8) | 0), gap = 0.07 + Math.random() * 0.02, pan = (Math.random() - 0.5) * 1.6; for (let i = 0; i < n; i++) this.play('mg', { vol: vol * (0.8 + Math.random() * 0.2), at: at + i * gap, pan, lp: 8000 - far * 5500, wet: 0.2 + far * 0.5, rate: 1.05 }); }
  // a falling shell: whistle, then the blast
  incoming(vol = 0.5, at = 0) { this.play('whistle', { vol: vol * 0.35, at, pan: (Math.random() - 0.5), wet: 0.3 }); this.play('boom', { vol, at: at + 0.9 + Math.random() * 0.3, pan: (Math.random() - 0.5) * 1.2, wet: 0.35 }); }
  // a mechanical air-raid siren: the rotor spins up, wails, and winds down
  airSiren(dur = 7, vol = 0.12) {
    if (!this.ctx || this.muted) return;
    const C = this.ctx, t = this.t, out = C.createGain(), lp = C.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 2400; out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(vol, t + 1.2); out.gain.setValueAtTime(vol, t + dur - 1.5); out.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const sh = C.createWaveShaper(), cv = new Float32Array(512); for (let i = 0; i < 512; i++) { const x = i / 255.5 - 1; cv[i] = Math.tanh(x * 2.2); } sh.curve = cv;
    sh.connect(lp).connect(out); out.connect(this.sfx); const w = C.createGain(); w.gain.value = 0.7; out.connect(w).connect(this.fxWet);
    for (const [ratio, a, det] of [[1, 0.6, 0], [1.5, 0.35, 7], [2, 0.18, -5]]) {
      const o = C.createOscillator(), g = C.createGain(); o.type = 'sawtooth'; o.detune.value = det; g.gain.value = a;
      // two wails: up over ~2s, hold, sag, rise again, wind down
      const f = x => 160 * ratio + x * 420 * ratio;
      o.frequency.setValueAtTime(f(0), t); o.frequency.exponentialRampToValueAtTime(f(1), t + 2.2); o.frequency.linearRampToValueAtTime(f(0.92), t + dur * 0.45); o.frequency.linearRampToValueAtTime(f(1), t + dur * 0.6); o.frequency.exponentialRampToValueAtTime(f(0.05), t + dur);
      const am = C.createOscillator(), ag = C.createGain(); am.frequency.value = 0.35; ag.gain.value = a * 0.25; am.connect(ag).connect(g.gain);
      o.connect(g).connect(sh); o.start(t); o.stop(t + dur + 0.1); am.start(t); am.stop(t + dur + 0.1);
    }
  }
  // the machines dying at midnight: bit-crushed static and a falling data whine
  glitch(at = 0, dur = 1.6) {
    if (!this.ctx || this.muted) return;
    const C = this.ctx, t = this.t + at;
    for (let i = 0; i < 14; i++) { const o = C.createOscillator(), g = C.createGain(); o.type = 'square'; o.frequency.value = 200 + Math.random() * 3000; const tt = t + Math.random() * dur; g.gain.setValueAtTime(0.03, tt); g.gain.setValueAtTime(0, tt + 0.03 + Math.random() * 0.06); o.connect(g).connect(this.sfx); o.start(tt); o.stop(tt + 0.12); }
    this.noise(dur, { vol: 0.12, at, freq: 3000, q: 0.4, type: 'bandpass' });
    this.tone(1800, dur, { type: 'sawtooth', vol: 0.03, at, slide: 0.05 });
    this.tone(60, 0.6, { type: 'sine', vol: 0.3, at: at + dur - 0.1, slide: 0.3 });
  }
  _oldMusic() {
    this._band();
    const SONGS = [
      { name: 'Underground Radio', bpm: 96, bars: 16, swing: 0, calm: true },
      { name: 'Liberation Boogie', bpm: 156, bars: 24, swing: 0.32 },
      { name: 'Barricade Anthem', bpm: 138, bars: 32, swing: 0 },
      { name: 'Last Train Out', bpm: 170, bars: 24, swing: 0 },
    ];
    let song = 0, bar = 0, s = 0, next = this.t + 0.15;
    // small seeded generator so a lick repeats within a song but differs between songs
    const lick = (seed, k) => { const v = Math.sin(seed * 91.7 + k * 12.3) * 43758.5; return v - Math.floor(v); };
    const PENT = [0, 3, 5, 7, 10, 12, 15, 17];
    const sched = () => {
      if (!this.ctx) return;
      while (next < this.t + 0.3) {
        const S = SONGS[song], step = 60 / S.bpm / 4, I = this.intensity;
        // swing: push every off-beat 8th later
        const t = next + (S.swing && s % 4 === 2 ? step * S.swing : 0);
        const last = bar === S.bars - 1, first = bar === 0;
        if (s === 0 && (first || bar % 8 === 0)) this.crash(t, first ? 0.2 : 0.12 + I * 0.08);
        if (song === 0) this.radio(t, s, bar, step, I, lick);
        else if (song === 1) this.boogie(t, s, bar, step, I, lick, PENT);
        else if (song === 2) this.anthem(t, s, bar, step, I, lick, PENT);
        else this.surf(t, s, bar, step, I, lick);
        // drum fill into the next tune
        if (last && s >= 8 && s % 2 === 0) this.snare(t, 0.12 + s * 0.012);
        if (last && s >= 12) this.tom(t, 180 - s * 6, 0.3);
        next += step; s++;
        if (s === 16) {
          s = 0; bar++;
          if (bar >= S.bars) {
            bar = 0;
            // calm tune only when things are quiet; otherwise keep rocking
            do song = (song + 1) % SONGS.length; while (SONGS[song].calm && this.intensity > 0.45);
          }
        }
      }
      this.intensity *= 0.995;
      this._musicTimer = setTimeout(sched, 60);
    };
    sched();
  }
  // Am F C G, clean arpeggios, soft drums; the lead joins when fighting starts
  radio(t, s, bar, step, I, lick) {
    const prog = [57, 53, 48, 55], r = prog[bar % 4], minor = bar % 4 === 0;
    if (s === 0) this.kick(t); if (s === 10 && bar % 2) this.kick(t);
    if (s === 8) this.snare(t, 0.12);
    if (s % 2 === 0) this.hat(t, s % 4 === 0 ? 0.035 : 0.02);
    const arp = [0, 7, 12, minor ? 15 : 16, 19, minor ? 15 : 16, 12, 7];
    if (s % 2 === 0) this.clean(t, r + arp[s / 2], step * 5, 0.06);
    if (s === 0) this.bassN(t, r - 12, step * 7, 0.2); if (s === 8) this.bassN(t, r - 12 + 7, step * 7, 0.16);
    if (I > 0.3 && s % 4 === 0 && lick(bar, s) < 0.6) this.leadN(t, 69 + [0, 3, 5, 7, 10, 12][(lick(bar + 7, s) * 6) | 0], step * 3.5, 0.18, lick(bar, s + 1) < 0.3 ? 2 : 0);
  }
  // 12-bar blues in A, Chuck-Berry style dyads, walking bass, boogie piano
  boogie(t, s, bar, step, I, lick, PENT) {
    const prog = [0, 0, 0, 0, 5, 5, 0, 0, 7, 5, 0, 7], r = 45 + prog[bar % 12];
    if (s === 0 || s === 8 || (I > 0.6 && s === 14)) this.kick(t);
    if (s === 4 || s === 12) this.snare(t, 0.24 + I * 0.12);
    if (s % 2 === 0) this.hat(t, s % 4 === 0 ? 0.06 : 0.035);
    if (s % 2 === 0) { const six = (s / 2) % 4 >= 2; this.power(t, r, step * 1.8, 0.4, [0, six ? 9 : 7], true); }
    const walk = bar % 2 ? [12, 9, 7, 4] : [0, 4, 7, 9];
    if (s % 4 === 0) this.bassN(t, r - 12 + walk[s / 4], step * 3.6, 0.22);
    if (s % 4 === 2) this.piano(t, [r + 12, r + 16, r + 19, r + 22], step * 1.2, 0.03 + I * 0.02);
    if (I > 0.35 && (bar % 12 >= 8 || I > 0.7) && s % 2 === 0 && lick(bar, s) < 0.55) this.leadN(t, 69 + PENT[(lick(bar * 3, s) * PENT.length) | 0], step * 1.8, 0.2 + I * 0.08, lick(bar, s + 9) < 0.35 ? 2 : 0);
  }
  // E power-chord anthem: palm-muted verse, open chorus
  anthem(t, s, bar, step, I, lick, PENT) {
    const verse = [40, 40, 38, 45], chorus = [40, 36, 38, 45], chorusOn = (bar % 16) >= 8, r = (chorusOn ? chorus : verse)[bar % 4];
    if (s === 0 || s === 6 || s === 8 || s === 10 || (I > 0.55 && s % 2 === 0)) this.kick(t);
    if (s === 4 || s === 12) this.snare(t, 0.26 + I * 0.12);
    if (s % 2 === 0) this.hat(t, chorusOn ? 0.07 : 0.05);
    if (chorusOn) { if (s === 0 || s === 6 || s === 12) this.power(t, r, step * (s === 12 ? 4 : 6), 0.5); }
    else if (s % 2 === 0) this.power(t, r, step * 1.5, 0.45, [0, 7, 12], true);
    if (s % 2 === 0) this.bassN(t, r - 12 + (s === 14 ? 7 : 0), step * 1.8, 0.2);
    if ((chorusOn || I > 0.5) && s % 4 === 0 && lick(bar, s) < 0.7) this.leadN(t, 64 + 12 + PENT[(lick(bar * 5, s) * PENT.length) | 0], step * 3.6, 0.2 + I * 0.1, 2);
  }
  // Dm Bb C A at surf tempo: galloping toms, tremolo-picked lead
  surf(t, s, bar, step, I, lick) {
    const prog = [50, 46, 48, 45], r = prog[bar % 4];
    if (s % 4 === 0) this.kick(t);
    if (s === 4 || s === 12) this.snare(t, 0.22 + I * 0.1);
    if (s % 4 === 3 || s === 14) this.tom(t, 120, 0.22);
    if (s % 2 === 0) this.hat(t, 0.045);
    if (s % 4 === 0) this.power(t, r, step * 3, 0.32, [0, 7], true);
    if (s % 2 === 0) this.bassN(t, r - 12 + (s % 8 === 6 ? 7 : 0), step * 1.8, 0.2);
    const mel = [[62, 65, 69, 67], [65, 62, 70, 69], [67, 64, 72, 70], [69, 67, 64, 61]][bar % 4];
    if (s % 4 === 0 && (bar % 8 >= 4 || I > 0.3)) this.leadN(t, mel[s / 4] + 12, step * 3.8, 0.16 + I * 0.08, 0, true);
  }
  at(t, f, dur, type, vol, dest, cutoff) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain(), fl = this.ctx.createBiquadFilter();
    o.type = type; o.frequency.value = f; fl.type = 'lowpass'; fl.frequency.value = cutoff;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(fl).connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  kick(t) { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15); g.gain.setValueAtTime(0.7, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); o.connect(g).connect(this.music); o.start(t); o.stop(t + 0.35); }
  snare(t, v) { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1500; const g = this.ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18); s.connect(f).connect(g).connect(this.music); s.start(t, Math.random() * 0.5); s.stop(t + 0.2); this.at(t, 190, 0.08, 'triangle', v * 0.6, this.music, 2000); }
  hat(t, v) { const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; const f = this.ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000; const g = this.ctx.createGain(); g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.04); s.connect(f).connect(g).connect(this.music); s.start(t, Math.random() * 0.5); s.stop(t + 0.05); }
  bump(x) { this.intensity = Math.min(1, this.intensity + x); if (this.orch) this.orch.intensity = this.intensity; }

  // ------------- round 7: air defense and build hotkeys -------------
  // Anti-aircraft: a missile leaves its rail with a rising whoosh, then rapid pom-pom flak bursts high up.
  flak() {
    if (!this.ctx) return;
    this.noise(0.9, { vol: 0.22, freq: 500, q: 0.8, slide: 5, type: 'bandpass' });
    this.tone(220, 0.8, { type: 'sawtooth', vol: 0.05, slide: 3.2, attack: 0.04 });
    let at = 0.12;
    for (let i = 0; i < 7; i++) {
      this.tone(150 + Math.random() * 40, 0.11, { type: 'square', vol: 0.11, at, slide: 0.45 });
      this.noise(0.14, { vol: 0.2, freq: 1300 + Math.random() * 700, q: 0.9, at, slide: 0.4 });
      if (i % 2) this.noise(0.45, { vol: 0.08, freq: 380, type: 'lowpass', at: at + 0.25 + Math.random() * 0.15, slide: 0.5 });
      at += 0.075 + Math.random() * 0.03;
    }
  }
  // Placing a building: a wooden thunk, a tiny metallic tick and a low settle.
  place() {
    this.tone(180, 0.16, { type: 'sine', vol: 0.28, slide: 0.55 });
    this.noise(0.07, { vol: 0.18, freq: 900, q: 1.2, type: 'bandpass' });
    this.tone(1760, 0.05, { type: 'triangle', vol: 0.05, at: 0.03 });
    this.tone(95, 0.25, { type: 'sine', vol: 0.16, at: 0.05, slide: 0.8 });
  }
  // Build mode armed: a soft two-note click.
  arm() {
    this.tone(660, 0.05, { type: 'triangle', vol: 0.06 });
    this.tone(990, 0.06, { type: 'triangle', vol: 0.05, at: 0.045 });
  }
}
