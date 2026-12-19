// Orchestral soundtrack, synthesized live with WebAudio: strings, brass, horns, choir, timpani and a marching
// snare, played from original scores. Three sets follow the state of the world:
//   rebel   - hopeful revolutionary anthems for the uprising (major keys, marching snare, brass and choir)
//   empire  - once the Directorate awakens: dark, martial themes in minor keys with heavy drums
//   ashfall - nuclear winter: sparse, cold pads and bells
// plus a menu arrangement and a timed score for the opening cinematic.
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
// "Bb4" -> MIDI
function nm(s) {
  const m = /^([A-G])(b|#)?(-?\d)$/.exec(s); if (!m) return null;
  return 12 * (+m[3] + 1) + NOTE[m[1]] + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0);
}
// "F4/1 G4/0.5 R/1" -> [[midi|null, beats], ...]
function line(s) { return s.trim().split(/\s+/).map(t => { const [n, d] = t.split('/'); return [n === 'R' ? null : nm(n), +d]; }); }
// chord symbol -> { root pitch class, tones (semitones), bass pitch class }
function chord(sym) {
  const [main, slash] = sym.split('/');
  const m = /^([A-G])(b|#)?(m7|maj7|m|dim|sus4|7)?$/.exec(main);
  const root = (NOTE[m[1]] + (m[2] === 'b' ? -1 : m[2] === '#' ? 1 : 0) + 12) % 12;
  const q = m[3] || '';
  const tones = q === 'm' ? [0, 3, 7] : q === 'm7' ? [0, 3, 7, 10] : q === '7' ? [0, 4, 7, 10] : q === 'maj7' ? [0, 4, 7, 11] : q === 'dim' ? [0, 3, 6] : q === 'sus4' ? [0, 5, 7] : [0, 4, 7];
  let bass = root;
  if (slash) { const b = /^([A-G])(b|#)?$/.exec(slash); bass = (NOTE[b[1]] + (b[2] === 'b' ? -1 : b[2] === '#' ? 1 : 0) + 12) % 12; }
  return { root, tones, bass, minor: q === 'm' || q === 'm7' || q === 'dim' };
}
// close voicing around a center pitch
function voice(c, center = 60) {
  const out = [];
  for (const iv of c.tones) { let p = c.root + iv; while (p < center - 6) p += 12; while (p > center + 6) p -= 12; out.push(p); }
  return out.sort((a, b) => a - b);
}
const bassNote = (c, lo = 36) => { let p = c.bass; while (p < lo) p += 12; return p; };

// ---------------- the scores (all original) ----------------
// sections: chords one per bar (or "X Y" for two per bar), mel = melody line; forms list sections with an energy 0..3
export const SONGS = {
  // REBEL SET ---------------------------------------------------------------
  barricade: {
    title: 'The Barricade Hymn', set: 'rebel', bpm: 100, style: 'march',
    S: {
      A: { ch: ['Bb', 'F/A', 'Gm', 'Eb', 'Bb/F', 'Eb', 'F', 'F'],
        mel: 'F4/1 Bb4/1 C5/1 D5/1  C5/1.5 Bb4/0.5 A4/1 F4/1  G4/1 Bb4/1 D5/1.5 C5/0.5  Bb4/3 R/1  D5/1 D5/0.5 Eb5/0.5 F5/1 D5/1  Eb5/1.5 D5/0.5 C5/1 Bb4/1  A4/1 Bb4/1 C5/1 A4/1  F4/3 R/1' },
      B: { ch: ['Eb', 'Bb', 'F', 'Gm', 'Eb', 'Bb/D', 'Cm7 F', 'Bb'],
        mel: 'Bb4/1 Eb5/1 G5/1.5 F5/0.5  F5/2 D5/1 Bb4/1  C5/1 D5/0.5 Eb5/0.5 F5/2  D5/3 R/1  Eb5/1 F5/1 G5/1.5 F5/0.5  F5/1.5 Eb5/0.5 D5/1 Bb4/1  C5/1 Eb5/1 D5/1 C5/1  Bb4/4' },
    },
    form: [['A', 0], ['A', 1], ['B', 2], ['B', 3]],
  },
  dawn: {
    title: 'Dawn Over the Squares', set: 'rebel', bpm: 88, style: 'hymn',
    S: {
      A: { ch: ['D', 'A/C#', 'Bm', 'G', 'D/F#', 'G', 'Em7', 'A'],
        mel: 'A4/1 D5/1 E5/1 F#5/1  E5/2 C#5/1 A4/1  B4/1.5 C#5/0.5 D5/1 F#5/1  E5/3 R/1  F#5/1 E5/0.5 D5/0.5 A5/2  G5/1 F#5/1 E5/1 D5/1  E5/1 G5/1 F#5/1 E5/1  E5/2 C#5/1 R/1' },
      B: { ch: ['G', 'D', 'A', 'Bm', 'G', 'D/F#', 'Em A', 'D'],
        mel: 'D5/1 G5/1 B5/1.5 A5/0.5  F#5/2 D5/2  E5/1 F#5/0.5 G5/0.5 A5/2  F#5/3 R/1  G5/1 B5/1 A5/1 G5/1  F#5/1.5 E5/0.5 D5/2  E5/2 C#5/2  D5/4' },
    },
    form: [['A', 0], ['A', 1], ['B', 2], ['A', 1], ['B', 3]],
  },
  flags: {
    title: 'March of a Thousand Flags', set: 'rebel', bpm: 116, style: 'march',
    S: {
      A: { ch: ['F', 'F', 'C', 'C', 'Bb', 'F', 'C7', 'F'],
        mel: 'C5/0.75 C5/0.25 F5/1 F5/0.75 G5/0.25 A5/1  A5/1.5 G5/0.5 F5/1 C5/1  E5/0.75 E5/0.25 G5/1 G5/0.75 A5/0.25 Bb5/1  A5/1 G5/1 E5/1 C5/1  D5/0.75 D5/0.25 F5/1 Bb5/1.5 A5/0.5  A5/2 F5/2  G5/1 E5/1 C5/1 E5/1  F5/3 R/1' },
      B: { ch: ['Bb', 'F', 'Dm', 'C', 'Bb', 'F/A', 'Gm C', 'F'],
        mel: 'F5/1 Bb5/1.5 A5/0.5 G5/1  A5/1 C6/2 A5/1  A5/1 F5/1 D5/1 F5/1  E5/1 G5/1 C6/2  Bb5/1.5 A5/0.5 G5/1 F5/1  A5/1.5 G5/0.5 F5/1 C5/1  D5/1 Bb5/1 A5/1 G5/1  F5/4' },
    },
    form: [['A', 1], ['A', 2], ['B', 3], ['B', 3]],
  },
  // EMPIRE SET --------------------------------------------------------------
  returns: {
    title: 'The Directorate Returns', set: 'empire', bpm: 80, style: 'empire',
    S: {
      A: { ch: ['Cm', 'Cm', 'Ab', 'Ab', 'Fm', 'Fm', 'G', 'G'],
        mel: 'C4/2 G4/2  Ab4/1.5 G4/0.5 F4/1 Eb4/1  C4/2 Eb4/1 Ab4/1  G4/4  F4/1 Ab4/1 C5/2  Bb4/1.5 Ab4/0.5 G4/1 F4/1  G4/1 B4/1 D5/2  B4/3 R/1' },
      B: { ch: ['Cm', 'Ab', 'Eb', 'Bb', 'Fm', 'Db', 'G', 'G'],
        mel: 'G5/3 Eb5/1  C5/2 Eb5/1 Ab5/1  G5/2 F5/1 Eb5/1  D5/3 R/1  C5/1 F5/1 Ab5/2  Ab5/1.5 G5/0.5 F5/1 Db5/1  D5/1 B4/1 G5/2  G5/4' },
    },
    form: [['A', 1], ['A', 2], ['B', 3], ['A', 2]],
  },
  dominion: {
    title: 'Iron Dominion', set: 'empire', bpm: 96, style: 'empire',
    S: {
      A: { ch: ['Dm', 'Bb', 'Gm', 'A', 'Dm', 'F', 'Gm', 'A7'],
        mel: 'D4/1 F4/1 A4/2  Bb4/1.5 A4/0.5 G4/1 F4/1  G4/1 Bb4/1 D5/2  C#5/3 R/1  D5/1 E5/0.5 F5/0.5 A5/2  C5/1 F5/1 A5/1.5 G5/0.5  F5/1 E5/1 D5/1 Bb4/1  A4/4' },
      B: { ch: ['Bb', 'C', 'F', 'Dm', 'Gm', 'A', 'Dm', 'Dm'],
        mel: 'F5/2 D5/1 Bb4/1  C5/1 E5/1 G5/2  A5/3 F5/1  D5/4  G5/1.5 F5/0.5 E5/1 D5/1  C#5/1 E5/1 A5/2  F5/1 E5/1 D5/1 A4/1  D5/4' },
    },
    form: [['A', 1], ['B', 2], ['A', 3], ['B', 3]],
  },
  laststand: {
    title: 'The Last Barricade', set: 'empire', bpm: 104, style: 'empire',
    S: {
      A: { ch: ['Em', 'C', 'G', 'D', 'Em', 'C', 'Am', 'B'],
        mel: 'E4/1 G4/1 B4/1.5 A4/0.5  G4/2 E4/1 C5/1  B4/1.5 A4/0.5 G4/1 D5/1  A4/3 R/1  E5/1 D5/0.5 C5/0.5 B4/1 G4/1  C5/1 E5/1 G5/2  E5/1 C5/1 A4/1 C5/1  B4/3 D#5/1' },
      B: { ch: ['C', 'G', 'D', 'Em', 'C', 'G/B', 'Am D', 'G'], major: true,
        mel: 'E5/1 G5/1 C6/1.5 B5/0.5  B5/2 G5/1 D5/1  A5/1 F#5/1 D5/1 F#5/1  G5/3 R/1  E5/1 G5/1 C6/2  B5/1.5 A5/0.5 G5/1 D5/1  E5/1 A5/1 F#5/2  G5/4' },
    },
    form: [['A', 1], ['A', 2], ['B', 3], ['B', 3]],
  },
  // ASHFALL -----------------------------------------------------------------
  ashfall: {
    title: 'Ashfall', set: 'ashfall', bpm: 60, style: 'ambient',
    S: {
      A: { ch: ['Am', 'Am', 'F', 'F', 'Dm', 'Dm', 'E', 'E'],
        mel: 'E5/3 R/1  C5/2 R/2  A4/3 R/1  F5/2 R/2  D5/3 R/1  F5/2 E5/2  B4/3 R/1  G#4/4' },
    },
    form: [['A', 0], ['A', 1]],
  },
};
const SETS = { rebel: ['barricade', 'dawn', 'flags'], empire: ['returns', 'dominion', 'laststand'], ashfall: ['ashfall'] };

export class Orchestra {
  constructor(ctx, dest, noiseBuf) {
    this.ctx = ctx; this.noise = noiseBuf;
    this.level = 1.4; this.out = ctx.createGain(); this.out.gain.value = this.level; this.out.connect(dest);
    // concert-hall reverb
    this.rev = ctx.createConvolver(); this.rev.buffer = Orchestra.hall(ctx, 3.4);
    this.revIn = ctx.createGain(); this.revIn.gain.value = 0.38;
    this.revIn.connect(this.rev).connect(this.out);
    this.bus = ctx.createGain(); this.bus.gain.value = 1; this.bus.connect(this.out); this.bus.connect(this.revIn);
    this.set = 'menu'; this.want = 'menu'; this.queue = []; this.secEnd = 0; this.piece = null; this.formI = 0;
    this.intensity = 0; this.played = { rebel: -1, empire: -1, ashfall: -1 };
    this.timer = setInterval(() => this.pump(), 60);
  }
  static hall(ctx, secs) {
    const n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / n; lp += (Math.random() * 2 - 1 - lp) * (0.6 - 0.45 * t); d[i] = lp * Math.pow(1 - t, 2.2) * (i < 200 ? i / 200 : 1); } }
    return b;
  }
  get t() { return this.ctx.currentTime; }
  // ---------------- instruments ----------------
  _env(g, t, a, peak, d, rel) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + Math.max(a, d)); g.gain.exponentialRampToValueAtTime(0.0001, t + d + rel); }
  strings(t, notes, dur, vel = 0.5, bright = 1) {
    const C = this.ctx, g = C.createGain(), lp = C.createBiquadFilter(), hp = C.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 1400 + 1800 * bright; hp.type = 'highpass'; hp.frequency.value = 160;
    lp.connect(hp).connect(g).connect(this.bus);
    const pk = 0.03 * vel / Math.sqrt(notes.length);
    this._env(g, t, 0.35, pk, dur, 0.6);
    const lfo = C.createOscillator(), lg = C.createGain(); lfo.frequency.value = 5.2; lg.gain.value = 6; lfo.connect(lg);
    for (const m of notes) for (const dt of [-9, 0, 8]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt + (Math.random() - 0.5) * 4; lg.connect(o.detune); o.connect(lp); o.start(t); o.stop(t + dur + 0.7); }
    lfo.start(t); lfo.stop(t + dur + 0.7);
  }
  brass(t, m, dur, vel = 0.6, horn = false) {
    const C = this.ctx, g = C.createGain(), f = C.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.2;
    const top = horn ? 1300 : 2600 + vel * 1600;
    f.frequency.setValueAtTime(300, t); f.frequency.exponentialRampToValueAtTime(top, t + 0.07); f.frequency.exponentialRampToValueAtTime(top * 0.55, t + Math.max(0.2, dur));
    f.connect(g).connect(this.bus);
    this._env(g, t, horn ? 0.06 : 0.035, (horn ? 0.07 : 0.06) * vel, Math.max(0.08, dur - 0.08), 0.18);
    const lfo = C.createOscillator(), lg = C.createGain(); lfo.frequency.value = 5; lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(dur > 0.8 ? 7 : 0, t + 0.5); lfo.connect(lg);
    for (const [dt, ty] of [[-5, 'sawtooth'], [5, 'sawtooth'], [0, horn ? 'triangle' : 'square']]) { const o = C.createOscillator(); o.type = ty; o.frequency.value = mtof(m); o.detune.value = dt; lg.connect(o.detune); o.connect(f); o.start(t); o.stop(t + dur + 0.25); }
    lfo.start(t); lfo.stop(t + dur + 0.25);
  }
  choir(t, notes, dur, vel = 0.5, vowel = 'a') {
    const C = this.ctx, g = C.createGain(), mix = C.createGain(); mix.gain.value = 1;
    const F = { a: [[800, 1], [1150, 0.5], [2900, 0.25]], o: [[450, 1], [800, 0.45], [2830, 0.2]], u: [[325, 1], [700, 0.3], [2530, 0.1]] }[vowel];
    for (const [fr, a] of F) { const b = C.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fr; b.Q.value = fr / 110; const bg = C.createGain(); bg.gain.value = a * 2.2; mix.connect(b).connect(bg).connect(g); }
    g.connect(this.bus);
    this._env(g, t, 0.45, 0.05 * vel / Math.sqrt(notes.length), dur, 0.8);
    const lfo = C.createOscillator(), lg = C.createGain(); lfo.frequency.value = 4.8; lg.gain.value = 9; lfo.connect(lg);
    for (const m of notes) for (const dt of [-12, -4, 5, 13]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m); o.detune.value = dt; lg.connect(o.detune); o.connect(mix); o.start(t); o.stop(t + dur + 0.9); }
    lfo.start(t); lfo.stop(t + dur + 0.9);
  }
  pizz(t, m, vel = 0.5, len = 0.35) {
    const C = this.ctx, o = C.createOscillator(), o2 = C.createOscillator(), g = C.createGain(), f = C.createBiquadFilter();
    o.type = 'sawtooth'; o2.type = 'sine'; o.frequency.value = o2.frequency.value = mtof(m);
    f.type = 'lowpass'; f.frequency.setValueAtTime(1400, t); f.frequency.exponentialRampToValueAtTime(250, t + len);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14 * vel, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    o.connect(f); o2.connect(f); f.connect(g).connect(this.bus); o.start(t); o2.start(t); o.stop(t + len + 0.05); o2.stop(t + len + 0.05);
  }
  lowStr(t, m, dur, vel = 0.5) { // cellos and basses, bowed
    const C = this.ctx, g = C.createGain(), f = C.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 700;
    f.connect(g).connect(this.bus); this._env(g, t, 0.06, 0.09 * vel, Math.max(0.05, dur - 0.05), 0.2);
    for (const [k, dt] of [[0, -6], [0, 6], [-12, 0]]) { const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.value = mtof(m + k); o.detune.value = dt; o.connect(f); o.start(t); o.stop(t + dur + 0.3); }
  }
  timp(t, m, vel = 0.6) {
    const C = this.ctx, o = C.createOscillator(), g = C.createGain(), f0 = mtof(m);
    o.frequency.setValueAtTime(f0 * 1.5, t); o.frequency.exponentialRampToValueAtTime(f0, t + 0.06);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5 * vel, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
    o.connect(g).connect(this.bus); o.start(t); o.stop(t + 1.7);
    this._noise(t, 0.08, 0.25 * vel, 'lowpass', 700);
  }
  roll(t, m, dur, vel = 0.5) { const n = Math.floor(dur / 0.06); for (let i = 0; i < n; i++) this.timp(t + i * 0.06, m, vel * (0.3 + 0.7 * i / n)); }
  _noise(t, dur, vol, type, fr, q = 0.8) {
    const C = this.ctx, s = C.createBufferSource(), f = C.createBiquadFilter(), g = C.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = fr; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.bus); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  snare(t, v = 0.4) { this._noise(t, 0.16, 0.16 * v, 'bandpass', 2600, 0.6); this._noise(t, 0.05, 0.1 * v, 'highpass', 6000); const C = this.ctx, o = C.createOscillator(), g = C.createGain(); o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.05); g.gain.setValueAtTime(0.12 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08); o.connect(g).connect(this.bus); o.start(t); o.stop(t + 0.1); }
  bassDrum(t, v = 0.6) { const C = this.ctx, o = C.createOscillator(), g = C.createGain(); o.frequency.setValueAtTime(90, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.25); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.55 * v, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7); o.connect(g).connect(this.bus); o.start(t); o.stop(t + 0.75); this._noise(t, 0.05, 0.08 * v, 'lowpass', 900); }
  crash(t, v = 0.4) { this._noise(t, 2.4, 0.09 * v, 'highpass', 5000, 0.5); this._noise(t, 0.4, 0.06 * v, 'bandpass', 3000, 0.5); }
  anvil(t, v = 0.4) { const C = this.ctx; for (const f of [1680, 2410, 3920]) { const o = C.createOscillator(), g = C.createGain(); o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.03 * v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5); o.connect(g).connect(this.bus); o.start(t); o.stop(t + 0.55); } this._noise(t, 0.04, 0.08 * v, 'highpass', 4000); }
  bell(t, m, vel = 0.5, len = 3) { const C = this.ctx; for (const [r, a] of [[1, 1], [2.76, 0.4], [5.4, 0.2], [0.5, 0.3]]) { const o = C.createOscillator(), g = C.createGain(); o.frequency.value = mtof(m) * r; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * vel * a, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + len / r); o.connect(g).connect(this.bus); o.start(t); o.stop(t + len); } }

  // ---------------- arranger ----------------
  // render one 8-bar section into scheduled calls starting at time t0; returns its length in seconds
  section(song, key, energy, t0) {
    const S = song.S[key], spb = 60 / song.bpm, bar = 4 * spb, Q = this.queue;
    const push = (t, f) => Q.push([t, f]);
    const E = Math.max(0, Math.min(3, energy + (this.intensity > 0.55 && song.set !== 'ashfall' ? 1 : 0)));
    const st = song.style;
    // chords
    S.ch.forEach((sym, b) => {
      const parts = sym.split(' '), len = 4 / parts.length;
      parts.forEach((cs, k) => {
        const c = chord(cs), tb = t0 + b * bar + k * len * spb, d = len * spb;
        const v = voice(c, st === 'empire' ? 55 : 60), bn = bassNote(c, st === 'empire' ? 31 : 36);
        push(tb, () => this.strings(tb, E >= 2 ? [...v, v[0] + 12] : v, d, 0.6 + 0.15 * E, st === 'ambient' ? 0.2 : 0.5 + 0.2 * E));
        if (st === 'ambient') { push(tb, () => this.choir(tb, v.map(x => x - 12), d, 0.6, 'u')); push(tb, () => this.lowStr(tb, bn, d, 0.5)); return; }
        if (E >= 2 || st === 'hymn') push(tb, () => this.choir(tb, v, d, 0.4 + 0.15 * E, E >= 3 ? 'a' : 'o'));
        if (st === 'empire') {
          // menacing ostinato: root, root, octave, root, third, root, fifth, flat fifth
          const third = c.tones[1], fifth = c.tones[2];
          const pat = [0, 0, 12, 0, third, 0, fifth, fifth - 1];
          const n = Math.round(len * 2);
          for (let i = 0; i < n; i++) { const tt = tb + i * spb / 2; push(tt, () => this.lowStr(tt, bn + pat[i % 8], spb / 2 * 0.9, 0.45 + 0.12 * E)); }
          if (E >= 1) for (let i = 0; i < len; i++) { const tt = tb + i * spb; if (i % 2 === 0) push(tt, () => this.timp(tt, bn + (i === 2 ? 7 : 0), 0.4 + 0.15 * E)); }
          if (E >= 2) for (let i = 0; i < len; i++) { const tt = tb + i * spb; push(tt, () => this.brass(tt, v[0] - 12, spb * 0.45, 0.35 + 0.1 * E)); }
        } else if (st === 'march' || st === 'hymn') {
          const n = Math.round(len);
          if (E === 0) push(tb, () => this.lowStr(tb, bn, d, 0.4));
          else for (let i = 0; i < n; i++) { const tt = tb + i * spb; push(tt, () => this.pizz(tt, bn + (i % 2 ? 7 : 0), 0.5 + 0.12 * E, spb * 0.8)); }
          if (E >= 3) for (let i = 0; i < n; i++) { const tt = tb + i * spb + spb / 2; push(tt, () => this.brass(tt, v[1], spb * 0.35, 0.3)); }
        }
      });
      // percussion per bar
      const tb = t0 + b * bar;
      if (st === 'march' && E >= 1) {
        const pat = [1, 0, 0, 0.6, 1, 0, 0.6, 0, 1, 0, 0, 0.6, 1, 0.5, 0.7, 0.9];
        for (let i = 0; i < 16; i++) if (pat[i] && (E >= 2 || i % 4 === 0 || pat[i] === 1)) { const tt = tb + i * spb / 4; push(tt, () => this.snare(tt, pat[i] * (0.35 + 0.15 * E))); }
        for (const i of [0, 2]) { const tt = tb + i * spb; push(tt, () => this.bassDrum(tt, 0.4 + 0.1 * E)); }
      } else if (st === 'hymn' && E >= 2) {
        for (const i of [0, 2]) { const tt = tb + i * spb; push(tt, () => this.timp(tt, 38 + (S.ch[b].startsWith('A') ? 7 : 0), 0.35)); }
        if (E >= 3) for (let i = 0; i < 4; i++) { const tt = tb + i * spb; push(tt, () => this.snare(tt, i % 2 ? 0.35 : 0.2)); }
      } else if (st === 'empire') {
        for (const i of [0, 1.5, 2]) { const tt = tb + i * spb; push(tt, () => this.bassDrum(tt, 0.55 + 0.12 * E)); }
        if (E >= 1) for (const i of [1, 3]) { const tt = tb + i * spb; push(tt, () => this.snare(tt, 0.3 + 0.1 * E)); }
        if (E >= 2) { const tt = tb + 3 * spb; push(tt, () => this.anvil(tt, 0.35 + 0.1 * E)); }
        if (E >= 3 && b % 2 === 1) for (let i = 0; i < 6; i++) { const tt = tb + 3 * spb + i * spb / 6; push(tt, () => this.snare(tt, 0.25 + i * 0.06)); }
      }
    });
    // melody: horn/strings when quiet, brass + choir doubling when the energy rises
    let tb = 0;
    for (const [m, d] of line(S.mel)) {
      const tt = t0 + tb * spb, dur = d * spb * 0.96; tb += d;
      if (m == null) continue;
      if (st === 'ambient') { push(tt, () => this.bell(tt, m, 0.6, 4)); continue; }
      if (E === 0) push(tt, () => this.brass(tt, m - 12, dur, 0.55, true));
      else if (E === 1) push(tt, () => { this.brass(tt, m - 12, dur, 0.6, true); this.strings(tt, [m], dur, 0.55, 0.9); });
      else push(tt, () => { this.brass(tt, m, dur, 0.55 + 0.1 * E); this.brass(tt, m - 12, dur, 0.5, true); if (E >= 3) this.choir(tt, [m], dur, 0.45, 'a'); });
    }
    // section marks
    if (E >= 2) push(t0, () => this.crash(t0, 0.3 + 0.15 * E));
    if (st !== 'ambient') { const tt = t0 + 8 * bar - spb; push(tt, () => this.roll(tt, st === 'empire' ? 31 : 38, spb * 0.95, 0.25 + 0.08 * E)); }
    return 8 * bar;
  }
  pick(set) {
    const L = SETS[set]; if (!L) return null;
    this.played[set] = (this.played[set] + 1) % L.length;
    return SONGS[L[this.played[set]]];
  }
  // called often: schedule calls that fall inside the lookahead, and line up the next section in time
  pump() {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const now = this.t, ahead = now + 0.35;
    this.queue.sort((a, b) => a[0] - b[0]);
    let k = 0; while (k < this.queue.length && this.queue[k][0] < ahead) { try { this.queue[k][1](); } catch (e) { /* ignore a voice that failed */ } k++; }
    if (k) this.queue.splice(0, k);
    if (this.set === 'silent' || this.set === 'cine') return;
    if (now > this.secEnd - 1.0) {
      const t0 = Math.max(now + 0.1, this.secEnd);
      // change of set (or a finished piece): pick the next piece from the wanted set
      if (!this.piece || this.want !== this.set || this.formI >= this.piece.form.length) {
        this.set = this.want; this.formI = 0;
        this.piece = this.set === 'menu' ? SONGS.barricade : this.pick(this.set);
        if (!this.piece) return;
        this.title = this.piece.title;
      }
      let [key, en] = this.piece.form[this.formI++];
      if (this.set === 'menu') en = this.formI <= 2 ? 0 : 1;
      this.secEnd = t0 + this.section(this.piece, key, en, t0);
    }
  }
  // choose the music for the state of the world
  mood(set) { if (SETS[set] || set === 'menu') { if (set !== this.want) { this.want = set; this.formI = 999; if (this.secEnd - this.t > 6) this.fadeCut(); } } }
  // drop what is queued and start the new set soon, with a brief fade
  fadeCut() {
    const now = this.t; this.queue = []; this.secEnd = now + 1.2;
    this.out.gain.cancelScheduledValues(now); this.out.gain.setTargetAtTime(0.0001, now, 0.35); this.out.gain.setTargetAtTime(this.level, now + 1.2, 0.2);
  }
  stopAll() { this.queue = []; this.set = 'silent'; this.want = 'silent'; const now = this.t; this.out.gain.cancelScheduledValues(now); this.out.gain.setTargetAtTime(0.0001, now, 0.25); }
  resume(set = 'menu') { const now = this.t; this.out.gain.cancelScheduledValues(now); this.out.gain.setTargetAtTime(this.level, now, 0.3); this.set = ''; this.want = set; this.piece = null; this.secEnd = now; }

  // ---------------- the opening cinematic score (four 5-second scenes) ----------------
  cinematic(t0 = this.t + 0.05) {
    this.set = 'cine'; this.want = 'menu'; this.queue = [];
    const now = this.t; this.out.gain.cancelScheduledValues(now); this.out.gain.setValueAtTime(this.level, now);
    const Q = (t, f) => this.queue.push([t0 + t, f]);
    // the storyboard was written on a 4 x 5 s clock; the first three scenes now last 8 s each
    const M = x => { const k = Math.min(3, Math.floor(x / 5)); return [0, 8, 16, 24][k] + (x - 5 * k) * (k < 3 ? 1.6 : 1); };
    // 1. 1943: war drums and a low string tremolo; the third power's brass enters under it
    Q(M(0), () => { this.roll(t0, 38, 2.6, 0.5); this.strings(t0, [38, 45, 50], 4, 0.6, 0.3); });
    Q(M(1.7), () => { this.timp(t0 + M(1.7), 38, 0.8); this.bassDrum(t0 + M(1.7), 0.8); });
    Q(M(2.5), () => { this.brass(t0 + M(2.5), 36, 3.8, 0.7); this.brass(t0 + M(2.5), 43, 3.8, 0.6); this.choir(t0 + M(2.5), [48, 51, 55], 4, 0.6, 'o'); this.lowStr(t0 + M(2.5), 36, 3.8, 0.8); });
    Q(M(3.5), () => { this.timp(t0 + M(3.5), 36, 0.9); this.bassDrum(t0 + M(3.5), 1); this.anvil(t0 + M(3.5), 0.6); });
    Q(M(4.3), () => { this.brass(t0 + M(4.3), 37, 1.1, 0.8); this.timp(t0 + M(4.3), 37, 0.8); });
    // 2. half a century of rule: cold, still, a slow funeral pulse
    Q(M(5), () => { this.strings(t0 + M(5), [60, 63, 67, 71], 8, 0.45, 0.15); this.choir(t0 + M(5), [48, 55], 8, 0.5, 'u'); });
    for (let i = 0; i < 8; i++) Q(M(5) + i, () => { this.bassDrum(t0 + M(5) + i, 0.45); this.lowStr(t0 + M(5) + i, 36, 0.8, 0.5); });
    Q(M(7), () => this.bell(t0 + M(7), 79, 0.35, 3));
    // 3. Y2K: a ticking clock that races, the midnight bell, then the machines die in static (sfx) and silence
    for (let i = 0; i < 12; i++) { const tt = 10 + i * (0.36 - i * 0.017); Q(M(tt), () => this.anvil(t0 + M(tt), 0.18 + i * 0.03)); }
    Q(M(10), () => this.strings(t0 + M(10), [59, 60, 66], 5.4, 0.4, 0.6));
    Q(M(13.4), () => { this.bell(t0 + M(13.4), 48, 1, 4); this.bell(t0 + M(13.4), 60, 0.8, 3); this.timp(t0 + M(13.4), 36, 1); });
    // 4. the uprising: a rising snare roll and the full orchestra in B-flat major
    for (let i = 0; i < 20; i++) Q(M(15 + i * 0.05), () => this.snare(t0 + M(15 + i * 0.05), 0.1 + i * 0.03));
    Q(M(15), () => this.roll(t0 + M(15), 41, 1, 0.5));
    Q(M(16), () => { this.crash(t0 + M(16), 1); this.bassDrum(t0 + M(16), 1); this.timp(t0 + M(16), 46, 1); this.strings(t0 + M(16), [58, 62, 65, 70], 4.5, 1, 1); this.choir(t0 + M(16), [58, 62, 65], 4.5, 0.9, 'a'); this.lowStr(t0 + M(16), 34, 4.5, 0.9); });
    const fan = [[65, 16, 0.5], [70, 16.5, 0.5], [72, 17, 0.5], [74, 17.5, 1.2], [72, 18.7, 0.3], [74, 19, 1.6]];
    for (const [m, at, d] of fan) Q(M(at), () => { this.brass(t0 + M(at), m, d, 0.9); this.brass(t0 + M(at), m - 12, d, 0.7, true); });
    Q(M(19), () => { this.crash(t0 + M(19), 0.8); this.timp(t0 + M(19), 46, 1); this.choir(t0 + M(19), [58, 62, 65, 70], 2.5, 1, 'a'); });
    this.secEnd = t0 + 31; this.piece = null;
    setTimeout(() => { if (this.set === 'cine') { this.set = ''; this.want = 'menu'; } }, 30500);
  }
}
