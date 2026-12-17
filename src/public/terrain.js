// Deformable terrain, volcanoes and land sinking (sim side).
// Contract (used by sim.js, client.js, render.js, gl.js):
//   new Terrain(game)
//   elevByte(i) -> 0..255 current shader elevation of tile i (base world.elev*230 plus modifications)
//   blast(tile, r, power, kind)  kind: 'airstrike' | 'nuke' | 'orbital' | 'gravlance' | 'quake'
//        permanently craters terrain (power 0..1+); returns { sank: bool }
//        a weapon (not a quake) landing within r+2 of a volcano triggers a cataclysm: { type:'cataclysm', tile, name }
//        and 25 ticks later the land around the volcano sinks into the sea (sinkLand)
//   sinkLand(tile, r)  turns land into ocean: world.terrain[i] = 0, owners lose those tiles, buildings removed;
//        emits { type: 'landSink', tile, r, tiles: [...], victims: [pid...], name }
//   raiseLand(tile, r, pid)  the reverse (Genesis Terraformer): ocean becomes plains owned by pid; emits 'landRise'
//   volcanoes: [{ tile, name, state: 'dormant' | 'active', until }]   ('active' = erupting)
//        emits { type:'eruption', tile, name, pid } when one starts and { type:'eruptionEnd', tile, name } when it stops
//   erupt(v, ticks)  force an eruption (for disasters); nearestVolcano(tile, maxD) -> volcano or null
//   step()  called every tick during play
//   delta() -> null or [i, terrainType, elevByte, ...] flat triples for tiles changed since last delta
//   snapshot() -> flat triples for every modified tile so far
//   volcanoList() -> [[tile, name, state], ...]
//   volcanic winter: an eruption adds +0.02 to game.winter, a cataclysm +0.15
//   crater lakes: a deep nuke/orbital/lance crater near the coast may flood ~60s later (1-3 tiles become sea),
//        emits { type: 'craterLake', tile, tiles: [...], victims: [pid...] }
import { T } from './world.js';
import { LAT_TOP, DEG } from './map-data.js';

// Real volcanoes: [name, lat, lon]
const VOLCANOES = [
  ['Etna', 37.75, 14.99], ['Vesuvius', 40.82, 14.43], ['Hekla', 63.98, -19.70], ['Fuji', 35.36, 138.73],
  ['Krakatoa', -6.10, 105.42], ['Tambora', -8.25, 117.99], ['Pinatubo', 15.13, 120.35], ['Mayon', 13.26, 123.69],
  ['Merapi', -7.54, 110.45], ['Mount St. Helens', 46.20, -122.18], ['Rainier', 46.85, -121.76], ['Popocatépetl', 19.02, -98.62],
  ['Cotopaxi', -0.68, -78.44], ['Villarrica', -39.42, -71.93], ['Kilimanjaro', -3.07, 37.35], ['Nyiragongo', -1.52, 29.25],
  ['Klyuchevskaya', 56.06, 160.64], ['Sakurajima', 31.58, 130.66], ['Taal', 14.00, 120.99], ['Mauna Loa', 19.48, -155.61],
  ['Yellowstone Caldera', 44.43, -110.59], ['Toba', 2.68, 98.88], ['Santorini', 36.40, 25.40], ['Teide', 28.27, -16.64],
  ['Erta Ale', 13.60, 40.67], ['Ararat', 39.70, 44.30], ['Damavand', 35.95, 52.11], ['Ruapehu', -39.28, 175.57],
  ['Mount Cameroon', 4.20, 9.17], ['Katmai', 58.27, -155.16],
];

const ERUPT_TICKS = 300;   // ~30 s
const SINK_DELAY = 25;     // ~2.5 s between the blast and the collapse
const hash = i => { let h = (i * 2654435761) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const clampB = v => Math.max(0, Math.min(255, Math.round(v)));

export class Terrain {
  constructor(game) {
    this.g = game; this.mod = new Map(); this.changed = []; this.volcanoes = []; this.pending = [];
    // getWorld() is a shared singleton: give this game private copies of everything the terrain can change,
    // so a sunk continent does not carry over into the next match (or another room on the server)
    const w = game.world;
    if (!w._pt) { w._pt = w.terrain.slice(); w._pe = w.elev.slice(); }
    game.world = { ...w, terrain: w._pt.slice(), elev: w._pe.slice(), region: w.region.slice(), regionTotal: w.regionTotal.slice() };
    this.seedVolcanoes();
    this.changed = []; // cones are part of every snapshot; no need to resend them in the first delta
    this.lakes = []; // nuke craters near the coast that may flood later
  }
  get W() { return this.g.world.W; }
  get H() { return this.g.world.H; }

  elevByte(i) { const v = this.mod.get(i); return v !== undefined ? v : clampB(this.g.world.elev[i] * 230); }
  setElev(i, b) { b = clampB(b); this.mod.set(i, b); this.g.world.elev[i] = b / 230; this.changed.push(i); }

  // ---------- volcanoes ----------
  seedVolcanoes() {
    const { W, H } = this, terr = this.g.world.terrain, used = new Set();
    for (const [name, lat, lon] of VOLCANOES) {
      const x0 = Math.floor((lon + 180) / DEG), y0 = Math.floor((LAT_TOP - lat) / DEG);
      let best = -1, bd = 1e9;
      for (let dy = -12; dy <= 12; dy++) for (let dx = -12; dx <= 12; dx++) {
        const x = x0 + dx, y = y0 + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const i = y * W + x; if (!terr[i]) continue;
        const d = dx * dx + dy * dy + (terr[i] === T.ICE ? 200 : 0); if (d < bd) { bd = d; best = i; }
      }
      if (best < 0 || used.has(best)) continue;
      used.add(best);
      this.volcanoes.push({ tile: best, name, state: 'dormant', until: 0, doomed: false });
      this.raiseCone(best);
    }
  }
  raiseCone(c) {
    const { W, H } = this, terr = this.g.world.terrain, cx = c % W, cy = (c / W) | 0;
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x; if (!terr[i]) continue;
      const d = Math.sqrt(dx * dx + dy * dy) / 4.5; if (d >= 1) continue;
      let h = 70 + 150 * Math.pow(1 - d, 1.4);
      if (d < 0.16) h -= 22; // summit caldera
      const cur = this.elevByte(i);
      if (h > cur) this.setElev(i, h);
    }
  }
  nearestVolcano(tile, maxD = 1e9) {
    const W = this.W, x = tile % W, y = (tile / W) | 0; let best = null, bd = maxD * maxD;
    for (const v of this.volcanoes) { const d = (v.tile % W - x) ** 2 + (((v.tile / W) | 0) - y) ** 2; if (d <= bd) { bd = d; best = v; } }
    return best;
  }
  // volcanic aerosols in the stratosphere cool the whole planet, same 0..1 scale as nuclear winter
  addWinter(x) { this.g.winter = Math.min(1, (this.g.winter || 0) + x); }
  erupt(v, ticks = ERUPT_TICKS) {
    if (!v || v.state === 'active') return;
    v.state = 'active'; v.until = this.g.tick + ticks;
    this.addWinter(0.02);
    const o = this.g.owner[v.tile];
    this.g.emit({ type: 'eruption', tile: v.tile, name: v.name, pid: o >= 0 ? o : null });
  }

  // ---------- craters ----------
  blast(tile, r, power = 1, kind = 'nuke') {
    const g = this.g, { W, H } = this, terr = g.world.terrain;
    if (tile < 0 || tile >= g.N) return { sank: false };
    r = Math.max(1, r);
    const cx = tile % W, cy = (tile / W) | 0;
    const P = {
      airstrike: { rc: r, depth: 30, rim: 7 },
      nuke: { rc: Math.max(2, r * 0.7), depth: 75, rim: 16 },
      orbital: { rc: Math.max(2, r * 0.6), depth: 55, rim: 10 },
      quake: { rc: r, depth: 14, rim: 4 },
      gravlance: { rc: r, depth: 115, rim: 12 },
    }[kind] || { rc: r, depth: 40, rim: 8 };
    const touched = [];
    if (kind === 'gravlance') {
      // a long straight gash: the lance drags across the ground
      const a = hash(tile + g.tick) * Math.PI, ux = Math.cos(a), uy = Math.sin(a);
      const L = r * 4, w = Math.max(1.5, r * 0.5), R = Math.ceil(L + w * 1.6);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const i = y * W + x; if (!terr[i]) continue;
        const t = Math.max(-L, Math.min(L, dx * ux + dy * uy));
        const d = Math.hypot(dx - t * ux, dy - t * uy) / w;
        if (d >= 1.6) continue;
        const along = 1 - Math.pow(Math.abs(t) / L, 3) * 0.6;
        const cur = this.elevByte(i);
        let nv;
        if (d < 1) nv = cur - P.depth * power * (1 - d * d) * along - Math.max(0, cur - 120) * 0.6 * (1 - d);
        else nv = cur + P.rim * power * Math.sin(Math.PI * (d - 1) / 0.6);
        this.setElev(i, Math.max(3, nv)); touched.push([i, d]);
      }
    } else {
      const rc = P.rc, R = Math.ceil(rc * 1.4);
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
        const i = y * W + x; if (!terr[i]) continue;
        const d = Math.sqrt(dx * dx + dy * dy) / rc; if (d >= 1.38) continue;
        const cur = this.elevByte(i), jag = 0.85 + hash(i) * 0.3;
        let nv;
        if (d < 1) {
          // bowl, deeper the taller the ground: mountains get their peaks sheared off
          const mtn = Math.max(0, cur - 125);
          nv = cur - (P.depth * power * (1 - d * d) + mtn * Math.min(1, power) * 0.7 * (1 - d)) * jag;
        } else nv = cur + P.rim * power * Math.sin(Math.PI * (d - 1) / 0.38) * jag;
        this.setElev(i, Math.max(3, nv)); touched.push([i, d]);
      }
    }
    // the sim's terrain type follows the new shape
    for (const [i, d] of touched) {
      const b = this.elevByte(i); let t = terr[i];
      if (t === T.MOUNTAIN && b < 150) t = T.HILLS;
      if (t === T.HILLS && b < 112) t = T.PLAINS;
      if (t === T.FOREST && d < 0.7 && (kind === 'nuke' || kind === 'orbital' || kind === 'gravlance')) t = T.PLAINS; // forest flattened
      if (t !== terr[i]) terr[i] = t;
    }
    // a deep crater close to the sea may flood into a crater lake about a minute later
    if ((kind === 'nuke' || kind === 'gravlance' || kind === 'orbital') && power >= 0.6 && this.lakes.length < 40 && this.nearSea(cx, cy, Math.ceil(P.rc) + 2))
      this.lakes.push({ at: g.tick + 600, tile, rc: Math.ceil(P.rc) + 1 });
    // hitting a volcano
    let sank = false;
    if (power > 0.2) {
      const reach = kind === 'gravlance' ? r * 4 + 2 : r + 2;
      for (const v of this.volcanoes) {
        if (v.doomed) continue;
        const d = Math.hypot(v.tile % W - cx, ((v.tile / W) | 0) - cy); if (d > reach) continue;
        if (kind === 'quake') { this.erupt(v); continue; }
        v.doomed = true; sank = true;
        if (v.state !== 'active') { v.state = 'active'; v.until = g.tick + SINK_DELAY + 5; }
        const o = g.owner[v.tile];
        g.emit({ type: 'cataclysm', tile: v.tile, name: v.name, pid: o >= 0 ? o : null, at: g.tick + SINK_DELAY });
        this.pending.push({ at: g.tick + SINK_DELAY, tile: v.tile, r: 6 + ((g.r() * 4) | 0), name: v.name });
      }
    }
    return { sank };
  }

  // ---------- sinking ----------
  sinkLand(tile, r, name = null) {
    const g = this.g, { W, H } = this, w = g.world, terr = w.terrain;
    const cx = tile % W, cy = (tile / W) | 0, R = Math.ceil(r * 1.2);
    const tiles = [], victims = new Set(), gone = new Set();
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x; if (!terr[i]) continue;
      const lim = r * (0.8 + 0.38 * hash(i * 7 + 3)); // ragged coastline
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d > lim) {
        // the new coast slumps into cliffs
        if (d < lim + 2.5) { this.setElev(i, this.elevByte(i) * (0.55 + 0.15 * (d - lim))); const t = terr[i]; if (t === T.MOUNTAIN) terr[i] = T.HILLS; }
        continue;
      }
      this.drown(i, victims);
      tiles.push(i); gone.add(i);
    }
    if (!tiles.length) return tiles;
    this.cleanup(gone);
    for (const v of this.volcanoes) if (gone.has(v.tile) && v.state === 'active') g.emit({ type: 'eruptionEnd', tile: v.tile, name: v.name });
    this.volcanoes = this.volcanoes.filter(v => !gone.has(v.tile));
    g.emit({ type: 'landSink', tile, r, tiles, victims: [...victims], name });
    for (const o of victims) { const q = g.players[o]; if (q) { q.stability = Math.max(0, q.stability - 15); g.checkElim(q, -1); } }
    return tiles;
  }
  // drop everything that referred to tiles that are now sea
  cleanup(gone) {
    const g = this.g;
    g.deposits = g.deposits.filter(d => !gone.has(d.tile));
    g.crises = g.crises.filter(c => !gone.has(c.tile));
    for (const a of g.attacks) if (a.heap) { const v = a.heap.v; for (let k = 0; k < v.length; k++) if (gone.has(v[k])) v[k] = -1; }
    g.boats = g.boats.filter(b => {
      if (!gone.has(b.landing)) return true;
      const p = g.players[b.owner]; if (p) { p.troops += b.troops; g.emit({ type: 'toast', pid: p.id, msg: 'Your landing beach sank into the sea. The fleet turned back.' }); }
      return false;
    });
    if (g.doomsday && gone.has(g.doomsday.tile)) { /* sim notices the lost tile and stops the countdown */ }
    g.bidx = null; g.seaId = null; // shared border index is stale
  }

  nearSea(cx, cy, R) {
    const { W, H } = this, terr = this.g.world.terrain;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if (!terr[y * W + x] && dx * dx + dy * dy <= R * R) return true;
    }
    return false;
  }
  // sea water breaks into the deepest part of a coastal crater: 1-3 tiles become ocean
  floodCrater(tile, rc) {
    const g = this.g, { W, H } = this, terr = g.world.terrain, cx = tile % W, cy = (tile / W) | 0;
    const deep = i => terr[i] && this.elevByte(i) < 30;
    const wet = i => { const x = i % W; return (x > 0 && !terr[i - 1]) || (x < W - 1 && !terr[i + 1]) || (i >= W && !terr[i - W]) || (i < g.N - W && !terr[i + W]); };
    let start = -1;
    for (let dy = -rc; dy <= rc && start < 0; dy++) for (let dx = -rc; dx <= rc; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x; if (deep(i) && wet(i)) { start = i; break; }
    }
    if (start < 0) return [];
    const want = 1 + ((g.r() * 3) | 0), list = [start], seen = new Set(list);
    for (let k = 0; k < list.length && list.length < want; k++) {
      const i = list[k], x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) {
        if (j < 0 || j >= g.N || seen.has(j) || !deep(j)) continue;
        const jx = j % W, jy = (j / W) | 0; if ((jx - cx) ** 2 + (jy - cy) ** 2 > rc * rc) continue;
        seen.add(j); list.push(j); if (list.length >= want) break;
      }
    }
    const gone = new Set(), victims = new Set();
    for (const i of list) this.drown(i, victims), gone.add(i);
    this.cleanup(gone);
    g.emit({ type: 'craterLake', tile: start, tiles: list, victims: [...victims] });
    for (const o of victims) { const q = g.players[o]; if (q) g.checkElim(q, -1); }
    return list;
  }
  // one land tile becomes sea
  drown(i, victims) {
    const g = this.g, w = g.world;
    const b = g.buildings.get(i);
    if (b) { if (b.owner >= 0) g.removeBuilding(i); else { g.buildings.delete(i); g.buildingsDirty = true; } }
    const o = g.owner[i];
    if (o >= 0) { victims.add(o); g.setOwner(i, -1); } else g.changed.push(i);
    const reg = w.region[i];
    if (reg && w.regionTotal[reg] > 0) {
      w.regionTotal[reg]--;
      const tot = w.regionTotal[reg];
      if (tot > 0) for (const q of g.players) {
        if (!q.alive || q.regions.includes(reg)) continue;
        if (g.regionCount[q.id * g.R + reg] === tot) { if (q.id === o) q.regions.push(reg); else g.regionSecured(q, reg); }
      }
    }
    w.region[i] = 0;
    w.terrain[i] = 0; g.scorched[i] = 0; g.rad[i] = 0;
    this.setElev(i, 0);
    g.landTotal--;
  }

  // ---------- Genesis: new land from the sea ----------
  raiseLand(tile, r, pid = -1) {
    const g = this.g, { W, H } = this, terr = g.world.terrain;
    const cx = tile % W, cy = (tile / W) | 0, R = Math.ceil(r * 1.2), tiles = [];
    const p = pid >= 0 ? g.players[pid] : null;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1) continue;
      const i = y * W + x; if (terr[i]) continue;
      const d = Math.sqrt(dx * dx + dy * dy), lim = r * (0.8 + 0.38 * hash(i * 13 + 5));
      if (d > lim) continue;
      terr[i] = T.PLAINS;
      this.setElev(i, 34 + 50 * (1 - d / Math.max(1, lim)) + hash(i) * 18);
      g.landTotal++;
      if (p && p.alive) g.setOwner(i, pid); else g.changed.push(i);
      tiles.push(i);
    }
    if (tiles.length) { g.bidx = null; g.seaId = null; g.emit({ type: 'landRise', tile, r, tiles, pid }); }
    return tiles;
  }

  // ---------- per tick ----------
  step() {
    const g = this.g, t = g.tick;
    if (this.pending.length) {
      const due = this.pending.filter(s => s.at <= t);
      if (due.length) { this.pending = this.pending.filter(s => s.at > t); for (const s of due) { this.sinkLand(s.tile, s.r, s.name); this.addWinter(0.15); } }
    }
    if (this.lakes.length && this.lakes[0].at <= t) {
      const due = this.lakes.filter(l => l.at <= t); this.lakes = this.lakes.filter(l => l.at > t);
      for (const l of due) if (g.r() < 0.6) this.floodCrater(l.tile, l.rc);
    }
    let active = 0;
    for (const v of this.volcanoes) {
      if (v.state !== 'active') continue;
      active++;
      if (t >= v.until && !v.doomed) { v.state = 'dormant'; g.emit({ type: 'eruptionEnd', tile: v.tile, name: v.name }); continue; }
      if (t % 10) continue;
      // lava and ash: burn the slopes, choke the economy of whoever owns the mountain
      const hurt = new Set();
      g.disc(v.tile, 4, j => {
        if (!g.world.terrain[j]) return;
        const o = g.owner[j]; if (o >= 0) hurt.add(o);
        if (g.r() < 0.35) { g.scorched[j] = Math.max(g.scorched[j], t + 60); g.changed.push(j); }
      });
      for (const o of hurt) {
        const q = g.players[o]; if (!q || !q.alive) continue;
        q.gold = Math.max(0, q.gold - (q.baseInc || 0) * 10 * 0.35);
        q.troops *= 0.996;
      }
      if (g.r() < 0.3) this.setElev(v.tile, Math.min(235, this.elevByte(v.tile) + 1)); // the cone grows
    }
    // dormant volcanoes wake up now and then
    if (t > 900 && active < 2) {
      for (const v of this.volcanoes) if (v.state === 'dormant' && g.r() < 1 / 40000) { this.erupt(v); break; }
    }
  }

  delta() {
    const ch = this.changed; if (!ch.length) return null;
    this.changed = [];
    const out = [], terr = this.g.world.terrain, seen = ch.length > 1 ? new Set() : null;
    for (const i of ch) { if (seen) { if (seen.has(i)) continue; seen.add(i); } out.push(i, terr[i], this.elevByte(i)); }
    return out;
  }
  snapshot() { const out = []; for (const i of this.mod.keys()) out.push(i, this.g.world.terrain[i], this.elevByte(i)); return out; }
  volcanoList() { return this.volcanoes.map(v => [v.tile, v.name, v.state]); }
}
