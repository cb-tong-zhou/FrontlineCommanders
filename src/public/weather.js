// Weather system (sim side). Runs inside the authoritative Game (browser solo or Node server).
// Contract (used by sim.js, client.js, render.js, gl.js):
//   WEATHER: list of { key, name, icon, fx } indexed by type id (0 = clear). fx = plain-English effects for tooltips.
//   SEASONS: names for snapshot().season (0 spring, 1 summer, 2 autumn, 3 winter — northern hemisphere;
//            the southern hemisphere has the opposite season, which the sim already accounts for)
//   CLIMATES: list of { key, name, icon, desc, inc, gro } — Köppen-style climate zones (0 = open ocean)
//   new Weather(game)          game = the Game instance (owner, world, players, tick, r(), winter)
//   step()                     called every tick during play
//   incomeMult(p), growthMult(p)            per-player multipliers (1 = no effect), cached, refreshed every 50 ticks
//                                           (weather of the moment × the permanent climate of the land they hold)
//   attackMult(p, def, tile)   multiplier on p's attack into tile (1 = no effect)
//   cellAt(tile) -> type id;   weatherAt(tile) -> WEATHER entry;  CW, CH cell grid size; cells: Uint8Array(CW*CH)
//   climateAt(tile) -> CLIMATES index;  climateInfo(tile) -> CLIMATES entry
//   delta() -> null or { cw, ch, cells: number[], season, sp } when changed (sp = season phase 0..1)
//   snapshot() -> same object, always, plus clim: { w, h, cells } (the static climate map, snapshot only)
//
// Climate: a 2-degree climate grid is classified once per page, Köppen style, from latitude, altitude (lapse rate),
// distance to the sea upwind (westerlies above ~30°, trade winds below), warm and cold ocean currents (Gulf Stream;
// Humboldt, Benguela, California, Canary and West Australian coasts), the subtropical desert belts, rain shadows
// and dry continental interiors, the Asian/African/Australian monsoons, and the world's desert/forest/ice flags.
// Each weather cell (5°) takes the dominant climate of its land and draws its weather from that climate's seasonal
// pattern: Mediterranean summers are dry and sunny with rainy winters, monsoon lands flood in summer and bake in
// winter, continental winters are snowy and summers stormy, the taiga has long blizzard winters, deserts get
// sandstorms and heatwaves but almost no rain, oceanic coasts get drizzle and fog all year, the tropics get daily
// thunderstorms, and warm basins (Caribbean, Bay of Bengal, Philippine Sea…) get hurricanes in late summer.
// A 4-minute year (2400 ticks) runs the seasons, hemisphere-aware. Cells re-roll a few at a time and fronts drift:
// east in the westerlies, west in the trade winds.
// Nuclear winter (game.winter 0..1) works like the real models: soot blocks sunlight, so land cools by up to
// ~20 C (continents and high latitudes most, oceans and the tropics least), the snowline marches from the poles
// toward the equator, monsoons and tropical rains fail, and frost in the growing season wrecks harvests.
// Ashfall is local: it sits over fresh fallout (game.rad) and trails downwind, further the deeper the winter.
import { LAT_TOP, DEG } from './map-data.js';

export const WEATHER = [
  { key: 'clear', name: 'Clear skies', icon: '☀️', fx: '+5% income' },
  { key: 'rain', name: 'Rain', icon: '🌧️', fx: 'Mud: tank attacks -25%. +3% growth' },
  { key: 'storm', name: 'Thunderstorm', icon: '⛈️', fx: 'Grounds Air Power, attackers -20%' },
  { key: 'snow', name: 'Snow', icon: '🌨️', fx: '-15% growth (-25% on farmland)' },
  { key: 'blizzard', name: 'Blizzard', icon: '❄️', fx: 'Grounds Air Power, attackers -20%, -15% growth, -7% income' },
  { key: 'sandstorm', name: 'Sandstorm', icon: '🌪️', fx: 'Grounds Air Power, attackers -20%, -5% income' },
  { key: 'heatwave', name: 'Heatwave', icon: '🔥', fx: '-10% income in deserts (-4% elsewhere), -5% growth' },
  { key: 'fog', name: 'Fog', icon: '🌫️', fx: 'Grounds Air Power, attackers -20%' },
  { key: 'monsoon', name: 'Monsoon', icon: '🌊', fx: 'Mud: tank attacks -25%. +10% growth on farmland' },
  { key: 'hurricane', name: 'Hurricane', icon: '🌀', fx: 'Grounds Air Power, attackers -20%, -10% income and growth' },
  { key: 'ashfall', name: 'Nuclear ashfall', icon: '☢️', fx: 'Fallout ash downwind of nuclear strikes: -20% income and growth, attackers -10%' },
];
export const SEASONS = ['Spring', 'Summer', 'Autumn', 'Winter'];
const CLEAR = 0, RAIN = 1, STORM = 2, SNOW = 3, BLIZZ = 4, SAND = 5, HEAT = 6, FOG = 7, MONSOON = 8, HURR = 9, ASH = 10;
const GROUNDS_AIR = new Uint8Array(WEATHER.length); for (const k of [STORM, BLIZZ, SAND, FOG, HURR]) GROUNDS_AIR[k] = 1;
const MUD = new Uint8Array(WEATHER.length); MUD[RAIN] = MUD[MONSOON] = 1;

// Köppen-style climate zones. inc/gro: permanent multipliers on income/growth for land in that zone.
export const CLIMATES = [
  { key: 'ocean', name: 'Open ocean', icon: '🌊', desc: 'Sea lanes. Storms and fog roll in from the ocean.', inc: 1, gro: 1 },
  { key: 'Af', name: 'Tropical rainforest', icon: '🌴', desc: 'Hot and wet all year, thunderstorms almost every day. Growth +3%, income -2%.', inc: 0.98, gro: 1.03 },
  { key: 'Am', name: 'Tropical monsoon', icon: '🌧️', desc: 'Torrential summer monsoon, dry sunny winters. Rice country: growth +6%.', inc: 1, gro: 1.06 },
  { key: 'Aw', name: 'Tropical savanna', icon: '🦒', desc: 'A wet summer and a long dry season. No permanent effect.', inc: 1, gro: 1 },
  { key: 'BWh', name: 'Hot desert', icon: '🏜️', desc: 'Scorching, almost rainless, sandstorms and heatwaves. Growth -15%.', inc: 1, gro: 0.85 },
  { key: 'BWk', name: 'Cold desert', icon: '🐪', desc: 'Dry all year with freezing winters. Growth -15%, income -2%.', inc: 0.98, gro: 0.85 },
  { key: 'BS', name: 'Steppe', icon: '🌾', desc: 'Semi-arid grassland: hot summers, dusty winds, thin rain. Growth -7%.', inc: 1, gro: 0.93 },
  { key: 'Cs', name: 'Mediterranean', icon: '🫒', desc: 'Dry sunny summers, mild rainy winters. Income +3%, growth +2%.', inc: 1.03, gro: 1.02 },
  { key: 'Cfa', name: 'Humid subtropical', icon: '🌳', desc: 'Hot humid summers with storms, mild winters, hurricane coasts. Growth +8%, income +2%.', inc: 1.02, gro: 1.08 },
  { key: 'Cfb', name: 'Oceanic', icon: '🌦️', desc: 'Mild and cloudy, drizzle and fog all year. Income +4%, growth +5%.', inc: 1.04, gro: 1.05 },
  { key: 'Dfb', name: 'Humid continental', icon: '🍁', desc: 'Snowy winters, warm stormy summers. Income +2%.', inc: 1.02, gro: 1 },
  { key: 'Dfc', name: 'Subarctic taiga', icon: '🌲', desc: 'Long blizzard winters, short summers. Income -4%, growth -12%.', inc: 0.96, gro: 0.88 },
  { key: 'ET', name: 'Tundra', icon: '🧊', desc: 'Frozen most of the year, a brief thaw in summer. Income -10%, growth -20%.', inc: 0.9, gro: 0.8 },
  { key: 'EF', name: 'Ice cap', icon: '🏔️', desc: 'Permanent ice and blizzards. Income -15%, growth -30%.', inc: 0.85, gro: 0.7 },
  { key: 'H', name: 'Highland', icon: '⛰️', desc: 'Thin cold air, snow at altitude, hard to invade. Defenders +8%, growth -8%.', inc: 0.97, gro: 0.92 },
];
const OC = 0, AF = 1, AM = 2, AW = 3, BWH = 4, BWK = 5, BS = 6, CS = 7, CFA = 8, CFB = 9, DFB = 10, DFC = 11, ET = 12, EF = 13, HL = 14;
const NCL = CLIMATES.length;

const YEAR = 2400; // ticks per in-game year (4 minutes)
const REFRESH = 50; // ticks between per-player multiplier refreshes
const STRIDE = 3; // sample every 3rd tile in x and y for the per-player averages
// regions with a wet season in local summer: [lonMin, lonMax, latMin, latMax, strength]
const MONSOON_ZONES = [[66, 98, 5, 31, 1], [94, 126, -10, 25, 0.9], [104, 125, 20, 42, 0.5], [-18, 16, 4, 16, 0.8], [118, 152, -20, -9, 0.8], [-106, -88, 14, 24, 0.4], [30, 50, -25, -5, 0.5]];
// tropical cyclone basins: [lonMin, lonMax, latMin, latMax, strength]
const HURR_BASINS = [[-100, -55, 10, 35, 1], [-120, -95, 10, 22, 0.7], [110, 165, 8, 38, 1], [80, 95, 8, 23, 0.9], [60, 75, 10, 22, 0.5], [40, 120, -25, -8, 0.7], [140, 175, -28, -10, 0.6]];
// coasts washed by cold upwelling currents: deserts and fog right on the sea (Atacama, Namib, Baja, W Sahara, W Australia)
const COLD_COASTS = [[-82, -68, -32, -4, 1], [8, 20, -33, -14, 1], [-118, -108, 22, 32, 0.8], [-20, -8, 18, 31, 0.7], [109, 118, -31, -20, 0.7]];
// dry interiors and rain shadows: [lonMin, lonMax, latMin, latMax, aridity]
const DRY_ZONES = [[50, 112, 36, 50, 0.45], [-110, -99, 30, 50, 0.55], [-72, -62, -52, -38, 0.8], [-121, -109, 34, 45, 0.7], [44, 66, 25, 38, 0.55]];
const MED_BOX = [-10, 42, 30, 46];
const INLAND_SEAS = [[46, 62, 36, 48]]; // Caspian and Aral: water, but no maritime climate
// terrain ids (world.js T): 1 plains, 2 forest, 3 hills, 4 mountain, 5 desert, 6 ice
const FARM = [0, 1, 1, 0.4, 0, 0, 0];
const ZONAL = [27, 26.5, 25, 20.5, 14, 7, 0, -8, -16, -22]; // mean annual temperature by |lat| every 10°

const clamp01 = v => v < 0 ? 0 : v > 1 ? 1 : v;
const inBox = (lon, lat, b) => lon >= b[0] && lon <= b[1] && lat >= b[2] && lat <= b[3];
const boxVal = (lon, lat, list) => { let m = 0; for (const b of list) if (inBox(lon, lat, b)) m = Math.max(m, b[4]); return m; };
const zonal = al => { const f = Math.min(8.999, al / 10), k = f | 0; return ZONAL[k] + (ZONAL[k + 1] - ZONAL[k]) * (f - k); };

// ---- climate classification (once per page: the base world never changes its climate) ----
// Smooth quantities (sea-level temperature, seasonal swing, aridity) live on a 2° grid; each land tile is then
// classified with its own altitude and ice, so a coastal city below a mountain range keeps its coastal climate.
const hkmOf = e => Math.min(4.2, Math.max(0, (e - 0.4) / 0.6 * 3.2)); // game elevation -> rough altitude in km (plains ~0)
let CLIM_CACHE = null;
function buildClimate(world) {
  const W = world.W, H = world.H, N = W * H;
  if (CLIM_CACHE && CLIM_CACHE.W === W && CLIM_CACHE.H === H) return CLIM_CACHE;
  const CLW = 180, CLH = 70, n = CLW * CLH;
  const clX = new Uint16Array(W), clY = new Uint16Array(H);
  for (let x = 0; x < W; x++) clX[x] = Math.min(CLW - 1, (x * CLW / W) | 0);
  for (let y = 0; y < H; y++) clY[y] = Math.min(CLH - 1, (y * CLH / H) | 0);
  const cnt = new Float32Array(n), land = new Float32Array(n), sea = new Float32Array(n), elev = new Float32Array(n);
  const ter = world.terrain;
  for (let y = 0; y < H; y++) {
    const lat = LAT_TOP - (y + 0.5) * DEG, row = clY[y] * CLW;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, c = row + clX[x], t = ter[i];
      cnt[c]++;
      if (!t) { if (!INLAND_SEAS.some(b => inBox(-180 + (x + 0.5) * DEG, lat, b))) sea[c]++; continue; }
      land[c]++; elev[c] += world.elev[i];
    }
  }
  const lat = new Float32Array(n), lon = new Float32Array(n), ocean = new Uint8Array(n);
  const cellDeg = (W / CLW) * DEG, rowDeg = (H / CLH) * DEG;
  for (let c = 0; c < n; c++) {
    const cx = c % CLW, cy = (c / CLW) | 0;
    lat[c] = LAT_TOP - (cy + 0.5) * rowDeg; lon[c] = -180 + (cx + 0.5) * cellDeg;
    ocean[c] = sea[c] > cnt[c] * 0.5 ? 1 : 0;
    if (land[c]) elev[c] /= land[c];
  }
  // distance to the open sea along the row, west and east (the prevailing winds blow along rows), in km,
  // and how wide that sea is (a narrow sea like the Red Sea or the Gulf brings no real moisture)
  const westKm = new Float32Array(n), eastKm = new Float32Array(n), nearKm = new Float32Array(n), eastWide = new Float32Array(n);
  for (let cy = 0; cy < CLH; cy++) {
    const kmPer = cellDeg * 111 * Math.max(0.2, Math.cos(lat[cy * CLW] * Math.PI / 180));
    for (let cx = 0; cx < CLW; cx++) {
      const c = cy * CLW + cx; if (!land[c]) continue; // coastal cells that are mostly sea still need their distances
      let k = 1; while (k < 90 && !ocean[cy * CLW + (cx - k + CLW * 4) % CLW]) k++; westKm[c] = (k - 0.5) * kmPer;
      k = 1; while (k < 90 && !ocean[cy * CLW + (cx + k) % CLW]) k++; eastKm[c] = (k - 0.5) * kmPer;
      let r = 0; while (r < 12 && ocean[cy * CLW + (cx + k + r) % CLW]) r++; eastWide[c] = clamp01((r - 2) / 6);
    }
  }
  { // nearest open sea in any direction (multi-source BFS on the cell grid)
    const d = new Int16Array(n).fill(-1), q = new Int32Array(n); let h = 0, t = 0;
    for (let c = 0; c < n; c++) if (ocean[c]) { d[c] = 0; q[t++] = c; }
    while (h < t) {
      const c = q[h++], cx = c % CLW, cy = (c / CLW) | 0;
      const nb = [cy * CLW + (cx + 1) % CLW, cy * CLW + (cx + CLW - 1) % CLW, cy > 0 ? c - CLW : -1, cy < CLH - 1 ? c + CLW : -1];
      for (const e of nb) if (e >= 0 && d[e] < 0) { d[e] = d[c] + 1; q[t++] = e; }
    }
    for (let c = 0; c < n; c++) nearKm[c] = Math.max(0, d[c] - 0.5) * 200;
  }
  // per cell: sea-level mean temperature T0, seasonal half-swing A, aridity before local desert/forest flags
  const T0 = new Float32Array(n), A = new Float32Array(n), ar = new Float32Array(n), cf = new Float32Array(n), mon = new Float32Array(n), med = new Uint8Array(n);
  for (let c = 0; c < n; c++) {
    const la = lat[c], lo = lon[c], al = Math.abs(la);
    mon[c] = boxVal(lo, la, MONSOON_ZONES);
    cf[c] = boxVal(lo, la, COLD_COASTS) * clamp01(1.3 - westKm[c] / 600);
    if (!land[c]) { T0[c] = zonal(al); A[c] = (0.4 + 0.42 * al) * 0.2; continue; }
    // continentality: distance to the sea upwind (westerlies poleward of ~30°, trade winds equatorward)
    const wUp = clamp01((al - 28) / 4), upKm = westKm[c] * wUp + eastKm[c] * (1 - wUp);
    const cont = 0.7 * (1 - Math.exp(-upKm / 1800)) + 0.3 * (1 - Math.exp(-nearKm[c] / 600));
    let tm = zonal(al);
    tm += 5 * Math.exp(-westKm[c] / 1500) * clamp01((al - 35) / 15); // mild maritime westerlies on west coasts
    if (lo > -25 && lo < 35 && la > 45 && la < 75) tm += 3 * Math.exp(-westKm[c] / 2500); // the Gulf Stream
    tm -= 6 * cont * clamp01((al - 35) / 20); // cold continental interiors
    tm -= 4 * cf[c]; // cold upwelling currents
    if (al > 20 && al < 40) tm += 1.5 * Math.exp(-eastKm[c] / 300) * eastWide[c]; // warm western-boundary currents
    let amp = (0.4 + 0.42 * al) * (0.25 + 0.75 * cont) * (la < 0 ? 0.8 : 1) * (1 - 0.5 * cf[c]);
    const eAsia = inBox(lo, la, [100, 145, 18, 56]) ? clamp01((al - 15) / 15) : 0; // the Siberian High's bitter winter monsoon
    tm -= 3 * eAsia; amp += 8 * eAsia;
    T0[c] = tm; A[c] = amp;
    let a = al < 6 ? -0.6 : al < 12 ? -0.6 + (al - 6) / 6 * 0.6 : al < 18 ? (al - 12) / 6 * 0.6 : al < 30 ? 0.6 : al < 36 ? 0.6 - (al - 30) / 6 * 0.5 : al < 55 ? 0.1 - (al - 36) / 19 * 0.3 : -0.2;
    if (al > 10 && al < 55) a -= 0.9 * Math.exp(-eastKm[c] / 800) * eastWide[c]; // moist onshore flow on east coasts
    if (al > 25 && al < 60) a += 0.6 * clamp01((upKm - 1200) / 2500); // dry continental interiors
    a += boxVal(lo, la, DRY_ZONES) + 1.0 * cf[c] - 0.75 * mon[c];
    ar[c] = a;
    med[c] = (inBox(lo, la, MED_BOX) && nearKm[c] < 350) || (al > 30 && al < 45 && westKm[c] < 500 && westKm[c] < eastKm[c] && eastKm[c] > 250) ? 1 : 0;
  }
  // per land tile: classify with its own altitude, ice and desert/forest flags
  const tcls = new Uint8Array(N), lapse = new Float32Array(N);
  const votes = new Uint32Array(n * NCL);
  for (let y = 0; y < H; y++) {
    const row = clY[y] * CLW;
    for (let x = 0; x < W; x++) {
      const i = y * W + x, t = ter[i]; if (!t) continue;
      const c = row + clX[x], al = Math.abs(lat[c]);
      // altitude: on the coast the tile's own height (coastal plains sit below the ranges), inland a blend with the region
      const coastal = nearKm[c] < 150, hkm = hkmOf(coastal ? world.elev[i] : 0.5 * world.elev[i] + 0.5 * elev[c]); lapse[i] = 6.5 * hkm;
      const tm = T0[c] - lapse[i], amp = A[c], Tc = tm - amp, Tw = tm + amp;
      const a = ar[c] + 0.9 * world.desert[i] - 0.5 * world.forest[i];
      let k;
      const greenland = lon[c] > -75 && lon[c] < -10 && lat[c] > 59 && !(lon[c] > -25 && lat[c] < 67); // (not Iceland)
      if (greenland || (t === 6 && Tw < 6)) k = EF;
      else if (t === 6) k = ET; // the map's ice fringe: tundra, not an ice sheet
      else if (al < 60 && hkm >= (coastal ? 1.9 : 1.4)) k = HL;
      else if (Tw < 0) k = EF;
      else if (Tw < 10) k = ET;
      else if (med[c] && Tc > -3 && Tc < 18 && a < 0.85) k = CS;
      else if (a > 0.55) k = a > 0.85 ? (tm >= 16 ? BWH : BWK) : BS;
      else if (Tc >= 18) k = al > 5 && ((mon[c] >= 0.85 && a < 0.15) || (mon[c] >= 0.6 && a < -0.3)) ? AM : (al < 8 && a < -0.2) || (al < 10 && world.forest[i] > 0.4) ? AF : AW;
      else if (Tc > -3) k = Tw < 22 ? CFB : CFA;
      else k = tm < -1 ? DFC : DFB;
      tcls[i] = k; votes[c * NCL + k]++;
    }
  }
  // the coarse climate map the client and GL get (majority class of each cell's land)
  const cls = new Uint8Array(n);
  for (let c = 0; c < n; c++) { let best = OC, bv = 0; for (let k = 1; k < NCL; k++) if (votes[c * NCL + k] > bv) { bv = votes[c * NCL + k]; best = k; } cls[c] = best; }
  CLIM_CACHE = { W, H, CLW, CLH, clX, clY, cls, tcls, lapse, T0, A, cf, mon, lat, lon, ar, med, westKm, eastKm, nearKm, elev };
  return CLIM_CACHE;
}

export class Weather {
  constructor(game) {
    const g = this.g = game;
    const C = this.clim = buildClimate(g.world);
    this.CW = 72; this.CH = 28;
    const n = this.CW * this.CH;
    this.cells = new Uint8Array(n);
    this.season = 0; this.sp = 0; this.dirty = true;
    this.cursor = 0; this.lastDrift = 0;
    // per-player climate multiplier tables
    this.CI = Float32Array.from(CLIMATES, c => c.inc); this.CG = Float32Array.from(CLIMATES, c => c.gro);
    // per weather cell: latitude, land share, desert/cold share, monsoon exposure, dominant climate and its temperatures
    this.lat = new Float32Array(n); this.lon = new Float32Array(n);
    this.land = new Float32Array(n); this.des = new Float32Array(n); this.cold = new Float32Array(n); this.mon = new Float32Array(n);
    this.cl = new Uint8Array(n); this.Tm = new Float32Array(n); this.A = new Float32Array(n); this.hb = new Float32Array(n); this.cf = new Float32Array(n);
    const w = g.world, cnt = new Float32Array(n), votes = new Float32Array(n * NCL), tS = new Float32Array(n), aS = new Float32Array(n), cfS = new Float32Array(n);
    const wxX = new Uint16Array(g.W), wxY = new Uint16Array(g.H);
    for (let x = 0; x < g.W; x++) wxX[x] = Math.min(this.CW - 1, (x * this.CW / g.W) | 0);
    for (let y = 0; y < g.H; y++) wxY[y] = Math.min(this.CH - 1, (y * this.CH / g.H) | 0);
    for (let y = 0; y < g.H; y++) {
      const row = wxY[y] * this.CW, crow = C.clY[y] * C.CLW;
      for (let x = 0; x < g.W; x++) {
        const c = row + wxX[x], i = y * g.W + x;
        cnt[c]++;
        if (!w.terrain[i]) continue;
        const cc = crow + C.clX[x];
        this.land[c]++; this.des[c] += w.desert[i]; this.cold[c] += w.cold[i];
        votes[c * NCL + C.tcls[i]]++; tS[c] += C.T0[cc] - C.lapse[i]; aS[c] += C.A[cc]; cfS[c] += C.cf[cc];
      }
    }
    for (let c = 0; c < n; c++) {
      const cx = c % this.CW, cy = (c / this.CW) | 0, L = this.land[c];
      const la = this.lat[c] = LAT_TOP - (cy + 0.5) * (g.H / this.CH) * DEG;
      const lo = this.lon[c] = -180 + (cx + 0.5) * (g.W / this.CW) * DEG;
      const al = Math.abs(la);
      if (L) { this.des[c] /= L; this.cold[c] /= L; }
      this.land[c] = L / Math.max(1, cnt[c]);
      this.mon[c] = boxVal(lo, la, MONSOON_ZONES);
      if (this.land[c] >= 0.15) {
        let best = 1, bv = -1; for (let k = 1; k < NCL; k++) if (votes[c * NCL + k] > bv) { bv = votes[c * NCL + k]; best = k; }
        this.cl[c] = best; this.Tm[c] = tS[c] / L; this.A[c] = aS[c] / L; this.cf[c] = cfS[c] / L;
      } else { // mostly sea: an oceanic climate for the latitude, nudged by whatever coast is in it
        this.cl[c] = OC; this.Tm[c] = L ? zonal(al) * 0.6 + (tS[c] / L) * 0.4 : zonal(al); this.A[c] = (0.4 + 0.42 * al) * (0.2 + 0.3 * this.land[c]); this.cf[c] = L ? cfS[c] / L : 0;
      }
      const tropicalish = this.cl[c] === OC || this.cl[c] === AF || this.cl[c] === AM || this.cl[c] === AW || this.cl[c] === CFA;
      this.hb[c] = tropicalish ? boxVal(lo, la, HURR_BASINS) * (1 - 0.6 * this.land[c]) : 0;
    }
    // per-player cached multipliers (grown on demand)
    this.inc = new Float32Array(256).fill(1); this.gro = new Float32Array(256).fill(1);
    this.lastRefresh = -1e9;
    this.ash = new Float32Array(n); this.frost = new Float32Array(n); // ash load per cell; crop-killing frost 0..1
    this.radOff = 0;
    this.updateSeason();
    for (let c = 0; c < n; c++) this.cells[c] = this.roll(c);
  }

  // ---- seasons and temperature ----
  updateSeason() {
    const sp = ((this.g.tick % YEAR) + YEAR) % YEAR / YEAR; // 0 = northern spring equinox
    this.sp = sp;
    const s = (sp * 4) | 0;
    if (s !== this.season) { this.season = s; this.dirty = true; }
  }
  // 1 = local midsummer, -1 = local midwinter
  summer(c) { return Math.sin(2 * Math.PI * this.sp) * (this.lat[c] < 0 ? -1 : 1); }
  // hurricane season peaks in late summer / early autumn (seas are warmest)
  hurrSeason(c) { return Math.max(0, Math.sin(2 * Math.PI * (this.sp - 0.2)) * (this.lat[c] < 0 ? -1 : 1)); }
  // nuclear-winter cooling in C: continents cool far more than oceans, high latitudes more than the tropics
  chill(c) {
    const w = this.g.winter || 0; if (w <= 0) return 0;
    const al = Math.abs(this.lat[c]);
    return 20 * w * (0.3 + 0.7 * this.land[c]) * (0.45 + 0.55 * Math.min(1, al / 50));
  }
  temp(c) { return this.Tm[c] + this.A[c] * this.summer(c) - this.chill(c); }

  // relative odds of each weather type in cell c right now, from its climate, season and temperature
  weights(c) {
    const T = this.temp(c), su = this.summer(c), S = Math.max(0, su), Wi = Math.max(0, -su), al = Math.abs(this.lat[c]);
    const wt = new Float32Array(WEATHER.length);
    switch (this.cl[c]) {
      case AF: wt[CLEAR] = 2; wt[RAIN] = 3; wt[STORM] = 3; wt[FOG] = 0.3; break;
      case AM:
        wt[CLEAR] = 1 + 5 * Wi; wt[MONSOON] = 9 * S * Math.max(0.6, this.mon[c]); wt[STORM] = 0.5 + 1.5 * S; wt[RAIN] = 0.4 + 1.6 * S;
        wt[HEAT] = 1.5 * Math.max(0, Math.sin(2 * Math.PI * (this.sp + 0.12)) * (this.lat[c] < 0 ? -1 : 1)); break; // pre-monsoon heat
      case AW: wt[CLEAR] = 2 + 4 * (1 - S); wt[STORM] = 2.5 * S; wt[RAIN] = 0.2 + 2.5 * S; wt[HEAT] = 1.2 * (1 - S); wt[SAND] = 0.3 * Wi; break;
      case BWH: wt[CLEAR] = 6; wt[HEAT] = 1 + 2.5 * S; wt[SAND] = 3; wt[RAIN] = 0.08; wt[STORM] = 0.05; break;
      case BWK: wt[CLEAR] = 6; wt[SAND] = 2; wt[SNOW] = 1.5 * Wi; wt[HEAT] = 0.6 * S; wt[RAIN] = 0.1; break;
      case BS: wt[CLEAR] = 5; wt[STORM] = 1.2 * S; wt[RAIN] = 0.8; wt[SAND] = 0.9; wt[HEAT] = 0.8 * S; wt[SNOW] = 1.2 * Wi; break;
      case CS: wt[CLEAR] = 3 + 4 * S; wt[HEAT] = 1.5 * S; wt[RAIN] = 0.15 + 3.8 * Wi; wt[STORM] = 0.1 + 0.7 * Wi; wt[FOG] = 0.3; break;
      case CFA: wt[CLEAR] = 3; wt[STORM] = 0.5 + 2.5 * S; wt[RAIN] = 2.5; wt[HEAT] = S; wt[FOG] = 0.4 * Wi; wt[SNOW] = 0.8 * Wi; break;
      case CFB: wt[CLEAR] = 2.5; wt[RAIN] = 4; wt[FOG] = 2; wt[STORM] = 0.3 + 0.6 * Wi; wt[SNOW] = 0.6 * Wi; break;
      case DFB: wt[CLEAR] = 3; wt[SNOW] = 4.5 * Wi; wt[BLIZZ] = 1.2 * Wi; wt[FOG] = 0.5; wt[STORM] = 2.5 * S; wt[RAIN] = 1.2 + 1.3 * S; wt[HEAT] = 0.4 * S; break;
      case DFC: { const L = Math.min(1, Wi + 0.3); wt[CLEAR] = 2; wt[SNOW] = 4 * L; wt[BLIZZ] = 2.2 * L; wt[FOG] = 0.8; wt[RAIN] = 2 * S; wt[STORM] = 0.5 * S; break; }
      case ET: wt[CLEAR] = 2; wt[SNOW] = 3; wt[BLIZZ] = 2 * (0.4 + Wi); wt[FOG] = 2; wt[RAIN] = S; break;
      case EF: wt[CLEAR] = 3; wt[SNOW] = 3; wt[BLIZZ] = 3.5; wt[FOG] = 0.5; break;
      case HL: wt[CLEAR] = 3; wt[FOG] = 1.5; wt[STORM] = 1.8 * S; wt[RAIN] = 1.5; wt[SNOW] = 2.5; wt[BLIZZ] = 0.6 * Wi; break;
      default: // open ocean
        if (al < 23) { wt[CLEAR] = 3; wt[RAIN] = 2; wt[STORM] = 2; wt[FOG] = 0.2; }
        else if (al < 60) { wt[CLEAR] = 2.5; wt[RAIN] = 3; wt[FOG] = 1.5; wt[STORM] = 1 + 0.8 * Wi; }
        else { wt[CLEAR] = 1.5; wt[SNOW] = 2.5; wt[FOG] = 2; wt[BLIZZ] = 1; wt[RAIN] = 0.5; }
    }
    wt[FOG] += 2 * this.cf[c]; // sea fog over cold currents (garúa, Namib fog, June gloom)
    // temperature decides rain or snow, storms or blizzards
    if (T < 0.5) {
      wt[SNOW] += wt[RAIN] * 0.9 + wt[MONSOON] * 0.5; wt[RAIN] = 0; wt[MONSOON] = 0;
      if (T < -5) wt[BLIZZ] += wt[STORM] * 0.5; else wt[SNOW] += wt[STORM] * 0.5;
      wt[STORM] = 0; wt[HEAT] = 0;
    } else if (T > 3) {
      wt[RAIN] += wt[SNOW]; wt[STORM] += wt[BLIZZ] * 0.5; wt[SNOW] = 0; wt[BLIZZ] = 0;
    }
    if (T < 22) wt[HEAT] *= clamp01((T - 16) / 6);
    else if (T > 28 && this.land[c] > 0.3) wt[HEAT] += (T - 28) * 0.15;
    if (T < 12) wt[SAND] *= 0.4;
    // hurricanes over warm basins in late summer
    if (this.hb[c]) wt[HURR] = 1.6 * this.hb[c] * this.hurrSeason(c);
    // nuclear winter: a dimmed sun means less evaporation and rain, failed monsoons, fewer hurricanes, more snow
    const w = this.g.winter || 0;
    if (w > 0) {
      const dry = 1 - 0.65 * Math.min(1, w * 1.3);
      wt[RAIN] *= dry; wt[STORM] *= dry * dry; wt[MONSOON] *= Math.max(0, 1 - w * 1.8); wt[HURR] *= Math.max(0, 1 - w * 2);
      wt[HEAT] *= Math.max(0, 1 - w * 2); wt[CLEAR] += 3 * w;
      if (wt[SNOW] && w > 0.15) wt[SNOW] *= 1 + w * 1.5;
    }
    return wt;
  }
  pick(wt) {
    let s = 0; for (const v of wt) s += v;
    let r = this.g.r() * s;
    for (let k = 0; k < wt.length; k++) { r -= wt[k]; if (r <= 0) return k; }
    return CLEAR;
  }
  roll(c) { return this.pick(this.weights(c)); }
  // can type k exist in cell c right now? (used for persistence and for fronts drifting in)
  fits(c, k) {
    if (k === ASH) return this.ash[c] > 0.3;
    const wt = this.weights(c); let s = 0; for (const v of wt) s += v;
    return wt[k] > s * 0.03;
  }
  // what a drifting system turns into when it crosses into cell c
  morph(c, k) {
    if ((k === RAIN || k === STORM) && this.cl[c] === AM && this.summer(c) > 0.2) return MONSOON; // a front feeds the monsoon
    if (this.fits(c, k)) return k;
    const T = this.temp(c);
    if (k === SNOW || k === BLIZZ) return T > 1 ? (this.fits(c, RAIN) ? RAIN : CLEAR) : SNOW;
    if (k === RAIN || k === STORM || k === MONSOON || k === HURR) return T < 1 ? (this.fits(c, SNOW) ? SNOW : CLEAR) : this.fits(c, RAIN) ? RAIN : CLEAR;
    return -1;
  }

  step() {
    const g = this.g, n = this.cells.length;
    this.updateSeason();
    // nuclear ashfall: sits over fresh fallout and trails downwind (further the deeper the winter)
    if (g.tick % 20 === 0) this.stepAsh();
    // weather systems drift: rows in the westerlies move east, trade-wind rows move west
    if (g.tick - this.lastDrift >= 150) {
      this.lastDrift = g.tick;
      for (let cy = 0; cy < this.CH; cy++) {
        const c0 = cy * this.CW, east = Math.abs(this.lat[c0]) > 30;
        if (g.r() < 0.35) continue; // not every row moves every time
        const row = this.cells.slice(c0, c0 + this.CW);
        for (let cx = 0; cx < this.CW; cx++) {
          const c = c0 + cx, cur = this.cells[c];
          if (cur === ASH || cur === SAND || cur === HEAT || cur === MONSOON || cur === HURR) continue; // local systems hold their ground
          const up = row[(cx + (east ? this.CW - 1 : 1)) % this.CW];
          if (up === ASH || up === SAND || up === HEAT || g.r() > 0.45) continue;
          const k = this.morph(c, up);
          if (k >= 0 && k !== this.cells[c]) { this.cells[c] = k; this.dirty = true; }
        }
      }
    }
    // a handful of cells re-roll every 2 s, so each cell gets a fresh look about every 30 s
    if (g.tick % 20 === 0) {
      const per = Math.max(1, Math.round(n / 15 * (1 + 2 * Math.min(1, g.winter || 0)))); // the climate shifts faster in a nuclear winter
      for (let k = 0; k < per; k++) {
        const c = this.cursor; this.cursor = (this.cursor + 11) % n; // stride 11 (coprime with 72*28) spreads changes across the map
        const cur = this.cells[c]; if (cur === ASH) continue;
        let nk = cur;
        if (!this.fits(c, cur)) nk = this.roll(c);
        else if (g.r() < 0.7) nk = this.roll(c); // otherwise the weather persists
        if (nk !== cur) { this.cells[c] = nk; this.dirty = true; }
      }
    }
    if (g.tick - this.lastRefresh >= REFRESH) this.refresh();
  }

  // sampled scan of the fallout map: every 4th row and column with a rotating offset (~50k reads every 2 s)
  stepAsh() {
    const g = this.g, n = this.cells.length, rad = g.rad, W = g.W, H = g.H, CW = this.CW, CH = this.CH;
    const w = Math.min(1, g.winter || 0);
    const hot = new Float32Array(n);
    if (rad) {
      const ox = this.radOff & 3, oy = (this.radOff >> 2) & 3; this.radOff = (this.radOff + 5) & 15;
      // 1 tile in 16 per call; over 16 calls every tile is covered
      for (let y = oy; y < H; y += 4) {
        const row = Math.min(CH - 1, (y * CH / H) | 0) * CW;
        for (let x = ox; x < W; x += 4) if (rad[y * W + x] > g.tick) hot[row + Math.min(CW - 1, (x * CW / W) | 0)]++;
      }
    }
    const reach = 0.25 + 0.6 * w; // how much ash a cell passes downwind each pass
    const next = new Float32Array(n);
    for (let c = 0; c < n; c++) next[c] = Math.max(hot[c] > 0 ? Math.min(1.5, 0.6 + hot[c] * 0.08) : 0, this.ash[c] * 0.93); // ~1.5 min to settle
    for (let cy = 0; cy < CH; cy++) {
      const east = Math.abs(this.lat[cy * CW]) > 30;
      for (let cx = 0; cx < CW; cx++) {
        const c = cy * CW + cx, a = this.ash[c]; if (a < 0.2) continue;
        const d = cy * CW + (cx + (east ? 1 : CW - 1)) % CW;
        next[d] = Math.max(next[d], a * reach);
        if (w > 0.4) { // deep winter: the plume spreads sideways too
          for (const dy of [-1, 1]) { const yy = cy + dy; if (yy >= 0 && yy < CH) { const e = yy * CW + cx; next[e] = Math.max(next[e], a * reach * 0.6); } }
        }
      }
    }
    this.ash = next;
    for (let c = 0; c < n; c++) {
      const on = next[c] > 0.3, cur = this.cells[c];
      if (on && cur !== ASH) { this.cells[c] = ASH; this.dirty = true; }
      else if (!on && cur === ASH) { this.cells[c] = this.roll(c); this.dirty = true; }
    }
    // crop-killing frost: growing-season temperatures pushed below ~8 C by the winter
    for (let c = 0; c < n; c++) {
      const ch = this.chill(c); if (ch <= 0) { this.frost[c] = 0; continue; }
      const T = this.temp(c), su = this.summer(c);
      this.frost[c] = su > -0.3 ? Math.max(0, Math.min(1, (8 - T) / 12)) * Math.min(1, ch / 4) : 0;
    }
  }

  // ---- per-player effects ----
  refresh() {
    const g = this.g; this.lastRefresh = g.tick;
    const np = Math.max(g.players.length + 1, 1);
    if (this.inc.length < np) { this.inc = new Float32Array(np * 2).fill(1); this.gro = new Float32Array(np * 2).fill(1); }
    const si = new Float64Array(np), sg = new Float64Array(np), sc = new Float64Array(np);
    const ter = g.world.terrain, own = g.owner, W = g.W, H = g.H;
    const tcls = this.clim.tcls, CI = this.CI, CG = this.CG;
    const off = (g.tick / REFRESH | 0) % STRIDE; // rotate the sample lattice so small nations get counted too
    for (let y = off; y < H; y += STRIDE) {
      const row = Math.min(this.CH - 1, (y * this.CH / H) | 0) * this.CW;
      for (let x = off; x < W; x += STRIDE) {
        const i = y * W + x, o = own[i]; if (o < 0 || o >= np) continue;
        const t = ter[i], c = row + Math.min(this.CW - 1, (x * this.CW / W) | 0), k = this.cells[c];
        const z = tcls[i];
        let a = CI[z], b = CG[z]; // the permanent climate of this land
        switch (k) {
          case CLEAR: a *= 1.05; break;
          case RAIN: b *= 1.03; break;
          case SNOW: b *= 0.85 - 0.1 * FARM[t]; break; // snow on farmland ruins the harvest
          case BLIZZ: a *= 0.93; b *= 0.85 - 0.12 * FARM[t]; break;
          case SAND: a *= 0.95; break;
          case HEAT: a *= t === 5 ? 0.9 : 0.96; b *= 0.95; break;
          case MONSOON: b *= 1 + 0.1 * FARM[t]; break;
          case HURR: a *= 0.9; b *= 0.9; break;
          case ASH: a *= 0.8; b *= 0.8; break;
        }
        const fr = this.frost[c]; if (fr) { b *= 1 - 0.25 * fr * FARM[t]; a *= 1 - 0.06 * fr; } // frost in the growing season
        si[o] += a; sg[o] += b; sc[o]++;
      }
    }
    for (let p = 0; p < np; p++) {
      if (sc[p]) { this.inc[p] = si[p] / sc[p]; this.gro[p] = sg[p] / sc[p]; }
      else { this.inc[p] = 1; this.gro[p] = 1; }
    }
  }
  incomeMult(p) { return p && p.id < this.inc.length ? this.inc[p.id] : 1; }
  growthMult(p) { return p && p.id < this.gro.length ? this.gro[p.id] : 1; }
  attackMult(p, def, tile) {
    const k = this.cellAt(tile); let m = 1;
    const g = this.g;
    if (MUD[k] && g.has(p, 'armor')) m *= 0.75;
    if (GROUNDS_AIR[k]) {
      m *= 0.8;
      if (g.has(p, 'air') && !(def && g.has(def, 'flak'))) m /= 1.35; // planes stay on the ground
    }
    if (k === ASH) m *= 0.9;
    if (this.climateAt(tile) === HL) m *= 0.92; // highlands favour the defender
    return m;
  }

  cellIndex(tile) { const g = this.g, x = tile % g.W, y = (tile / g.W) | 0; return Math.min(this.CH - 1, (y * this.CH / g.H) | 0) * this.CW + Math.min(this.CW - 1, (x * this.CW / g.W) | 0); }
  cellAt(tile) { return this.cells[this.cellIndex(tile)]; }
  weatherAt(tile) { return WEATHER[this.cellAt(tile)]; }
  tempAt(tile) {
    const c = this.cellIndex(tile), C = this.clim, g = this.g, x = tile % g.W, y = (tile / g.W) | 0, cc = C.clY[y] * C.CLW + C.clX[x];
    // the tile's own climate (finer than the weather cell): sea-level temperature minus altitude, same season and winter
    const T = g.world.terrain[tile] ? C.T0[cc] - C.lapse[tile] + C.A[cc] * this.summer(c) - this.chill(c) : this.temp(c);
    return Math.round(T - (this.cells[c] === ASH ? 3 : 0));
  }
  climateAt(tile) { return this.g.world.terrain[tile] ? this.clim.tcls[tile] : OC; }
  climateInfo(tile) { return CLIMATES[this.climateAt(tile)]; }
  base() { return { cw: this.CW, ch: this.CH, cells: [...this.cells], season: this.season, sp: +this.sp.toFixed(3) }; }
  delta() { if (!this.dirty) return null; this.dirty = false; return this.base(); }
  snapshot() { const s = this.base(); s.clim = { w: this.clim.CLW, h: this.clim.CLH, cells: [...this.clim.cls] }; return s; }
}
