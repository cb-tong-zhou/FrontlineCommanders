// The opening cinematic: four pixel-art scenes of five seconds each, drawn in code on a 320x180 canvas
// and scaled up with crisp pixels. Narration types itself out beneath each scene.
const W = 320, H = 180;
// scene lengths: three 8-second chapters and a 5-second finale. Events inside a scene were laid out on a 5-second
// clock; ev() stretches that clock so the action fills the longer scenes.
const DUR = [8, 8, 8, 5], START = [0, 8, 16, 24], TOTAL = 29;
const ev = (k, t) => t * 5 / DUR[k];
// a time on the original 20-second (4 x 5 s) storyboard, on the real timeline
export const cineTime = x => { const k = Math.min(3, Math.floor(x / 5)); return START[k] + (x - 5 * k) * DUR[k] / 5; };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const rng = seed => () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hex = c => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];

export const SCENES = [
  { kicker: '1943', text: 'The Allies and the Axis fought for the fate of the world. Neither saw the third power rising in the shadows, until it struck them both.' },
  { kicker: '1945 \u2013 1999', text: 'From the ashes rose the Sovereign Directorate. For fifty years it ruled every nation, watched every street, and silenced every voice.' },
  { kicker: '31 December 1999 \u00b7 23:59', text: 'Then, at the stroke of midnight, the Y2K bug crippled its machines. Cameras went dark. Safeguards failed. For the first time, no one was watching.' },
  { kicker: '1 January 2000', text: 'The resistance saw its chance. Across the world, the people rose.' },
];

// ---------- drawing helpers that work on a pixel buffer (backgrounds) ----------
class Pix {
  constructor() { this.img = new ImageData(W, H); this.d = this.img.data; }
  set(x, y, c, a = 1) {
    x |= 0; y |= 0; if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4, d = this.d;
    if (a >= 1) { d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255; return; }
    if (a < BAYER[(y & 3) * 4 + (x & 3)]) return; // ordered dither instead of soft blending
    d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  rect(x, y, w, h, c, a = 1) { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.set(i, j, c, a); }
  // dithered vertical gradient through several colour stops
  grad(y0, y1, stops) {
    const S = stops.map(hex), n = S.length - 1;
    for (let y = y0; y < y1; y++) {
      const f = (y - y0) / Math.max(1, y1 - y0 - 1) * n, k = Math.min(n - 1, Math.floor(f)), fr = f - k;
      for (let x = 0; x < W; x++) this.set(x, y, fr > BAYER[(y & 3) * 4 + (x & 3)] ? S[k + 1] : S[k]);
    }
  }
  disc(cx, cy, r, c, a = 1) { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r) this.set(cx + x, cy + y, c, a); }
  ell(cx, cy, rx, ry, c, a = 1) { for (let y = -ry; y <= ry; y++) for (let x = -rx; x <= rx; x++) if ((x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1) this.set(cx + x, cy + y, c, a); }
  glow(cx, cy, r, c, a) { for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = Math.sqrt(x * x + y * y) / r; if (d < 1) this.set(cx + x, cy + y, c, a * (1 - d) * (1 - d)); } }
  canvas() { const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.getContext('2d').putImageData(this.img, 0, 0); return cv; }
}

// ---------- sprites drawn straight on the 2D context ----------
function px(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x | 0, y | 0, w, h); }
function soldier(g, x, y, c, step, dir = 1, rifle = true) {
  const b = step ? 1 : 0;
  px(g, x, y, 2, 2, c); px(g, x - 1, y + 2, 4, 3, c); px(g, x - (b ? 1 : 0), y + 5, 1, 2, c); px(g, x + 1 + (b ? 1 : 0), y + 5, 1, 2, c);
  if (rifle) px(g, dir > 0 ? x + 2 : x - 4, y + 2, 4, 1, c);
}
function tank(g, x, y, body, dark, dir, mark, recoil) {
  px(g, x, y + 6, 26, 4, dark); for (let i = 0; i < 6; i++) px(g, x + 2 + i * 4, y + 7, 2, 2, '#1a1a16');
  px(g, x + 2, y + 3, 22, 4, body); px(g, x + 8, y, 10, 4, body); px(g, x + 9, y, 8, 1, dark);
  const bx = dir > 0 ? x + 18 - recoil : x - 6 + recoil; px(g, bx, y + 1, 8, 1, dark);
  if (mark === 'star') { px(g, x + 12, y + 4, 2, 2, '#e8e8d8'); px(g, x + 11, y + 5, 4, 1, '#e8e8d8'); }
  else if (mark === 'cross') { px(g, x + 12, y + 3, 2, 4, '#111'); px(g, x + 11, y + 4, 4, 2, '#111'); px(g, x + 12, y + 4, 2, 2, '#ddd'); }
}
function sigil(g, x, y, r) { // the Directorate's mark: a crimson disc split by a black bar
  g.fillStyle = '#c4142a'; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  px(g, x - Math.max(1, r / 4), y - r, Math.max(2, r / 2), r * 2, '#0a0a0e');
}
function zeppelin(g, x, y, s) {
  g.fillStyle = '#0c0a10'; g.beginPath(); g.ellipse(x, y, 34 * s, 8 * s, 0, 0, Math.PI * 2); g.fill();
  px(g, x - 34 * s, y - 1, 6 * s, 2, '#0c0a10');
  // tail fins
  g.beginPath(); g.moveTo(x + 26 * s, y - 2 * s); g.lineTo(x + 38 * s, y - 10 * s); g.lineTo(x + 36 * s, y); g.lineTo(x + 38 * s, y + 9 * s); g.lineTo(x + 26 * s, y + 3 * s); g.fill();
  px(g, x - 8 * s, y + 7 * s, 14 * s, 3 * s, '#0c0a10');
  px(g, x - 30 * s, y + 3 * s, 56 * s, 1, '#5a1420'); // red glow on the belly from the fires below
  sigil(g, x + 8 * s, y - 1, 4 * s);
  px(g, x - 6 * s, y + 8 * s, 1, 1, '#ff3a3a');
}
function wing(g, x, y) { g.fillStyle = '#0c0a10'; g.beginPath(); g.moveTo(x, y); g.lineTo(x + 10, y + 3); g.lineTo(x + 20, y); g.lineTo(x + 10, y + 1); g.fill(); px(g, x + 9, y + 1, 2, 1, '#c4142a'); }
// a fireball that grows, then turns to smoke
function blast(g, x, y, age, size) {
  if (age < 0) return;
  const r = Math.min(1, age / 0.25) * size, fade = Math.max(0, 1 - age / 1.4);
  if (age < 0.1 && size >= 10) { g.fillStyle = `rgba(255,200,140,${0.08 - age * 0.8})`; g.fillRect(0, 0, W, H); } // a gentle warm pulse, never a white-out
  const rings = [['#3a2a24', 1.25], ['#8a2a14', 1], ['#e8641e', 0.78], ['#ffb040', 0.55], ['#ffd890', 0.3]];
  for (const [c, k] of rings) {
    if (age > 0.6 && k < 0.6) continue; if (age > 1 && k < 1.1) continue;
    g.fillStyle = c; g.globalAlpha = c === '#3a2a24' ? fade : Math.min(1, fade * 1.5);
    g.beginPath(); g.arc(x, y - r * 0.4 - age * 8, r * k, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  px(g, x - size, y, size * 2, 1, '#1a0e0a');
}
function seg7(g, x, y, ch, s, on, off) { // seven-segment digit, s = segment length
  const M = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg', E: 'afged', r: 'eg', o: 'cdeg', '-': 'g', ' ': '' };
  const segs = M[ch] ?? '';
  const P = { a: [1, 0, s, 1], b: [s + 1, 1, 1, s], c: [s + 1, s + 2, 1, s], d: [1, 2 * s + 2, s, 1], e: [0, s + 2, 1, s], f: [0, 1, 1, s], g: [1, s + 1, s, 1] };
  for (const k in P) { const [a, b, w, h] = P[k]; px(g, x + a, y + b, w, h, segs.includes(k) ? on : off); }
}
function seg7str(g, x, y, str, s, on, off) { for (const ch of str) { if (ch === ':' || ch === '.') { px(g, x, y + (ch === ':' ? s : 2 * s + 2), 1, 1, on); if (ch === ':') px(g, x, y + s + 3, 1, 1, on); x += 3; } else { seg7(g, x, y, ch, s, on, off); x += s + 4; } } }

// ---------- scene 1: 1943 ----------
function bg1() {
  const p = new Pix(), r = rng(1943);
  p.grad(0, 124, ['#140c24', '#2c1236', '#5e1c34', '#a8382a', '#e2702a', '#f2a848']);
  p.glow(244, 118, 40, hex('#ffb060'), 0.6); p.disc(244, 120, 15, hex('#ff8a3a')); p.disc(244, 120, 12, hex('#ffa850'));
  // a burning city on the horizon
  let x = 0; while (x < W) { const w = 4 + (r() * 10 | 0), h = 6 + (r() * 22 | 0); p.rect(x, 124 - h, w, h, hex('#341622')); if (r() < 0.4) p.rect(x + 1, 124 - h - 3, 2, 3, hex('#341622')); for (let k = 0; k < 3; k++) if (r() < 0.35) p.set(x + 1 + (r() * (w - 2) | 0), 124 - h + 2 + (r() * (h - 3) | 0), hex('#ff9a3a')); x += w; }
  for (let k = 0; k < 7; k++) { const cx = 20 + r() * 280; for (let j = 0; j < 60; j++) p.disc(cx + Math.sin(j * 0.3) * 4 + j * 0.6, 118 - j, 2 + j / 10 | 0, hex('#26121c'), 0.55 - j / 130); p.glow(cx, 118, 8, hex('#ff7a2a'), 0.7); }
  // the battlefield
  p.grad(124, 180, ['#4a2c1c', '#34200f', '#1c120a']);
  for (let k = 0; k < 26; k++) { const cx = r() * W, cy = 130 + r() * 48, rx = 3 + r() * 8 | 0; p.ell(cx, cy, rx, Math.max(1, rx / 3 | 0), hex('#1a0e08')); p.ell(cx, cy - 1, rx - 1, Math.max(1, rx / 4 | 0), hex('#2a180c')); }
  for (let k = 0; k < 18; k++) { const cx = r() * W | 0, cy = 128 + r() * 10 | 0; p.rect(cx, cy, 1, 4, hex('#1a1008')); p.rect(cx - 3, cy + 1, 7, 1, hex('#2a1c10'), 0.6); }
  return p.canvas();
}
function draw1(g, t, S) {
  const e = ev(0, t);
  const shake = S.shake > 0 ? ((Math.random() - 0.5) * S.shake * 3) | 0 : 0;
  g.drawImage(S.bg[0], shake, shake * 0.5);
  // searchlights groping for the airships
  for (const [bx, ph] of [[60, 0], [270, 1.7]]) {
    const a = -Math.PI / 2 + Math.sin(t * 0.9 + ph) * 0.5;
    g.fillStyle = 'rgba(255,240,200,0.10)'; g.beginPath(); g.moveTo(bx, 124); g.lineTo(bx + Math.cos(a - 0.05) * 200, 124 + Math.sin(a - 0.05) * 200); g.lineTo(bx + Math.cos(a + 0.05) * 200, 124 + Math.sin(a + 0.05) * 200); g.fill();
  }
  // the two armies
  const R = S.r1;
  for (let i = 0; i < 3; i++) tank(g, 14 + i * 34, 140 + (i % 2) * 14, '#56632e', '#3a4420', 1, 'star', S.recoil[i] || 0);
  for (let i = 0; i < 3; i++) tank(g, 214 + i * 34, 140 + ((i + 1) % 2) * 14, '#5c6066', '#3c3f44', -1, 'cross', S.recoil[i + 3] || 0);
  for (let i = 0; i < 14; i++) soldier(g, 8 + i * 9 + Math.sin(t * 3 + i) * 2, 160 + (i % 3) * 5, '#2e3618', ((t * 6 + i) | 0) % 2, 1);
  for (let i = 0; i < 14; i++) soldier(g, 196 + i * 9 + Math.sin(t * 3 + i) * 2, 160 + ((i + 1) % 3) * 5, '#2e3036', ((t * 6 + i) | 0) % 2, -1);
  // tracers across no man's land
  for (const tr of S.tracers) { const k = (e - tr.t0) / 0.5; if (k < 0 || k > 1) continue; const x = tr.x0 + (tr.x1 - tr.x0) * k, y = tr.y0 + (tr.y1 - tr.y0) * k; px(g, x, y, 3, 1, '#ffe27a'); }
  for (const f of S.flashes) if (e - f.t < 0.08 && e >= f.t) px(g, f.x - 1, f.y - 1, 3, 3, '#fff2b0');
  // the third power arrives from the clouds
  const arr = Math.min(1, Math.max(0, (e - 0.6) / 2.2)), ease = 1 - Math.pow(1 - arr, 3);
  zeppelin(g, 380 - ease * 170, 30, 1.25); zeppelin(g, 420 - ease * 330, 52, 0.9); zeppelin(g, 470 - ease * 250, 18, 0.7);
  for (let i = 0; i < 6; i++) wing(g, 360 + i * 22 - ease * (260 + i * 10), 72 + (i % 3) * 6);
  // bombs fall on both armies
  for (const b of S.bombs) {
    const k = (e - b.t0) / 0.9;
    if (k >= 0 && k < 1) px(g, b.x0 + (b.x - b.x0) * k, b.y0 + (b.y - b.y0) * k * k, 1, 3, '#0a0608');
    if (k >= 1) blast(g, b.x, b.y, e - b.t0 - 0.9, b.size);
  }
}

// ---------- scene 2: half a century of rule ----------
function bg2() {
  const p = new Pix(), r = rng(1984);
  p.grad(0, 150, ['#04050a', '#0a0d18', '#131826', '#1e2434']);
  for (let k = 0; k < 6; k++) { const cy = 20 + k * 14; for (let x = 0; x < W; x++) p.set(x, cy + Math.sin(x * 0.05 + k) * 3, hex('#1a2030'), 0.5); }
  // brutalist blocks
  for (let row = 0; row < 2; row++) for (let x = -6 + row * 10; x < W; x += 26) {
    if (x > 120 && x < 190) continue;
    const h = row ? 50 + (r() * 8 | 0) : 72 + (r() * 10 | 0), w = 22, top = 150 - h;
    p.rect(x, top, w, h, hex(row ? '#1c202b' : '#151821')); p.rect(x, top, 1, h, hex('#2a3040'));
    for (let wy = top + 4; wy < 146; wy += 5) for (let wx = x + 3; wx < x + w - 2; wx += 4) p.set(wx, wy, hex(r() < 0.12 ? '#8a7a40' : '#20242e'));
  }
  // the monolith
  for (let y = 18; y < 150; y++) { const half = 14 + (y - 18) * 0.12 | 0; p.rect(160 - half, y, half * 2, 1, hex('#10121a')); p.set(160 - half, y, hex('#2c3242')); p.set(160 + half - 1, y, hex('#1a1d28')); }
  for (let y = 60; y < 146; y += 4) for (let x = 150; x < 171; x += 3) if (r() < 0.3) p.set(x, y, hex(r() < 0.3 ? '#b8283a' : '#4a5468'));
  p.rect(159, 4, 2, 14, hex('#2c3242'));
  // banners
  for (const bx of [140, 177]) { p.rect(bx, 64, 4, 40, hex('#7a0e1c')); p.rect(bx + 1, 70, 2, 2, hex('#0a0a0e')); }
  // the plaza
  p.grad(150, 180, ['#1e2130', '#15171f', '#0e0f14']);
  for (let x = 0; x < W; x += 16) for (let y = 152; y < 180; y++) p.set(x + (y - 150) * (x - 160) / 60, y, hex('#22263a'), 0.6);
  return p.canvas();
}
function draw2(g, t, S) {
  const off = (t * 1.2) | 0;
  g.drawImage(S.bg[1], -off, 0); g.drawImage(S.bg[1], W - off, 0, off, H, W - off, 0, off, H);
  // searchlights sweep the sky
  for (const [ph, sp] of [[0, 0.7], [2.2, 0.55]]) {
    const a = -Math.PI / 2 + Math.sin(t * sp + ph) * 0.9;
    g.fillStyle = 'rgba(210,225,255,0.09)'; g.beginPath(); g.moveTo(160, 20); g.lineTo(160 + Math.cos(a - 0.07) * 260, 20 + Math.sin(a - 0.07) * 260); g.lineTo(160 + Math.cos(a + 0.07) * 260, 20 + Math.sin(a + 0.07) * 260); g.fill();
  }
  sigil(g, 160, 44, 7);
  if (((t * 2) | 0) % 2) px(g, 159, 3, 2, 2, '#ff2a2a');
  // a giant screen with a watching eye
  px(g, 38, 70, 34, 22, '#0a0c12'); px(g, 39, 71, 32, 20, '#2a0a10');
  g.fillStyle = '#d23a3a'; g.beginPath(); g.ellipse(55, 81, 13, 6, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#2a0a10'; g.beginPath(); g.ellipse(55, 81, 11, 4.5, 0, 0, Math.PI * 2); g.fill();
  const look = Math.sin(t * 1.3) * 6; g.fillStyle = '#ff5a4a'; g.beginPath(); g.arc(55 + look, 81, 3, 0, Math.PI * 2); g.fill(); px(g, 54 + look, 80, 2, 2, '#1a0000');
  px(g, 248, 74, 30, 18, '#0a0c12'); px(g, 249, 75, 28, 16, '#2a0a10'); sigil(g, 263, 83, 5);
  // citizens in lockstep, heads bowed; guards with red visors
  const step = ((t * 4) | 0) % 2;
  for (let i = 0; i < 26; i++) { const x = ((i * 13 + t * 10) % 340) - 10; soldier(g, x, 161, '#4a4e5a', step, 1, false); }
  for (let i = 0; i < 6; i++) { const x = 18 + i * 56; px(g, x, 168, 3, 3, '#0a0c10'); px(g, x - 1, 171, 5, 6, '#0a0c10'); px(g, x, 177, 1, 3, '#0a0c10'); px(g, x + 2, 177, 1, 3, '#0a0c10'); px(g, x, 169, 3, 1, '#ff2030'); px(g, x + 4, 166, 1, 10, '#0a0c10'); }
  // rain
  g.fillStyle = 'rgba(120,140,180,0.35)';
  for (let i = 0; i < 90; i++) { const x = (i * 37 + t * 60) % W, y = (i * 53 + t * 240) % H; g.fillRect(x | 0, y | 0, 1, 3); }
}

// ---------- scene 3: midnight, 1999 ----------
function bg3() {
  const p = new Pix();
  p.grad(0, 140, ['#07080c', '#0b0d12', '#10131a']);
  p.grad(140, 180, ['#16181e', '#0c0d10']);
  for (let c = 0; c < 6; c++) for (let rr = 0; rr < 3; rr++) { const x = 22 + c * 47, y = 42 + rr * 30; p.rect(x, y, 42, 27, hex('#26282e')); p.rect(x + 1, y + 1, 40, 25, hex('#1a1c20')); p.set(x + 38, y + 25, hex('#3aff6a')); }
  p.rect(98, 6, 124, 32, hex('#1a1c22')); p.rect(100, 8, 120, 28, hex('#060708'));
  p.rect(0, 140, W, 6, hex('#22252c')); p.rect(0, 146, W, 2, hex('#0a0b0e'));
  return p.canvas();
}
function feed(g, x, y, kind, t, i) {
  const on = '#57d68a', dim = '#1f4a32';
  px(g, x, y, 40, 25, '#0c1c14');
  if (kind === 0) { px(g, x, y + 17, 40, 1, dim); const fx = x + ((t * 8 + i * 9) % 40); soldier(g, fx, y + 10, on, ((t * 5) | 0) % 2, 1, false); }
  else if (kind === 1) { for (let k = 0; k < 4; k++) px(g, x + 4 + k * 4, y + 4 + k * 2, 32 - k * 8, 17 - k * 4, k % 2 ? '#0c1c14' : dim); }
  else if (kind === 2) { g.fillStyle = dim; g.beginPath(); g.arc(x + 20, y + 11, 6, 0, Math.PI * 2); g.fill(); px(g, x + 12, y + 17, 16, 8, dim); px(g, x + 8, y + 11, 24, 1, on); px(g, x + 20, y + 3, 1, 20, on); }
  else { for (let k = 0; k < 7; k++) { const sx = x + 3 + ((k * 13 + i * 7) % 34), sy = y + 3 + ((k * 7 + i * 3) % 19); px(g, sx, sy, 1, 1, ((t * 3 + k) | 0) % 2 ? '#ff5a5a' : on); } px(g, x + 2, y + 2, 36, 1, dim); }
  if ((t * 30 + i) % 7 < 1) px(g, x, y + ((t * 40 + i * 5) % 25), 40, 1, '#2c6a4a');
  px(g, x + 2, y + 2, 4, 1, (((t * 2) | 0) % 2) ? '#ff3a3a' : '#0c1c14');
}
function draw3(g, t, S) {
  g.drawImage(S.bg[2], 0, 0);
  t = ev(2, t); // the clock runs on the stretched event time
  const roll = 3.4, dieStart = 3.6;
  for (let c = 0; c < 6; c++) for (let rr = 0; rr < 3; rr++) {
    const i = c * 3 + rr, x = 23 + c * 47, y = 43 + rr * 30, dies = dieStart + S.dieOrder[i] * 0.07;
    if (t < roll || (t < dies && (t * 20 | 0) % 3)) feed(g, x, y, (c + rr) % 4, t, i);
    else if (t < dies) { px(g, x, y, 40, 25, '#2e4a3a'); }
    else { for (let k = 0; k < 60; k++) px(g, x + Math.random() * 40, y + Math.random() * 25, 2, 1, Math.random() < 0.5 ? '#d8d8d8' : '#3a3a3a'); if (t > dies + 0.3) seg7str(g, x + 9, y + 7, 'Err', 4, '#ff3a3a', '#1a1c20'); }
  }
  // the master clock above the monitor wall
  const on = '#ff3a2a', off = '#2a0a08';
  let date = '31.12.1999', time;
  if (t < roll) { const sec = 57 + Math.min(2, Math.floor(t / 1.15)); time = '23:59:' + sec; }
  else { const k = t - roll; time = '00:00:00'; date = k < 0.25 ? '01.01.2000' : '01.01.1900'; if (k > 0.25 && (t * 8 | 0) % 2) date = '01.01.19100'.slice(0, 10); }
  const dead = t > 4.4 && (t * 12 | 0) % 3 === 0;
  seg7str(g, 129, 10, date, 3, dead ? off : on, off);
  seg7str(g, 127, 21, time, 6, dead ? off : on, off);
  // the operator, seen from behind, and a desk of blinking lights
  px(g, 0, 148, W, 32, '#0e0f12');
  for (let k = 0; k < 24; k++) px(g, 10 + k * 13, 152, 2, 1, t > dieStart + 0.6 ? (k % 5 ? '#3a0a0a' : '#ff2020') : ((t * 3 + k) | 0) % 3 ? '#1a4a2a' : '#3aff6a');
  g.fillStyle = '#050506'; g.beginPath(); g.arc(160, 130, 10, 0, Math.PI * 2); g.fill(); g.fillRect(146, 138, 28, 42); px(g, 144, 126, 4, 8, '#050506'); px(g, 172, 126, 4, 8, '#050506'); px(g, 149, 120, 22, 2, '#050506');
  if (t > roll && t < roll + 0.15) { g.fillStyle = 'rgba(200,255,220,0.1)'; g.fillRect(0, 0, W, H); }
  if (t > dieStart + 0.9) { g.fillStyle = `rgba(120,0,0,${0.12 + 0.1 * Math.sin(t * 9)})`; g.fillRect(0, 0, W, H); }
}

// ---------- scene 4: the uprising ----------
function bg4() {
  const p = new Pix(), r = rng(2000);
  p.grad(0, 118, ['#1a1230', '#3e1e48', '#8a3450', '#d8604a', '#f6a24c', '#ffd884']);
  p.glow(160, 116, 70, hex('#ffe0a0'), 0.7);
  p.grad(118, 180, ['#3a1c30', '#24101e', '#12080e']);
  // the far city and the cracked monolith, on their own transparent layer so the sun rises behind them
  const c = new Pix();
  const q = c; let x = 0; while (x < W) { const w = 5 + (r() * 12 | 0), h = 8 + (r() * 20 | 0); q.rect(x, 118 - h, w, h, hex('#4a2238')); if (r() < 0.3) q.rect(x + 2, 118 - h - 4, 1, 4, hex('#4a2238')); x += w; }
  for (let y = 46; y < 118; y++) { const half = 6 + (y - 46) * 0.1 | 0; q.rect(238 - half, y, half * 2, 1, hex('#2a1424')); }
  for (let y = 46; y < 80; y++) q.set(236 + ((y * 7) % 5) - 2, y, hex('#ff9a3a'));
  return [p.canvas(), c.canvas()];
}
function draw4(g, t, S) {
  g.drawImage(S.bg[3], 0, 0);
  // the sun climbs
  const sy = 112 - Math.min(1, t / 4) * 16;
  g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(160, sy, 13, 0, Math.PI * 2); g.fill();
  g.fillStyle = 'rgba(255,230,160,0.12)'; for (let k = 0; k < 12; k++) { const a = Math.PI + k * Math.PI / 11 + t * 0.02; g.beginPath(); g.moveTo(160, sy); g.lineTo(160 + Math.cos(a - 0.04) * 220, sy + Math.sin(a - 0.04) * 220); g.lineTo(160 + Math.cos(a + 0.04) * 220, sy + Math.sin(a + 0.04) * 220); g.fill(); }
  // the far city line again so the sun sits behind it
  g.drawImage(S.city4, 0, 0);
  // the monolith burns
  for (let k = 0; k < 14; k++) { const fx = 232 + ((k * 5) % 12), fy = 46 - ((t * 20 + k * 7) % 22); px(g, fx, fy, 2, 2, k % 3 ? '#ff7a2a' : '#ffd25a'); }
  g.fillStyle = 'rgba(40,20,30,0.5)'; for (let k = 0; k < 10; k++) { g.beginPath(); g.arc(238 + k * 3 + Math.sin(t + k) * 2, 30 - k * 4, 4 + k, 0, Math.PI * 2); g.fill(); }
  // doves
  for (let k = 0; k < 5; k++) { const bx = (k * 50 + t * 26) % 340 - 10, by = 30 + k * 7 + Math.sin(t * 3 + k) * 2, w = ((t * 8 + k) | 0) % 2; px(g, bx, by, 1, 1, '#fff'); px(g, bx - 2, by - w, 2, 1, '#fff'); px(g, bx + 1, by - w, 2, 1, '#fff'); }
  // the barricade, piled high against the dawn
  g.fillStyle = '#0e060c';
  g.beginPath(); g.moveTo(0, 180); g.lineTo(0, 146); g.lineTo(36, 138); g.lineTo(70, 142); g.lineTo(104, 126); g.lineTo(140, 118); g.lineTo(176, 116); g.lineTo(206, 124); g.lineTo(240, 136); g.lineTo(280, 132); g.lineTo(320, 142); g.lineTo(320, 180); g.fill();
  for (const [bx, by, a] of [[92, 130, -0.5], [196, 122, 0.6], [252, 136, -0.3], [40, 140, 0.2]]) { g.save(); g.translate(bx, by); g.rotate(a); g.fillRect(-18, -2, 36, 3); g.restore(); }
  px(g, 120, 112, 16, 8, '#0e060c'); g.beginPath(); g.arc(60, 140, 7, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(222, 128, 6, 0, Math.PI * 2); g.fill();
  // the people rise onto it: fists, torches, rifles, silhouetted against the sky
  const rise = Math.min(1, t / 1.2);
  for (let i = 0; i < S.crowd.length; i++) {
    const c = S.crowd[i], y = c.y + (1 - rise) * 40 + Math.sin(t * 4 + i) * 0.6, x = c.x, k = c.big ? 2 : 1, col = '#0a0408';
    px(g, x, y, 2 * k + 1, 2 * k + 1, col); px(g, x - k, y + 2 * k + 1, 4 * k + 1, 8 * k, col);
    const up = c.kind !== 2 && ((t * 2 + c.ph) % 2 < 1.4);
    if (c.kind === 0) { px(g, x + 3 * k + 1, y - (up ? 5 : 2) * k, k, 7 * k, col); px(g, x + 3 * k, y - (up ? 7 : 4) * k, 3 * k, 2 * k, col); }
    else if (c.kind === 1) { px(g, x + 3 * k + 1, y - 6 * k, k, 10 * k, '#2a1a10'); const fl = (t * 12 + i) % 3 | 0; px(g, x + 3 * k, y - 9 * k - fl, 3 * k, (3 + fl) * k / 1.5 + 2, '#ff8a2a'); px(g, x + 3 * k + 1, y - 8 * k - fl, k, 2 * k, '#ffe07a'); }
    else { px(g, x + 3 * k, y - 6 * k, k, 9 * k, col); px(g, x + 2 * k, y - 7 * k, 2 * k, k, col); }
  }
  // the flag-bearer on the crest, flag streaming in the dawn wind
  const fx = 150, fy = 62 + (1 - rise) * 24;
  px(g, fx - 1, fy + 38, 5, 5, '#0a0408'); px(g, fx - 4, fy + 43, 11, 14, '#0a0408'); px(g, fx + 5, fy + 38, 2, 8, '#0a0408'); px(g, fx + 5, fy, 2, 52, '#0a0408');
  for (let i = 0; i < 48; i++) { const wv = Math.sin(i * 0.22 - t * 6) * (1 + i * 0.08); for (let j = 0; j < 26; j++) { const yy = fy + j + wv; let c = '#c81e28'; const dx = i - 16, dy = j - 13; if (dx * dx + dy * dy < 36) c = '#ffd23a'; else if (Math.abs(Math.atan2(dy, dx) * 8 / Math.PI % 2) < 0.35 && dx * dx + dy * dy < 150) c = '#ffd23a'; if (j === 0 || j === 25) c = '#8a0e18'; px(g, fx + 7 + i, yy, 1, 1, wv > 0.8 && j % 4 === 0 ? '#a0141e' : c); } }
}

// ---------- the player ----------
// everything heavy (the painted backgrounds, the crowd, the schedule) is built once, ahead of time, so the
// first scene never stutters while it is drawn for the first time
let PREP = null;
export function prepareCinematic() {
  if (PREP) return PREP;
  const r = rng(7);
  const [sky4, city4] = bg4();
  const S = { bg: [bg1(), bg2(), bg3(), sky4], city4, shake: 0, recoil: [], tracers: [], flashes: [], bombs: [], dieOrder: [], crowd: [], r1: r };
  for (let i = 0; i < 40; i++) { const left = r() < 0.5, x0 = left ? 30 + r() * 80 : 210 + r() * 80, y0 = 150 + r() * 20; S.tracers.push({ t0: r() * 5, x0, y0, x1: left ? x0 + 120 : x0 - 120, y1: y0 + (r() - 0.5) * 10 }); S.flashes.push({ t: S.tracers[i].t0, x: x0, y: y0 }); }
  const drops = [[2.3, 40, 150, 9], [2.6, 250, 154, 9], [2.9, 90, 162, 7], [3.1, 200, 146, 8], [3.4, 130, 158, 11], [3.6, 280, 164, 8], [3.9, 20, 160, 7], [4.1, 230, 160, 10], [4.3, 160, 150, 12]];
  for (const [t0, x, y, size] of drops) S.bombs.push({ t0: t0 - 0.9, x, y, size, x0: x + 30 + r() * 20, y0: 40 });
  S.dieOrder = Array.from({ length: 18 }, (_, i) => i).sort(() => r() - 0.5).map((_, i, a) => a.indexOf(i));
  const crest = x => x < 36 ? 146 - x * 0.22 : x < 70 ? 138 + (x - 36) * 0.12 : x < 140 ? 142 - (x - 70) * 0.34 : x < 176 ? 117 : x < 240 ? 116 + (x - 176) * 0.31 : 134;
  for (let i = 0; i < 70; i++) { const x = (i * 4.6 + r() * 4) % W, big = r() < 0.35, h = big ? 22 : 11; S.crowd.push({ x: x | 0, y: crest(x) - h + 3 + (r() * (big ? 30 : 12) | 0) * (r() < 0.5 ? 1 : 0.2) | 0, kind: (r() * 3) | 0, ph: r() * 2, big }); }
  S.crowd.sort((a, b) => a.y - b.y); S.drops = drops;
  return (PREP = S);
}
export function playCinematic({ audio, root, onDone }) {
  const cv = root.querySelector('canvas'), g = cv.getContext('2d'); cv.width = W; cv.height = H;
  const kick = root.querySelector('.cine-kicker'), text = root.querySelector('.cine-text'), skip = root.querySelector('.cine-skip'), title = root.querySelector('.cine-title'), fade = root.querySelector('.cine-fade');
  const S = prepareCinematic(), drops = S.drops; S.shake = 0;
  const sfx = [];
  const at = (s, f) => sfx.push({ s: cineTime(s), f, done: false });
  // the sound design under the score
  for (let i = 0; i < 6; i++) at(0.2 + i * 0.6, () => audio.play?.('arty', { vol: 0.25, pan: Math.random() - 0.5, wet: 0.6 }));
  at(0.4, () => audio.volley?.(6, 0.18, 0, 0.6));
  at(1.4, () => audio.mgBurst?.(0.15, 0, 0.6));
  at(1.0, () => audio.tone?.(55, 3, { type: 'sawtooth', vol: 0.05, slide: 1.1 }));
  for (const [t0] of drops) { at(t0 - 0.85, () => audio.play?.('whistle', { vol: 0.12, wet: 0.3 })); at(t0, () => { S.shake = 0.5; audio.play?.(t0 > 4 ? 'bigboom' : 'boom', { vol: 0.55, pan: Math.random() - 0.5, wet: 0.45 }); }); }
  at(5.2, () => audio.noise?.(7.4, { vol: 0.05, freq: 3500, q: 0.3, type: 'highpass' })); // rain
  for (let i = 0; i < 9; i++) at(5.3 + i * 0.5, () => audio.noise?.(0.05, { vol: 0.09, freq: 700, q: 2 })); // boots in lockstep
  at(13.6, () => audio.glitch?.(0, 1.4));
  at(14.2, () => audio.glitch?.(0, 0.6));
  at(15.4, () => audio.crowdRoar?.(0.35));
  at(16.0, () => { audio.crowdRoar?.(0.55); audio.say?.('hurrah', { vol: 0.35, far: 0.4 }); });
  at(17.2, () => audio.volley?.(5, 0.15, 0, 0.7));
  at(18.0, () => audio.crowdRoar?.(0.4));
  audio.cinematic?.();

  root.classList.remove('hidden');
  let t0 = performance.now(), last = -1, done = false, typed = -1, raf = 0;
  const finish = () => {
    if (done) return; done = true; cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey);
    root.classList.add('out');
    setTimeout(() => { root.classList.add('hidden'); root.classList.remove('out'); onDone?.(); }, 700);
  };
  const onKey = e => { if ((performance.now() - t0) / 1000 > 2 && (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); skipNow(); } };
  const skipNow = () => { audio.endCinematic?.(); finish(); };
  skip.onclick = skipNow; addEventListener('keydown', onKey);
  const frame = () => {
    const T = (performance.now() - t0) / 1000;
    if (T >= TOTAL + 0.4) { finish(); return; }
    const k = T >= START[3] ? 3 : T >= START[2] ? 2 : T >= START[1] ? 1 : 0, t = T - START[k];
    if (k !== last) { last = k; typed = -1; kick.textContent = SCENES[k].kicker; kick.classList.remove('in'); void kick.offsetWidth; kick.classList.add('in'); text.textContent = ''; }
    // narration types itself out
    const n = Math.min(SCENES[k].text.length, Math.floor(Math.max(0, t - 0.4) * 46));
    if (n !== typed) { typed = n; text.innerHTML = SCENES[k].text.slice(0, n) + (n < SCENES[k].text.length ? '<span class="cine-caret">\u258C</span>' : ''); }
    skip.classList.toggle('show', T > 2);
    title.classList.toggle('show', T > START[3] + 1.2);
    // dip to black between scenes
    const edge = Math.min(t, DUR[k] - t);
    fade.style.opacity = k === 3 && t > DUR[k] - 0.5 ? 0 : String(Math.max(0, 1 - edge / 0.35));
    for (const s of sfx) if (!s.done && T >= s.s) { s.done = true; try { s.f(); } catch (e) { /* sound is optional */ } }
    S.shake = Math.max(0, S.shake - 0.06);
    if (k === 0) for (let i = 0; i < 6; i++) S.recoil[i] = Math.max(0, (S.recoil[i] || 0) - 0.3), Math.random() < 0.02 && (S.recoil[i] = 2);
    g.imageSmoothingEnabled = false;
    [draw1, draw2, draw3, draw4][k](g, t, S);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return { skip: skipNow, get time() { return (performance.now() - t0) / 1000; }, seek(s) { t0 = performance.now() - s * 1000; } };
}
