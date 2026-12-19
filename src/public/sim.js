// In the name of Freedom: authoritative game simulation. Runs in the browser (solo)
// and on the Node server (multiplayer). Pure logic, no DOM.
import { buildWorld, T, TERRAIN_COST } from './world.js';
import { CITY_TILE, CITY_NAMES, CITY_POP_K } from './city-data.js';
import { MAP_W, LAT_TOP, DEG } from './map-data.js';
import { Weather, CLIMATES } from './weather.js';
import { Terrain } from './terrain.js';
import { TECHS, FIELDS, ERAS, BRANCHES, fxm, fxs, hasFlag, picksIn, drawCost, rollOffer, availableIn, TECH_KEYS } from './science.js';
export { drawCost };
import { factionName } from './factions.js';
import { wealthOf } from './wealth.js';

export const TICK_MS = 100;
export const SPAWN_TICKS = 120;
export const WIN_SHARE = 0.85;

export const RANKS = ['Private', 'Sergeant', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'General',
  'Field Marshal', 'Generalissimo', 'Supreme Leader', 'Eternal Emperor'];
export const xpForLevel = l => Math.round(80 * Math.pow(l, 2.2));

export const DOCTRINES = {
  warlord: { name: 'Warlord', desc: '+15% attack power, fronts advance 10% faster', icon: '⚔️' },
  spymaster: { name: 'Spymaster', desc: '+20% attack against the Directorate, coups +10%', icon: '🕵️' },
  tycoon: { name: 'Oil Tycoon', desc: '+35% income, city improvements 20% cheaper', icon: '🛢️' },
  strongman: { name: 'Strongman', desc: '+25% defense, decrees 25% cheaper', icon: '🛡️' },
  scholar: { name: 'Scholar', desc: '+30% science points', icon: '🔬' },
};

// How the player's rebellion seized power. Each origin carries one of the doctrines above for the whole
// match, plus a head start that fits its story, granted the moment the uprising begins.
export const ORIGINS = {
  uprising: { name: 'Popular Uprising', icon: '✊', doc: 'strongman', tag: 'The streets rose first',
    desc: 'Start with 60% more fighters, stability 90, Free Radio and Rebel Militias. Always: +25% defense, decrees 25% cheaper.',
    start: { troops: 1.6, stab: 90, tech: ['radio', 'militia'] } },
  merchant: { name: 'Merchant Co-op', icon: '💰', doc: 'tycoon', tag: 'Bought the guards, then the city',
    desc: 'Start with 5x the treasury, Tax Collectors and a Central Bank. Always: +35% income, city improvements 20% cheaper.',
    start: { gold: 5, tech: ['tax', 'bank'] } },
  mutiny: { name: 'Military Mutiny', icon: '🎖️', doc: 'warlord', tag: 'The garrison turned its guns around',
    desc: 'Start with 2.2x the troops, Conscription and Artillery, but shakier stability (60). Always: +15% attack, fronts 10% faster.',
    start: { troops: 2.2, stab: 60, tech: ['draft', 'artillery'] } },
  underground: { name: 'Underground Network', icon: '🕵️', doc: 'spymaster', tag: 'Cells in every ministry',
    desc: 'Start with double the treasury, Free Press and Guerrilla Doctrine. Always: +20% attack against the Directorate, coups +10%.',
    start: { gold: 2, tech: ['media', 'guerrilla'] } },
  students: { name: 'Student Revolt', icon: '🎓', doc: 'scholar', tag: 'The universities walked out',
    desc: 'Start with Public Schools, Field Clinics and enough science for two discoveries. Always: +30% science.',
    start: { tech: ['schools', 'clinics'], draws: 2 } },
  partisans: { name: 'Mountain Partisans', icon: '🏔️', doc: 'strongman', tag: 'Twenty years in the hills',
    desc: 'Start with 30% more fighters, Guerrilla Doctrine, Entrenchment and Field Logistics. Always: +25% defense, decrees 25% cheaper.',
    start: { troops: 1.3, tech: ['guerrilla', 'trenches', 'logistics'] } },
};

// Money scale: every dollar figure is multiplied by MONEY, and the world economy (gdp) inflates over the match,
// so treasuries run from tens of thousands to billions. Prices inflate with it, slightly slower than income.
export const MONEY = 25;
// Each troop unit in the sim stands for this many soldiers on screen. Tanks and aircraft are counted separately.
export const SOLDIERS = 400;

// Nobody founds new cities: the world's real cities are there from the start. Owners improve them instead.
// Each city has a few improvement slots (more as it grows); every improvement has 3 levels.
// Every building has 3 levels. Benefits grow exponentially (x1, x3, x7 of the base effect) and so do costs (x1, x3, x9).
export const IMPROVEMENTS = {
  industry: { name: 'Factories', icon: '🏭', base: 1800, desc: 'City income +20% / +60% / +140%.' },
  finance: { name: 'Financial District', icon: '🏦', base: 3000, desc: 'City income +12% / +36% / +84%; counts as 1 / 3 / 7 banks for Central Bank interest.' },
  university: { name: 'University', icon: '🎓', base: 2200, desc: 'Science +2 / +6 / +14 points/s (+50% with Research Universities), more in big cities.' },
  barracks: { name: 'Barracks', icon: '🪖', base: 1600, desc: 'Troop cap +800 / +2,400 / +5,600 and troop growth +0.6 / +1.8 / +4.2 per tick.' },
  fort: { name: 'Fortifications', icon: '🏰', base: 1500, desc: 'Defense x1.4 / x1.7 / x2.2 within 6 / 8 / 10 tiles of the city.' },
  hospital: { name: 'Hospital', icon: '🏥', base: 1400, desc: 'Population growth +0.1 / +0.3 / +0.7%/yr and +1 / +3 / +7 stability (up to +8 in total).' },
  plaza: { name: 'Civic Plaza', icon: '🏛️', base: 1200, desc: 'Stability +1.5 / +4.5 / +10.5 and the city grows 10% / 30% / 70% faster.' },
  aa: { name: 'Air Defense', icon: '🛡️', base: 3000, tech: 'radar', desc: 'SAM batteries covering 14 tiles (18 with Flak Network). Shoot down enemy airstrikes (45% per site, more per level) and bomber-carried nukes (35%); ICBMs are hard to hit.' },
  harbor: { name: 'Naval Base', icon: '⚓', base: 4000, tech: 'ships', coastal: true, desc: 'Coastal cities only. Trade income, a patrol fleet that intercepts enemy transports nearby, faster landings from here.' },
  rail: { name: 'Rail Hub', icon: '🚉', base: 2400, tech: 'rails', desc: 'City income +8% / +24% / +56% and nation income +1% / +3% / +7%. Trains run from here.' },
  spaceport: { name: 'Spaceport', icon: '🚀', base: 60000, tech: 'station', desc: 'Science +8 / +24 / +56 points/s and city income +25% / +75% / +175%.' },
  arcology: { name: 'Arcology', icon: '🌆', base: 90000, tech: 'arcology', desc: 'The city grows 40% / 120% / 280% faster and the nation has room for more people.' },
  enrich: { name: 'Enrichment Plant', icon: '⚛️', base: 400000, proj: 'nukeprog', max: 1, desc: 'Centrifuge halls: each plant adds 1% to your next nuclear bomb every month. One per city, and each new plant costs more. Needs Restore Nuclear Capability (Grand Projects).' },
};
// building level -> effect units (exponential benefits)
export const impV = l => l > 0 ? Math.pow(2, Math.min(3, l)) - 1 : 0;
// city level from population: the starting level comes from the real metro size (1-5); every 30% of growth
// after that adds a level, up to 10. A city can hold as many building levels as its own level.
export const CITY_MAX = 10;
export const startLevel = popK => popK >= 10000 ? 5 : popK >= 5000 ? 4 : popK >= 2000 ? 3 : popK >= 700 ? 2 : 1;
export const cityLevel = b => Math.max(1, Math.min(b.cap || CITY_MAX, startLevel(b.pop0 || b.pop || 1) + Math.floor(Math.log(Math.max(1e-6, (b.pop || 1) / (b.pop0 || b.pop || 1))) / Math.log(1.3) + 1e-9)));
export const usedLevels = b => { let n = 0; for (const k in b.imp || {}) n += b.imp[k] || 0; return n; };
export const IMP_KEYS = Object.keys(IMPROVEMENTS);
export const IMP_MAX = 3;
export const FOCI = {
  none: { name: 'Balanced', icon: '⚖️', desc: 'No specialty.' },
  commerce: { name: 'Commerce', icon: '💰', desc: 'City income +40%.' },
  science: { name: 'Academia', icon: '🔬', desc: 'City science +60%, +1 point/s.' },
  military: { name: 'Garrison', icon: '🎖️', desc: 'City troop growth +60%, defense x1.25 within 6 tiles.' },
  culture: { name: 'Culture', icon: '🎭', desc: '+3 stability and the city grows 30% faster.' },
};
export const citySlots = lvl => Math.max(1, Math.min(CITY_MAX, lvl || 1));
export const AA_RANGE = 14, AA_RANGE_FLAK = 18;
// legacy name kept for old UI code paths
export const BUILDINGS = {};

// How likely a bot nation (q) is to accept an alliance from p. Pure, so the client can show the same odds.
// ctx: { atWar, commonEnemy (bool or the enemy's name), neighbors, qLosing, qAlliedWithMyEnemy }
export function allyOdds(p, q, ctx = {}) {
  const reasons = []; let o = 0.45;
  const add = (v, txt) => { if (!v) return; o += v; reasons.push(`${v > 0 ? '+' : '−'} ${txt}`); };
  if (ctx.commonEnemy) add(0.25, 'common enemy' + (typeof ctx.commonEnemy === 'string' ? `: ${ctx.commonEnemy}` : ''));
  if (ctx.neighbors && !ctx.atWar) add(0.15, 'peaceful neighbors');
  if (ctx.qLosing) add(0.1, 'they are losing a war');
  if (ctx.regimeStrong) add(0.1, 'the Directorate threatens everyone');
  if (ctx.atWar) add(-0.5, 'at war with you');
  const extra = Math.max(0, (q.allies?.length || 0) - 2);
  if (extra) add(-0.08 * extra, `they already have ${q.allies.length} allies`);
  if (ctx.qAlliedWithMyEnemy) add(-0.3, 'allied with your enemy');
  const sp = p.tiles + p.troops / 20, sq = Math.max(1, q.tiles + q.troops / 20);
  if (sp > sq * 1.1) add(Math.min(0.1, (sp / sq - 1) * 0.1), 'you are stronger');
  else if (sp < sq * 0.2) add(-0.15, 'you are tiny next to them');
  return { odds: Math.max(0.03, Math.min(0.95, o)), reasons };
}

export { TECHS, FIELDS, ERAS, BRANCHES };
const ROUGH = [false, false, true, true, true, false, true]; // forest, hills, mountains, tundra

// Military orders (right-click menu): betrayal, sea landings, strikes and super-weapons. Some need science.
// cost: list price in $ (inflates with the economy); sp: science points; secs: extra seconds of income added to the price.
export const DECREES = {
  betray: { name: 'Betray Ally', icon: '🗡️', cost: 0, secs: 0, cd: 300, infamy: 22, target: 'ally', desc: 'End an alliance, steal 10% of their gold, and hit them at double strength for 20s.' },
  invade: { name: 'Naval Invasion', icon: '🚢', cost: 300, secs: 2, cd: 30, infamy: 0, target: 'tile', desc: 'Ship your send-% of reserves across the sea and land them at the coast you click.' },
  airstrike: { name: 'Airstrike', icon: '✈️', cost: 3000, secs: 15, cd: 80, infamy: 3, target: 'tile', desc: 'Jets bomb a 3-tile area (4 with Air Power) after a short flight: kills troops there and on nearby fronts, may damage city improvements, and leaves the ground 40% easier to take for 20s. Bomb a volcano to sink it.' },
  shell: { name: 'Shore Bombardment', icon: '💣', cost: 60000, secs: 60, cd: 250, infamy: 12, target: 'tile', tech: 'battleships', desc: 'Shell an enemy coast within 25 tiles of your Naval Base: you take their land in a 5-tile radius.' },
  missile: { name: 'Missile Strike', icon: '🚀', cost: 0, secs: 0, cd: 15, infamy: 4, target: 'tile', proj: 'missiles', desc: 'Fire one ballistic missile from your arsenal at any land: it hits a 5-tile area within a second or two.' },
  nuke: { name: 'Nuclear Strike', icon: '☢️', cost: 250000, secs: 120, cd: 250, infamy: 30, target: 'tile', tech: 'nuke', proj: 'nukeprog', desc: 'A bomber delivers it. Everything within 10 tiles is erased and irradiated for 60s.' },
  orbital: { name: 'Orbital Strike', icon: '🔆', cost: 400000, secs: 120, cd: 300, infamy: 18, target: 'tile', tech: 'laser', proj: 'orbitalprog', desc: 'A laser from orbit erases a 6-tile area instantly. No fallout.' },
  gravlance: { name: 'Graviton Lance', icon: '🌀', cost: 1500000, secs: 150, cd: 400, infamy: 20, target: 'tile', tech: 'gravlance', proj: 'gravprog', desc: 'A gravity beam erases a 7-tile area and carves a permanent crater, maybe below sea level. No fallout.' },
  genesis: { name: 'Genesis', icon: '🌋', cost: 3000000, secs: 120, cd: 600, infamy: 0, target: 'tile', tech: 'genesis', proj: 'genesisprog', desc: 'Raise a new island of your own from the sea. Click ocean within 12 tiles of your coast.' },
};

// The Sovereign Directorate (internally 'regime'): the corrupt government. It never negotiates: no peace, no alliances, no diplomacy of any kind.
// The corrupt government that ruled the whole world before the uprising. Every tile nobody
// has liberated is still its land. It starts hollow and broke, then reforms, researches the same science
// and plans counteroffensives against the rebel nations.
export const REGIME = { name: 'The Sovereign Directorate', short: 'the Directorate', color: [150, 18, 32] };

// National budget: a share of gross income ('spend') is diverted every second into three ministries; the rest
// goes to the reserves (the treasury) and, when it is on, auto construction (a flat 25% of taxes).
// Each ministry builds an investment stock that decays ~2%/s, so only sustained funding keeps its effects.
// Effect level L: 0 = unfunded (mild malus), ~1 = a balanced budget, up to 4 when a ministry gets everything.
// The old Police and Infrastructure ministries were folded in: Defense & Security keeps order, Science & Industry builds.
export const BUDGET = {
  military: { name: 'Defense & Security', icon: '🛡️', desc: 'Recruits, the mobilization ceiling, front power and front speed. Also the police: stability, and resistance to coups and uprisings.' },
  health: { name: 'Health & Welfare', icon: '🏥', desc: 'Faster, steadier population growth and room to grow. Shrugs off pandemics, famine and nuclear winter; more wounded soldiers survive.' },
  research: { name: 'Science & Industry', icon: '🏭', desc: 'Cheaper research, more income, cheaper buildings and a slowly rising productivity bonus.' },
};
export const BUDGET_KEYS = Object.keys(BUDGET);
export const BUDGET_PRESETS = {
  balanced: { name: 'Balanced', alloc: { military: 0.4, health: 0.25, research: 0.35 } },
  war: { name: 'War Footing', alloc: { military: 0.65, health: 0.15, research: 0.2 } },
  welfare: { name: 'Welfare State', alloc: { military: 0.2, health: 0.5, research: 0.3 } },
  tech: { name: 'Tech Race', alloc: { military: 0.2, health: 0.2, research: 0.6 } },
  iron: { name: 'Iron Fist', alloc: { military: 0.7, health: 0.1, research: 0.2 } },
};
export const YEAR_TICKS = 120; // one calendar month per second: a year takes 12 seconds, a 25-minute game spans about 125 years
// growth, prosperity and pacing rates were tuned when a year was 365 ticks; they keep that real-time speed
export const PACE_TICKS = 365;
export const START_YEAR = 2000;
const WORLD_POP_2020 = 6.1e9; // the world in 2000
const METRO = 2500000; // people in a newly founded capital region
const STANDING = 1500; // units of professional army every nation starts with; not counted against civilian mobilization
const POP_UNIT = 31000; // people in an average land tile in 2020: the yardstick for recruits and income
const sgn = (v, d = 0) => (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d);
// people each tile can hold in 2020: farmland and monsoon river plains are crowded, deserts and tundra nearly empty,
// and every real city adds its metro population. Scaled so the whole world holds 7.8 billion.
let TCAP = null;
function popCapacity(g) {
  if (TCAP && TCAP.length === g.N) return TCAP;
  const w = g.world, N = g.N, cap = new Float32Array(N);
  const TB = [0, 1.0, 0.45, 0.55, 0.12, 0.06, 0];
  const CM = { ocean: 0, Af: 0.8, Am: 2.4, Aw: 1.1, BWh: 0.12, BWk: 0.12, BS: 0.45, Cs: 1.2, Cfa: 2.0, Cfb: 1.4, Dfb: 0.9, Dfc: 0.1, ET: 0.02, EF: 0, H: 0.45 };
  const cmul = CLIMATES.map(c => CM[c.key] ?? 0.6);
  let rural = 0;
  for (let i = 0; i < N; i++) {
    const t = w.terrain[i]; if (!t) continue;
    let v = TB[t] ?? 0.3;
    const ci = g.weather.climateAt ? g.weather.climateAt(i) : -1;
    if (ci >= 0) v *= cmul[ci] ?? 0.6;
    cap[i] = v; rural += v;
  }
  let urban = 0; const add = new Float64Array(CITY_TILE.length);
  for (let k = 0; k < CITY_TILE.length; k++) { const i = CITY_TILE[k]; if (i >= 0 && i < N && w.terrain[i]) { add[k] = CITY_POP_K[k] * 1000; urban += add[k]; } }
  // cities hold at most ~55% of everyone (2020 urbanisation); the countryside takes the rest
  const urbScale = Math.min(1, WORLD_POP_2020 * 0.55 / Math.max(1, urban));
  const ruralScale = (WORLD_POP_2020 - urban * urbScale) / Math.max(1e-9, rural);
  for (let i = 0; i < N; i++) cap[i] *= ruralScale;
  for (let k = 0; k < CITY_TILE.length; k++) if (add[k]) cap[CITY_TILE[k]] += add[k] * urbScale;
  return (TCAP = cap);
}

const BOT_PREFIX = ['People\'s Republic of', 'Free State of', 'Iron Junta of', 'Sultanate of', 'Grand Duchy of', 'Federation of',
  'Holy Dominion of', 'United Provinces of', 'Revolutionary Council of', 'Emirate of', 'Commonwealth of', 'Empire of', 'Syndicate of', 'Cartel State of'];
const BOT_ROOT = ['Vel', 'Kar', 'Zan', 'Ost', 'Mor', 'Tal', 'Bri', 'Quor', 'Esh', 'Dra', 'Lun', 'Pax', 'Sev', 'Ulm', 'Ny', 'Rho', 'Vor', 'Cad', 'Fen', 'Ix'];
const BOT_SUFFIX = ['aria', 'ovia', 'stan', 'mark', 'heim', 'andor', 'esh', 'ara', 'gonia', 'ova', 'land', 'ica', 'ium', 'enia'];
const TOWN_A = ['Port ', 'Fort ', 'New ', 'Old ', '', '', '', '', 'San ', 'Bad '];
const TOWN_B = ['Bel', 'Kor', 'Mar', 'Tor', 'Ash', 'Vin', 'Sol', 'Dun', 'Kel', 'Rav', 'Zar', 'Mon', 'Lis', 'Hal', 'Ost', 'Bra', 'Cor', 'Ely', 'Nar', 'Tam'];
const TOWN_C = ['grad', 'ford', 'haven', 'polis', 'abad', 'ville', 'burg', 'mouth', 'pur', 'dale', 'stad', 'ka', 'ora', 'ton', 'is', 'wick'];
export const MAX_PLAYERS = 128;
export const PALETTE = [[231, 76, 60], [52, 152, 219], [46, 204, 113], [241, 196, 15], [155, 89, 182], [230, 126, 34], [26, 188, 156],
  [236, 64, 122], [141, 110, 255], [255, 138, 101], [205, 220, 57], [0, 188, 212], [255, 87, 34], [103, 58, 183], [139, 195, 74],
  [255, 193, 7], [63, 81, 181], [244, 143, 177], [0, 150, 136], [255, 152, 0], [120, 144, 156], [124, 179, 66], [41, 182, 246], [171, 71, 188]];

const CITY_GRID = new Map();
for (let k = 0; k < CITY_TILE.length; k++) { const i = CITY_TILE[k], key = (((i / 800) | 0) / 10 | 0) * 1000 + ((i % 800) / 10 | 0); if (!CITY_GRID.has(key)) CITY_GRID.set(key, []); CITY_GRID.get(key).push(k); }

// first colours come from the hand-picked palette, the rest are spread around the colour wheel
export function playerColor(id) {
  if (id < PALETTE.length) return PALETTE[id];
  const h = (id * 137.508) % 360, sat = 0.55 + ((id * 7) % 5) * 0.08, l = 0.42 + ((id * 11) % 4) * 0.07;
  const k = n => (n + h / 30) % 12, a = sat * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return [f(0), f(8), f(4)];
}

function mulberry32(a) {
  return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  get size() { return this.v.length; }
  push(key, val) {
    const k = this.k, v = this.v; let i = v.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v; const top = v[0]; const lk = k.pop(), lv = v.pop(); const n = v.length;
    if (n) {
      let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

let WORLD = null;
export function getWorld() { return WORLD ||= buildWorld(); }

export const townIncome = lvl => 8 * Math.pow(1.6, lvl - 1); // gold per second
export const TOWN_MAX = 10;
// Random world events. Disasters open a crisis you can pay to contain before the deadline;
// ignore it and things get worse. Resource discoveries appear on the map for anyone to grab.
export const DISASTERS = {
  quake: { name: 'Earthquake', icon: '🏚️', fix: 'Fund disaster relief', fixDesc: 'Restores stability and rebuilds the army. Ignored: riots.' },
  tsunami: { name: 'Tsunami', icon: '🌊', fix: 'Rebuild the sea walls', fixDesc: 'The flooded coast returns to you. Ignored: it stays lost.' },
  wildfire: { name: 'Wildfire', icon: '🔥', fix: 'Send water bombers', fixDesc: 'Puts the fire out. Ignored: income -30% while it burns.' },
  plague: { name: 'Pandemic', icon: '🦠', fix: 'Mass vaccination', fixDesc: 'Cures it at once. Ignored: troop growth and income crippled for 45s.' },
  volcano: { name: 'Volcanic Eruption', icon: '🌋', fix: 'Evacuate the region', fixDesc: 'Saves the garrison. Ignored: the ash zone falls out of your control.' },
  hurricane: { name: 'Hurricane', icon: '🌀', fix: 'Emergency rebuilding', fixDesc: 'Towns recover. Ignored: coastal towns lose more levels.' },
  drought: { name: 'Drought', icon: '🏜️', fix: 'Import grain', fixDesc: 'Ends it. Ignored: income -25% and unrest for 60s.' },
  flood: { name: 'Flood', icon: '🌧️', fix: 'Build levees', fixDesc: 'The towns recover. Ignored: the river towns lose another level.' },
};
// Grand projects: the money sink of the mid and late game. Costs are in dollars and climb with every repeat.
// target: 'city' (one of your cities), 'tile' (your own land), 'nation' (a rival's land), or none.
export const PROJECTS = {
  // civilian
  megacity: { cat: 'civ', name: 'Megacity Charter', icon: '🌆', base: 5e8, growth: 2.4, secs: 90, max: 60, target: 'city', desc: 'Lifts one city past its size cap by one level (up to level 20) and settles a new wave of people there, so it grows a level at once. Click the city after choosing. Repeatable, each charter costs more.' },
  found: { cat: 'civ', name: 'New City Charter', icon: '🏗️', base: 2e9, growth: 3, secs: 300, max: 40, target: 'tile', desc: 'Found a brand-new city on your own land, at least 6 tiles from any other city. It starts at level 2 and grows like any other. Very expensive, and each one costs three times the last.' },
  capital: { cat: 'civ', name: 'Grand Capital', icon: '🏛️', base: 2.5e8, growth: 7, secs: 60, max: 5, desc: 'Five stages, from a Capitol Complex to a World Capital: each adds a landmark to your capital, lifts its level cap, multiplies its income, and gives your nation more science, growth, stability and a defense umbrella around the capital. Lose the capital and you lose the bonus.' },
  wealth: { cat: 'civ', name: 'Sovereign Wealth Fund', icon: '💹', base: 3e8, growth: 2.4, secs: 120, max: 99, auto: true, desc: 'Invest abroad for good: +10% income for the rest of the match, and it compounds with every round. Repeatable.' },
  elevator: { cat: 'civ', name: 'Space Elevator', icon: '🛗', base: 2e11, growth: 1, secs: 300, max: 1, tech: 'station', desc: 'A cable to orbit: income +30%, science +30% for the rest of the match.' },
  // military
  legion: { cat: 'mil', name: 'Foreign Legion', icon: '🪖', base: 2e8, growth: 2, secs: 60, max: 99, auto: true, desc: 'Hire a mercenary army on the spot: +40% of your troop cap joins your reserves. Repeatable, each contract costs more.' },
  missiles: { cat: 'mil', name: 'Missile Arsenal', icon: '🚀', base: 3e8, growth: 1.6, secs: 30, max: 99, auto: true, tech: 'precision', offensive: true, desc: 'Build 3 conventional ballistic missiles. Fire them from the right-click menu anywhere on the map: a fast, hard-to-stop strike on a 5-tile area. Repeatable.' },
  nukeprog: { cat: 'mil', name: 'Restore Nuclear Capability', icon: '☢️', base: 3e8, growth: 1, secs: 45, max: 1, offensive: true, desc: 'Crack open the vaults the Directorate sealed: the warhead designers, the weapons labs and the launch codes. Three hardened silos are dug at once and Nuclear Command opens (N). Then build Enrichment Complexes to make bombs.' },
  enrichproj: { cat: 'mil', name: 'Enrichment Complex', icon: '⚛️', base: 1.5e8, growth: 1.35, secs: 25, max: 99, cd: 30, req: 'nukeprog', auto: true, offensive: true, desc: 'Centrifuge halls in your cities, each adding 1% to your next bomb every month. The first complex opens 3 plants at once, every one after adds 1 more. Repeatable.' },
  silos: { cat: 'mil', name: 'Nuclear Silo Network', icon: '🗼', base: 6e9, growth: 1, secs: 300, max: 999, req: 'nukeprog', offensive: true, desc: 'Dig three hardened silos spread across your land. Bombs from your Enrichment Plants can only be launched from a silo you still hold, through the Arsenal tab. Buy it again to rebuild silos you have lost.' },
  abm: { cat: 'mil', name: 'Missile Defense Shield', icon: '🛡️', base: 5e9, growth: 1.8, secs: 240, max: 20, auto: true, desc: 'Early-warning satellites, tracking radars and silo-based interceptors. Each level adds 5 interceptors to your stockpile and rebuilds them faster. Interceptors rise against each incoming warhead in mid-course. A thin shield hits about a quarter of the time and a big salvo empties it; every level sharpens the odds and fires more interceptors per warhead, so a rich, deep shield stops nukes reliably. Ordinary air defense can barely touch a warhead. Repeatable.' },
  orbitalprog: { cat: 'mil', name: 'Orbital Weapons Platform', icon: '🔆', base: 1e11, growth: 1, secs: 300, max: 1, tech: 'laser', offensive: true, desc: 'Launch the laser grid. Unlocks Orbital Strike.' },
  decap: { cat: 'mil', name: 'Decapitation Campaign', icon: '🎯', base: 1e11, growth: 2.2, secs: 600, max: 10, awake: true, auto: true, offensive: true, regime: true, desc: 'Special forces and spy satellites hunt the Directorate\'s commanders. A quarter of its army is lost at once, and its recruiting and striking power fall 8% for good (it stacks, down to 40%). Every movement benefits. Late-game and very expensive. Repeatable.' },
  blackout: { cat: 'mil', name: 'Grid Blackout', icon: '🔌', base: 2e11, growth: 2.2, secs: 600, max: 10, awake: true, auto: true, offensive: true, regime: true, desc: 'A cyber offensive darkens the Directorate\'s command networks. Its garrisons hold 8% less firmly for good (it stacks, down to 40%), and its land along your border collapses into your hands. Late-game and very expensive. Repeatable.' },
};
export const PROJECT_KEYS = Object.keys(PROJECTS);
export const CAPITAL_TIERS = ['Capitol Complex', 'Grand Boulevard', 'Skyline of Power', 'Arcology Spire', 'World Capital'];
const NEW_CITY_NAMES = ['Liberty', 'Concord', 'New Dawn', 'Unity', 'Esperanza', 'Freeport', 'Aurora', 'Solidarity', 'Independence', 'Fraternity', 'Victoria', 'Novagrad', 'Harmony'];
export const DEPOSITS = {
  oil: { name: 'Oil Field', icon: '🛢️', mult: 1 },
  gold: { name: 'Gold Rush', icon: '⛏️', mult: 1.3 },
  rare: { name: 'Rare Earth Lode', icon: '💎', mult: 1.6 },
  uranium: { name: 'Uranium Vein', icon: '☢️', mult: 2 },
};
// the field advisor's lessons and what each one pays into the treasury (about $1.1M in all)
// rough regional boxes (lon/lat) used only to balance how many real cities each part of the world starts with
export function townRegion(i) {
  const lon = (i % MAP_W) * DEG - 180, lat = LAT_TOP - Math.floor(i / MAP_W) * DEG;
  if (lon >= -170 && lon < -50 && lat >= 15 && lat < 75) return 'NA';
  if ((lon >= 30 && lat >= 50 && lat < 78 && !(lon < 32 && lat < 56) && !(lon < 40 && lat < 52.5) && !(lon >= 87 && lon < 120 && lat < 51.5)) || (lon >= 38.5 && lon < 48 && lat >= 43 && lat < 50) || (lon >= 131 && lon < 141 && lat >= 42.5 && lat < 50)) return 'RU';
  if (lon >= 100 && lon < 146 && lat >= 20 && lat < 55) return 'EA';
  if (lon >= -20 && lon < 52 && lat >= -36 && lat < 37.5 && !(lon > 34 && lat > 29) && !(lon > 36.5 && lat > 15.5) && !(lon > 42.5 && lat > 11.5)) return 'AF';
  if ((lon >= 52 && lon < 87 && lat >= 36 && lat < 52) || (lon >= 60 && lon < 71 && lat >= 29 && lat < 36)) return 'CA';
  if (lon >= 95 && lon < 141 && lat >= -11 && lat < 6) return 'ID';
  if (lon >= 112 && lon < 155 && lat >= -45 && lat < -10) return 'AU';
  return 'other';
}
const TOWN_QUOTA = { AF: 31, CA: 6, ID: 9, AU: 7, RU: 14 };
export const TUT_REWARDS = { click: 60000, drag: 80000, grow: 100000, sciopen: 50000, pick: 100000, autosci: 50000, citiesopen: 50000, cityopen: 60000, improve: 100000, autobuild: 60000, budgetopen: 50000, budget: 80000, projopen: 50000, project: 120000, graduate: 100000 };
export const PEACE_TICKS = 300; // the first 30 seconds of the uprising: rebels cannot attack each other, only the Directorate
export const NUKE_FLIGHT = 40; // ticks the bomber needs to reach the target

export class Game {
  constructor(opts = {}) {
    this.world = getWorld();
    const { W, H, N } = this.world;
    this.W = W; this.H = H; this.N = N;
    this.rng = mulberry32(opts.seed ?? (Math.random() * 2 ** 31) | 0);
    this.owner = new Int16Array(N).fill(-1);
    this.scorched = new Int32Array(N);
    this.rad = new Int32Array(N);
    this.bombed = new Int32Array(N); // airstrike softening: defense x0.6, and burnt ground no longer slows the attacker
    this.players = [];
    this.attacks = [];
    this.boats = [];
    this.ops = [];
    this.strikes = [];
    this.buildings = new Map();
    this.tick = 0;
    this.phase = 'spawn';
    this.changed = [];
    this.events = [];
    this.nextId = 1;
    this.landTotal = 0;
    for (let i = 0; i < N; i++) if (this.world.terrain[i]) this.landTotal++;
    this.R = this.world.regions.length + 1;
    this.regionCount = new Int32Array(MAX_PLAYERS * this.R);
    this.winner = null;
    this.doomsday = null;
    this.gdp = 1;
    this.fronts = new Map();
    this.winter = 0; // nuclear winter, 0..1 world-wide (soot in the stratosphere)
    this.flagged = new Set(); // tiles clients currently show as scorched or irradiated
    this.soot = 0; // soot still rising: settles into winter over ~20s
    this.warT = new Int32Array(MAX_PLAYERS * MAX_PLAYERS).fill(-100000); // last tick two nations fought
    this.allyCd = new Map(); // pair -> tick until a rejected alliance can be asked again
    this.latRow = new Float32Array(this.H); for (let y = 0; y < this.H; y++) this.latRow[y] = Math.abs(LAT_TOP - (y + 0.5) * DEG);
    this.weather = new Weather(this);
    this.terrain = new Terrain(this);
    this.tcap = popCapacity(this);
    // real-world wealth per person of every country (prosperity 1 = the 2001 world average)
    this.regW = new Float32Array(this.R).fill(1);
    for (let k = 1; k < this.R; k++) this.regW[k] = wealthOf(this.world.regions[k - 1].name);
    this.year = START_YEAR;
    this.crises = []; this.deposits = []; this.nextWorldEvent = 0; this.nextDeposit = 0;
    this.spawnTicks = opts.spawnTicks ?? SPAWN_TICKS;
    this.usedNames = new Set();
    this.seedTowns(opts.towns ?? 200);
    // the Sovereign Directorate: strength 0..~7, its own science, and the counteroffensives it plans
    this.regime = { tech: [], str: 0.15, nextTech: 0, nextOp: 0, plan: null, ops: [], off: null, phase: 1, collapsed: false, broken: false, sp: 0, strikes: 0, comp: null, heart: 0, heartSize: 0, heartPeak: 0, gen: 0, coal: {} };
    this.regimeTiles = 0;
  }

  r() { return this.rng(); }
  emit(e) { this.events.push(e); }
  // names come from the real town nearest to where the city is founded
  townName(i) {
    if (i >= 0) {
      const [x, y] = this.xy(i); let best = -1, bd = 1e9;
      const bx = (x / 10) | 0, by = (y / 10) | 0;
      for (let r = 0; r <= 3 && (best < 0 || r <= 1); r++) for (let gy = by - r; gy <= by + r; gy++) for (let gx = bx - r; gx <= bx + r; gx++) {
        if (Math.max(Math.abs(gx - bx), Math.abs(gy - by)) !== r) continue;
        for (const k of CITY_GRID.get(gy * 1000 + gx) || []) {
          if (this.usedNames.has(k)) continue;
          const c = CITY_TILE[k], d = (c % this.W - x) ** 2 + (((c / this.W) | 0) - y) ** 2;
          if (d < bd) { bd = d; best = k; }
        }
      }
      if (best >= 0 && bd <= 30 * 30) { this.usedNames.add(best); return CITY_NAMES[best]; }
    }
    return TOWN_A[(this.r() * TOWN_A.length) | 0] + TOWN_B[(this.r() * TOWN_B.length) | 0] + TOWN_C[(this.r() * TOWN_C.length) | 0];
  }

  // neutral towns sit on real cities, biggest first, spaced out so the map stays readable.
  // Regional balance: Africa, Central Asia, Indonesia, Australia and Russia get a few more of their real cities.
  seedTowns(n) {
    let placed = 0;
    const add = (k, i) => {
      const pop = Math.max(50, CITY_POP_K[k]);
      const lvl = startLevel(pop);
      this.usedNames.add(k);
      this.buildings.set(i, { type: 'city', owner: -1, lvl, since: 0, name: CITY_NAMES[k], stash: Math.round((2000 + this.r() * 6000) * lvl * MONEY), imp: {}, focus: 'none', pop, pop0: pop });
    };
    for (let k = 0; k < CITY_TILE.length && placed < n; k++) {
      const i = CITY_TILE[k]; const t = this.world.terrain[i];
      if (!t || t === T.ICE) continue;
      if (this.nearBuilding(i, 9)) continue;
      add(k, i); placed++;
    }
    if (n < 150) return;
    const count = r => { let c = 0; for (const [j, b] of this.buildings) if (b.type === 'city' && townRegion(j) === r) c++; return c; };
    for (const [r, q] of Object.entries(TOWN_QUOTA)) {
      let have = count(r);
      for (let k = 0; k < CITY_TILE.length && have < q; k++) {
        const i = CITY_TILE[k]; const t = this.world.terrain[i];
        if (!t || t === T.ICE || this.usedNames.has(k) || townRegion(i) !== r || this.nearBuilding(i, 7)) continue;
        add(k, i); have++;
      }
    }
  }
  nearBuilding(i, d) {
    const [x, y] = this.xy(i);
    for (const [j] of this.buildings) { const [bx, by] = this.xy(j); if ((bx - x) ** 2 + (by - y) ** 2 < d * d) return true; }
    return false;
  }

  addPlayer(name, opts = {}) {
    const id = this.players.length;
    if (id >= MAX_PLAYERS) return null;
    const p = {
      id, name: String(name || 'Commander').slice(0, 64), color: playerColor(id), bot: !!opts.bot, alive: true,
      spawned: false, troops: 2500, gold: 40000, tiles: 0, capital: -1, doctrine: ORIGINS[opts.doctrine]?.doc || (DOCTRINES[opts.doctrine] ? opts.doctrine : 'warlord'), origin: ORIGINS[opts.doctrine] ? opts.doctrine : null,
      xp: 0, level: 1, combo: 0, comboTimer: 0, bestCombo: 0, infamy: 0, stability: 70, allies: [], allyReq: [],
      fx: {}, cd: {}, kills: 0, peak: 0, captured: 0, towns: 0, looted: 0, peakGold: 0, earned: 0, regions: [], built: Object.fromEntries(IMP_KEYS.map(k => [k, 0])),
      cities: 0, banks: 0, forts: [], ports: [], aa: [], famine: 0, popLoss: 0, latSum: 0, sunk: 0, tech: [], nukes: 0, bribes: 0, aiNext: 0, aiMood: this.r(), incomeCache: 0,
      pop: 0, capSum: 0, wCap: 0, wSum: 0, peakPop: 0, starved: 0, popGrowth: 0, gross: 0, budget: { ...BUDGET_PRESETS.balanced.alloc }, spend: 0.3, inv: null,
      lv: { military: 1, health: 1, infra: 1, research: 1, police: 1 }, budgetNext: 0,
      auto: 0, robots: 0, robotIn: 0, replic: 0, armyPrev: 0, armyGain: 0, unrest: 0,
      sp: 0, spRate: 0, spEarned: 0, offer: null, extra: 0, rerolls: 0, autoSci: false, autoBud: false,
      tax: 0.3, prosper: 1, prosperRate: 0, autoBuild: 0.25, buildFund: 0, buildFlow: 0, nextBuild: null,
      barracks: 0, univ: 0, hosp: 0, plazaStab: 0, railLv: 0, fortLv: {}, improved: 0,
      proj: {}, missiles: 0, swf: 0, ctier: 0, founded: 0, projCd: {}, silos: [], bombs: 0, nukeProg: 0, plants: 0, perks: {}, manCrises: 0, manPicks: 0, manProj: 0, autoCrisis: false, autoProj: false,
    };
    this.players.push(p);
    return p;
  }

  addBots(n) {
    for (let k = 0; k < n; k++) {
      let name = '';
      for (let t = 0; t < 20 && (!name || this.players.some(q => q.name === name)); t++) name = `${BOT_PREFIX[(this.r() * BOT_PREFIX.length) | 0]} ${BOT_ROOT[(this.r() * BOT_ROOT.length) | 0]}${BOT_SUFFIX[(this.r() * BOT_SUFFIX.length) | 0]}`;
      const docs = Object.keys(DOCTRINES);
      if (!this.addPlayer(name, { bot: true, doctrine: docs[(this.r() * docs.length) | 0] })) break;
    }
  }

  has(p, t) { return p.tech.includes(t); }
  isLand(i) { return i >= 0 && i < this.N && this.world.terrain[i] !== 0; }
  xy(i) { return [i % this.W, (i / this.W) | 0]; }

  setOwner(i, o) {
    const old = this.owner[i]; if (old === o) return;
    const reg = this.world.region[i], R = this.R;
    if (old >= 0) {
      const op = this.players[old]; op.tiles--; op.lostRecent = (op.lostRecent || 0) + 1;
      if (this.regionCount[old * R + reg]-- === this.world.regionTotal[reg]) {
        const k = op.regions.indexOf(reg); if (k >= 0) op.regions.splice(k, 1);
      }
      if (op.capital === i) op.capital = -1;
      op.lostRecentP = (op.lostRecentP || 0) + 1;
      op.latSum -= this.latRow[(i / this.W) | 0];
      if (o >= 0) this.warT[old < o ? old * MAX_PLAYERS + o : o * MAX_PLAYERS + old] = this.tick;
    }
    // people live on the land: a conquered tile brings its share of the loser's population (minus war losses)
    const c = this.tcap[i];
    let moved = 0;
    if (old >= 0) { const op = this.players[old]; if (op.capSum > 0) { moved = op.pop * Math.min(1, c / op.capSum); op.pop -= moved; } op.capSum = Math.max(0, op.capSum - c); if (op.capSum <= 0) op.pop = 0; }
    else moved = c * this.neutralFill();
    const wc = c * this.regW[reg];
    if (old >= 0) { const op = this.players[old]; op.wCap = Math.max(0, op.wCap - c); op.wSum = Math.max(0, op.wSum - wc); }
    this.owner[i] = o;
    if (o >= 0) { const np = this.players[o]; np.capSum += c; np.pop += moved * (old >= 0 ? 0.97 : 1); np.wCap += c; np.wSum += wc; }
    this.changed.push(i);
    if (this.ownLog) this.ownLog.push(i);
    if (o >= 0) {
      const np = this.players[o]; np.tiles++; np.latSum += this.latRow[(i / this.W) | 0];
      if (np.tiles > np.peak) np.peak = np.tiles;
      if (++this.regionCount[o * R + reg] === this.world.regionTotal[reg] && reg) this.regionSecured(np, reg);
    }
    const b = this.buildings.get(i);
    if (b && b.owner !== o) this.transferBuilding(i, b, o);
  }

  transferBuilding(i, b, o) {
    const prev = b.owner;
    this.buildingsDirty = true;
    b.owner = o; b.since = this.tick; b.capital = false;
    if (b.type === 'city' && this.phase === 'play') { this.shrinkCity(b, 0.3); this.damageCity(b, 1); }
    if (prev >= 0) this.relink(this.players[prev]);
    if (o < 0) return;
    const np = this.players[o];
    this.relink(np);
    if (this.phase !== 'play') return;
    // the rush: seizing a town loots its vault and a slice of the old owner's treasury
    let loot = 0;
    if (prev < 0) { loot = b.stash || 0; b.stash = 0; }
    else {
      const pp = this.players[prev];
      const take = pp.gold * (b.type === 'bank' ? 0.25 : 0.4 / (pp.cities + 1));
      pp.gold = Math.max(0, pp.gold - take);
      loot = take + townIncome(b.lvl || 1) * 30 * MONEY * this.gdp;
    }
    if (this.has(np, 'war')) loot *= 1.6;
    loot = Math.round(loot);
    np.gold += loot; np.looted += loot; np.earned += loot;
    if (b.type === 'city') np.towns++;
    this.addXp(np, 30 + (b.lvl || 1) * 10);
    this.emit({ type: 'seize', pid: o, from: prev, b: b.type, tile: i, gold: loot, name: b.name || null });
  }

  // war, disasters and bombs cost a city people (n = levels' worth of population, 1 level = 30%)
  shrinkCity(b, n = 1) { if (!b || b.type !== 'city') return; b.pop = Math.max(20, (b.pop || 100) / Math.pow(1.3, n)); b.lvl = cityLevel(b); this.buildingsDirty = true; }
  linkBuilding(p) { this.relink(p); }
  unlinkBuilding(p) { this.relink(p); }
  // a nation's totals from the improvements in the cities it holds
  relink(p) {
    if (!p) return;
    let cities = 0, banks = 0, barracks = 0, univ = 0, hosp = 0, plaza = 0, rail = 0, improved = 0, plants = 0;
    const forts = [], ports = [], aa = [], fortLv = {};
    for (const [i, b] of this.buildings) {
      if (b.owner !== p.id || b.type !== 'city') continue;
      cities++; const m = b.imp || {};
      banks += impV(m.finance); barracks += impV(m.barracks) * 0.55; hosp += impV(m.hospital); plaza += impV(m.plaza) * 0.75; rail += impV(m.rail) * 0.5;
      univ += impV(m.university) * 0.67 * (1 + 0.08 * b.lvl) + impV(m.spaceport) * 2.67;
      if (m.fort || b.focus === 'military') { forts.push(i); fortLv[i] = m.fort || 0; }
      if (m.harbor) ports.push(i);
      if (m.aa) aa.push(i);
      if (m.enrich) plants++;
      for (const k in m) improved += m[k];
    }
    let gf = 0, cs = 0; for (const [, b] of this.buildings) if (b.owner === p.id) { if (b.focus === 'military') gf += 0.6 * b.lvl; if (b.focus === 'culture') cs += 3; }
    p.garrisonFocus = gf; p.cultureStab = Math.min(15, cs);
    const cb = p.capital >= 0 ? this.buildings.get(p.capital) : null;
    Object.assign(p, { plants, cities, banks, barracks, univ, hosp: Math.min(8, hosp), plazaStab: Math.min(20, plaza * 2), railLv: rail, forts, ports, aa, fortLv, improved, ctier: cb && cb.owner === p.id && cb.capital ? cb.ctier || 0 : 0 });
  }
  // ---- city improvements ----
  impCost(p, k, b) {
    const I = IMPROVEMENTS[k]; const lvl = b?.imp?.[k] || 0;
    let c = I.base * Math.pow(3, lvl) * Math.pow(1.04, p.built[k] || 0);
    if (p.doctrine === 'tycoon') c *= 0.8;
    if (this.has(p, 'industry')) c *= 0.6;
    if (this.has(p, 'nanoforge')) c *= 0.2;
    if (this.has(p, 'lights')) c *= 0.7;
    c *= fxm(p, 'impCost');
    c *= Math.min(1.07, Math.max(0.7, 1.07 - 0.07 * p.lv.infra));
    if (k === 'aa') c *= Math.max(0.7, 1.08 - 0.08 * p.lv.military);
    if (k === 'enrich') return Math.round(c * Math.pow(1.3 / 1.04, p.built[k] || 0) * this.priceMult() + (p.baseInc || 0) * 120 * Math.pow(1.3, p.built[k] || 0));
    return Math.round(c * this.priceMult() + (p.baseInc || 0) * 4 * (lvl + 1));
  }
  impProblem(p, k, i) {
    const b = this.buildings.get(i), I = IMPROVEMENTS[k];
    if (!I) return 'Unknown improvement';
    if (!b || b.type !== 'city' || b.owner !== p.id) return 'Not your city';
    if (I.tech && !this.has(p, I.tech)) return `Needs ${TECHS[I.tech].name}`;
    if (I.proj && !p.proj?.[I.proj]) return `Needs ${PROJECTS[I.proj].name}`;
    if (I.coastal && !this.isCoastal(i, 3)) return 'Coastal cities only';
    const lvl = b.imp?.[k] || 0; if (lvl >= (I.max || IMP_MAX)) return I.max === 1 ? 'Already built' : 'Fully upgraded';
    if (usedLevels(b) >= b.lvl) return `No room: a level ${b.lvl} city holds ${b.lvl} building levels. It gains room as its population grows.`;
    return '';
  }
  cmdImprove(p, i, k, auto) {
    if (this.phase !== 'play' || !p.alive) return;
    const why = this.impProblem(p, k, i); if (why) { if (!p.bot && !auto) this.emit({ type: 'toast', pid: p.id, msg: why }); return; }
    const b = this.buildings.get(i), cost = this.impCost(p, k, b);
    if (p.gold < cost) return;
    p.gold -= cost; p.built[k] = (p.built[k] || 0) + 1;
    b.imp = b.imp || {}; b.imp[k] = (b.imp[k] || 0) + 1;
    this.relink(p); this.buildingsDirty = true;
    this.addXp(p, 15 * b.imp[k]);
    this.emit({ type: 'improve', pid: p.id, tile: i, k, lvl: b.imp[k], name: b.name, auto: !!auto });
  }
  // take one level off a building (downsize) or tear it down (demolish); a quarter of the cost comes back
  cmdDownsize(p, i, k, all) {
    const b = this.buildings.get(i); if (!b || b.type !== 'city' || b.owner !== p.id || !b.imp?.[k]) return;
    let refund = 0;
    do { b.imp[k]--; refund += this.impCost(p, k, b) * 0.25; } while (all && b.imp[k] > 0);
    if (!b.imp[k]) delete b.imp[k];
    (b.noAuto || (b.noAuto = {}))[k] = this.tick + 3000; // auto-construction respects the decision for 5 minutes
    p.gold += refund; this.relink(p); this.buildingsDirty = true;
    this.emit({ type: 'downsize', pid: p.id, tile: i, k, lvl: b.imp[k] || 0, name: b.name, refund: Math.round(refund) });
  }
  cmdFocus(p, i, f) {
    const b = this.buildings.get(i); if (!b || b.owner !== p.id || !FOCI[f]) return;
    if ((b.focusAt || 0) > this.tick) { this.emit({ type: 'toast', pid: p.id, msg: `You can re-focus ${b.name} in ${Math.ceil((b.focusAt - this.tick) / 10)}s.` }); return; }
    b.focus = f; b.focusAt = this.tick + 300; this.relink(p); this.buildingsDirty = true;
    this.emit({ type: 'focus', pid: p.id, tile: i, f, name: b.name });
  }
  cmdRename(p, i, name) {
    const b = this.buildings.get(i); if (!b || b.owner !== p.id) return;
    name = String(name || '').replace(/[<>]/g, '').trim().slice(0, 28); if (!name) return;
    b.name = name; this.buildingsDirty = true;
  }
  // one improvement level knocked out by bombs, quakes or a change of owner
  damageCity(b, n = 1) {
    let hit = 0;
    for (let k = 0; k < n; k++) {
      const ks = Object.keys(b.imp || {}).filter(x => b.imp[x] > 0); if (!ks.length) break;
      const x = ks[(this.r() * ks.length) | 0]; b.imp[x]--; if (!b.imp[x]) delete b.imp[x]; hit++;
    }
    if (hit) { this.buildingsDirty = true; if (b.owner >= 0) this.relink(this.players[b.owner]); }
    return hit;
  }
  // Air defense sites (the owner's and its allies') whose umbrella covers tile i
  aaCover(o, i) {
    if (o < 0) return [];
    const q = this.players[o]; const [x, y] = this.xy(i); const out = [];
    for (const n of [q, ...q.allies.map(a => this.players[a])]) {
      if (!n?.alive || !n.aa.length) continue;
      const R = this.has(n, 'flak') ? AA_RANGE_FLAK : AA_RANGE;
      for (const s of n.aa) { const [sx, sy] = this.xy(s); if ((sx - x) ** 2 + (sy - y) ** 2 <= R * R) out.push([s, n]); }
    }
    return out;
  }
  // roll the SAMs against an incoming strike: returns 0 (clean through), 1 (damaged) or 2 (shot down)
  aaIntercept(p, s, kind) {
    const o = this.owner[s.tile]; if (o < 0 || o === p.id || p.allies.includes(o)) return 0;
    const sites = this.aaCover(o, s.tile); if (!sites.length) return 0;
    let miss = 1, hits = 0; const shots = [];
    sites.slice(0, 6).forEach(([site, n], k) => {
      const lvl = this.buildings.get(site)?.imp?.aa || 1;
      const base = ((kind === 'airstrike' ? (this.has(n, 'flak') ? 0.6 : 0.45) : kind === 'nuke' ? 0.06 : 0.02) + (kind === 'airstrike' && this.has(n, 'drones') ? 0.15 : 0) + fxs(n, 'aaHit')) * (1 + 0.15 * (lvl - 1)) * (1 - Math.min(0.8, fxs(p, 'evade')));
      const pk = base * Math.pow(0.7, k); miss *= 1 - pk;
      const ok = this.r() < pk; if (ok) hits++; shots.push([site, ok]);
    });
    const cap = kind === 'airstrike' ? 0.85 : kind === 'nuke' ? 0.15 : 0.05; // SAM batteries are built for aircraft: warheads need a missile defense shield
    // keep the combined odds under the cap: thin out lucky volleys
    if (hits && 1 - miss > cap && this.r() > cap / (1 - miss)) { hits = 0; shots.forEach(x => x[1] = false); }
    for (const [site, shot] of shots.slice(0, 4)) this.emit({ type: 'flak', site, tile: s.tile, shot, kind, pid: p.id, def: o });
    const res = !hits ? 0 : kind === 'airstrike' ? (hits >= 2 || this.r() < 0.4 ? 2 : 1) : 2;
    if (res) this.emit({ type: 'intercept', pid: o, attacker: p.id, kind, tile: s.tile, full: res === 2 });
    return res;
  }
  // strategic missile defense: interceptors rise against a warhead in mid-course. Each shot is a long shot;
  // depth (stockpile, rebuild rate) and better sensors decide whether a nation can stop a salvo.
  abmIntercept(p, s) {
    const o = this.owner[s.tile]; if (o === p.id || (o >= 0 && p.allies.includes(o))) return false;
    const R = this.regime, d = o < 0 ? null : this.players[o];
    const stock = o < 0 ? (R.abm || 0) : (d?.abm || 0); if (stock < 1) return false;
    const n = o < 0 ? this.regimeP : d;
    const L = o < 0 ? R.abmLv || 0 : d.proj?.abm || 0;
    let pk = 0.15 + 0.02 * L + (this.has(n, 'radar') ? 0.02 : 0) + (this.has(n, 'satellites') ? 0.04 : 0) + (this.has(n, 'laser') ? 0.12 : 0) + (this.has(n, 'quantum') ? 0.05 : 0);
    if (this.has(p, 'rocketry')) pk *= 0.75; // MIRVs and decoys
    if (hasFlag(p, 'hyper')) pk *= 0.85;
    // a far richer defender fields better sensors and fresher interceptors
    if (d) pk *= Math.max(0.85, Math.min(1.25, Math.pow(Math.max(1, d.baseInc || 1) / Math.max(1, p.baseInc || 1), 0.12)));
    pk = Math.min(0.75, pk);
    // doctrine: shoot, look, shoot again until the warhead dies or the salvo is spent
    let shots = 0, hit = false;
    const salvo = 2 + Math.floor(L / 3); // deeper shields can afford more interceptors per warhead
    for (let k = 0; k < salvo && shots < stock && !hit; k++) { shots++; if (this.r() < pk) hit = true; }
    if (o < 0) R.abm -= shots; else d.abm -= shots;
    this.emit({ type: 'abm', pid: o, attacker: p.id, tile: s.tile, from: s.from, shots, hit, pk: +pk.toFixed(2), left: Math.floor(o < 0 ? R.abm : d.abm) });
    return hit;
  }
  stepAbm() {
    for (const p of this.players) {
      if (!p.alive || !p.proj?.abm) continue;
      const L = p.proj.abm, cap = 5 * L; p.abm = Math.min(cap, (p.abm ?? cap) + L * 0.5); // L interceptors per two months
    }
    const R = this.regime, L = R.phase >= 3 && !R.broken && !R.collapsed ? Math.max(0, Math.min(6, Math.round(R.str * 1.5))) : 0;
    R.abmLv = L; R.abm = Math.min(5 * L, (R.abm || 0) + L * 0.5);
  }
  isCoastal(i, r = 2) {
    const [x, y] = this.xy(i);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H) continue; if (!this.world.terrain[yy * this.W + xx]) return true; }
    return false;
  }
  addBuilding(pid, type, i, extra = {}) {
    const p = this.players[pid];
    this.buildings.set(i, { type, owner: pid, lvl: 1, since: this.tick, name: type === 'city' ? this.townName(i) : null, imp: {}, focus: 'none', ...(type === 'city' ? { pop: 300, pop0: 300 } : {}), ...extra });
    this.relink(p);
    this.buildingsDirty = true;
  }
  removeBuilding(i) {
    const b = this.buildings.get(i); if (!b) return; this.buildings.delete(i); this.buildingsDirty = true;
    if (b.owner < 0) return;
    this.relink(this.players[b.owner]);
  }

  regionSecured(p, reg) {
    if (this.phase !== 'play') return;
    p.regions.push(reg);
    const total = this.world.regionTotal[reg];
    const gold = Math.round((500 + total * 25) * this.econScale(p) * (hasFlag(p, 'federal') ? 2 : 1));
    p.gold += gold; p.earned += gold; this.addXp(p, 20 + total * 0.3);
    this.emit({ type: 'region', pid: p.id, reg, gold, size: total });
    const cont = this.world.regions[reg - 1].continent;
    const list = this.world.continents[cont];
    if (list.every(r => this.world.regionTotal[r] < 3 || this.regionCount[p.id * this.R + r] === this.world.regionTotal[r])) {
      const prize = Math.round(250000 * this.econScale(p));
      p.gold += prize; p.earned += prize; p.troops += 20000; this.addXp(p, 1500);
      this.emit({ type: 'continent', pid: p.id, name: cont, gold: prize });
    }
  }
  // rewards scale with how rich the economy has become, so bounties always feel big
  econScale(p) { return Math.max(1, Math.sqrt((p.baseInc || 0) / 50)); }

  // ranks and titles were retired: experience no longer exists, callers are harmless
  addXp() {}

  spoils(p, reason, gold, troops) {
    gold = Math.round(gold); troops = Math.round(troops);
    p.gold += gold; p.earned += gold; p.looted += gold; p.troops += troops;
    this.emit({ type: 'spoils', pid: p.id, reason, gold, troops });
  }

  neutralFill() { return 1 + 0.008 * (this.year - START_YEAR) * YEAR_TICKS / PACE_TICKS; }
  mobCap(p) { return 0.16 + 0.04 * p.lv.military; }
  mobil(p) { return p.pop > 0 ? Math.min(1, Math.max(0, p.troops + this.frontTroops(p) - (p.robots || 0) - STANDING) * SOLDIERS / p.pop) : 0; }
  // soldiers who die were somebody: front losses come out of the population (healthcare saves some of the wounded)
  casualty(q, units) { if (!q || q.id < 0 || units <= 0) return; units *= 1 - this.robotShare(q); q.pop = Math.max(0, q.pop - units * SOLDIERS * 0.05 * (1 - Math.min(0.5, 0.12 * q.lv.health))); }
  healthRes(p) { return Math.min(0.6, 0.2 * p.lv.health); }
  cmdBudget(p, c) {
    const a = c.alloc || {}; let sum = 0; const out = {};
    for (const k of BUDGET_KEYS) { const v = Math.max(0, Math.min(1, +a[k] || 0)); out[k] = v; sum += v; }
    if (sum > 0) { for (const k of BUDGET_KEYS) out[k] /= sum; p.budget = out; }
    // the reserves slider: the share of revenue kept in the treasury; the ministries get what is left
    if (c.reserve != null && isFinite(+c.reserve)) p.spend = Math.max(0, 1 - (p.autoBuild || 0) - Math.max(0, Math.min(1 - (p.autoBuild || 0), +c.reserve)));
    else if (c.spend != null && isFinite(+c.spend)) p.spend = Math.max(0, Math.min(1 - (p.autoBuild || 0), +c.spend));
    p.budgetNext = this.tick + 600; // a human who touched the budget keeps it; bots re-plan later
  }
  // investment stocks -> effect levels; called every tick from the economy
  stepBudget(p, gross) {
    const S = p.spend, B = p.budget;
    if (!p.inv) { p.inv = {}; for (const k of BUDGET_KEYS) p.inv[k] = gross * 50 * S * B[k] * 0.7; }
    const flow = gross * S / 10, ref = Math.max(1e-6, gross * 50);
    for (const k of BUDGET_KEYS) {
      const v = (p.inv[k] + flow * B[k]) * 0.998; p.inv[k] = v;
      p.lv[k] = Math.min(4, Math.log1p(v / ref / 0.05) / Math.LN2);
    }
    // the folded ministries: Defense & Security also polices, Science & Industry also builds
    p.lv.police = p.lv.military; p.lv.infra = p.lv.research;
  }
  // Prosperity = the real-world wealth of the land you hold (population-weighted, 2001 GDP per person at PPP)
  // x how far your own nation has developed it since (p.prosper, starting at 1).
  wealthBase(p) { return p.wCap > 0 ? p.wSum / p.wCap : 1; }
  prosp(p) { return this.wealthBase(p) * (p.prosper || 1); }
  // stability as a multiplier: calm nations get a bonus, unstable ones lose more than that across the board
  stabMul(p, up, down) { const k = ((p.stability ?? 50) - 50) / 50; return k >= 0 ? 1 + up * k : 1 + down * k; }
  // equipment: a rich nation arms each recruit better, a poor one fields more men with less
  equipMul(p) { return Math.max(0.6, Math.min(1.15, 0.55 + 0.25 * Math.sqrt(this.prosp(p)))); }
  // prosperity: people grow richer year by year in a stable country, poorer through unrest, war losses and famine.
  // Poor nations at peace catch up faster, as the fast-growing economies of the 2000s did.
  stepProsperity(p) {
    let r = (p.stability - 55) / 45 * 0.045;
    r += 0.035 * Math.max(0, 1 - this.prosp(p) / 3) * Math.max(0, Math.min(1, (p.stability - 40) / 40));
    if ((p.lostRecentP || 0) > 0) r -= Math.min(0.06, p.lostRecentP * 0.002);
    r -= 0.08 * (p.famine || 0) + 0.04 * this.winterFor(p);
    if (p.fx.plague > this.tick) r -= 0.03;
    r += 0.004 * (p.lv.infra - 1) + 0.004 * (p.lv.research - 1);
    p.prosper = Math.max(0.25, Math.min(8, (p.prosper || 1) * (1 + r / (PACE_TICKS / 10))));
    p.prosperRate = r; p.lostRecentP = 0;
  }
  // automatic construction: the fund buys the most useful legal building it can afford
  autoBuildPick(p) {
    let best = null, bs = -1e9;
    const war = this.enemiesOf(p).length > 0 || this.fronts.has(this.frontKey(p.id, -1)) && this.regime.off?.pid === p.id;
    for (const [i, b] of this.buildings) {
      if (b.owner !== p.id || b.type !== 'city' || usedLevels(b) >= b.lvl) continue;
      for (const k of IMP_KEYS) {
        if (k === 'enrich' || b.noAuto?.[k] > this.tick || this.impProblem(p, k, i)) continue;
        const lvl = b.imp?.[k] || 0, cost = this.impCost(p, k, b);
        let v = { industry: 1.2, finance: 1, university: 1.1, barracks: 0.7, fort: 0.4, hospital: 0.7, plaza: 0.6, aa: 0.3, harbor: 0.6, rail: 0.8, spaceport: 1.3, arcology: 1 }[k] || 0.5;
        if (k === 'plaza' && p.stability < 50) v += 1;
        if (k === 'hospital' && (p.popGrowth || 0) < 0.3) v += 0.5;
        if ((k === 'barracks' || k === 'fort') && war) v += 0.7;
        if (k === 'aa' && war && !p.aa.length) v += 1.5;
        if (b.capital) v *= 1.2;
        v *= Math.pow(2, lvl) / Math.pow(3, lvl) * (1 + 0.1 * b.lvl); // value per cost falls with level
        const sc = v * 1e6 / Math.max(1, cost) + v;
        if (sc > bs) { bs = sc; best = { i, k, cost }; }
      }
    }
    return best;
  }
  stepAutoBuild(p) {
    if (!(p.buildFund > 0)) return;
    if (!(p.autoBuild > 0)) { p.gold += p.buildFund; p.buildFund = 0; p.nextBuild = null; return; } // switched off: the savings go back to the treasury
    const pick = this.autoBuildPick(p);
    // nothing legal to build (every city is full or locked): the fund drains back into the treasury
    if (!pick) { p.nextBuild = null; const back = p.autoBuild > 0 ? p.buildFund * 0.1 : p.buildFund; p.gold += back; p.buildFund -= back; return; }
    p.nextBuild = pick;
    if (p.buildFund < pick.cost) return;
    p.buildFund -= pick.cost; p.gold += pick.cost; // cmdImprove spends from the treasury
    this.cmdImprove(p, pick.i, pick.k, true);
  }
  // ---------------- grand projects ----------------
  projectCost(p, k) {
    const P = PROJECTS[k]; if (!P) return Infinity;
    const n = k === 'capital' ? p.ctier || 0 : (p.proj[k] || 0);
    // a fixed price plus some seconds of income, so a project stays a real decision as the economy explodes
    return Math.round((P.base + (p.baseInc || 0) * (P.secs || 0)) * Math.pow(P.growth, n));
  }
  projectProblem(p, k, tile) {
    const P = PROJECTS[k]; if (!P) return 'Unknown project';
    if (P.tech && !this.has(p, P.tech)) return `Needs ${TECHS[P.tech].name}`;
    if (P.req && !p.proj[P.req]) return `Needs ${PROJECTS[P.req].name}`;
    if (P.awake && (this.regime.phase || 1) < 3) return 'Opens when the Directorate awakens';
    const n = k === 'capital' ? p.ctier || 0 : (p.proj[k] || 0);
    if (n >= P.max) return 'Completed';
    if ((p.projCd?.[k] || 0) > this.tick) return `Ready again in ${Math.ceil((p.projCd[k] - this.tick) / 10)}s${P.cd ? '' : ' (one year)'}`;
    if (k === 'silos' && this.liveSilos(p).length >= 3) return 'All three silos are standing';
    if (k === 'enrichproj' && !this.plantSites(p).length) return 'Every one of your cities already runs a plant';
    if (P.regime && this.regime.collapsed) return 'The Directorate has already fallen';
    if (k === 'capital' && (p.capital < 0 || this.buildings.get(p.capital)?.owner !== p.id)) return 'You hold no capital';
    if (p.gold < this.projectCost(p, k)) return 'Not enough money';
    if (P.target === 'city') { tile = this.ownCityNear(p, tile); const b = this.buildings.get(tile); if (!b || b.type !== 'city' || b.owner !== p.id) return 'Pick one of your cities'; if ((b.cap || CITY_MAX) >= 20) return 'This city is already at level cap 20'; }
    if (P.target === 'tile') {
      if (tile < 0 || this.owner[tile] !== p.id || !this.isLand(tile)) return 'Pick a spot on your own land';
      const [x, y] = this.xy(tile);
      for (const [j, b] of this.buildings) { if (b.type !== 'city') continue; const [bx, by] = this.xy(j); if ((bx - x) ** 2 + (by - y) ** 2 < 36) return 'Too close to another city (6 tiles)'; }
    }
    if (P.target === 'nation') { const o = tile >= 0 ? this.owner[tile] : -1; const q = this.players[o]; if (o < 0 || !q?.alive || o === p.id || p.allies.includes(o)) return 'Pick a rival nation (not the Directorate, not an ally)'; if (k === 'revolution' && q.tiles < 150) return 'That nation is too small for a revolt'; }
    return '';
  }
  // the player's city at or near a clicked tile (clicks rarely land on the exact centre tile)
  ownCityNear(p, tile) {
    if (tile < 0) return -1;
    const b0 = this.buildings.get(tile); if (b0 && b0.type === 'city' && b0.owner === p.id) return tile;
    const [x, y] = this.xy(tile); let best = -1, bd = 17;
    for (const [j, b] of this.buildings) { if (b.type !== 'city' || b.owner !== p.id) continue; const [bx, by] = this.xy(j); const d = (bx - x) ** 2 + (by - y) ** 2; if (d < bd) { bd = d; best = j; } }
    return best;
  }
  cmdProject(p, k, tile) {
    if (this.phase !== 'play' || !p.alive) return false;
    const why = this.projectProblem(p, k, tile);
    if (why) { if (!p.bot) this.emit({ type: 'toast', pid: p.id, msg: `${PROJECTS[k]?.name || 'Project'}: ${why}.` }); return false; }
    if (PROJECTS[k].target === 'city') tile = this.ownCityNear(p, tile);
    const cost = this.projectCost(p, k); p.gold -= cost;
    if (k !== 'capital') p.proj[k] = (p.proj[k] || 0) + 1;
    (p.projCd ||= {})[k] = this.tick + (PROJECTS[k].cd ?? YEAR_TICKS); // every project needs a year before it can be repeated (a few are quicker)
    const ev = { type: 'project', pid: p.id, k, cost, n: p.proj[k] || 0, tile };
    switch (k) {
      case 'megacity': {
        const b = this.buildings.get(tile), was = b.lvl || cityLevel(b); b.cap = Math.max(b.cap || CITY_MAX, was) + 1;
        for (let k2 = 0; k2 < 8 && cityLevel(b) <= was; k2++) b.pop *= 1.3; // the settlers arrive: at least one level at once
        b.lvl = cityLevel(b); ev.name = b.name; ev.lvl = b.lvl; ev.cap = b.cap; ev.tile = tile; this.buildingsDirty = true; break;
      }
      case 'found': {
        const pop = 900 + this.r() * 600; p.founded++;
        const base = NEW_CITY_NAMES[(p.id * 3 + p.founded) % NEW_CITY_NAMES.length], name = p.founded > NEW_CITY_NAMES.length ? `${base} ${Math.ceil(p.founded / NEW_CITY_NAMES.length)}` : base;
        this.addBuilding(p.id, 'city', tile, { lvl: 2, name, imp: {}, focus: 'none', pop, pop0: pop, since: this.tick });
        const b = this.buildings.get(tile); if (b) { b.pop = pop; b.pop0 = pop; b.lvl = cityLevel(b); b.name = name; b.imp = b.imp || {}; }
        this.relink(p); this.buildingsDirty = true; ev.name = name; break;
      }
      case 'capital': {
        const b = this.buildings.get(p.capital); b.ctier = (b.ctier || 0) + 1; b.cap = (b.cap || CITY_MAX) + 2; b.pop *= 1.5; b.lvl = cityLevel(b);
        p.ctier = b.ctier; p.stability = Math.min(100, p.stability + 8); ev.tile = p.capital; ev.name = b.name; ev.n = b.ctier; ev.tier = CAPITAL_TIERS[b.ctier - 1]; this.buildingsDirty = true; break;
      }
      case 'legion': { const cap = this.maxTroops(p), n = Math.max(cap * 0.1, Math.min(cap * 0.4, cap * 1.3 - p.troops - this.frontTroops(p))); p.troops += n; ev.troops = Math.round(n); ev.tile = p.capital; break; }
      case 'wealth': p.swf = (p.swf || 0) + 1; break;
      case 'missiles': p.missiles += 3; ev.missiles = p.missiles; break;
      case 'silos': ev.silos = this.placeSilos(p); break;
      case 'nukeprog': ev.silos = this.placeSilos(p); break;
      case 'enrichproj': {
        const want = p.proj.enrichproj === 1 ? 3 : 1, got = [];
        for (const i of this.plantSites(p).slice(0, want)) { const b = this.buildings.get(i); (b.imp ||= {}).enrich = 1; got.push(b.name); }
        this.relink(p); this.buildingsDirty = true; ev.plants = p.plants; ev.added = got.length; ev.names = got; ev.tile = this.plantSites(p)[0] ?? p.capital; break;
      }
      case 'abm': p.abm = (p.abm || 0) + 5; ev.lvl = p.proj.abm; ev.cap = 5 * p.proj.abm; break;
      case 'decap': {
        const R = this.regime, rp = this.regimeP; R.weakAtk = Math.max(0.4, (R.weakAtk || 1) * 0.92);
        let lost = rp.troops * 0.25; rp.troops -= rp.troops * 0.25;
        for (const f of this.fronts.values()) if (f.a === -1) { lost += f.ta * 0.25; f.ta *= 0.75; }
        ev.lost = Math.round(lost); ev.weak = +R.weakAtk.toFixed(2); this.addXp(p, 300); break;
      }
      case 'blackout': {
        const R = this.regime; R.weakDef = Math.max(0.4, (R.weakDef || 1) * 0.92);
        const bt = this.borderTiles(p.id, -1); let n = 0;
        if (bt.length) { const i = bt[(this.r() * bt.length) | 0]; ev.tile = i; this.disc(i, 8, j => { if (this.isLand(j) && this.owner[j] === -1 && !(this.rad[j] > this.tick)) { this.setOwner(j, p.id); n++; } }); }
        ev.tiles = n; ev.weak = +R.weakDef.toFixed(2); this.addXp(p, 300); break;
      }
    }
    this.emit(ev);
    return true;
  }
  // ---------------- nuclear arsenal ----------------
  liveSilos(p) { return (p.silos || []).filter(i => this.owner[i] === p.id); }
  // cities that can still take an enrichment plant, biggest first
  plantSites(p) {
    const out = []; for (const [i, b] of this.buildings) if (b.type === 'city' && b.owner === p.id && !b.imp?.enrich) out.push([i, b.lvl || 0, b.pop || 0]);
    return out.sort((a, b) => (b[1] - a[1]) || (b[2] - a[2])).map(x => x[0]);
  }
  // three hardened silos, spread out and away from the borders where possible
  placeSilos(p) {
    p.silos = this.liveSilos(p);
    let added = 0;
    for (let n = p.silos.length; n < 3; n++) {
      let best = -1, bs = -1;
      for (let k = 0; k < 60; k++) {
        const i = this.randomTileOf(p, j => this.isLand(j)); if (i < 0) break;
        const [x, y] = this.xy(i); let near = 1e9;
        for (const j of [...p.silos, p.capital]) { if (j < 0) continue; const [a, b] = this.xy(j); near = Math.min(near, Math.hypot(a - x, b - y)); }
        let inner = 0; this.disc(i, 4, j => { if (this.owner[j] === p.id) inner++; });
        const sc = Math.min(near, 40) + inner * 0.3 + this.r();
        if (sc > bs) { bs = sc; best = i; }
      }
      if (best < 0) break;
      p.silos.push(best); added++;
    }
    return p.silos.slice();
  }
  // is any land within r tiles held by p or its allies? (keeps warheads off your own side)
  friendlyWithin(p, i, r) {
    let hit = false; const fr = new Set([p.id, ...p.allies]);
    this.disc(i, r, j => { if (!hit && fr.has(this.owner[j])) hit = true; });
    return hit;
  }
  nukeAim(p, qid, mode, used) {
    const R2 = 14 * 14, spaced = i => { const [x, y] = this.xy(i); return used.every(u => { const [a, b] = this.xy(u); return (a - x) ** 2 + (b - y) ** 2 >= R2; }); };
    const q = qid < 0 ? this.regimeP : this.players[qid];
    const cities = []; for (const [i, b] of this.buildings) if (b.type === 'city' && b.owner === qid) cities.push([i, b]);
    if (mode === 'capital' && q.capital >= 0 && this.owner[q.capital] === qid && spaced(q.capital) && !this.friendlyWithin(p, q.capital, 11)) return q.capital;
    if (mode !== 'force') {
      cities.sort((a, b) => (b[1].lvl - a[1].lvl) || ((b[1].pop || 0) - (a[1].pop || 0)));
      for (const [i] of cities) if (spaced(i) && !this.friendlyWithin(p, i, 11)) return i;
    }
    // counter-force (or nothing left to hit): their ground closest to your lines, just clear of your own side
    let best = -1, bd = 1e9;
    for (let k = 0; k < 70; k++) {
      const i = this.randomTileOf(q); if (i < 0) break;
      if (!spaced(i) || this.friendlyWithin(p, i, 11)) continue;
      let d = 99; for (const r of [14, 18, 24, 32]) { if (this.friendlyWithin(p, i, r)) { d = r; break; } }
      const sc = d + this.r() * 3; if (sc < bd) { bd = sc; best = i; }
    }
    if (best >= 0) return best;
    for (const [i] of cities) if (!this.friendlyWithin(p, i, 11)) return i;
    return -1;
  }
  // fire some or all of the arsenal at one or more enemies; each bomb flies from the nearest silo you hold
  cmdLaunch(p, c) {
    if (this.phase !== 'play' || !p.alive || !(p.bombs > 0)) return;
    const silos = this.liveSilos(p);
    if (!silos.length) { this.emit({ type: 'toast', pid: p.id, msg: 'You hold no nuclear silo: build the Nuclear Silo Network first.' }); return; }
    const mode = ['capital', 'cities', 'force'].includes(c.mode) ? c.mode : 'cities';
    const ids = [...new Set((Array.isArray(c.targets) ? c.targets : []).map(x => x | 0))].filter(id => id === -1 ? !this.regime.collapsed && this.regimeTiles > 0 : this.players[id]?.alive && id !== p.id && !p.allies.includes(id));
    if (!ids.length) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick at least one enemy to target.' }); return; }
    if (ids.some(id => id >= 0) && this.truceBlock(p, 0)) return;
    const n = Math.max(1, Math.min(p.bombs, (c.n | 0) || 1));
    const used = [], fired = [];
    for (let k = 0; k < n; k++) {
      const qid = ids[k % ids.length];
      const aim = this.nukeAim(p, qid, k < ids.length ? mode : mode === 'capital' ? 'cities' : mode, used);
      if (aim < 0) continue;
      used.push(aim);
      const [ax, ay] = this.xy(aim); let from = silos[0], fd = 1e18;
      for (const sI of silos) { const [x, y] = this.xy(sI); const d = (x - ax) ** 2 + (y - ay) ** 2; if (d < fd) { fd = d; from = sI; } }
      // ballistic flight time grows with distance: Paris to Beijing (~460 tiles) takes about 15 seconds, never under 6
      const [fx, fy] = this.xy(from); let ddx = Math.abs(fx - ax); ddx = Math.min(ddx, this.W - ddx);
      const fl = Math.max(60, Math.round(150 * Math.hypot(ddx, fy - ay) / 460));
      const s = { id: this.nextId++, pid: p.id, from, tile: aim, at: this.tick + fl + k * 2, abmAt: this.tick + Math.round(fl * 0.55) + k * 2, r: 10, icbm: this.has(p, 'rocketry') };
      this.strikes.push(s); fired.push(qid);
      this.emit({ type: 'bomber', pid: p.id, from, tile: aim, start: this.tick, at: s.at, icbm: true, silo: true }); // silo launches always fly as missiles on screen
      if (qid >= 0) this.markWar(p.id, qid);
      // mutually assured destruction: an armed AI nation fires back before the warheads land
      const q = qid >= 0 ? this.players[qid] : null;
      if (q?.bot && q.bombs > 0 && !q.retal && this.r() < 0.75) q.retal = { at: this.tick + 20 + ((this.r() * 60) | 0), target: p.id };
    }
    if (!fired.length) { this.emit({ type: 'toast', pid: p.id, msg: 'No target found that would spare your own land.' }); return; }
    p.bombs -= fired.length; p.nukes += fired.length;
    this.emit({ type: 'launch', pid: p.id, n: fired.length, targets: [...new Set(fired)], mode });
  }
  // enrichment: every plant adds 1% to the next bomb each calendar month
  stepArsenal(p) {
    if (p.retal && this.tick >= p.retal.at) { const t = p.retal.target; p.retal = null; if (p.bombs > 0 && this.players[t]?.alive) this.cmdLaunch(p, { n: Math.max(1, Math.ceil(p.bombs * 0.6)), targets: [t], mode: 'capital' }); }
    if (p.silos?.length) { const live = this.liveSilos(p); if (live.length < p.silos.length) { p.silos = live; this.emit({ type: 'siloLost', pid: p.id, left: live.length }); } }
    if (!p.proj?.nukeprog || !(p.plants > 0)) return;
    p.nukeProg = (p.nukeProg || 0) + p.plants * 10 / (YEAR_TICKS / 12); // called every 10 ticks
    while (p.nukeProg >= 100) { p.nukeProg -= 100; p.bombs = (p.bombs || 0) + 1; this.emit({ type: 'bombReady', pid: p.id, bombs: p.bombs }); }
  }
  // ---------------- earned automation ----------------
  grantPerk(p, k) {
    if (p.perks[k]) return;
    p.perks[k] = true;
    if (k === 'crisis') p.autoCrisis = true;
    this.emit({ type: 'perk', pid: p.id, k });
  }
  checkPerks(p) {
    if (p.bot) return;
    // the only earned perk left: after five disasters handled by hand, a crisis agency takes over relief
    if ((p.manCrises || 0) >= 5) this.grantPerk(p, 'crisis');
  }
  // project automation: each project the player switched on is bought whenever it is ready and costs no more
  // than half the treasury. Only safe repeatables can be automated (never charters, never launches).
  stepProjAuto(p) {
    const set = p.autoProjSet; if (!set) return;
    let best = null;
    for (const k in set) {
      if (!set[k] || !PROJECTS[k]?.auto) continue;
      if (this.projectProblem(p, k, -1)) continue;
      const c = this.projectCost(p, k); if (c > p.gold * 0.5) continue;
      if (!best || c < best.c) best = { k, c };
    }
    if (best) this.cmdProject(p, best.k, -1);
  }
  projTile(p, k) {
    const P = PROJECTS[k]; if (!P.target) return -1;
    if (k === 'megacity') { const mine = [...this.buildings].filter(([, b]) => b.owner === p.id && b.type === 'city' && (b.cap || CITY_MAX) < 20).sort((a, b) => b[1].lvl - a[1].lvl); return mine.length ? mine[0][0] : -1; }
    if (k === 'found') { for (let t = 0; t < 20; t++) { const i = this.randomTileOf(p); if (i >= 0 && !this.projectProblem(p, k, i)) return i; } return -1; }
    return -1;
  }
  // a rival's far provinces break away as a new republic, allied to the sponsor
  breakaway(q, sponsor, ev) {
    if (this.players.length >= MAX_PLAYERS - 2) return;
    let tile = -1, bd = -1;
    const [cx, cy] = q.capital >= 0 ? this.xy(q.capital) : [0, 0];
    for (let k = 0; k < 40; k++) { const i = this.randomTileOf(q); if (i < 0) break; const [x, y] = this.xy(i); const d = (x - cx) ** 2 + (y - cy) ** 2 + this.r() * 80; if (d > bd) { bd = d; tile = i; } }
    if (tile < 0) return;
    const reg = this.world.region[tile];
    const place = reg ? this.world.regions[reg - 1].name : 'the Provinces';
    const r = this.addPlayer(`Free Republic of ${place}`, { bot: true, doctrine: 'warlord' });
    if (!r) return;
    r.rebel = true; let n = 0;
    this.disc(tile, Math.round(7 + Math.min(6, Math.sqrt(q.tiles) / 25)), j => { if (this.owner[j] === q.id && j !== q.capital) { this.setOwner(j, r.id); n++; } });
    if (!n) { r.alive = false; return; }
    r.spawned = true; r.capital = tile;
    const b = this.buildings.get(tile);
    if (b && b.type === 'city') { if (b.owner !== r.id) this.transferBuilding(tile, b, r.id); b.capital = true; }
    else this.addBuilding(r.id, 'city', tile, { lvl: 1, capital: true });
    for (const [j, bb] of [...this.buildings]) if (bb.owner === q.id && this.owner[j] === r.id) this.transferBuilding(j, bb, r.id);
    const defect = Math.round(q.troops * 0.2); q.troops -= defect;
    r.troops = 3000 + defect; r.gold = Math.round(q.gold * 0.05); q.gold *= 0.95;
    r.tech = q.tech.filter(t => !TECHS[t]?.repeat).slice(0, Math.ceil(q.tech.length * 0.6));
    r.pop = Math.max(1, n * POP_UNIT * 0.02); r.aiNext = this.tick + 10; r.aiMood = 0.3;
    r.allies.push(sponsor.id); sponsor.allies.push(r.id);
    this.markWar(q.id, r.id); q.stability = Math.max(0, q.stability - 15);
    this.relink(q); this.relink(r);
    ev.rebel = r.id; ev.name = r.name; ev.tiles = n; ev.tile = tile;
    this.checkElim(q, r.id);
  }
  botProjects(p) {
    if (this.r() > 0.1) return;
    const opts = [];
    const want = (k, w) => { const c = this.projectCost(p, k); if (!this.projectProblem(p, k, -1) || (PROJECTS[k].target && p.gold >= c)) opts.push([k, w, c]); };
    want('capital', 3); want('wealth', 2); want('megacity', 1.5); want('legion', this.enemiesOf(p).length ? 2 : 0.3); want('missiles', this.enemiesOf(p).length ? 1 : 0.2);
    want('found', 1); want('elevator', 3); want('nukeprog', 0.5); want('enrichproj', 1.2); want('silos', 2); want('orbitalprog', 0.6);
    want('abm', this.players.some(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.proj?.nukeprog) ? 2.5 : 0.2);
    const vsRegime = this.borderTiles(p.id, -1).length > 0; want('decap', vsRegime ? 1 : 0); want('blackout', vsRegime ? 1 : 0);
    const ok = opts.filter(([, w, c]) => w > 0 && p.gold > c * 3);
    if (!ok.length) return;
    let tot = 0; for (const o of ok) tot += o[1]; let x = this.r() * tot, k = ok[0][0];
    for (const o of ok) { x -= o[1]; if (x <= 0) { k = o[0]; break; } }
    let tile = -1;
    if (PROJECTS[k].target) { tile = this.projTile(p, k); if (tile < 0) return; }
    this.cmdProject(p, k, tile);
  }
  // mid- and late-game automation unlocked by science
  cmdAuto(p, c) {
    if (c.sci != null) p.autoSci = !!c.sci;
    if (c.bud != null) p.autoBud = !!c.bud && !!p.perks.bud;
    if (c.crisis != null) p.autoCrisis = !!c.crisis && !!p.perks.crisis;
    if (c.projKey != null && PROJECTS[c.projKey]?.auto) (p.autoProjSet ||= {})[c.projKey] = !!c.on;
  }
  cmdTax(p, c) {
    if (c.tax != null && isFinite(+c.tax)) p.tax = Math.max(0.05, Math.min(1, +c.tax));
    // auto construction is on or off: when on it takes a flat 25% of tax revenue, so reserves top out at 75%
    if (c.build != null) { p.autoBuild = c.build && +c.build > 0 ? 0.25 : 0; if (p.spend + p.autoBuild > 1) p.spend = 1 - p.autoBuild; }
  }
  autoPick(p) {
    const o = p.offer; if (!o) return;
    const sc = k => { const T = TECHS[k]; return (T.repeat ? 0 : 10 + T.era * 2) + (T.key ? 8 : 0) + this.r() * 4; };
    let best = o[0]; for (const k of o) if (sc(k) > sc(best)) best = k;
    this.cmdPick(p, 'all', best);
  }
  stepAutomation(p) {
    this.stepArsenal(p);
    if (!p.bot) {
      if (this.tick % 100 < 10) this.checkPerks(p);
      if (p.autoCrisis && p.perks.crisis) for (const c of this.crises) if (c.pid === p.id && p.gold >= c.cost) { this.cmdRespond(p, c.id, true); break; }
      this.stepProjAuto(p);
    }
    if (p.bot || p.autoSci) { if (p.offer) this.autoPick(p); else if (p.sp >= drawCost(p)) this.cmdDraw(p); }
    if (p.bot || p.autoBud) this.smartBudget(p);
  }
  // the technocrats' (and the AIs') budget: taxes follow stability, ministries follow the situation
  smartBudget(p) {
    if (this.tick % 50 !== p.id % 50) return;
    if (p.stability < 45) p.tax = Math.max(0.15, (p.tax ?? 0.3) - 0.02);
    else if (p.stability > 75) p.tax = Math.min(0.38, (p.tax ?? 0.3) + 0.01);
    else if (p.stability < 60 && p.tax > 0.3) p.tax = Math.max(0.3, p.tax - 0.01);
    if (!p.bot && this.tick < p.budgetNext) return;
    p.budgetNext = 0;
    this.botBudget(p, true);
    if (p.autoBuild == null || p.bot) p.autoBuild = 0.25;
    if (p.spend + p.autoBuild > 1) p.spend = 1 - p.autoBuild;
  }
  budgetFx(p) {
    const L = p.lv, pc = v => Math.round(v * 100);
    return {
      military: `${sgn(pc(0.3 * (L.military - 1)))}% recruits · ${pc(this.mobCap(p))}% max mobilization · ${sgn(3 * (L.military - 1) + 6 * (L.military - 1))}% front power & speed · ${sgn(5 * (L.military - 1))} stability`,
      health: `${sgn(0.35 * (L.health - 1), 2)}%/yr growth · −${pc(this.healthRes(p))}% plague & famine deaths`,
      research: `${sgn(12 * (L.research - 1))}% income · ${sgn(-pc(Math.max(-0.3, 0.07 * L.research - 0.07)))}% build cost · ${sgn(-pc(Math.max(-0.1, Math.min(0.5, 0.1 * L.research - 0.1))))}% tech cost`,
    };
  }
  // population: logistic growth through the demographic transition, from the 2020 baseline
  stepPopulation(p, townPop) {
    if (!p.alive || p.pop <= 0) { p.popGrowth = 0; return; }
    const L = p.lv;
    const K = (p.capSum * (1.3 + 0.08 * L.health + 0.06 * L.infra) * this.neutralFill() + townPop * 0.5) * fxm(p, 'popcap');
    const dev = Math.min(1, 0.12 * (L.research + L.infra) + p.tech.length * 0.025);
    let birth = 1.15 - 0.65 * dev + 0.35 * (L.health - 1) + fxs(p, 'pop') + 0.15 * (p.hosp || 0);
    const mob = p.mobCache || 0; if (mob > 0.2) birth -= Math.min(1.5, (mob - 0.2) * 4);
    let r = birth > 0 ? birth * (1 - Math.pow(Math.min(1.5, p.pop / Math.max(1, K)), 2)) : birth;
    r += 0.4 * (p.stability - 50) / 50; // migration toward stable, prosperous nations
    r -= 1.5 * this.winterFor(p); // cold years: failed harvests, fewer births
    if (p.fx.plague > this.tick) r -= 2 * (1 - this.healthRes(p)) * (hasFlag(p, 'clinics') ? 0.7 : 1) * (hasFlag(p, 'genomics') ? 0.5 : 1);
    if (p.fx.festival > this.tick) r += 2;
    p.popGrowth = r;
    p.pop = Math.max(0, p.pop * (1 + r / 100 / (PACE_TICKS / 10)));
    if (p.pop > p.peakPop) p.peakPop = p.pop;
  }
  // ---------- robotics ----------
  // economic automation target from techs, scaled by the Infrastructure and Research ministries
  autoTarget(p) {
    if (!p.tech.length) return 0;
    let a = 0;
    if (this.has(p, 'assembly')) a += 0.15;
    if (this.has(p, 'cobots')) a += 0.2;
    if (this.has(p, 'lights')) a += 0.35;
    if (this.has(p, 'singularity')) a += 0.3;
    return a ? Math.min(1, a * (0.75 + 0.125 * (p.lv.infra + p.lv.research))) : 0;
  }
  // robot divisions: how much of the military line is automated (0 without drones/walkers)
  milBots(p) {
    let m = (this.has(p, 'drones') ? 0.3 : 0) + (this.has(p, 'walkers') ? 0.7 : 0);
    if (!m) return 0;
    if (this.has(p, 'singularity')) m *= 2;
    return m * (0.8 + 0.2 * p.lv.military);
  }
  robotCap(p) {
    const m = this.milBots(p); if (!m) return 0;
    return m * (1 + p.replic) * (this.has(p, 'autonomous') ? 1.5 : 1) * (2000 + p.cities * 1000 + p.tiles * 4);
  }
  robotShare(p) { const army = p.troops + (p.frontCache || 0); return army > 0 ? Math.min(1, (p.robots || 0) / army) : 0; }
  // jobless workers: unrest grows with automation unless healthcare and police cushion it
  unrestOf(p) {
    if (p.auto <= 0 || this.has(p, 'asimov')) return 0;
    const cushion = Math.min(1, 0.3 * p.lv.health + 0.25 * p.lv.police);
    return 16 * p.auto * (this.has(p, 'cobots') ? 0.6 : 1) * (1 - cushion) * fxm(p, 'unrest');
  }
  // runs every 10 ticks per nation: adoption lag, factory replication, and robot losses inferred from army losses
  stepRobots(p) {
    p.auto += (this.autoTarget(p) - p.auto) * 0.1;
    if (p.auto < 1e-4) p.auto = 0;
    if (this.has(p, 'replicator')) p.replic = Math.min(1, p.replic + 0.012 * (1 - p.replic) + 0.004);
    p.unrest = this.unrestOf(p);
    const army = p.troops + (p.frontCache || 0);
    if (p.robots > 0) {
      const expected = p.armyPrev + p.armyGain;
      const lost = Math.max(0, expected - army);
      if (lost > 0 && expected > 0) p.robots = Math.max(0, p.robots - lost * Math.min(1, p.robots / expected));
      p.robots = Math.min(p.robots, army);
    }
    p.armyPrev = army; p.armyGain = 0;
    // machine revolt: autonomous machines under a weak police state may break away
    if (this.has(p, 'autonomous') && !this.has(p, 'asimov') && p.robots > 3000 && p.lv.police < 1.4 && p.tiles > 80 && this.phase === 'play'
      && this.tick % 100 === p.id % 100 && this.r() < 0.05 * (1.4 - p.lv.police) / 1.4 * Math.min(1, p.robots / 30000)) this.machineRevolt(p);
  }
  // robot divisions roll off the lines: no recruits, no famine, no weather, just money and factories
  robotGrowth(p, basePts) {
    const cap = this.robotCap(p); if (!cap) { p.robotIn = 0; return 0; }
    let g = this.milBots(p) * (1 + 1.5 * p.replic) * (this.has(p, 'autonomous') ? 2.5 : 1) * (Math.pow(Math.max(1, basePts), 0.6) * 0.25 + p.cities * 0.8);
    g *= Math.max(0, 1 - p.robots / cap);
    p.robotIn = g;
    return g;
  }
  machineRevolt(p) {
    if (this.players.length >= MAX_PLAYERS - 2) return;
    let tile = -1, bd = -1;
    const [cx, cy] = p.capital >= 0 ? this.xy(p.capital) : [0, 0];
    for (let k = 0; k < 30; k++) {
      const i = this.randomTileOf(p); if (i < 0) break;
      const [x, y] = this.xy(i); const d = (x - cx) ** 2 + (y - cy) ** 2 + this.r() * 50;
      if (d > bd) { bd = d; tile = i; }
    }
    if (tile < 0) return;
    const reg = this.world.region[tile];
    const place = reg ? this.world.regions[reg - 1].name : 'the Frontier';
    const q = this.addPlayer(`Machine Collective of ${place}`, { bot: true, doctrine: 'warlord' });
    if (!q) return;
    q.rebel = true; q.machine = true;
    let n = 0;
    this.disc(tile, Math.round(5 + Math.min(4, p.robots / 15000)), j => { if (this.owner[j] === p.id && j !== p.capital) { this.setOwner(j, q.id); n++; } });
    if (!n) { q.alive = false; return; }
    q.spawned = true; q.capital = tile;
    const b = this.buildings.get(tile);
    if (b && b.type === 'city') { if (b.owner !== q.id) this.transferBuilding(tile, b, q.id); b.capital = true; }
    else this.addBuilding(q.id, 'city', tile, { lvl: 1, capital: true });
    const defect = Math.round(Math.min(p.troops, p.robots * 0.45));
    p.troops -= defect; p.robots -= defect; p.armyPrev -= defect;
    q.troops = 2500 + defect; q.robots = defect; q.gold = Math.round(p.gold * 0.05);
    q.tech = ['tax', 'assembly', 'drones', 'walkers'];
    q.budget = { ...BUDGET_PRESETS.war.alloc }; q.spend = 0.5; q.budgetNext = this.tick + 1200;
    q.pop = Math.max(1, n * POP_UNIT * 0.02); q.aiNext = this.tick + 10; q.aiMood = 0.05;
    this.markWar(p.id, q.id);
    p.stability = Math.max(0, p.stability - 12);
    this.emit({ type: 'machineRevolt', pid: p.id, tile, rebel: q.id, tiles: n, name: q.name, robots: defect });
    this.checkElim(p, q.id);
  }

  maxTroops(p) {
    let m = (STANDING + p.pop * this.mobCap(p) / SOLDIERS + p.cities * 1000 + p.barracks * 1500) * (1 + 0.06 * (p.ctier || 0));
    if (p.doctrine === 'warlord') m *= 1.1;
    m *= fxm(p, 'cap');
    if (this.has(p, 'draft')) m *= 1.4;
    if (this.has(p, 'station')) m *= 1.5;
    if (this.has(p, 'nanoforge')) m *= 1.6;
    if (this.has(p, 'synthetic')) m *= 2;
    // nobody can put more than ~35% of its people in uniform (vat-grown androids don't count)
    return Math.min(m, STANDING + p.cities * 1000 + p.barracks * 1500 + p.pop * 0.35 / SOLDIERS * (this.has(p, 'synthetic') ? 2 : 1)) + this.robotCap(p);
  }
  growth(p) {
    const rc = this.robotCap(p), hum = p.troops + (p.frontCache || 0) - (p.robots || 0);
    let g = (3 + Math.pow(p.pop / POP_UNIT, 0.6) * 0.25 * (0.7 + 0.3 * p.lv.military) + p.cities * 1.5 + p.barracks + (p.garrisonFocus || 0)) * Math.max(0, 1 - hum / Math.max(1, this.maxTroops(p) - rc));
    if (this.has(p, 'draft')) g *= 1.4;
    if (this.has(p, 'industry')) g *= 1.3;
    if (this.has(p, 'dyson')) g *= 2;
    if (this.has(p, 'synthetic')) g *= 3;
    g *= fxm(p, 'growth') * this.equipMul(p) * this.stabMul(p, 0.2, 0.6);
    if (p.fx.festival > this.tick) g *= 1.25;
    if (p.fx.plague > this.tick) g *= 1 - 0.65 * (1 - this.healthRes(p));
    if (p.fx.harvest > this.tick) g *= 1.6;
    g *= this.weatherMult(p, this.weather.growthMult(p)) * (1 - 0.4 * this.winterFor(p)) * (1 - 0.6 * (p.famine || 0));
    return g;
  }
  incomeMult(p) {
    let m = 1;
    if (p.doctrine === 'tycoon') m *= 1.35;
    if (this.has(p, 'tax')) m *= 1.3;
    if (this.has(p, 'printer')) m *= 2;
    if (this.has(p, 'mint')) m *= 3;
    if (this.has(p, 'station')) m *= 2;
    if (this.has(p, 'asteroid')) m *= 4;
    if (this.has(p, 'dyson')) m *= 10;
    if (this.has(p, 'helion')) m *= 6;
    if (this.has(p, 'genesis')) m *= 1.5;
    m *= fxm(p, 'inc') * (1 + 0.02 * p.railLv) * Math.pow(1.1, p.swf || 0) * (p.proj?.elevator ? 1.3 : 1) * (1 + 0.04 * (p.ctier || 0));
    if (p.fx.plague > this.tick) m *= 1 - 0.25 * (1 - this.healthRes(p));
    if (p.fx.burning > this.tick) m *= 0.7;
    if (p.fx.drought > this.tick) m *= 0.75;
    for (const d of this.deposits) if (this.owner[d.tile] === p.id) m *= 1 + 0.3 * DEPOSITS[d.kind].mult;
    m *= this.weatherMult(p, this.weather.incomeMult(p)) * (1 - 0.35 * this.winterFor(p) * (hasFlag(p, 'greengrid') ? 0.5 : 1)) * (1 - 0.25 * (p.famine || 0));
    // ministries: infrastructure and an educated workforce; over-mobilization pulls workers out of the economy
    m *= 1 + 0.07 * (p.lv.infra - 1) + 0.05 * (p.lv.research - 1);
    const mob = p.mobCache || 0; if (mob > 0.25) m *= 1 - Math.min(0.3, (mob - 0.25) * 1.5);
    return m * this.stabMul(p, 0.25, 0.5);
  }
  // Aegis Skyshield: weather can only help you; Helion/Aegis: nuclear winter skips you
  weatherMult(p, m) { return this.has(p, 'aegis') || hasFlag(p, 'terraform') ? Math.max(1, m) : m; }
  winterFor(p) {
    if (this.winter <= 0 || this.has(p, 'helion') || this.has(p, 'aegis')) return 0;
    // the tropics keep some sun and growing season; the high north loses its summer entirely
    const lat = p.tiles ? p.latSum / p.tiles : 40;
    return Math.min(1, this.winter * (0.45 + 0.85 * Math.max(0, Math.min(1, (lat - 15) / 50)))) * (hasFlag(p, 'terraform') ? 0.33 : 1);
  }
  markWar(a, b) { if (a >= 0 && b >= 0 && a !== b) this.warT[a < b ? a * MAX_PLAYERS + b : b * MAX_PLAYERS + a] = this.tick; }
  atWar(a, b) {
    if (this.tick - this.warT[a < b ? a * MAX_PLAYERS + b : b * MAX_PLAYERS + a] < 600) return true;
    const f = this.fronts.get(this.frontKey(a, b)); if (f && (f.ta > 1 || f.tb > 1)) return true;
    return this.attacks.some(x => (x.a === a && x.t === b) || (x.a === b && x.t === a));
  }
  enemiesOf(p) { const out = []; for (const q of this.players) if (q.alive && q.id !== p.id && this.atWar(p.id, q.id)) out.push(q); return out; }
  allyCtx(p, q) {
    const eP = this.enemiesOf(p), eQ = new Set(this.enemiesOf(q).map(x => x.id));
    let common = eP.find(x => eQ.has(x.id));
    const bi = this.borders();
    if (!common) { // a giant pressing on both of us counts too
      const nq = bi.seen[q.id], np = bi.seen[p.id];
      if (nq && np) for (const [o] of nq) { const r = this.players[o]; if (o !== p.id && np.has(o) && r?.alive && r.tiles > Math.max(p.tiles, q.tiles) * 1.3) { common = r; break; } }
    }
    let qLosing = q.tiles < q.peak * 0.75;
    if (!qLosing) for (const f of this.fronts.values()) { if (f.a === q.id ? f.adv < -0.2 : f.b === q.id ? f.adv > 0.2 : false) { qLosing = true; break; } }
    return {
      atWar: this.atWar(p.id, q.id), commonEnemy: common ? common.name : false,
      neighbors: !!bi.seen[q.id]?.has(p.id), qLosing,
      qAlliedWithMyEnemy: q.allies.some(a => eP.some(e => e.id === a)),
      regimeStrong: this.regime.str > 2 && !this.regime.collapsed,
    };
  }
  // what a dollar of list price costs right now, given world inflation
  priceMult() { return MONEY * Math.pow(this.gdp, 0.8); }
  interestRate(p) { // per second
    if (!this.has(p, 'bank')) return 0;
    return (0.0015 + p.banks * 0.0003) * (this.has(p, 'mint') ? 2 : 1);
  }
  defenseMult(p, tile) {
    if (p.id < 0) return this.regimeDefMult(tile);
    let d = 1;
    if (p.doctrine === 'strongman') d *= 1.25;
    if (p.fx.fortify > this.tick) d *= 1.4;
    d *= fxm(p, 'def');
    if (this.has(p, 'bunker')) d *= 1.4;
    if (this.has(p, 'flak')) d *= 1.15;
    if (this.has(p, 'aegis')) d *= 1.3;
    if (this.bombed[tile] > this.tick) d *= 0.6;
    if (this.has(p, 'rangers') && ROUGH[this.world.terrain[tile]]) d *= 1.4;
    const [x, y] = this.xy(tile);
    if (p.ctier && p.capital >= 0) { const [qx, qy] = this.xy(p.capital), rr = 10 + 4 * p.ctier; if ((qx - x) ** 2 + (qy - y) ** 2 <= rr * rr) d *= 1 + 0.2 * p.ctier; }
    let fb = 1;
    for (const f of p.forts) {
      const L = p.fortLv[f] || 0, b = this.buildings.get(f), gar = b?.focus === 'military' ? 1.25 : 1, R = L ? 4 + 2 * L : 6;
      const [fx, fy] = this.xy(f); if ((fx - x) ** 2 + (fy - y) ** 2 <= R * R) fb = Math.max(fb, (L ? 1.4 + 0.2 * L : 1) * gar);
    }
    d *= fb * this.stabMul(p, 0.1, 0.25);
    return d;
  }
  attackMult(p, target) {
    let a = 1;
    if (p.doctrine === 'warlord') a *= 1.15;
    if (p.doctrine === 'spymaster' && target === -1) a *= 1.2; // cells inside the regime sabotage its garrisons
    if (this.has(p, 'artillery')) a *= 1.25;
    if (this.has(p, 'bunker')) a *= 0.9;
    if (this.has(p, 'satellites')) a *= 1.2;
    if (target >= 0 && p.fx['backstab' + target] > this.tick) a *= 2;
    if (target >= 0 && p.fx['barrage' + target] > this.tick) a *= 1.3;
    if (p.fx.recon > this.tick) a *= 1.15;
    a *= fxm(p, 'atk') * (p.id >= 0 ? this.stabMul(p, 0.1, 0.25) : 1); // morale
    return a;
  }

  // unit matchups: tanks rule open ground but bog down in rough terrain, rangers the opposite, air power is countered by flak
  terrainAttack(p, def, i) {
    const rough = ROUGH[this.world.terrain[i]];
    let m = 1;
    if (this.has(p, 'armor')) m *= rough ? 0.6 : 1.7;
    if (this.has(p, 'rangers') && rough) m *= 1.6;
    if (rough) m *= fxm(p, 'rough');
    if (this.has(p, 'air')) m *= def && this.has(def, 'flak') ? 0.8 : 1.35;
    let wm = this.weatherMult(p, this.weather.attackMult(p, def, i));
    if (wm < 1 && hasFlag(p, 'allweather')) wm = 1 - (1 - wm) * 0.5;
    if (wm < 1 && p.robots > 0) wm = 1 - (1 - wm) * (1 - this.robotShare(p)); // machines don't mind the mud
    m *= wm;
    return m;
  }

  // ---------------- commands ----------------
  command(pid, c) {
    const p = this.players[pid]; if (!p || !c) return;
    if (!p.bot) this.pvDirty = true; // a human acted: send fresh player views next delta
    try {
      switch (c.type) {
        case 'spawn': return this.cmdSpawn(p, c.tile | 0);
        case 'attack': return this.cmdAttack(p, c.tile | 0, +c.pct);
        case 'improve': return this.cmdImprove(p, c.tile | 0, c.k);
        case 'focus': return this.cmdFocus(p, c.tile | 0, c.f);
        case 'rename': return this.cmdRename(p, c.tile | 0, c.name);
        case 'draw': return this.cmdDraw(p);
        case 'downsize': return this.cmdDownsize(p, c.tile | 0, c.k, !!c.all);
        case 'project': { if (this.cmdProject(p, String(c.k), c.tile == null ? -1 : c.tile | 0) && !p.bot) { p.manProj = (p.manProj || 0) + 1; this.checkPerks(p); } return; }
        case 'launch': return this.cmdLaunch(p, c);
        case 'auto': return this.cmdAuto(p, c);
        case 'tax': return this.cmdTax(p, c);
        case 'pick': { const had = !!p.offer; this.cmdPick(p, c.field, c.t); if (had && !p.offer && !p.bot) { p.manPicks = (p.manPicks || 0) + 1; this.checkPerks(p); } return; }
        case 'reroll': return this.cmdReroll(p);
        case 'decree': return this.cmdDecree(p, c.d, c);
        case 'research': return this.cmdResearch(p, c.t);
        case 'budget': return this.cmdBudget(p, c);
        case 'respond': { if (this.cmdRespond(p, c.id | 0) && !p.bot) { p.manCrises = (p.manCrises || 0) + 1; this.checkPerks(p); } return; }
        case 'front': return this.cmdFront(p, c.target | 0, c.pct, c.tile);
        case 'push': return this.cmdPush(p, c.from | 0, c.to | 0, +c.pct);
        case 'withdraw': return this.cmdWithdraw(p, c.target | 0, c.pct ?? 1);
        case 'ally': return this.cmdAlly(p, c.target | 0);
        case 'allyAccept': return this.cmdAllyAccept(p, c.target | 0);
        case 'surrender': if (p.alive) this.eliminate(p, -1); return;
        case 'tut': return this.cmdTut(p, String(c.id));
        case 'tutSkip': { for (const id in TUT_REWARDS) this.cmdTut(p, id, true); return; }
      }
    } catch (e) { console.error('command error', e); }
  }

  claimDisc(p, i, r) {
    const [cx, cy] = this.xy(i);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      const j = y * this.W + x; if (this.isLand(j) && this.owner[j] < 0) this.setOwner(j, p.id);
    }
  }

  plantCapital(p, i) {
    // clicking next to an existing neutral city starts you in that city instead of founding a new one
    if (!this.buildings.has(i)) {
      const [x, y] = this.xy(i); let best = -1, bd = 15 * 15;
      for (const [j, b] of this.buildings) if (b.type === 'city' && b.owner < 0) { const [bx, by] = this.xy(j); const d = (bx - x) ** 2 + (by - y) ** 2; if (d < bd) { bd = d; best = j; } }
      if (best >= 0) i = best;
    }
    // remember the lvl of every neutral city we absorb so a re-pick can hand it back untouched
    this.disc(i, 4, j => { const b = this.buildings.get(j); if (b && b.owner < 0 && b.spawnPop === undefined) b.spawnPop = b.pop; });
    this.claimDisc(p, i, 4); p.capital = i; p.spawned = true;
    const b = this.buildings.get(i);
    if (!b) { this.addBuilding(p.id, 'city', i, { lvl: 2, capital: true, spawnMade: true }); p.pop += METRO; p.capSum += METRO; }
    else { if (b.owner !== p.id) this.transferBuilding(i, b, p.id); b.capital = true; }
    // AI movements take a name that fits the country and city where they rise
    if (p.bot && !p.rebel && !p.machine) {
      const reg = this.world.region[i], region = reg ? this.world.regions[reg - 1].name : '';
      const used = new Set(this.players.filter(q => q !== p).map(q => q.name));
      p.name = factionName(region, this.buildings.get(i)?.name || '', () => this.r(), used);
    }
  }
  // undo a spawn: cities founded by the spawn vanish, absorbed neutral cities go back exactly as they were
  unspawn(p) {
    for (const [j, b] of [...this.buildings]) {
      if (b.owner !== p.id) continue;
      if (b.spawnMade || b.type !== 'city') { this.removeBuilding(j); continue; }
      this.unlinkBuilding(p, b.type, j);
      b.owner = -1; b.capital = false; if (b.spawnPop !== undefined) { b.pop = b.spawnPop; b.lvl = cityLevel(b); } this.buildingsDirty = true;
    }
    for (let j = 0; j < this.N; j++) if (this.owner[j] === p.id) this.setOwner(j, -1);
    p.capital = -1; p.spawned = false; p.pop = 0; p.capSum = 0;
  }

  // the head start of the player's origin story
  applyOrigin(p) {
    const O = ORIGINS[p.origin]?.start; if (!O) return;
    if (O.troops) p.troops = Math.round(p.troops * O.troops);
    if (O.gold) p.gold = Math.round(p.gold * O.gold);
    if (O.stab) p.stability = O.stab;
    for (const t of O.tech || []) this.grantTech(p, t);
    if (O.draws) p.sp += drawCost(p) * O.draws * 1.1;
  }
  cmdSpawn(p, i) {
    if (this.phase !== 'spawn' || !this.isLand(i) || (this.owner[i] >= 0 && this.owner[i] !== p.id)) return;
    if (p.spawned) this.unspawn(p);
    this.plantCapital(p, i);
  }

  randomSpawn(p) {
    // movements rise in real cities, the bigger the likelier, spread out from one another
    const cand = [];
    for (const [i, b] of this.buildings) if (b.type === 'city' && b.owner < 0 && this.world.terrain[i] !== T.ICE) cand.push(i);
    for (let tries = 0; tries < 700 && cand.length; tries++) {
      let i = cand[(this.r() * cand.length) | 0]; const j = cand[(this.r() * cand.length) | 0];
      if ((this.buildings.get(j).pop || 0) > (this.buildings.get(i).pop || 0) && this.r() < 0.6) i = j;
      if (this.owner[i] >= 0) continue;
      const [x, y] = this.xy(i), minD = tries < 350 ? 900 : tries < 550 ? 400 : 120;
      if (this.players.some(q => q.spawned && q.capital >= 0 && (() => { const [qx, qy] = this.xy(q.capital); return (qx - x) ** 2 + (qy - y) ** 2 < minD; })())) continue;
      this.plantCapital(p, i); return;
    }
    for (let tries = 0; tries < 4000; tries++) {
      const i = (this.r() * this.N) | 0;
      if (!this.isLand(i) || this.world.terrain[i] === T.ICE || this.owner[i] >= 0) continue;
      const [x, y] = this.xy(i); let ok = true;
      for (const q of this.players) if (q.spawned && q.capital >= 0) { const [qx, qy] = this.xy(q.capital); if ((qx - x) ** 2 + (qy - y) ** 2 < 900) { ok = false; break; } }
      if (!ok && tries < 3000) continue;
      let land = 0; for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) { const j = (y + dy) * this.W + x + dx; if (j >= 0 && j < this.N && this.isLand(j)) land++; }
      if (land < 100 && tries < 3500) continue;
      if (this.nearBuilding(i, 5) && tries < 3800) continue;
      this.plantCapital(p, i); return;
    }
  }

  neighbors(i, out) {
    const W = this.W, x = i % W; out.length = 0;
    if (x > 0) out.push(i - 1); if (x < W - 1) out.push(i + 1);
    if (i >= W) out.push(i - W); if (i < this.N - W) out.push(i + W);
    return out;
  }

  cmdAttack(p, tile, pct) {
    if (this.phase !== 'play' || !p.alive) return;
    if (tile < 0 || tile >= this.N || !this.isLand(tile)) return;
    const target = this.owner[tile];
    if (target === p.id) return;
    if (target >= 0 && p.allies.includes(target)) return;
    if (this.truceBlock(p, target)) return;
    pct = Math.max(0.05, Math.min(1, pct || 0.3));
    const troops = Math.floor(p.troops * pct);
    if (troops < 10) return;
    const border = this.borderTiles(p.id, target);
    if (!border.length) return this.launchBoat(p, tile, troops);
    p.troops -= troops;
    this.startAttack(p, target, troops, tile, border);
  }

  // tutorial lessons pay once each; a research grant lets the lesson on science draw at once
  cmdTut(p, id, quiet) {
    if (p.bot || !p.alive) return;
    const done = p.tutDone ||= {};
    if (id === 'grant') { if (!done.grant) { done.grant = 1; p.sp = Math.max(p.sp, drawCost(p) * 1.02); } return; }
    const g = TUT_REWARDS[id]; if (!g || done[id]) return;
    done[id] = 1; p.gold += g; p.earned += g;
    if (!quiet) this.emit({ type: 'tutReward', pid: p.id, id, gold: g });
  }
  // the opening truce between rebel movements
  truce() { return this.phase === 'play' && this.tick < (this.spawnTicks || 0) + PEACE_TICKS; }
  truceBlock(p, target) {
    if (target < 0 || !this.truce()) return false;
    if (!p.bot) this.emit({ type: 'toast', pid: p.id, msg: `🕊️ The rebel truce holds for ${Math.ceil(((this.spawnTicks || 0) + PEACE_TICKS - this.tick) / 10)} more seconds. Strike the Directorate!` });
    return true;
  }
  frontTroops(p) { let n = 0; for (const f of this.fronts.values()) n += f.a === p.id ? f.ta : f.b === p.id ? f.tb : 0; return Math.floor(n); }
  // ---------------- fronts ----------------
  // Fighting a nation happens on a front: each side commits troops from its reserves and the
  // line moves toward whoever is weaker. Reserves left at home act as a thin militia.
  frontKey(a, b) { return a < b ? a * MAX_PLAYERS + b : b * MAX_PLAYERS + a; }
  getFront(a, b, create) {
    const k = this.frontKey(a, b); let f = this.fronts.get(k);
    if (!f && create) { f = { id: this.nextId++, a: Math.min(a, b), b: Math.max(a, b), ta: 0, tb: 0, prog: 0, adv: 0, bA: [], bB: [], refresh: 0, last: -1, lootA: 0, lootB: 0, anch: [] }; this.fronts.set(k, f); }
    return f;
  }
  commitFront(p, target, troops, aim) {
    const q = this.pl(target); if (!q || !q.alive) { p.troops += troops; return; }
    if (this.truceBlock(p, target)) { p.troops += troops; return; }
    const f = this.getFront(p.id, target, true);
    if (f.a === p.id) f.ta += troops; else f.tb += troops;
    f.refresh = 0; this.markWar(p.id, target);
    this.emit({ type: 'front', pid: p.id, target, troops, tile: aim });
  }
  cmdFront(p, target, pct, aim) {
    if (this.phase !== 'play' || !p.alive) return;
    const q = this.pl(target); if (!q || !q.alive || target === p.id || p.allies.includes(target)) return;
    const troops = Math.floor(p.troops * Math.max(0.05, Math.min(1, pct || 0.3)));
    if (troops < 10) return;
    p.troops -= troops;
    this.commitFront(p, target, troops, aim ?? -1);
  }
  // distance (tiles) from tile i to the push segment; ground past the end point counts as off the line
  segDist(i, s) {
    const [x, y] = this.xy(i), dx = s.bx - s.ax, dy = s.by - s.ay, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(-0.1, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / L2));
    return Math.hypot(x - (s.ax + dx * t), y - (s.ay + dy * t));
  }
  // drag-to-push: send troops toward a point and focus the front's advance along that line
  cmdPush(p, from, to, pct) {
    if (this.phase !== 'play' || !p.alive) return;
    if (from < 0 || from >= this.N || to < 0 || to >= this.N || !this.isLand(to)) return;
    const target = this.owner[to];
    if (target === p.id || (target >= 0 && p.allies.includes(target))) return;
    if (target < 0 && this.regime.collapsed) return this.cmdAttack(p, to, pct);
    if (!this.borderTiles(p.id, target).length) return this.cmdAttack(p, to, pct);
    const troops = Math.floor(p.troops * Math.max(0.05, Math.min(1, pct || 0.3)));
    if (troops >= 10) { p.troops -= troops; this.commitFront(p, target, troops, to); }
    const f = this.getFront(p.id, target, false); if (!f) return;
    const [ax, ay] = this.xy(from), [bx, by] = this.xy(to);
    const push = { ax, ay, bx, by, to, until: this.tick + 600 };
    if (f.a === p.id) f.pushA = push; else f.pushB = push;
    this.emit({ type: 'push', pid: p.id, target, from, to });
  }
  cmdWithdraw(p, target, pct = 1) {
    const f = this.getFront(p.id, target, false); if (!f) return;
    const side = f.a === p.id ? 'ta' : 'tb';
    const n = Math.floor(f[side] * Math.max(0, Math.min(1, pct)));
    f[side] -= n; p.troops += n;
    this.emit({ type: 'withdraw', pid: p.id, target, troops: n });
  }
  // One pass over the map finds every border: nation vs nation (for fronts) and nation vs unclaimed land.
  // Refreshed every 2s; users re-check ownership, so slightly stale entries are harmless.
  // Shared border index. A full pass over ~800k tiles costs ~5ms, so stepBorders() rebuilds it in
  // BORDER_SLICES chunks on consecutive ticks and swaps it in when done (index is at most ~20 ticks old;
  // every caller re-checks live ownership). computeBorders() still does a full pass on demand.
  newBorderBuild() {
    const P = this.players.length, neut = [], seen = [], coast = [];
    for (let k = 0; k < P; k++) { neut.push([]); seen.push(new Map()); coast.push([]); }
    if (!this.ownLog) { this.ownLog = []; this.ownLogBase = 0; }
    return { tick: this.tick, P, at: 0, log: this.ownLogBase + this.ownLog.length, pairs: new Map(), neut, seen, coast, seenT: new Int32Array(P * P).fill(-1) };
  }
  scanBorders(B, end) {
    const o = this.owner, W = this.W, N = this.N, ter = this.world.terrain;
    const { pairs, neut, coast, seenT, P } = B; const nbr = [0, 0, 0, 0];
    end = Math.min(N, end);
    for (let i = B.at; i < end; i++) {
      const w = o[i]; if (w < 0 || w >= P) continue;
      const x = i % W; let c = 0;
      if (x > 0) nbr[c++] = i - 1; if (x < W - 1) nbr[c++] = i + 1; if (i >= W) nbr[c++] = i - W; if (i < N - W) nbr[c++] = i + W;
      let lastKey = -1e9;
      for (let t = 0; t < c; t++) {
        const j = nbr[t], v = o[j]; if (v === w) continue;
        if (!ter[j]) { coast[w].push(j); continue; }
        if (v < 0) {
          neut[w].push(j);
          // the Directorate is a nation too: pair entry (side a = Directorate tiles, side b = ours)
          const rk = -MAX_PLAYERS + w; let e = pairs.get(rk); if (!e) { e = { a: [], b: [] }; pairs.set(rk, e); }
          e.a.push(j); if (lastKey !== rk) e.b.push(i); lastKey = rk;
          continue;
        }
        if (v >= P) continue;
        seenT[w * P + v] = j;
        const key = w < v ? w * MAX_PLAYERS + v : v * MAX_PLAYERS + w; if (key === lastKey) continue;
        let e = pairs.get(key); if (!e) { e = { a: [], b: [] }; pairs.set(key, e); }
        lastKey = key;
        (w < v ? e.a : e.b).push(i);
      }
    }
    B.at = end;
    if (end < N) return false;
    const { seen } = B;
    for (let w = 0; w < P; w++) for (let v = 0; v < P; v++) { const j = seenT[w * P + v]; if (j >= 0) seen[w].set(v, j); }
    this.bidx = { tick: B.tick, log: B.log, pairs, neut, seen, coast };
    // drop log entries older than both the live index and any scan in progress
    const keep = Math.min(B.log, this.bBuild && this.bBuild !== B ? this.bBuild.log : B.log) - this.ownLogBase;
    if (keep > 0) { this.ownLog.splice(0, keep); this.ownLogBase += keep; }
    return true;
  }
  computeBorders() { this.bBuild = null; this.scanBorders(this.newBorderBuild(), this.N); }
  stepBorders() {
    let B = this.bBuild;
    if (B && B.P !== this.players.length) B = this.bBuild = null; // a nation was added mid-scan: start over
    if (!B) {
      if (this.bidx && this.tick - this.bidx.tick < 16) return;
      B = this.bBuild = this.newBorderBuild();
    }
    if (this.scanBorders(B, B.at + Math.ceil(this.N / 4))) this.bBuild = null;
  }


  borders() { if (!this.bidx || this.tick - this.bidx.tick >= 24 || this.bidx.neut.length < this.players.length) this.computeBorders(); return this.bidx; }
  pl(id) { return id < 0 ? this.regimeP : this.players[id]; }
  refreshFront(f) {
    const e = this.borders().pairs.get(this.frontKey(f.a, f.b));
    let bA = e ? [...new Set(e.a)].filter(i => this.owner[i] === f.a) : [], bB = e ? e.b.filter(i => this.owner[i] === f.b) : [];
    // a brand-new border (a landing, a fresh conquest) is not in the index yet: look it up directly
    if (!bA.length || !bB.length) { bA = this.borderTiles(f.b, f.a); bB = this.borderTiles(f.a, f.b); }
    f.bA = bA; f.bB = bB; f.refresh = this.tick + 25;
    const pick = (arr) => { const out = []; const n = Math.min(6, arr.length); for (let k = 0; k < n; k++) out.push(arr[Math.floor((k + 0.5) / n * arr.length)]); return out; };
    f.anch = pick(bA); f.anchB = pick(bB);
  }
  seizeEnemyTile(p, def, i, f, sideKey) {
    if (def.id < 0) { this.addXp(p, 0.05); p.captured++; this.setOwner(i, p.id); f.last = i; return; } // liberated from the Directorate
    if (p.id < 0) { def.troops = Math.max(0, def.troops * 0.9995); this.setOwner(i, -1); f.last = i; this.checkElim(def, -1); return; } // retaken by the Directorate
    const share = def.gold / Math.max(1, def.tiles) * 1.2;
    def.gold -= share;
    p.combo++; p.comboTimer = 30; if (p.combo > p.bestCombo) p.bestCombo = p.combo;
    const mult = comboMult(p.combo);
    const g = (share + (5 * MONEY * this.gdp + (p.baseInc || 0) * 0.003) * mult) * (this.has(p, 'war') ? 1.6 : 1);
    p.gold += g; p.earned += g; p.looted += g; f[sideKey] += g;
    this.addXp(p, 0.25 * Math.sqrt(mult));
    if ([25, 75, 200, 500, 1000].includes(p.combo)) this.emit({ type: 'combo', pid: p.id, combo: p.combo, mult });
    if (def.capital === i) {
      const lost = Math.round(def.troops * 0.25); def.troops -= lost;
      def.stability = Math.max(0, def.stability - 20);
      this.emit({ type: 'capital', pid: p.id, from: def.id, tile: i });
      this.addXp(p, 120);
      if ((def.capFalls = (def.capFalls || 0) + 1) <= 2) { const g2 = def.gold * 0.3; def.gold -= g2; this.spoils(p, 'capital', g2 + 3000 * this.priceMult() * this.econScale(p), 1000); }
    }
    p.captured++;
    this.setOwner(i, p.id); f.last = i;
    this.checkElim(def, p.id);
  }
  sidePower(p, q, committed, sample) {
    if (p.id < 0) return this.regimePower(q, committed, sample);
    let pw = committed + p.troops * (this.has(p, 'chronoflux') ? 0.6 : 0.25);
    pw *= this.attackMult(p, q.id) * Math.max(0.97, 1 + 0.03 * (p.lv.military - 1));
    if (p.robots > 0) { const sh = this.robotShare(p); pw *= 1 + sh * ((this.has(p, 'walkers') ? 0.25 : 0) + (this.has(p, 'autonomous') ? 0.3 : 0)); }
    if (sample >= 0) pw *= this.terrainAttack(p, q, sample);
    return pw;
  }
  stepFronts() {
    const nb = [];
    for (const [k, f] of this.fronts) {
      const A = this.pl(f.a), B = this.pl(f.b);
      const dead = !A.alive || !B.alive || A.allies.includes(B.id);
      if (!dead && this.tick >= f.refresh) this.refreshFront(f);
      if (dead || !f.bA.length || !f.bB.length) {
        if (A.alive) A.troops += f.ta; if (B.alive) B.troops += f.tb;
        if (f.lootA > 0) this.emit({ type: 'plunder', pid: f.a, tile: f.last, gold: Math.round(f.lootA) });
        if (f.lootB > 0) this.emit({ type: 'plunder', pid: f.b, tile: f.last, gold: Math.round(f.lootB) });
        this.fronts.delete(k); continue;
      }
      if (f.ta < 1 && f.tb < 1) { f.adv *= 0.9; f.prog *= 0.9; f.ta = Math.max(0, f.ta); f.tb = Math.max(0, f.tb); continue; }
      const sA = f.bB[(this.r() * f.bB.length) | 0], sB = f.bA[(this.r() * f.bA.length) | 0];
      // each side's punch on the other's ground, versus the other side's defense on its own ground
      const pA = this.sidePower(A, B, f.ta, sA) / this.defenseMult(B, sA) / TERRAIN_COST[this.world.terrain[sA]];
      const pB = this.sidePower(B, A, f.tb, sB) / this.defenseMult(A, sB) / TERRAIN_COST[this.world.terrain[sB]];
      const lossA = (pB * 0.005 + 0.5) * (this.has(A, 'synthetic') ? 0.5 : 1) * this.lossMult(A), lossB = (pA * 0.005 + 0.5) * (this.has(B, 'synthetic') ? 0.5 : 1) * this.lossMult(B);
      const takeA = Math.min(f.ta, lossA); f.ta -= takeA; A.troops = Math.max(0, A.troops - (lossA - takeA) * 0.5);
      const takeB = Math.min(f.tb, lossB); f.tb -= takeB; B.troops = Math.max(0, B.troops - (lossB - takeB) * 0.5);
      this.casualty(A, lossA); this.casualty(B, lossB);
      A.lostRecent = (A.lostRecent || 0) + lossA * 0.02; B.lostRecent = (B.lostRecent || 0) + lossB * 0.02;
      const adv = (pA - pB) / (pA + pB + 1); f.adv = adv;
      const winA = adv > 0, W = winA ? A : B, L = winA ? B : A;
      if (Math.abs(adv) < 0.04 || (winA ? f.ta : f.tb) < 1) continue;
      const wKey = winA ? 'ta' : 'tb';
      // a clear advantage snowballs: the line moves faster the more lopsided the fight
      const aa = Math.abs(adv);
      let speed = (aa - 0.02) * 2 * (1 + 4 * aa * aa) * (1 + Math.sqrt(Math.min(f.bA.length, f.bB.length)) * 0.6);
      if (this.has(W, 'armor')) speed *= 1.35;
      if (W.doctrine === 'warlord') speed *= 1.1;
      speed *= fxm(W, 'fspd');
      if (winA ? f.pushA : f.pushB) speed *= 1.1; // a focused thrust moves a little faster, but only along its line
      if (W.fx.railpush > this.tick) speed *= 1.5;
      if (aa > 0.4 && hasFlag(W, 'blitz')) speed *= 1.5;
      if (this.has(W, 'chronoflux')) speed *= 2;
      speed *= Math.max(0.94, 1 + 0.06 * (W.lv.military - 1));
      f.prog += speed;
      const list = winA ? f.bB : f.bA; let n = 0;
      const maxN = Math.round(12 + 70 * aa);
      // a push arrow drawn by the player focuses the advance along its line
      let push = winA ? f.pushA : f.pushB;
      if (push && (this.tick > push.until || this.owner[push.to] === W.id)) { if (winA) f.pushA = null; else f.pushB = null; push = null; }
      while (f.prog >= 1 && list.length && n < maxN) {
        let bi = -1, bc = 1e9, bs = 1e9;
        for (let t = 0; t < (push ? 14 : 6); t++) {
          const k2 = (this.r() * list.length) | 0, i = list[k2];
          if (this.owner[i] !== L.id || this.rad[i] > this.tick) continue;
          let c = TERRAIN_COST[this.world.terrain[i]] / this.terrainAttack(W, L, i) * (this.scorched[i] > this.tick && !(this.bombed[i] > this.tick) ? 4 : 1) * (0.8 + this.r() * 0.4);
          let sc = c;
          if (push) { const d = this.segDist(i, push); sc *= 1 + d * d / 20; }
          if (sc < bs) { bs = sc; bc = c; bi = k2; }
        }
        if (bi < 0) { f.prog = 0; break; }
        const i = list[bi];
        // Directorate land is garrisoned: every tile taken from it costs troops from the front
        if (L.id < 0) { const g = this.regimeDef(W, i) * TERRAIN_COST[this.world.terrain[i]]; if (f[wKey] < g) { f.prog = 0; break; } f[wKey] -= g; }
        list[bi] = list[list.length - 1]; list.pop();
        f.prog -= Math.min(2.5, bc);
        this.seizeEnemyTile(W, L, i, f, winA ? 'lootA' : 'lootB'); n++;
        this.neighbors(i, nb);
        for (const j of nb) if (this.owner[j] === L.id && this.isLand(j)) list.push(j);
        (winA ? f.bA : f.bB).push(i);
        if (!L.alive) break;
      }
      if (f.prog > 6) f.prog = 6;
      if (this.tick % 6 === 0) {
        if (f.lootA > 0) { this.emit({ type: 'plunder', pid: f.a, tile: f.last, gold: Math.round(f.lootA) }); f.lootA = 0; }
        if (f.lootB > 0) { this.emit({ type: 'plunder', pid: f.b, tile: f.last, gold: Math.round(f.lootB) }); f.lootB = 0; }
      }
    }
  }

  borderTiles(pid, target) {
    const bi = this.borders();
    if (target < 0) { const l = (bi.neut[pid] || []).filter(j => this.owner[j] === -1); if (l.length) return [...new Set(l)]; }
    else { const e = bi.pairs.get(this.frontKey(pid, target)); if (e) { const l = (pid < target ? e.b : e.a).filter(j => this.owner[j] === target); if (l.length) return l; } }
    return this.borderTilesSince(bi, pid, target);
  }
  // Index had nothing: only tiles whose owner changed since the index scan began (and their neighbours)
  // can have become a new border, so check just those instead of the whole map.
  borderTilesSince(bi, pid, target) {
    if (!this.ownLog || bi.log === undefined || bi.log < this.ownLogBase) return this.borderTilesExact(pid, target);
    const log = this.ownLog, o = this.owner, W = this.W, N = this.N, out = [], seen = new Set();
    const test = i => {
      if (i < 0 || i >= N || seen.has(i)) return; seen.add(i);
      if (o[i] !== target || !this.isLand(i)) return;
      const x = i % W;
      if ((x > 0 && o[i - 1] === pid) || (x < W - 1 && o[i + 1] === pid) || (i >= W && o[i - W] === pid) || (i < N - W && o[i + W] === pid)) out.push(i);
    };
    for (let k = bi.log - this.ownLogBase; k < log.length; k++) {
      const i = log[k], x = i % W; test(i);
      if (x > 0) test(i - 1); if (x < W - 1) test(i + 1); test(i - W); test(i + W);
    }
    return out;
  }
  borderTilesExact(pid, target) {
    const out = [], nb = [], o = this.owner;
    for (let i = 0; i < this.N; i++) {
      if (o[i] !== target || !this.isLand(i)) continue;
      this.neighbors(i, nb);
      for (const j of nb) if (o[j] === pid) { out.push(i); break; }
    }
    return out;
  }

  startAttack(p, target, troops, aim, border) {
    if (target >= 0 || !this.regime.collapsed) { this.commitFront(p, target, troops, aim); return; }
    for (const a of this.attacks) {
      if (a.a === target && a.t === p.id && a.troops > 0) {
        const m = Math.min(a.troops, troops); a.troops -= m; troops -= m;
        this.emit({ type: 'clash', tile: aim, troops: m });
        if (troops <= 0) return;
      }
    }
    let atk = this.attacks.find(a => a.a === p.id && a.t === target);
    if (atk) { atk.troops += troops; atk.aim = aim; this.rebuildQueue(atk, border); return; }
    let near = border[0], nd = 1e9; const [ax, ay] = this.xy(aim);
    for (const i of border) { const [x, y] = this.xy(i); const d = (x - ax) ** 2 + (y - ay) ** 2; if (d < nd) { nd = d; near = i; } }
    atk = { id: this.nextId++, a: p.id, t: target, troops, aim, heap: null, loot: 0, last: near };
    this.rebuildQueue(atk, border);
    this.attacks.push(atk);
  }

  rebuildQueue(atk, border) {
    const [ax, ay] = this.xy(atk.aim);
    atk.heap = new Heap();
    for (const i of border) { const [x, y] = this.xy(i); atk.heap.push(Math.sqrt((x - ax) ** 2 + (y - ay) ** 2) + this.r() * 12, i); }
  }

  launchBoat(p, tile, troops) {
    const o = this.owner, W = this.W, N = this.N, ter = this.world.terrain, pid = p.id;
    const [tx, ty] = this.xy(tile);
    // water tiles touching our land come for free from the shared border pass (<=20 ticks old)
    let coast = this.borders().coast[pid] || [];
    // own stamp buffer (no per-call fill): visited <=> stamp[j] === gen
    if (!this._bfsStamp || this._bfsStamp.length !== N) { this._bfsPrev = new Int32Array(N); this._bfsStamp = new Uint32Array(N); this._bfsGen = 0; this._bfsQ = new Int32Array(N); }
    const prev = this._bfsPrev, stamp = this._bfsStamp, Q = this._bfsQ; const gen = ++this._bfsGen;
    let qn = 0, best = -1, bd = 1e9;
    for (let k = 0; k < coast.length; k++) {
      const j = coast[k]; if (ter[j] || stamp[j] === gen) continue;
      const x = j % W; // still next to land we own?
      if (!((x > 0 && o[j - 1] === pid) || (x < W - 1 && o[j + 1] === pid) || (j >= W && o[j - W] === pid) || (j < N - W && o[j + W] === pid))) continue;
      stamp[j] = gen; prev[j] = -1; Q[qn++] = j;
      const y = (j / W) | 0, d = (x - tx) ** 2 + (y - ty) ** 2; if (d < bd) { bd = d; best = j; }
    }
    if (best < 0 && this.bidx.tick !== this.tick) { this.bidx = null; return this.launchBoat(p, tile, troops); } // index was stale: rebuild once and retry
    if (best < 0) { this.emit({ type: 'toast', pid: p.id, msg: 'You need a coastline to launch a naval invasion from.' }); return false; }
    // which seas can we sail, and what's the closest landing (<=30 tiles from the aim) on any of them?
    const sea = this.seaLabels(), mySeas = new Set();
    for (let k = 0; k < qn; k++) mySeas.add(sea[Q[k]]);
    const tgtOwner0 = o[tile], allyT0 = tgtOwner0 >= 0 && p.allies.includes(tgtOwner0);
    let minD = 1e9;
    if (tgtOwner0 !== pid && !allyT0) for (let y = Math.max(0, ty - 30); y <= Math.min(this.H - 1, ty + 30); y++) for (let x = Math.max(0, tx - 30); x <= Math.min(W - 1, tx + 30); x++) {
      const d = (x - tx) ** 2 + (y - ty) ** 2; if (d > 900 || d >= minD) continue;
      const j = y * W + x; if (!ter[j] || o[j] !== tgtOwner0) continue;
      if ((x > 0 && !ter[j - 1] && mySeas.has(sea[j - 1])) || (x < W - 1 && !ter[j + 1] && mySeas.has(sea[j + 1])) || (j >= W && !ter[j - W] && mySeas.has(sea[j - W])) || (j < N - W && !ter[j + W] && mySeas.has(sea[j + W]))) minD = d;
    }
    if (minD > 900) { this.emit({ type: 'toast', pid: p.id, msg: 'No sea route reaches that coast from your shores.' }); return false; }
    const stopD = Math.max(25, minD);
    const [bx0, by0] = this.xy(best);
    const fromPort = p.ports.some(f => { const [fx, fy] = this.xy(f); return (fx - bx0) ** 2 + (fy - by0) ** 2 <= 100; });
    const tgtOwner = o[tile], allyT = tgtOwner >= 0 && p.allies.includes(tgtOwner);
    let goal = -1, landing = -1, bestD = 1e9, bestGoal = -1, bestLand = -1;
    for (let h = 0; h < qn && goal < 0; h++) {
      const c = Q[h], x = c % W;
      for (let t = 0; t < 4; t++) {
        let j;
        if (t === 0) { if (x === 0) continue; j = c - 1; } else if (t === 1) { if (x === W - 1) continue; j = c + 1; }
        else if (t === 2) { if (c < W) continue; j = c - W; } else { if (c >= N - W) continue; j = c + W; }
        if (ter[j]) {
          const oj = o[j];
          if (oj !== pid && oj === tgtOwner && !allyT) { const jx = j % W, jy = (j / W) | 0; const d = (jx - tx) ** 2 + (jy - ty) ** 2; if (d <= stopD) { goal = c; landing = j; break; } if (d < bestD) { bestD = d; bestGoal = c; bestLand = j; } }
          continue;
        }
        if (stamp[j] === gen) continue;
        stamp[j] = gen; prev[j] = c; Q[qn++] = j;
      }
    }
    if (goal < 0 && bestD <= 900) { goal = bestGoal; landing = bestLand; }
    if (goal < 0) { this.emit({ type: 'toast', pid: p.id, msg: 'No sea route reaches that coast from your shores.' }); return false; }
    const path = []; for (let c = goal; c !== -1; c = prev[c]) path.push(c);
    path.reverse();
    p.troops -= troops;
    this.boats.push({ id: this.nextId++, owner: p.id, troops, path, pos: 0, landing, aim: tile, fast: fromPort });
    this.emit({ type: 'boat', pid: p.id, tile, troops });
    return true;
  }

  seaLabels() {
    if (this.seaId) return this.seaId;
    const N = this.N, W = this.W, ter = this.world.terrain, id = new Int32Array(N).fill(-1), q = new Int32Array(N);
    let next = 0;
    for (let s0 = 0; s0 < N; s0++) {
      if (ter[s0] || id[s0] >= 0) continue;
      let qn = 0; q[qn++] = s0; id[s0] = next;
      for (let h = 0; h < qn; h++) {
        const c = q[h], x = c % W;
        if (x > 0 && !ter[c - 1] && id[c - 1] < 0) { id[c - 1] = next; q[qn++] = c - 1; }
        if (x < W - 1 && !ter[c + 1] && id[c + 1] < 0) { id[c + 1] = next; q[qn++] = c + 1; }
        if (c >= W && !ter[c - W] && id[c - W] < 0) { id[c - W] = next; q[qn++] = c - W; }
        if (c < N - W && !ter[c + W] && id[c + W] < 0) { id[c + W] = next; q[qn++] = c + W; }
      }
      next++;
    }
    return (this.seaId = id);
  }


  // ---------------- science ----------------
  // science points per second: people, universities, research spending, techs
  sciRate(p) {
    if (!p.alive || !p.spawned) return 0;
    let r = 1.5 + Math.pow(Math.max(0, p.pop) / 1e6, 0.72) * 0.35 + p.cities * 0.35 + p.univ * 3 * (hasFlag(p, 'univ') ? 1.5 : 1);
    for (const [, b] of this.buildings) if (b.owner === p.id && b.focus === 'science') r += 1 + b.lvl * 0.4 * (1 + impV(b.imp?.university));
    r *= 0.55 + 0.45 * p.lv.research;
    r *= (1 + 0.15 * (p.ctier || 0)) * (p.proj?.elevator ? 1.3 : 1);
    r *= fxm(p, 'sci') * (p.doctrine === 'scholar' ? 1.3 : 1) * this.stabMul(p, 0.2, 0.5) * (0.6 + 0.4 * Math.min(2.5, Math.sqrt(this.prosp(p))));
    r = r * 0.22 + 1.2; // paced for a 20-30 minute match: the first draws come about every 30 seconds
    return r;
  }
  cmdDraw(p) {
    if (!p.alive || this.phase !== 'play' || p.offer) return;
    const cost = drawCost(p); if (p.sp < cost) return;
    const offer = rollOffer(p, 'all', this.year, () => this.r(), 3 + (p.extra > 0 ? 1 : 0));
    if (!offer.length) return;
    if (p.extra > 0) p.extra--;
    p.sp -= cost; p.offer = offer;
    this.emit({ type: 'offer', pid: p.id, field: 'all', offer, auto: !!(p.autoSci && !p.bot) });
  }
  cmdReroll(p) {
    const o = p.offer; if (!o) return;
    const cost = Math.round(drawCost(p) * 0.3); if (p.sp < cost) return;
    const offer = rollOffer(p, 'all', this.year, () => this.r(), o.length);
    if (!offer.length) return;
    p.sp -= cost; p.offer = offer; p.rerolls++;
    this.emit({ type: 'offer', pid: p.id, field: 'all', offer, reroll: true });
  }
  cmdPick(p, field, t) {
    const o = p.offer; if (!o || !o.includes(t)) return;
    p.offer = null;
    this.grantTech(p, t);
  }
  grantTech(p, t) {
    if (!TECHS[t] || (p.tech.includes(t) && !TECHS[t].repeat)) return;
    p.tech.push(t);
    this.addXp(p, 30 * TECHS[t].era);
    if (t === 'media') p.stability = Math.min(100, p.stability + 15);
    if (t === 'counter') p.stability = Math.min(100, p.stability + 10);
    if (t === 'station') p.stability = Math.min(100, p.stability + 15);
    if (t === 'lattice') p.stability = Math.min(100, p.stability + 20);
    this.emit({ type: 'tech', pid: p.id, t });
  }
  // legacy path kept for old clients: research a specific available discovery straight away at draw price
  cmdResearch(p, t) {
    const T0 = TECHS[t]; if (!T0 || !availableIn(p, T0.field, this.year).includes(t)) return;
    const cost = drawCost(p); if (p.sp < cost) return;
    p.sp -= cost; this.grantTech(p, t);
  }
  canResearch(p, t) { const T0 = TECHS[t]; return !!T0 && availableIn(p, T0.field, this.year).includes(t); }

  // ---------------- decrees ----------------
  decreeCost(p, d) {
    const D = DECREES[d];
    let c = D.cost * this.priceMult();
    if (p.doctrine === 'strongman') c *= 0.75;
    if (this.has(p, 'media')) c *= 0.75;
    if (this.has(p, 'lattice')) c *= 0.7;
    c *= fxm(p, 'decCost');
    if (d === 'nuke' && this.has(p, 'rocketry')) c *= 0.5;
    if (d === 'airstrike') c *= Math.max(0.7, 1.08 - 0.08 * p.lv.military) * (this.has(p, 'drones') ? 0.65 : 1) * fxm(p, 'airCost');
    // decrees also cost some seconds of income so they stay meaningful as the economy explodes
    if (!D.cost) return 0;
    return Math.round(Math.max(c, c * 0.5 + (p.baseInc || 0) * (D.secs || 0)));
  }
  decreeSp(p, d) { const D = DECREES[d]; return D?.sp ? Math.round(drawCost(p) * D.sp) : 0; }

  coupOdds(p, tgt) {
    const ratio = p.tiles / Math.max(1, tgt.tiles);
    return Math.max(0.1, Math.min(0.85, 0.25 + ratio * 0.08 + (70 - tgt.stability) / 150 + (this.has(p, 'deep') ? 0.2 : 0) + (this.has(p, 'satellites') ? 0.15 : 0) + fxs(p, 'coup') + (p.doctrine === 'spymaster' ? 0.1 : 0) + (tgt.infamy > 50 ? 0.1 : 0)) * Math.max(0.5, Math.min(1.15, 1.15 - 0.15 * tgt.lv.police)));
  }
  lossMult(p) { return fxm(p, 'loss') * (p.fx.fieldhosp > this.tick ? 0.6 : 1); }

  // seconds of science output, used by several decrees
  sciSecs(p, s) { return (p.spRate || this.sciRate(p)) * s; }

  cmdDecree(p, d, c) {
    const D = DECREES[d];
    if (!D || this.phase !== 'play' || !p.alive) return;
    if (D.tech && !this.has(p, D.tech)) return;
    if (D.proj && !p.proj?.[D.proj]) return;
    if (d === 'nuke' || d === 'gravlance' || d === 'genesis') return; // nukes fly from silos now (Arsenal); the lance and Genesis are gone
    if (d === 'missile' && !(p.missiles > 0)) return;
    if ((p.cd[d] || 0) > this.tick) return;
    if (this.truce() && (D.target === 'ally' || D.target === 'player' || (c.tile != null && this.owner[c.tile | 0] >= 0 && this.owner[c.tile | 0] !== p.id))) { this.truceBlock(p, 0); return; }
    const cost = this.decreeCost(p, d), spc = this.decreeSp(p, d);
    if (p.gold < cost || p.sp < spc) return;
    const tgt = this.players[c.target | 0];
    if (D.target === 'player' && (!tgt || !tgt.alive || tgt.id === p.id || p.allies.includes(tgt.id))) return;
    if (D.target === 'ally' && (!tgt || !p.allies.includes(tgt.id))) return;
    if (d === 'nuke' && (!this.isLand(c.tile | 0) || p.capital < 0)) return;
    if (d === 'invade') {
      const i = c.tile | 0;
      if (!this.isLand(i) || this.owner[i] === p.id || (this.owner[i] >= 0 && p.allies.includes(this.owner[i]))) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick a coast that is not yours or an ally\'s.' }); return; }
      const troops = Math.floor(p.troops * Math.max(0.05, Math.min(1, c.pct || 0.3)));
      if (troops < 10) { this.emit({ type: 'toast', pid: p.id, msg: 'Not enough reserves to embark.' }); return; }
      if (!this.launchBoat(p, i, troops)) return;
      p.gold -= cost; p.cd[d] = this.tick + D.cd;
      return;
    }
    if (d === 'appeal' && !this.appealValid(p, c.tile | 0)) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick Directorate land right next to your border.' }); return; }
    if (d === 'rebuild') { const b = this.buildings.get(c.tile | 0); if (!b || b.type !== 'city' || b.owner !== p.id || b.lvl >= TOWN_MAX) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick one of your cities below the top level.' }); return; } }
    if (d === 'orbital' && !this.isLand(c.tile | 0)) return;
    if ((d === 'airstrike' || d === 'gravlance') && (!this.isLand(c.tile | 0) || (this.owner[c.tile | 0] >= 0 && p.allies.includes(this.owner[c.tile | 0])))) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick land that is not an ally\'s.' }); return; }
    if (d === 'genesis' && !this.genesisValid(p, c.tile | 0)) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick open ocean within 12 tiles of your coast.' }); return; }
    if (d === 'shell' && !this.shellValid(p, c.tile | 0)) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick an enemy coast within 25 tiles of one of your Naval Bases.' }); return; }
    p.gold -= cost; p.sp -= spc; p.cd[d] = this.tick + D.cd;
    const ev = { type: 'decree', pid: p.id, d, target: tgt?.id ?? -1, ok: true, cost };
    switch (d) {
      case 'symposium': { const g = this.sciSecs(p, 25); p.sp += g; ev.sp = Math.round(g); break; }
      case 'appeal': {
        const i = c.tile | 0; let n = 0; const r = hasFlag(p, 'appeal2') ? 7 : 5;
        this.disc(i, r, j => { if (this.isLand(j) && this.owner[j] === -1 && !(this.rad[j] > this.tick)) { this.setOwner(j, p.id); n++; } });
        const b = this.buildings.get(i); ev.tile = i; ev.tiles = n; p.troops += n * 3; this.addXp(p, 10);
        if (b && b.type === 'city' && b.owner === p.id) ev.city = b.name;
        break;
      }
      case 'broadcast': p.fx.broadcast = this.tick + 200; p.stability = Math.min(100, p.stability + 4); break;
      case 'festival': p.fx.festival = this.tick + 300; p.stability = Math.min(100, p.stability + 6); break;
      case 'exchange': { const a = this.sciSecs(p, 20); p.sp += a; tgt.sp += a; ev.sp = Math.round(a); break; }
      case 'barrage': p.fx['barrage' + tgt.id] = this.tick + 150; this.markWar(p.id, tgt.id); break;
      case 'fieldhosp': p.fx.fieldhosp = this.tick + 200; break;
      case 'fortify': p.fx.fortify = this.tick + 200; break;
      case 'railpush': p.fx.railpush = this.tick + 150; break;
      case 'rebuild': { const b = this.buildings.get(c.tile | 0); b.lvl++; b.since = this.tick; this.buildingsDirty = true; ev.tile = c.tile | 0; ev.name = b.name; ev.lvl = b.lvl; break; }
      case 'eureka': p.extra.mil = 1; p.extra.soc = 1; break;
      case 'braindrain': { const a = Math.min(tgt.sp, this.sciSecs(tgt, hasFlag(p, 'netwar') ? 30 : 15)); tgt.sp -= a; p.sp += a; ev.sp = Math.round(a); break; }
      case 'recon': p.fx.recon = this.tick + 150; break;
      case 'coup': {
        const odds = this.coupOdds(p, tgt); ev.odds = odds;
        if (this.r() < odds && tgt.capital >= 0) {
          const [cx, cy] = this.xy(tgt.capital); let n = 0;
          for (let y = cy - 12; y <= cy + 12; y++) for (let x = cx - 12; x <= cx + 12; x++) {
            if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > 144) continue;
            const j = y * this.W + x; if (this.owner[j] === tgt.id) { this.setOwner(j, p.id); n++; }
          }
          const loot = Math.round(tgt.gold * 0.5); tgt.gold -= loot; p.gold += loot; p.earned += loot; p.looted += loot;
          const defect = Math.round(tgt.troops * 0.3); tgt.troops -= defect; p.troops += defect;
          tgt.stability = Math.max(0, tgt.stability - 25);
          ev.tiles = n; ev.loot = loot; this.addXp(p, 250);
          this.checkElim(tgt, p.id);
        } else { ev.ok = false; tgt.troops += 1500; tgt.stability = Math.min(100, tgt.stability + 10); }
        break;
      }
      case 'betray': {
        p.allies = p.allies.filter(a => a !== tgt.id); tgt.allies = tgt.allies.filter(a => a !== p.id);
        const loot = Math.round(tgt.gold * 0.1 + 1500 * this.priceMult()); tgt.gold = Math.max(0, tgt.gold - loot); p.gold += loot; p.earned += loot; ev.loot = loot;
        p.fx['backstab' + tgt.id] = this.tick + 200; this.addXp(p, 80); break;
      }
      case 'nuke': {
        p.nukes++;
        const fl = (this.has(p, 'rocketry') ? 16 : NUKE_FLIGHT) * (hasFlag(p, 'hyper') ? 0.5 : 1);
        const s = { id: this.nextId++, pid: p.id, from: p.capital, tile: c.tile | 0, at: this.tick + Math.round(fl), r: 10, icbm: this.has(p, 'rocketry') };
        ev.icbm = this.has(p, 'rocketry');
        this.strikes.push(s); ev.tile = s.tile; ev.from = s.from; ev.at = s.at;
        this.emit({ type: 'bomber', pid: p.id, from: s.from, tile: s.tile, start: this.tick, at: s.at, icbm: ev.icbm });
        break;
      }
      case 'shell': {
        const i = c.tile | 0, o = this.owner[i];
        ev.tile = i; ev.ok = false;
        const [x, y] = this.xy(i);
        const q = this.players[o]; let n = 0;
        for (let yy = y - 5; yy <= y + 5; yy++) for (let xx = x - 5; xx <= x + 5; xx++) {
          if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H || (xx - x) ** 2 + (yy - y) ** 2 > 25) continue;
          const j = yy * this.W + xx; if (this.owner[j] !== o || j === q.capital) continue;
          this.setOwner(j, p.id); n++;
        }
        const dead = Math.round(q.troops * Math.min(0.25, n / Math.max(1, q.tiles + n) * 3)); q.troops -= dead;
        ev.ok = true; ev.target = o; ev.tiles = n; ev.dead = dead;
        this.checkElim(q, p.id); this.addXp(p, 40);
        break;
      }
      case 'orbital': {
        ev.tile = c.tile | 0;
        this.detonate(p, ev.tile, 6, false);
        break;
      }
      case 'missile': {
        const i = c.tile | 0; if (!this.isLand(i)) break; const from = p.capital >= 0 ? p.capital : this.nearestOwn(p, i);
        p.missiles--;
        const s = { id: this.nextId++, pid: p.id, kind: 'air', missile: true, from, tile: i, at: this.tick + 12, r: 5, mult: 2.2 * fxm(p, 'airDmg') };
        this.strikes.push(s); ev.tile = i; ev.from = from; ev.at = s.at;
        this.emit({ type: 'airstrike', pid: p.id, from, tile: i, start: this.tick, at: s.at, r: s.r, missile: true });
        break;
      }
      case 'airstrike': {
        const i = c.tile | 0; const from = this.nearestOwn(p, i);
        const s = { id: this.nextId++, pid: p.id, kind: 'air', from, tile: i, at: this.tick + (hasFlag(p, 'hyper') ? 10 : this.has(p, 'jets') ? 15 : 20), r: (this.has(p, 'air') ? 4 : 3) + (this.has(p, 'drones') ? 1 : 0) + fxs(p, 'airR'), mult: fxm(p, 'airDmg') };
        this.strikes.push(s); ev.tile = i; ev.from = from; ev.at = s.at;
        this.emit({ type: 'airstrike', pid: p.id, from, tile: i, start: this.tick, at: s.at, r: s.r });
        break;
      }
      case 'gravlance': {
        ev.tile = c.tile | 0;
        this.detonate(p, ev.tile, 7, false, 'gravlance', 1.6);
        break;
      }
      case 'genesis': {
        ev.tile = c.tile | 0;
        this.terrain.raiseLand(ev.tile, 5, p.id);
        this.addXp(p, 100);
        break;
      }
    }
    this.emit(ev);
  }
  appealValid(p, i) {
    if (i < 0 || i >= this.N || !this.isLand(i) || this.owner[i] !== -1) return false;
    let near = false; this.disc(i, 3, j => { if (this.owner[j] === p.id) near = true; });
    return near;
  }

  shellValid(p, i) {
    if (i < 0 || i >= this.N) return false;
    const o = this.owner[i]; if (o < 0 || o === p.id || p.allies.includes(o) || !this.isCoastal(i, 4)) return false;
    const [x, y] = this.xy(i);
    return p.ports.some(f => { const [fx, fy] = this.xy(f); return (fx - x) ** 2 + (fy - y) ** 2 <= 625; });
  }
  nearestOwn(p, i) {
    if (p.capital >= 0) return p.capital;
    const [x, y] = this.xy(i); let best = i, bd = 1e18;
    for (let k = 0; k < this.N; k++) if (this.owner[k] === p.id) { const [kx, ky] = this.xy(k); const d = (kx - x) ** 2 + (ky - y) ** 2; if (d < bd) { bd = d; best = k; } }
    return best;
  }
  genesisValid(p, i) {
    if (i < 0 || i >= this.N || this.isLand(i) || this.world.terrain[i] !== T.OCEAN) return false;
    const [cx, cy] = this.xy(i);
    for (let y = cy - 12; y <= cy + 12; y++) for (let x = cx - 12; x <= cx + 12; x++) {
      if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > 144) continue;
      if (this.owner[y * this.W + x] === p.id) return true;
    }
    return false;
  }
  airstrikeHit(p, s) {
    const m = s.mult ?? 1;
    const i = s.tile, r = s.r; const [cx, cy] = this.xy(i); const hit = new Map(); const until = this.tick + 200;
    let wrecked = 0;
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      const j = y * this.W + x; if (!this.isLand(j)) continue;
      const o = this.owner[j];
      if (o === p.id || (o >= 0 && p.allies.includes(o))) continue;
      if (o >= 0) hit.set(o, (hit.get(o) || 0) + 1);
      this.scorched[j] = until; this.bombed[j] = until; this.changed.push(j);
      const b = this.buildings.get(j);
      if (b && b.type === 'city' && b.owner >= 0 && this.r() < 0.3 * Math.min(2, m) * (hasFlag(p, 'precision') ? 1.5 : 1)) wrecked += this.damageCity(b, 1);
    }
    let kills = 0; const near = (r + 6) ** 2;
    for (const [o, n] of hit) {
      const q = this.players[o]; if (!q.alive) continue;
      const dead = Math.round((q.troops * Math.min(0.08, n / Math.max(1, q.tiles + n) * 1.5) + n * 4) * m); this.markWar(p.id, o);
      const d2 = Math.min(q.troops, dead); q.troops -= d2; kills += d2; this.casualty(q, d2);
      q.stability = Math.max(0, q.stability - 2); q.lostRecent = (q.lostRecent || 0) + d2;
      // front-line troops of that owner near the impact
      for (const f of this.fronts.values()) {
        if (f.a !== o && f.b !== o) continue;
        const side = f.a === o ? f.bA : f.bB; let close = false;
        for (let k = 0; k < Math.min(side.length, 24) && !close; k++) { const [x, y] = this.xy(side[(k * 7919) % side.length]); close = (x - cx) ** 2 + (y - cy) ** 2 <= near; }
        if (!close && f.last >= 0) { const [x, y] = this.xy(f.last); close = (x - cx) ** 2 + (y - cy) ** 2 <= near; }
        if (!close) continue;
        if (f.a === o) { const k2 = f.ta * 0.12 * m; f.ta -= k2; kills += k2; } else { const k2 = f.tb * 0.12 * m; f.tb -= k2; kills += k2; }
      }
      this.checkElim(q, p.id);
    }
    const res = this.terrain.blast(i, r, 0.25 * m, 'airstrike') || {};
    this.addXp(p, 10);
    this.emit({ type: 'airstrikeHit', pid: p.id, tile: i, r, kills: Math.round(kills), wrecked, sank: !!res.sank, victims: [...hit.keys()], damaged: m < 1 });
  }
  detonate(p, i, r, fallout = true, kind = fallout ? 'nuke' : 'orbital', power = fallout ? 1 : 0.6) {
    this.terrain.blast(i, r, power, kind);
    let soot = fallout ? 0.06 : kind === 'gravlance' ? 0.015 : 0.03;
    const [cx, cy] = this.xy(i); const hit = new Map();
    const until = this.tick + 600; const razed = [];
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      const j = y * this.W + x; if (!this.isLand(j)) continue;
      const o = this.owner[j];
      if (o >= 0) hit.set(o, (hit.get(o) || 0) + 1);
      if (fallout) this.rad[j] = until;
      const b = this.buildings.get(j);
      if (b) { razed.push(b.name || b.type); if (b.type === 'city') soot += (fallout ? 0.006 : 0.003) * (b.lvl || 1); if (b.owner >= 0) this.removeBuilding(j); else { this.buildings.delete(j); this.buildingsDirty = true; } }
      if (o >= 0) this.setOwner(j, -1); else this.changed.push(j);
    }
    let casualties = 0;
    for (const [o, n] of hit) {
      const q = this.players[o];
      const dead = Math.round(q.troops * Math.min(0.6, n / Math.max(1, q.tiles + n) * 2.5));
      q.troops -= dead; casualties += dead; q.stability = Math.max(0, q.stability - 20); this.casualty(q, dead);
      if (q.robots > 0) {
        const fried = Math.min(q.troops, q.robots * (fallout ? 0.35 : kind === 'gravlance' ? 0.2 : 0.12) * (this.has(q, 'asimov') ? 0.3 : 1));
        q.troops -= fried; q.robots -= fried; q.armyPrev -= fried; casualties += fried;
        if (fried >= 50) this.emit({ type: 'emp', pid: q.id, by: p.id, tile: i, lost: Math.round(fried) });
      }
      this.markWar(p.id, o);
      if (o !== p.id) this.checkElim(q, p.id);
    }
    this.addSoot(Math.min(0.18, soot));
    this.emit({ type: kind, pid: p.id, tile: i, r, razed, casualties, victims: [...hit.keys()] });
  }

  fireDoomsday() {
    const d = this.doomsday; this.doomsday = null;
    const p = this.players[d.pid];
    if (!p.alive) return;
    let stolen = 0;
    for (const q of this.players) {
      if (!q.alive || q.id === p.id || p.allies.includes(q.id)) continue;
      q.troops = Math.round(q.troops * 0.4);
      const g = Math.round(q.gold * 0.5); q.gold -= g; stolen += g;
      if (q.capital >= 0) this.detonate(p, q.capital, 9);
    }
    p.gold += stolen; p.earned += stolen; p.looted += stolen;
    this.addSoot(0.5);
    this.emit({ type: 'doomsday', pid: p.id, gold: stolen });
  }

  // ---- bribing a town's governor: a covert operation that takes time and can be caught ----
  townPrice(p, i) {
    const b = this.buildings.get(i); if (!b || b.type !== 'city') return null;
    const o = b.owner; if (o < 0 || o === p.id) return null;
    const q = this.players[o];
    let price = ((3000 + townIncome(b.lvl) * 60) * this.priceMult() + (q.baseInc || 0) * 25) * (0.5 + q.stability / 100);
    if (b.capital) price *= 3;
    if (p.doctrine === 'spymaster') price *= 0.7;
    if (this.has(p, 'spies')) price *= 0.7;
    let secs = 14 + b.lvl * 1.5 + (b.capital ? 10 : 0);
    if (this.has(p, 'spies')) secs *= 0.7;
    let risk = 0.012 + (q.stability / 100) * 0.02; // per second
    if (this.has(q, 'counter')) risk *= 3;
    if (p.doctrine === 'spymaster') risk *= 0.6;
    if (this.has(p, 'deep')) risk *= 0.5;
    if (this.has(p, 'satellites')) risk *= 0.5;
    const caught = 1 - Math.pow(1 - Math.min(0.9, risk), secs);
    return { price: Math.round(price), ticks: Math.round(secs * 10), risk, caught, owner: o, name: b.name, lvl: b.lvl, capital: !!b.capital };
  }
  cmdBuyTown(p, i) {
    if (this.phase !== 'play' || !p.alive) return;
    const info = this.townPrice(p, i); if (!info) return;
    if (p.allies.includes(info.owner)) return;
    if (this.ops.some(o => o.pid === p.id && o.tile === i)) return;
    if (this.ops.filter(o => o.pid === p.id).length >= 3) { this.emit({ type: 'toast', pid: p.id, msg: 'Your agents are stretched thin: at most 3 operations at once.' }); return; }
    if (p.gold < info.price) return;
    p.gold -= info.price; p.bribes++;
    this.ops.push({ pid: p.id, tile: i, target: info.owner, start: this.tick, end: this.tick + info.ticks, risk: info.risk, price: info.price, name: info.name });
    this.emit({ type: 'opStart', pid: p.id, tile: i, name: info.name, target: info.owner, ticks: info.ticks });
  }
  stepOps() {
    this.ops = this.ops.filter(op => {
      const p = this.players[op.pid], b = this.buildings.get(op.tile);
      if (!p.alive || !b || b.owner !== op.target) { this.emit({ type: 'opFail', pid: op.pid, tile: op.tile, name: op.name, why: 'gone' }); return false; }
      const q = this.players[op.target];
      if (this.tick % 10 === 0 && this.r() < op.risk) {
        q.troops += 1000; q.stability = Math.min(100, q.stability + 5);
        this.emit({ type: 'opFail', pid: op.pid, tile: op.tile, name: op.name, why: 'caught', target: op.target });
        return false;
      }
      if (this.tick >= op.end) {
        // the governor flips: the town and its district switch sides with their garrison
        const [cx, cy] = this.xy(op.tile); let n = 0; const r = 6 + b.lvl;
        for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
          const j = y * this.W + x; if (this.owner[j] === op.target) { this.setOwner(j, p.id); n++; }
        }
        const garrison = Math.round(q.troops * Math.min(0.3, n / Math.max(1, q.tiles + n)) + b.lvl * 300);
        q.troops = Math.max(0, q.troops - garrison); p.troops += garrison;
        q.stability = Math.max(0, q.stability - 8);
        this.addXp(p, 120);
        this.emit({ type: 'opWin', pid: p.id, tile: op.tile, name: op.name, target: op.target, tiles: n, troops: garrison });
        this.checkElim(q, p.id);
        return false;
      }
      return true;
    });
  }

  cmdAlly(p, t) {
    const q = this.players[t]; if (!q || !q.alive || q.id === p.id || p.allies.includes(t)) return;
    if (p.allyReq.includes(q.id)) return this.makeAlly(p, q); // they already asked us
    if (q.bot) {
      const key = this.frontKey(p.id, q.id), cd = this.allyCd.get(key) || 0;
      const { odds, reasons } = allyOdds(p, q, this.allyCtx(p, q));
      if (cd > this.tick) { this.emit({ type: 'allyReply', pid: p.id, from: q.id, ok: false, odds, reasons: [`− asked too recently: wait ${Math.ceil((cd - this.tick) / 10)}s`, ...reasons], wait: Math.ceil((cd - this.tick) / 10) }); return; }
      const ok = this.r() < odds;
      this.emit({ type: 'allyReply', pid: p.id, from: q.id, ok, odds, reasons });
      if (ok) this.makeAlly(p, q); else this.allyCd.set(key, this.tick + 200);
      return;
    }
    if (q.allyReq.includes(p.id)) return;
    if (p.allyReq.includes(q.id)) return this.makeAlly(p, q);
    q.allyReq.push(p.id);
    this.emit({ type: 'allyReq', pid: q.id, from: p.id });
  }
  cmdAllyAccept(p, t) {
    const q = this.players[t]; if (!q || !p.allyReq.includes(t)) return;
    p.allyReq = p.allyReq.filter(x => x !== t);
    this.makeAlly(p, q);
  }
  makeAlly(p, q) {
    p.allies.push(q.id); q.allies.push(p.id);
    p.allyReq = p.allyReq.filter(x => x !== q.id); q.allyReq = q.allyReq.filter(x => x !== p.id);
    p.allySince = p.allySince || {}; q.allySince = q.allySince || {}; p.allySince[q.id] = q.allySince[p.id] = this.tick;
    { const f = this.fronts.get(this.frontKey(p.id, q.id)); if (f) { const A = this.players[f.a], B = this.players[f.b]; A.troops += f.ta; B.troops += f.tb; f.ta = f.tb = 0; } }
    this.warT[this.frontKey(p.id, q.id)] = -100000;
    this.attacks = this.attacks.filter(a => { if ((a.a === p.id && a.t === q.id) || (a.a === q.id && a.t === p.id)) { this.players[a.a].troops += a.troops; return false; } return true; });
    this.emit({ type: 'ally', a: p.id, b: q.id });
  }

  checkElim(p, by) { if (p.alive && p.spawned && p.tiles <= 0) this.eliminate(p, by); }
  eliminate(p, by) {
    if (!p.alive) return;
    p.alive = false;
    const k = by >= 0 ? this.players[by] : null;
    const loot = Math.round(p.gold);
    if (p.tiles > 0) for (let i = 0; i < this.N; i++) if (this.owner[i] === p.id) this.setOwner(i, by >= 0 ? by : -1);
    for (const [i, b] of [...this.buildings]) if (b.owner === p.id) this.transferBuilding(i, b, -1);
    this.attacks = this.attacks.filter(a => a.a !== p.id);
    this.boats = this.boats.filter(b => b.owner !== p.id);
    this.ops = this.ops.filter(o => o.pid !== p.id);
    for (const q of this.players) q.allies = q.allies.filter(a => a !== p.id);
    if (k) {
      k.kills++;
      this.addXp(k, 300 + p.peak * 0.2);
      this.spoils(k, 'elimination', p.gold + 5000 * this.econScale(k), p.troops * 0.5);
    }
    this.emit({ type: 'elim', pid: p.id, by, loot });
    p.troops = 0; p.gold = 0;
  }

  // ---------------- the Sovereign Directorate ----------------
  // It is a nation without diplomacy (id -1). Its land is taken on fronts like anyone else's, and every tile
  // also costs a garrison. Hollow at first, it later abandons stray pockets, digs into its largest landmass
  // (the heartland), and strikes the weakest rebels one by one. Rebels that cooperate (allies all pressing it)
  // keep it stretched; once the heartland is mostly lost the regime breaks for good.
  get regimeP() {
    if (!this._rp) this._rp = { id: -1, name: REGIME.name, color: REGIME.color, allies: [], allyReq: [], tech: this.regime.tech, fx: {}, cd: {}, xp: 0, level: 1, alive: true, regime: true, spawned: true,
      lv: { military: 1, health: 1, infra: 1, research: 1, police: 1 }, robots: 0, troops: 0, gold: 0, infamy: 0, stability: 50, capital: -1, tiles: 0,
      forts: [], fortLv: {}, aa: [], ports: [], cities: 0, combo: 0, comboTimer: 0, bestCombo: 0, captured: 0, earned: 0, looted: 0, pop: 0, frontCache: 0 };
    this._rp.tech = this.regime.tech; this._rp.alive = !this.regime.collapsed;
    return this._rp;
  }
  regimeMin() { return Math.max(0, this.tick - this.spawnTicks) / 600; }
  inHeart(i) { const R = this.regime; return !R.comp || R.comp[i] === R.heart; }
  // troops it costs to take one tile of Directorate land (terrain cost is applied by the caller)
  regimeDef(p, i) {
    const R = this.regime;
    // priced against what a typical rebel recruits per tick, so the pace holds as armies grow
    const m = this.regimeMin(), heart = R.phase >= 2 && this.inHeart(i);
    // and against how many movements are rising, so a crowded map doesn't overrun it faster
    let c = Math.max(2, R.gAvg || 0) * (0.05 + 0.04 * Math.min(8, m) + 0.015 * Math.max(0, Math.min(20, m) - 8)) * (heart ? 2 : 1) * Math.max(0.6, Math.min(4, (R.nReb || 13) / 13));
    const b = this.buildings.get(i);
    if (b && b.type === 'city' && b.owner < 0) c *= 1 + 0.15 * b.lvl * Math.min(2, 0.3 + R.str);
    if (R.comp && R.comp[i] !== R.heart) c *= R.comp[i] ? 0.35 : 0.6; // abandoned pockets barely resist
    if (R.broken) c *= 0.5; else c *= this.regimeConc();
    c /= fxm(p, 'expand') * fxm(p, 'regime');
    return c * (R.weakDef || 1);
  }
  // a shrinking Directorate concentrates its forces: denser garrisons, shorter lines
  regimeConc() { const sh = this.regimeTiles / Math.max(1, this.landTotal); return Math.max(1, Math.min(2.2, Math.sqrt(0.4 / Math.max(0.05, sh)))); }
  regimeDefMult(tile) {
    const R = this.regime;
    let d = (1 + 0.12 * R.str) * Math.sqrt(fxm(this.regimeP, 'def')) * (R.broken ? 1 : Math.sqrt(this.regimeConc()));
    if (!this.inHeart(tile)) d *= 0.5;
    if (this.bombed[tile] > this.tick) d *= 0.6;
    return d * (R.weakDef || 1);
  }
  regimeAtk() { return (0.8 + 0.25 * this.regime.str) * Math.sqrt(fxm(this.regimeP, 'atk')) * (this.regime.broken ? 0.5 : 1); }
  // the regime's punch on a front: its committed troops plus a thin garrison militia, weakened when the
  // rebel it hits has allies pressing the regime too (cooperation keeps it from concentrating)
  regimePower(q, committed, sample) {
    const rp = this.regimeP, R = this.regime;
    let pw = committed + rp.troops * 0.04;
    pw *= this.regimeAtk() * (R.weakAtk || 1);
    if (q && R.coal) pw /= 1 + 0.25 * Math.min(3, R.coal[q.id] || 0);
    if (sample >= 0 && !this.inHeart(sample)) pw *= 0.6;
    if (sample >= 0) pw *= this.terrainAttack(rp, q, sample);
    return pw;
  }
  stepRegime() {
    const R = this.regime, t = this.tick, rp = this.regimeP;
    if (t % 10) return;
    let held = 0; for (const p of this.players) if (p.alive) held += p.tiles;
    this.regimeTiles = Math.max(0, this.landTotal - held); rp.tiles = this.regimeTiles;
    const m = this.regimeMin(), share = this.regimeTiles / Math.max(1, this.landTotal);
    // quality of its troops: reforms over the match and with its own science
    R.str = (0.15 + 0.13 * Math.min(14, m)) * (1 + 0.012 * R.tech.length) * (R.broken ? 0.6 : 1);
    // the Directorate's laboratories keep pace with the century
    const want = Math.floor((this.year - START_YEAR) * YEAR_TICKS / PACE_TICKS / 1.6);
    if (R.tech.length < want) {
      const [k] = rollOffer(rp, 'all', this.year, () => this.r(), 1);
      if (k && !TECHS[k].repeat) { R.tech.push(k); this.emit({ type: 'regimeTech', t: k }); }
    }
    if (!R.collapsed && this.regimeTiles < this.landTotal * 0.02) { R.collapsed = true; R.plan = null; R.off = null; this.emit({ type: 'regimeCollapse' }); }
    if (R.collapsed || this.phase !== 'play') return;
    // phases: 1 hollow -> 2 consolidating (gives up stray pockets) -> 3 awake: it strikes back and divides
    // and conquers -> 4 broken: down to scraps, it only defends, like at the start (and can recover if it grows back)
    if (t % 100 === 0) { let n = 0; for (const [, b] of this.buildings) if (b.owner < 0 && b.type === 'city') n++; R.cities = n; }
    if (R.phase === 2 && !R.p2At) R.p2At = t;
    let newPhase = R.phase;
    if (R.phase === 1 && (m >= 4.5 || share < 0.6)) newPhase = 2;
    if (R.phase === 2 && (m >= 7 || t - (R.p2At || t) >= 1200)) newPhase = 3;
    if (R.phase === 3 && (share < 0.08 || (R.cities ?? 99) < 3)) newPhase = 4;
    if (R.phase === 4 && share > 0.16 && (R.cities ?? 0) >= 6) newPhase = 3;
    if (newPhase !== R.phase) {
      R.phase = newPhase; R.broken = newPhase === 4;
      if (R.broken) { R.plan = null; R.off = null; this.emit({ type: 'regimeBroken' }); } else this.emit({ type: 'regimePhase', phase: newPhase });
    }
    if (R.phase >= 2 && (!R.compAt || t >= R.compAt)) { R.compAt = t + 300; this.regimeComponents(); if (R.phase === 2) this.regimeCede(); }
    // recruits: grow with the rebels pressing it and the land it holds. Rebels that ally with each other along
    // its border split its attention; rebels that fight each other hand it the initiative.
    const bi = this.borders(); let adjGrow = 0, adjTiles = 0, nAdj = 0, coopGrow = 0, feudGrow = 0;
    R.coal = R.coal || {};
    for (const p of this.players) {
      if (!p.alive || !p.spawned) continue;
      const nl = bi.neut[p.id]; if (!nl || !nl.length) { R.coal[p.id] = 0; continue; }
      const g = this.growth(p); nAdj++; adjGrow += g; adjTiles += p.tiles;
      R.coal[p.id] = p.allies.filter(a => this.players[a]?.alive && (bi.neut[a] || []).length).length;
      if (R.coal[p.id]) coopGrow += g;
      if (this.enemiesOf(p).length) feudGrow += g;
    }
    const coop = adjGrow ? coopGrow / adjGrow : 0, feud = adjGrow ? feudGrow / adjGrow : 0;
    R.coop = coop; R.feud = feud;
    let ramp, shareF;
    if (R.phase <= 2) { ramp = m < 4 ? 0.1 + 0.04 * m : Math.min(0.6, 0.26 + 0.08 * (m - 4)); shareF = Math.min(1.4, share / 0.45); }
    else { ramp = Math.min(1.35, 1 + 0.035 * (m - 7)); shareF = Math.max(0.55, Math.min(1.7, share / 0.3)); }
    R.gAvg = nAdj ? adjGrow / nAdj : 0; R.nReb = this.players.filter(p => p.alive && p.spawned).length;
    R.gen = (R.weakAtk || 1) * adjGrow * ramp * shareF * (R.phase === 3 ? 1.6 : 0.6) * (R.phase === 3 ? (1 - 0.3 * coop) * (1 + 0.35 * feud) : 1) * (R.broken ? 0.2 : 1);
    rp.troops += R.gen * 10;
    this.regimeAllocate(bi, m);
    if (R.broken || R.phase < 3) return;
    // offensives: planned in the open (rebels get a warning), then launched on a front
    if (!R.nextOp) R.nextOp = t + 300;
    if (!R.plan && !R.off && t >= R.nextOp) this.planRegimeOp(bi);
    if (R.plan && t >= R.plan.at) this.launchRegimeOp();
    if (R.off && (t >= R.off.until || !this.players[R.off.pid]?.alive)) { this.emit({ type: 'regimeOpEnd', pid: R.off.pid, tile: R.off.aim }); R.off = null; R.nextOp = t + 200 + ((this.r() * 200) | 0); }
    if (R.off && (this.has(rp, 'jets') || this.has(rp, 'air')) && t % 120 === 0) {
      const f = this.fronts.get(this.frontKey(-1, R.off.pid)); const list = f?.bB || [];
      if (list.length) { const tile = list[(this.r() * list.length) | 0]; const s = { id: this.nextId++, pid: -1, kind: 'air', from: tile, tile, at: t + 20, r: 3 + fxs(rp, 'airR'), mult: fxm(rp, 'airDmg') }; this.strikes.push(s); this.emit({ type: 'airstrike', pid: -1, from: -1, tile, start: t, at: s.at, r: s.r }); }
    }
  }
  // connected pieces of Directorate land; the largest is the heartland
  regimeComponents() {
    const R = this.regime, N = this.N, W = this.W, o = this.owner, ter = this.world.terrain;
    const comp = R.comp && R.comp.length === N ? R.comp.fill(0) : (R.comp = new Int32Array(N));
    const q = this._cq || (this._cq = new Int32Array(N)); const sizes = [0];
    let id = 0;
    for (let i = 0; i < N; i++) {
      if (o[i] !== -1 || !ter[i] || comp[i]) continue;
      id++; let h = 0, tl = 0; q[tl++] = i; comp[i] = id;
      while (h < tl) {
        const j = q[h++], x = j % W;
        if (x > 0 && !comp[j - 1] && o[j - 1] === -1 && ter[j - 1]) { comp[j - 1] = id; q[tl++] = j - 1; }
        if (x < W - 1 && !comp[j + 1] && o[j + 1] === -1 && ter[j + 1]) { comp[j + 1] = id; q[tl++] = j + 1; }
        if (j >= W && !comp[j - W] && o[j - W] === -1 && ter[j - W]) { comp[j - W] = id; q[tl++] = j - W; }
        if (j < N - W && !comp[j + W] && o[j + W] === -1 && ter[j + W]) { comp[j + W] = id; q[tl++] = j + W; }
      }
      sizes.push(tl);
    }
    let heart = 0; for (let k = 1; k < sizes.length; k++) if (!heart || sizes[k] > sizes[heart]) heart = k;
    R.heart = heart; R.sizes = sizes; R.heartSize = sizes[heart] || 0;
  }
  // give up small pockets: their land goes to whichever rebel borders it (spreading out from the border)
  regimeCede() {
    const R = this.regime; if (!R.comp) return;
    const limit = Math.max(600, this.regimeTiles * 0.02), N = this.N, W = this.W, o = this.owner, comp = R.comp;
    let pick = 0;
    for (let k = 1; k < R.sizes.length; k++) if (k !== R.heart && R.sizes[k] < limit && (!pick || R.sizes[k] > R.sizes[pick])) pick = k;
    if (!pick) return;
    const q = [], got = new Map();
    for (let i = 0; i < N; i++) {
      if (comp[i] !== pick) continue;
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && o[j] >= 0) { q.push(i, o[j]); break; }
    }
    if (!q.length) { R.sizes[pick] = limit; return; } // an island nobody borders: left undefended
    for (let h = 0; h < q.length; h += 2) {
      const i = q[h], w = q[h + 1]; if (o[i] !== -1 || comp[i] !== pick) continue;
      const pw = this.players[w]; if (!pw?.alive) continue;
      this.setOwner(i, w); comp[i] = 0; got.set(w, (got.get(w) || 0) + 1);
      const x = i % W;
      for (const j of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < N && comp[j] === pick && o[j] === -1) q.push(j, w);
    }
    for (const [w, n] of got) this.emit({ type: 'regimeCede', pid: w, tiles: n, tile: this.players[w].capital });
    R.sizes[pick] = 0;
  }
  // where the regime's reserves go: a token garrison early, then real defense of the heartland,
  // and a big push against the target of an offensive
  regimeAllocate(bi, m) {
    const R = this.regime, rp = this.regimeP;
    const ratio = R.broken ? 0.15 : R.phase <= 1 ? 0.1 : R.phase === 2 ? 0.45 : 1.15;
    const wants = [];
    for (const f of this.fronts.values()) {
      if (f.a !== -1) continue;
      const q = this.players[f.b]; if (!q?.alive) continue;
      let heart = 1;
      if (R.comp && f.bA.length) { let n = 0; for (let k = 0; k < 8; k++) if (this.inHeart(f.bA[(k * 7919) % f.bA.length])) n++; heart = n / 8; }
      let want = f.tb * ratio * (0.25 + 0.75 * heart);
      if (R.off && R.off.pid === q.id) want = Math.max(want, (q.troops * 0.5 + f.tb) * (1.1 + 0.03 * m), f.ta + rp.troops * 0.5);
      wants.push([f, want]);
    }
    for (const [f, want] of wants) {
      if (f.ta < want) { const add = Math.min(rp.troops, want - f.ta); f.ta += add; rp.troops -= add; }
      else if (f.ta > want * 1.6 + 20) { const back = (f.ta - want) * 0.5; f.ta -= back; rp.troops += back; }
    }
  }
  planRegimeOp(bi) {
    const R = this.regime;
    R.nextOp = this.tick + 300;
    // divide and conquer: the weakest rebel on the heartland, especially one with no allies fighting the regime too
    let best = null, bs = 1e18;
    for (const p of this.players) {
      if (!p.alive || !p.spawned || p.tiles < 60) continue;
      const nl = bi.neut[p.id]; if (!nl || !nl.length) continue;
      let heart = 0; for (let k = 0; k < Math.min(12, nl.length); k++) if (this.inHeart(nl[(k * 7919) % nl.length])) heart++;
      if (!heart) continue;
      const army = p.troops + (p.frontCache || 0);
      const sc = army * (1 + 0.7 * (R.coal?.[p.id] || 0)) * (p.bot ? 1 : 0.85) / (0.5 + heart / 12) * (0.8 + this.r() * 0.4);
      if (sc < bs) { bs = sc; best = p; }
    }
    if (!best) return;
    const nl = bi.neut[best.id], nb = [];
    for (let k = 0; k < 20; k++) {
      const n = nl[(this.r() * nl.length) | 0]; if (this.owner[n] !== -1) continue;
      this.neighbors(n, nb); const aim = nb.find(j => this.owner[j] === best.id);
      if (aim === undefined) continue;
      const heavy = R.str > 3.2 && this.has(this.regimeP, 'nuke') && this.r() < 0.1 && R.strikes < 4;
      R.plan = { pid: best.id, tile: aim, at: this.tick + (heavy ? 200 : 150), nuke: heavy };
      this.emit({ type: 'regimePlan', pid: best.id, tile: aim, at: R.plan.at, nuke: heavy, str: +R.str.toFixed(2) });
      return;
    }
  }
  launchRegimeOp() {
    const R = this.regime, plan = R.plan; R.plan = null;
    const p = this.players[plan.pid]; if (!p || !p.alive) return;
    let aim = plan.tile;
    if (this.owner[aim] !== p.id) { const j = this.randomTileOf(p); if (j < 0) return; aim = j; }
    if (plan.nuke) {
      R.strikes++;
      const s = { id: this.nextId++, pid: -1, from: aim, tile: aim, at: this.tick + 30, r: 8, icbm: true };
      this.strikes.push(s);
      this.emit({ type: 'bomber', pid: -1, from: -1, tile: aim, start: this.tick, at: s.at, icbm: true });
      R.nextOp = this.tick + 900; return;
    }
    const f = this.getFront(-1, p.id, true); f.refresh = 0;
    R.off = { pid: p.id, aim, until: this.tick + 700, id: this.nextId++ };
    this.regimeAllocate(this.borders(), this.regimeMin());
    this.emit({ type: 'regimeOp', pid: p.id, tile: aim, troops: Math.round(f.ta) });
  }

  // ---------------- tick ----------------
  step() {
    this.tick++;
    if (this.phase === 'spawn') {
      if (this.tick >= this.spawnTicks) {
        for (const p of this.players) if (!p.spawned) this.randomSpawn(p);
        this.phase = 'play';
        for (const p of this.players) if (p.origin) this.applyOrigin(p);
        this.emit({ type: 'start' });
      }
      return;
    }
    if (this.phase === 'over') return;
    const t = this.tick;
    this.stepBorders();
    // the world economy inflates through the match: big numbers, steadily
    this.gdp = Math.min(1e5, Math.exp(Math.max(0, t - this.spawnTicks) / 10 / 110));
    this.year = START_YEAR + Math.max(0, t - this.spawnTicks) / YEAR_TICKS;
    const townInc = new Float64Array(this.players.length);
    const townPop = this.townPop = new Float64Array(this.players.length);
    for (const [, b] of this.buildings) {
      if (b.type !== 'city') continue;
      const bo = b.owner >= 0 ? this.players[b.owner] : null;
      const m = b.imp || {};
      // cities grow with their people: ~3.5%/yr in a stable, prosperous nation, faster with plazas, culture and arcologies
      if (t % 10 === 3 && (bo ? this.winterFor(bo) <= 0.5 : this.winter <= 0.5)) {
        let g = 0.035 * (1 + 0.1 * impV(m.plaza) + 0.4 * impV(m.arcology) + (b.focus === 'culture' ? 0.3 : 0));
        if (b.capital && b.ctier) g *= 1 + 0.15 * b.ctier;
        if (bo) g *= (this.has(bo, 'oil') ? 2 : 1) * (this.has(bo, 'nanoforge') ? 2 : 1) * fxm(bo, 'town') * (0.4 + bo.stability / 100) * Math.min(1.6, 0.7 + 0.3 * this.prosp(bo));
        else g *= 0.25;
        b.pop *= 1 + g / (PACE_TICKS / 10);
        if (t % 300 === 3) this.buildingsDirty = true; // refresh city populations on screen now and then
        const L = cityLevel(b);
        if (L !== b.lvl) { const up = L > b.lvl; b.lvl = L; this.buildingsDirty = true; if (up && b.owner >= 0) this.emit({ type: 'townUp', pid: b.owner, lvl: b.lvl, name: b.name }); }
      }
      if (b.owner >= 0) {
        b.inc = townIncome(b.lvl) * (b.capital && b.ctier ? 1 + 0.8 * b.ctier : 1) * (1 + 0.2 * impV(m.industry) + 0.12 * impV(m.finance) + 0.08 * impV(m.rail) + 0.25 * impV(m.spaceport)) * (b.focus === 'commerce' ? 1.4 : 1);
        townInc[b.owner] += b.inc; townPop[b.owner] += 120000 * Math.pow(1.45, b.lvl) * (1 + 0.3 * impV(m.arcology));
      }
      else b.stash = (b.stash || 0) + townIncome(b.lvl) * 0.05 * MONEY * this.gdp;
    }
    for (const p of this.players) {
      if (!p.alive) continue;
      if (t % 10 === p.id % 10) { p.frontCache = this.frontTroops(p); p.mobCache = p.pop > 0 ? Math.min(1, Math.max(0, p.troops + p.frontCache - p.robots - STANDING) * SOLDIERS / p.pop) : 0; this.stepPopulation(p, townPop[p.id] || 0); this.stepRobots(p); }
      if (t % 10 === (p.id + 5) % 10) p.spRate = this.sciRate(p);
      if (this.phase === 'play') { const ds = (p.spRate || 0) / 10; p.sp += ds; p.spEarned += ds; }
      const gH = this.growth(p);
      const basePts = 1 + p.pop / POP_UNIT * 0.3 + (townInc[p.id] || 0) * (1 + p.banks * 0.15) + p.banks * 40 + p.ports.length * (this.has(p, 'merchant') ? 240 : 60);
      const gR = p.robots > 0 || p.tech.length > 2 ? this.robotGrowth(p, basePts) : 0;
      p.troops += gH + gR; p.robots += gR; p.armyGain += gH + gR;
      // automation: robots raise output per worker, and robot-run industry earns without people
      // (that part shrugs off famine and nuclear winter)
      let robo = 0;
      if (p.auto > 0) {
        const rm = (1 + 1.5 * p.replic) * (this.has(p, 'singularity') ? 2 : 1);
        robo = p.auto * (p.pop / POP_UNIT * 0.3 * 1.2 + (p.tiles * 0.4 + p.cities * 30) * rm);
        robo /= Math.max(0.4, (1 - 0.35 * this.winterFor(p)) * (1 - 0.25 * (p.famine || 0)));
      }
      const inc = (basePts + robo) * this.incomeMult(p) * MONEY * this.gdp;
      // interest compounds the treasury but is capped relative to the real economy
      const interest = Math.min(p.gold * this.interestRate(p), inc * 2.5);
      // taxes: the economy (people x prosperity) times the tax rate. Expenses: the ministries and the construction fund.
      if (t % 10 === (p.id + 7) % 10) this.stepProsperity(p);
      const gross = inc * this.prosp(p) * (p.tax ?? 0.3) * 4.33; p.gross = gross;
      this.stepBudget(p, gross);
      const toBuild = gross * (p.autoBuild || 0);
      p.buildFund = (p.buildFund || 0) + toBuild / 10;
      const net = gross * (1 - p.spend - (p.autoBuild || 0));
      p.baseInc = net; p.buildFlow = toBuild;
      p.incomeCache = net + interest;
      if (t % 10 === (p.id + 2) % 10) { this.stepAutoBuild(p); this.stepAutomation(p); }
      p.gold += p.incomeCache / 10; p.earned += p.incomeCache / 10;
      if (p.gold > p.peakGold) p.peakGold = p.gold;
      const base = (this.has(p, 'media') ? 80 : 70) + 5 * (p.lv.police - 1) - (this.has(p, 'printer') ? 8 : 0) + (this.has(p, 'lattice') ? 20 : 0) + (this.has(p, 'asimov') ? 10 : 0) - p.unrest + fxs(p, 'stab') + (p.plazaStab || 0) + (p.cultureStab || 0) + Math.min(6, (p.hosp || 0)) + 3 * (p.ctier || 0);
      // taxes: 30% is the break-even. Lower taxes lift stability a little; higher ones drain it, and steeply past 50%.
      const tx = p.tax ?? 0.3, over = Math.max(0, tx - 0.3), taxDrift = tx <= 0.3 ? (0.3 - tx) * 3 : -(over * 1.2 + over * over * 8);
      p.stability += (base - p.stability) * 0.002 + taxDrift / 10 - Math.min(2, (p.lostRecent || 0) * 0.004) - (p.famine || 0) * 0.015;
      // a collapsing state bleeds deserters
      if (p.stability < 20 && p.troops > 100) p.troops *= 1 - 0.0005 * (20 - p.stability) / 20;
      p.stability = Math.max(0, Math.min(100, p.stability)); p.lostRecent = 0;
      if (p.combo > 0 && --p.comboTimer <= 0) { if (p.combo >= 25) this.emit({ type: 'comboEnd', pid: p.id, combo: p.combo }); p.combo = 0; }
      if (p.capital < 0 && p.tiles > 0) this.relocateCapital(p);
      if (p.stability < 25 && !this.has(p, 'lattice') && this.r() < (25 - p.stability) / 25 * 0.004 / (0.5 + 0.5 * p.lv.police) * (hasFlag(p, 'federal') ? 0.5 : 1) && p.tiles > 60) this.uprising(p);
    }
    this.stepAttacks();
    if (this.phase === 'play') this.stepRegime();
    if (t % 2 === 0) this.stepFronts();
    this.stepBoats();
    this.stepOps();
    if (this.phase === 'play') this.stepWorld();
    this.strikes = this.strikes.filter(s => {
      const p = s.pid < 0 ? this.regimeP : this.players[s.pid];
      if (s.kind !== 'air' && !s.abmDone && t >= (s.abmAt ?? s.at - 10)) { s.abmDone = true; if (this.abmIntercept(p, s)) return false; }
      if (!s.aaDone && t >= s.at - (s.kind === 'air' ? 4 : 8)) {
        s.aaDone = true;
        const res = s.missile && this.r() < 0.67 ? 0 : this.aaIntercept(p, s, s.kind === 'air' ? 'airstrike' : s.icbm ? 'icbm' : 'nuke');
        if (res === 2) return false; // shot down
        if (res === 1) s.mult = (s.mult ?? 1) * 0.3;
      }
      if (t >= s.at) { if (s.kind === 'air') this.airstrikeHit(p, s); else this.detonate(p, s.tile, s.r); return false; }
      return true;
    });
    if (this.doomsday) {
      const d = this.doomsday; const p = this.players[d.pid];
      if (!p.alive || this.owner[d.tile] !== d.pid) { this.doomsday = null; this.emit({ type: 'doomStop', pid: d.pid }); }
      else if (t >= d.at) this.fireDoomsday();
    }
    if (this.phase === 'play') { this.weather.step(); this.terrain.step(); this.stepWinter(); }
    if (t % 3 === 0) this.stepBots();
    if (t % 10 === 0) this.checkVictory();
  }

  // Nuclear winter: soot lofts over ~20s, then sunlight stays dimmed for minutes. Big wars linger ~7 min.
  stepWinter() {
    if (this.soot > 0) { const d = this.soot > 0.002 ? this.soot * 0.012 : this.soot; this.soot -= d; this.winter = Math.min(1, this.winter + d); }
    if (this.winter > 0) this.winter = Math.max(0, this.winter - (0.0001 + this.winter * 0.0004));
    if (this.tick % 10) return;
    for (const p of this.players) {
      if (!p.alive) continue;
      const w = this.winterFor(p);
      p.famine = Math.max(0, (w - 0.3) / 0.7) * (hasFlag(p, 'agri') ? 0.7 : 1) * (hasFlag(p, 'vertical') ? 0.4 : 1);
      // famine kills up to 8% of the people per minute; the survivors slowly recover
      if (p.famine > 0 && p.pop > 0 && p.starved < p.peakPop * 0.4) { const d = p.pop * p.famine * 0.03 / 60 * (1 - this.healthRes(p)); p.pop -= d; p.starved += d; }
      p.popLoss = p.peakPop > 0 ? Math.min(1, p.starved / p.peakPop) : 0;
    }
  }
  addSoot(v) { this.soot = Math.min(1.5, this.soot + v); }

  relocateCapital(p) {
    let pick = -1;
    for (const [i, b] of this.buildings) if (b.owner === p.id && b.type === 'city') { pick = i; break; }
    if (pick < 0) for (let k = 0; k < 400; k++) { const i = (this.r() * this.N) | 0; if (this.owner[i] === p.id) { pick = i; break; } }
    if (pick < 0) for (let i = 0; i < this.N; i++) if (this.owner[i] === p.id) { pick = i; break; }
    p.capital = pick;
    for (const [, b] of this.buildings) if (b.owner === p.id) b.capital = false;
    const b = this.buildings.get(pick); if (b) b.capital = true;
    this.buildingsDirty = true;
  }

  uprising(p) {
    const nb = []; let at = -1;
    for (let k = 0; k < 3000 && at < 0; k++) {
      const i = (this.r() * this.N) | 0; if (this.owner[i] !== p.id) continue;
      this.neighbors(i, nb); if (nb.some(j => this.owner[j] !== p.id)) at = i;
    }
    if (at < 0) return;
    const [cx, cy] = this.xy(at); let n = 0;
    for (let y = cy - 6; y <= cy + 6; y++) for (let x = cx - 6; x <= cx + 6; x++) {
      if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > 36) continue;
      const j = y * this.W + x; if (this.owner[j] === p.id && j !== p.capital) { this.setOwner(j, -1); n++; }
    }
    p.troops *= 0.92; p.stability = Math.min(100, p.stability + 12);
    this.emit({ type: 'uprising', pid: p.id, tile: at, tiles: n });
  }

  stepAttacks() {
    const nb = [];
    const W = this.W;
    for (const atk of this.attacks) {
      const p = this.players[atk.a];
      const def = atk.t >= 0 ? this.players[atk.t] : null;
      const am = this.attackMult(p, atk.t);
      let budget = Math.min(28, 2 + Math.floor(Math.sqrt(atk.troops) / 4));
      if (this.has(p, 'armor')) budget = Math.ceil(budget * 1.6);
      const fl = def && def.id !== undefined ? def : null;
      while (budget > 0 && atk.heap.size && atk.troops > 0) {
        const i = atk.heap.pop();
        if (this.owner[i] !== atk.t) continue;
        if (this.rad[i] > this.tick) continue;
        this.neighbors(i, nb);
        if (!nb.some(j => this.owner[j] === atk.a)) continue;
        budget--;
        let cost = TERRAIN_COST[this.world.terrain[i]];
        if (def) cost *= (2 + def.troops / Math.max(1, def.tiles) * 1.1) * this.defenseMult(def, i);
        else cost *= this.regimeDef(p, i);
        cost /= am * this.terrainAttack(p, fl, i);
        if (atk.troops < cost) { atk.troops = 0; break; }
        atk.troops -= cost;
        if (def) {
          def.troops = Math.max(0, def.troops - cost * 0.55);
          // plunder: each tile taken carries off a share of their treasury, multiplied by blitz momentum
          const share = def.gold / Math.max(1, def.tiles) * 1.2;
          def.gold -= share;
          p.combo++; p.comboTimer = 30; if (p.combo > p.bestCombo) p.bestCombo = p.combo;
          const mult = comboMult(p.combo);
          const g = (share + (5 * MONEY * this.gdp + (p.baseInc || 0) * 0.003) * mult) * (this.has(p, 'war') ? 1.6 : 1);
          p.gold += g; p.earned += g; p.looted += g; atk.loot += g;
          this.addXp(p, 0.25 * Math.sqrt(mult));
          if ([25, 75, 200, 500, 1000].includes(p.combo)) this.emit({ type: 'combo', pid: p.id, combo: p.combo, mult });
          if (def.capital === i) {
            const lost = Math.round(def.troops * 0.25); def.troops -= lost;
            def.stability = Math.max(0, def.stability - 20);
            this.emit({ type: 'capital', pid: p.id, from: def.id, tile: i });
            this.addXp(p, 120);
            if ((def.capFalls = (def.capFalls || 0) + 1) <= 2) { const g2 = def.gold * 0.3; def.gold -= g2; this.spoils(p, 'capital', g2 + 3000 * this.priceMult() * this.econScale(p), 1000); }
          }
          p.captured++;
        } else { this.addXp(p, 0.05); p.captured++; }
        this.setOwner(i, atk.a); atk.last = i;
        if (def) this.checkElim(def, atk.a);
        const [ax, ay] = this.xy(atk.aim);
        for (const j of nb) {
          if (this.owner[j] === atk.t && this.isLand(j)) {
            const x = j % W, y = (j / W) | 0;
            atk.heap.push(Math.sqrt((x - ax) ** 2 + (y - ay) ** 2) + this.r() * 12, j);
          }
        }
      }
      if (atk.loot > 0 && this.tick % 6 === 0) { this.emit({ type: 'plunder', pid: atk.a, tile: atk.last, gold: Math.round(atk.loot) }); atk.loot = 0; }
    }
    this.attacks = this.attacks.filter(atk => {
      const done = atk.troops <= 1 || !atk.heap.size || !this.players[atk.a].alive || (atk.t >= 0 && !this.players[atk.t].alive);
      if (done && this.players[atk.a].alive) this.players[atk.a].troops += Math.max(0, atk.troops);
      if (done && atk.loot > 0) this.emit({ type: 'plunder', pid: atk.a, tile: atk.last, gold: Math.round(atk.loot) });
      return !done;
    });
  }

  // naval patrols: enemy Naval Bases sink part of a transport once as it sails past
  interceptBoat(b) {
    const p = this.players[b.owner], at = b.path[Math.min(b.pos, b.path.length - 1)];
    const [x, y] = this.xy(at);
    b.hit = b.hit || [];
    for (const q of this.players) {
      if (!q.alive || q.id === p.id || p.allies.includes(q.id) || !q.ports.length) continue;
      const R = this.has(q, 'subs') ? 30 : 16;
      for (const f of q.ports) {
        if (b.hit.includes(f)) continue;
        const [fx, fy] = this.xy(f); if ((fx - x) ** 2 + (fy - y) ** 2 > R * R) continue;
        b.hit.push(f);
        let k = this.has(q, 'destroyers') ? 0.4 : 0.15;
        if (this.has(q, 'subs')) k += 0.1;
        if (this.has(p, 'carriers')) k *= 0.5;
        const lost = Math.round(b.troops * k); if (lost < 1) continue;
        b.troops -= lost; q.sunk += lost;
        let gold = 0;
        if (this.has(q, 'subs')) { gold = Math.round(p.gold * 0.03); p.gold -= gold; q.gold += gold; q.earned += gold; q.looted += gold; }
        this.emit({ type: 'sink', pid: q.id, victim: p.id, tile: at, port: f, lost, gold, boat: b.id });
      }
    }
  }
  stepBoats() {
    this.boats = this.boats.filter(b => {
      const owner = this.players[b.owner];
      let sp = this.has(owner, 'air') ? 3 : 2;
      if (this.has(owner, 'ships')) sp *= 1.5;
      if (b.fast) sp *= 1.5;
      b.pos = Math.min(b.path.length - 1, b.pos + Math.round(sp));
      if (this.tick % 2 === 0) this.interceptBoat(b);
      if (b.troops < 1) { this.emit({ type: 'toast', pid: b.owner, msg: 'Your transport was sunk before it reached the shore.' }); return false; }
      if (b.pos < b.path.length - 1) return true;
      const p = owner;
      const i = b.landing; const def = this.owner[i];
      if (def === b.owner || (def >= 0 && p.allies.includes(def)) || this.rad[i] > this.tick) { p.troops += b.troops; return false; }
      let cost = TERRAIN_COST[this.world.terrain[i]] * (def >= 0 ? (2 + this.players[def].troops / Math.max(1, this.players[def].tiles) * 1.1) * this.defenseMult(this.players[def], i) : this.regimeDef(p, i));
      if (this.has(p, 'carriers')) cost /= 2;
      if (this.has(p, 'marines')) cost /= 1.5;
      if (b.troops < cost) { this.emit({ type: 'toast', pid: p.id, msg: 'Your landing party was wiped out on the beach.' }); return false; }
      b.troops -= cost;
      this.setOwner(i, b.owner);
      if (this.has(p, 'marines')) {
        const [lx, ly] = this.xy(i);
        for (let yy = ly - 3; yy <= ly + 3; yy++) for (let xx = lx - 3; xx <= lx + 3; xx++) {
          if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H || (xx - lx) ** 2 + (yy - ly) ** 2 > 9) continue;
          const j = yy * this.W + xx; if (this.isLand(j) && this.owner[j] === def && (def < 0 || j !== this.players[def].capital)) this.setOwner(j, b.owner);
        }
      }
      if (def >= 0) this.checkElim(this.players[def], b.owner);
      this.emit({ type: 'landing', pid: p.id, tile: i });
      const border = this.borderTiles(b.owner, def);
      if (border.length) this.startAttack(p, def, b.troops, b.aim, border); else p.troops += b.troops;
      return false;
    });
  }

  // ---------------- world events ----------------
  randomTileOf(p, filter) {
    for (let k = 0; k < 4000; k++) { const i = (this.r() * this.N) | 0; if (this.owner[i] === p.id && (!filter || filter(i))) return i; }
    return -1;
  }
  disc(i, r, fn) {
    const [cx, cy] = this.xy(i);
    for (let y = cy - r; y <= cy + r; y++) for (let x = cx - r; x <= cx + r; x++) {
      if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > r * r) continue;
      fn(y * this.W + x);
    }
  }
  crisisCost(p) { return Math.round((p.baseInc || 0) * 20 + 4000 * this.priceMult()); }
  // Natural hazards strike every nation now and then (bigger nations more often; half the old rate), and the kind
  // follows geography: quakes in the mountain belts, hurricanes on tropical coasts, wildfires in forests,
  // floods on the plains, droughts in dry lands. Pandemics are global: they jump borders until they burn out.
  stepHazards() {
    const t = this.tick;
    if (t % 10 === 4) for (const p of this.players) {
      if (!p.alive || !p.spawned || p.tiles < 30 || this.crises.some(c => c.pid === p.id) || this.has(p, 'aegis')) continue;
      const rate = 4.2 / 750 * Math.max(0.5, Math.min(2.5, Math.sqrt(p.tiles / 3000)));
      if (this.r() >= rate) continue;
      const i = this.randomTileOf(p); if (i < 0) continue;
      const ter = this.world.terrain[i], lat = this.latRow[(i / this.W) | 0], coast = this.isCoastal(i, 2);
      const w = { quake: ter === T.MOUNTAIN || ter === T.HILLS ? 3 : 0.4, hurricane: coast && lat > 8 && lat < 36 ? 3.5 : coast ? 0.4 : 0, tsunami: coast ? 0.3 : 0,
        wildfire: ter === T.FOREST ? 2.5 : 0.4, flood: ter === T.PLAINS ? 2 : 0.6, drought: ter === T.DESERT || ter === T.PLAINS ? 1.6 : 0.3, volcano: ter === T.MOUNTAIN ? 0.4 : 0, plague: 0.35 };
      let tot = 0; for (const k in w) tot += w[k]; let x = this.r() * tot, kind = 'flood';
      for (const k in w) { x -= w[k]; if (x <= 0) { kind = k; break; } }
      this.disaster(p, kind, false, i);
    }
    // pandemics
    if (!this.nextPandemic) this.nextPandemic = t + 3000 + ((this.r() * 2400) | 0);
    if (!this.pandemic && t >= this.nextPandemic && this.phase === 'play') {
      const pool = this.players.filter(p => p.alive && p.spawned && p.cities > 0);
      if (pool.length) {
        const p0 = pool[(this.r() * pool.length) | 0];
        const NAMES = ['Crimson Flu', 'Ashen Fever', 'Grey Cough', 'Blue Plague', 'Delta Wasting', 'Night Fever', 'Saltwater Pox'];
        this.pandemic = { name: NAMES[(this.r() * NAMES.length) | 0], hit: new Set([p0.id]), until: t + 1100, origin: p0.capital };
        this.emit({ type: 'pandemic', name: this.pandemic.name, pid: p0.id, tile: p0.capital });
        this.crises = this.crises.filter(c => c.pid !== p0.id); this.disaster(p0, 'plague', true);
      }
      this.nextPandemic = t + 4500 + ((this.r() * 4500) | 0);
    }
    const pd = this.pandemic;
    if (pd && t % 50 === 17) {
      if (t >= pd.until) { this.emit({ type: 'pandemicEnd', name: pd.name, n: pd.hit.size }); this.pandemic = null; return; }
      const bi = this.borders();
      for (const id of [...pd.hit]) {
        const p = this.players[id]; if (!p) continue;
        const next = new Set(p.allies); for (const [o] of bi.seen[id] || []) next.add(o);
        for (const o of next) {
          if (pd.hit.has(o)) continue; const q = this.players[o]; if (!q?.alive || !q.spawned) continue;
          if (this.r() < 0.3 * (1 - 0.6 * this.healthRes(q))) { pd.hit.add(o); this.crises = this.crises.filter(c => c.pid !== o); this.disaster(q, 'plague', true); }
        }
      }
    }
  }
  stepWorld() {
    const t = this.tick;
    this.stepHazards();
    if (t % 10 === 7) this.stepAbm();
    if (!this.nextWorldEvent) { this.nextWorldEvent = t + 300; this.nextDeposit = t + 200; }
    if (t >= this.nextWorldEvent) {
      this.nextWorldEvent = t + 200 + ((this.r() * 200) | 0);
      // humans get picked more often so every player sees events regularly
      const pool = []; for (const p of this.players) if (p.alive && p.tiles > 30) { pool.push(p); if (!p.bot) pool.push(p, p); }
      if (pool.length) this.worldEvent(pool[(this.r() * pool.length) | 0]);
    }
    if (t >= this.nextDeposit) { this.nextDeposit = t + 350 + ((this.r() * 300) | 0); this.spawnDeposit(); }
    // deposits: whoever takes the tile cashes in; they pay out while held
    this.deposits = this.deposits.filter(d => {
      const o = this.owner[d.tile];
      if (o >= 0 && o !== d.holder) {
        const q = this.players[o], D = DEPOSITS[d.kind];
        const gold = Math.round(Math.max((q.baseInc || 0) * 60, 30000 * this.priceMult()) * D.mult);
        q.gold += gold; q.earned += gold; q.looted += gold; this.addXp(q, 60);
        this.emit({ type: 'deposit', pid: o, from: d.holder, kind: d.kind, tile: d.tile, gold });
        d.holder = o;
      }
      if (t >= d.until) { this.emit({ type: 'depositEnd', kind: d.kind, tile: d.tile, pid: d.holder }); return false; }
      return true;
    });
    // crises that ran out
    this.crises = this.crises.filter(c => {
      if (t < c.deadline) return true;
      const p = this.players[c.pid]; if (!p.alive) return false;
      if (c.kind === 'quake') { p.stability = Math.max(0, p.stability - 15); if (this.r() < 0.6) this.uprising(p); }
      if (c.kind === 'wildfire') p.fx.burning = t + 300;
      if (c.kind === 'plague') p.fx.plague = t + 450;
      if (c.kind === 'drought') { p.fx.drought = t + 600; p.stability = Math.max(0, p.stability - 12); }
      if (c.kind === 'volcano') this.disc(c.tile, 5, j => { if (this.owner[j] === p.id && j !== p.capital) this.setOwner(j, -1); });
      if (c.kind === 'hurricane') this.disc(c.tile, 10, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') this.shrinkCity(b, 2); });
      if (c.kind === 'flood') { this.disc(c.tile, 8, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') this.shrinkCity(b, 1); }); p.stability = Math.max(0, p.stability - 6); }
      this.emit({ type: 'crisisFail', pid: c.pid, kind: c.kind, tile: c.tile });
      return false;
    });
  }
  worldEvent(p) {
    const roll = this.r();
    if (roll < 0.55) {
      if (this.r() < 0.5) return; // half as many disasters as before
      const kinds = Object.keys(DISASTERS);
      let kind = kinds[(this.r() * kinds.length) | 0];
      if (this.crises.some(c => c.pid === p.id) || this.has(p, 'aegis')) kind = null;
      if (kind) return this.disaster(p, kind);
    }
    const good = this.r();
    if (good < 0.4) {
      p.fx.harvest = this.tick + 300; p.stability = Math.min(100, p.stability + 10);
      const gold = Math.round(Math.max((p.baseInc || 0) * 25, 15000 * this.priceMult()));
      p.gold += gold; p.earned += gold;
      this.emit({ type: 'wevent', kind: 'harvest', pid: p.id, tile: p.capital, gold });
    } else if (good < 0.7) {
      const sp = Math.round(Math.max(30, this.sciSecs(p, 40)));
      p.sp += sp;
      this.emit({ type: 'wevent', kind: 'breakthrough', pid: p.id, tile: p.capital, sp });
    } else {
      const rivals = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.troops > 1000);
      if (!rivals.length) return;
      const q = rivals[(this.r() * rivals.length) | 0];
      const n = Math.round(q.troops * 0.15); q.troops -= n; p.troops += n;
      this.emit({ type: 'wevent', kind: 'defectors', pid: p.id, from: q.id, tile: p.capital, troops: n });
    }
  }
  disaster(p, kind, forced, at) {
    const t = this.tick; let tile = -1; const extra = {};
    if (kind === 'flood') {
      tile = at >= 0 && this.owner[at] === p.id ? at : this.randomTileOf(p, i => this.world.terrain[i] === T.PLAINS);
      if (tile < 0) tile = this.randomTileOf(p);
      if (tile < 0) return;
      let hit = 0;
      this.disc(tile, 8, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') { this.shrinkCity(b, 1); hit++; } });
      p.troops *= 0.97; p.stability = Math.max(0, p.stability - 6); extra.razed = hit;
    } else
    if (kind === 'quake') {
      tile = at >= 0 && this.owner[at] === p.id && (this.world.terrain[at] === T.HILLS || this.world.terrain[at] === T.MOUNTAIN) ? at : this.randomTileOf(p, i => this.world.terrain[i] === T.HILLS || this.world.terrain[i] === T.MOUNTAIN);
      if (tile < 0) tile = this.randomTileOf(p);
      if (tile < 0) return;
      let razed = 0;
      this.disc(tile, 6, j => {
        const b = this.buildings.get(j);
        if (b && b.owner === p.id) {
          if (b.type === 'city') { this.shrinkCity(b, 2); this.damageCity(b, 1); razed++; }
          else if (this.r() < 0.5) { this.removeBuilding(j); razed++; }
        }
      });
      p.troops *= 0.9; p.stability = Math.max(0, p.stability - 10); extra.razed = razed;
    } else if (kind === 'tsunami') {
      tile = this.randomTileOf(p, i => this.isCoastal(i, 1));
      if (tile < 0) return this.disaster(p, 'quake');
      const lost = [];
      this.disc(tile, 8, j => {
        if (this.owner[j] !== p.id || j === p.capital || !this.isCoastal(j, 2)) return;
        const b = this.buildings.get(j); if (b && b.imp?.harbor) this.damageCity(b, 1);
        this.setOwner(j, -1); lost.push(j);
      });
      p.troops *= 0.93; extra.tiles = lost.length; extra.lost = lost;
    } else if (kind === 'wildfire') {
      tile = this.randomTileOf(p, i => this.world.terrain[i] === T.FOREST);
      if (tile < 0) tile = this.randomTileOf(p);
      if (tile < 0) return;
      this.disc(tile, 6, j => { if (this.owner[j] === p.id) { this.scorched[j] = t + 300; this.changed.push(j); } });
      p.fx.burning = t + 120;
    } else if (kind === 'plague') {
      tile = p.capital >= 0 ? p.capital : this.randomTileOf(p);
      p.fx.plague = t + 150;
    } else if (kind === 'volcano') {
      tile = this.randomTileOf(p, i => this.world.terrain[i] === T.MOUNTAIN || this.world.terrain[i] === T.HILLS);
      if (tile < 0) return this.disaster(p, 'drought');
      this.disc(tile, 5, j => { if (this.owner[j] === p.id) { this.scorched[j] = t + 250; this.changed.push(j); } const b = this.buildings.get(j); if (b && b.owner === p.id && b.type !== 'city') this.removeBuilding(j); });
      p.troops *= 0.9;
    } else if (kind === 'hurricane') {
      tile = at >= 0 && this.owner[at] === p.id && this.isCoastal(at, 2) ? at : this.randomTileOf(p, i => this.isCoastal(i, 1));
      if (tile < 0) return this.disaster(p, 'drought');
      let hit = 0;
      this.disc(tile, 10, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') { this.shrinkCity(b, 1); hit++; } });
      p.troops *= 0.95; extra.razed = hit;
    } else if (kind === 'drought') {
      tile = this.randomTileOf(p, i => this.world.terrain[i] === T.PLAINS || this.world.terrain[i] === T.DESERT);
      if (tile < 0) tile = this.randomTileOf(p);
      if (tile < 0) return;
      p.fx.drought = t + 200;
    }
    const c = { id: this.nextId++, pid: p.id, kind, tile, cost: this.crisisCost(p), deadline: t + 200, lost: extra.lost };
    this.crises.push(c);
    this.emit({ type: 'disaster', pid: p.id, kind, tile, id: c.id, cost: c.cost, deadline: c.deadline, tiles: extra.tiles, razed: extra.razed });
    if (p.bot && this.r() < 0.6 && p.gold > c.cost * 1.5) this.cmdRespond(p, c.id);
    else if (!p.bot && p.autoCrisis && p.perks.crisis && p.gold >= c.cost) this.cmdRespond(p, c.id, true);
  }
  cmdRespond(p, id, auto = false) {
    const c = this.crises.find(x => x.id === id && x.pid === p.id); if (!c || p.gold < c.cost) return false;
    p.gold -= c.cost;
    this.crises = this.crises.filter(x => x !== c);
    if (c.kind === 'quake') { p.stability = Math.min(100, p.stability + 15); p.troops *= 1.08; }
    if (c.kind === 'tsunami') for (const j of c.lost || []) if (this.owner[j] === -1) this.setOwner(j, p.id);
    if (c.kind === 'wildfire') { p.fx.burning = 0; this.disc(c.tile, 6, j => { if (this.scorched[j] > this.tick) { this.scorched[j] = 0; this.changed.push(j); } }); p.stability = Math.min(100, p.stability + 5); }
    if (c.kind === 'plague') { p.fx.plague = 0; p.stability = Math.min(100, p.stability + 8); }
    if (c.kind === 'drought') { p.fx.drought = 0; p.stability = Math.min(100, p.stability + 5); }
    if (c.kind === 'volcano') { p.troops *= 1.1; this.disc(c.tile, 5, j => { if (this.scorched[j] > this.tick) { this.scorched[j] = 0; this.changed.push(j); } }); }
    if (c.kind === 'hurricane') this.disc(c.tile, 10, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') this.shrinkCity(b, -1); });
    if (c.kind === 'flood') { this.disc(c.tile, 8, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') this.shrinkCity(b, -1); }); p.stability = Math.min(100, p.stability + 5); }
    this.addXp(p, 50);
    this.emit({ type: 'crisisFixed', pid: p.id, kind: c.kind, tile: c.tile, cost: c.cost, auto });
    return true;
  }
  spawnDeposit() {
    if (this.deposits.length >= 4) return;
    const alive = this.players.filter(p => p.alive && p.tiles > 30); if (!alive.length) return;
    const p = alive[(this.r() * alive.length) | 0];
    const near = this.randomTileOf(p); if (near < 0) return;
    // put it just past their border so it has to be taken, and rivals can race for it
    const [x, y] = this.xy(near);
    for (let k = 0; k < 200; k++) {
      const a = this.r() * 6.283, d = 6 + this.r() * 14;
      const xx = Math.round(x + Math.cos(a) * d), yy = Math.round(y + Math.sin(a) * d);
      if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H) continue;
      const i = yy * this.W + xx;
      if (!this.isLand(i) || this.owner[i] === p.id || this.rad[i] > this.tick || this.deposits.some(dd => dd.tile === i)) continue;
      const kinds = Object.keys(DEPOSITS); const kind = kinds[Math.min(kinds.length - 1, (this.r() ** 1.6 * kinds.length) | 0)];
      this.deposits.push({ id: this.nextId++, tile: i, kind, until: this.tick + 1800, holder: this.owner[i] });
      this.emit({ type: 'depositFound', kind, tile: i, near: p.id, owner: this.owner[i] });
      return;
    }
  }

  // ---------------- bots ----------------
  stepBots() {
    for (const p of this.players) {
      if (!p.bot || !p.alive || this.tick < p.aiNext) continue;
      p.aiNext = this.tick + 15 + ((this.r() * 25) | 0);
      this.botThink(p);
    }
  }

  botBudget(p, force) {
    if (!force && this.tick < p.budgetNext) return;
    p.budgetNext = this.tick + 250 + ((this.r() * 100) | 0);
    let k = 'balanced';
    if (p.fx.plague > this.tick || p.famine > 0.2) k = 'welfare';
    else if (p.stability < 35) k = 'iron';
    else if (this.enemiesOf(p).length) k = 'war';
    else if (p.tiles > 2000 && this.r() < 0.6) k = 'tech';
    p.budget = { ...BUDGET_PRESETS[k].alloc };
    p.spend = k === 'war' ? 0.4 : k === 'tech' ? 0.35 : 0.3;
  }
  botThink(p) {
    const max = this.maxTroops(p);
    // reach out to human players who fight the same enemy
    if (this.r() < 0.01 && p.allies.length < 4) {
      for (const h of this.players) {
        if (h.bot || !h.alive || !h.spawned || h.id === p.id || p.allies.includes(h.id) || h.allyReq.includes(p.id) || (this.allyCd.get(this.frontKey(p.id, h.id)) || 0) > this.tick) continue;
        const ctx = this.allyCtx(h, p);
        if (ctx.commonEnemy && !ctx.atWar && allyOdds(h, p, ctx).odds > 0.55) { this.cmdAlly(p, h.id); this.allyCd.set(this.frontKey(p.id, h.id), this.tick + 900); break; }
      }
    }
    this.botProjects(p);
    if (p.missiles > 0 && this.r() < 0.05 && this.enemiesOf(p).length && (p.cd.missile || 0) <= this.tick) {
      const foes = this.enemiesOf(p).filter(q => q.capital >= 0);
      const q = foes[(this.r() * foes.length) | 0]; if (q) { const f = this.fronts.get(this.frontKey(p.id, q.id)); const list = f ? (f.a === p.id ? f.bB : f.bA) : []; this.cmdDecree(p, 'missile', { tile: list.length ? list[(this.r() * list.length) | 0] : q.capital }); }
    }
    // once the Directorate fights back, some rebels close ranks with neighbours that face it too
    if (this.regime.phase >= 2 && !this.regime.broken && !this.regime.collapsed && p.allies.length < 3 && this.r() < (this.regime.phase >= 3 ? 0.01 : 0.004)) {
      const bi = this.borders();
      if ((bi.neut[p.id] || []).length) {
        const cands = this.players.filter(q => q.bot && q.alive && q.spawned && q.id !== p.id && !p.allies.includes(q.id) && !this.atWar(p.id, q.id) && (bi.neut[q.id] || []).length && (this.allyCd.get(this.frontKey(p.id, q.id)) || 0) <= this.tick);
        const q = cands[(this.r() * cands.length) | 0];
        if (q) { this.cmdAlly(p, q.id); this.allyCd.set(this.frontKey(p.id, q.id), this.tick + 1200); }
      }
    }
    // science, budget and construction run through the same automation the players unlock
    // improve cities by hand now and then too: air defense over the capital first, then whatever fits
    if (this.r() < 0.12 && p.cities) {
      const mine = []; for (const [i, b] of this.buildings) if (b.owner === p.id && b.type === 'city') mine.push(i);
      const i = p.capital >= 0 && this.buildings.get(p.capital)?.owner === p.id && this.r() < 0.4 ? p.capital : mine[(this.r() * mine.length) | 0];
      const opts = IMP_KEYS.filter(k => !this.impProblem(p, k, i));
      if (opts.length) {
        const pref = opts.includes('aa') && !p.aa.length && this.enemiesOf(p).length ? 'aa' : opts[(this.r() * opts.length) | 0];
        if (p.gold > this.impCost(p, pref, this.buildings.get(i)) * 1.4) this.cmdImprove(p, i, pref);
      }
    }
    // bots fear nuclear winter: they rarely go nuclear, and almost never once the sky is already dark
    if (p.bombs > 0 && this.liveSilos(p).length && this.r() < (this.winter > 0.4 ? 0.002 : 0.008) && this.enemiesOf(p).length) {
      const foes = this.enemiesOf(p).filter(q => !p.allies.includes(q.id)).sort((a, b) => b.tiles - a.tiles);
      if (foes[0]) this.cmdLaunch(p, { n: 1 + ((this.r() * p.bombs) | 0), targets: [foes[0].id], mode: ['capital', 'cities', 'force'][(this.r() * 3) | 0] });
    }
    if (this.has(p, 'battleships') && p.ports.length && this.r() < 0.06 && p.gold > this.decreeCost(p, 'shell') * 1.5 && (p.cd.shell || 0) <= this.tick) {
      // look for a rival coast near one of our bases
      for (let k = 0; k < 30; k++) {
        const f = p.ports[(this.r() * p.ports.length) | 0]; const [fx, fy] = this.xy(f);
        const x = fx + Math.round((this.r() - 0.5) * 48), y = fy + Math.round((this.r() - 0.5) * 48);
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const i = y * this.W + x; if (this.shellValid(p, i)) { this.cmdDecree(p, 'shell', { tile: i }); break; }
      }
    }
    if (this.has(p, 'laser') && p.proj.orbitalprog && this.r() < 0.04 && p.gold > this.decreeCost(p, 'orbital') * 1.5) {
      const foes = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.capital >= 0).sort((a, b) => b.tiles - a.tiles);
      if (foes[0]) this.cmdDecree(p, 'orbital', { tile: foes[0].capital });
    }
    if (this.r() < 0.05 && (p.cd.airstrike || 0) <= this.tick && p.gold > this.decreeCost(p, 'airstrike') * 3) {
      for (const f of this.fronts.values()) {
        if (f.a !== p.id && f.b !== p.id) continue;
        const list = f.a === p.id ? f.bB : f.bA, theirs = f.a === p.id ? f.tb : f.ta;
        if (!list.length || theirs < 5) continue;
        // look for a gap in their air defense; strike into the umbrella only now and then
        let tile = -1;
        for (let k = 0; k < 6; k++) { const j = list[(this.r() * list.length) | 0]; if (!this.aaCover(this.owner[j], j).length) { tile = j; break; } }
        if (tile < 0 && this.r() < 0.3) tile = list[(this.r() * list.length) | 0];
        if (tile >= 0) this.cmdDecree(p, 'airstrike', { tile });
        break;
      }
    }
    if (this.has(p, 'gravlance') && p.proj.gravprog && this.r() < 0.03 && p.gold > this.decreeCost(p, 'gravlance') * 1.5) {
      const foes = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.capital >= 0).sort((a, b) => b.tiles - a.tiles);
      if (foes[0]) this.cmdDecree(p, 'gravlance', { tile: foes[0].capital });
    }
    if (this.has(p, 'genesis') && p.proj.genesisprog && this.r() < 0.02 && p.gold > this.decreeCost(p, 'genesis') * 1.5 && (p.cd.genesis || 0) <= this.tick) {
      const src = p.ports.length ? p.ports : p.capital >= 0 ? [p.capital] : [];
      for (let k = 0; k < 40 && src.length; k++) {
        const [fx, fy] = this.xy(src[(this.r() * src.length) | 0]);
        const x = fx + Math.round((this.r() - 0.5) * 20), y = fy + Math.round((this.r() - 0.5) * 20);
        if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
        const i = y * this.W + x; if (this.genesisValid(p, i)) { this.cmdDecree(p, 'genesis', { tile: i }); break; }
      }
    }
    // fronts: match enemy pressure, and pull back troops from quiet fronts
    let offensives = 0;
    const keep = max * 0.2; // always hold some reserves at home
    for (const f of this.fronts.values()) {
      if (f.a !== p.id && f.b !== p.id) continue;
      const mine = f.a === p.id ? f.ta : f.tb, theirs = f.a === p.id ? f.tb : f.ta, foe = f.a === p.id ? f.b : f.a;
      const adv = f.a === p.id ? f.adv : -f.adv;
      const spare = Math.max(0, p.troops - keep);
      if (mine > 0 && theirs <= mine) offensives++;
      if (theirs > mine * 1.1 && spare > 50) {
        if (theirs > (mine + spare) * 2.5 && mine > 0 && this.r() < 0.5) { this.cmdWithdraw(p, foe, 1); continue; } // hopeless: save the army
        if (this.r() < 0.75) this.cmdFront(p, foe, Math.min(spare / p.troops, (theirs * 1.05 - mine) / Math.max(1, p.troops)), -1);
      } else if (adv > 0.3 && spare > max * 0.25 && this.r() < 0.3) this.cmdFront(p, foe, Math.min(0.25, spare / p.troops), -1); // press a winning front
      else if (theirs < 1 && mine > 0 && adv < 0.1 && this.r() < 0.05) this.cmdWithdraw(p, foe, 0.5);
    }
    if (this.attacks.some(a => a.a === p.id) && this.r() < 0.6) return;
    // while the Directorate stands, an active front against it keeps a movement busy: wars between rebels stay rare
    const rf = this.regime.broken || this.regime.collapsed ? null : this.fronts.get(this.frontKey(-1, p.id));
    if (rf && rf.tb > 1 && this.r() < 0.6) return;
    if (p.troops < max * (0.25 + p.aiMood * 0.3)) return;
    const bi = this.borders(), seen = new Map();
    for (const [o, j] of bi.seen[p.id] || []) if (this.players[o]?.alive && !p.allies.includes(o) && this.owner[j] === o) seen.set(o, j);
    const nl = bi.neut[p.id] || []; let neutral = 0, neutralTile = -1;
    for (let k = 0; k < 12 && nl.length; k++) { const j = nl[(this.r() * nl.length) | 0]; if (this.owner[j] === -1 && !(this.rad[j] > this.tick)) { neutral = nl.length; neutralTile = j; break; } }
    if (neutral > 0 && (seen.size === 0 || this.truce() || this.r() < (this.regime.broken ? 0.7 : 0.92))) { this.cmdAttack(p, neutralTile, 0.35 + this.r() * 0.25); return; }
    if (seen.size && !this.truce()) {
      let best = -1, score = -1e9;
      for (const [o, j] of seen) {
        const q = this.players[o];
        const s = -q.troops / Math.max(1, q.tiles) + (q.bot ? 0 : 1.2) + this.r() * 3;
        if (s > score) { score = s; best = j; }
      }
      const tgt = this.players[this.owner[best]];
      if (!tgt) return;
      if (offensives >= 2 && !this.getFront(p.id, tgt.id, false)) return;
      if (tgt.troops > p.troops * 1.6 && this.r() < 0.7) {
        if (this.r() < 0.15 && !tgt.bot && !this.atWar(p.id, tgt.id) && !tgt.allyReq.includes(p.id)) this.cmdAlly(p, tgt.id);
        return;
      }
      this.cmdAttack(p, best, 0.3 + this.r() * 0.3);
      return;
    }
    if (this.r() < 0.5 && p.tiles > 20) {
      for (let k = 0; k < 200; k++) {
        const i = (this.r() * this.N) | 0;
        if (this.isLand(i) && this.owner[i] !== p.id && !p.allies.includes(this.owner[i])) {
          const [x, y] = this.xy(i), [cx, cy] = this.xy(p.capital >= 0 ? p.capital : i);
          if ((x - cx) ** 2 + (y - cy) ** 2 < (100 + k) ** 2) {
            if (this.borderTiles(p.id, this.owner[i]).length) this.cmdAttack(p, i, 0.3);
            else if ((p.aiBoatAt || 0) <= this.tick) { p.aiBoatAt = this.tick + 150; this.cmdDecree(p, 'invade', { tile: i, pct: 0.3 + this.r() * 0.2 }); } // sea-route search is costly: bots retry every 15s
            return;
          }
        }
      }
    }
  }

  // Victory: a movement (or an alliance together) that rules 85% of the world's land wins. The Directorate
  // wins if, once it has woken up, it takes 85% back, or if every movement is wiped out.
  checkVictory() {
    if (this.phase !== 'play') return;
    const alive = this.players.filter(p => p.alive && p.spawned);
    const goal = this.landTotal * WIN_SHARE;
    let winners = null;
    const solo = alive.find(p => p.tiles >= goal);
    if (solo) winners = [solo.id];
    if (!winners) {
      // alliance blocs: everyone connected by alliances shares the win
      const seen = new Set();
      for (const p of alive) {
        if (seen.has(p.id)) continue;
        const bloc = [], q = [p]; seen.add(p.id);
        while (q.length) { const x = q.pop(); bloc.push(x); for (const a of x.allies) { const y = this.players[a]; if (y?.alive && !seen.has(a)) { seen.add(a); q.push(y); } } }
        if (bloc.length > 1 && bloc.reduce((t, x) => t + x.tiles, 0) >= goal) { winners = bloc.map(x => x.id); break; }
      }
    }
    if (!winners && this.regime.phase >= 3 && !this.regime.collapsed && (this.regimeTiles >= goal || (!alive.length && this.tick > this.spawnTicks + 100))) {
      this.phase = 'over'; this.winner = []; this.regimeWon = true;
      this.emit({ type: 'victory', winners: [], regime: true });
      return;
    }
    if (winners) {
      this.phase = 'over';
      this.winner = winners;
      for (const id of winners) this.addXp(this.players[id], 2000);
      this.emit({ type: 'victory', winners });
    }
  }


  // --------- serialization for clients ----------
  playerView(p) {
    const front = this.frontTroops(p);
    return {
      id: p.id, name: p.name, color: p.color, bot: p.bot, rebel: !!p.rebel, alive: p.alive, spawned: p.spawned, troops: Math.floor(p.troops), gold: Math.floor(p.gold),
      tiles: p.tiles, capital: p.capital, doctrine: p.doctrine, origin: p.origin, xp: Math.floor(p.xp), level: p.level, combo: p.combo, bestCombo: p.bestCombo,
      infamy: Math.round(p.infamy), stability: Math.round(p.stability), allies: p.allies, allyReq: p.allyReq, fx: p.fx, cd: p.cd, kills: p.kills, peak: p.peak, captured: p.captured,
      towns: p.towns, looted: Math.floor(p.looted), earned: Math.floor(p.earned), peakGold: Math.floor(p.peakGold), regions: p.regions.length, maxTroops: Math.floor(this.maxTroops(p)),
      income: Math.round(p.incomeCache), interest: this.interestRate(p), growth: +(this.growth(p) * 10).toFixed(1), built: p.built, tech: p.tech, cities: p.cities, banks: p.banks, nukes: p.nukes, bribes: p.bribes, ports: p.ports.length, aa: p.aa.length, famine: +(p.famine || 0).toFixed(2), popLoss: +(p.popLoss || 0).toFixed(3), pop: Math.round(p.pop), popGrowth: +p.popGrowth.toFixed(1), front,
      mobil: +(p.pop > 0 ? Math.min(100, Math.max(0, p.troops + front - (p.robots || 0) - STANDING) * SOLDIERS / p.pop * 100) : 0).toFixed(1), recruits: Math.max(0, Math.round((this.maxTroops(p) - this.robotCap(p) - (p.troops + front - (p.robots || 0))) * SOLDIERS)), year: +this.year.toFixed(2),
      auto: +(p.auto * 100).toFixed(1), robots: Math.round(p.robots || 0), robotInflow: +((p.robotIn || 0) * 10).toFixed(1), robotCap: Math.round(this.robotCap(p)), unrest: +(p.unrest || 0).toFixed(1), replic: +(p.replic || 0).toFixed(2),
      budget: p.budget, spend: p.spend, inv: p.inv ? Object.fromEntries(BUDGET_KEYS.map(k => [k, +p.inv[k].toPrecision(3)])) : null, lv: Object.fromEntries(BUDGET_KEYS.map(k => [k, +p.lv[k].toFixed(2)])),
      bfx: p.bot ? null : this.budgetFx(p), upkeep: Math.round((p.gross || 0) * p.spend * p.budget.military), gross: Math.round(p.gross || 0),
      tanks: this.has(p, 'armor') ? Math.round((p.troops + front) * SOLDIERS / 40000) : 0, planes: this.has(p, 'air') ? Math.round((p.troops + front) * SOLDIERS / 80000) : 0, sunk: p.sunk, gdp: +this.gdp.toFixed(4),
      sp: Math.floor(p.sp), spRate: +(p.spRate || 0).toFixed(2), spEarned: Math.floor(p.spEarned), offer: p.offer, extra: p.extra, univ: +(p.univ || 0).toFixed(1), barracks: p.barracks, improved: p.improved,
      autoSci: !!p.autoSci, autoBud: !!p.autoBud, autoProjSet: p.autoProjSet || {}, tax: p.tax, prosper: +this.prosp(p).toFixed(3), wealth: +this.wealthBase(p).toFixed(3), dev: +(p.prosper || 1).toFixed(3), prosperRate: +((p.prosperRate || 0) * 100).toFixed(2), autoBuild: p.autoBuild || 0, buildFund: Math.floor(p.buildFund || 0), buildFlow: Math.round(p.buildFlow || 0),
      proj: p.proj, missiles: p.missiles || 0, swf: p.swf || 0, ctier: p.ctier || 0, projCd: Object.fromEntries(Object.entries(p.projCd || {}).filter(([, v]) => v > this.tick)), silos: this.liveSilos(p), abm: Math.floor(p.abm || 0), abmLv: p.proj?.abm || 0, bombs: p.bombs || 0, nukeProg: +(p.nukeProg || 0).toFixed(1), plants: p.plants || 0, perks: p.perks, manCrises: p.manCrises || 0, manPicks: p.manPicks || 0, manProj: p.manProj || 0, autoCrisis: !!p.autoCrisis, autoProj: !!p.autoProj,
      nextBuild: p.nextBuild ? { tile: p.nextBuild.i, k: p.nextBuild.k, cost: Math.round(p.nextBuild.cost), name: this.buildings.get(p.nextBuild.i)?.name || '' } : null, net: Math.round(p.baseInc || 0),
      prices: p.bot ? null : {
        d: Object.fromEntries(Object.keys(DECREES).map(k => [k, this.decreeCost(p, k)])), dsp: Object.fromEntries(Object.keys(DECREES).map(k => [k, this.decreeSp(p, k)])),
        draw: drawCost(p), proj: Object.fromEntries(PROJECT_KEYS.map(k => [k, this.projectCost(p, k)])),
        imp: Object.fromEntries(IMP_KEYS.map(k => [k, [0, 1, 2].map(l => this.impCost(p, k, { imp: { [k]: l } }))])),
      },
    };
  }
  buildingList() { return [...this.buildings].map(([i, b]) => [i, b.type, b.owner, b.lvl || 1, b.name || '', b.capital ? 1 : 0, b.imp || {}, b.focus || 'none', Math.round((b.inc || 0) * MONEY * this.gdp), Math.round((b.pop || 0) * 1000), b.cap || CITY_MAX, b.ctier || 0]); }
  regimeView() {
    const R = this.regime;
    return { str: +R.str.toFixed(2), phase: R.phase, tiles: this.regimeTiles, tech: R.tech.slice(), collapsed: R.collapsed, broken: R.broken, troops: Math.round(this.regimeP.troops + this.frontTroops(this.regimeP)), heart: R.heartSize, coop: +(R.coop || 0).toFixed(2), cities: R.cities ?? 0, abm: Math.floor(R.abm || 0), off: R.off ? { pid: R.off.pid, until: R.off.until } : null, plan: R.plan ? { pid: R.plan.pid, tile: R.plan.tile, at: R.plan.at, nuke: !!R.plan.nuke } : null, next: R.nextOp };
  }
  snapshot() {
    return {
      tick: this.tick, phase: this.phase, spawnTicks: this.spawnTicks, peaceTicks: PEACE_TICKS,
      owner: this.owner, players: this.players.map(p => this.playerView(p)),
      buildings: this.buildingList(), winner: this.winner,
      scorched: this.flagList(this.scorched), rad: this.flagList(this.rad), doomsday: this.doomsday,
      winter: this.winter, weather: this.weather.snapshot(), regime: this.regimeView(), terr: this.terrain.snapshot(), volcanoes: this.terrain.volcanoList(),
    };
  }
  flagList(a) { const out = []; for (let i = 0; i < this.N; i++) if (a[i] > this.tick) out.push(i); return out; }
  delta() {
    const ch = [];
    const seen = new Set();
    for (let k = this.changed.length - 1; k >= 0; k--) {
      const i = this.changed[k]; if (seen.has(i)) continue; seen.add(i);
      const fl = (this.scorched[i] > this.tick ? 1 : 0) | (this.rad[i] > this.tick ? 2 : 0);
      ch.push(i, this.owner[i], fl);
      if (fl) this.flagged.add(i);
    }
    this.changed.length = 0;
    // tiles whose scorch/fallout just wore off: only the ones we told clients about need clearing
    if (this.tick % 10 === 0) for (const i of this.flagged) {
      if (this.scorched[i] > this.tick || this.rad[i] > this.tick) continue;
      this.flagged.delete(i); if (!seen.has(i)) ch.push(i, this.owner[i], 0);
    }
    const ev = this.events; this.events = [];
    const d = {
      tick: this.tick, phase: this.phase, ch, ev,
      players: this.tick % 3 === 0 || this.pvDirty || ev.some(e => PV_EVENTS.has(e.type)) ? (this.pvDirty = false, this.players.map(p => this.playerView(p))) : null,
      boats: this.boats.map(b => [b.id, b.owner, b.path[Math.min(b.pos, b.path.length - 1)], Math.floor(b.troops)]),
      attacks: this.attacks.map(a => [a.a, a.t, Math.floor(a.troops), a.last, a.aim, a.id]),
      fronts: [...this.fronts.values()].map(f => [f.id, f.a, f.b, Math.floor(f.ta), Math.floor(f.tb), Math.round(f.adv * 100), f.anch, f.anchB || [], f.last, f.pushA ? [f.pushA.ax, f.pushA.ay, f.pushA.bx, f.pushA.by] : 0, f.pushB ? [f.pushB.ax, f.pushB.ay, f.pushB.bx, f.pushB.by] : 0]),
      ops: this.ops.map(o => [o.pid, o.tile, o.start, o.end, o.target]),
      buildings: this.buildingsDirty ? this.buildingList() : null,
      doomsday: this.doomsday, winner: this.winner, winter: +this.winter.toFixed(3), year: +this.year.toFixed(2),
      weather: this.weather.delta(), terr: this.terrain.delta(), volcanoes: this.tick % 10 === 0 ? this.terrain.volcanoList() : null,
      crises: this.crises.map(c => [c.id, c.pid, c.kind, c.tile, c.cost, c.deadline]),
      deposits: this.deposits.map(d => [d.tile, d.kind, d.until, d.holder]),
      regime: this.tick % 5 === 0 ? this.regimeView() : null,
      rops: this.regime.off ? [[this.regime.off.pid, Math.floor(this.fronts.get(this.frontKey(-1, this.regime.off.pid))?.ta || 0), this.fronts.get(this.frontKey(-1, this.regime.off.pid))?.last ?? this.regime.off.aim, this.regime.off.aim, this.regime.off.id]] : [],
    };
    this.buildingsDirty = false;
    return d;
  }
}

// player views are big (81 nations): send every 3rd tick, or at once when one of these changes a nation
const PV_EVENTS = new Set(['abm', 'project', 'perk', 'launch', 'bombReady', 'siloLost', 'offer', 'improve', 'focus', 'ally', 'allyReq', 'allyReply', 'elim', 'tech', 'capital', 'decree', 'build', 'city', 'victory', 'start', 'levelup', 'opWin', 'uprising', 'townBought', 'crisisFixed', 'rebels', 'intercept', 'landSink', 'landRise', 'machineRevolt', 'emp']);
export function comboMult(c) { return c >= 1000 ? 20 : c >= 500 ? 10 : c >= 200 ? 5 : c >= 75 ? 3 : c >= 25 ? 2 : 1; }
