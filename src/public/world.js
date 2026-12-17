// World generation: decodes the Natural Earth region raster and derives terrain
// from hand-placed real-world mountain ranges, deserts and forests plus noise.
import { MAP_W, MAP_H, LAT_TOP, DEG, REGIONS, REGION_RLE } from './map-data.js';

export const T = { OCEAN: 0, PLAINS: 1, FOREST: 2, HILLS: 3, MOUNTAIN: 4, DESERT: 5, ICE: 6 };
export const TERRAIN_NAMES = ['Ocean', 'Plains', 'Forest', 'Hills', 'Mountains', 'Desert', 'Tundra'];
// cost multiplier to conquer, and defense value
export const TERRAIN_COST = [99, 1.0, 1.35, 1.6, 2.4, 1.15, 1.5];

function decodeB64(s) {
  if (typeof atob === 'function') {
    const bin = atob(s); const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return new Uint8Array(Buffer.from(s, 'base64'));
}

function hash(x, y, s) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, s, oct = 5) {
  let sum = 0, amp = 0.5, f = 1, norm = 0;
  for (let i = 0; i < oct; i++) { sum += amp * vnoise(x * f, y * f, s + i * 17); norm += amp; amp *= 0.5; f *= 2; }
  return sum / norm;
}

// [lon,lat] polylines with width in degrees and strength
const RIDGES = [
  [[[73, 35], [80, 31], [88, 28], [95, 28]], 2.6, 1.0], // Himalaya
  [[[68, 35], [75, 37]], 2, 0.85], // Hindu Kush
  [[[-78, 8], [-77, -10], [-70, -20], [-70, -35], [-72, -50]], 1.8, 1.0], // Andes
  [[[-150, 62], [-125, 55], [-115, 45], [-108, 38], [-106, 32]], 3, 0.85], // Rockies
  [[[-120, 40], [-122, 48]], 1.4, 0.6], // Cascades/Sierra
  [[[-108, 28], [-98, 18]], 2, 0.7], // Sierra Madre
  [[[6, 45.5], [10, 46.5], [14, 47]], 1.4, 0.9], // Alps
  [[[-1, 42.7], [3, 42.5]], 1, 0.7], // Pyrenees
  [[[40, 43.5], [48, 41]], 1.5, 0.9], // Caucasus
  [[[59, 67], [58, 52]], 1.5, 0.6], // Urals
  [[[45, 36], [57, 27]], 2, 0.7], // Zagros
  [[[-8, 31], [9, 35]], 1.5, 0.7], // Atlas
  [[[36, 2], [34, -10]], 2, 0.6], // East African Rift
  [[[-84, 34], [-70, 45]], 1.5, 0.55], // Appalachians
  [[[70, 42], [85, 43], [95, 45]], 2.2, 0.85], // Tian Shan / Altai
  [[[6, 60], [14, 65], [20, 69]], 1.6, 0.65], // Scandes
  [[[146, -38], [149, -30], [145, -16]], 1.5, 0.55], // Great Dividing Range
  [[[28, -31], [31, -27]], 1.2, 0.6], // Drakensberg
  [[[98, 26], [101, 18]], 1.5, 0.6], // Indochina
  [[[13, 44], [20, 41]], 1.3, 0.55], // Dinaric
  [[[25, 47], [24, 45.5]], 1.2, 0.5], // Carpathians
];
const BLOBS_HILL = [[90, 33, 10, 3.5, 0.75], [39, 9, 4, 4, 0.7], [-47, -16, 7, 6, 0.35], [104, 35, 6, 4, 0.4]];
const DESERTS = [[10, 23, 23, 8], [47, 23, 9, 6.5], [71, 27, 3.5, 3], [57, 32, 6, 3], [105, 42, 11, 4], [83, 39, 7, 2.5],
  [21, -23, 5, 4], [15, -22, 2, 6], [128, -25, 16, 7.5], [-70, -23, 2, 7], [-114, 33, 5, 4], [-68, -45, 4, 5], [60, 41, 6, 3], [45, 6, 5, 4]];
const FORESTS = [[-62, -5, 14, 10], [22, 0, 10, 6], [100, 60, 45, 6], [-95, 55, 35, 5], [105, 12, 10, 10], [115, -2, 16, 6],
  [-82, 38, 9, 6], [30, 58, 16, 5], [-52, -25, 6, 5], [8, 7, 6, 3], [-125, 50, 5, 8], [135, 47, 6, 6]];

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay; const l = dx * dx + dy * dy;
  let t = l ? ((px - ax) * dx + (py - ay) * dy) / l : 0; t = Math.max(0, Math.min(1, t));
  const qx = ax + t * dx - px, qy = ay + t * dy - py; return Math.sqrt(qx * qx + qy * qy);
}
function ell(lon, lat, b) { const dx = (lon - b[0]) / b[2], dy = (lat - b[1]) / b[3]; return Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy)); }

export function buildWorld() {
  const W = MAP_W, H = MAP_H, N = W * H;
  const raw = decodeB64(REGION_RLE);
  const region = new Uint8Array(N);
  for (let i = 0, p = 0; i < raw.length; i += 2) { region.fill(raw[i], p, p + raw[i + 1]); p += raw[i + 1]; }
  const terrain = new Uint8Array(N);
  const elev = new Float32Array(N);
  const desert = new Float32Array(N), forest = new Float32Array(N), cold = new Float32Array(N);
  for (let y = 0; y < H; y++) {
    const lat = LAT_TOP - (y + 0.5) * DEG;
    for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!region[i]) continue;
      const lon = -180 + (x + 0.5) * DEG;
      const K = 0.45 / DEG; // noise is tuned in degrees, so it looks the same at any grid resolution
      const n = fbm(x / (22 * K), y / (22 * K), 3), n2 = fbm(x / (14 * K), y / (14 * K), 41);
      let e = n * 0.38;
      // domain-warped distance so ranges meander instead of following straight lines
      const wl = lon + (fbm(x / (10 * K), y / (10 * K), 77) - 0.5) * 7, wa = lat + (fbm(x / (10 * K), y / (10 * K), 78) - 0.5) * 5;
      const ridgeN = fbm(x / (5 * K), y / (5 * K), 91);
      for (const [pts, w, s] of RIDGES) {
        let d = 1e9; for (let k = 0; k + 1 < pts.length; k++) d = Math.min(d, segDist(wl, wa, pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1]));
        const ww = w * (1.3 + n2);
        if (d < ww * 1.8) e += s * Math.pow(Math.max(0, 1 - d / (ww * 1.8)), 1.4) * (0.35 + ridgeN * 1.1);
      }
      for (const b of BLOBS_HILL) e += ell(lon, lat, b) * b[4] * (0.7 + n2 * 0.6);
      elev[i] = e;
      let des = 0; for (const b of DESERTS) des = Math.max(des, ell(lon, lat, b));
      let fo = 0; for (const b of FORESTS) fo = Math.max(fo, ell(lon, lat, b));
      const greenland = lon > -75 && lon < -10 && lat > 59;
      const iceLat = 64 + (n2 - 0.5) * 14;
      desert[i] = des; forest[i] = fo;
      cold[i] = greenland ? 1 : Math.min(1, Math.max(0, (Math.abs(lat) - iceLat + 6) / 10));
      let t;
      if (lat > iceLat || lat < -54 || greenland) t = T.ICE;
      else if (e > 0.78) t = T.MOUNTAIN;
      else if (e > 0.56) t = T.HILLS;
      else if (des * 1.6 + (n2 - 0.5) * 0.7 > 0.45) t = T.DESERT;
      else if (fo * 1.5 + (n2 - 0.5) * 0.9 > 0.42 || (n2 > 0.66 && Math.abs(lat) > 40)) t = T.FOREST;
      else t = T.PLAINS;
      terrain[i] = t;
    }
  }
  const regionTotal = new Int32Array(REGIONS.length + 1);
  for (let i = 0; i < N; i++) regionTotal[region[i]]++;
  const continents = {};
  REGIONS.forEach((r, k) => { (continents[r.continent] ||= []).push(k + 1); });
  return { W, H, N, region, terrain, elev, desert, forest, cold, regions: REGIONS, regionTotal, continents };
}
