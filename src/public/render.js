// Renderer: tilt camera (flat overview when zoomed out, perspective when zoomed in),
// GPU map via gl.js, and a 2D overlay for towns, tanks, aircraft, ships, explosions and labels.
import { T, fbm } from './world.js';
import { GLMap, HEIGHT_SCALE } from './gl.js';
import * as SIM from './sim.js';
import { WEATHER } from './weather.js';
import { LAT_TOP, DEG } from './map-data.js';
import { installCityArt } from './cityart.js';
// people per troop unit shown on the map (the sim exports it; fall back if an older sim is loaded)
const soldiers = n => n * (SIM.SOLDIERS || 400);

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function anchor(ctx, x, y, r, color) {
  ctx.save(); ctx.strokeStyle = 'rgba(0,0,0,.75)'; ctx.lineCap = 'round';
  for (const [w, c] of [[Math.max(2.5, r * 0.55), 'rgba(0,0,0,.75)'], [Math.max(1.2, r * 0.28), color]]) {
    ctx.strokeStyle = c; ctx.lineWidth = w; ctx.beginPath();
    ctx.moveTo(x, y - r); ctx.lineTo(x, y + r * 0.8);
    ctx.moveTo(x - r * 0.5, y - r * 0.45); ctx.lineTo(x + r * 0.5, y - r * 0.45);
    ctx.moveTo(x - r * 0.8, y + r * 0.15); ctx.quadraticCurveTo(x - r * 0.6, y + r * 0.85, x, y + r * 0.8); ctx.quadraticCurveTo(x + r * 0.6, y + r * 0.85, x + r * 0.8, y + r * 0.15);
    ctx.stroke();
  }
  ctx.restore();
}
const rgb = (c, k = 1) => `rgb(${(c[0] * k) | 0},${(c[1] * k) | 0},${(c[2] * k) | 0})`;
// ---- weather particle helpers (keys come from weather.js WEATHER; unknown keys are matched loosely) ----
const WX_KIND = {};
function wxKind(id) {
  if (WX_KIND[id] !== undefined) return WX_KIND[id];
  const k = String(WEATHER[id]?.key || '').toLowerCase();
  const v = /blizz/.test(k) ? 'blizzard' : /snow|sleet/.test(k) ? 'snow' : /sand|dust/.test(k) ? 'sand' : /fog|mist|smog/.test(k) ? 'fog'
    : /hurric|typhoon|cyclone/.test(k) ? 'hurricane' : /monsoon/.test(k) ? 'monsoon' : /storm|thunder/.test(k) ? 'storm'
    : /rain|drizzle|shower/.test(k) ? 'rain' : /heat|drought/.test(k) ? 'heat' : /ash|fallout|winter/.test(k) ? 'ash' : null;
  return (WX_KIND[id] = v);
}
const WXP = { rain: 0.9, monsoon: 1, storm: 1, hurricane: 1, snow: 0.8, blizzard: 1, sand: 0.7, fog: 0.12, heat: 0.25, ash: 0.8 };
const RAINY = { rain: 1, monsoon: 1, storm: 1, hurricane: 1 };
const TINT = { blizzard: [235, 240, 248, 0.26], snow: [240, 244, 250, 0.07], sand: [196, 146, 78, 0.2], fog: [205, 210, 216, 0.22], storm: [18, 26, 40, 0.24], hurricane: [20, 28, 40, 0.28], monsoon: [28, 44, 56, 0.16], rain: [30, 40, 55, 0.09], heat: [255, 170, 70, 0.07], ash: [90, 88, 86, 0.15] };
export const MAX_TILT = 0.72; // radians at full zoom

export class Renderer {
  constructor(canvas, world) {
    this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.w = world; this.W = world.W; this.H = world.H;
    this.cam = { x: this.W / 2, y: this.H / 2, z: 2, tz: 2, tilt: 0 };
    this.anchor = null; this.target = null;
    this.particles = []; this.floaters = []; this.rings = []; this.fires = [];
    this.units = new Map(); this.planes = []; this.bombers = []; this.ships = new Map();
    this.missiles = []; this.beams = []; this.portWater = new Map(); this.nukes = [];
    this.labels = [];
    this.shake = 0; this.flashA = 0; this.ox = 0; this.oy = 0;
    this.myId = -1; this.hover = -1; this.aimRadius = 0;
    this.glWanted = !!document.createElement('canvas').getContext('webgl2');
    // elevation exactly as the shader samples it (byte texture, bilinear, texel centres)
    this.elevT = new Float32Array(this.W * this.H);
    for (let i = 0; i < this.W * this.H; i++) this.elevT[i] = Math.round(Math.min(255, Math.max(0, world.elev[i] * 230))) / 255;
    // visual terrain state (lags the sim while land sinks / rises) + pristine copies for a new match
    this.visTer = Uint8Array.from(world.terrain); this.vEl = Float32Array.from(world.elev);
    this.ter0 = Uint8Array.from(world.terrain); this.el0 = Float32Array.from(world.elev);
    this.morphs = new Map(); this.touched = new Set();
    this.wxp = []; this.splashes = []; this.bolts = []; this.strikes = []; this.lances = []; this.sinkAnims = [];
    this.wthr = null; this.winter = 0; this._hit = new Map(); this._tint = [0, 0, 0, 0]; this.wind = [1, 0];
    // Round 7: perf caches, air defense
    this.view = { x0: 0, x1: this.W, y0: 0, y1: this.H }; this._fg = new Map(); this._fgSrc = null;
    this._tw = new Map(); this._upName = new Map(); this._ucand = []; this._labT = 0; this._labDirty = false;
    this._wo = 0; // extra world-copy offset used while drawing repeated copies
    this.showAACoverage = false; this.flaks = []; this.wrecks = [];
    this.buildBase();
    this.dist0 = this.oceanDist.slice();
    this.map = document.createElement('canvas'); this.map.width = this.W; this.map.height = this.H;
    this.mctx = this.map.getContext('2d');
    this.img = this.mctx.createImageData(this.W, this.H);
    try {
      const g = document.createElement('canvas'); g.id = 'glmap'; canvas.before(g);
      this.gl = new GLMap(g, world, this.oceanDist, this.base);
    } catch (e) { console.warn('WebGL2 unavailable, using 2D renderer', e); this.gl = null; document.getElementById('glmap')?.remove(); }
    this.resize();
    addEventListener('resize', () => this.resize());
  }

  resize() {
    this.syncView();
    const dpr = Math.min(2, devicePixelRatio || 1);
    this.dpr = dpr;
    this.cv.width = innerWidth * dpr; this.cv.height = innerHeight * dpr;
    this.cv.style.width = innerWidth + 'px'; this.cv.style.height = innerHeight + 'px';
    // the world wraps east-west, so only the height limits zooming out (ultrawide screens see more than one copy)
    this.minZ = innerHeight / this.H;
    if (this.cam.z < this.minZ) this.cam.z = this.cam.tz = this.minZ;
  }

  // window size cached once per frame: reading innerWidth/innerHeight costs ~120ns each and project() runs ~10k times a frame
  syncView() { this.vw = innerWidth; this.vh = innerHeight; this._f = this.vh * 1.15; }

  buildBase() {
    const { W, H } = this, N = W * H, ter = this.w.terrain, el = this.w.elev, reg = this.w.region;
    const dist = new Uint8Array(N).fill(255); const q = [];
    for (let i = 0; i < N; i++) if (ter[i]) { dist[i] = 0; q.push(i); }
    for (let h = 0; h < q.length; h++) {
      const i = q[h], d = dist[i] + 1; if (d > 60) continue; const x = i % W;
      const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W];
      for (const j of nb) if (j >= 0 && j < N && dist[j] > d) { dist[j] = d; q.push(j); }
    }
    this.oceanDist = dist;
    this.base = new Uint8ClampedArray(N * 3);
    for (let i = 0; i < N; i++) this.baseTile(i);
  }
  // base colour of one tile from the *visual* terrain (used at load and when terrain is reshaped)
  baseTile(i) {
    const W = this.W, x = i % W, y = (i / W) | 0, ter = this.visTer, el = this.vEl, reg = this.w.region, dist = this.oceanDist, base = this.base;
    let r, g, b;
    const n = fbm(x / 9, y / 9, 99, 3);
    if (!ter[i]) {
      const d = Math.min(dist[i], 40) / 40, dd = Math.sqrt(d);
      r = 52 - dd * 40 + n * 8; g = 128 - dd * 88 + n * 10; b = 162 - dd * 82 + n * 10;
      if (!this.glWanted) { if (dist[i] === 1) { r += 40; g += 45; b += 35; } else if (dist[i] === 2) { r += 14; g += 18; b += 14; } }
    } else {
      const wv = this.w, nn = fbm(x / 6, y / 6, 55, 3);
      const lat = LAT_TOP - (y + 0.5) * DEG;
      let c0 = [118 + nn * 30, 150 + nn * 18, 84];
      const fo = clamp((wv.forest[i] * 1.5 + (nn - 0.5) * 0.9 - 0.2) * 2.2, 0, 1);
      const de = clamp((wv.desert[i] * 1.6 + (nn - 0.5) * 0.7 - 0.25) * 2.2, 0, 1);
      const tropic = clamp(1 - Math.abs(lat) / 25, 0, 1);
      const forestC = [44 + tropic * 6, 92 + tropic * 20, 50 - tropic * 6];
      const desertC = [226 - nn * 20, 196 - nn * 24, 136 - nn * 20];
      c0 = mix3(c0, forestC, fo); c0 = mix3(c0, desertC, de);
      if (ter[i] === T.FOREST) c0 = mix3(c0, forestC, 0.6);
      if (ter[i] === T.DESERT) c0 = mix3(c0, desertC, 0.6);
      c0 = mix3(c0, [170, 160, 104], clamp((Math.abs(lat) - 38) / 12, 0, 1) * clamp(1 - fo * 2, 0, 1) * 0.35);
      const e = el[i];
      c0 = mix3(c0, [132, 120, 104], clamp((e - 0.5) * 2.2, 0, 1));
      c0 = mix3(c0, [214, 222, 228], wv.cold[i] * 0.9);
      [r, g, b] = c0;
      if (!this.glWanted) {
        const ex = el[i - 1] ?? e, ey = el[i - W] ?? e;
        const sh = clamp(1 + (ex - e) * 1.6 + (ey - e) * 1.6, 0.7, 1.3) * (0.92 + n * 0.16);
        r *= sh; g *= sh; b *= sh;
        if ((x > 0 && ter[i - 1] && reg[i - 1] !== reg[i]) || (y > 0 && ter[i - W] && reg[i - W] !== reg[i])) { r *= 0.82; g *= 0.82; b *= 0.82; }
      }
    }
    base[i * 3] = r; base[i * 3 + 1] = g; base[i * 3 + 2] = b;
  }

  setState(st) { if (st !== this.st && this.touched.size) this.resetTerrain(); this.st = st; this._fresh = true; }

  paintAll() { for (let i = 0; i < this.W * this.H; i++) this.paint(i); if (!this.gl) this.mctx.putImageData(this.img, 0, 0); }
  paintTiles(list) {
    const W = this.W, N = this.W * this.H;
    for (const i of list) { this.paint(i); if (!this.gl) { if (i > 0) this.paint(i - 1); if (i < N - 1) this.paint(i + 1); if (i >= W) this.paint(i - W); if (i < N - W) this.paint(i + W); } }
    this.dirty = true;
  }
  flush() { if (this.dirty && !this.gl) this.mctx.putImageData(this.img, 0, 0); this.dirty = false; }

  paint(i) {
    const st = this.st, o = st.owner[i];
    if (this.gl) { this.gl.setTile(i, o, st.scorched.has(i), st.rad.has(i)); return; }
    const d = this.img.data, k = i * 4, b = this.base;
    let r = b[i * 3], g = b[i * 3 + 1], bl = b[i * 3 + 2];
    if (o >= 0 && st.players[o]) {
      const c = st.players[o].color; const W = this.W, x = i % W, ow = st.owner;
      const border = (x > 0 && ow[i - 1] !== o && this.w.terrain[i - 1]) || (x < W - 1 && ow[i + 1] !== o && this.w.terrain[i + 1]) ||
        (i >= W && ow[i - W] !== o && this.w.terrain[i - W]) || (ow[i + W] !== undefined && ow[i + W] !== o && this.w.terrain[i + W]);
      if (border) { r = c[0] * 0.55; g = c[1] * 0.55; bl = c[2] * 0.55; }
      else { const a = o === this.myId ? 0.62 : 0.5; r = r * (1 - a) + c[0] * a; g = g * (1 - a) + c[1] * a; bl = bl * (1 - a) + c[2] * a; }
    }
    if (st.scorched.has(i)) { r = r * 0.35 + 70; g = g * 0.3 + 25; bl = bl * 0.3 + 10; }
    if (st.rad.has(i)) { r = 50; g = 60; bl = 40; }
    d[k] = r; d[k + 1] = g; d[k + 2] = bl; d[k + 3] = 255;
  }

  // ------------- 3D relief -------------
  get lift() { return this.gl ? sstep(0.05, MAX_TILT, this.cam.tilt) : 0; }
  groundH(x, y) {
    const L = this._lift ?? this.lift; if (L <= 0.002) return 0;
    const W = this.W, xw = x - 0.5 - Math.floor((x - 0.5) / W) * W, fy = clamp(y - 0.5, 0, this.H - 1.001);
    const ix = xw | 0, iy = fy | 0, u = xw - ix, v = fy - iy, E = this.elevT, r0 = iy * W, ix1 = ix + 1 >= W ? 0 : ix + 1;
    const e = (E[r0 + ix] * (1 - u) + E[r0 + ix1] * u) * (1 - v) + (E[r0 + W + ix] * (1 - u) + E[r0 + W + ix1] * u) * v;
    return L * HEIGHT_SCALE * Math.pow(Math.max(0, e - 0.32) / 0.68, 1.6);
  }

  // ------------- camera with tilt -------------
  get f() { return this._f; }
  tiltFor(z) { return this.gl ? MAX_TILT * sstep(3.2, 11, z) : 0; }
  basis() {
    const c = this.cam, th = c.tilt, f = this.f, D = f / c.z;
    const s = Math.sin(th), co = Math.cos(th);
    return { s, co, f, D, Cx: c.x, Cy: c.y + D * s, Cz: D * co };
  }
  // world (x, y, height) -> [screenX, screenY, pixelsPerTile]
  project(X, Y, h = 0, B = this._b) {
    let dx = X - B.Cx; dx -= this.W * Math.round(dx / this.W); dx += this._wo;
    const dy = Y - B.Cy, dz = h + this.groundH(X, Y) - B.Cz;
    const yc = -B.co * dy + B.s * dz, zc = -B.s * dy - B.co * dz;
    if (zc <= 0.01) return null;
    const k = B.f / zc;
    return [this.vw / 2 + dx * k + this.ox, this.vh / 2 - yc * k + this.oy, k];
  }
  unproject(sx, sy, B = this.basis()) {
    const u = sx - this.vw / 2, v = sy - this.vh / 2;
    const dx = u, dy = -B.s * B.f + B.co * v, dz = -B.co * B.f - B.s * v;
    const t = B.Cz / Math.max(1e-3, -dz);
    return [B.Cx + dx * t, B.Cy + dy * t];
  }
  // pick through the heightfield so clicks land on the mountain face you see
  pick(sx, sy) {
    const B = this.basis(), L = this.lift;
    if (L <= 0.002) return this.unproject(sx, sy, B);
    const u = sx - this.vw / 2, v = sy - this.vh / 2;
    const dx = u, dy = -B.s * B.f + B.co * v, dz = -B.co * B.f - B.s * v;
    const tB = B.Cz / Math.max(1e-3, -dz), tA = Math.max(0, (B.Cz - L * (HEIGHT_SCALE + 0.4)) / Math.max(1e-3, -dz));
    let pt = tA, t = tA; const step = (tB - tA) / 48;
    for (let k = 0; k <= 48; k++, t += step) {
      if (B.Cz + dz * t <= this.groundH(B.Cx + dx * t, B.Cy + dy * t)) {
        for (let j = 0; j < 6; j++) { const m = (pt + t) / 2; if (B.Cz + dz * m <= this.groundH(B.Cx + dx * m, B.Cy + dy * m)) t = m; else pt = m; }
        return [B.Cx + dx * t, B.Cy + dy * t];
      }
      pt = t;
    }
    return [B.Cx + dx * tB, B.Cy + dy * tB];
  }
  screenToTile(sx, sy) {
    const [wx, wy] = this.pick(sx, sy);
    const y = Math.floor(wy); let x = Math.floor(wx) % this.W; if (x < 0) x += this.W;
    if (y < 0 || y >= this.H) return -1;
    return y * this.W + x;
  }
  tileToScreen(i) { const p = this.project(i % this.W + 0.5, ((i / this.W) | 0) + 0.5, 0, this.basis()); return p ? [p[0], p[1]] : [-1e4, -1e4]; }
  zoomAt(sx, sy, f) {
    const c = this.cam;
    c.tz = clamp(c.tz * f, this.minZ, 42);
    this.anchor = { sx, sy, w: this.unproject(sx, sy) };
    this.target = null;
  }
  pan(dx, dy, sx = this.vw / 2, sy = this.vh / 2) {
    const B = this.basis();
    const a = this.unproject(sx - dx, sy - dy, B), b = this.unproject(sx, sy, B);
    this.cam.x += a[0] - b[0]; this.cam.y += a[1] - b[1];
    this.clampCam(); this.target = null; if (this.anchor) this.anchor.w = this.unproject(this.anchor.sx, this.anchor.sy);
  }
  clampCam() {
    const c = this.cam, hw = this.vw / 2 / c.z, hh = this.vh / 2 / c.z;
    // east-west wraps forever (Victoria 3 style): keep cam.x in [0, W) and shift anything in world coords with it
    if (c.x < 0 || c.x >= this.W) {
      const sh = Math.floor(c.x / this.W) * this.W; c.x -= sh;
      if (this.anchor) this.anchor.w[0] -= sh; if (this.target) this.target.x -= sh;
    }
    c.y = hh * 2 >= this.H ? this.H / 2 : clamp(c.y, hh * (1 - c.tilt * 0.6), this.H - hh);
  }
  flyTo(i, z) { this.target = { x: this.nearX(i % this.W + 0.5, this.cam.x), y: ((i / this.W) | 0) + 0.5, z: z ?? Math.max(this.cam.z, 6) }; this.anchor = null; }
  get detail() { return sstep(2.6, 5, this.cam.z); }
  // world-space rectangle that covers the screen (plus a margin), so loops can skip off-screen things before project()
  computeView(B) {
    const m = 70, W = this.vw, H = this.vh; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const sx of [-m, W / 2, W + m]) for (const sy of [-m, H + m]) {
      const [x, y] = this.unproject(sx, sy, B);
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    const L = this._lift || 0, pad = 1.5 + L * 3;
    const v = this.view; v.x0 = x0 - pad; v.x1 = x1 + pad; v.y0 = y0 - pad; v.y1 = y1 + pad + L * HEIGHT_SCALE * 1.6;
  }
  // wrap helpers: shortest east-west offset, and x moved to the world copy nearest ref
  wrapDX(dx) { return dx - this.W * Math.round(dx / this.W); }
  nearX(x, ref) { return ref + this.wrapDX(x - ref); }
  vx(x) { return this.cam.x + this.wrapDX(x - this.cam.x) + this._wo; }
  inView(x, y) { const v = this.view; x = this.vx(x); return x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1; }
  // objects high in the air show up on screen above ground points that are below the bottom edge
  inViewH(x, y, h) { const v = this.view; x = this.vx(x); return x >= v.x0 && x <= v.x1 && y >= v.y0 && y <= v.y1 + h * (this._lift || 0) * 1.3; }
  boxInView(x0, y0, x1, y1) { const v = this.view, sh = this.vx((x0 + x1) / 2) - (x0 + x1) / 2; x0 += sh; x1 += sh; return x1 >= v.x0 && x0 <= v.x1 && y1 >= v.y0 && y0 <= v.y1; }
  textW(ctx, str) { let w = this._tw.get(str); if (w === undefined) { if (this._tw.size > 600) this._tw.clear(); w = ctx.measureText(str).width; this._tw.set(str, w); } return w; }
  // soft orange glow sprite for contested front sections (replaces a radial gradient per section per frame)
  glowSprite() {
    if (this._glow) return this._glow;
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,150,60,1)'); gr.addColorStop(1, 'rgba(255,80,30,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return (this._glow = c);
  }
  // per-front geometry: rebuilt only when the sim sends new fronts (10 Hz), not every frame
  frontGeo() {
    const fr = this.st?.fronts; if (fr === this._fgSrc) return this._fg;
    this._fgSrc = fr; const out = new Map();
    for (const f of fr || []) {
      const [fid, , , , , , anchA, anchB] = f; if (!anchA?.length || !anchB?.length) continue;
      const W = this.W, near = (from, to) => from.map(i => { const x = i % W, y = (i / W) | 0; let best = to[0], bd = 1e9; for (const j of to) { const d = (j % W - x) ** 2 + (((j / W) | 0) - y) ** 2; if (d < bd) { bd = d; best = j; } } return best; });
      const nA = near(anchA, anchB), nB = near(anchB, anchA);
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      for (const i of anchA.concat(anchB)) { const x = i % W, y = (i / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      out.set(fid, { pairs: anchA.map((i, k) => [i, nA[k]]), nA, nB, box: [x0 - 3, y0 - 3, x1 + 4, y1 + 4] });
    }
    return (this._fg = out);
  }

  // ------------- effects -------------
  wxy(i) { return [i % this.W + 0.5, ((i / this.W) | 0) + 0.5]; }
  // cosmetic particles are only spawned near the view (10-tile margin so panning in mid-effect still shows smoke)
  nearView(x, y, m = 10) { const v = this.view; if (v) x = this.vx(x); return !v || (x >= v.x0 - m && x <= v.x1 + m && y >= v.y0 - m && y <= v.y1 + m); }
  burst(i, color, n = 12, speed = 1) {
    const [x, y] = this.wxy(i); if (!this.nearView(x, y)) return;
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, s = (0.2 + Math.random() * 1.2) * speed; this.particles.push({ x, y, h: 0.2, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: Math.random() * s, life: 1, decay: 1.2, color, size: 0.25 + Math.random() * 0.4, kind: 'spark' }); }
  }
  smoke(x, y, h, n = 1, dark = 0.3, size = 0.6, rise = 0.6, life = 1) {
    if (!this.nearView(x, y)) return;
    for (let k = 0; k < n; k++) this.particles.push({ x: x + (Math.random() - 0.5) * 0.6, y: y + (Math.random() - 0.5) * 0.6, h, vx: (Math.random() - 0.5) * 0.15, vy: (Math.random() - 0.5) * 0.15 - 0.05, vh: rise * (0.6 + Math.random() * 0.6), life, decay: 0.35 / life, color: dark, size: size * (0.7 + Math.random() * 0.6), kind: 'smoke' });
  }
  explosion(x, y, scale = 1) {
    if (!this.nearView(x, y)) return;
    for (let k = 0; k < 14 * scale; k++) { const a = Math.random() * 6.283, s = Math.random() * 1.6 * scale; this.particles.push({ x, y, h: 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: 0.5 + Math.random() * 2 * scale, life: 1, decay: 1.6, color: Math.random() < 0.5 ? '#ffd27a' : '#ff6b2d', size: 0.2 + Math.random() * 0.35 * scale, kind: 'spark' }); }
    this.particles.push({ x, y, h: 0.3, vx: 0, vy: 0, vh: 0, life: 1, decay: 3, color: '#ffb347', size: 1.2 * scale, kind: 'flash' });
    this.smoke(x, y, 0.4, Math.ceil(3 * scale), 0.25, 0.8 * scale, 0.8);
  }
  float(i, text, color = '#ffd84a', big = false) { const [x, y] = this.wxy(i); this.floaters.push({ x, y, text, color, life: 1, big }); }
  ring(i, color, max = 20, speed = 3) {
    const [x, y] = this.wxy(i); if (!this.boxInView(x - max, y - max, x + max, y + max)) return; // off-screen events don't need a ring
    this.rings.push({ x, y, r: 0, max, color, life: 1, speed }); if (this.rings.length > 80) this.rings.shift();
  }
  flash(a = 1) { this.flashA = Math.max(this.flashA, a); }

  bomber(owner, fromTile, toTile, ms, onArrive) {
    const [x1, y1] = this.wxy(toTile);
    let [x0, y0] = fromTile >= 0 ? this.wxy(fromTile) : [x1 - 60, y1 + 40]; x0 = this.nearX(x0, x1);
    this.bombers.push({ owner, x0, y0, x1, y1, x: x0, y: y0, ang: Math.atan2(y1 - y0, x1 - x0), t: 0, dur: ms / 1000, onArrive, done: false });
    for (const side of [-1, 1]) this.planes.push({ owner, x: x0, y: y0, tx: x1 + side * 3, ty: y1 + side * 3, h: 6, t: 0, back: false, hx: x0, hy: y0, spd: Math.hypot(x1 - x0, y1 - y0) / (ms / 1000) * 1.02, escort: true });
  }
  // ICBM: climbs high on a parabola with a smoke trail, lands after ms
  missile(owner, fromTile, toTile, ms) {
    const [x1, y1] = this.wxy(toTile);
    let [x0, y0] = fromTile >= 0 ? this.wxy(fromTile) : [x1 - 60, y1 + 40]; x0 = this.nearX(x0, x1);
    const peak = clamp(Math.hypot(x1 - x0, y1 - y0) * 0.35, 12, 25);
    this.missiles.push({ owner, x0, y0, x1, y1, x: x0, y: y0, h: 0, peak, t: 0, dur: Math.max(0.3, ms / 1000), ang: Math.atan2(y1 - y0, x1 - x0) });
  }
  // a nuclear ICBM: a tall ballistic arc the whole world can watch, with its target marked on the ground
  icbm(owner, fromTile, toTile, ms, threat) {
    const [x1, y1] = this.wxy(toTile);
    let [x0, y0] = fromTile >= 0 ? this.wxy(fromTile) : [x1 - 60, y1 + 40]; x0 = this.nearX(x0, x1);
    const peak = clamp(Math.hypot(x1 - x0, y1 - y0) * 0.22, 14, 70);
    this.missiles.push({ owner, x0, y0, x1, y1, x: x0, y: y0, h: 0, peak, t: 0, dur: Math.max(0.3, ms / 1000), ang: Math.atan2(y1 - y0, x1 - x0), nuke: true, threat: !!threat });
  }
  // missile defense: interceptors streak up from the defender's land toward the warhead; a hit is a bright airburst
  abmFx(defTiles, toTile, hit, shots) {
    const [tx, ty] = this.wxy(toTile);
    const m = this.missiles.find(q => q.nuke && !q.done && Math.abs(q.x1 - this.nearX(tx, q.x1)) < 0.6 && Math.abs(q.y1 - ty) < 0.6);
    const hx = m ? m.x : tx, hy = m ? m.y : ty, hh = m ? m.h : 20;
    for (let k = 0; k < shots; k++) {
      const src = defTiles.length ? defTiles[k % defTiles.length] : toTile; let [x0, y0] = this.wxy(src); x0 = this.nearX(x0, hx);
      this.missiles.push({ owner: -2, x0, y0, x1: hx, y1: hy, x: x0, y: y0, h: 0, peak: hh * 0.6, t: 0, dur: 0.7 + k * 0.15, ang: Math.atan2(hy - y0, hx - x0), abm: true, hEnd: hh });
    }
    if (hit && m) {
      setTimeout(() => {
        m.done = true; this.flash(0.25);
        for (let k = 0; k < 40; k++) { const a = Math.random() * 6.283, sp = Math.random() * 2; this.particles.push({ x: m.x, y: m.y, h: m.h, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: (Math.random() - 0.3) * 2, life: 1, decay: 0.9, color: Math.random() < 0.5 ? '#ffffff' : '#9fd3ff', size: 0.3 + Math.random() * 0.4, kind: 'spark' }); }
        this.smoke(m.x, m.y, m.h, 6, 0.2, 0.9, 0.8, 2);
      }, 800);
    }
  }
  // a transport hit at sea: water column, white splash ring, oily smoke
  sinkFx(i) {
    const [x, y] = this.wxy(i);
    this.explosion(x, y, 0.9);
    for (let k = 0; k < 26; k++) { const a = Math.random() * 6.283, s = Math.random() * 0.8; this.particles.push({ x, y, h: 0.1, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: 1.5 + Math.random() * 2.5, life: 1, decay: 1.3, color: Math.random() < 0.7 ? '#eaf6ff' : '#9fd3ff', size: 0.2 + Math.random() * 0.3, kind: 'spark' }); }
    this.rings.push({ x, y, r: 0, max: 4, color: '#ffffff', life: 1, speed: 3, width: 2.5 });
    this.rings.push({ x, y, r: 0, max: 2.2, color: '#bfe6ff', life: 1, speed: 2 });
    this.smoke(x, y, 0.3, 5, 0.12, 0.9, 0.7, 1.6);
  }
  // orbital laser: a blinding beam from the top of the screen down to the ground, then the blast
  orbitalFx(i, r = 6) {
    const [x, y] = this.wxy(i);
    this.beams.push({ x, y, r, t: 0, dur: 1.1 });
    this.flash(0.7); this.shake = Math.max(this.shake, 22);
    this.rings.push({ x, y, r: 0, max: r * 1.6, color: '#bff8ff', life: 1, speed: 2.6, width: 3 });
    this.rings.push({ x, y, r: 0, max: r, color: '#ffffff', life: 1, speed: 4, width: 5 });
    for (let k = 0; k < 9; k++) { const a = Math.random() * 6.283, d = Math.random() * r; setTimeout(() => this.explosion(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.1), 120 + k * 70); }
    const now = performance.now();
    for (let k = 0; k < 14; k++) { const a = Math.random() * 6.283, d = Math.random() * r; this.fires.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, until: now + 5000 + Math.random() * 5000 }); }
  }
  // ------------- world events -------------
  // tinted smoke-like puff (colored haze, spray, spores)
  puff(x, y, h, tint, size = 0.7, vx = 0, vy = 0, vh = 0.3, decay = 0.5, alpha = 0.55) {
    if (!this.nearView(x, y, 16)) return;
    this.particles.push({ x, y, h, vx, vy, vh, life: 1, decay, color: 0.5, tint, size, alpha, kind: 'smoke' });
  }
  seaDir(x, y) {
    // direction from the tile toward the nearest open water (for waves rolling in)
    let best = null, bd = 1e9;
    for (let r = 2; r <= 12 && !best; r += 2) for (let k = 0; k < 24; k++) {
      const a = k / 24 * 6.283, xx = Math.round(x + Math.cos(a) * r), yy = Math.round(y + Math.sin(a) * r);
      if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H) continue;
      if (this.w.terrain[yy * this.W + xx] === 0) { const d = r; if (d < bd) { bd = d; best = [Math.cos(a), Math.sin(a)]; } }
    }
    return best || [0, 1];
  }
  disasterFx(kind, i) {
    if (i == null || i < 0) return;
    const [x, y] = this.wxy(i), now = performance.now(), R = Math.random;
    switch (kind) {
      case 'quake': {
        this.shake = Math.max(this.shake, 30);
        for (let k = 0; k < 4; k++) setTimeout(() => { this.shake = Math.max(this.shake, 18 - k * 3); this.rings.push({ x, y, r: 0, max: 6 + k * 2, color: k % 2 ? '#6b4f33' : '#c9a36b', life: 1, speed: 2.5, width: 3 }); }, k * 350);
        for (let k = 0; k < 40; k++) { const a = R() * 6.283, d = R() * 6; const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d; setTimeout(() => this.puff(px, py, 0.1, '#a88a62', 0.9 + R() * 0.8, (R() - 0.5) * 0.4, (R() - 0.5) * 0.4, 0.4 + R() * 0.4, 0.45, 0.5), R() * 1400); }
        for (let k = 0; k < 6; k++) { const a = R() * 6.283, d = R() * 5; setTimeout(() => this.explosion(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.5), 200 + R() * 1200); }
        break;
      }
      case 'tsunami': {
        const [dx, dy] = this.seaDir(x, y), ox = x + dx * 10, oy = y + dy * 10;
        for (let k = 0; k < 5; k++) setTimeout(() => {
          this.rings.push({ x: ox, y: oy, r: 0, max: 14, color: '#e8f6ff', life: 1, speed: 1.2, width: 4 });
          this.rings.push({ x: ox, y: oy, r: 0, max: 12, color: '#3fa7ff', life: 1, speed: 1.0, width: 6 });
        }, k * 380);
        const px = -dy, py = dx;
        for (let k = 0; k < 70; k++) {
          const off = (R() - 0.5) * 14, sx = x + dx * (5 + R() * 3) + px * off, sy = y + dy * (5 + R() * 3) + py * off;
          setTimeout(() => { this.puff(sx, sy, 0.2, R() < 0.6 ? '#eef9ff' : '#8fd0ff', 0.6 + R() * 0.6, -dx * (2 + R() * 2), -dy * (2 + R() * 2), 0.8 + R(), 0.6, 0.7);
            this.particles.push({ x: sx, y: sy, h: 0.3, vx: -dx * 3, vy: -dy * 3, vh: 1.5 + R() * 2, life: 1, decay: 1.2, color: '#ffffff', size: 0.25, kind: 'spark' }); }, R() * 1800);
        }
        this.shake = Math.max(this.shake, 12);
        break;
      }
      case 'wildfire': {
        for (let k = 0; k < 45; k++) { const a = R() * 6.283, d = R() * 6; this.fires.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, until: now + 10000 + R() * 15000 }); }
        for (let k = 0; k < 18; k++) { const a = R() * 6.283, d = R() * 5; this.smoke(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.5, 2, 0.12, 1.4, 0.9, 2); }
        this.rings.push({ x, y, r: 0, max: 7, color: '#ff7a1a', life: 1, speed: 1.5, width: 3 });
        break;
      }
      case 'plague': {
        for (let k = 0; k < 3; k++) setTimeout(() => this.rings.push({ x, y, r: 0, max: 9, color: '#8dff6a', life: 1, speed: 1.1, width: 3 }), k * 700);
        for (let k = 0; k < 60; k++) { const a = R() * 6.283, d = R() * 8; setTimeout(() => this.puff(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.3 + R(), R() < 0.5 ? '#7cff5a' : '#b6f05a', 0.4 + R() * 0.5, (R() - 0.5) * 0.6, (R() - 0.5) * 0.6, 0.15 + R() * 0.3, 0.35, 0.45), R() * 3000); }
        break;
      }
      case 'volcano': {
        this.shake = Math.max(this.shake, 26); this.flash(0.25);
        this.rings.push({ x, y, r: 0, max: 6, color: '#ff4a1a', life: 1, speed: 2, width: 4 });
        for (let k = 0; k < 120; k++) setTimeout(() => { const a = R() * 6.283, sp = R() * 2.2; this.particles.push({ x, y, h: 0.8, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 4 + R() * 6, life: 1, decay: 0.7, color: R() < 0.5 ? '#ff5a1a' : '#ffc04a', size: 0.3 + R() * 0.4, kind: 'spark' }); }, R() * 3000);
        for (let k = 0; k < 50; k++) setTimeout(() => this.particles.push({ x: x + (R() - 0.5), y: y + (R() - 0.5), h: 1 + R(), vx: (R() - 0.5) * 0.3, vy: (R() - 0.5) * 0.3 - 0.1, vh: 2.5 + R() * 2, life: 1, decay: 0.25, color: 0.12, size: 1.2 + R() * 1.2, kind: 'stem', capH: 10 + R() * 4 }), R() * 3500);
        for (let k = 0; k < 25; k++) { const a = R() * 6.283, d = R() * 5; this.fires.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, until: now + 8000 + R() * 10000 }); }
        break;
      }
      case 'flood': {
        for (let k = 0; k < 3; k++) setTimeout(() => this.rings.push({ x, y, r: 0, max: 8 + k * 2, color: '#4a8fd6', life: 1, speed: 1.2, width: 5 }), k * 400);
        for (let k = 0; k < 30; k++) { const a = R() * 6.283, d = R() * 7; setTimeout(() => this.puff(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.05, '#5b8fc4', 0.9 + R() * 0.6, 0, 0, 0.2, 0.4, 0.5), R() * 1500); }
        break;
      }
      case 'hurricane': {
        for (let k = 0; k < 160; k++) {
          const rad = 1 + R() * 11, ang = R() * 6.283;
          this.particles.push({ kind: 'swirl', cx: x, cy: y, rad, ang, w: 2.6 / (0.6 + rad * 0.25), x: x + Math.cos(ang) * rad, y: y + Math.sin(ang) * rad, h: 3 + R() * 3, vx: 0, vy: 0, vh: 0, life: 1, decay: 0.16 + R() * 0.08, color: 0.9, tint: R() < 0.7 ? '#f2f5f8' : '#aab4c0', size: 0.8 + R() * 1.1, alpha: 0.6 });
        }
        this.shake = Math.max(this.shake, 10);
        break;
      }
      case 'drought': {
        for (let k = 0; k < 70; k++) { const a = R() * 6.283, d = R() * 9; setTimeout(() => this.puff(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.2 + R() * 0.8, R() < 0.5 ? '#c79a5a' : '#a77b45', 1 + R() * 1.2, 0.3 + R() * 0.4, (R() - 0.5) * 0.3, 0.05, 0.3, 0.35), R() * 3500); }
        this.rings.push({ x, y, r: 0, max: 9, color: '#d6a35a', life: 1, speed: 1, width: 3 });
        break;
      }
    }
  }
  // Nuclear detonation: a staged, physically inspired sequence (~10s) drawn in drawNukes().
  // flash -> fireball -> shock + Wilson ring -> rising stem and rolling toroidal cap -> dissipation.
  nukeFx(i, r) {
    const [x, y] = this.wxy(i);
    this.flash(1); this.shake = 45;
    const R = Math.random, n = { x, y, r, t: 0, cap: [], stem: [], skirt: [], wilson: [], blobs: [], shook: false };
    for (let k = 0; k < 90; k++) n.cap.push({ u: R() * 6.283, v: R() * 6.283, s: 0.75 + R() * 0.6, j: R(), w: 0.6 + R() * 0.5 });
    for (let k = 0; k < 44; k++) n.stem.push({ f: k / 44, a: R() * 6.283, d: R(), s: 0.7 + R() * 0.6 });
    for (let k = 0; k < 26; k++) n.skirt.push({ u: R() * 6.283, s: 0.7 + R() * 0.5, j: R() });
    for (let k = 0; k < 56; k++) n.wilson.push({ u: k / 56 * 6.283 + R() * 0.15, s: 0.7 + R() * 0.6, d: R() });
    for (let k = 0; k < 16; k++) n.blobs.push({ u: R() * 6.283, v: R() * 3.14 - 1.2, s: 0.35 + R() * 0.35, w: (R() - 0.5) * 3 });
    this.nukes.push(n);
    // a burst of glowing debris thrown out of the fireball
    for (let k = 0; k < 70; k++) { const a = R() * 6.283, sp = 2 + R() * 6; this.particles.push({ x, y, h: 0.5, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 1 + R() * 5, life: 1, decay: 0.7, color: R() < 0.5 ? '#ffcf6a' : '#ff5a1f', size: 0.3 + R() * 0.5, kind: 'spark' }); }
    const now = performance.now();
    for (let k = 0; k < 36; k++) { const a = R() * 6.283, d = Math.sqrt(R()) * r; this.fires.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, until: now + 9000 + R() * 10000 }); }
  }
  // blackbody-ish colour ramp for the fireball as it cools (T: 1 hot white -> 0 dull red)
  fireCol(T) {
    const stops = [[0, [110, 28, 14]], [0.25, [190, 55, 18]], [0.5, [255, 125, 35]], [0.75, [255, 205, 100]], [1, [255, 250, 225]]];
    for (let k = 1; k < stops.length; k++) if (T <= stops[k][0]) { const [a, ca] = stops[k - 1], [b, cb] = stops[k]; return mix3(ca, cb, (T - a) / (b - a)); }
    return stops[stops.length - 1][1];
  }
  drawPuff(ctx, sx, sy, rad, c, a) {
    if (rad < 0.8 || a <= 0.01) return;
    const g = ctx.createRadialGradient(sx - rad * 0.3, sy - rad * 0.35, rad * 0.05, sx, sy, rad);
    g.addColorStop(0, `rgba(${Math.min(255, c[0] * 1.3) | 0},${Math.min(255, c[1] * 1.3) | 0},${Math.min(255, c[2] * 1.3) | 0},${a})`);
    g.addColorStop(0.55, `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);
    g.addColorStop(0.85, `rgba(${(c[0] * 0.8) | 0},${(c[1] * 0.8) | 0},${(c[2] * 0.8) | 0},${a * 0.6})`);
    g.addColorStop(1, `rgba(${(c[0] * 0.7) | 0},${(c[1] * 0.7) | 0},${(c[2] * 0.7) | 0},0)`);
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, rad, 0, 6.283); ctx.fill();
  }
  // a bold campaign arrow drawn along the ground from (ax,ay) to (bx,by); preview = being drawn right now
  drawPushArrow(ctx, P, ax, ay, bx, by, time, preview, ok = true) {
    bx = this.nearX(bx, ax);
    const L = Math.hypot(bx - ax, by - ay); if (L < 0.8) return;
    const n = Math.max(6, Math.min(40, Math.ceil(L / 2))), pts = [];
    for (let k = 0; k <= n; k++) { const t = k / n, p = P(ax + (bx - ax) * t, ay + (by - ay) * t, 0.3); if (p) pts.push(p); }
    if (pts.length < 2) return;
    const end = pts[pts.length - 1], pre = pts[Math.max(0, pts.length - 3)];
    let ux = end[0] - pre[0], uy = end[1] - pre[1]; const ul = Math.hypot(ux, uy) || 1; ux /= ul; uy /= ul;
    const w = clamp(end[2] * 1.8, 7, 18), head = w * 2.4;
    const col = !ok ? '150,150,150' : preview ? '255,214,74' : '255,92,60';
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const tip = [end[0] - ux * head * 0.9, end[1] - uy * head * 0.9];
    const body = () => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length - 1; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.lineTo(tip[0], tip[1]); };
    ctx.strokeStyle = 'rgba(0,0,0,.55)'; ctx.lineWidth = w + 4; body(); ctx.stroke();
    ctx.strokeStyle = `rgba(${col},${preview ? 0.9 : 0.75})`; ctx.lineWidth = w; if (preview) ctx.setLineDash([w * 1.6, w * 0.9]); else ctx.setLineDash([]);
    ctx.lineDashOffset = -time * 30; body(); ctx.stroke(); ctx.setLineDash([]);
    const nx = -uy, ny = ux;
    ctx.beginPath(); ctx.moveTo(end[0] + ux * 2, end[1] + uy * 2); ctx.lineTo(tip[0] + nx * head * 0.75, tip[1] + ny * head * 0.75); ctx.lineTo(tip[0] - nx * head * 0.75, tip[1] - ny * head * 0.75); ctx.closePath();
    ctx.fillStyle = `rgba(${col},.95)`; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 2; ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  // HOI4-style front overlay: unit counters at the line, a contested glow, and push arrows
  drawFronts(ctx, P, time) {
    const st = this.st; if (!st?.fronts?.length) return;
    const zoomedOut = this.detail < 0.3, geo = this.frontGeo(), glow = this.glowSprite();
    ctx.font = '700 11px Oswald,sans-serif';
    for (const [fid, a, b, ta, tb, adv, anchA, anchB] of st.fronts) {
      const G = geo.get(fid); if (!G) continue;
      const bx0 = G.box; if (!this.boxInView(bx0[0], bx0[1], bx0[2], bx0[3])) continue;
      const pairs = G.pairs;
      const fighting = ta >= 1 || tb >= 1;
      const heat = clamp((Math.log10(Math.max(10, ta + tb)) - 1) / 4, 0.15, 1);
      // contested glow
      if (fighting) {
        ctx.globalAlpha = 0.45 * heat;
        for (const [i, j] of pairs) {
          const [x1, y1] = this.wxy(i), [x2, y2] = this.wxy(j);
          const p = P((x1 + x2) / 2, (y1 + y2) / 2, 0); if (!p) continue;
          const r = clamp(p[2] * 2.6, 10, 46) * (0.85 + 0.15 * Math.sin(time * 5 + x1));
          ctx.drawImage(glow, p[0] - r, p[1] - r, r * 2, r * 2);
        }
        ctx.globalAlpha = 1;
      }
      // push arrows from the side that is winning
      if (Math.abs(adv) > 8 && fighting) {
        const winA = adv > 0, owner = winA ? a : b, col = st.players[owner]?.color || [220, 220, 220];
        const strength = Math.abs(adv) / 100, fill = rgb(col, 1), halo = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},0.35)`;
        const off = ((time * 0.8) % 1) * 4;
        for (let pk = 0; pk < pairs.length; pk += zoomedOut ? 2 : 1) {
          const [i, j] = pairs[pk];
          const from = winA ? i : j, to = winA ? j : i;
          const [x1, y1] = this.wxy(from), [x2, y2] = this.wxy(to);
          let dx = x2 - x1, dy = y2 - y1; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
          const p0 = P(x1 - dx * 1.5, y1 - dy * 1.5, 0.2), p1 = P(x1 + dx * (1.5 + strength * 3), y1 + dy * (1.5 + strength * 3), 0.2); if (!p0 || !p1) continue;
          const sx = p1[0] - p0[0], sy = p1[1] - p0[1], sl = Math.hypot(sx, sy) || 1;
          const minLen = 16 + strength * 30; const k2 = Math.max(1, minLen / sl);
          const ux = sx / sl, uy = sy / sl, nx = -uy, ny = ux;
          const ax = p0[0] + ux * off, ay = p0[1] + uy * off, bx = ax + sx * k2, by = ay + sy * k2;
          const w = 3 + strength * 7, head = w * 2.2;
          ctx.beginPath();
          ctx.moveTo(ax + nx * w / 2, ay + ny * w / 2); ctx.lineTo(bx - ux * head + nx * w / 2, by - uy * head + ny * w / 2);
          ctx.lineTo(bx - ux * head + nx * head * 0.75, by - uy * head + ny * head * 0.75); ctx.lineTo(bx, by);
          ctx.lineTo(bx - ux * head - nx * head * 0.75, by - uy * head - ny * head * 0.75); ctx.lineTo(bx - ux * head - nx * w / 2, by - uy * head - ny * w / 2);
          ctx.lineTo(ax - nx * w / 2, ay - ny * w / 2); ctx.closePath();
          ctx.strokeStyle = halo; ctx.lineWidth = 7; ctx.stroke();
          ctx.fillStyle = fill; ctx.fill(); ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.lineWidth = 1.5; ctx.stroke();
        }
      }
      // unit counters for each side that has troops on the line
      for (const [owner, troops, list] of [[a, ta, anchA], [b, tb, anchB]]) {
        if (troops < 1 || !list.length) continue;
        const pl = st.players[owner]; const col = pl?.color || [200, 200, 200];
        const armor = pl?.tech?.includes('armor');
        const nShow = zoomedOut ? Math.max(1, Math.ceil((list.length - 1) / 3)) : list.length;
        const label = fmt(soldiers(troops / nShow));
        const tw = this.textW(ctx, label), bw = tw + 26, bh = 16;
        const cBg = rgb(col, 0.38), cEdge = rgb(col, 1.15), cSym = rgb(col, 0.85);
        for (let k = 0; k < list.length; k++) {
          if (zoomedOut && !(k % 3 === 1 || list.length === 1)) continue;
          const [x, y] = this.wxy(list[k]); if (!this.inView(x, y)) continue;
          const p = P(x, y, 0.4); if (!p) continue;
          const bx = p[0] - bw / 2, by = p[1] - bh - 6;
          ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(bx + 2, by + 2, bw, bh);
          ctx.fillStyle = cBg; ctx.fillRect(bx, by, bw, bh);
          ctx.strokeStyle = cEdge; ctx.lineWidth = 1.5; ctx.strokeRect(bx + 0.5, by + 0.5, bw - 1, bh - 1);
          // NATO-style symbol: crossed box for infantry, oval for armor
          const sx = bx + 3, sy = by + 3, sw = 15, sh = 10;
          ctx.fillStyle = cSym; ctx.fillRect(sx, sy, sw, sh);
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.strokeRect(sx + 0.5, sy + 0.5, sw - 1, sh - 1);
          ctx.beginPath();
          if (armor) ctx.ellipse(sx + sw / 2, sy + sh / 2, sw / 2 - 2.5, sh / 2 - 2, 0, 0, 6.283);
          else { ctx.moveTo(sx + 1, sy + 1); ctx.lineTo(sx + sw - 1, sy + sh - 1); ctx.moveTo(sx + sw - 1, sy + 1); ctx.lineTo(sx + 1, sy + sh - 1); }
          ctx.stroke();
          ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(label, sx + sw + 4, by + bh / 2 + 0.5);
        }
      }
    }
    ctx.textBaseline = 'alphabetic';
  }

  drawNukes(ctx, P, dt) {
    if (!this.nukes.length) return;
    for (const n of this.nukes) {
      n.t += dt; const t = n.t, r = n.r, R = Math.random;
      const life = 1 - sstep(6.5, 11, t);                                   // overall fade-out
      const T = Math.exp(-t / 1.5);                                          // fireball temperature
      const fr = r * 0.42 * (1 - Math.exp(-t * 7));                          // fireball radius (tiles)
      const hmax = 16 + r * 0.8;
      const hc = fr * 0.8 + hmax * (1 - Math.exp(-t / 2.3));                 // fireball / cap centre height
      const drift = Math.max(0, t - 3) * 0.25;                               // high winds shear the cloud
      const cx = n.x + drift, cy = n.y;
      const items = [];
      // --- ground: blinding point, scorched glow, shockwave, dust skirt, Wilson cloud ---
      const g0 = P(n.x, n.y, 0);
      if (g0) {
        const px = g0[2];
        if (t < 3) {
          const gr = r * px * (0.6 + t * 0.5), a = (1 - t / 3) * 0.85;
          const g = ctx.createRadialGradient(g0[0], g0[1], 0, g0[0], g0[1], gr);
          g.addColorStop(0, `rgba(255,240,200,${a})`); g.addColorStop(0.35, `rgba(255,140,50,${a * 0.6})`); g.addColorStop(1, 'rgba(255,60,10,0)');
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(g0[0], g0[1], gr, 0, 6.283); ctx.fill();
        }
        // fast, thin shock front that ripples outward with a dust wall behind it
        if (t < 2.4) {
          const sr = r * 4.2 * (t / 2.4) ** 0.8, a = 1 - t / 2.4;
          for (const [rr, col, w] of [[sr, `rgba(255,255,255,${a * 0.9})`, 2.5], [sr * 0.94, `rgba(200,160,110,${a * 0.5})`, Math.max(3, r * px * 0.25)], [sr * 0.86, `rgba(255,255,255,${a * 0.25})`, 1.5]]) {
            ctx.strokeStyle = col; ctx.lineWidth = w; ctx.beginPath();
            for (let k = 0; k <= 64; k++) { const an = k / 64 * 6.283; const q = P(n.x + Math.cos(an) * rr, n.y + Math.sin(an) * rr, 0); if (q) k ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]); }
            ctx.stroke();
          }
          if (R() < dt * 40) { const an = R() * 6.283; this.puff?.(n.x + Math.cos(an) * sr, n.y + Math.sin(an) * sr, 0.2, '#b08a5e', 0.8 + R(), 0.4, 0, 0, 0.3, 0.6); }
          if (!n.shook && t > 0.5) { n.shook = true; this.shake = Math.max(this.shake, 25); }
        }
        // Wilson condensation ring: a white skirt of cloud racing over the ground, then evaporating
        if (t > 0.2 && t < 4.5) {
          const wr = r * (0.5 + 2.4 * (1 - Math.exp(-(t - 0.2) / 1.1))), a = sstep(0.2, 0.6, t) * (1 - sstep(2, 4.5, t)) * 0.55;
          for (const w of n.wilson) {
            const rr = wr * (0.92 + w.d * 0.12), q = P(n.x + Math.cos(w.u) * rr, n.y + Math.sin(w.u) * rr, 0.4 + w.d * 0.6);
            if (q) items.push({ k: q[2], h: 0.5, f: () => this.drawPuff(ctx, q[0], q[1], q[2] * r * 0.3 * w.s, [235, 238, 242], a * 0.7) });
          }
        }
      }
      // --- stem: a dusty column sucked up into the fireball ---
      if (t > 0.6) {
        const sa = sstep(0.6, 1.8, t) * life;
        const top = hc - fr * 0.5;
        for (const sp of n.stem) {
          const f = (sp.f + t * 0.12) % 1, h = f * top;
          const wid = fr * (0.14 + 0.4 * (1 - f) ** 3) + r * 0.08;
          const q = P(n.x + drift * f + Math.cos(sp.a + t) * wid * sp.d * 0.6, n.y + Math.sin(sp.a + t) * wid * sp.d * 0.6, h); if (!q) continue;
          const lit = Math.max(0, T * 2.2 - 0.1) * f;                           // hot glow near the top early on
          const c = mix3([118, 98, 82], [255, 150, 60], Math.min(1, lit));
          items.push({ k: q[2], h, f: () => this.drawPuff(ctx, q[0], q[1], q[2] * wid * sp.s, c, 0.85 * sa) });
        }
      }
      // --- skirt / ring cloud around the stem ---
      if (t > 1.8 && t < 7) {
        const a = sstep(1.8, 2.6, t) * (1 - sstep(4.5, 7, t)) * 0.5, sh = hc * 0.55, sr = fr * 0.75 + r * 0.25;
        for (const k of n.skirt) {
          const q = P(n.x + drift * 0.5 + Math.cos(k.u) * sr, n.y + Math.sin(k.u) * sr, sh + k.j * 0.6); if (!q) continue;
          items.push({ k: q[2], h: sh, f: () => this.drawPuff(ctx, q[0], q[1], q[2] * r * 0.11 * k.s, [225, 222, 218], a) });
        }
      }
      // --- toroidal cap: puffs circulate up the middle and roll down the outside ---
      if (t > 0.5) {
        const Rm = fr * 0.35 + r * 0.42 * (1 - Math.exp(-t / 3)), rm = Rm * 0.5;
        const ca = sstep(0.5, 2.2, t) * life;
        for (const pf of n.cap) {
          const v = pf.v - t * 0.9 * pf.w;                                     // rolling circulation
          const rad = Rm + rm * Math.cos(v), hh = hc + rm * 0.75 * Math.sin(v) + pf.j * 0.4;
          const q = P(cx + Math.cos(pf.u) * rad, cy + Math.sin(pf.u) * rad, hh); if (!q) continue;
          const under = Math.max(0, -Math.sin(v));                              // underside faces the fire
          const hot = Math.min(1, T * 2.4);
          let c = mix3([134, 118, 104], [88, 70, 60], under * 0.8);
          c = mix3(c, this.fireCol(Math.min(1, T * 1.4 + 0.15)), hot * (0.45 + 0.55 * under));
          c = mix3(c, [255, 130, 50], Math.max(0, 0.5 - t / 12) * under);       // lingering glow from below
          items.push({ k: q[2], h: hh, f: () => this.drawPuff(ctx, q[0], q[1], q[2] * rm * 0.95 * pf.s, c, 0.9 * ca) });
        }
      }
      // --- fireball: incandescent sphere with turbulent blobs, cooling and fading into the cap ---
      if (t < 4) {
        const fa = (1 - sstep(1.6, 4, t)), q = P(cx, cy, hc);
        if (q) {
          const rad = Math.max(3, q[2] * fr);
          items.push({ k: q[2] * 1.0001, h: hc, f: () => {
            const col = this.fireCol(T);
            const halo = ctx.createRadialGradient(q[0], q[1], rad * 0.3, q[0], q[1], rad * 2.4);
            halo.addColorStop(0, `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${0.55 * fa})`); halo.addColorStop(1, 'rgba(255,90,20,0)');
            ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(q[0], q[1], rad * 2.4, 0, 6.283); ctx.fill();
            this.drawPuff(ctx, q[0], q[1], rad, this.fireCol(Math.min(1, T * 1.15)), fa);
            for (const b of n.blobs) {
              const an = b.u + t * b.w * 0.3, bx = q[0] + Math.cos(an) * rad * 0.7 * Math.cos(b.v), by = q[1] - Math.sin(b.v) * rad * 0.6 + Math.sin(an) * rad * 0.2;
              this.drawPuff(ctx, bx, by, rad * b.s * (0.9 + 0.2 * Math.sin(t * 6 + b.u)), this.fireCol(Math.min(1, T * (0.8 + b.s))), fa * 0.85);
            }
          } });
        }
      }
      // back-to-front: farther (smaller scale) first, then lower before higher
      items.sort((a, b) => (a.k - b.k) || (a.h - b.h));
      ctx.globalAlpha = 1;
      for (const it of items) it.f();
      // ash rain and smoke drifting off the cloud while it dissipates
      if (t > 3 && t < 10 && R() < dt * 6) this.particles.push({ x: cx + (R() - 0.5) * r, y: cy + (R() - 0.5) * r, h: hc * (0.6 + R() * 0.4), vx: 0.3, vy: 0, vh: -0.6, life: 1, decay: 0.3, color: 0.45, size: 0.3 + R() * 0.3, kind: 'smoke' });
    }
    this.nukes = this.nukes.filter(n => n.t < 11.5);
  }

  // label layout: font size and 1-2 lines so the FULL name fits about the nation's width; null = hide at this zoom
  labelLayout(ctx, name, fs, avail) {
    const key = name + '|' + Math.round(fs) + '|' + Math.round(avail / 8);
    const c = this._layC || (this._layC = new Map());
    let r = c.get(key); if (r !== undefined) return r;
    if (c.size > 3000) c.clear();
    const up = name.toUpperCase();
    const width = (txt, f) => { ctx.font = `700 ${f}px Oswald, Impact, sans-serif`; return ctx.measureText(txt).width; };
    const minFs = 7, maxW = Math.max(avail, 60);
    r = null;
    let f = Math.round(fs), w1 = width(up, f);
    if (w1 <= maxW) r = { fs: f, lines: [up] };
    else {
      const f1 = Math.floor(f * maxW / w1);
      if (f1 >= Math.max(minFs, f * 0.7)) r = { fs: f1, lines: [up] };
      else if (up.includes(' ')) {
        // split at the space closest to the middle
        let best = -1, bd = 1e9; for (let i = 0; i < up.length; i++) if (up[i] === ' ' && Math.abs(i - up.length / 2) < bd) { bd = Math.abs(i - up.length / 2); best = i; }
        const lines = [up.slice(0, best), up.slice(best + 1)];
        const w2 = Math.max(width(lines[0], f), width(lines[1], f));
        const f2 = w2 <= maxW ? f : Math.floor(f * maxW / w2);
        if (f2 >= minFs) r = { fs: f2, lines };
      } else if (f1 >= minFs) r = { fs: f1, lines: [up] };
    }
    c.set(key, r); return r;
  }
  // a nation name pre-rendered once (outline + fill) and blitted every frame instead of 2 strokeText calls
  labelSprite(name, lay, mine, fontsOk) {
    const key = lay.lines.join('\n') + '|' + lay.fs + '|' + (mine ? 1 : 0) + '|' + (fontsOk ? 1 : 0);
    const m = this._labSpr || (this._labSpr = new Map());
    let e = m.get(key); if (e) return e;
    if (m.size > 500) m.clear();
    const fs = lay.fs, sc = Math.min(2, this.dpr || 1), lw = Math.max(2, fs / 6), lh = fs * 1.08;
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = `700 ${fs}px Oswald, Impact, sans-serif`;
    const w = Math.ceil(Math.max(...lay.lines.map(t => g.measureText(t).width)) + lw * 2 + 4), h = Math.ceil(lh * lay.lines.length + lw * 2);
    c.width = Math.max(1, Math.ceil(w * sc)); c.height = Math.max(1, Math.ceil(h * sc)); g.scale(sc, sc);
    g.font = `700 ${fs}px Oswald, Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = lw; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.fillStyle = mine ? '#fff3c2' : '#ffffff';
    lay.lines.forEach((t, k) => { const y = lw + lh * (k + 0.5); g.strokeText(t, w / 2, y); g.fillText(t, w / 2, y); });
    e = { c, w, h }; m.set(key, e); return e;
  }
  troopSprite(txt, fs0, fontsOk) {
    const fs = Math.max(6, Math.round(fs0 * 0.6)), key = txt + '|' + fs + '|' + (fontsOk ? 1 : 0);
    const m = this._trSpr || (this._trSpr = new Map());
    let e = m.get(key); if (e) return e;
    if (m.size > 800) m.clear();
    const sc = Math.min(2, this.dpr || 1), lw = Math.max(2, fs / 4);
    const c = document.createElement('canvas'), g = c.getContext('2d');
    g.font = `600 ${fs}px Oswald, Impact, sans-serif`;
    const w = Math.ceil(g.measureText(txt).width + lw * 2 + 2), h = Math.ceil(fs * 1.15 + lw * 2);
    c.width = Math.max(1, Math.ceil(w * sc)); c.height = Math.max(1, Math.ceil(h * sc)); g.scale(sc, sc);
    g.font = `600 ${fs}px Oswald, Impact, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = lw; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.strokeText(txt, w / 2, h / 2); g.fillStyle = '#ffe28a'; g.fillText(txt, w / 2, h / 2);
    e = { c, w, h }; m.set(key, e); return e;
  }

  computeLabels(force) {
    const st = this.st; if (!st) return;
    const now = performance.now();
    if (!force && this.labels.length && now - this._labT < 450) { this._labDirty = true; return; }
    this._labT = now; this._labDirty = false;
    const n = st.players.length, sx = new Float64Array(n), sy = new Float64Array(n), c = new Float64Array(n);
    const W = this.W, ow = st.owner;
    for (let i = 0; i < ow.length; i += 2) { const o = ow[i]; if (o >= 0) { sx[o] += i % W; sy[o] += (i / W) | 0; c[o]++; } }
    this.labels = [];
    for (let p = 0; p < n; p++) {
      if (c[p] < 4) continue;
      let cx = sx[p] / c[p], cy = sy[p] / c[p];
      const ci = Math.round(cy) * W + Math.round(cx);
      if (ow[ci] !== p) {
        let found = -1;
        for (let r = 1; r < 60 && found < 0; r++) for (let a = 0; a < 16 && found < 0; a++) {
          const x = Math.round(cx + Math.cos(a / 16 * 6.283) * r), y = Math.round(cy + Math.sin(a / 16 * 6.283) * r);
          const j = y * W + x; if (x >= 0 && y >= 0 && x < W && y < this.H && ow[j] === p) found = j;
        }
        if (found < 0) continue; cx = found % W; cy = (found / W) | 0;
      }
      this.labels.push({ p, x: cx + 0.5, y: cy + 0.5, size: Math.sqrt(c[p] * 2) });
    }
  }

  // ---- units: tank columns follow each offensive's front, fighters fly cover ----
  updateUnits(dt, now) {
    const st = this.st; if (!st) return;
    const live = new Set(), unitsOn = this.detail > 0.02;
    for (const a of st.attacks || []) {
      const [att, , troops, last, aim, id] = a; if (last === undefined) continue;
      if (!unitsOn) continue;
      { const lx = last % this.W, ly = (last / this.W) | 0; if (!this.boxInView(lx - 8, ly - 8, lx + 8, ly + 8)) continue; }
      live.add(id);
      let u = this.units.get(id);
      const [fx, fy] = this.wxy(last), [ax, ay] = this.wxy(aim);
      let hx = ax - fx, hy = ay - fy; const hl = Math.hypot(hx, hy) || 1; hx /= hl; hy /= hl;
      if (hl < 1.5 && u) { hx = u.hx; hy = u.hy; }
      const n = clamp(Math.round(Math.log10(Math.max(10, troops)) * 2) - 1, 1, 7);
      if (!u) { u = { owner: att, tanks: [], fade: 0 }; this.units.set(id, u); }
      const tech = st.players[att]?.tech || [];
      u.kind = tech.includes('armor') ? 'tank' : tech.includes('rangers') ? 'ranger' : 'inf';
      u.arty = tech.includes('artillery');
      u.owner = att; u.fx = fx; u.fy = fy; u.hx = hx; u.hy = hy; u.alive = true; u.fade = 0;
      while (u.tanks.length < n) { const k = u.tanks.length; u.tanks.push({ x: fx - hx * 3 + (Math.random() - 0.5) * 2, y: fy - hy * 3 + (Math.random() - 0.5) * 2, ang: Math.atan2(hy, hx), slot: (k - (n - 1) / 2) * 1.6, back: 1.2 + Math.random() * 1.4, fire: Math.random() * 3, muzzle: 0 }); }
      if (u.tanks.length > n) u.tanks.length = n;
      const p = st.players[att], hasAir = p?.tech?.includes('air');
      if (hasAir && Math.random() < dt * 0.6 && this.planes.length < 40) {
        const cap = p?.capital >= 0 ? this.wxy(p.capital) : [fx - hx * 20, fy - hy * 20];
        this.planes.push({ owner: att, x: cap[0], y: cap[1], tx: fx + hx * 6, ty: fy + hy * 6, h: 4 + Math.random() * 2, t: 0, back: false, hx: cap[0], hy: cap[1], spd: 14 + Math.random() * 6 });
      }
    }
    // fronts: both sides get troops on the line, facing the other side's anchors
    const intensityDet = this.detail, geo = this.frontGeo();
    for (const f of st.fronts || []) {
      const [fid, a, b, ta, tb, , anchA, anchB] = f;
      if (!anchA?.length || !anchB?.length) continue;
      const G = geo.get(fid); if (!G) continue;
      const bx = G.box, vis = this.boxInView(bx[0] - 4, bx[1] - 4, bx[2] + 4, bx[3] + 4);
      if (!vis) continue;
      const sides = [[a, ta, anchA, anchB, G.nA], [b, tb, anchB, anchA, G.nB]];
      for (const [owner, troops, mine, theirs, nearest] of sides) {
        if (!unitsOn) break;
        if (troops < 1) continue;
        const pl = st.players[owner]; const tech = pl?.tech || [];
        const per = troops / mine.length;
        const step = mine.length > 3 && intensityDet < 0.5 ? 2 : 1;
        for (let k = 0; k < mine.length; k += step) {
          const [fx, fy] = this.wxy(mine[k]);
          const [ex, ey] = this.wxy(nearest[k]);
          let hx = ex - fx, hy = ey - fy; const hl = Math.hypot(hx, hy) || 1; hx /= hl; hy /= hl;
          const key = 'f' + fid + '_' + owner + '_' + k; live.add(key);
          let u = this.units.get(key);
          if (!u) { u = { owner, tanks: [], fade: 0 }; this.units.set(key, u); }
          u.kind = tech.includes('armor') ? 'tank' : tech.includes('rangers') ? 'ranger' : 'inf';
          u.arty = tech.includes('artillery');
          u.owner = owner; u.fx = fx; u.fy = fy; u.hx = hx; u.hy = hy; u.alive = true; u.fade = 0;
          const n = clamp(Math.round(Math.log10(Math.max(10, per)) * 1.5) - 1, 1, 5);
          while (u.tanks.length < n) { const kk = u.tanks.length; u.tanks.push({ x: fx - hx * 3 + (Math.random() - 0.5) * 2, y: fy - hy * 3 + (Math.random() - 0.5) * 2, ang: Math.atan2(hy, hx), slot: (kk - (n - 1) / 2) * 1.4, back: 1 + Math.random() * 1.2, fire: Math.random() * 3, muzzle: 0 }); }
          if (u.tanks.length > n) u.tanks.length = n;
        }
        if (tech.includes('air') && Math.random() < dt * 0.5 && this.planes.length < 40) {
          const [fx, fy] = this.wxy(mine[(Math.random() * mine.length) | 0]), [tx, ty] = this.wxy(theirs[(Math.random() * theirs.length) | 0]);
          const cap = pl?.capital >= 0 ? this.wxy(pl.capital) : [fx, fy];
          this.planes.push({ owner, x: cap[0], y: cap[1], tx: tx + (tx - fx) * 2, ty: ty + (ty - fy) * 2, h: 4 + Math.random() * 2, t: 0, back: false, hx: cap[0], hy: cap[1], spd: 14 + Math.random() * 6 });
        }
      }
      // shelling along the line, more of it the more troops are fighting
      const heat = Math.log10(Math.max(10, ta + tb)) - 1;
      if (ta >= 1 && tb >= 1 && intensityDet > 0.15 && Math.random() < dt * heat * 1.2) {
        const k = (Math.random() * anchA.length) | 0; const [x1, y1] = this.wxy(anchA[k]); const [x2, y2] = this.wxy(anchB[Math.min(k, anchB.length - 1)]);
        const t = Math.random();
        this.explosion(x1 + (x2 - x1) * t + (Math.random() - 0.5) * 2, y1 + (y2 - y1) * t + (Math.random() - 0.5) * 2, 0.35 + Math.random() * 0.35);
      }
    }
    for (const [id, u] of this.units) {
      if (!live.has(id)) { u.alive = false; u.fade += dt; if (u.fade > 2) { this.units.delete(id); continue; } }
      if (!u.alive) continue;
      for (const t of u.tanks) {
        const px = -u.hy, py = u.hx;
        const gx = u.fx - u.hx * t.back + px * t.slot, gy = u.fy - u.hy * t.back + py * t.slot;
        const dx = gx - t.x, dy = gy - t.y, d = Math.hypot(dx, dy);
        const sp = Math.min(d, dt * 6);
        if (d > 0.05) { t.x += dx / d * sp; t.y += dy / d * sp; const want = d > 0.4 ? Math.atan2(dy, dx) : Math.atan2(u.hy, u.hx); let da = want - t.ang; da = Math.atan2(Math.sin(da), Math.cos(da)); t.ang += da * Math.min(1, dt * 4); }
        if (u.kind === 'tank' && d > 0.6 && Math.random() < dt * 6) this.particles.push({ x: t.x - Math.cos(t.ang) * 0.6, y: t.y - Math.sin(t.ang) * 0.6, h: 0.05, vx: 0, vy: 0, vh: 0.15, life: 1, decay: 1.4, color: 0.6, size: 0.35, kind: 'dust' });
        t.fire -= dt;
        if (t.fire <= 0 && this.detail > 0.3) {
          t.fire = 1.5 + Math.random() * 2.5;
          if (this.inView(t.x, t.y)) {
            t.muzzle = 0.12;
            const ex = u.fx + u.hx * (2 + Math.random() * 3) + (Math.random() - 0.5) * 3, ey = u.fy + u.hy * (2 + Math.random() * 3) + (Math.random() - 0.5) * 3;
            if (u.kind === 'tank' || u.arty) setTimeout(() => this.explosion(ex, ey, u.kind === 'tank' ? 0.6 : 0.4), 250);
            this.onShot?.(u.owner, t.x, t.y);
          }
        }
        if (t.muzzle > 0) t.muzzle -= dt;
      }
    }
    for (const pl of this.planes) {
      pl.t += dt;
      const tx = pl.back ? pl.hx : pl.tx, ty = pl.back ? pl.hy : pl.ty;
      const dx = tx - pl.x, dy = ty - pl.y, d = Math.hypot(dx, dy);
      if (d > 0.01) pl.ang = Math.atan2(dy, dx);
      const sp = pl.spd * dt;
      if (d < sp + 0.5) {
        if (!pl.back) { pl.back = true; if (!pl.escort) for (let k = 0; k < 3; k++) setTimeout(() => this.explosion(tx + (Math.random() - 0.5) * 4, ty + (Math.random() - 0.5) * 4, 0.7), k * 120); }
        else pl.dead = true;
      } else { pl.x += dx / d * sp; pl.y += dy / d * sp; }
    }
    this.planes = this.planes.filter(p => !p.dead && p.t < 30);
    for (const b of this.bombers) {
      b.t += dt; const k = Math.min(1, b.t / b.dur);
      if (!b.done) { b.x = b.x0 + (b.x1 - b.x0) * k; b.y = b.y0 + (b.y1 - b.y0) * k; }
      if (k >= 1 && !b.done) { b.done = true; b.onArrive?.(); }
      if (b.done) { b.x += Math.cos(b.ang) * dt * 18; b.y += Math.sin(b.ang) * dt * 18; }
    }
    this.bombers = this.bombers.filter(b => b.t < b.dur + 3);
    for (const m of this.missiles) {
      m.t += dt; const k = Math.min(1, m.t / m.dur);
      const px = m.x, py = m.y, ph = m.h;
      m.x = m.x0 + (m.x1 - m.x0) * k; m.y = m.y0 + (m.y1 - m.y0) * k; m.h = m.abm ? m.hEnd * Math.sqrt(k) : 4 * m.peak * k * (1 - k);
      m.dx = m.x - px; m.dy = m.y - py; m.dh = m.h - ph;
      if (Math.random() < 0.9) this.particles.push({ x: px, y: py, h: ph, vx: 0, vy: 0, vh: 0.05, life: 1, decay: 0.45, color: 0.85, size: 0.35, kind: 'smoke' });
      if (k >= 1) m.done = true;
    }
    this.missiles = this.missiles.filter(m => !m.done);
    for (const b of this.beams) b.t += dt;
    this.beams = this.beams.filter(b => b.t < b.dur);
    this.fires = this.fires.filter(f => f.until > now);
    for (const f of this.fires) {
      if (Math.random() < dt * 4) this.particles.push({ x: f.x + (Math.random() - 0.5) * 0.5, y: f.y, h: 0.1, vx: 0, vy: 0, vh: 0.6, life: 1, decay: 2.2, color: Math.random() < 0.5 ? '#ff8a2a' : '#ffcf4a', size: 0.35, kind: 'spark' });
      if (Math.random() < dt * 1.5) this.smoke(f.x, f.y, 0.5, 1, 0.15, 0.9, 0.9, 1.5);
    }
  }

  waterNear(i) {
    if (this.portWater.has(i)) return this.portWater.get(i);
    const x = i % this.W, y = (i / this.W) | 0; let best = -1, bd = 1e9;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H) continue;
      const j = yy * this.W + xx; if (this.w.terrain[j] !== 0) continue;
      const d = dx * dx + dy * dy; if (d < bd) { bd = d; best = j; }
    }
    // nudge one more tile out to sea so the patrol loop stays off the beach
    if (best >= 0) { const bx = best % this.W, by = (best / this.W) | 0, ux = Math.sign(bx - x), uy = Math.sign(by - y), j = (by + uy) * this.W + bx + ux; if (j >= 0 && j < this.W * this.H && this.w.terrain[j] === 0) best = j; }
    this.portWater.set(i, best); return best;
  }

  // ---- drawing helpers (screen space) ----
  drawTank(ctx, x, y, s, ang, col, sq, muzzle) {
    ctx.save(); ctx.translate(x, y); ctx.scale(1, sq); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.beginPath(); ctx.ellipse(s * 0.12, s * 0.18, s * 0.62, s * 0.42, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#2b2b26'; ctx.fillRect(-s * 0.55, -s * 0.42, s * 1.1, s * 0.22); ctx.fillRect(-s * 0.55, s * 0.2, s * 1.1, s * 0.22);
    ctx.fillStyle = '#4a4a40'; for (let k = -2; k <= 2; k++) { ctx.fillRect(k * s * 0.2 - s * 0.04, -s * 0.42, s * 0.08, s * 0.22); ctx.fillRect(k * s * 0.2 - s * 0.04, s * 0.2, s * 0.08, s * 0.22); }
    ctx.fillStyle = rgb(col, 0.62); ctx.fillRect(-s * 0.5, -s * 0.24, s * 1.0, s * 0.48);
    ctx.fillStyle = rgb(col, 0.8); ctx.fillRect(-s * 0.42, -s * 0.18, s * 0.84, s * 0.36);
    ctx.fillStyle = '#20201c'; ctx.fillRect(s * 0.1, -s * 0.05, s * 0.75, s * 0.1);
    ctx.fillStyle = rgb(col, 0.95); ctx.beginPath(); ctx.arc(0, 0, s * 0.22, 0, 6.283); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = Math.max(0.5, s * 0.04); ctx.stroke();
    if (muzzle > 0) { ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(s * 0.9, 0, s * 0.18, 0, 6.283); ctx.fill(); }
    ctx.restore();
  }
  // infantry squad: three soldiers with helmets and rifles; rangers wear white mountain gear
  drawSquad(ctx, x, y, s, ang, col, muzzle, ranger) {
    const fx = Math.cos(ang), fy = Math.sin(ang), px = -fy, py = fx;
    for (let k = -1; k <= 1; k++) {
      const bx = x + px * k * s * 0.42 - fx * Math.abs(k) * s * 0.2, by = y + py * k * s * 0.42 - fy * Math.abs(k) * s * 0.2;
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(bx + s * 0.06, by + s * 0.05, s * 0.16, s * 0.09, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = ranger ? '#e8ecef' : rgb(col, 0.55); ctx.fillRect(bx - s * 0.08, by - s * 0.42, s * 0.16, s * 0.32);
      ctx.fillStyle = '#2b2b22'; ctx.fillRect(bx - s * 0.07, by - s * 0.12, s * 0.05, s * 0.14); ctx.fillRect(bx + s * 0.02, by - s * 0.12, s * 0.05, s * 0.14);
      ctx.fillStyle = '#d9b48f'; ctx.beginPath(); ctx.arc(bx, by - s * 0.5, s * 0.075, 0, 6.283); ctx.fill();
      ctx.fillStyle = ranger ? '#9aa4aa' : rgb(col, 0.35); ctx.beginPath(); ctx.arc(bx, by - s * 0.53, s * 0.09, Math.PI, 0); ctx.fill();
      ctx.strokeStyle = '#1c1c18'; ctx.lineWidth = Math.max(1, s * 0.04); ctx.beginPath(); ctx.moveTo(bx, by - s * 0.3); ctx.lineTo(bx + fx * s * 0.32, by - s * 0.3 + fy * s * 0.12); ctx.stroke();
      if (muzzle > 0) { ctx.fillStyle = '#ffd36a'; ctx.beginPath(); ctx.arc(bx + fx * s * 0.36, by - s * 0.3 + fy * s * 0.13, s * 0.07, 0, 6.283); ctx.fill(); }
    }
    ctx.fillStyle = rgb(col, 1); ctx.fillRect(x - s * 0.02, y - s * 0.95, s * 0.03, s * 0.35); ctx.fillRect(x + s * 0.01, y - s * 0.95, s * 0.2, s * 0.12);
  }
  drawPlane(ctx, x, y, s, ang, col, big) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = rgb(col, 0.5); ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = Math.max(0.6, s * 0.03);
    ctx.beginPath();
    if (big) {
      ctx.moveTo(s * 0.9, 0); ctx.lineTo(s * 0.5, -s * 0.07); ctx.lineTo(s * 0.15, -s * 0.07); ctx.lineTo(-s * 0.1, -s * 0.95); ctx.lineTo(-s * 0.3, -s * 0.95); ctx.lineTo(-s * 0.2, -s * 0.07);
      ctx.lineTo(-s * 0.7, -s * 0.06); ctx.lineTo(-s * 0.9, -s * 0.32); ctx.lineTo(-s * 0.98, -s * 0.32); ctx.lineTo(-s * 0.9, 0);
      ctx.lineTo(-s * 0.98, s * 0.32); ctx.lineTo(-s * 0.9, s * 0.32); ctx.lineTo(-s * 0.7, s * 0.06); ctx.lineTo(-s * 0.2, s * 0.07); ctx.lineTo(-s * 0.3, s * 0.95); ctx.lineTo(-s * 0.1, s * 0.95); ctx.lineTo(s * 0.15, s * 0.07); ctx.lineTo(s * 0.5, s * 0.07);
    } else {
      ctx.moveTo(s * 0.7, 0); ctx.lineTo(s * 0.1, -s * 0.08); ctx.lineTo(-s * 0.15, -s * 0.6); ctx.lineTo(-s * 0.3, -s * 0.6); ctx.lineTo(-s * 0.2, -s * 0.08);
      ctx.lineTo(-s * 0.55, -s * 0.06); ctx.lineTo(-s * 0.7, -s * 0.28); ctx.lineTo(-s * 0.78, -s * 0.28); ctx.lineTo(-s * 0.7, 0);
      ctx.lineTo(-s * 0.78, s * 0.28); ctx.lineTo(-s * 0.7, s * 0.28); ctx.lineTo(-s * 0.55, s * 0.06); ctx.lineTo(-s * 0.2, s * 0.08); ctx.lineTo(-s * 0.3, s * 0.6); ctx.lineTo(-s * 0.15, s * 0.6); ctx.lineTo(s * 0.1, s * 0.08);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = rgb(col, 0.85); ctx.beginPath(); ctx.ellipse(0, 0, s * 0.55, s * 0.07, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(180,220,255,.8)'; ctx.beginPath(); ctx.ellipse(s * 0.45, 0, s * 0.1, s * 0.04, 0, 0, 6.283); ctx.fill();
    ctx.restore();
  }
  drawShadow(ctx, x, y, s, ang, big) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ctx.fillStyle = 'rgba(0,0,0,.25)';
    ctx.beginPath(); ctx.ellipse(0, 0, s * 0.6, s * (big ? 0.9 : 0.55), 0, 0, 6.283); ctx.fill(); ctx.restore();
  }
  drawShip(ctx, x, y, s, ang, col) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.beginPath(); ctx.moveTo(-s * 0.4, 0); ctx.lineTo(-s * 1.6, -s * 0.35); ctx.lineTo(-s * 1.6, s * 0.35); ctx.fill();
    ctx.fillStyle = '#3a3f46'; ctx.beginPath(); ctx.moveTo(s * 0.7, 0); ctx.lineTo(s * 0.35, -s * 0.2); ctx.lineTo(-s * 0.55, -s * 0.2); ctx.lineTo(-s * 0.55, s * 0.2); ctx.lineTo(s * 0.35, s * 0.2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = rgb(col, 0.9); ctx.fillRect(-s * 0.3, -s * 0.11, s * 0.45, s * 0.22);
    ctx.fillStyle = '#22262b'; ctx.fillRect(s * 0.15, -s * 0.03, s * 0.35, s * 0.06);
    ctx.restore();
  }
  drawTown(ctx, x, y, s, lvl, col, capital, tilt) {
    const n = clamp(2 + Math.floor(lvl / 2), 2, 8);
    const rnd = k => Math.abs((Math.sin(k * 12.9898 + x * 0.001) * 43758.5453) % 1);
    const blocks = [];
    for (let k = 0; k < n; k++) { const a = k * 2.4, r = (k ? 0.35 + 0.25 * rnd(k) : 0) * s; blocks.push([Math.cos(a) * r, Math.sin(a) * r * 0.6, (0.25 + 0.12 * lvl * (k ? 0.55 + 0.45 * rnd(k + 9) : 1)) * s, (0.22 + 0.06 * rnd(k + 3)) * s]); }
    blocks.sort((a, b) => a[1] - b[1]);
    const lift = 0.35 + tilt * 0.9;
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.05, s * 0.75, s * 0.4, 0, 0, 6.283); ctx.fill();
    for (const [bx, by, h, w] of blocks) {
      const X = x + bx, Y = y + by, H = h * lift;
      ctx.fillStyle = col ? rgb(col, 0.55) : '#6d6a64'; ctx.fillRect(X - w / 2, Y - H, w, H);
      ctx.fillStyle = col ? rgb(col, 0.4) : '#55524d'; ctx.fillRect(X + w / 2 - w * 0.3, Y - H, w * 0.3, H);
      ctx.fillStyle = col ? rgb(col, 0.95) : '#a8a49c'; ctx.fillRect(X - w / 2, Y - H - w * 0.25 * lift, w, w * 0.25 * lift + 0.5);
      if (s > 18) { ctx.fillStyle = 'rgba(255,230,150,.7)'; for (let r = 1; r < H / (s * 0.12) - 0.5; r++) ctx.fillRect(X - w * 0.3, Y - r * s * 0.12, w * 0.15, s * 0.04); }
    }
    if (capital) {
      const top = y - s * (0.25 + 0.12 * lvl) * lift - s * 0.5;
      ctx.strokeStyle = '#ddd'; ctx.lineWidth = Math.max(1, s * 0.04); ctx.beginPath(); ctx.moveTo(x, y - s * 0.1); ctx.lineTo(x, top); ctx.stroke();
      const wave = Math.sin(performance.now() / 200) * s * 0.05;
      ctx.fillStyle = col ? rgb(col, 1) : '#ccc'; ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + s * 0.5, top + s * 0.08 + wave); ctx.lineTo(x, top + s * 0.28); ctx.fill();
    }
  }

  drawBuilding(ctx, p, b, col, det, tilt, i = 0) {
    const [x, y, k] = p;
    if (b.type === 'city') {
      // smooth crossfade between the strategic marker and the 3D city (no hard switch, no per-frame randomness)
      const iconA = 1 - sstep(0.08, 0.26, det), cityA = sstep(0.06, 0.22, det);
      const s = clamp(k * 2.7, 8, 150);
      if (cityA > 0.01) this.drawCity(ctx, x, y, s, b, col, tilt, i, cityA);
      if (iconA > 0.01) this.drawCityIcon(ctx, x, y, b, col, iconA);
      const la = sstep(0.38, 0.6, det);
      if (la > 0.01 && b.name) {
        ctx.globalAlpha = la;
        ctx.font = `600 ${clamp(s * 0.22, 10, 15)}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.fillStyle = col ? '#fff' : '#d9d0ec';
        const label = `${b.name}  ${'★'.repeat(Math.min(5, Math.ceil(b.lvl / 2.4)))}`;
        ctx.strokeText(label, x, y + s * 0.5 + 8); ctx.fillText(label, x, y + s * 0.5 + 8);
        ctx.globalAlpha = 1;
      }
      return;
    }
    if (det < 0.15) {
      const r = b.type === 'city' ? clamp(2 + b.lvl * 0.35, 2, 6) : 2.5;
      ctx.fillStyle = col ? rgb(col, 1) : '#bfbab0'; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.lineWidth = 1;
      if (b.capital) { star(ctx, x, y, r + 3); ctx.fillStyle = '#fff2b0'; ctx.fill(); ctx.stroke(); return; }
      if (b.type === 'port') { anchor(ctx, x, y, r + 1.5, col ? rgb(col, 1) : '#bfbab0'); return; }
      if (b.type === 'aa') { ctx.beginPath(); ctx.moveTo(x, y - r - 1.5); ctx.lineTo(x + r + 1, y + r); ctx.lineTo(x - r - 1, y + r); ctx.closePath(); ctx.fill(); ctx.stroke(); return; }
      ctx.beginPath(); if (b.type === 'city') ctx.arc(x, y, r, 0, 6.283); else ctx.rect(x - r, y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
      return;
    }
    const s = clamp(k * 2.2, 8, 120);
    ctx.globalAlpha = clamp(det * 1.5, 0, 1);
    if (b.type === 'city') this.drawTown(ctx, x, y, s, b.lvl, col, b.capital, tilt);
    else if (b.type === 'fort') {
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.6, s * 0.35, 0, 0, 6.283); ctx.fill();
      const h = s * (0.25 + tilt * 0.3);
      ctx.fillStyle = '#7c7a72'; ctx.fillRect(x - s * 0.45, y - h, s * 0.9, h);
      ctx.fillStyle = '#9b988f'; for (let q = 0; q < 4; q++) ctx.fillRect(x - s * 0.45 + q * s * 0.26, y - h - s * 0.1, s * 0.14, s * 0.1);
      ctx.fillStyle = col ? rgb(col, 1) : '#ccc'; ctx.fillRect(x - s * 0.05, y - h - s * 0.45, s * 0.04, s * 0.35); ctx.fillRect(x - s * 0.01, y - h - s * 0.45, s * 0.25, s * 0.14);
    } else if (b.type === 'port') {
      const h = s * (0.25 + tilt * 0.3);
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.6, s * 0.3, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#6d6252'; ctx.fillRect(x - s * 0.55, y - s * 0.06, s * 1.1, s * 0.12);
      ctx.fillStyle = '#8a7c66'; for (let q = 0; q < 3; q++) ctx.fillRect(x - s * 0.45 + q * s * 0.35, y - s * 0.02, s * 0.08, s * 0.22);
      ctx.fillStyle = '#9aa1a8'; ctx.fillRect(x - s * 0.4, y - h * 0.5, s * 0.32, h * 0.5);
      ctx.fillStyle = col ? rgb(col, 0.8) : '#999'; ctx.fillRect(x - s * 0.36, y - h * 0.46, s * 0.24, h * 0.18);
      ctx.strokeStyle = '#e0a030'; ctx.lineWidth = Math.max(1, s * 0.04);
      for (const cx of [x + s * 0.12, x + s * 0.38]) { ctx.beginPath(); ctx.moveTo(cx, y); ctx.lineTo(cx, y - h * 1.3); ctx.lineTo(cx - s * 0.22, y - h * 1.15); ctx.moveTo(cx, y - h * 1.3); ctx.lineTo(cx + s * 0.08, y - h * 1.2); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx - s * 0.2, y - h * 1.15); ctx.lineTo(cx - s * 0.2, y - h * 0.7); ctx.stroke(); }
      anchor(ctx, x - s * 0.24, y - h - s * 0.18, s * 0.12, col ? rgb(col, 1) : '#ccc');
    } else if (b.type === 'aa') this.drawAA(ctx, x, y, s, col, tilt);
    else if (b.type === 'bank') {
      const h = s * (0.3 + tilt * 0.35);
      ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.55, s * 0.3, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#e8e1cf'; ctx.fillRect(x - s * 0.42, y - h * 0.15, s * 0.84, h * 0.15);
      ctx.fillStyle = '#d6cdb6'; for (let q = 0; q < 5; q++) ctx.fillRect(x - s * 0.36 + q * s * 0.17, y - h, s * 0.07, h * 0.85);
      ctx.fillStyle = col ? rgb(col, 0.9) : '#bbb'; ctx.beginPath(); ctx.moveTo(x - s * 0.48, y - h); ctx.lineTo(x, y - h - s * 0.25); ctx.lineTo(x + s * 0.48, y - h); ctx.fill();
    }
    if (b.type === 'city' && det > 0.5 && b.name) {
      ctx.font = `600 ${clamp(s * 0.22, 10, 15)}px Inter, sans-serif`; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.65)'; ctx.fillStyle = '#fff';
      const label = `${b.name}  ${'★'.repeat(Math.min(5, Math.ceil(b.lvl / 2.4)))}`;
      ctx.strokeText(label, x, y + s * 0.42 + 6); ctx.fillText(label, x, y + s * 0.42 + 6);
    }
    ctx.globalAlpha = 1;
  }

  // =====================================================================
  // Round 6: deformable terrain, weather, airstrikes, volcanoes, cataclysms
  // =====================================================================

  // ---------- terrain reshaping ----------
  // flat [tile, terrainType, elevByte, ...] from the sim. Craters dent in quickly, sinking land
  // visibly collapses over ~3 s before the sea takes it, raised land swells up out of the water.
  applyTerrain(tr) {
    if (!tr || tr.length < 3) return;
    const N = this.W * this.H, now = performance.now(), instant = this._fresh || tr.length > 4500, imm = [];
    for (let k = 0; k + 2 < tr.length; k += 3) {
      const i = tr[k] | 0, type = tr[k + 1] | 0, eb = clamp(tr[k + 2] | 0, 0, 255);
      if (i < 0 || i >= N) continue;
      this.w.terrain[i] = type; this.w.elev[i] = eb / 230; this.touched.add(i);
      const prev = this.morphs.get(i), old = prev ? prev.old : this.visTer[i], from = prev ? prev.cur : this.elevT[i], to = eb / 255;
      if (instant || (old === type && Math.abs(from - to) < 0.5 / 255)) { this.morphs.delete(i); this.setVis(i, type, to); imm.push(i, type, eb); continue; }
      const kind = old && !type ? 'sink' : !old && type ? 'rise' : 'dent';
      const delay = kind === 'sink' ? 500 + Math.random() * 1100 : kind === 'rise' ? 200 + Math.random() * 900 : 60 + Math.random() * 250;
      this.morphs.set(i, { i, type, old, from, cur: from, to, eb, kind, t0: prev ? Math.min(prev.t0, now) : now + delay, dur: kind === 'sink' ? 2600 : kind === 'rise' ? 3600 : 650 });
    }
    if (imm.length) { this.gl?.updateTerrain?.(imm, this.w); if (!this.gl && this.st) this.paintTiles(imm.filter((_, k) => k % 3 === 0)); }
  }
  setVis(i, type, e) {
    const was = !!this.visTer[i];
    this.visTer[i] = type; this.elevT[i] = Math.round(e * 255) / 255; this.vEl[i] = e * 255 / 230;
    if (was !== !!type) this.oceanDist[i] = type ? 0 : 1;
    this.baseTile(i);
  }
  // a new match: put every reshaped tile back the way the world was generated
  resetTerrain() {
    const tr = [];
    for (const i of this.touched) {
      this.w.terrain[i] = this.ter0[i]; this.w.elev[i] = this.el0[i];
      this.visTer[i] = this.ter0[i]; this.vEl[i] = this.el0[i]; this.oceanDist[i] = this.dist0[i];
      const eb = Math.round(clamp(this.el0[i] * 230, 0, 255)); this.elevT[i] = eb / 255;
      this.baseTile(i); tr.push(i, this.ter0[i], eb);
    }
    this.touched.clear(); this.morphs.clear(); this.sinkAnims.length = 0; this.lances.length = 0; this.strikes.length = 0;
    if (tr.length) this.gl?.updateTerrain?.(tr, this.w);
  }
  stepMorph(now, dt) {
    if (!this.morphs.size) return;
    const out = [], fin = [], R = Math.random; let sinkN = 0, riseN = 0;
    const pS = Math.min(1, 35 / Math.max(1, this._sinkN || 1)) * dt * 2.2, pR = Math.min(1, 25 / Math.max(1, this._riseN || 1)) * dt * 1.6;
    for (const m of this.morphs.values()) {
      if (now < m.t0) continue;
      const u = clamp((now - m.t0) / m.dur, 0, 1); let e, ty = m.type;
      if (m.kind === 'sink') { const s = u * u * (3 - 2 * u); e = m.from + (Math.min(m.to, 0.22) - m.from) * Math.min(1, s * 1.12); ty = u < 0.9 ? m.old : m.type; sinkN++; }
      else if (m.kind === 'rise') { e = m.from + (m.to - m.from) * (1 - Math.pow(1 - u, 3)); ty = u > 0.04 ? m.type : m.old; riseN++; }
      else e = m.from + (m.to - m.from) * u;
      m.cur = e;
      if (u >= 1) { this.setVis(m.i, m.type, m.to); fin.push(m.i); out.push(m.i, m.type, m.eb); continue; }
      if (ty !== this.visTer[m.i]) this.setVis(m.i, ty, e); else this.elevT[m.i] = e;
      out.push(m.i, ty, Math.round(e * 255));
      const [x, y] = this.wxy(m.i);
      if (m.kind === 'sink' && R() < pS) {
        if (u < 0.6) this.puff(x + R() - 0.5, y + R() - 0.5, 0.1, R() < 0.5 ? '#7a6248' : '#5a4838', 0.9 + R() * 0.9, (R() - 0.5) * 0.5, (R() - 0.5) * 0.5, 0.5 + R() * 0.6, 0.45, 0.6);
        else this.puff(x + R() - 0.5, y + R() - 0.5, 0.1, R() < 0.7 ? '#f2f7fa' : '#cfe3ee', 0.8 + R() * 1.1, 0, 0, 1 + R() * 1.4, 0.35, 0.55);
        if (R() < 0.3) this.particles.push({ x, y, h: 0.4, vx: (R() - 0.5) * 1.5, vy: (R() - 0.5) * 1.5, vh: 1 + R() * 2, life: 1, decay: 1.1, color: R() < 0.5 ? '#3b2f25' : '#6b5643', size: 0.25, kind: 'spark' });
      }
      if (m.kind === 'rise' && R() < pR) this.puff(x + R() - 0.5, y + R() - 0.5, 0.1, R() < 0.8 ? '#f4f8fb' : '#ffb27a', 0.7 + R(), 0, 0, 1 + R(), 0.4, 0.5);
    }
    this._sinkN = sinkN; this._riseN = riseN;
    for (const i of fin) this.morphs.delete(i);
    if (out.length && (fin.length || now - (this._mSent || 0) > 110)) {
      this._mSent = now; this.gl?.updateTerrain?.(out, this.w);
      if (!this.gl && fin.length && this.st) this.paintTiles(fin);
    }
  }

  // ---------- weather ----------
  setWeather(w, winter) {
    if (w && w.cells) this.wthr = w;
    if (typeof winter === 'number') this.winter = winter;
    this.gl?.setWeather?.(this.wthr, this.winter || 0);
  }
  wxKindAt(x, y) {
    const w = this.wthr; if (!w || !w.cells) return null;
    x -= Math.floor(x / this.W) * this.W;
    const cx = clamp((x * w.cw / this.W) | 0, 0, w.cw - 1), cy = clamp((y * w.ch / this.H) | 0, 0, w.ch - 1);
    return wxKind(w.cells[cy * w.cw + cx]);
  }
  makeWx(k, x, y) {
    const R = Math.random, wd = this.wind, p = { k, x, y, h: 0, vx: 0, vy: 0, vh: 0, life: 3, age: 0, s: 1, ph: R() * 6.283 };
    switch (k) {
      case 'rain': case 'monsoon': case 'storm': case 'hurricane': {
        const hv = k === 'rain' ? 1 : k === 'monsoon' ? 1.3 : 1.7;
        p.h = 1.5 + R() * 5; p.vh = -(8 + R() * 4) * (k === 'rain' ? 1 : 1.25);
        p.vx = wd[0] * 1.5 * hv + (k === 'hurricane' ? 5 : 0); p.vy = wd[1] * hv; p.life = 2; break;
      }
      case 'snow': p.h = 0.5 + R() * 5; p.vh = -(0.7 + R() * 0.6); p.vx = wd[0] * 0.6; p.vy = wd[1] * 0.6; p.life = 9; p.s = 0.6 + R() * 0.8; break;
      case 'blizzard': p.h = 0.2 + R() * 3; p.vh = -(1 + R() * 1.5); p.vx = 5 + wd[0] * 2 + R() * 2; p.vy = wd[1] * 2 + (R() - 0.5); p.life = 3; p.s = 0.6 + R() * 0.8; break;
      case 'sand': p.h = 0.05 + R() * 1.4; p.vh = (R() - 0.4) * 0.3; p.vx = 3.5 + wd[0] * 1.5 + R() * 2; p.vy = wd[1] + (R() - 0.5) * 0.6; p.life = 2.5 + R() * 2; p.s = 0.6 + R() * 1.4; break;
      case 'fog': p.h = 0.15 + R() * 0.7; p.vx = 0.2 + wd[0] * 0.15; p.vy = wd[1] * 0.1; p.life = 6 + R() * 5; p.s = 3 + R() * 4; break;
      case 'heat': p.h = R() * 0.3; p.vh = 0.5 + R() * 0.4; p.life = 1.4 + R(); p.s = 0.8 + R(); break;
      default: p.k = 'ash'; p.h = 1 + R() * 6; p.vh = -(0.5 + R() * 0.5); p.vx = wd[0] * 0.8; p.vy = wd[1] * 0.8; p.life = 10; p.s = 0.5 + R() * 0.7;
    }
    if (p.vh < 0) { const tf = p.h / -p.vh; p.x -= p.vx * tf * 0.5; p.y -= p.vy * tf * 0.5; } // spawn upwind so it lands on screen
    else if (k === 'sand' || k === 'fog') { p.x -= p.vx * p.life * 0.4; p.y -= p.vy * p.life * 0.4; }
    p.life = Math.max(0.3, p.life);
    return p;
  }
  // spawn, move and draw weather particles near the camera, plus lightning
  drawWeather(ctx, P, B, dt, time) {
    const det = sstep(3.2, 9, this.cam.z), winter = this.st?.winter ?? this.winter ?? 0, ashOn = winter > 0.2, R = Math.random;
    this.wind = [Math.cos(time * 0.031) * 1.2 + 0.6, Math.sin(time * 0.023) * 0.6];
    const wp = this.wxp, cap = Math.round(900 * Math.max(this.wthr ? det : 0, ashOn ? 0.45 * clamp((winter - 0.2) * 2, 0, 1) : 0));
    let tries = Math.min(90, cap - wp.length);
    while (tries-- > 0) {
      const sx = R() * this.vw, sy = R() * this.vh * 1.1 - this.vh * 0.05;
      const [x, y] = this.unproject(sx, sy, B);
      if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
      let k = det > 0.02 ? this.wxKindAt(x, y) : null;
      if (!k || R() > WXP[k]) { if (ashOn && R() < (winter - 0.2) * 0.9) k = 'ash'; else continue; }
      wp.push(this.makeWx(k, x, y));
    }
    // move
    const storms = [];
    for (const p of wp) {
      p.age += dt; p.x += p.vx * dt; p.y += p.vy * dt; p.h += p.vh * dt;
      if (p.k === 'snow' || p.k === 'ash') { p.x += Math.sin(time * 2 + p.ph) * 0.3 * dt; p.y += Math.cos(time * 1.7 + p.ph) * 0.15 * dt; }
      if (p.k === 'heat') p.x += Math.sin(time * 9 + p.ph) * 0.4 * dt;
      if (p.vh < 0 && p.h <= 0) { p.dead = true; if (RAINY[p.k] && R() < 0.3 && this.splashes.length < 160) this.splashes.push({ x: p.x, y: p.y, t: 0 }); }
      if (p.age >= p.life) p.dead = true;
      if ((p.k === 'storm' || p.k === 'hurricane') && storms.length < 40) storms.push(p);
    }
    this.wxp = wp.filter(p => !p.dead);
    // draw, batched by kind
    ctx.save(); ctx.lineCap = 'round';
    const rain = new Path2D(), bliz = new Path2D(), heat = new Path2D(); let nRain = 0, nBliz = 0, nHeat = 0;
    const on = s => s && s[0] > -40 && s[0] < this.vw + 40 && s[1] > -40 && s[1] < this.vh + 40;
    for (const p of this.wxp) {
      const a = P(p.x, p.y, Math.max(0, p.h)); if (!on(a)) { if (p.age > 0.2) p.dead = true; continue; }
      const fade = Math.sin(Math.PI * clamp(p.age / p.life, 0, 1)), px = a[2];
      switch (p.k) {
        case 'rain': case 'monsoon': case 'storm': case 'hurricane': {
          const b = P(p.x - p.vx * 0.05, p.y - p.vy * 0.05, p.h - p.vh * 0.05); if (!b) break;
          rain.moveTo(a[0], a[1]); rain.lineTo(b[0], b[1]); nRain++; break;
        }
        case 'blizzard': {
          const b = P(p.x - p.vx * 0.06, p.y - p.vy * 0.06, p.h - p.vh * 0.06); if (!b) break;
          bliz.moveTo(a[0], a[1]); bliz.lineTo(b[0], b[1]); nBliz++; break;
        }
        case 'snow': case 'ash': {
          const r = clamp(px * 0.09 * p.s, 1, 3.6);
          ctx.globalAlpha = Math.min(1, fade * 3) * 0.9; ctx.fillStyle = p.k === 'snow' ? '#ffffff' : (p.ph > 3 ? '#8a8783' : '#5d5a57');
          ctx.fillRect(a[0] - r / 2, a[1] - r / 2, r, r); break;
        }
        case 'sand': {
          ctx.globalAlpha = 0.16 * fade; ctx.fillStyle = p.ph > 3 ? '#c99a5c' : '#dcb57a';
          ctx.beginPath(); ctx.arc(a[0], a[1], clamp(px * 0.5 * p.s, 2, 46), 0, 6.283); ctx.fill(); break;
        }
        case 'fog': {
          ctx.globalAlpha = 0.075 * fade; ctx.fillStyle = '#dfe4ea';
          ctx.beginPath(); ctx.ellipse(a[0], a[1], clamp(px * p.s, 8, 260), clamp(px * p.s * 0.45, 4, 120), 0, 0, 6.283); ctx.fill(); break;
        }
        case 'heat': {
          const l = clamp(px * 0.5, 3, 18);
          heat.moveTo(a[0], a[1]); heat.quadraticCurveTo(a[0] + l * 0.3 * Math.sin(time * 8 + p.ph), a[1] - l * 0.5, a[0], a[1] - l); nHeat++; break;
        }
      }
    }
    ctx.globalAlpha = 1;
    if (nRain) { ctx.strokeStyle = 'rgba(190,212,238,.42)'; ctx.lineWidth = 1.1; ctx.stroke(rain); }
    if (nBliz) { ctx.strokeStyle = 'rgba(244,248,255,.6)'; ctx.lineWidth = 1.6; ctx.stroke(bliz); }
    if (nHeat) { ctx.strokeStyle = 'rgba(255,214,160,.16)'; ctx.lineWidth = 1.4; ctx.stroke(heat); }
    // rain splashes
    ctx.strokeStyle = 'rgba(205,225,245,.5)'; ctx.lineWidth = 1;
    for (const s of this.splashes) {
      s.t += dt; const a = P(s.x, s.y, 0); if (!a) continue;
      const r = clamp(a[2] * 0.12, 1, 5) * (0.4 + s.t * 4);
      ctx.globalAlpha = clamp(1 - s.t * 4, 0, 1); ctx.beginPath(); ctx.ellipse(a[0], a[1], r, r * 0.4, 0, 0, 6.283); ctx.stroke();
    }
    this.splashes = this.splashes.filter(s => s.t < 0.25);
    ctx.globalAlpha = 1;
    // lightning in thunderstorms and hurricanes
    if (storms.length > 12 && R() < dt * 0.55) {
      const s = storms[(R() * storms.length) | 0]; this.makeBolt(s.x, s.y, 9, 0);
      this.flashA = Math.max(this.flashA, 0.06 + 0.1 * det); this.onFx?.('thunder');
    }
    this.drawBolts(ctx, P, dt);
    ctx.restore();
  }
  makeBolt(x, y, h0 = 9, h1 = 0) {
    const R = Math.random, pts = [], n = 12; let px = x + (R() - 0.5) * 2, py = y + (R() - 0.5) * 2;
    for (let k = 0; k <= n; k++) { pts.push([px, py, h0 + (h1 - h0) * k / n]); px += (x - px) * 0.25 + (R() - 0.5) * 0.9; py += (y - py) * 0.25 + (R() - 0.5) * 0.9; }
    const br = [];
    for (let b = 0; b < 2; b++) {
      const s0 = 2 + ((R() * (n - 4)) | 0); let [bx, by, bh] = pts[s0]; const seg = [[bx, by, bh]];
      for (let k = 0; k < 4; k++) { bx += (R() - 0.5) * 1.4; by += (R() - 0.5) * 1.4; bh -= (h0 - h1) / n * 1.2; seg.push([bx, by, Math.max(h1, bh)]); }
      br.push(seg);
    }
    this.bolts.push({ pts, br, life: 0.34, x, y, ground: h1 <= 0.01 });
  }
  drawBolts(ctx, P, dt) {
    for (const b of this.bolts) {
      b.life -= dt; if (b.life <= 0 || (b.life < 0.22 && Math.random() < 0.35)) continue;
      const a = clamp(b.life / 0.34, 0, 1);
      for (const [lw, col] of [[7, `rgba(150,180,255,${0.35 * a})`], [3, `rgba(210,225,255,${0.8 * a})`], [1.4, `rgba(255,255,255,${a})`]]) {
        ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.beginPath();
        for (const seg of [b.pts, ...b.br]) { let st = false; for (const q of seg) { const p = P(q[0], q[1], q[2]); if (!p) continue; st ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); st = true; } }
        ctx.stroke();
      }
      if (b.ground) {
        const e = b.pts[b.pts.length - 1], g = P(e[0], e[1], 0);
        if (g) { const r = clamp(g[2] * 2.5, 10, 90), gr = ctx.createRadialGradient(g[0], g[1], 0, g[0], g[1], r); gr.addColorStop(0, `rgba(220,230,255,${0.7 * a})`); gr.addColorStop(1, 'rgba(160,190,255,0)'); ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(g[0], g[1], r, 0, 6.283); ctx.fill(); }
      }
    }
    this.bolts = this.bolts.filter(b => b.life > 0);
  }
  // screen grade for the weather under the camera, and the grey pall of nuclear winter
  drawTints(ctx, dt) {
    const det = sstep(3.2, 9, this.cam.z), k = det > 0.01 ? this.wxKindAt(this.cam.x, this.cam.y) : null;
    const tg = (k && TINT[k]) || null, T4 = this._tint, a = 1 - Math.pow(0.25, dt);
    if (tg) for (let j = 0; j < 3; j++) T4[j] += (tg[j] - T4[j]) * a;
    T4[3] += ((tg ? tg[3] * det : 0) - T4[3]) * a;
    if (T4[3] > 0.004) { ctx.fillStyle = `rgba(${T4[0] | 0},${T4[1] | 0},${T4[2] | 0},${T4[3].toFixed(3)})`; ctx.fillRect(0, 0, this.vw, this.vh); }
    const w = this.st?.winter ?? this.winter ?? 0;
    if (w > 0.3) {
      const k = clamp((w - 0.3) / 0.7, 0, 1);
      // at most 8% dimming so every nation's colour stays readable; the cold lives at the screen edges
      ctx.fillStyle = `rgba(30,36,48,${(k * 0.08).toFixed(3)})`; ctx.fillRect(0, 0, this.vw, this.vh);
      if (this._wvig) { ctx.globalAlpha = 0.35 + k * 0.65; ctx.fillStyle = this._wvig; ctx.fillRect(0, 0, this.vw, this.vh); ctx.globalAlpha = 1; }
    }
  }

  // ---------- airstrikes ----------
  // a flight of 3 jets screams in with contrails, releases bombs that whistle down onto the target
  airstrike(owner, fromTile, toTile, ms = 2500) {
    const [x1, y1] = this.wxy(toTile);
    let [x0, y0] = fromTile >= 0 ? this.wxy(fromTile) : [x1 - 30, y1 + 18]; x0 = this.nearX(x0, x1);
    let dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
    if (d < 10) { const a = Math.random() * 6.283; x0 = x1 - Math.cos(a) * 24; y0 = y1 - Math.sin(a) * 24; dx = x1 - x0; dy = y1 - y0; d = 24; }
    const dur = Math.max(1, ms / 1000), ux = dx / d, uy = dy / d;
    const s = { owner, x0, y0, x1, y1, ux, uy, v: d / dur, dur, t: 0, jets: [], bombs: [], dropped: false };
    for (let j = 0; j < 3; j++) s.jets.push({ lat: (j - 1) * 1.3, back: Math.abs(j - 1) * 1.1, x: x0, y: y0, h: 3.4 });
    this.strikes.push(s);
  }
  stepStrikes(dt) {
    const R = Math.random;
    for (const s of this.strikes) {
      s.t += dt;
      const drop = Math.min(0.85, s.dur * 0.5), px = -s.uy, py = s.ux;
      for (const j of s.jets) {
        const along = s.v * s.t - j.back;
        j.x = s.x0 + s.ux * along + px * j.lat; j.y = s.y0 + s.uy * along + py * j.lat;
        j.h = 3.4 + Math.max(0, s.t - s.dur) * 2.5;
        if (R() < 0.9) this.particles.push({ x: j.x - s.ux * 0.6, y: j.y - s.uy * 0.6, h: j.h, vx: 0, vy: 0, vh: 0.02, life: 1, decay: 0.55, color: 0.95, size: 0.15, kind: 'smoke', alpha: 0.5 });
      }
      if (!s.dropped && s.t >= s.dur - drop) {
        s.dropped = true; this.onFx?.('whistle');
        for (const j of s.jets) for (let b = 0; b < 3; b++) {
          const tr = s.dur - drop + b * 0.08, tl = s.dur + b * 0.08 + (R() - 0.5) * 0.05;
          const rx = s.x0 + s.ux * (s.v * tr - j.back) + px * j.lat, ry = s.y0 + s.uy * (s.v * tr - j.back) + py * j.lat;
          const lx = s.x1 + s.ux * (b - 1) * 0.9 + px * j.lat * 0.7 + (R() - 0.5) * 0.6, ly = s.y1 + s.uy * (b - 1) * 0.9 + py * j.lat * 0.7 + (R() - 0.5) * 0.6;
          s.bombs.push({ tr, tl, rx, ry, lx, ly, x: rx, y: ry, h: 3.4, done: false, live: false });
        }
      }
      for (const b of s.bombs) {
        if (b.done || s.t < b.tr) continue;
        const u = clamp((s.t - b.tr) / (b.tl - b.tr), 0, 1);
        b.live = true; b.x = b.rx + (b.lx - b.rx) * u; b.y = b.ry + (b.ly - b.ry) * u; b.h = 3.4 * (1 - u * u);
        if (u >= 1) {
          b.done = true; b.live = false; this.explosion(b.lx, b.ly, 0.75); this.shake = Math.max(this.shake, 7);
          this.puff(b.lx, b.ly, 0.1, '#7d6650', 1.1, 0, 0, 0.5, 0.4, 0.5); this.onFx?.('bomb');
        }
      }
    }
    this.strikes = this.strikes.filter(s => s.t < s.dur + 2.5);
  }
  jetList() {
    const out = [];
    for (const s of this.strikes) for (const j of s.jets) out.push({ x: j.x, y: j.y, h: j.h, ang: Math.atan2(s.uy, s.ux), owner: s.owner, big: false });
    return out;
  }
  drawStrikes(ctx, P) {
    for (const s of this.strikes) for (const b of s.bombs) {
      if (!b.live) continue;
      const p = P(b.x, b.y, b.h); if (!p) continue;
      const q = P(b.x + s.ux * 0.3, b.y + s.uy * 0.3, b.h - 0.8), ang = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 1.57;
      const r = clamp(p[2] * 0.35, 2, 9);
      ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(ang);
      ctx.fillStyle = '#26292c'; ctx.beginPath(); ctx.ellipse(0, 0, r, r * 0.38, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#55595e'; ctx.fillRect(-r * 1.1, -r * 0.45, r * 0.3, r * 0.9);
      ctx.restore();
    }
  }
  // the bombs land: a carpet of blasts, flying debris and crater dust
  airstrikeHit(tile, r = 3) {
    const now = performance.now(); if (now - (this._hit.get(tile) || 0) < 1200) return;
    if (this._hit.size > 60) this._hit.clear(); this._hit.set(tile, now);
    const [x, y] = this.wxy(tile), R = Math.random;
    this.shake = Math.max(this.shake, 14);
    for (let k = 0; k < 12; k++) { const a = R() * 6.283, d = Math.sqrt(R()) * r; setTimeout(() => this.explosion(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.7 + R() * 0.6), k * 60 + R() * 40); }
    for (let k = 0; k < 40; k++) { const a = R() * 6.283, sp = 1 + R() * 3; this.particles.push({ x, y, h: 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 2 + R() * 4, life: 1, decay: 0.8, color: R() < 0.6 ? '#3b2f25' : '#6b5643', size: 0.2 + R() * 0.3, kind: 'spark' }); }
    this.rings.push({ x, y, r: 0, max: r * 1.8, color: '#c8a77a', life: 1, speed: 2.5, width: 4 });
    this.rings.push({ x, y, r: 0, max: r * 1.1, color: '#ffffff', life: 0.8, speed: 5, width: 2 });
    for (let k = 0; k < 14; k++) { const a = R() * 6.283, d = R() * r; this.puff(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.1, R() < 0.5 ? '#8c7356' : '#6e5b47', 0.9 + R() * 0.8, Math.cos(a) * 0.4, Math.sin(a) * 0.4, 0.3 + R() * 0.3, 0.35, 0.5); }
    for (let k = 0; k < 6; k++) { const a = R() * 6.283, d = R() * r; this.fires.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, until: now + 3000 + R() * 4000 }); }
  }

  // ---------- air defense ----------
  // sandbagged pad with a rotating radar dish and a twin missile launcher
  drawAA(ctx, x, y, s, col, tilt) {
    const h = s * (0.2 + tilt * 0.25), t = performance.now() / 1000, cc = col ? rgb(col, 1) : '#bbb';
    ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.6, s * 0.32, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#6b6a58'; ctx.beginPath(); ctx.ellipse(x, y, s * 0.5, s * 0.26, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#857f66'; for (let q = 0; q < 8; q++) { const a = q / 8 * 6.283; ctx.fillRect(x + Math.cos(a) * s * 0.46 - s * 0.05, y + Math.sin(a) * s * 0.24 - s * 0.03, s * 0.1, s * 0.06); }
    // launcher: two tubes pointing up and out
    ctx.fillStyle = '#4b5320'; ctx.fillRect(x + s * 0.02, y - h * 0.5, s * 0.3, h * 0.5);
    ctx.save(); ctx.translate(x + s * 0.17, y - h * 0.5); ctx.rotate(-0.75);
    ctx.fillStyle = '#5d6630'; ctx.fillRect(0, -s * 0.09, s * 0.42, s * 0.08); ctx.fillRect(0, s * 0.01, s * 0.42, s * 0.08);
    ctx.fillStyle = '#e9ecef'; ctx.fillRect(s * 0.4, -s * 0.085, s * 0.05, s * 0.07); ctx.fillRect(s * 0.4, s * 0.015, s * 0.05, s * 0.07);
    ctx.restore();
    // radar mast + dish (the dish sweeps)
    const mx = x - s * 0.2, top = y - h - s * 0.35;
    ctx.strokeStyle = '#9aa1a8'; ctx.lineWidth = Math.max(1, s * 0.04); ctx.beginPath(); ctx.moveTo(mx, y); ctx.lineTo(mx, top); ctx.stroke();
    const sw = Math.cos(t * 2.2), dw = s * 0.22 * Math.max(0.15, Math.abs(sw));
    ctx.fillStyle = '#d7dde3'; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(mx, top, dw, s * 0.16, 0, 0, 6.283); ctx.fill(); ctx.stroke();
    ctx.fillStyle = cc; ctx.beginPath(); ctx.arc(mx + sw * dw * 0.3, top, Math.max(1, s * 0.035), 0, 6.283); ctx.fill();
  }
  // dashed range rings around your own AA sites while you're placing buildings or aiming a strike
  drawAACoverage(ctx, P) {
    if (!this.showAACoverage || !this.st) return;
    const R0 = (this.st?.players?.[this.myId]?.tech?.includes('flak') ? SIM.AA_RANGE_FLAK : SIM.AA_RANGE) ?? 14, zA = clamp(0.35 + this.detail * 0.65, 0, 1);
    ctx.setLineDash([8, 6]); ctx.lineWidth = 1.5;
    for (const [i, b] of this.st.buildings) {
      if (b.type !== 'aa' || b.owner !== this.myId) continue;
      const [x, y] = this.wxy(i); if (!this.boxInView(x - R0, y - R0, x + R0, y + R0)) continue;
      ctx.strokeStyle = `rgba(120,220,255,${(0.55 * zA).toFixed(3)})`; ctx.fillStyle = `rgba(120,220,255,${(0.06 * zA).toFixed(3)})`;
      ctx.beginPath(); let first = true;
      for (let k = 0; k <= 48; k++) { const a = k / 48 * 6.283, p = P(x + Math.cos(a) * R0, y + Math.sin(a) * R0, 0); if (!p) continue; first ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]); first = false; }
      ctx.fill(); ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  // AA site fires at an incoming raid: tracers and an interceptor trail, flak bursts in the air,
  // and if it hits, an airburst and a burning jet that spirals down and cracks on the ground
  flakFx(siteTile, targetTile, shot) {
    if (targetTile == null || targetTile < 0) return;
    const [tx, ty] = this.wxy(targetTile);
    let sx, sy;
    if (siteTile != null && siteTile >= 0) { [sx, sy] = this.wxy(siteTile); sx = this.nearX(sx, tx); }
    else { const a = Math.random() * 6.283; sx = tx + Math.cos(a) * 8; sy = ty + Math.sin(a) * 8; }
    const R = Math.random, f = { sx, sy, tx: tx + (R() - 0.5) * 1.5, ty: ty + (R() - 0.5) * 1.5, th: 3.2 + R() * 0.8, t: 0, dur: 1.1, shot: !!shot, tr: [], hit: false, bursts: 0 };
    this.flaks.push(f); if (this.flaks.length > 30) this.flaks.shift();
    this.onFx?.('flak');
  }
  stepFlak(dt) {
    const R = Math.random;
    for (const f of this.flaks) {
      f.t += dt; const k = clamp(f.t / f.dur, 0, 1);
      // interceptor position along a rising curve
      const mx = f.sx + (f.tx - f.sx) * k, my = f.sy + (f.ty - f.sy) * k, mh = 0.3 + (f.th - 0.3) * Math.sin(k * 1.5708);
      if (k < 1) { f.mx = mx; f.my = my; f.mh = mh; if (R() < 0.9) this.particles.push({ x: mx, y: my, h: mh, vx: 0, vy: 0, vh: 0.05, life: 1, decay: 0.9, color: 0.9, size: 0.22, kind: 'smoke', alpha: 0.6 }); }
      // tracer streams: short-lived dashes from the site into the sky around the target
      if (f.t < f.dur + 0.4 && R() < dt * 30) f.tr.push({ a: R() * 6.283, d: R() * 2, life: 0.25 });
      for (const t of f.tr) t.life -= dt;
      f.tr = f.tr.filter(t => t.life > 0);
      // flak bursts: black puffs with a quick flash at altitude
      if (f.t < f.dur + 0.5 && R() < dt * 9) {
        const bx = f.tx + (R() - 0.5) * 4, by = f.ty + (R() - 0.5) * 4, bh = f.th + (R() - 0.5) * 1.2;
        this.particles.push({ x: bx, y: by, h: bh, vx: 0, vy: 0, vh: 0, life: 1, decay: 5, color: '#ffd58a', size: 0.5, kind: 'flash' });
        this.particles.push({ x: bx, y: by, h: bh, vx: (R() - 0.5) * 0.2, vy: (R() - 0.5) * 0.2, vh: 0.05, life: 1, decay: 0.5, color: 0.08, size: 0.55, kind: 'smoke', alpha: 0.7 });
      }
      if (!f.hit && k >= 1) {
        f.hit = true;
        if (f.shot) {
          this.particles.push({ x: f.tx, y: f.ty, h: f.th, vx: 0, vy: 0, vh: 0, life: 1, decay: 2.2, color: '#ffb347', size: 1.6, kind: 'flash' });
          for (let q = 0; q < 18; q++) { const a = R() * 6.283, sp = R() * 2; this.particles.push({ x: f.tx, y: f.ty, h: f.th, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: (R() - 0.3) * 2, life: 1, decay: 1.2, color: R() < 0.5 ? '#ffd27a' : '#ff6b2d', size: 0.2 + R() * 0.25, kind: 'spark' }); }
          const ang = Math.atan2(f.ty - f.sy, f.tx - f.sx) + Math.PI + (R() - 0.5);
          this.wrecks.push({ x: f.tx, y: f.ty, h: f.th, vx: Math.cos(ang) * 2.5, vy: Math.sin(ang) * 2.5, vh: 0.4, ang, spin: (R() < 0.5 ? -1 : 1) * (3 + R() * 3), t: 0 });
          this.shake = Math.max(this.shake, 3);
        } else this.particles.push({ x: f.tx, y: f.ty, h: f.th, vx: 0, vy: 0, vh: 0, life: 1, decay: 4, color: '#ffe2a0', size: 0.8, kind: 'flash' });
      }
    }
    this.flaks = this.flaks.filter(f => f.t < f.dur + 0.8);
    for (const w of this.wrecks) {
      w.t += dt; w.vh -= 3.2 * dt; w.x += w.vx * dt; w.y += w.vy * dt; w.h += w.vh * dt; w.ang += w.spin * dt * 0.4;
      if (R() < 0.95) { this.particles.push({ x: w.x, y: w.y, h: w.h, vx: 0, vy: 0, vh: 0.2, life: 1, decay: 0.6, color: 0.12, size: 0.45, kind: 'smoke', alpha: 0.7 }); this.particles.push({ x: w.x, y: w.y, h: w.h, vx: 0, vy: 0, vh: 0, life: 1, decay: 4, color: R() < 0.5 ? '#ff8a2a' : '#ffcf4a', size: 0.3, kind: 'spark' }); }
      if (w.h <= 0) { w.dead = true; this.explosion(w.x, w.y, 0.8); this.fires.push({ x: w.x, y: w.y, until: performance.now() + 4000 }); this.onFx?.('crash'); }
    }
    this.wrecks = this.wrecks.filter(w => !w.dead && w.t < 6);
  }
  drawFlak(ctx, P) {
    if (!this.flaks.length && !this.wrecks.length) return;
    ctx.lineCap = 'round';
    for (const f of this.flaks) {
      const s0 = P(f.sx, f.sy, 0.3);
      if (s0 && f.tr.length) {
        ctx.strokeStyle = 'rgba(255,230,140,.85)'; ctx.lineWidth = 1.4; ctx.beginPath();
        for (const t of f.tr) {
          const ex = f.tx + Math.cos(t.a) * t.d, ey = f.ty + Math.sin(t.a) * t.d, u = 1 - t.life / 0.25;
          const a = P(f.sx + (ex - f.sx) * u, f.sy + (ey - f.sy) * u, 0.3 + (f.th - 0.3) * u), b = P(f.sx + (ex - f.sx) * Math.min(1, u + 0.12), f.sy + (ey - f.sy) * Math.min(1, u + 0.12), 0.3 + (f.th - 0.3) * Math.min(1, u + 0.12));
          if (a && b) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
        }
        ctx.stroke();
      }
      if (f.t < f.dur && f.mx !== undefined) {
        const m = P(f.mx, f.my, f.mh); if (m) {
          const r = clamp(m[2] * 0.25, 2, 7);
          ctx.fillStyle = 'rgba(255,240,200,1)'; ctx.beginPath(); ctx.arc(m[0], m[1], r, 0, 6.283); ctx.fill();
          ctx.fillStyle = 'rgba(255,150,60,.45)'; ctx.beginPath(); ctx.arc(m[0], m[1], r * 2.2, 0, 6.283); ctx.fill();
        }
      }
    }
    for (const w of this.wrecks) {
      const p = P(w.x, w.y, Math.max(0, w.h)); if (!p) continue;
      const s = clamp(p[2] * 1.8, 8, 60);
      this.drawPlane(ctx, p[0], p[1], s, w.ang, [60, 56, 52], false);
      ctx.fillStyle = 'rgba(255,140,40,.8)'; ctx.beginPath(); ctx.arc(p[0] - Math.cos(w.ang) * s * 0.3, p[1] - Math.sin(w.ang) * s * 0.3, s * 0.18, 0, 6.283); ctx.fill();
    }
    ctx.lineCap = 'butt';
  }

  // ---------- volcanoes ----------
  drawVolcanoes(ctx, P, list, det, time, dt, onScreen) {
    const vs = this.st?.volcanoes; if (!vs?.length) return;
    const R = Math.random, L = this._lift || 0;
    for (const v of vs) {
      const [tile, name, state] = v; if (tile == null || tile < 0 || !this.visTer[tile]) continue;
      const act = state === 'active' || state === 'erupting' || state === 2 || state === true ? 1 : 0;
      const [x, y] = this.wxy(tile); if (!this.inView(x, y)) continue;
      if (!act && det < 0.05) continue; // far out: only erupting volcanoes are worth drawing
      const p = P(x, y, 0); if (!onScreen(p)) continue;
      const s = clamp(p[2] * 2.4, 7, 56), a = clamp(0.35 + det, 0, 1);
      list.push({ y: p[1] + 0.5, f: () => this.drawCone(ctx, p, s, act, a, name, det, time) });
      const hs = (1 - L) * s * 0.6 / Math.max(0.5, p[2]) + L * 0.25;
      if (!act) { if (det > 0.2 && R() < dt * 0.8) this.smoke(x, y, hs, 1, 0.75, 0.45, 0.5, 1.4); continue; }
      if (det < 0.08) continue;
      if (R() < dt * 6) this.particles.push({ x: x + (R() - 0.5) * 0.4, y: y + (R() - 0.5) * 0.4, h: hs, vx: (R() - 0.5) * 0.3, vy: (R() - 0.5) * 0.3 - 0.1, vh: 2 + R() * 1.5, life: 1, decay: 0.22, color: 0.1, size: 0.6 + R() * 0.5, kind: 'stem', capH: hs + 6 + R() * 3 });
      if (R() < dt * 10) { const an = R() * 6.283, sp = R() * 1.4; this.particles.push({ x, y, h: hs, vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, vh: 3 + R() * 4, life: 1, decay: 0.8, color: R() < 0.5 ? '#ff5a1a' : '#ffc04a', size: 0.25 + R() * 0.3, kind: 'spark' }); }
    }
  }
  drawCone(ctx, p, s, act, a, name, det, time) {
    const [cx, cy] = p, L = this._lift || 0, ca = a * (1 - L * 0.8), h = s * 0.62, w = s * 0.6, top = cy - h * (1 - L * 0.85);
    ctx.save();
    if (ca > 0.03) {
      ctx.globalAlpha = ca;
      const g = ctx.createLinearGradient(cx - w, 0, cx + w, 0); g.addColorStop(0, '#2b211b'); g.addColorStop(0.45, '#5f4a39'); g.addColorStop(1, '#1d1612');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(cx - w, cy); ctx.quadraticCurveTo(cx - w * 0.35, cy - h * 0.55, cx - w * 0.17, cy - h); ctx.lineTo(cx + w * 0.17, cy - h); ctx.quadraticCurveTo(cx + w * 0.35, cy - h * 0.55, cx + w, cy); ctx.closePath(); ctx.fill();
      ctx.fillStyle = act ? '#2e231d' : 'rgba(228,232,238,.88)';
      ctx.beginPath(); ctx.moveTo(cx - w * 0.3, cy - h * 0.7); ctx.lineTo(cx - w * 0.17, cy - h); ctx.lineTo(cx + w * 0.17, cy - h); ctx.lineTo(cx + w * 0.3, cy - h * 0.7); ctx.lineTo(cx + w * 0.1, cy - h * 0.8); ctx.lineTo(cx - w * 0.05, cy - h * 0.68); ctx.closePath(); ctx.fill();
    }
    if (act) {
      const fl = 0.75 + 0.25 * Math.sin(time * 7 + cx);
      ctx.globalAlpha = a; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.2, s * 0.05);
      for (let k = -1; k <= 1; k++) { ctx.strokeStyle = `rgba(255,${100 + k * 30},30,${0.85 * fl})`; ctx.beginPath(); ctx.moveTo(cx + w * 0.08 * k, top); ctx.quadraticCurveTo(cx + w * 0.3 * k, top + h * 0.4, cx + w * 0.55 * k + w * 0.05, cy - h * 0.12 * (1 - L)); ctx.stroke(); }
      // crater glow sized to the cone (about 1.5 tiles), never a big orange blob when zoomed out
      const gR = Math.max(2, Math.min(s * 0.6, 3 + p[2] * 1.5) * fl);
      const gr = ctx.createRadialGradient(cx, top, 0, cx, top, gR); gr.addColorStop(0, 'rgba(255,230,150,.9)'); gr.addColorStop(0.3, 'rgba(255,110,30,.6)'); gr.addColorStop(1, 'rgba(255,60,10,0)');
      ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(cx, top, gR, 0, 6.283); ctx.fill();
    } else if (ca > 0.03) { ctx.globalAlpha = ca * 0.7; ctx.fillStyle = '#a3342a'; ctx.beginPath(); ctx.ellipse(cx, top, w * 0.15, w * 0.05, 0, 0, 6.283); ctx.fill(); }
    if (det > 0.45 && name) {
      ctx.globalAlpha = clamp((det - 0.45) * 3, 0, 1); ctx.font = '600 11px Inter,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      const t = (act ? '🌋 ' : '⛰ ') + name; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(t, cx, cy + 14); ctx.fillStyle = act ? '#ffb27a' : '#e8e2da'; ctx.fillText(t, cx, cy + 14);
    }
    ctx.restore();
  }
  eruptionFx(tile) {
    if (tile == null || tile < 0) return;
    this.disasterFx('volcano', tile);
    const [x, y] = this.wxy(tile), R = Math.random;
    this.flash(0.2);
    for (let k = 0; k < 34; k++) { const a = R() * 6.283, sp = 1 + R() * 2.5; this.particles.push({ x, y, h: 0.8, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 6 + R() * 5, life: 1, decay: 0.45, color: R() < 0.5 ? '#ff3d00' : '#ffb000', size: 0.5 + R() * 0.4, kind: 'spark' }); }
    this.rings.push({ x, y, r: 0, max: 7, color: '#6d6460', life: 1, speed: 0.7, width: 8 });
    for (let k = 0; k < 40; k++) { const a = R() * 6.283; setTimeout(() => this.puff(x, y, 0.2, R() < 0.6 ? '#5f5853' : '#7b726b', 1.1 + R() * 0.8, Math.cos(a) * (1 + R()), Math.sin(a) * (1 + R()), 0.15, 0.3, 0.6), R() * 1600); }
  }
  // a weapon hit a volcano: the mountain detonates (the land sinks a moment later via landSinkFx)
  cataclysmFx(tile) {
    if (tile == null || tile < 0) return;
    const [x, y] = this.wxy(tile), R = Math.random;
    this.eruptionFx(tile); this.flash(0.95); this.shake = Math.max(this.shake, 60);
    [[22, '#ffffff', 0], [16, '#ff8a3a', 200], [30, '#ffd9a8', 450], [40, '#9a8f88', 900]].forEach(([m, c, d]) => setTimeout(() => this.rings.push({ x, y, r: 0, max: m, color: c, life: 1, speed: 1.4, width: 6 }), d));
    this.particles.push({ x, y, h: 1, vx: 0, vy: 0, vh: 0, life: 1, decay: 1.2, color: '#ffb347', size: 6, kind: 'flash' });
    for (let k = 0; k < 90; k++) setTimeout(() => this.particles.push({ x: x + (R() - 0.5) * 1.5, y: y + (R() - 0.5) * 1.5, h: 1 + R(), vx: (R() - 0.5) * 0.4, vy: (R() - 0.5) * 0.4 - 0.1, vh: 4 + R() * 3, life: 1, decay: 0.16, color: 0.08, size: 1.6 + R(), kind: 'stem', capH: 14 + R() * 6 }), R() * 2500);
    for (let k = 0; k < 90; k++) { const a = R() * 6.283, sp = 2 + R() * 6; this.particles.push({ x, y, h: 1, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 3 + R() * 8, life: 1, decay: 0.5, color: R() < 0.5 ? '#ff4a10' : '#ffd060', size: 0.4 + R() * 0.6, kind: 'spark' }); }
    for (let k = 0; k < 12; k++) setTimeout(() => this.makeBolt(x + (R() - 0.5) * 5, y + (R() - 0.5) * 5, 16, 5), 300 + R() * 3500);
    const now = performance.now();
    for (let k = 0; k < 40; k++) { const a = R() * 6.283, d = R() * 6; this.fires.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, until: now + 6000 + R() * 6000 }); }
    this.onFx?.('cataclysm');
  }
  // the ground cracks open, collapses in dust and steam, the sea rushes in and a tsunami rolls out
  landSinkFx(tile, r = 6, tiles) {
    if (tile == null || tile < 0) return;
    const [x, y] = this.wxy(tile), R = Math.random, sample = [];
    r = r || 6;
    if (tiles?.length) for (let k = 0; k < Math.min(160, tiles.length); k++) sample.push(this.wxy(tiles[(R() * tiles.length) | 0]));
    else for (let k = 0; k < 120; k++) { const a = R() * 6.283, d = Math.sqrt(R()) * r; sample.push([x + Math.cos(a) * d, y + Math.sin(a) * d]); }
    let rr = r; if (tiles?.length) { let m = 0; for (const [tx, ty] of sample) m = Math.max(m, Math.hypot(tx - x, ty - y)); rr = Math.max(3, m + 1); }
    const cracks = [];
    for (let c = 0; c < 9; c++) {
      let a = R() * 6.283, px = x, py = y; const pts = [[px, py]], len = rr * (0.6 + R() * 0.5);
      for (let k = 0; k < 8; k++) { a += (R() - 0.5) * 0.9; px += Math.cos(a) * len / 8; py += Math.sin(a) * len / 8; pts.push([px, py]); }
      cracks.push(pts);
    }
    this.sinkAnims.push({ x, y, r: rr, t: 0, dur: 10, sample, cracks, acc: 0 });
    this.shake = Math.max(this.shake, 35);
  }
  stepSinks(dt) {
    const R = Math.random;
    for (const s of this.sinkAnims) {
      s.t += dt; const t = s.t;
      if (t < 4) this.shake = Math.max(this.shake, 10 * (1 - t / 4) + 3);
      s.acc += (t < 1 ? 30 : t < 4 ? 60 : t < 6 ? 20 : 0) * dt;
      while (s.acc >= 1) {
        s.acc -= 1; const [px, py] = s.sample[(R() * s.sample.length) | 0];
        if (t < 2.5 && R() < 0.6) this.puff(px, py, 0.1, R() < 0.5 ? '#7a6248' : '#5c4a39', 1 + R(), (R() - 0.5) * 0.5, (R() - 0.5) * 0.5, 0.6 + R() * 0.6, 0.4, 0.6);
        else this.puff(px, py, 0.1, R() < 0.7 ? '#f4f8fb' : '#cfe3ee', 0.8 + R() * 1.2, (R() - 0.5) * 0.3, (R() - 0.5) * 0.3, 1.2 + R() * 1.5, 0.35, 0.55);
        if (R() < 0.12) { // steam explosion where sea meets hot rock
          for (let k = 0; k < 8; k++) { const a = R() * 6.283, sp = R() * 1.2; this.particles.push({ x: px, y: py, h: 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 3 + R() * 3, life: 1, decay: 1, color: '#ffffff', size: 0.3, kind: 'spark' }); }
          this.rings.push({ x: px, y: py, r: 0, max: 1.6, color: '#ffffff', life: 0.8, speed: 3, width: 2 });
        }
        if (R() < 0.25) this.particles.push({ x: px, y: py, h: 0.6, vx: (R() - 0.5) * 2, vy: (R() - 0.5) * 2, vh: 1 + R() * 2.5, life: 1, decay: 1, color: R() < 0.5 ? '#3b2f25' : '#6b5643', size: 0.3, kind: 'spark' });
      }
      if (t > 3 && t < 8 && R() < dt * 30) {
        const rad = 0.5 + R() * s.r * 0.9, ang = R() * 6.283;
        this.particles.push({ kind: 'swirl', cx: s.x, cy: s.y, rad, ang, w: 2.2 / (0.6 + rad * 0.3), x: s.x + Math.cos(ang) * rad, y: s.y + Math.sin(ang) * rad, h: 0.05, vx: 0, vy: 0, vh: 0, life: 1, decay: 0.4, color: 0.9, tint: R() < 0.6 ? '#e8f6ff' : '#7fc4ee', size: 0.35 + R() * 0.4, alpha: 0.6 });
      }
    }
    this.sinkAnims = this.sinkAnims.filter(s => s.t < s.dur);
  }
  drawSinks(ctx, P) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const s of this.sinkAnims) {
      const t = s.t;
      if (t < 3.5) {
        const a = t < 0.6 ? t / 0.6 : 1 - (t - 0.6) / 2.9, grow = clamp(t / 1.2, 0, 1);
        for (const c of s.cracks) {
          const n = Math.max(2, Math.round(c.length * grow));
          for (const [lw, col] of [[6, `rgba(255,90,20,${0.35 * a})`], [2.2, `rgba(255,220,140,${0.9 * a})`]]) {
            ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.beginPath(); let st = false;
            for (let k = 0; k < n; k++) { const p = P(c[k][0], c[k][1], 0.05); if (!p) continue; st ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); st = true; }
            ctx.stroke();
          }
        }
      }
      if (t > 1.4 && t < 4.6) { const u = (t - 1.4) / 3.2, e = u * u * (3 - 2 * u); this.waveRing(ctx, P, s.x, s.y, s.r * 1.35 * (1 - e * 0.97), 1 - u * 0.4, -1, t); }
      for (const [t0, sp, al] of [[3.8, 2.6, 1], [4.6, 2.1, 0.7], [5.5, 1.7, 0.45]]) if (t > t0) {
        const u = t - t0, rr = s.r * 0.3 + u * sp * Math.max(2, s.r * 0.35), a = al * clamp(1 - u / (s.dur - t0), 0, 1);
        if (a > 0.02) this.waveRing(ctx, P, s.x, s.y, rr, a, 1, t);
      }
    }
    ctx.restore();
  }
  // a band of water with a white foam crest on the leading edge (dir 1 = outward, -1 = inward)
  waveRing(ctx, P, x, y, r, a, dir, t) {
    if (r < 0.2) return;
    const n = 56, pts = [], crest = []; let px = 0;
    for (let k = 0; k <= n; k++) {
      const an = k / n * 6.283, wob = 1 + Math.sin(an * 7 + t * 3) * 0.035, c = Math.cos(an), s = Math.sin(an);
      const p = P(x + c * r * wob, y + s * r * wob, 0.05); pts.push(p); if (p && !px) px = p[2];
      crest.push(P(x + c * (r * wob + dir * 0.35), y + s * (r * wob + dir * 0.35), 0.12));
    }
    const band = clamp((px || 4) * 1.2, 4, 40);
    const line = (L, lw, col) => { ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.beginPath(); let st = false; for (const p of L) { if (!p) { st = false; continue; } st ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); st = true; } ctx.stroke(); };
    line(pts, band, `rgba(20,90,170,${0.45 * a})`);
    line(pts, band * 0.55, `rgba(90,180,240,${0.6 * a})`);
    line(crest, Math.max(1.5, band * 0.18), `rgba(255,255,255,${0.9 * a})`);
    ctx.fillStyle = `rgba(255,255,255,${0.8 * a})`;
    for (let k = 0; k < 26; k++) { const an = Math.random() * 6.283, d = r + dir * Math.random() * 0.7; const p = P(x + Math.cos(an) * d, y + Math.sin(an) * d, 0.1); if (p) { const q = clamp(p[2] * 0.15, 1, 4); p && ctx.fillRect(p[0] - q / 2, p[1] - q / 2, q, q); } }
  }

  // ---------- Graviton Lance ----------
  // a blue-white beam drags across the ground and rips a molten trench that slowly cools
  gravlanceFx(tile) {
    if (tile == null || tile < 0) return;
    const [x, y] = this.wxy(tile), a = Math.random() * 6.283, len = 12;
    this.lances.push({ x0: x - Math.cos(a) * len / 2, y0: y - Math.sin(a) * len / 2, ux: Math.cos(a), uy: Math.sin(a), len, t: 0, sweep: 1.8, cool: 10, pts: [] });
    this.flash(0.35); this.shake = Math.max(this.shake, 16);
    this.rings.push({ x, y, r: 0, max: 9, color: '#b9e6ff', life: 1, speed: 2.2, width: 3 });
  }
  stepLances(dt, now) {
    const R = Math.random;
    for (const l of this.lances) {
      l.t += dt;
      if (l.t > l.sweep) continue;
      const s = clamp(l.t / l.sweep, 0, 1), cx = l.x0 + l.ux * l.len * s, cy = l.y0 + l.uy * l.len * s, last = l.pts[l.pts.length - 1];
      if (!last || Math.hypot(cx - last[0], cy - last[1]) > 0.4) {
        const j = (R() - 0.5) * 0.3; l.pts.push([cx - l.uy * j, cy + l.ux * j]);
        if (l.pts.length % 3 === 0) this.fires.push({ x: cx, y: cy, until: now + 4000 + R() * 4000 });
      }
      this.shake = Math.max(this.shake, 6);
      for (let k = 0; k < 5; k++) { const a = R() * 6.283, sp = 1 + R() * 2.5; this.particles.push({ x: cx, y: cy, h: 0.2, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 2 + R() * 3, life: 1, decay: 1.5, color: R() < 0.4 ? '#cfe9ff' : R() < 0.6 ? '#ffffff' : '#ffb14a', size: 0.2 + R() * 0.2, kind: 'spark' }); }
      if (R() < dt * 12) this.smoke(cx, cy, 0.3, 1, 0.15, 0.7, 0.9, 1.2);
    }
    this.lances = this.lances.filter(l => l.t < l.sweep + l.cool);
  }
  drawLances(ctx, P, time) {
    ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    for (const l of this.lances) {
      const heat = l.t < l.sweep ? 1 : clamp(1 - (l.t - l.sweep) / l.cool, 0, 1), scar = clamp(l.t / 0.4, 0, 1) * clamp((l.sweep + l.cool - l.t) / 2, 0, 1);
      const pp = l.pts.map(q => P(q[0], q[1], 0.03)), px = pp.find(q => q)?.[2] || 4, w = clamp(px * 0.6, 2, 24);
      const line = (lw, col) => { ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.beginPath(); let st = false; for (const p of pp) { if (!p) { st = false; continue; } st ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); st = true; } ctx.stroke(); };
      if (pp.length > 1) {
        line(w * 1.8, `rgba(25,18,15,${0.6 * scar})`);
        line(w * 2.6, `rgba(110,190,255,${0.22 * heat})`);
        line(w * 1.3, `rgba(255,110,30,${0.75 * heat * heat})`);
        line(w * 0.45, `rgba(255,240,200,${heat * heat * heat})`);
      }
      if (l.t < l.sweep + 0.15) {
        const s = clamp(l.t / l.sweep, 0, 1), cx = l.x0 + l.ux * l.len * s, cy = l.y0 + l.uy * l.len * s, g = P(cx, cy, 0); if (!g) continue;
        const sky = P(cx - 4, cy - 10, 40) || [g[0] + 40, -20], wb = clamp(g[2] * 0.7, 6, 40) * (0.8 + 0.2 * Math.sin(time * 70));
        for (const [lw, col] of [[wb * 2, 'rgba(120,190,255,.25)'], [wb, 'rgba(170,220,255,.6)'], [wb * 0.35, 'rgba(255,255,255,.95)']]) { ctx.lineWidth = lw; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(sky[0], sky[1]); ctx.lineTo(g[0], g[1]); ctx.stroke(); }
        const gr = ctx.createRadialGradient(g[0], g[1], 0, g[0], g[1], wb * 2.4); gr.addColorStop(0, 'rgba(255,255,255,.95)'); gr.addColorStop(0.35, 'rgba(150,215,255,.6)'); gr.addColorStop(1, 'rgba(120,190,255,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.ellipse(g[0], g[1], wb * 2.4, wb * 1.3, 0, 0, 6.283); ctx.fill();
      }
    }
    ctx.restore();
  }

  // ---------- Genesis Terraformer ----------
  landRiseFx(tile, r = 5) {
    if (tile == null || tile < 0) return;
    const [x, y] = this.wxy(tile), R = Math.random; r = r || 5;
    this.shake = Math.max(this.shake, 12); this.flash(0.15);
    for (let k = 0; k < 4; k++) setTimeout(() => {
      this.rings.push({ x, y, r: 0, max: r * (1.2 + k * 0.5), color: '#e8f6ff', life: 1, speed: 0.9, width: 4 });
      if (!k) this.rings.push({ x, y, r: 0, max: r, color: '#ff7a2a', life: 1, speed: 0.8, width: 6 });
    }, k * 500);
    for (let k = 0; k < 90; k++) setTimeout(() => { const a = R() * 6.283, d = Math.sqrt(R()) * r; this.puff(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.1, R() < 0.85 ? '#f4f8fb' : '#ffd0a8', 1 + R(), 0, 0, 1 + R(), 0.3, 0.55); }, R() * 4500);
    for (let k = 0; k < 30; k++) setTimeout(() => { const a = R() * 6.283, d = R() * r * 0.5, sp = R() * 0.8; this.particles.push({ x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, h: 0.1, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: 2 + R() * 2, life: 1, decay: 0.9, color: R() < 0.5 ? '#ff6a1a' : '#ffd27a', size: 0.3, kind: 'spark' }); }, R() * 2000);
  }

  // the sea breaks into a coastal crater: water rushes in from the shore side, steam boils off the hot rock
  craterLakeFx(tile, tiles) {
    if (tile == null || tile < 0) return;
    const [x, y] = this.wxy(tile), R = Math.random;
    const pts = (Array.isArray(tiles) && tiles.length ? tiles : [tile]).map(t => this.wxy(t));
    const sea = this.seaDir ? this.seaDir(x, y) : null; // direction toward open water, if known
    const sx = sea ? sea[0] : 0, sy = sea ? sea[1] : 0;
    this.shake = Math.max(this.shake, 5);
    for (let k = 0; k < 3; k++) setTimeout(() => this.rings.push({ x, y, r: 0, max: 2.5 + k, color: '#bfe8ff', life: 1, speed: 0.7, width: 3 }), k * 400);
    // a churning tongue of water racing in from the coast
    for (let k = 0; k < 60; k++) setTimeout(() => {
      const [px, py] = pts[(R() * pts.length) | 0], d = 1.5 + R() * 1.5;
      this.particles.push({ x: px + sx * d + (R() - 0.5), y: py + sy * d + (R() - 0.5), h: 0.15, vx: -sx * (1.5 + R()) + (R() - 0.5) * 0.4, vy: -sy * (1.5 + R()) + (R() - 0.5) * 0.4, vh: 0.4 + R() * 0.8, life: 1, decay: 1.1, color: R() < 0.6 ? '#dff4ff' : '#8fd0f0', size: 0.3 + R() * 0.25, kind: 'spark' });
    }, R() * 1800);
    // steam boiling off the hot crater floor
    for (let k = 0; k < 45; k++) setTimeout(() => { const [px, py] = pts[(R() * pts.length) | 0]; this.puff(px + (R() - 0.5), py + (R() - 0.5), 0.1, '#f2f7fa', 0.7 + R() * 0.7, (R() - 0.5) * 0.2, (R() - 0.5) * 0.2, 0.8 + R(), 0.35, 0.5); }, 600 + R() * 4000);
  }

  // per-frame stepping for the round 6 effects
  stepFx(dt, now) {
    this.stepMorph(now, dt); this.stepStrikes(dt); this.stepFlak(dt); this.stepLances(dt, now); this.stepSinks(dt);
    this._fresh = false;
  }

  // screens wider than the world (ultrawide, fully zoomed out): repeat towns and nation labels on the extra copies
  drawCopies(ctx, P, onScreen, det, c, fontsOk, labA) {
    const st = this.st;
    for (const wo of [-this.W, this.W]) {
      this._wo = wo; const list = [];
      for (const [i, b] of st.buildings) {
        const [x, y] = this.wxy(i); if (!this.inView(x, y)) continue; const p = P(x, y, 0); if (!onScreen(p)) continue;
        const col = b.owner >= 0 ? st.players[b.owner]?.color : null;
        list.push({ y: p[1], f: () => this.drawBuilding(ctx, p, b, col, det, c.tilt, i) });
      }
      list.sort((a, b) => a.y - b.y); for (const d of list) d.f();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const L of this.labels) {
        const p = st.players[L.p]; if (!p || !this.inView(L.x, L.y)) continue;
        const s = P(L.x, L.y, 0); if (!onScreen(s)) continue;
        const fs = clamp(L.size * s[2] * 0.16, 0, 34); if (fs < 7) continue;
        const lay = this.labelLayout(ctx, p.name, fs, L.size * s[2] * 1.25); if (!lay) continue;
        const spr = this.labelSprite(p.name, lay, p.id === this.myId, fontsOk);
        ctx.globalAlpha = labA; ctx.drawImage(spr.c, s[0] - spr.w / 2, s[1] - spr.h / 2, spr.w, spr.h);
      }
      ctx.globalAlpha = 1;
    }
    this._wo = 0;
  }

  frame(dt, time) {
    if (this.vw !== innerWidth || this.vh !== innerHeight) this.syncView();
    const ctx = this.ctx, c = this.cam, st = this.st, dpr = this.dpr, now = performance.now();
    if (this.target) {
      const t = this.target, k = 1 - Math.pow(0.004, dt);
      c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.z += (t.z - c.z) * k; c.tz = c.z;
      if (Math.abs(t.x - c.x) < 0.05 && Math.abs(t.z - c.z) < 0.01) this.target = null;
    } else if (Math.abs(c.tz - c.z) > 1e-4) {
      const k = 1 - Math.pow(0.0005, dt);
      c.z = Math.exp(Math.log(c.z) + (Math.log(c.tz) - Math.log(c.z)) * k);
    }
    c.tilt = this.tiltFor(c.z);
    if (this.anchor && !this.target) {
      for (let it = 0; it < 2; it++) { const w = this.unproject(this.anchor.sx, this.anchor.sy); c.x += this.anchor.w[0] - w[0]; c.y += this.anchor.w[1] - w[1]; }
      if (Math.abs(c.tz - c.z) < 1e-3) this.anchor = null;
    }
    this.clampCam();
    this.ox = 0; this.oy = 0;
    if (this.shake > 0) { this.ox = (Math.random() - 0.5) * this.shake; this.oy = (Math.random() - 0.5) * this.shake; this.shake *= Math.pow(0.03, dt); if (this.shake < 0.3) this.shake = 0; }
    const B = this._b = this.basis();
    this._lift = this.lift;
    this.computeView(B);
    if (this._labDirty && now - this._labT > 450) this.computeLabels(true);
    if (this.gl) {
      if (st && (this._palT = (this._palT || 0) + 1) % 15 === 1) this.gl.setPalette(st.players, this.myId);
      const ho = st && this.hover >= 0 ? st.owner[this.hover] : -2;
      this.gl.draw(c, [this.ox, this.oy], time, ho, c.tilt, B.f, this.lift);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (this.gl) ctx.clearRect(0, 0, this.vw, this.vh);
    else {
      this.flush(); ctx.fillStyle = '#071226'; ctx.fillRect(0, 0, this.vw, this.vh);
      const tx = this.vw / 2 - c.x * c.z + this.ox, ty = this.vh / 2 - c.y * c.z + this.oy;
      ctx.setTransform(dpr * c.z, 0, 0, dpr * c.z, dpr * tx, dpr * ty); ctx.imageSmoothingEnabled = c.z < 3; for (let k = -1; k <= 1; k++) { const L = (k * this.W - c.x) * c.z + this.vw / 2, R = L + this.W * c.z; if (R > -50 && L < this.vw + 50) ctx.drawImage(this.map, k * this.W, 0); }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    this.updateUnits(dt, now);
    this.stepFx(dt, now);
    const det = this.detail, sq = Math.cos(c.tilt) * 0.55 + 0.45;
    const P = (x, y, h) => this.project(x, y, h, B);
    const onScreen = p => p && p[0] > -80 && p[0] < this.vw + 80 && p[1] > -80 && p[1] < this.vh + 80;
    if (st) {
      const drawList = [];
      this.drawRails(ctx, P, det, time, drawList);
      this.drawProps(ctx, P, det, time, drawList);
      if (st.scorched.size && det > 0.2) for (const i of st.scorched) {
        if (Math.random() < 0.85) continue; const [x, y] = this.wxy(i); if (!this.inView(x, y)) continue;
        this.particles.push({ x: x + Math.random() - 0.5, y: y + Math.random() - 0.5, h: 0, vx: 0, vy: 0, vh: 0.5, life: 1, decay: 2.5, color: Math.random() < 0.5 ? '#ff7a1a' : '#ffc04a', size: 0.3, kind: 'spark' });
      }
      for (const [i, b] of st.buildings) {
        const [x, y] = this.wxy(i); if (!this.inView(x, y)) continue; const p = P(x, y, 0); if (!onScreen(p)) continue;
        const col = b.owner >= 0 ? st.players[b.owner]?.color : null;
        drawList.push({ y: p[1], f: () => this.drawBuilding(ctx, p, b, col, det, c.tilt, i) });
        if (b.type === 'port' && det > 0.1 && col) {
          const wtr = this.waterNear(i); if (wtr < 0) continue;
          const [wx, wy] = this.wxy(wtr);
          for (let k = 0; k < 3; k++) {
            const ph = time * (0.25 + k * 0.04) + k * 2.094 + (i % 7), rr = 1.2 + k * 0.45;
            const sx = wx + Math.cos(ph) * rr, sy = wy + Math.sin(ph) * rr * 0.8;
            const sp = P(sx, sy, 0); if (!onScreen(sp)) continue;
            const nx = P(sx - Math.sin(ph) * 0.3, sy + Math.cos(ph) * 0.24, 0);
            const ang = nx ? Math.atan2(nx[1] - sp[1], nx[0] - sp[0]) : 0;
            const ss = clamp(sp[2] * (k === 0 ? 1.7 : 1.2), 5, 55), a = clamp((det - 0.1) * 3, 0, 1);
            drawList.push({ y: sp[1], f: () => { ctx.globalAlpha = a; this.drawShip(ctx, sp[0], sp[1], ss, ang, col); ctx.globalAlpha = 1; } });
          }
        }
      }
      for (const [pid, tile, start, end] of st.ops || []) {
        if (pid !== this.myId) continue; const [x, y] = this.wxy(tile); const p = P(x, y, 0); if (!p) continue;
        const k = clamp((st.tick - start) / (end - start), 0, 1);
        drawList.push({ y: p[1] + 1, f: () => { ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.5)'; ctx.beginPath(); ctx.arc(p[0], p[1] - 4, 18, 0, 6.283); ctx.stroke(); ctx.strokeStyle = '#7bed9f'; ctx.beginPath(); ctx.arc(p[0], p[1] - 4, 18, -1.57, -1.57 + k * 6.283); ctx.stroke(); ctx.font = '700 11px Inter,sans-serif'; ctx.fillStyle = '#7bed9f'; ctx.textAlign = 'center'; ctx.fillText('BRIBING ' + Math.round(k * 100) + '%', p[0], p[1] + 28); } });
      }
      if (det > 0.02) {
        // cap unit sprites: keep the ones nearest the camera when a big war fills the screen
        const cand = this._ucand; cand.length = 0;
        for (const u of this.units.values()) for (const t of u.tanks) if (this.inView(t.x, t.y)) cand.push({ u, t, d: this.wrapDX(t.x - c.x) ** 2 + (t.y - c.y) ** 2 });
        if (cand.length > 250) { cand.sort((m, n) => m.d - n.d); cand.length = 250; }
        for (const { u, t } of cand) {
          const col = st.players[u.owner]?.color || [200, 200, 200]; const a = (u.alive ? 1 : clamp(1 - u.fade / 2, 0, 1)) * Math.min(1, det * 1.4);
          const p = P(t.x, t.y, 0); if (!onScreen(p)) continue;
          const s = clamp(p[2] * 1.5, 4, 70);
          const q = P(t.x + Math.cos(t.ang), t.y + Math.sin(t.ang), 0); const ang = q ? Math.atan2((q[1] - p[1]) / sq, q[0] - p[0]) : t.ang;
          if (u.kind === 'tank') drawList.push({ y: p[1], f: () => { ctx.globalAlpha = a; this.drawTank(ctx, p[0], p[1], s, ang, col, sq, t.muzzle); ctx.globalAlpha = 1; } });
          else drawList.push({ y: p[1], f: () => { ctx.globalAlpha = a; this.drawSquad(ctx, p[0], p[1], s * 0.8, ang, col, t.muzzle, u.kind === 'ranger'); ctx.globalAlpha = 1; } });
        }
      }
      for (const [id, owner, pos, troops] of st.boats) {
        const [x, y] = this.wxy(pos); let sh = this.ships.get(id);
        if (!sh) { sh = { x, y, ang: 0 }; this.ships.set(id, sh); }
        const dx = x - sh.x, dy = y - sh.y; if (Math.hypot(dx, dy) > 0.01) sh.ang = Math.atan2(dy, dx);
        sh.x += dx * Math.min(1, dt * 6); sh.y += dy * Math.min(1, dt * 6); sh.seen = now;
        const p = P(sh.x, sh.y, 0); if (!onScreen(p)) continue;
        const q = P(sh.x + Math.cos(sh.ang), sh.y + Math.sin(sh.ang), 0); const ang = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : sh.ang;
        const s = clamp(p[2] * 2, 6, 60), col = st.players[owner]?.color || [200, 200, 200];
        drawList.push({ y: p[1], f: () => { this.drawShip(ctx, p[0], p[1], s, ang, col); ctx.font = '700 11px Oswald,sans-serif'; ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.fillText(fmt(soldiers(troops)), p[0], p[1] - s * 0.6); } });
      }
      for (const [id, sh] of this.ships) if (now - sh.seen > 500) this.ships.delete(id);
      this.drawVolcanoes(ctx, P, drawList, det, time, dt, onScreen);
      drawList.sort((a, b) => a.y - b.y);
      for (const d of drawList) d.f();
      this.drawFronts(ctx, P, time);
      this.drawRegimeOps(ctx, P, time);
      this.drawAACoverage(ctx, P);
      for (const r of this.rings) {
        if (r.r <= 0 || !this.boxInView(r.x - r.r, r.y - r.r, r.x + r.r, r.y + r.r)) continue;
        // fewer segments for rings that are small on screen
        const n = clamp(Math.round(r.r * c.z * 0.25), 10, 40);
        ctx.strokeStyle = r.color; ctx.globalAlpha = Math.max(0, r.life); ctx.lineWidth = r.width || 2; ctx.beginPath();
        for (let k = 0; k <= n; k++) { const a = k / n * 6.283; const p = P(r.x + Math.cos(a) * r.r, r.y + Math.sin(a) * r.r, 0); if (!p) continue; k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const p of this.particles) {
        if (det < 0.1 && (p.kind === 'spark' || p.kind === 'dust') && p.size * c.z < 1.5) continue; // sub-pixel when zoomed out
        if (!this.inViewH(p.x, p.y, p.h)) continue;
        const s = P(p.x, p.y, p.h); if (!onScreen(s)) continue;
        const px = s[2];
        if (p.kind === 'smoke' || p.kind === 'stem' || p.kind === 'dust' || p.kind === 'swirl') {
          const g = typeof p.color === 'number' ? p.color : 0.3; const v = (40 + g * 140) | 0;
          ctx.globalAlpha = Math.min(1, p.life * (p.alpha ?? (p.kind === 'dust' ? 0.35 : 0.55)));
          ctx.fillStyle = p.tint || (p.kind === 'stem' && p.h < 1.5 ? `rgb(${v + 35},${v + 12},${v})` : `rgb(${v},${v},${v})`);
          ctx.beginPath(); ctx.arc(s[0], s[1], Math.max(1, p.size * px * (1.6 - p.life * 0.6)), 0, 6.283); ctx.fill();
        } else if (p.kind === 'flash') {
          const r = Math.max(2, p.size * px * (1.4 - p.life * 0.4));
          const g = ctx.createRadialGradient(s[0], s[1], 0, s[0], s[1], r); g.addColorStop(0, `rgba(255,255,230,${p.life})`); g.addColorStop(0.4, `rgba(255,190,90,${p.life * 0.8})`); g.addColorStop(1, 'rgba(255,90,20,0)');
          ctx.globalAlpha = 1; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(s[0], s[1], r, 0, 6.283); ctx.fill();
        } else {
          ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color; const r = Math.max(1, p.size * px * 0.5); ctx.fillRect(s[0] - r / 2, s[1] - r / 2, r, r);
        }
      }
      ctx.globalAlpha = 1;
      this.drawNukes(ctx, P, dt);
      const air = [...this.planes.map(p => ({ x: p.x, y: p.y, h: p.h, ang: p.ang || 0, owner: p.owner, big: false })), ...this.bombers.map(b => ({ x: b.x, y: b.y, h: 7, ang: b.ang, owner: b.owner, big: true })), ...this.jetList()];
      for (const a of air) {
        const g = P(a.x, a.y, 0), p = P(a.x, a.y, a.h); if (!onScreen(p)) continue;
        const q = P(a.x + Math.cos(a.ang), a.y + Math.sin(a.ang), a.h); const ang = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : a.ang;
        const s = clamp(p[2] * (a.big ? 3.2 : 1.8), a.big ? 16 : 8, a.big ? 140 : 70);
        const col = st.players[a.owner]?.color || [200, 200, 200];
        if (g) this.drawShadow(ctx, g[0], g[1], s * 0.9, ang, a.big);
        this.drawPlane(ctx, p[0], p[1], s, ang, col, a.big);
        if (a.big && Math.random() < 0.5) this.particles.push({ x: a.x - Math.cos(a.ang) * 1.5, y: a.y - Math.sin(a.ang) * 1.5, h: a.h, vx: 0, vy: 0, vh: 0, life: 1, decay: 0.8, color: 0.9, size: 0.25, kind: 'smoke' });
      }
      // ICBM trajectories: the whole arc dashed, the flown part glowing, a pulsing reticle and countdown on the target
      for (const m of this.missiles) {
        if (!m.nuke) continue;
        const k0 = Math.min(1, m.t / m.dur), n = 48, pts = [];
        for (let j = 0; j <= n; j++) { const k = j / n, q = P(m.x0 + (m.x1 - m.x0) * k, m.y0 + (m.y1 - m.y0) * k, 4 * m.peak * k * (1 - k)); pts.push(q); }
        const rgbc = m.threat ? '255,70,60' : (st.players[m.owner]?.color || [255, 200, 80]).map(v => v | 0).join(',');
        ctx.save(); ctx.lineCap = 'round';
        ctx.setLineDash([8, 7]); ctx.lineDashOffset = -time * 40; ctx.strokeStyle = `rgba(${rgbc},.6)`; ctx.lineWidth = 2.2;
        ctx.beginPath(); let on = false; for (let j = Math.floor(k0 * n); j <= n; j++) { const q = pts[j]; if (!q) { on = false; continue; } if (on) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); on = true; } } ctx.stroke(); ctx.setLineDash([]);
        for (const [w, a] of [[7, 0.18], [3.2, 0.55], [1.4, 0.95]]) {
          ctx.strokeStyle = w > 3 ? `rgba(${rgbc},${a})` : `rgba(255,245,220,${a})`; ctx.lineWidth = w;
          ctx.beginPath(); on = false; const end = Math.floor(k0 * n);
          for (let j = Math.max(0, end - 30); j <= end; j++) { const q = pts[j]; if (!q) { on = false; continue; } if (on) ctx.lineTo(q[0], q[1]); else { ctx.moveTo(q[0], q[1]); on = true; } }
          const hd = P(m.x, m.y, m.h); if (hd && on) ctx.lineTo(hd[0], hd[1]); ctx.stroke();
        }
        const g = P(m.x1, m.y1, 0);
        if (g) {
          const left = Math.max(0, m.dur - m.t), pulse = 0.5 + 0.5 * Math.sin(time * (left < 3 ? 14 : 6)), R0 = clamp(g[2] * 10, 16, 90);
          ctx.strokeStyle = `rgba(${rgbc},${0.5 + pulse * 0.5})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(g[0], g[1], R0, 0, 6.283); ctx.stroke();
          ctx.beginPath(); ctx.arc(g[0], g[1], R0 * (0.35 + 0.15 * pulse), 0, 6.283); ctx.stroke();
          ctx.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(g[0] + dx * R0 * 0.6, g[1] + dy * R0 * 0.6); ctx.lineTo(g[0] + dx * R0 * 1.25, g[1] + dy * R0 * 1.25); } ctx.stroke();
          ctx.font = '700 13px Oswald,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.75)';
          const txt = `☢ ${left.toFixed(1)}s`; ctx.strokeText(txt, g[0], g[1] - R0 - 10); ctx.fillStyle = `rgb(${rgbc})`; ctx.fillText(txt, g[0], g[1] - R0 - 10);
          ctx.textBaseline = 'alphabetic';
        }
        const hd = P(m.x, m.y, m.h);
        if (hd) { const gl = ctx.createRadialGradient(hd[0], hd[1], 0, hd[0], hd[1], 16); gl.addColorStop(0, 'rgba(255,255,235,1)'); gl.addColorStop(0.35, `rgba(${rgbc},.8)`); gl.addColorStop(1, `rgba(${rgbc},0)`); ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(hd[0], hd[1], 16, 0, 6.283); ctx.fill(); }
        ctx.restore();
      }
      for (const m of this.missiles) {
        const p = P(m.x, m.y, m.h); if (!onScreen(p)) continue;
        const q = P(m.x + (m.dx || 0) * 4, m.y + (m.dy || 0) * 4, m.h + (m.dh || 0) * 4);
        const ang = q ? Math.atan2(q[1] - p[1], q[0] - p[0]) : m.ang;
        const s = clamp(p[2] * (m.nuke ? 2.2 : m.abm ? 0.9 : 1.6), m.nuke ? 12 : m.abm ? 5 : 8, 70), col = m.abm ? [140, 210, 255] : st.players[m.owner]?.color || [220, 220, 220];
        ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(ang);
        const fl = ctx.createRadialGradient(-s * 0.55, 0, 0, -s * 0.55, 0, s * 0.45); fl.addColorStop(0, 'rgba(255,255,220,1)'); fl.addColorStop(0.4, 'rgba(255,170,60,.9)'); fl.addColorStop(1, 'rgba(255,90,20,0)');
        ctx.fillStyle = fl; ctx.beginPath(); ctx.ellipse(-s * 0.7, 0, s * 0.45 * (0.8 + Math.random() * 0.4), s * 0.14, 0, 0, 6.283); ctx.fill();
        ctx.fillStyle = '#e9ecef'; ctx.beginPath(); ctx.moveTo(s * 0.55, 0); ctx.lineTo(s * 0.3, -s * 0.09); ctx.lineTo(-s * 0.45, -s * 0.09); ctx.lineTo(-s * 0.45, s * 0.09); ctx.lineTo(s * 0.3, s * 0.09); ctx.closePath(); ctx.fill();
        ctx.fillStyle = rgb(col, 1); ctx.fillRect(-s * 0.1, -s * 0.09, s * 0.12, s * 0.18);
        ctx.fillStyle = '#5c636a'; ctx.beginPath(); ctx.moveTo(-s * 0.3, -s * 0.09); ctx.lineTo(-s * 0.5, -s * 0.25); ctx.lineTo(-s * 0.45, -s * 0.09); ctx.fill(); ctx.beginPath(); ctx.moveTo(-s * 0.3, s * 0.09); ctx.lineTo(-s * 0.5, s * 0.25); ctx.lineTo(-s * 0.45, s * 0.09); ctx.fill();
        ctx.restore();
      }
      for (const b of this.beams) {
        const g = P(b.x, b.y, 0); if (!g) continue;
        const k = b.t / b.dur, a = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
        const w = clamp(g[2] * b.r * 0.35, 10, 140) * (0.7 + 0.3 * Math.sin(b.t * 60));
        const gr = ctx.createLinearGradient(g[0] - w, 0, g[0] + w, 0);
        gr.addColorStop(0, 'rgba(120,240,255,0)'); gr.addColorStop(0.35, `rgba(150,245,255,${0.55 * a})`); gr.addColorStop(0.5, `rgba(255,255,255,${a})`); gr.addColorStop(0.65, `rgba(150,245,255,${0.55 * a})`); gr.addColorStop(1, 'rgba(120,240,255,0)');
        ctx.fillStyle = gr; ctx.fillRect(g[0] - w, 0, w * 2, g[1]);
        const gl2 = ctx.createRadialGradient(g[0], g[1], 0, g[0], g[1], w * 2.2); gl2.addColorStop(0, `rgba(255,255,255,${a})`); gl2.addColorStop(0.4, `rgba(140,240,255,${0.6 * a})`); gl2.addColorStop(1, 'rgba(140,240,255,0)');
        ctx.fillStyle = gl2; ctx.beginPath(); ctx.ellipse(g[0], g[1], w * 2.2, w * 1.2, 0, 0, 6.283); ctx.fill();
      }
      this.drawStrikes(ctx, P); this.drawFlak(ctx, P); this.drawLances(ctx, P, time); this.drawSinks(ctx, P);
      this.drawWeather(ctx, P, B, dt, time);
      const pulse = 0.5 + 0.5 * Math.sin(now / 260);
      for (const [id, pid, kind, tile, cost, deadline] of st?.crises || []) {
        if (pid !== this.myId || tile < 0) continue;
        const [x, y] = this.wxy(tile); const r = 6 + pulse * 1.5;
        ctx.strokeStyle = `rgba(255,60,60,${0.55 + 0.4 * pulse})`; ctx.lineWidth = 2.5 + pulse * 2; ctx.setLineDash([10, 6]);
        ctx.beginPath(); for (let k = 0; k <= 40; k++) { const a = k / 40 * 6.283; const p = P(x + Math.cos(a) * r, y + Math.sin(a) * r, 0); if (p) k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke(); ctx.setLineDash([]);
        const c = P(x, y, 0); if (onScreen(c)) { const left = Math.max(0, Math.ceil((deadline - st.tick) / 10)); ctx.font = '800 13px Inter,sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(`⚠ ${left}s`, c[0], c[1] - 22); ctx.fillStyle = '#ff6b6b'; ctx.fillText(`⚠ ${left}s`, c[0], c[1] - 22); }
      }
      const DEP_ICON = { oil: '🛢️', gold: '⛏️', rare: '💎', uranium: '☢️' }, DEP_COL = { oil: '255,190,80', gold: '255,215,90', rare: '120,230,255', uranium: '140,255,110' };
      for (const [tile, kind, until, holder] of st?.deposits || []) {
        const [x, y] = this.wxy(tile); if (!this.inView(x, y)) continue; const p = P(x, y, 0.4); if (!onScreen(p)) continue;
        const col = DEP_COL[kind] || '255,220,120', rr = clamp(p[2] * 1.4, 10, 34) * (1 + pulse * 0.25);
        const gl = ctx.createRadialGradient(p[0], p[1], 0, p[0], p[1], rr * 1.8); gl.addColorStop(0, `rgba(${col},${0.75})`); gl.addColorStop(0.45, `rgba(${col},${0.3 + pulse * 0.2})`); gl.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(p[0], p[1], rr * 1.8, 0, 6.283); ctx.fill();
        ctx.strokeStyle = `rgba(${col},${0.6 + pulse * 0.4})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(p[0], p[1], rr * 0.8, 0, 6.283); ctx.stroke();
        ctx.font = `${Math.round(clamp(rr, 14, 30))}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(DEP_ICON[kind] || '💰', p[0], p[1]);
        if (det > 0.3) {
          const left = Math.max(0, Math.ceil((until - st.tick) / 10)), txt = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
          ctx.font = '700 11px Inter,sans-serif'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.strokeText(txt, p[0], p[1] + rr + 6); ctx.fillStyle = `rgb(${col})`; ctx.fillText(txt, p[0], p[1] + rr + 6);
        }
        ctx.textBaseline = 'alphabetic';
      }
      // drag-to-push arrows: my active thrusts, plus the one being drawn
      for (const f of st.fronts || []) {
        const mine = f[1] === this.myId ? f[9] : f[2] === this.myId ? f[10] : 0;
        if (mine) this.drawPushArrow(ctx, P, mine[0] + 0.5, mine[1] + 0.5, mine[2] + 0.5, mine[3] + 0.5, time, false);
      }
      // my nuclear silos
      if (this.silos?.length) {
        ctx.font = `${Math.round(clamp(10 + this.detail * 12, 12, 22))}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const i of this.silos) { const [x, y] = this.wxy(i); if (!this.inView(x, y)) continue; const q = P(x, y, 0.4); if (!q) continue; ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.arc(q[0], q[1], 11, 0, 6.283); ctx.fill(); ctx.fillText('☢️', q[0], q[1]); }
        ctx.textBaseline = 'alphabetic';
      }
      if (this.pushPreview) { const q = this.pushPreview; this.drawPushArrow(ctx, P, q.ax, q.ay, q.bx, q.by, time, true, q.ok); }
      if (this.hover >= 0) {
        const [x, y] = this.wxy(this.hover);
        const r = this.aimRadius || 1.2; ctx.strokeStyle = this.aimRadius ? 'rgba(255,60,60,.95)' : 'rgba(255,255,255,.85)'; ctx.lineWidth = this.aimRadius ? 2.5 : 1.5;
        ctx.beginPath(); for (let k = 0; k <= 32; k++) { const a = k / 32 * 6.283; const p = P(x + Math.cos(a) * r, y + Math.sin(a) * r, 0); if (p) k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke();
      }
      const labA = 1 - det * 0.55;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      const fontsOk = !document.fonts || document.fonts.status === 'loaded';
      for (const L of this.labels) {
        const p = st.players[L.p]; if (!p) continue;
        if (!this.inView(L.x, L.y)) continue;
        const s = P(L.x, L.y, 0); if (!onScreen(s)) continue;
        let fs = clamp(L.size * s[2] * 0.16, 0, 34);
        if (fs < 7) continue;
        // full nation name, never cut: shrink, then wrap onto two lines, else hide at this zoom
        const lay = this.labelLayout(ctx, p.name, fs, L.size * s[2] * 1.25);
        if (!lay) continue;
        const spr = this.labelSprite(p.name, lay, p.id === this.myId, fontsOk);
        const tt = fmt(soldiers(p.troops)), tspr = this.troopSprite(tt, lay.fs, fontsOk);
        const w = Math.max(spr.w, tspr.w), h = spr.h + tspr.h * 0.8;
        // keep the whole label on screen
        const cx = clamp(s[0], w / 2 + 4, this.vw - w / 2 - 4), top = clamp(s[1] - h / 2, 4, this.vh - h - 4);
        ctx.globalAlpha = labA;
        ctx.drawImage(spr.c, cx - spr.w / 2, top, spr.w, spr.h);
        ctx.drawImage(tspr.c, cx - tspr.w / 2, top + spr.h * 0.92, tspr.w, tspr.h);
      }
      ctx.globalAlpha = 1;
      if (this.view.x1 - this.view.x0 > this.W * 0.98) this.drawCopies(ctx, P, onScreen, det, c, fontsOk, labA);
      for (const f of this.floaters) {
        const s = P(f.x, f.y, 0); if (!s) continue;
        const sy = s[1] - (1 - f.life) * 60;
        ctx.globalAlpha = Math.min(1, f.life * 2);
        ctx.font = `700 ${f.big ? 26 : 16}px Oswald, Impact, sans-serif`;
        ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.strokeText(f.text, s[0], sy); ctx.fillStyle = f.color; ctx.fillText(f.text, s[0], sy);
      }
      ctx.globalAlpha = 1;
    }
    this.drawTints(ctx, dt);
    const vk = this.vw + 'x' + this.vh;
    if (this._vigK !== vk) {
      this._vigK = vk;
      const g = ctx.createRadialGradient(this.vw / 2, this.vh / 2, Math.min(this.vw, this.vh) * 0.45, this.vw / 2, this.vh / 2, Math.max(this.vw, this.vh) * 0.75);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.42)'); this._vig = g;
      const w = ctx.createRadialGradient(this.vw / 2, this.vh / 2, Math.min(this.vw, this.vh) * 0.35, this.vw / 2, this.vh / 2, Math.max(this.vw, this.vh) * 0.72);
      w.addColorStop(0, 'rgba(150,175,205,0)'); w.addColorStop(0.6, 'rgba(150,175,205,0.08)'); w.addColorStop(1, 'rgba(185,205,230,0.5)'); this._wvig = w;
    }
    ctx.fillStyle = this._vig; ctx.fillRect(0, 0, this.vw, this.vh);
    if (this.flashA > 0) { ctx.fillStyle = `rgba(255,250,235,${this.flashA})`; ctx.fillRect(0, 0, this.vw, this.vh); this.flashA = Math.max(0, this.flashA - dt * 0.8); }

    for (const p of this.particles) {
      p.x += p.vx * dt; p.y += p.vy * dt; p.h += p.vh * dt;
      if (p.kind === 'swirl') { p.ang += p.w * dt; p.rad = Math.max(0.3, p.rad - dt * 0.4); p.x = p.cx + Math.cos(p.ang) * p.rad; p.y = p.cy + Math.sin(p.ang) * p.rad; }
      if (p.kind === 'spark') { p.vh -= 6 * dt; if (p.h < 0) { p.h = 0; p.vh *= -0.3; p.vx *= 0.6; p.vy *= 0.6; } }
      if (p.kind === 'stem' && p.h > p.capH) { p.vh *= 0.2; p.vx *= 1.02; p.vy *= 1.02; p.vx += (Math.random() - 0.5) * 0.4 * dt; p.vy += (Math.random() - 0.5) * 0.4 * dt; p.size *= 1 + dt * 0.25; }
      p.vx *= 1 - dt * 0.5; p.vy *= 1 - dt * 0.5;
      p.life -= dt * p.decay;
    }
    { const ps = this.particles; let n = 0; for (let k = 0; k < ps.length; k++) if (ps[k].life > 0) ps[n++] = ps[k]; ps.length = n; }
    if (this.particles.length > 2500) this.particles.splice(0, this.particles.length - 2500);
    for (const f of this.floaters) f.life -= dt * 0.6;
    this.floaters = this.floaters.filter(f => f.life > 0);
    if (this.floaters.length > 40) this.floaters.splice(0, this.floaters.length - 40);
    for (const r of this.rings) { r.r += (r.max - r.r) * dt * (r.speed || 3); r.life -= dt * 0.7; }
    this.rings = this.rings.filter(r => r.life > 0);
    if (this.rings.length > 120) this.rings.splice(0, this.rings.length - 120);
  }
}

function star(ctx, x, y, r) { ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -1.5708 + k * Math.PI / 5, rr = k % 2 ? r * 0.45 : r; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); }

export function fmt(n) {
  n = Math.floor(n); const a = Math.abs(n);
  if (a >= 1e18) return (n / 1e18).toFixed(2) + 'Qi';
  if (a >= 1e15) return (n / 1e15).toFixed(2) + 'Q';
  if (a >= 1e12) return (n / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return (n / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (n / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return (n / 1e3).toFixed(1) + 'K';
  return n.toLocaleString('en-US');
}
installCityArt(Renderer);
