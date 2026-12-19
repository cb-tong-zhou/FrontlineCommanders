// Battlefield sound bank: realistic one-shots computed sample by sample (no recordings), several variants of each
// so nothing repeats: rifle shots, explosions, distant artillery, shouted orders and battle cries, a crowd roar,
// a nuclear detonation. Generated once per audio context in small slices so the page never stalls.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const TAU = Math.PI * 2;
// RBJ band-pass biquad, processed in place
function bandpass(x, sr, f, q, gain = 1) {
  const w = TAU * f / sr, al = Math.sin(w) / (2 * q), a0 = 1 + al;
  const b0 = al / a0, b2 = -al / a0, a1 = -2 * Math.cos(w) / a0, a2 = (1 - al) / a0;
  const y = new Float32Array(x.length); let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v * gain; }
  return y;
}
const lp1 = (fc, sr) => 1 - Math.exp(-TAU * fc / sr);
function normalize(d, peak = 0.92) { let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); if (m > 0) { const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; } return d; }

// ---- gunfire: supersonic crack, muzzle blast, body thump, and an outdoor echo tail ----
function rifle(sr, seed, kind = 'rifle') {
  const r = rng(seed), len = Math.floor(sr * (kind === 'pistol' ? 0.5 : 1.0)), d = new Float32Array(len);
  const crackT = 0.0006 + r() * 0.0006, blastT = kind === 'pistol' ? 0.006 : 0.011 + r() * 0.008, f0 = 120 + r() * 80;
  const echo1 = Math.floor(sr * (0.07 + r() * 0.12)), echo2 = Math.floor(sr * (0.2 + r() * 0.25));
  let lp = 0, lp2 = 0; const aLP = lp1(kind === 'pistol' ? 5000 : 3200 + r() * 1500, sr), aT = lp1(900 + r() * 500, sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr, n = r() * 2 - 1;
    const crack = n * Math.exp(-t / crackT) * 1.4;
    lp += (n - lp) * aLP; const blast = lp * Math.exp(-t / blastT) * 2.2;
    const body = Math.sin(TAU * f0 * t * (1 - t * 3)) * Math.exp(-t / 0.035) * 0.9;
    lp2 += (n - lp2) * aT; const tail = lp2 * Math.exp(-t / (0.18 + (kind === 'mg' ? 0 : 0.1))) * 0.35 * Math.min(1, t / 0.01);
    d[i] = Math.tanh((crack + blast + body + tail) * 1.3);
  }
  // slapback echoes off terrain and buildings
  for (let i = len - 1; i >= echo1; i--) d[i] += d[i - echo1] * 0.28;
  for (let i = len - 1; i >= echo2; i--) d[i] += d[i - echo2] * 0.14;
  return normalize(d);
}
// ---- explosions: blast front, sub-bass thump, brown-noise roar, crackle and falling debris ----
function explosion(sr, seed, size = 1) {
  const r = rng(seed), secs = 2.2 + size * 1.6 + r(), len = Math.floor(sr * secs), d = new Float32Array(len);
  const tau = 0.35 + size * 0.5 + r() * 0.3, fSub = 48 + r() * 20;
  let brown = 0, lpB = 0, lpF = 0; const aB = lp1(500 + r() * 400, sr), aF = lp1(2400, sr);
  for (let i = 0; i < len; i++) {
    const t = i / sr, n = r() * 2 - 1;
    brown = (brown + n * 0.06) * 0.998; lpB += (brown - lpB) * aB;
    lpF += (n - lpF) * aF;
    const att = Math.min(1, t / 0.004);
    const front = lpF * Math.exp(-t / 0.06) * 1.6;
    const roar = lpB * 2.2 * Math.exp(-t / tau) * att;
    const sub = Math.sin(TAU * fSub * t * (1 - Math.min(0.5, t * 0.35))) * Math.exp(-t / (0.25 + size * 0.2)) * 1.3 * att;
    // crackle: sparse sharp ticks as the fireball burns
    const cr = (r() < 0.0004 * Math.exp(-t / 0.8) ? (r() * 2 - 1) * 0.5 : 0);
    // debris: a patter of small impacts some time after the blast
    const deb = t > 0.4 && r() < 0.0003 * Math.exp(-(t - 0.4) / 1.2) ? (r() * 2 - 1) * 0.25 : 0;
    d[i] = Math.tanh((front + roar + sub) * 1.4) + cr + deb;
  }
  return normalize(d, 0.95);
}
// distant artillery: the same event heard from a few kilometres away (high end gone, long rolling echo)
function artillery(sr, seed) {
  const x = explosion(sr, seed, 0.6), d = new Float32Array(x.length + Math.floor(sr * 1.2)); const r = rng(seed + 9);
  let lp = 0; const a = lp1(260 + r() * 120, sr);
  for (let i = 0; i < x.length; i++) { lp += (x[i] - lp) * a; d[i] = lp; }
  for (const [dl, g] of [[0.3 + r() * 0.3, 0.35], [0.8 + r() * 0.4, 0.2]]) { const o = Math.floor(dl * sr); for (let i = d.length - 1; i >= o; i--) d[i] += d[i - o] * g; }
  return normalize(d, 0.9);
}
// ---- voices: a glottal source through moving vowel formants (shouted orders, battle cries) ----
const VOW = { a: [800, 1200, 2500], o: [500, 850, 2450], u: [350, 700, 2400], e: [550, 1800, 2500], i: [320, 2300, 3000], er: [500, 1350, 1700], ae: [700, 1700, 2500], m: [280, 1000, 2300] };
// word plan: list of [type, secs, vowel] with type 'v' (voiced vowel) or a consonant noise ('ch','f','g','d','h')
const WORDS = {
  charge: [['ch', 0.09], ['v', 0.34, 'a'], ['v', 0.14, 'er'], ['ch', 0.05]],
  forward: [['f', 0.08], ['v', 0.16, 'o'], ['v', 0.2, 'er'], ['d', 0.03], ['v', 0.06, 'er']],
  gogogo: [['g', 0.025], ['v', 0.17, 'o'], ['s', 0.09], ['g', 0.025], ['v', 0.17, 'o'], ['s', 0.09], ['g', 0.025], ['v', 0.26, 'o']],
  move: [['v', 0.07, 'm'], ['v', 0.32, 'u'], ['f', 0.05]],
  fire: [['f', 0.1], ['v', 0.16, 'a'], ['v', 0.12, 'i'], ['v', 0.12, 'er']],
  hold: [['h', 0.07], ['v', 0.3, 'o'], ['d', 0.03]],
  cry: [['h', 0.06], ['v', 0.25, 'u'], ['v', 0.7, 'a']],
  hurrah: [['h', 0.05], ['v', 0.18, 'u'], ['v', 0.12, 'er'], ['v', 0.55, 'a']],
  medic: [['v', 0.07, 'm'], ['v', 0.17, 'e'], ['d', 0.03], ['v', 0.12, 'i'], ['ch', 0.06]],
};
function voiceWord(sr, seed, word, opts = {}) {
  const r = rng(seed), plan = WORDS[word];
  const total = plan.reduce((a, p) => a + p[1], 0) + 0.25, len = Math.floor(sr * total);
  const f0 = (opts.f0 || 150 + r() * 90) * (opts.strain ? 1.25 : 1);
  const src = new Float32Array(len), noi = new Float32Array(len), amp = new Float32Array(len), F = [new Float32Array(len), new Float32Array(len), new Float32Array(len)];
  let t = 0, ph = 0, jit = 0, idx = 0; let prevV = 'a';
  // time-varying controls
  for (const [ty, dur, v] of plan) {
    const n = Math.floor(dur * sr), target = ty === 'v' ? VOW[v] : VOW[prevV];
    for (let k = 0; k < n && idx < len; k++, idx++) {
      const u = k / n;
      for (let j = 0; j < 3; j++) F[j][idx] = idx ? F[j][idx - 1] + (target[j] - F[j][idx - 1]) * 0.004 : target[j];
      if (ty === 'v') { amp[idx] = Math.min(1, u * 12, (1 - u) * 14 + 0.6); noi[idx] = 0.01; }
      else { amp[idx] = 0; noi[idx] = { ch: 0.9, f: 0.45, s: 0.6, g: 1.1, d: 1.1, h: 0.35 }[ty] * Math.min(1, u * 20, (1 - u) * 8 + 0.2); }
    }
    if (ty === 'v') prevV = v;
  }
  for (; idx < len; idx++) { for (let j = 0; j < 3; j++) F[j][idx] = F[j][idx - 1]; amp[idx] = 0; noi[idx] = 0; }
  // source: glottal pulse train with pitch contour, jitter and vibrato, plus breath noise
  let env = 0, last = 0;
  for (let i = 0; i < len; i++) {
    t = i / sr; const u = i / len;
    jit += (r() - 0.5) * 0.02; jit *= 0.995;
    const contour = 1 + 0.18 * Math.sin(Math.min(1, u * 1.6) * Math.PI) * (opts.rise ? 1.6 : 1) - 0.08 * u;
    const f = f0 * contour * (1 + jit * 0.05 + 0.012 * Math.sin(TAU * 5.5 * t));
    ph += f / sr; if (ph >= 1) ph -= 1;
    const pulse = ph < 0.4 ? Math.sin(Math.PI * ph / 0.4) ** 2 : 0; // Rosenberg-like glottal pulse
    const diff = pulse - last; last = pulse;
    env += (amp[i] - env) * 0.01;
    src[i] = diff * 14 * env + (r() * 2 - 1) * (0.012 * env + noi[i] * 0.5);
  }
  // formants: three resonators following the vowel tracks, applied in short blocks
  const out = new Float32Array(len), B = 256;
  for (let s0 = 0; s0 < len; s0 += B) {
    const blk = src.subarray(s0, Math.min(len, s0 + B));
    for (let j = 0; j < 3; j++) {
      const y = bandpass(blk, sr, F[j][s0], F[j][s0] / [90, 110, 160][j], [1, 0.55, 0.3][j]);
      for (let k = 0; k < y.length; k++) out[s0 + k] += y[k];
    }
  }
  // consonant noise gets its own bright band
  const cons = new Float32Array(len); for (let i = 0; i < len; i++) cons[i] = (r() * 2 - 1) * noi[i];
  const consF = bandpass(cons, sr, 3500, 0.8, 0.6);
  for (let i = 0; i < len; i++) out[i] = Math.tanh((out[i] + consF[i]) * (opts.strain ? 1.6 : 1.2));
  return normalize(out, 0.85);
}
// a company of soldiers roaring together, slightly staggered
function crowd(sr, seed, n = 14) {
  const r = rng(seed), len = Math.floor(sr * 2.6), d = new Float32Array(len);
  for (let k = 0; k < n; k++) {
    const w = voiceWord(sr, seed * 31 + k, r() < 0.5 ? 'cry' : 'hurrah', { f0: 120 + r() * 140, strain: r() < 0.5 });
    const off = Math.floor(r() * 0.5 * sr), g = 0.4 + r() * 0.6;
    for (let i = 0; i < w.length && i + off < len; i++) d[i + off] += w[i] * g;
  }
  let lp = 0; const a = lp1(2600, sr); for (let i = 0; i < len; i++) { lp += (d[i] - lp) * a; d[i] = lp; }
  return normalize(d, 0.85);
}
// ---- the bomb: flash crack, a shock front that arrives late, a sub-bass punch and a minutes-long roar ----
function nuke(sr, seed) {
  const r = rng(seed), len = Math.floor(sr * 11), d = new Float32Array(len);
  let brown = 0, lpR = 0, lpW = 0, lpC = 0; const aR = lp1(180, sr), aC = lp1(1800, sr);
  const shock = 0.55;
  for (let i = 0; i < len; i++) {
    const t = i / sr, n = r() * 2 - 1;
    brown = (brown + n * 0.05) * 0.999; lpR += (brown - lpR) * aR;
    // the flash: a thin distant crack before the pressure wave arrives
    const flash = t < 0.3 ? n * Math.exp(-t / 0.02) * 0.25 : 0;
    const ts = t - shock, on = ts > 0;
    const front = on ? (lpC += (n - lpC) * aC, lpC) * Math.exp(-ts / 0.12) * 2.4 : 0;
    const sub = on ? Math.sin(TAU * (34 - Math.min(16, ts * 6)) * ts) * Math.exp(-ts / 1.4) * 1.6 * Math.min(1, ts / 0.01) : 0;
    const roar = on ? lpR * 3 * Math.exp(-ts / 3.2) * Math.min(1, ts / 0.08) * (1 + 0.25 * Math.sin(TAU * 0.6 * ts)) : 0;
    // the wind of the rising cloud: a hollow, slowly rising whoosh
    const wf = 200 + Math.min(500, ts * 60); lpW += ((on ? n : 0) - lpW) * lp1(wf, sr);
    const wind = on && ts > 1 ? lpW * 0.9 * Math.min(1, (ts - 1) / 2) * Math.exp(-(ts - 1) / 5) : 0;
    const cr = on && r() < 0.0006 * Math.exp(-ts / 2) ? (r() * 2 - 1) * 0.4 : 0;
    d[i] = Math.tanh((flash + front + sub + roar + wind) * 1.2) + cr;
  }
  // rolling echoes off hills and the cloud base
  for (const [dl, g] of [[1.3, 0.3], [2.6, 0.2], [4.1, 0.12]]) { const o = Math.floor(dl * sr); for (let i = len - 1; i >= o; i--) d[i] += d[i - o] * g; }
  return normalize(d, 0.98);
}
// shell whistle: an incoming round falling in pitch
function whistle(sr, seed) {
  const r = rng(seed), len = Math.floor(sr * (0.9 + r() * 0.6)), d = new Float32Array(len); let ph = 0; const f0 = 1500 + r() * 900;
  for (let i = 0; i < len; i++) { const u = i / len; ph += (f0 * (1 - 0.55 * u)) / sr; d[i] = Math.sin(TAU * ph) * Math.min(1, u * 4) * (0.6 + 0.4 * u) + (r() * 2 - 1) * 0.04; }
  return normalize(d, 0.5);
}

export class SfxBank {
  constructor(ctx) { this.ctx = ctx; this.b = {}; this.ready = false; this.progress = 0; }
  // build every buffer in small slices
  async build() {
    const sr = this.ctx.sampleRate, jobs = [];
    const add = (k, f) => jobs.push([k, f]);
    for (let i = 0; i < 8; i++) add('rifle', () => rifle(sr, 100 + i, 'rifle'));
    for (let i = 0; i < 4; i++) add('mg', () => rifle(sr, 200 + i, 'mg'));
    for (let i = 0; i < 3; i++) add('pistol', () => rifle(sr, 300 + i, 'pistol'));
    for (let i = 0; i < 6; i++) add('boom', () => explosion(sr, 400 + i, 0.6 + (i % 3) * 0.35));
    for (let i = 0; i < 2; i++) add('bigboom', () => explosion(sr, 450 + i, 1.8));
    for (let i = 0; i < 5; i++) add('arty', () => artillery(sr, 500 + i));
    for (let i = 0; i < 3; i++) add('whistle', () => whistle(sr, 600 + i));
    const words = ['charge', 'forward', 'gogogo', 'move', 'fire', 'hold', 'cry', 'hurrah', 'medic'];
    let s = 700; for (const w of words) for (let i = 0; i < 2; i++) { const seed = s++; add('w_' + w, () => voiceWord(sr, seed, w, { strain: true, rise: w === 'charge' || w === 'cry' })); }
    for (let i = 0; i < 2; i++) add('crowd', () => crowd(sr, 900 + i));
    add('nuke', () => nuke(sr, 1000));
    let done = 0;
    for (const [k, f] of jobs) {
      const data = f(), buf = this.ctx.createBuffer(1, data.length, sr); buf.copyToChannel(data, 0);
      (this.b[k] ||= []).push(buf); this.progress = ++done / jobs.length;
      await new Promise(res => setTimeout(res, 0));
    }
    this.ready = true;
  }
  get(k) { const L = this.b[k]; return L && L.length ? L[(Math.random() * L.length) | 0] : null; }
}
