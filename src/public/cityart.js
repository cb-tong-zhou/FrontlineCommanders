// City art, rail networks, trains and countryside detail for the map overlay.
// Everything here is deterministic per tile (no screen-space randomness), so nothing flickers
// while the camera pans or zooms; the only motion is driven by the clock.
import { T } from './world.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const hash = (i, k = 0) => { const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
const shade = (c, k, a = 1) => `rgba(${clamp(c[0] * k, 0, 255) | 0},${clamp(c[1] * k, 0, 255) | 0},${clamp(c[2] * k, 0, 255) | 0},${a})`;
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const REGIME_ROOF = [70, 62, 84], REGIME_WALL = [150, 146, 150];
const WALLS = [[214, 204, 186], [196, 182, 160], [226, 218, 204], [178, 170, 160], [205, 190, 170]];
const GLASS = [120, 170, 210];
// where each improvement sits around the city core (angle in radians)
const SPOT = { industry: 2.6, finance: 0.2, university: 4.2, barracks: 3.4, hospital: 5.0, plaza: 1.2, aa: 5.7, harbor: 1.9, rail: 3.0, spaceport: 4.7, arcology: 0.75 };

export function installCityArt(Renderer) {
  const P = Renderer.prototype;

  // one extruded block: front face, shaded side, lit roof, optional windows
  P._box = function (ctx, X, Y, w, d, H, wall, roof, win, glass, seed = 0) {
    const sx = d * 0.55, sy = d * 0.35;
    ctx.fillStyle = shade(wall, 0.62); // side
    ctx.beginPath(); ctx.moveTo(X + w / 2, Y); ctx.lineTo(X + w / 2 + sx, Y - sy); ctx.lineTo(X + w / 2 + sx, Y - sy - H); ctx.lineTo(X + w / 2, Y - H); ctx.fill();
    ctx.fillStyle = glass ? shade(wall, 0.92) : shade(wall, 0.85); // front
    ctx.fillRect(X - w / 2, Y - H, w, H);
    ctx.fillStyle = shade(roof, 1.05); // roof
    ctx.beginPath(); ctx.moveTo(X - w / 2, Y - H); ctx.lineTo(X + w / 2, Y - H); ctx.lineTo(X + w / 2 + sx, Y - sy - H); ctx.lineTo(X - w / 2 + sx, Y - sy - H); ctx.fill();
    if (glass) { ctx.fillStyle = 'rgba(255,255,255,.22)'; ctx.fillRect(X - w / 2, Y - H, w * 0.22, H); }
    if (win && H > 7 && w > 4) {
      const rows = Math.min(14, Math.floor(H / 4)), cols = w > 9 ? 3 : 2;
      ctx.fillStyle = glass ? 'rgba(220,240,255,.55)' : 'rgba(255,224,150,.75)';
      for (let r = 0; r < rows; r++) for (let q = 0; q < cols; q++) {
        if (hash(seed * 97 + r * 13 + q, 2) < 0.35) continue;
        ctx.fillRect(X - w / 2 + (q + 0.6) * w / (cols + 0.4) - w * 0.06, Y - H + 2 + r * (H - 3) / rows, Math.max(1, w * 0.12), Math.max(1, H / rows * 0.4));
      }
    }
  };

  // chimney smoke without particles: a few puffs on a loop, phase locked to the tile
  P._smokeCol = function (ctx, x, y, u, time, seed, dark = 0.45) {
    for (let k = 0; k < 4; k++) {
      const ph = (time * 0.35 + k / 4 + seed) % 1;
      const r = u * (0.18 + ph * 0.5), a = (1 - ph) * 0.45;
      ctx.fillStyle = `rgba(${(120 * (1 - dark) + 60) | 0},${(120 * (1 - dark) + 60) | 0},${(125 * (1 - dark) + 62) | 0},${a})`;
      ctx.beginPath(); ctx.arc(x + ph * u * 0.9 * this.wind[0], y - ph * u * 2.2, r, 0, 6.283); ctx.fill();
    }
  };

  // signature landmark for each improvement
  P._landmark = function (ctx, k, lvl, X, Y, u, L, col, time, seed) {
    const g = 0.8 + 0.12 * lvl;
    switch (k) {
      case 'industry': {
        this._box(ctx, X, Y, u * 1.3 * g, u * 0.8, u * 0.45 * L, [120, 110, 100], [90, 84, 78], false);
        for (let q = 0; q < Math.min(3, lvl + 1); q++) {
          const cx = X - u * 0.4 + q * u * 0.38, top = Y - u * (0.95 + 0.15 * q) * L;
          ctx.fillStyle = '#6b5048'; ctx.fillRect(cx - u * 0.07, top, u * 0.14, Y - top - u * 0.1);
          ctx.fillStyle = '#c0392b'; ctx.fillRect(cx - u * 0.07, top, u * 0.14, u * 0.08);
          this._smokeCol(ctx, cx, top, u, time, seed + q * 0.31);
        }
        break;
      }
      case 'finance': {
        const H = u * (1.6 + 0.5 * lvl) * L;
        this._box(ctx, X, Y, u * 0.55, u * 0.45, H, [230, 200, 120], [255, 220, 130], true, true);
        ctx.strokeStyle = '#ffe9a0'; ctx.lineWidth = Math.max(1, u * 0.05); ctx.beginPath(); ctx.moveTo(X + u * 0.12, Y - H - u * 0.15); ctx.lineTo(X + u * 0.12, Y - H - u * 0.6); ctx.stroke();
        break;
      }
      case 'university': {
        this._box(ctx, X, Y, u * 1.1, u * 0.6, u * 0.4 * L, [226, 216, 196], [170, 80, 60], false);
        ctx.fillStyle = '#7fb2c8'; ctx.beginPath(); ctx.arc(X + u * 0.1, Y - u * 0.4 * L - u * 0.12, u * (0.26 + 0.04 * lvl), Math.PI, 0); ctx.fill();
        ctx.fillStyle = '#ece6d6'; for (let q = 0; q < 4; q++) ctx.fillRect(X - u * 0.45 + q * u * 0.28, Y - u * 0.36 * L, u * 0.07, u * 0.34 * L);
        break;
      }
      case 'barracks': {
        for (let q = 0; q < lvl; q++) this._box(ctx, X - u * 0.35 + q * u * 0.4, Y + q * u * 0.12, u * 0.6, u * 0.4, u * 0.22 * L, [104, 112, 72], [82, 92, 56], false);
        ctx.strokeStyle = '#ddd'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X + u * 0.6, Y); ctx.lineTo(X + u * 0.6, Y - u * 0.9 * L); ctx.stroke();
        ctx.fillStyle = col ? shade(col, 1) : '#555'; ctx.fillRect(X + u * 0.6, Y - u * 0.9 * L, u * 0.32, u * 0.18);
        break;
      }
      case 'hospital': {
        this._box(ctx, X, Y, u * 0.9, u * 0.6, u * (0.5 + 0.15 * lvl) * L, [240, 240, 238], [210, 214, 220], true);
        const cy = Y - u * (0.3 + 0.07 * lvl) * L;
        ctx.fillStyle = '#e53935'; ctx.fillRect(X - u * 0.05, cy - u * 0.16, u * 0.1, u * 0.32); ctx.fillRect(X - u * 0.16, cy - u * 0.05, u * 0.32, u * 0.1);
        break;
      }
      case 'plaza': {
        ctx.fillStyle = 'rgba(80,150,70,.85)'; ctx.beginPath(); ctx.ellipse(X, Y, u * 0.8, u * 0.42, 0, 0, 6.283); ctx.fill();
        ctx.fillStyle = 'rgba(220,210,180,.9)'; ctx.beginPath(); ctx.ellipse(X, Y, u * 0.35, u * 0.18, 0, 0, 6.283); ctx.fill();
        for (let q = 0; q < 5; q++) { const a = q * 1.26 + seed * 6, tx = X + Math.cos(a) * u * 0.6, ty = Y + Math.sin(a) * u * 0.3; ctx.fillStyle = '#2f6b2a'; ctx.beginPath(); ctx.arc(tx, ty - u * 0.12, u * 0.12, 0, 6.283); ctx.fill(); }
        const H = u * (0.6 + 0.25 * lvl) * L; ctx.fillStyle = '#f4ecd8'; ctx.beginPath(); ctx.moveTo(X - u * 0.06, Y); ctx.lineTo(X, Y - H); ctx.lineTo(X + u * 0.06, Y); ctx.fill();
        ctx.fillStyle = col ? shade(col, 1) : '#aaa'; ctx.beginPath(); ctx.arc(X, Y - H, u * 0.06, 0, 6.283); ctx.fill();
        break;
      }
      case 'aa': {
        this._box(ctx, X, Y, u * 0.4, u * 0.3, u * 0.25 * L, [110, 120, 110], [90, 100, 90], false);
        const a = time * 1.6 + seed * 6, cy = Y - u * 0.45 * L;
        ctx.strokeStyle = '#d8dde2'; ctx.lineWidth = Math.max(1, u * 0.06);
        ctx.beginPath(); ctx.ellipse(X, cy, u * 0.32 * Math.abs(Math.cos(a)) + 0.5, u * 0.22, 0, 0, 6.283); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(X, cy); ctx.lineTo(X + Math.cos(a) * u * 0.25, cy - u * 0.15); ctx.stroke();
        break;
      }
      case 'harbor': {
        ctx.strokeStyle = '#e0a030'; ctx.lineWidth = Math.max(1, u * 0.07);
        for (let q = 0; q < lvl; q++) { const cx = X + q * u * 0.35; ctx.beginPath(); ctx.moveTo(cx, Y); ctx.lineTo(cx, Y - u * 1.1 * L); ctx.lineTo(cx - u * 0.55, Y - u * 0.95 * L); ctx.stroke(); }
        const cc = [[200, 70, 60], [60, 120, 190], [230, 180, 60]];
        for (let q = 0; q < 3; q++) { ctx.fillStyle = shade(cc[q], 1); ctx.fillRect(X - u * 0.6 + q * u * 0.22, Y - u * 0.18, u * 0.2, u * 0.16); }
        break;
      }
      case 'rail': {
        this._box(ctx, X, Y, u * 1.2, u * 0.5, u * 0.25 * L, [150, 110, 90], [70, 74, 86], false);
        ctx.strokeStyle = '#3c4150'; ctx.lineWidth = Math.max(1, u * 0.1); ctx.beginPath(); ctx.arc(X, Y - u * 0.25 * L, u * 0.5, Math.PI, 0); ctx.stroke();
        break;
      }
      case 'spaceport': {
        const H = u * (1.8 + 0.3 * lvl) * L;
        ctx.fillStyle = '#8a8f98'; ctx.fillRect(X + u * 0.18, Y - H * 1.05, u * 0.1, H * 1.05);
        ctx.fillStyle = '#f2f2f2'; ctx.beginPath(); ctx.moveTo(X - u * 0.1, Y); ctx.lineTo(X - u * 0.1, Y - H * 0.8); ctx.quadraticCurveTo(X, Y - H * 1.1, X + u * 0.1, Y - H * 0.8); ctx.lineTo(X + u * 0.1, Y); ctx.fill();
        ctx.fillStyle = col ? shade(col, 1) : '#c33'; ctx.fillRect(X - u * 0.1, Y - H * 0.45, u * 0.2, u * 0.12);
        if (hash(seed * 1000, Math.floor(time / 9)) < 0.35) this._smokeCol(ctx, X, Y, u * 1.3, time * 1.6, seed, 0.1);
        break;
      }
      case 'arcology': {
        const tiers = 3 + lvl;
        for (let q = 0; q < tiers; q++) {
          const w = u * (1.5 - q * 0.22), H = u * 0.3 * L;
          this._box(ctx, X, Y - q * H, w, w * 0.6, H, [200, 215, 205], [90, 170, 100], true, true);
        }
        break;
      }
    }
  };

  P._capitol = function (ctx, x, y, u, L, ct, col, time, seed) {
    const gold = '#f1d27a', white = [235, 232, 222];
    // stage 1: capitol building with a dome
    this._box(ctx, x, y + u * 0.35, u * 2.2, u * 1.1, u * 0.55 * L, white, [200, 196, 186], true);
    ctx.fillStyle = '#efece2'; ctx.beginPath(); ctx.ellipse(x, y + u * 0.35 - u * 0.55 * L, u * 0.5, u * 0.5 * L, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = gold; ctx.fillRect(x - u * 0.04, y + u * 0.35 - u * (1.05 + 0.25) * L, u * 0.08, u * 0.25 * L);
    if (ct >= 2) { // grand boulevard: obelisk and a ring of avenues
      ctx.strokeStyle = 'rgba(241,210,122,.55)'; ctx.lineWidth = Math.max(1, u * 0.06); ctx.beginPath(); ctx.ellipse(x, y, u * 3.2, u * 1.55, 0, 0, 6.283); ctx.stroke();
      ctx.fillStyle = '#e9e4d4'; ctx.beginPath(); ctx.moveTo(x - u * 1.6 - u * 0.12, y + u * 0.9); ctx.lineTo(x - u * 1.6, y + u * 0.9 - u * 2.2 * L); ctx.lineTo(x - u * 1.6 + u * 0.12, y + u * 0.9); ctx.fill();
    }
    if (ct >= 3) { // skyline of power: twin towers
      for (const dx of [1.5, 2.1]) this._box(ctx, x + u * dx, y - u * 0.3, u * 0.45, u * 0.4, u * (3.4 + dx * 0.3) * L, [120, 150, 180], [170, 200, 220], true, true, seed + dx * 10);
    }
    if (ct >= 4) { // arcology spire
      const H = u * 5.2 * L;
      ctx.fillStyle = '#cfe8d6'; ctx.beginPath(); ctx.moveTo(x - u * 0.55, y - u * 0.9); ctx.lineTo(x, y - u * 0.9 - H); ctx.lineTo(x + u * 0.55, y - u * 0.9); ctx.fill();
      ctx.strokeStyle = 'rgba(90,170,100,.8)'; ctx.lineWidth = Math.max(1, u * 0.05);
      for (let q = 1; q < 6; q++) { const hy = y - u * 0.9 - H * q / 6, w = u * 0.55 * (1 - q / 6); ctx.beginPath(); ctx.moveTo(x - w, hy); ctx.lineTo(x + w, hy); ctx.stroke(); }
    }
    if (ct >= 5) { // world capital: a beacon and a halo
      const top = y - u * 0.9 - u * 5.2 * L, pulse = 0.6 + 0.4 * Math.sin(time * 2 + seed);
      const g = ctx.createLinearGradient(x, top, x, top - u * 9); g.addColorStop(0, `rgba(255,240,180,${0.55 * pulse})`); g.addColorStop(1, 'rgba(255,240,180,0)');
      ctx.fillStyle = g; ctx.fillRect(x - u * 0.18, top - u * 9, u * 0.36, u * 9);
      ctx.strokeStyle = `rgba(255,224,130,${0.5 + 0.3 * pulse})`; ctx.lineWidth = Math.max(1, u * 0.08); ctx.beginPath(); ctx.ellipse(x, top + u * 0.8, u * 1.3, u * 0.4, 0, 0, 6.283); ctx.stroke();
      ctx.fillStyle = col ? `rgb(${col.join(',')})` : gold; ctx.beginPath(); ctx.arc(x, top, u * 0.22, 0, 6.283); ctx.fill();
    }
  };

  // the city itself: a skyline that grows with level and modernizes with the calendar
  P.drawCity = function (ctx, x, y, s, b, col, tilt, i, alpha) {
    const lvl = b.lvl || 1, imp = b.imp || {}, year = 2000 + ((this.st?.year || 2000) - 2000) * 120 / 365, time = performance.now() / 1000;
    const L = 0.4 + tilt * 0.95, regime = !col;
    const roof = regime ? REGIME_ROOF : mixc(col, [60, 60, 60], 0.25);
    const modern = clamp((year - 2015) / 45, 0, 1);
    ctx.globalAlpha = alpha;
    // ground: soft shadow and a district plate in the owner's colour
    const R = s * (0.42 + 0.035 * Math.min(lvl, 12));
    ctx.fillStyle = 'rgba(0,0,0,.28)'; ctx.beginPath(); ctx.ellipse(x, y + s * 0.04, R * 1.25, R * 0.62, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = regime ? 'rgba(70,64,84,.35)' : shade(col, 0.5, 0.3); ctx.beginPath(); ctx.ellipse(x, y, R * 1.1, R * 0.52, 0, 0, 6.283); ctx.fill();
    const fortL = imp.fort || 0;
    if (fortL) { ctx.strokeStyle = '#8d8a80'; ctx.lineWidth = Math.max(1.5, s * 0.035 * (1 + fortL * 0.5)); ctx.beginPath(); ctx.ellipse(x, y, R * 1.35, R * 0.68, 0, Math.PI, 2 * Math.PI); ctx.stroke(); }
    const items = [];
    const n = clamp(3 + Math.floor(lvl * 1.1), 3, 14);
    for (let k = 0; k < n; k++) {
      const a = k * 2.39996 + hash(i, 1) * 6.28, r = k ? R * (0.25 + 0.75 * Math.sqrt(k / n)) * (0.8 + 0.3 * hash(i, k + 3)) : 0;
      const bx = x + Math.cos(a) * r, by = y + Math.sin(a) * r * 0.5;
      const central = 1 - r / (R + 1e-6) * 0.65;
      const tower = modern > 0.2 && lvl >= 4 && hash(i, k + 40) < modern * 0.6 * central;
      const H = s * (0.14 + 0.045 * lvl) * central * (0.65 + 0.7 * hash(i, k + 11)) * (tower ? 1.8 : 1) * L;
      const w = s * (tower ? 0.13 : 0.16 + 0.07 * hash(i, k + 21));
      const wall = regime ? REGIME_WALL : tower ? GLASS : WALLS[(hash(i, k + 31) * WALLS.length) | 0];
      items.push({ y: by, f: () => this._box(ctx, bx, by, w, w * 0.8, Math.max(2, H), wall, tower ? [170, 200, 220] : roof, s > 26, tower, i * 16 + k) });
    }
    for (const [k, v] of Object.entries(imp)) {
      if (!v || k === 'fort' || SPOT[k] === undefined) continue;
      const a = SPOT[k] + hash(i, 7) * 0.4, r = R * 1.05, lx = x + Math.cos(a) * r, ly = y + Math.sin(a) * r * 0.5;
      items.push({ y: ly, f: () => this._landmark(ctx, k, v, lx, ly, s * 0.22, L, col, time, hash(i, k.length)) });
    }
    // the Grand Capital: a landmark per stage, from a domed capitol to a glowing world tower
    const ct = b.capital ? b.ctier || 0 : 0;
    if (ct) {
      const u = s * 0.26;
      items.push({ y: y + 0.1, f: () => this._capitol(ctx, x, y, u, L, ct, col, time, i) });
    }
    items.sort((p, q) => p.y - q.y);
    for (const it of items) it.f();
    if (fortL) { ctx.strokeStyle = '#a19d92'; ctx.lineWidth = Math.max(1.5, s * 0.035 * (1 + fortL * 0.5)); ctx.beginPath(); ctx.ellipse(x, y, R * 1.35, R * 0.68, 0, 0, Math.PI); ctx.stroke(); }
    // banners: rebels fly their colours, the Directorate its grey standard
    const top = y - s * (0.3 + 0.07 * Math.min(lvl, 12)) * L - s * 0.25;
    if (b.capital || regime) {
      ctx.strokeStyle = '#e6e6e6'; ctx.lineWidth = Math.max(1, s * 0.03); ctx.beginPath(); ctx.moveTo(x, y - s * 0.05); ctx.lineTo(x, top); ctx.stroke();
      const wave = Math.sin(time * 4 + i) * s * 0.04;
      if (regime) { ctx.fillStyle = '#2b2533'; ctx.fillRect(x, top, s * 0.16, s * 0.32 + wave); ctx.fillStyle = '#9c8fb8'; ctx.fillRect(x + s * 0.06, top + s * 0.08, s * 0.04, s * 0.14); }
      else { ctx.fillStyle = shade(col, 1); ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x + s * 0.45, top + s * 0.08 + wave); ctx.lineTo(x, top + s * 0.26); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
  };

  // far-zoom marker: a clean dot / star sized by level
  P.drawCityIcon = function (ctx, x, y, b, col, alpha) {
    const r = clamp(2 + b.lvl * 0.35, 2, 6);
    ctx.globalAlpha = alpha; ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(0,0,0,.7)';
    if (b.capital) { ctx.beginPath(); for (let k = 0; k < 10; k++) { const a = -1.5708 + k * Math.PI / 5, rr = k % 2 ? (r + 3) * 0.45 : r + 3; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); } ctx.closePath(); ctx.fillStyle = '#fff2b0'; ctx.fill(); ctx.stroke(); }
    else { ctx.fillStyle = col ? shade(col, 1) : '#a39cb0'; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill(); ctx.stroke(); if (!col) { ctx.fillStyle = '#2b2533'; ctx.beginPath(); ctx.arc(x, y, r * 0.4, 0, 6.283); ctx.fill(); } }
    ctx.globalAlpha = 1;
  };

  // ---------------- rail network ----------------
  // each movement links its cities with a minimum spanning tree of short lines that mostly run over its own land
  P.railNet = function () {
    const st = this.st; if (!st) return [];
    const now = performance.now();
    if (this._rail && now - this._railT < 2500) return this._rail;
    this._railT = now;
    const W = this.W, by = new Map();
    for (const [i, b] of st.buildings) { if (b.type !== 'city' || b.owner < 0) continue; if (!by.has(b.owner)) by.set(b.owner, []); by.get(b.owner).push(i); }
    const out = [];
    for (const [o, list] of by) {
      if (list.length < 2) continue;
      const pts = list.map(i => [i % W + 0.5, ((i / W) | 0) + 0.5]);
      const inT = new Uint8Array(list.length); inT[0] = 1; const best = pts.map(() => [1e9, -1]);
      const upd = j => { for (let q = 0; q < list.length; q++) if (!inT[q]) { const dx = this.wrapDX(pts[q][0] - pts[j][0]), dy = pts[q][1] - pts[j][1], d = dx * dx + dy * dy; if (d < best[q][0]) best[q] = [d, j]; } };
      upd(0);
      for (let n = 1; n < list.length; n++) {
        let q = -1, bd = 1e18; for (let k = 0; k < list.length; k++) if (!inT[k] && best[k][0] < bd) { bd = best[k][0]; q = k; }
        if (q < 0) break; inT[q] = 1; upd(q);
        const j = best[q][1], d = Math.sqrt(bd); if (d > 48 || d < 1.5) continue;
        const a = pts[j], bb = [a[0] + this.wrapDX(pts[q][0] - a[0]), pts[q][1]];
        // gentle curve, sampled about once per tile
        const nx = -(bb[1] - a[1]) / d, ny = (bb[0] - a[0]) / d, bend = (hash(list[j] + list[q], 5) - 0.5) * d * 0.25;
        const cx = (a[0] + bb[0]) / 2 + nx * bend, cy = (a[1] + bb[1]) / 2 + ny * bend;
        const m = Math.max(3, Math.ceil(d / 0.9)), path = []; let own = 0, wet = 0;
        for (let k = 0; k <= m; k++) {
          const t = k / m, px = (1 - t) * (1 - t) * a[0] + 2 * t * (1 - t) * cx + t * t * bb[0], py = (1 - t) * (1 - t) * a[1] + 2 * t * (1 - t) * cy + t * t * bb[1];
          path.push([px, py]);
          const tx = ((Math.floor(px) % W) + W) % W, ty = clamp(Math.floor(py), 0, this.H - 1), ti = ty * W + tx;
          if (st.owner[ti] === o) own++; if (!this.w.terrain[ti]) wet++;
        }
        if (own < m * 0.6 || wet > m * 0.12) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [px, py] of path) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
        const ba = st.buildings.get(list[j]), bq = st.buildings.get(list[q]);
        const hubs = (ba?.imp?.rail || 0) + (bq?.imp?.rail || 0);
        out.push({ o, path, len: d, box: [x0, y0, x1, y1], seed: hash(list[j] * 3 + list[q], 9), trains: 1 + Math.min(3, hubs) });
      }
    }
    return (this._rail = out);
  };

  P.drawRails = function (ctx, Pj, det, time, drawList) {
    const st = this.st; if (!st) return;
    const net = this.railNet(); if (!net.length) return;
    const far = 1 - sstep(0.15, 0.45, det);
    for (const e of net) {
      if (!this.boxInView(e.box[0] - 1, e.box[1] - 1, e.box[2] + 1, e.box[3] + 1)) continue;
      const sp = []; let ok = true;
      for (const [px, py] of e.path) { const p = Pj(px, py, 0.02); if (!p) { ok = false; break; } sp.push(p); }
      if (!ok || sp.length < 2) continue;
      const k = sp[(sp.length / 2) | 0][2];
      const line = () => { ctx.beginPath(); ctx.moveTo(sp[0][0], sp[0][1]); for (let q = 1; q < sp.length; q++) ctx.lineTo(sp[q][0], sp[q][1]); };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (far > 0.01) { ctx.globalAlpha = far * 0.5; ctx.strokeStyle = 'rgba(30,24,20,1)'; ctx.lineWidth = 1.2; ctx.setLineDash([3, 2]); line(); ctx.stroke(); ctx.setLineDash([]); }
      const near = 1 - far; if (near < 0.02) { ctx.globalAlpha = 1; continue; }
      ctx.globalAlpha = near;
      ctx.strokeStyle = 'rgba(70,58,46,.75)'; ctx.lineWidth = Math.max(1.5, k * 0.2); line(); ctx.stroke();
      if (k > 9) { ctx.strokeStyle = '#4a3a2c'; ctx.lineWidth = k * 0.16; ctx.setLineDash([Math.max(1, k * 0.04), k * 0.09]); line(); ctx.stroke(); ctx.setLineDash([]); }
      ctx.strokeStyle = '#b8bcc2'; ctx.lineWidth = Math.max(0.8, k * 0.1); line(); ctx.stroke();
      ctx.strokeStyle = 'rgba(70,58,46,1)'; ctx.lineWidth = Math.max(0.4, k * 0.05); line(); ctx.stroke();
      ctx.globalAlpha = 1;
      // trains shuttle back and forth along the line
      if (det < 0.25 || k < 4) continue;
      const col = st.players[e.o]?.color || [200, 200, 200], fast = st.players[e.o]?.tech?.includes('rails') ? 1.7 : 1;
      const n = sp.length - 1, cum = [0]; for (let q = 1; q <= n; q++) cum.push(cum[q - 1] + Math.hypot(sp[q][0] - sp[q - 1][0], sp[q][1] - sp[q - 1][1]));
      const tot = cum[n]; if (tot < 20) continue;
      const at = s => { s = clamp(s, 0, tot); let q = 1; while (q < n && cum[q] < s) q++; const t = (s - cum[q - 1]) / Math.max(1e-6, cum[q] - cum[q - 1]); return [sp[q - 1][0] + (sp[q][0] - sp[q - 1][0]) * t, sp[q - 1][1] + (sp[q][1] - sp[q - 1][1]) * t, Math.atan2(sp[q][1] - sp[q - 1][1], sp[q][0] - sp[q - 1][0]), sp[q - 1][1]]; };
      for (let tr = 0; tr < e.trains; tr++) {
        const per = e.len / (1.1 * fast), ph = ((time / per + e.seed + tr * 0.5 / e.trains) % 2), u = ph < 1 ? ph : 2 - ph;
        const car = k * 0.42, gap = k * 0.07, cars = 4, dir = ph < 1 ? 1 : -1;
        const head = u * tot;
        const segs = []; for (let c = 0; c < cars; c++) segs.push(at(head - dir * c * (car + gap)));
        drawList.push({ y: segs[0][1], f: () => {
          for (let c = cars - 1; c >= 0; c--) {
            const [cx, cy, ang] = segs[c];
            ctx.save(); ctx.translate(cx, cy - k * 0.08); ctx.rotate(ang);
            ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(-car / 2, -k * 0.06, car, k * 0.2);
            ctx.fillStyle = c === 0 ? shade(col, 0.95) : ['#8d6e63', '#607d8b', '#9e9d24', '#b0bec5'][(c + ((e.seed * 10) | 0)) % 4];
            ctx.fillRect(-car / 2, -k * 0.1, car, k * 0.18);
            if (c === 0) { ctx.fillStyle = '#fff6c0'; ctx.fillRect(dir > 0 ? car / 2 - k * 0.05 : -car / 2, -k * 0.05, k * 0.05, k * 0.08); }
            ctx.restore();
          }
          if (!fast || fast === 1) this._smokeCol(ctx, segs[0][0], segs[0][1] - k * 0.2, k * 0.35, time * 2, e.seed + tr, 0.2);
        } });
      }
    }
  };

  // ---------------- countryside life ----------------
  // a sparse, fixed scatter of land tiles; each shows farms, wind turbines, oil pumps, mines, solar parks or
  // factories while a rebel movement holds it, and Directorate watchtowers while the regime does
  P.propIndex = function () {
    if (this._props) return this._props;
    const W = this.W, H = this.H, ter = this.w.terrain, B = 24, bw = Math.ceil(W / B), bh = Math.ceil(H / B);
    const buckets = Array.from({ length: bw * bh }, () => []);
    for (let i = 0; i < W * H; i++) { const t = ter[i]; if (!t || t === T.ICE) continue; if (hash(i, 77) > 0.022) continue; buckets[((i / W | 0) / B | 0) * bw + ((i % W) / B | 0)].push(i); }
    return (this._props = { B, bw, bh, buckets });
  };
  P.drawProps = function (ctx, Pj, det, time, drawList) {
    const st = this.st; if (!st || det < 0.3) return;
    const A = sstep(0.3, 0.6, det), { B, bw, bh, buckets } = this.propIndex(), v = this.view, W = this.W;
    const year = 2000 + ((st.year || 2000) - 2000) * 120 / 365; // props modernise at their original pace
    const by0 = clamp(Math.floor(v.y0 / B), 0, bh - 1), by1 = clamp(Math.floor(v.y1 / B), 0, bh - 1);
    const xs = Math.floor(v.x0 / B), xe = Math.floor(v.x1 / B);
    let drawn = 0;
    for (let byy = by0; byy <= by1; byy++) for (let bxx = xs; bxx <= xe; bxx++) {
      const list = buckets[byy * bw + (((bxx % bw) + bw) % bw)];
      for (const i of list) {
        const o = st.owner[i]; if (o === undefined) continue;
        const x = i % W + 0.5, y = ((i / W) | 0) + 0.5; if (!this.inView(x, y)) continue;
        if (st.buildings.has(i)) continue;
        const p = Pj(x + (hash(i, 3) - 0.5) * 0.6, y + (hash(i, 4) - 0.5) * 0.6, 0); if (!p) continue;
        const k = p[2]; if (k < 5) continue;
        if (++drawn > 900) return;
        const t = this.w.terrain[i], h = hash(i, 8), col = o >= 0 ? st.players[o]?.color : null;
        drawList.push({ y: p[1], f: () => { ctx.globalAlpha = A; this._prop(ctx, p[0], p[1], k, t, h, o, col, year, time, i); ctx.globalAlpha = 1; } });
      }
    }
  };
  P._prop = function (ctx, x, y, k, t, h, o, col, year, time, i) {
    const u = k * 0.55;
    if (o < 0) { // Directorate watchtower with a sweeping searchlight
      if (h > 0.45) return;
      ctx.fillStyle = '#5b5562'; ctx.fillRect(x - u * 0.05, y - u * 0.9, u * 0.1, u * 0.9);
      ctx.fillStyle = '#3a3442'; ctx.fillRect(x - u * 0.16, y - u * 1.05, u * 0.32, u * 0.18);
      const a = Math.sin(time * 0.8 + i) * 0.9 + 1.57;
      ctx.fillStyle = 'rgba(255,250,210,.13)'; ctx.beginPath(); ctx.moveTo(x, y - u); ctx.lineTo(x + Math.cos(a - 0.15) * u * 2.4, y - u + Math.sin(a - 0.15) * u * 1.2); ctx.lineTo(x + Math.cos(a + 0.15) * u * 2.4, y - u + Math.sin(a + 0.15) * u * 1.2); ctx.fill();
      return;
    }
    const kind = t === T.DESERT ? (h < 0.5 ? 'oil' : year > 2025 ? 'solar' : 'oil')
      : t === T.MOUNTAIN || t === T.HILLS ? (h < 0.55 ? 'mine' : year > 2012 ? 'wind' : 'farm')
        : t === T.FOREST ? (h < 0.5 ? 'lumber' : 'farm')
          : h < 0.45 ? 'farm' : h < 0.7 ? (year > 2010 ? 'wind' : 'farm') : h < 0.85 ? 'factory' : (year > 2025 ? 'solar' : 'factory');
    switch (kind) {
      case 'farm': {
        const cs = [[196, 170, 70], [120, 160, 60], [150, 120, 70], [170, 190, 80]];
        for (let q = 0; q < 4; q++) { const c = cs[(q + ((h * 10) | 0)) % 4]; ctx.fillStyle = shade(c, 1, 0.75); ctx.beginPath(); const ox = (q % 2 - 0.5) * u * 0.9, oy = ((q >> 1) - 0.5) * u * 0.45; ctx.moveTo(x + ox - u * 0.45, y + oy); ctx.lineTo(x + ox, y + oy - u * 0.22); ctx.lineTo(x + ox + u * 0.45, y + oy); ctx.lineTo(x + ox, y + oy + u * 0.22); ctx.fill(); }
        this._box(ctx, x + u * 0.1, y, u * 0.28, u * 0.2, u * 0.2, [170, 60, 50], [110, 50, 40], false);
        break;
      }
      case 'wind': {
        ctx.strokeStyle = '#eef1f4'; ctx.lineWidth = Math.max(1, u * 0.06); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - u * 1.4); ctx.stroke();
        const a = time * 2.2 + h * 6; ctx.lineWidth = Math.max(1, u * 0.05);
        for (let q = 0; q < 3; q++) { const b = a + q * 2.094; ctx.beginPath(); ctx.moveTo(x, y - u * 1.4); ctx.lineTo(x + Math.cos(b) * u * 0.6, y - u * 1.4 + Math.sin(b) * u * 0.6); ctx.stroke(); }
        break;
      }
      case 'solar': {
        ctx.fillStyle = '#1e3a5f'; for (let q = 0; q < 3; q++) for (let r = 0; r < 2; r++) { ctx.fillRect(x - u * 0.7 + q * u * 0.48, y - u * 0.25 + r * u * 0.28, u * 0.4, u * 0.18); }
        ctx.fillStyle = 'rgba(160,210,255,.35)'; ctx.fillRect(x - u * 0.7, y - u * 0.25, u * 0.4, u * 0.05);
        break;
      }
      case 'oil': {
        const a = Math.sin(time * 2 + h * 9) * 0.35;
        ctx.fillStyle = '#3b3b3b'; ctx.fillRect(x - u * 0.3, y - u * 0.05, u * 0.6, u * 0.08);
        ctx.strokeStyle = '#2b2b2b'; ctx.lineWidth = Math.max(1, u * 0.07); ctx.beginPath(); ctx.moveTo(x - u * 0.1, y); ctx.lineTo(x, y - u * 0.6); ctx.lineTo(x + u * 0.1, y); ctx.stroke();
        ctx.save(); ctx.translate(x, y - u * 0.6); ctx.rotate(a); ctx.fillStyle = col ? shade(col, 0.8) : '#666'; ctx.fillRect(-u * 0.45, -u * 0.05, u * 0.8, u * 0.1); ctx.fillRect(-u * 0.5, -u * 0.05, u * 0.1, u * 0.3); ctx.restore();
        break;
      }
      case 'mine': {
        ctx.fillStyle = '#4a3f35'; ctx.beginPath(); ctx.arc(x, y, u * 0.28, Math.PI, 0); ctx.fill();
        ctx.strokeStyle = '#8a6b46'; ctx.lineWidth = Math.max(1, u * 0.06); ctx.beginPath(); ctx.moveTo(x - u * 0.2, y - u * 0.5); ctx.lineTo(x, y - u * 0.9); ctx.lineTo(x + u * 0.2, y - u * 0.5); ctx.stroke();
        const m = (time * 0.4 + h) % 1; ctx.fillStyle = '#6d6d6d'; ctx.fillRect(x + u * (0.3 + m * 0.6), y - u * 0.08, u * 0.18, u * 0.12);
        break;
      }
      case 'lumber': {
        ctx.fillStyle = '#7a5a3a'; for (let q = 0; q < 3; q++) ctx.fillRect(x - u * 0.35, y - q * u * 0.08, u * 0.7, u * 0.07);
        this._box(ctx, x + u * 0.35, y, u * 0.25, u * 0.2, u * 0.22, [140, 100, 70], [90, 70, 50], false);
        break;
      }
      case 'factory': {
        this._box(ctx, x, y, u * 0.8, u * 0.45, u * 0.32, [140, 130, 120], [100, 96, 92], false);
        ctx.fillStyle = '#6b5048'; ctx.fillRect(x + u * 0.2, y - u * 0.95, u * 0.1, u * 0.65);
        this._smokeCol(ctx, x + u * 0.25, y - u * 0.95, u * 0.8, time, h);
        break;
      }
    }
  };

  // ---------------- Directorate offensives ----------------
  P.drawRegimeOps = function (ctx, Pj, time) {
    const st = this.st; if (!st?.regime) return;
    const W = this.W, me = this.myId;
    const mark = (tile, color, label, pulse) => {
      const x = tile % W + 0.5, y = ((tile / W) | 0) + 0.5; if (!this.inView(x, y)) return;
      const p = Pj(x, y, 0); if (!p) return;
      const r = 14 + Math.sin(time * 6) * 3 * pulse;
      ctx.strokeStyle = color; ctx.lineWidth = 2.5; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, 6.283); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p[0] - r - 6, p[1]); ctx.lineTo(p[0] - r + 4, p[1]); ctx.moveTo(p[0] + r - 4, p[1]); ctx.lineTo(p[0] + r + 6, p[1]); ctx.moveTo(p[0], p[1] - r - 6); ctx.lineTo(p[0], p[1] - r + 4); ctx.moveTo(p[0], p[1] + r - 4); ctx.lineTo(p[0], p[1] + r + 6); ctx.stroke();
      ctx.font = '700 11px Inter,sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,.7)'; ctx.fillStyle = color;
      ctx.strokeText(label, p[0], p[1] + r + 18); ctx.fillText(label, p[0], p[1] + r + 18); ctx.globalAlpha = 1;
    };
    const pl = st.regime.plan;
    if (pl && pl.pid === me && pl.tile >= 0) mark(pl.tile, pl.nuke ? '#ffdd55' : '#ff5a6e', `${pl.nuke ? '☢ WARHEAD' : 'DIRECTORATE OFFENSIVE'} ${Math.max(0, Math.ceil((pl.at - st.tick) / 10))}s`, 1);
    for (const o of st.rops || []) if (o[0] === me && o[2] >= 0) mark(o[2], '#ff5a6e', 'DIRECTORATE ASSAULT', 0.5);
  };
}
