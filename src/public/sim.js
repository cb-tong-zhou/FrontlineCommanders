// Frontline Commanders: authoritative game simulation. Runs in the browser (solo)
// and on the Node server (multiplayer). Pure logic, no DOM.
import { buildWorld, T, TERRAIN_COST } from './world.js';
import { CITY_TILE, CITY_NAMES, CITY_POP_K } from './city-data.js';
import { MAP_W, LAT_TOP, DEG } from './map-data.js';
import { Weather, CLIMATES } from './weather.js';
import { Terrain } from './terrain.js';

export const TICK_MS = 100;
export const SPAWN_TICKS = 120;
export const WIN_SHARE = 0.55;

export const RANKS = ['Private', 'Sergeant', 'Lieutenant', 'Captain', 'Major', 'Colonel', 'General',
  'Field Marshal', 'Generalissimo', 'Supreme Leader', 'Eternal Emperor'];
export const xpForLevel = l => Math.round(80 * Math.pow(l, 2.2));

export const DOCTRINES = {
  warlord: { name: 'Warlord', desc: 'Cheaper mercenaries, +15% attack power', icon: '⚔️' },
  spymaster: { name: 'Spymaster', desc: 'Bribes 30% cheaper and harder to detect', icon: '🕵️' },
  tycoon: { name: 'Oil Tycoon', desc: '+35% income, cheaper buildings', icon: '🛢️' },
  strongman: { name: 'Strongman', desc: '+25% defense, decrees 25% cheaper', icon: '🛡️' },
};

// Money scale: every dollar figure is multiplied by MONEY, and the world economy (gdp) inflates over the match,
// so treasuries run from tens of thousands to billions. Prices inflate with it, slightly slower than income.
export const MONEY = 25;
// Each troop unit in the sim stands for this many soldiers on screen. Tanks and aircraft are counted separately.
export const SOLDIERS = 400;

export const BUILDINGS = {
  city: { name: 'Town', base: 2500, mult: 1.5, desc: 'Pays income that grows every 40s. +2,500 troop cap. Named after the nearest real town.' },
  fort: { name: 'Fortress', base: 1500, mult: 1.35, desc: 'Defense x2 within 8 tiles.' },
  bank: { name: 'Bank', base: 4000, mult: 1.6, desc: 'Big income boost and treasury interest +0.03%/s.' },
  port: { name: 'Naval Base', base: 5000, mult: 1.45, tech: 'ships', coastal: true, desc: 'Coast only. Trade income, a patrol fleet that intercepts enemy transports nearby, faster landings from here.' },
  aa: { name: 'Air Defense', base: 3000, mult: 1.4, desc: 'SAM batteries covering 14 tiles (18 with Flak Network). Shoots down enemy airstrikes (45% per site, 60% with Flak) and bomber-carried nukes (35%); ICBMs are hard to hit (10%). Orbital weapons cannot be stopped.' },
};
export const AA_RANGE = 14, AA_RANGE_FLAK = 18;

// How likely a bot nation (q) is to accept an alliance from p. Pure, so the client can show the same odds.
// ctx: { atWar, commonEnemy (bool or the enemy's name), neighbors, qLosing, qAlliedWithMyEnemy }
export function allyOdds(p, q, ctx = {}) {
  const reasons = []; let o = 0.45;
  const add = (v, txt) => { if (!v) return; o += v; reasons.push(`${v > 0 ? '+' : '−'} ${txt}`); };
  if (ctx.commonEnemy) add(0.25, 'common enemy' + (typeof ctx.commonEnemy === 'string' ? `: ${ctx.commonEnemy}` : ''));
  if (ctx.neighbors && !ctx.atWar) add(0.15, 'peaceful neighbors');
  if (ctx.qLosing) add(0.1, 'they are losing a war');
  if (ctx.atWar) add(-0.5, 'at war with you');
  if (p.infamy >= 5) add(-p.infamy / 150, `your infamy (${Math.round(p.infamy)})`);
  const extra = Math.max(0, (q.allies?.length || 0) - 2);
  if (extra) add(-0.08 * extra, `they already have ${q.allies.length} allies`);
  if (ctx.qAlliedWithMyEnemy) add(-0.3, 'allied with your enemy');
  const sp = p.tiles + p.troops / 20, sq = Math.max(1, q.tiles + q.troops / 20);
  if (sp > sq * 1.1) add(Math.min(0.1, (sp / sq - 1) * 0.1), 'you are stronger');
  else if (sp < sq * 0.2) add(-0.15, 'you are tiny next to them');
  return { odds: Math.max(0.03, Math.min(0.95, o)), reasons };
}

// Tech tree: three branches, top to bottom. Rows marked with a group are a fork:
// researching one option locks the others in that row for the rest of the match.
export const TECHS = {
  tax: { branch: 'eco', tier: 1, name: 'Tax Collectors', icon: '🧾', cost: 2000, desc: '+30% income' },
  bank: { branch: 'eco', tier: 2, group: 'e2', name: 'Central Bank', icon: '🏦', cost: 12000, desc: 'Treasury earns 0.15%/s interest' },
  war: { branch: 'eco', tier: 2, group: 'e2', name: 'War Economy', icon: '💰', cost: 12000, desc: 'Plunder and town loot +60%' },
  printer: { branch: 'eco', tier: 3, name: 'Money Printer', icon: '🖨️', cost: 70000, desc: 'Income x2, but stability drifts 8 lower' },
  oil: { branch: 'eco', tier: 4, group: 'e4', name: 'Oil Monopoly', icon: '🛢️', cost: 500000, desc: 'Towns grow twice as fast' },
  industry: { branch: 'eco', tier: 4, group: 'e4', name: 'Heavy Industry', icon: '🏭', cost: 500000, desc: 'Buildings 40% cheaper, troop growth +30%' },
  mint: { branch: 'eco', tier: 5, name: 'Global Reserve Currency', icon: '💵', cost: 4000000, desc: 'Income x3, interest x2' },
  draft: { branch: 'mil', tier: 1, name: 'Conscription', icon: '🪖', cost: 2500, desc: '+40% troop cap and growth' },
  artillery: { branch: 'mil', tier: 2, name: 'Artillery', icon: '💥', cost: 15000, desc: '+25% attack power everywhere' },
  armor: { branch: 'mil', tier: 3, group: 'm3', name: 'Armored Divisions', icon: '🚜', cost: 90000, desc: 'Tanks. Fronts move 60% faster. +70% attack on plains and desert, -40% in mountains, hills, forest and tundra.' },
  rangers: { branch: 'mil', tier: 3, group: 'm3', name: 'Mountain Rangers', icon: '🏔️', cost: 90000, desc: 'Elite infantry. +60% attack and +40% defense in mountains, hills, forest and tundra.' },
  air: { branch: 'mil', tier: 3, group: 'm3', name: 'Air Power', icon: '✈️', cost: 90000, desc: '+35% attack on any terrain, faster landings. Against enemies with Flak: -20% instead.' },
  flak: { branch: 'mil', tier: 4, group: 'm4', name: 'Flak Network', icon: '🎯', cost: 600000, desc: 'Enemies with Air Power attack you at -20% instead of +35%. +15% defense.' },
  bunker: { branch: 'mil', tier: 4, group: 'm4', name: 'Bunker Lines', icon: '🧱', cost: 600000, desc: '+40% defense everywhere, but -10% attack.' },
  nuke: { branch: 'mil', tier: 5, name: 'Nuclear Program', icon: '☢️', cost: 3500000, desc: 'Unlocks nuclear strikes delivered by bomber' },
  ships: { branch: 'navy', tier: 1, name: 'Shipyards', icon: '⚓', cost: 6000, desc: 'Unlocks Naval Bases. Transports sail 50% faster.' },
  destroyers: { branch: 'navy', tier: 2, group: 'n2', name: 'Destroyer Screens', icon: '🚢', cost: 40000, desc: 'Your bases sink 40% of enemy troops sailing within 16 tiles (base: 15%).' },
  merchant: { branch: 'navy', tier: 2, group: 'n2', name: 'Merchant Marine', icon: '📦', cost: 40000, desc: 'Each Naval Base pays 4x trade income.' },
  carriers: { branch: 'navy', tier: 3, name: 'Carrier Groups', icon: '🛩️', cost: 250000, desc: 'Landings cost half the troops, and enemy navies sink half as many of your troops.' },
  subs: { branch: 'navy', tier: 4, group: 'n4', name: 'Submarine Wolfpacks', icon: '🦈', cost: 1500000, desc: 'Your bases hit transports up to 30 tiles away, sink 10% more, and steal 3% of the victim\'s gold.' },
  marines: { branch: 'navy', tier: 4, group: 'n4', name: 'Amphibious Marines', icon: '🪖', cost: 1500000, desc: 'Landings seize a 3-tile beachhead and attack at +50%.' },
  battleships: { branch: 'navy', tier: 5, name: 'Battleship Fleet', icon: '💣', cost: 6000000, desc: 'Unlocks Shore Bombardment: shell any enemy coast within 25 tiles of your Naval Bases.' },
  rocketry: { branch: 'space', tier: 1, req: ['printer', 'artillery'], name: 'Rocketry', icon: '🚀', cost: 300000000, desc: 'Needs Money Printer + Artillery. Nukes ride ICBMs: 2.5x faster and half price.' },
  satellites: { branch: 'space', tier: 2, name: 'Spy Satellites', icon: '🛰️', cost: 800000000, desc: '+20% attack, coup odds +15%, your bribes half as likely to be caught.' },
  station: { branch: 'space', tier: 3, group: 'x3', name: 'Orbital Space Station', icon: '🌐', cost: 2000000000, desc: 'Income x2, +15 stability, troop cap +50%.' },
  laser: { branch: 'space', tier: 3, group: 'x3', name: 'Orbital Laser Grid', icon: '🔆', cost: 2000000000, desc: 'Unlocks Orbital Strike: a beam from orbit erases any 6-tile area. No fallout.' },
  asteroid: { branch: 'space', tier: 4, name: 'Asteroid Mining', icon: '☄️', cost: 6000000000, desc: 'Income x4. Platinum from the belt.' },
  dyson: { branch: 'space', tier: 5, name: 'Dyson Swarm', icon: '☀️', cost: 10000000000, desc: 'Income x10 and troop growth x2. You own the sun.' },
  // Far Future: humanity three centuries on. Needs Spy Satellites to start.
  lattice: { branch: 'future', tier: 1, req: ['satellites'], name: 'Noosphere Lattice', icon: '🧠', cost: 30000000000, desc: 'Needs Spy Satellites. A neural mesh links every citizen to the state: +20 stability, no uprisings, decrees 30% cheaper.' },
  helion: { branch: 'future', tier: 2, group: 'f2', name: 'Helion Fusion Grid', icon: '⚛️', cost: 80000000000, desc: 'Star-in-a-bottle reactors. Income x6, and nuclear winter no longer touches your economy or growth.' },
  nanoforge: { branch: 'future', tier: 2, group: 'f2', name: 'Nanoforge Swarms', icon: '🦠', cost: 80000000000, desc: 'Self-building machines. Buildings 80% cheaper, towns grow 2x faster, troop cap +60%.' },
  gravlance: { branch: 'future', tier: 3, group: 'f3', name: 'Graviton Lance', icon: '🌀', cost: 200000000000, desc: 'Unlocks the Graviton Lance: a gravity beam that wipes a 7-tile area and gouges a permanent crater into the land.' },
  aegis: { branch: 'future', tier: 3, group: 'f3', name: 'Aegis Skyshield', icon: '🛡️', cost: 200000000000, desc: 'A climate dome over your land. Bad weather and nuclear winter cannot hurt you, natural disasters skip you, +30% defense.' },
  chronoflux: { branch: 'future', tier: 4, group: 'f4', name: 'Chronoflux Logistics', icon: '⏳', cost: 500000000000, desc: 'Supplies arrive before they are ordered. Fronts move 2x faster and your reserves fight at 60% strength instead of 25%.' },
  synthetic: { branch: 'future', tier: 4, group: 'f4', name: 'Synthetic Legions', icon: '🤖', cost: 500000000000, desc: 'Vat-grown android armies. Troop growth x3, troop cap x2, and you lose half as many troops on every front.' },
  genesis: { branch: 'future', tier: 5, name: 'Genesis Terraformer', icon: '🌋', cost: 1000000000000, desc: 'Unlocks Genesis: raise brand-new land out of the sea next to your coast. Also income +50%.' },
  // Robotics: automation that frees the economy from manpower, and robot divisions that need no recruits.
  assembly: { branch: 'robo', tier: 1, req: ['tax'], name: 'Assembly Automata', icon: '🦾', cost: 40000, desc: 'Needs Tax Collectors. Industrial robot arms: automation +15%. Every point of automation raises output per worker and adds income that needs no people. Jobless workers cost stability unless Healthcare and Police cushion them.' },
  cobots: { branch: 'robo', tier: 2, group: 'r2', name: 'Cobot Workforce', icon: '🤝', cost: 200000, desc: 'Robots that work beside people: automation +20%, and only 60% of the usual unemployment unrest.' },
  drones: { branch: 'robo', tier: 2, group: 'r2', name: 'Drone Swarms', icon: '🛸', cost: 200000, desc: 'Robot divisions begin rolling off the lines. Airstrikes 35% cheaper with +1 radius, and your air defense hits +15% more often.' },
  walkers: { branch: 'robo', tier: 3, group: 'r3', name: 'Ironclad Walker Corps', icon: '🤖', cost: 900000, desc: 'Big robot divisions that need no recruits. The more of your army is machine, the harder it hits (+25% at full share). Robots ignore famine, weather and nuclear winter, but nukes fry their circuits.' },
  lights: { branch: 'robo', tier: 3, group: 'r3', name: 'Lights-Out Factories', icon: '🏭', cost: 900000, desc: 'Factories with no one inside: automation +35%, buildings 30% cheaper.' },
  replicator: { branch: 'robo', tier: 4, group: 'r4', name: 'Von Neumann Foundries', icon: '🔁', cost: 4500000, desc: 'Factories that build factories. Robot output and robot divisions compound over ~3 minutes, up to x2.5.' },
  autonomous: { branch: 'robo', tier: 4, group: 'r4', name: 'Autonomous War Machines', icon: '☠️', cost: 4500000, desc: 'Robot divisions build themselves x2.5 faster, hold 50% more and fight +30%. Risk: with weak Police funding the machines may revolt and carve out a nation of their own.' },
  asimov: { branch: 'robo', tier: 4, group: 'r4', name: 'Asimov Protocols', icon: '📜', cost: 4500000, desc: 'Safe, shielded machines: no unemployment unrest, nukes destroy 70% fewer robots, +10 stability.' },
  singularity: { branch: 'robo', tier: 5, req: ['rocketry'], name: 'Machine Singularity', icon: '🌐', cost: 150000000, desc: 'Needs Rocketry. Automation +30%, robot output and robot divisions x2, research 20% cheaper.' },
  spies: { branch: 'shadow', tier: 1, name: 'Spy Network', icon: '🕵️', cost: 2000, desc: 'Bribes 30% cheaper, 30% faster' },
  media: { branch: 'shadow', tier: 2, name: 'State Media', icon: '📺', cost: 12000, desc: 'Decrees 25% cheaper, +stability' },
  counter: { branch: 'shadow', tier: 3, group: 's3', name: 'Secret Police', icon: '🔦', cost: 90000, desc: 'Enemy bribes on you get caught 3x more. +10 stability.' },
  deep: { branch: 'shadow', tier: 3, group: 's3', name: 'Deep State', icon: '🎭', cost: 90000, desc: 'Coup odds +20%, your bribes half as likely to be caught' },
  black: { branch: 'shadow', tier: 4, name: 'Black Budget', icon: '🗄️', cost: 600000, desc: 'All research 30% cheaper' },
};
export const BRANCHES = { eco: { name: 'Economy', color: '#e9c46a' }, mil: { name: 'Military', color: '#e76f51' }, navy: { name: 'Navy', color: '#4fb3ff' }, shadow: { name: 'Shadow State', color: '#9d8df1' }, space: { name: 'Space Age', color: '#7df9e8' }, future: { name: 'Far Future', color: '#ff7ad9' }, robo: { name: 'Robotics', color: '#f0a04b' } };
const ROUGH = [false, false, true, true, true, false, true]; // forest, hills, mountains, tundra

export const DECREES = {
  mercs: { name: 'Hire Mercenaries', icon: '💼', cost: 1200, cd: 200, infamy: 3, target: 'none', desc: 'Pay gold for an instant army: about 30% of your troop cap, more with more land.' },
  propaganda: { name: 'Propaganda Blitz', icon: '📢', cost: 900, cd: 450, infamy: 5, target: 'none', desc: 'Troop growth x1.8 for 25s. +15 stability.' },
  smuggle: { name: 'Sanctions Smuggling', icon: '🚢', cost: 800, cd: 600, infamy: 6, target: 'none', desc: 'Income x3 for 40s. 15% chance customs fine you half your treasury.' },
  martial: { name: 'Martial Law', icon: '🚨', cost: 800, cd: 600, infamy: 4, target: 'none', desc: 'For 20s: defense x2.2, enemy bribes 4x likelier to be caught, troop growth cut 60%.' },
  scorched: { name: 'Scorched Earth', icon: '🔥', cost: 800, cd: 300, infamy: 10, target: 'tile', desc: 'Torch your own land. Invaders pay 4x there for 30s.' },
  bribe: { name: 'Bribe Their Generals', icon: '💵', cost: 2000, cd: 400, infamy: 9, target: 'player', desc: 'Enemy border tiles defect with their garrison. Works better on unstable nations.' },
  coup: { name: 'Stage a Coup', icon: '🎭', cost: 4000, cd: 900, infamy: 14, target: 'player', desc: 'Topple their capital. Odds shown before you commit.' },
  betray: { name: 'Betray Ally', icon: '🗡️', cost: 0, cd: 300, infamy: 22, target: 'ally', desc: 'End an alliance, steal 10% of their gold, and hit them at double strength for 20s.' },
  nuke: { name: 'Nuclear Strike', icon: '☢️', cost: 250000, cd: 250, infamy: 30, target: 'tile', tech: 'nuke', desc: 'A bomber delivers it. Everything within 10 tiles is erased and irradiated for 60s.' },
  invade: { name: 'Naval Invasion', icon: '🚢', cost: 300, cd: 30, infamy: 0, target: 'tile', desc: 'Ship your send-% of reserves across the sea and land them at the coast you click.' },
  rebels: { name: 'Fund a Rebellion', icon: '✊', cost: 5000, cd: 900, infamy: 15, target: 'player', desc: 'Arm rebels inside a rival. A rebel nation allied to you rises in their land; bigger when they are unstable.' },
  shell: { name: 'Shore Bombardment', icon: '💣', cost: 60000, cd: 250, infamy: 12, target: 'tile', tech: 'battleships', desc: 'Shell an enemy coast within 25 tiles of your Naval Base: you take their land in a 5-tile radius.' },
  orbital: { name: 'Orbital Strike', icon: '🔆', cost: 400000, cd: 300, infamy: 18, target: 'tile', tech: 'laser', desc: 'A laser from orbit erases a 6-tile area instantly. No fallout.' },
  airstrike: { name: 'Airstrike', icon: '🛩️', cost: 3000, cd: 80, infamy: 3, target: 'tile', desc: 'Jets bomb a 3-tile area (4 with Air Power) after a short flight: kills troops there and on nearby fronts, may wreck buildings, and leaves the ground 40% easier to take for 20s. Bomb a volcano to sink it.' },
  gravlance: { name: 'Graviton Lance', icon: '🌀', cost: 1500000, cd: 400, infamy: 20, target: 'tile', tech: 'gravlance', desc: 'A gravity beam erases a 7-tile area and carves a permanent crater, maybe below sea level. No fallout.' },
  genesis: { name: 'Genesis', icon: '🌋', cost: 3000000, cd: 600, infamy: 0, target: 'tile', tech: 'genesis', desc: 'Raise a new island of your own from the sea. Click ocean within 12 tiles of your coast.' },
};

// National budget: a share of gross income ('spend') is diverted every second into five ministries.
// Each ministry builds an investment stock that decays ~2%/s, so only sustained funding keeps its effects.
// Effect level L: 0 = unfunded (mild malus), ~1 = a balanced budget, up to 4 when a ministry gets everything.
export const BUDGET = {
  military: { name: 'Military', icon: '🎖️', desc: 'Recruitment from the population, a higher mobilization ceiling, a little front power, cheaper airstrikes and air defense.' },
  health: { name: 'Healthcare', icon: '🏥', desc: 'Faster, steadier population growth and room to grow. Shrugs off pandemics, famine and nuclear winter; more wounded soldiers survive.' },
  infra: { name: 'Infrastructure', icon: '🏗️', desc: 'Roads, power and ports: more income, cheaper buildings and faster-moving fronts.' },
  research: { name: 'Research & Education', icon: '🎓', desc: 'Cheaper research and a slowly rising productivity bonus. Educated nations have fewer children.' },
  police: { name: 'Police & Intelligence', icon: '🕵️', desc: 'Stability, resistance to coups, bribes and uprisings.' },
};
export const BUDGET_KEYS = Object.keys(BUDGET);
export const BUDGET_PRESETS = {
  balanced: { name: 'Balanced', alloc: { military: 0.25, health: 0.2, infra: 0.2, research: 0.2, police: 0.15 } },
  war: { name: 'War Footing', alloc: { military: 0.5, health: 0.12, infra: 0.15, research: 0.08, police: 0.15 } },
  welfare: { name: 'Welfare State', alloc: { military: 0.1, health: 0.4, infra: 0.25, research: 0.15, police: 0.1 } },
  tech: { name: 'Tech Race', alloc: { military: 0.12, health: 0.15, infra: 0.2, research: 0.45, police: 0.08 } },
  iron: { name: 'Iron Fist', alloc: { military: 0.3, health: 0.1, infra: 0.1, research: 0.1, police: 0.4 } },
};
export const YEAR_TICKS = 2400; // one calendar year = 4 minutes, the same year the weather's seasons run on
export const START_YEAR = 2020;
const WORLD_POP_2020 = 7.8e9;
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
  [236, 64, 122], [121, 85, 72], [96, 125, 139], [205, 220, 57], [0, 188, 212], [255, 87, 34], [103, 58, 183], [139, 195, 74],
  [255, 193, 7], [63, 81, 181], [244, 143, 177], [0, 150, 136], [255, 152, 0], [158, 158, 158], [124, 179, 66], [41, 182, 246], [171, 71, 188]];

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
export const TOWN_MAX = 12;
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
};
export const DEPOSITS = {
  oil: { name: 'Oil Field', icon: '🛢️', mult: 1 },
  gold: { name: 'Gold Rush', icon: '⛏️', mult: 1.3 },
  rare: { name: 'Rare Earth Lode', icon: '💎', mult: 1.6 },
  uranium: { name: 'Uranium Vein', icon: '☢️', mult: 2 },
};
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
    this.year = START_YEAR;
    this.crises = []; this.deposits = []; this.nextWorldEvent = 0; this.nextDeposit = 0;
    this.spawnTicks = opts.spawnTicks ?? SPAWN_TICKS;
    this.usedNames = new Set();
    this.seedTowns(opts.towns ?? 130);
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

  // neutral towns sit on real cities, biggest first, spaced out so the map stays readable
  seedTowns(n) {
    let placed = 0;
    for (let k = 0; k < CITY_TILE.length && placed < n; k++) {
      const i = CITY_TILE[k]; const t = this.world.terrain[i];
      if (!t || t === T.ICE) continue;
      if (this.nearBuilding(i, 11)) continue;
      const pop = CITY_POP_K[k];
      const lvl = pop > 10000 ? 4 : pop > 4000 ? 3 : pop > 1500 ? 2 : 1;
      this.usedNames.add(k);
      this.buildings.set(i, { type: 'city', owner: -1, lvl, since: 0, name: CITY_NAMES[k], stash: Math.round((2000 + this.r() * 6000) * lvl * MONEY) });
      placed++;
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
      spawned: false, troops: 2500, gold: 40000, tiles: 0, capital: -1, doctrine: DOCTRINES[opts.doctrine] ? opts.doctrine : 'warlord',
      xp: 0, level: 1, combo: 0, comboTimer: 0, bestCombo: 0, infamy: 0, stability: 70, allies: [], allyReq: [],
      fx: {}, cd: {}, kills: 0, peak: 0, captured: 0, towns: 0, looted: 0, peakGold: 0, earned: 0, regions: [], built: { city: 0, fort: 0, bank: 0, port: 0, aa: 0 },
      cities: 0, banks: 0, forts: [], ports: [], aa: [], famine: 0, popLoss: 0, latSum: 0, sunk: 0, tech: [], nukes: 0, bribes: 0, aiNext: 0, aiMood: this.r(), incomeCache: 0,
      pop: 0, capSum: 0, peakPop: 0, starved: 0, popGrowth: 0, gross: 0, budget: { ...BUDGET_PRESETS.balanced.alloc }, spend: 0.35, inv: null,
      lv: { military: 1, health: 1, infra: 1, research: 1, police: 1 }, budgetNext: 0,
      auto: 0, robots: 0, robotIn: 0, replic: 0, armyPrev: 0, armyGain: 0, unrest: 0,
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
      op.latSum -= this.latRow[(i / this.W) | 0];
      if (o >= 0) this.warT[old < o ? old * MAX_PLAYERS + o : o * MAX_PLAYERS + old] = this.tick;
    }
    // people live on the land: a conquered tile brings its share of the loser's population (minus war losses)
    const c = this.tcap[i];
    let moved = 0;
    if (old >= 0) { const op = this.players[old]; if (op.capSum > 0) { moved = op.pop * Math.min(1, c / op.capSum); op.pop -= moved; } op.capSum = Math.max(0, op.capSum - c); if (op.capSum <= 0) op.pop = 0; }
    else moved = c * this.neutralFill();
    this.owner[i] = o;
    if (o >= 0) { const np = this.players[o]; np.capSum += c; np.pop += moved * (old >= 0 ? 0.97 : 1); }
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
    if (prev >= 0) this.unlinkBuilding(this.players[prev], b.type, i);
    this.buildingsDirty = true;
    if (b.type !== 'city' && o < 0) { this.buildings.delete(i); return; }
    b.owner = o; b.since = this.tick; b.capital = false;
    if (b.type === 'city') b.lvl = Math.max(1, b.lvl - 1);
    if (o < 0) return;
    const np = this.players[o];
    this.linkBuilding(np, b.type, i);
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

  linkBuilding(p, type, i) { if (type === 'city') p.cities++; else if (type === 'bank') p.banks++; else if (type === 'port') p.ports.push(i); else if (type === 'aa') p.aa.push(i); else p.forts.push(i); }
  unlinkBuilding(p, type, i) { if (type === 'city') p.cities--; else if (type === 'bank') p.banks--; else if (type === 'port') p.ports = p.ports.filter(f => f !== i); else if (type === 'aa') p.aa = p.aa.filter(f => f !== i); else p.forts = p.forts.filter(f => f !== i); }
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
      const base = (kind === 'airstrike' ? (this.has(n, 'flak') ? 0.6 : 0.45) : kind === 'nuke' ? 0.35 : 0.1) + (this.has(n, 'drones') ? 0.15 : 0);
      const pk = base * Math.pow(0.7, k); miss *= 1 - pk;
      const ok = this.r() < pk; if (ok) hits++; shots.push([site, ok]);
    });
    const cap = kind === 'airstrike' ? 0.85 : kind === 'nuke' ? 0.7 : 0.25;
    // keep the combined odds under the cap: thin out lucky volleys
    if (hits && 1 - miss > cap && this.r() > cap / (1 - miss)) { hits = 0; shots.forEach(x => x[1] = false); }
    for (const [site, shot] of shots.slice(0, 4)) this.emit({ type: 'flak', site, tile: s.tile, shot, kind, pid: p.id, def: o });
    const res = !hits ? 0 : kind === 'airstrike' ? (hits >= 2 || this.r() < 0.4 ? 2 : 1) : 2;
    if (res) this.emit({ type: 'intercept', pid: o, attacker: p.id, kind, tile: s.tile, full: res === 2 });
    return res;
  }
  isCoastal(i, r = 2) {
    const [x, y] = this.xy(i);
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= this.W || yy >= this.H) continue; if (!this.world.terrain[yy * this.W + xx]) return true; }
    return false;
  }
  addBuilding(pid, type, i, extra = {}) {
    const p = this.players[pid];
    this.buildings.set(i, { type, owner: pid, lvl: 1, since: this.tick, name: type === 'city' ? this.townName(i) : null, ...extra });
    this.linkBuilding(p, type, i);
    this.buildingsDirty = true;
  }
  removeBuilding(i) {
    const b = this.buildings.get(i); if (!b) return; this.buildings.delete(i); this.buildingsDirty = true;
    if (b.owner < 0) return;
    const p = this.players[b.owner];
    this.unlinkBuilding(p, b.type, i);
  }

  regionSecured(p, reg) {
    if (this.phase !== 'play') return;
    p.regions.push(reg);
    const total = this.world.regionTotal[reg];
    const gold = Math.round((500 + total * 25) * this.econScale(p));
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

  addXp(p, amount) {
    p.xp += amount;
    while (p.level < RANKS.length && p.xp >= xpForLevel(p.level)) {
      p.level++;
      const gold = Math.round(1500 * p.level * this.econScale(p));
      p.gold += gold; p.earned += gold;
      this.emit({ type: 'levelup', pid: p.id, level: p.level, rank: RANKS[p.level - 1], gold });
    }
  }

  spoils(p, reason, gold, troops) {
    gold = Math.round(gold); troops = Math.round(troops);
    p.gold += gold; p.earned += gold; p.looted += gold; p.troops += troops;
    this.emit({ type: 'spoils', pid: p.id, reason, gold, troops });
  }

  neutralFill() { return 1 + 0.008 * (this.year - START_YEAR); }
  mobCap(p) { return 0.16 + 0.04 * p.lv.military; }
  mobil(p) { return p.pop > 0 ? Math.min(1, Math.max(0, p.troops + this.frontTroops(p) - (p.robots || 0) - STANDING) * SOLDIERS / p.pop) : 0; }
  // soldiers who die were somebody: front losses come out of the population (healthcare saves some of the wounded)
  casualty(q, units) { if (!q || units <= 0) return; units *= 1 - this.robotShare(q); q.pop = Math.max(0, q.pop - units * SOLDIERS * 0.05 * (1 - Math.min(0.5, 0.12 * q.lv.health))); }
  healthRes(p) { return Math.min(0.6, 0.2 * p.lv.health); }
  cmdBudget(p, c) {
    const a = c.alloc || {}; let sum = 0; const out = {};
    for (const k of BUDGET_KEYS) { const v = Math.max(0, Math.min(1, +a[k] || 0)); out[k] = v; sum += v; }
    if (sum > 0) { for (const k of BUDGET_KEYS) out[k] /= sum; p.budget = out; }
    if (c.spend != null && isFinite(+c.spend)) p.spend = Math.max(0, Math.min(0.8, +c.spend));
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
  }
  budgetFx(p) {
    const L = p.lv, pc = v => Math.round(v * 100);
    return {
      military: `${sgn(pc(0.3 * (L.military - 1)))}% recruits · ${pc(this.mobCap(p))}% max mobilization · ${sgn(3 * (L.military - 1))}% front power`,
      health: `${sgn(0.35 * (L.health - 1), 2)}%/yr growth · −${pc(this.healthRes(p))}% plague & famine deaths`,
      infra: `${sgn(7 * (L.infra - 1))}% income · ${sgn(-pc(Math.max(-0.3, 0.07 * L.infra - 0.07)))}% build cost · ${sgn(6 * (L.infra - 1))}% front speed`,
      research: `${sgn(-pc(Math.max(-0.1, Math.min(0.5, 0.1 * L.research - 0.1))))}% tech cost · ${sgn(5 * (L.research - 1))}% productivity`,
      police: `${sgn(5 * (L.police - 1))} stability · ${sgn(15 * (L.police - 1))}% coup & uprising resistance`,
    };
  }
  // population: logistic growth through the demographic transition, from the 2020 baseline
  stepPopulation(p, townPop) {
    if (!p.alive || p.pop <= 0) { p.popGrowth = 0; return; }
    const L = p.lv;
    const K = p.capSum * (1.3 + 0.08 * L.health + 0.06 * L.infra) * this.neutralFill() + townPop * 0.5;
    const dev = Math.min(1, 0.12 * (L.research + L.infra) + p.tech.length * 0.025);
    let birth = 1.15 - 0.65 * dev + 0.35 * (L.health - 1);
    const mob = p.mobCache || 0; if (mob > 0.2) birth -= Math.min(1.5, (mob - 0.2) * 4);
    let r = birth > 0 ? birth * (1 - Math.pow(Math.min(1.5, p.pop / Math.max(1, K)), 2)) : birth;
    r += 0.4 * (p.stability - 50) / 50; // migration toward stable, prosperous nations
    r -= 1.5 * this.winterFor(p); // cold years: failed harvests, fewer births
    if (p.fx.plague > this.tick) r -= 6 * (1 - this.healthRes(p));
    p.popGrowth = r;
    p.pop = Math.max(0, p.pop * (1 + r / 100 / (YEAR_TICKS / 10)));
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
    return 16 * p.auto * (this.has(p, 'cobots') ? 0.6 : 1) * (1 - cushion);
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
    let m = STANDING + p.pop * this.mobCap(p) / SOLDIERS + p.cities * 1000;
    if (p.doctrine === 'warlord') m *= 1.1;
    if (this.has(p, 'draft')) m *= 1.4;
    if (this.has(p, 'station')) m *= 1.5;
    if (this.has(p, 'nanoforge')) m *= 1.6;
    if (this.has(p, 'synthetic')) m *= 2;
    // nobody can put more than ~35% of its people in uniform (vat-grown androids don't count)
    return Math.min(m, STANDING + p.cities * 1000 + p.pop * 0.35 / SOLDIERS * (this.has(p, 'synthetic') ? 2 : 1)) + this.robotCap(p);
  }
  growth(p) {
    const rc = this.robotCap(p), hum = p.troops + (p.frontCache || 0) - (p.robots || 0);
    let g = (3 + Math.pow(p.pop / POP_UNIT, 0.6) * 0.25 * (0.7 + 0.3 * p.lv.military) + p.cities * 1.5) * Math.max(0, 1 - hum / Math.max(1, this.maxTroops(p) - rc));
    if (this.has(p, 'draft')) g *= 1.4;
    if (this.has(p, 'industry')) g *= 1.3;
    if (this.has(p, 'dyson')) g *= 2;
    if (this.has(p, 'synthetic')) g *= 3;
    if (p.fx.propaganda > this.tick) g *= 1.8;
    if (p.fx.plague > this.tick) g *= 1 - 0.65 * (1 - this.healthRes(p));
    if (p.fx.harvest > this.tick) g *= 1.6;
    if (p.fx.martial > this.tick) g *= 0.4;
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
    if (p.fx.smuggle > this.tick) m *= 3;
    if (p.fx.plague > this.tick) m *= 1 - 0.25 * (1 - this.healthRes(p));
    if (p.fx.burning > this.tick) m *= 0.7;
    if (p.fx.drought > this.tick) m *= 0.75;
    for (const d of this.deposits) if (this.owner[d.tile] === p.id) m *= 1 + 0.3 * DEPOSITS[d.kind].mult;
    m *= this.weatherMult(p, this.weather.incomeMult(p)) * (1 - 0.35 * this.winterFor(p)) * (1 - 0.25 * (p.famine || 0));
    // ministries: infrastructure and an educated workforce; over-mobilization pulls workers out of the economy
    m *= 1 + 0.07 * (p.lv.infra - 1) + 0.05 * (p.lv.research - 1);
    const mob = p.mobCache || 0; if (mob > 0.25) m *= 1 - Math.min(0.3, (mob - 0.25) * 1.5);
    return m * (0.75 + p.stability / 280);
  }
  // Aegis Skyshield: weather can only help you; Helion/Aegis: nuclear winter skips you
  weatherMult(p, m) { return this.has(p, 'aegis') ? Math.max(1, m) : m; }
  winterFor(p) {
    if (this.winter <= 0 || this.has(p, 'helion') || this.has(p, 'aegis')) return 0;
    // the tropics keep some sun and growing season; the high north loses its summer entirely
    const lat = p.tiles ? p.latSum / p.tiles : 40;
    return Math.min(1, this.winter * (0.45 + 0.85 * Math.max(0, Math.min(1, (lat - 15) / 50))));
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
    };
  }
  // what a dollar of list price costs right now, given world inflation
  priceMult() { return MONEY * Math.pow(this.gdp, 0.8); }
  techCost(p, t) { return Math.round(TECHS[t].cost * MONEY * 0.6 * Math.pow(this.gdp, 0.75) * (this.has(p, 'black') ? 0.7 : 1) * Math.min(1.1, Math.max(0.5, 1.1 - 0.1 * p.lv.research)) * (this.has(p, 'singularity') ? 0.8 : 1)); }
  interestRate(p) { // per second
    if (!this.has(p, 'bank')) return 0;
    return (0.0015 + p.banks * 0.0003) * (this.has(p, 'mint') ? 2 : 1);
  }
  defenseMult(p, tile) {
    let d = 1;
    if (p.doctrine === 'strongman') d *= 1.25;
    if (p.fx.martial > this.tick) d *= 2.2;
    if (this.has(p, 'bunker')) d *= 1.4;
    if (this.has(p, 'flak')) d *= 1.15;
    if (this.has(p, 'aegis')) d *= 1.3;
    if (this.bombed[tile] > this.tick) d *= 0.6;
    if (this.has(p, 'rangers') && ROUGH[this.world.terrain[tile]]) d *= 1.4;
    const [x, y] = this.xy(tile);
    for (const f of p.forts) { const [fx, fy] = this.xy(f); if ((fx - x) ** 2 + (fy - y) ** 2 <= 64) { d *= 2; break; } }
    return d;
  }
  attackMult(p, target) {
    let a = 1;
    if (p.doctrine === 'warlord') a *= 1.15;
    if (this.has(p, 'artillery')) a *= 1.25;
    if (this.has(p, 'bunker')) a *= 0.9;
    if (this.has(p, 'satellites')) a *= 1.2;
    if (target >= 0 && p.fx['backstab' + target] > this.tick) a *= 2;
    return a;
  }

  // unit matchups: tanks rule open ground but bog down in rough terrain, rangers the opposite, air power is countered by flak
  terrainAttack(p, def, i) {
    const rough = ROUGH[this.world.terrain[i]];
    let m = 1;
    if (this.has(p, 'armor')) m *= rough ? 0.6 : 1.7;
    if (this.has(p, 'rangers') && rough) m *= 1.6;
    if (this.has(p, 'air')) m *= def && this.has(def, 'flak') ? 0.8 : 1.35;
    let wm = this.weatherMult(p, this.weather.attackMult(p, def, i));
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
        case 'build': return this.cmdBuild(p, c.b, c.tile | 0);
        case 'decree': return this.cmdDecree(p, c.d, c);
        case 'research': return this.cmdResearch(p, c.t);
        case 'budget': return this.cmdBudget(p, c);
        case 'buyTown': return this.cmdBuyTown(p, c.tile | 0);
        case 'respond': return this.cmdRespond(p, c.id | 0);
        case 'front': return this.cmdFront(p, c.target | 0, c.pct, c.tile);
        case 'withdraw': return this.cmdWithdraw(p, c.target | 0, c.pct ?? 1);
        case 'ally': return this.cmdAlly(p, c.target | 0);
        case 'allyAccept': return this.cmdAllyAccept(p, c.target | 0);
        case 'surrender': if (p.alive) this.eliminate(p, -1); return;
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
      const [x, y] = this.xy(i); let best = -1, bd = 10;
      for (const [j, b] of this.buildings) if (b.type === 'city' && b.owner < 0) { const [bx, by] = this.xy(j); const d = (bx - x) ** 2 + (by - y) ** 2; if (d < bd) { bd = d; best = j; } }
      if (best >= 0) i = best;
    }
    // remember the lvl of every neutral city we absorb so a re-pick can hand it back untouched
    this.disc(i, 4, j => { const b = this.buildings.get(j); if (b && b.owner < 0 && b.spawnLvl === undefined) b.spawnLvl = b.lvl; });
    this.claimDisc(p, i, 4); p.capital = i; p.spawned = true;
    const b = this.buildings.get(i);
    if (!b) { this.addBuilding(p.id, 'city', i, { lvl: 2, capital: true, spawnMade: true }); p.pop += METRO; p.capSum += METRO; }
    else { if (b.owner !== p.id) this.transferBuilding(i, b, p.id); b.capital = true; }
  }
  // undo a spawn: cities founded by the spawn vanish, absorbed neutral cities go back exactly as they were
  unspawn(p) {
    for (const [j, b] of [...this.buildings]) {
      if (b.owner !== p.id) continue;
      if (b.spawnMade || b.type !== 'city') { this.removeBuilding(j); continue; }
      this.unlinkBuilding(p, b.type, j);
      b.owner = -1; b.capital = false; if (b.spawnLvl !== undefined) b.lvl = b.spawnLvl; this.buildingsDirty = true;
    }
    for (let j = 0; j < this.N; j++) if (this.owner[j] === p.id) this.setOwner(j, -1);
    p.capital = -1; p.spawned = false; p.pop = 0; p.capSum = 0;
  }

  cmdSpawn(p, i) {
    if (this.phase !== 'spawn' || !this.isLand(i) || (this.owner[i] >= 0 && this.owner[i] !== p.id)) return;
    if (p.spawned) this.unspawn(p);
    this.plantCapital(p, i);
  }

  randomSpawn(p) {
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
    pct = Math.max(0.05, Math.min(1, pct || 0.3));
    const troops = Math.floor(p.troops * pct);
    if (troops < 10) return;
    const border = this.borderTiles(p.id, target);
    if (!border.length) return this.launchBoat(p, tile, troops);
    p.troops -= troops;
    this.startAttack(p, target, troops, tile, border);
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
    const q = this.players[target]; if (!q || !q.alive) { p.troops += troops; return; }
    const f = this.getFront(p.id, target, true);
    if (f.a === p.id) f.ta += troops; else f.tb += troops;
    f.refresh = 0; this.markWar(p.id, target);
    this.emit({ type: 'front', pid: p.id, target, troops, tile: aim });
  }
  cmdFront(p, target, pct, aim) {
    if (this.phase !== 'play' || !p.alive) return;
    const q = this.players[target]; if (!q || !q.alive || target === p.id || p.allies.includes(target)) return;
    const troops = Math.floor(p.troops * Math.max(0.05, Math.min(1, pct || 0.3)));
    if (troops < 10) return;
    p.troops -= troops;
    this.commitFront(p, target, troops, aim ?? -1);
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
      let lastKey = -1;
      for (let t = 0; t < c; t++) {
        const j = nbr[t], v = o[j]; if (v === w) continue;
        if (!ter[j]) { coast[w].push(j); continue; }
        if (v < 0) { neut[w].push(j); continue; }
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
  refreshFront(f) {
    const e = this.borders().pairs.get(this.frontKey(f.a, f.b));
    const bA = e ? e.a.filter(i => this.owner[i] === f.a) : [], bB = e ? e.b.filter(i => this.owner[i] === f.b) : [];
    f.bA = bA; f.bB = bB; f.refresh = this.tick + 25;
    const pick = (arr) => { const out = []; const n = Math.min(6, arr.length); for (let k = 0; k < n; k++) out.push(arr[Math.floor((k + 0.5) / n * arr.length)]); return out; };
    f.anch = pick(bA); f.anchB = pick(bB);
  }
  seizeEnemyTile(p, def, i, f, sideKey) {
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
    let pw = committed + p.troops * (this.has(p, 'chronoflux') ? 0.6 : 0.25);
    pw *= this.attackMult(p, q.id) * Math.max(0.97, 1 + 0.03 * (p.lv.military - 1));
    if (p.robots > 0) { const sh = this.robotShare(p); pw *= 1 + sh * ((this.has(p, 'walkers') ? 0.25 : 0) + (this.has(p, 'autonomous') ? 0.3 : 0)); }
    if (sample >= 0) pw *= this.terrainAttack(p, q, sample);
    return pw;
  }
  stepFronts() {
    const nb = [];
    for (const [k, f] of this.fronts) {
      const A = this.players[f.a], B = this.players[f.b];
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
      const lossA = (pB * 0.005 + 0.5) * (this.has(A, 'synthetic') ? 0.5 : 1), lossB = (pA * 0.005 + 0.5) * (this.has(B, 'synthetic') ? 0.5 : 1);
      const takeA = Math.min(f.ta, lossA); f.ta -= takeA; A.troops = Math.max(0, A.troops - (lossA - takeA) * 0.5);
      const takeB = Math.min(f.tb, lossB); f.tb -= takeB; B.troops = Math.max(0, B.troops - (lossB - takeB) * 0.5);
      this.casualty(A, lossA); this.casualty(B, lossB);
      A.lostRecent = (A.lostRecent || 0) + lossA * 0.02; B.lostRecent = (B.lostRecent || 0) + lossB * 0.02;
      const adv = (pA - pB) / (pA + pB + 1); f.adv = adv;
      const winA = adv > 0, W = winA ? A : B, L = winA ? B : A;
      if (Math.abs(adv) < 0.04 || (winA ? f.ta : f.tb) < 1) continue;
      let speed = (Math.abs(adv) - 0.02) * (1 + Math.sqrt(Math.min(f.bA.length, f.bB.length)) * 0.6);
      if (this.has(W, 'armor')) speed *= 1.35;
      if (this.has(W, 'chronoflux')) speed *= 2;
      speed *= Math.max(0.94, 1 + 0.06 * (W.lv.infra - 1));
      f.prog += speed;
      const list = winA ? f.bB : f.bA; let n = 0;
      while (f.prog >= 1 && list.length && n < 14) {
        let bi = -1, bc = 1e9;
        for (let t = 0; t < 6; t++) {
          const k2 = (this.r() * list.length) | 0, i = list[k2];
          if (this.owner[i] !== L.id || this.rad[i] > this.tick) continue;
          let c = TERRAIN_COST[this.world.terrain[i]] / this.terrainAttack(W, L, i) * (this.scorched[i] > this.tick && !(this.bombed[i] > this.tick) ? 4 : 1) * (0.8 + this.r() * 0.4);
          if (c < bc) { bc = c; bi = k2; }
        }
        if (bi < 0) { f.prog = 0; break; }
        const i = list[bi]; list[bi] = list[list.length - 1]; list.pop();
        f.prog -= Math.min(2.5, bc);
        this.seizeEnemyTile(W, L, i, f, winA ? 'lootA' : 'lootB'); n++;
        this.neighbors(i, nb);
        for (const j of nb) if (this.owner[j] === L.id && this.isLand(j)) list.push(j);
        (winA ? f.bA : f.bB).push(i);
        if (!L.alive) break;
      }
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
    if (target >= 0) { this.commitFront(p, target, troops, aim); return; }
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


  buildCost(p, type) {
    const b = BUILDINGS[type]; let c = b.base * Math.pow(b.mult, p.built[type]);
    if (p.doctrine === 'tycoon') c *= 0.8;
    if (this.has(p, 'industry')) c *= 0.6;
    if (this.has(p, 'nanoforge')) c *= 0.2;
    if (this.has(p, 'lights')) c *= 0.7;
    c *= Math.min(1.07, Math.max(0.7, 1.07 - 0.07 * p.lv.infra));
    if (type === 'aa') c *= Math.max(0.7, 1.08 - 0.08 * p.lv.military);
    return Math.round(c * this.priceMult());
  }

  cmdBuild(p, type, i) {
    if (this.phase !== 'play' || !BUILDINGS[type] || this.owner[i] !== p.id) return;
    const B = BUILDINGS[type];
    if (B.tech && !this.has(p, B.tech)) return;
    if (B.coastal && !this.isCoastal(i)) { this.emit({ type: 'toast', pid: p.id, msg: 'Naval Bases must be built on the coast.' }); return; }
    const cost = this.buildCost(p, type);
    if (p.gold < cost) return;
    if (this.nearBuilding(i, 4)) { this.emit({ type: 'toast', pid: p.id, msg: 'Too close to another building.' }); return; }
    p.gold -= cost; p.built[type]++;
    this.addBuilding(p.id, type, i);
    this.addXp(p, 15);
    this.emit({ type: 'build', pid: p.id, b: type, tile: i });
  }

  canResearch(p, t) {
    const T0 = TECHS[t]; if (!T0 || this.has(p, t)) return false;
    if (T0.group && p.tech.some(x => TECHS[x].group === T0.group)) return false; // fork already decided
    if (T0.tier > 1 && !p.tech.some(x => TECHS[x].branch === T0.branch && TECHS[x].tier === T0.tier - 1)) return false;
    if (T0.req && !T0.req.every(x => this.has(p, x))) return false;
    return true;
  }
  cmdResearch(p, t) {
    if (!p.alive || !this.canResearch(p, t)) return;
    const cost = this.techCost(p, t); if (p.gold < cost) return;
    p.gold -= cost; p.tech.push(t);
    this.addXp(p, 40 * TECHS[t].tier);
    if (t === 'media') p.stability = Math.min(100, p.stability + 15);
    if (t === 'counter') p.stability = Math.min(100, p.stability + 10);
    if (t === 'station') p.stability = Math.min(100, p.stability + 15);
    if (t === 'lattice') p.stability = Math.min(100, p.stability + 20);
    this.emit({ type: 'tech', pid: p.id, t });
  }

  decreeCost(p, d) {
    const D = DECREES[d];
    let c = D.cost * this.priceMult();
    if (p.doctrine === 'strongman') c *= 0.75;
    if (this.has(p, 'media')) c *= 0.75;
    if (this.has(p, 'lattice')) c *= 0.7;
    if (d === 'mercs' && p.doctrine === 'warlord') c *= 0.7;
    if (d === 'bribe' && (p.doctrine === 'spymaster' || this.has(p, 'spies'))) c *= 0.7;
    if (d === 'nuke' && this.has(p, 'rocketry')) c *= 0.5;
    if (d === 'airstrike') c *= Math.max(0.7, 1.08 - 0.08 * p.lv.military) * (this.has(p, 'drones') ? 0.65 : 1);
    // decrees also cost some seconds of income so they stay meaningful as the economy explodes
    const secs = { mercs: 40, propaganda: 25, smuggle: 20, martial: 25, scorched: 20, bribe: 45, coup: 90, betray: 0, nuke: 120, doomsday: 300, shell: 60, orbital: 120, rebels: 70, invade: 2, airstrike: 15, gravlance: 150, genesis: 120 }[d];
    return Math.round(Math.max(c, c * 0.5 + (p.baseInc || 0) * secs));
  }

  coupOdds(p, tgt) {
    const ratio = p.tiles / Math.max(1, tgt.tiles);
    return Math.max(0.1, Math.min(0.85, 0.25 + ratio * 0.08 + (70 - tgt.stability) / 150 - (tgt.fx.martial > this.tick ? 0.25 : 0) + (this.has(p, 'deep') ? 0.2 : 0) + (this.has(p, 'satellites') ? 0.15 : 0) + (tgt.infamy > 50 ? 0.1 : 0)) * Math.max(0.5, Math.min(1.15, 1.15 - 0.15 * tgt.lv.police)));
  }

  cmdDecree(p, d, c) {
    const D = DECREES[d];
    if (!D || this.phase !== 'play' || !p.alive) return;
    if (D.tech && !this.has(p, D.tech)) return;
    if ((p.cd[d] || 0) > this.tick) return;
    if (d === 'doomsday' && this.doomsday) return;
    const cost = this.decreeCost(p, d);
    if (p.gold < cost) return;
    const tgt = this.players[c.target | 0];
    if (D.target === 'player' && (!tgt || !tgt.alive || tgt.id === p.id || p.allies.includes(tgt.id))) return;
    if (D.target === 'ally' && (!tgt || !p.allies.includes(tgt.id))) return;
    if (d === 'scorched' && this.owner[c.tile | 0] !== p.id) return;
    if (d === 'nuke' && (!this.isLand(c.tile | 0) || p.capital < 0)) return;
    if (d === 'doomsday' && p.capital < 0) return;
    if (d === 'invade') {
      const i = c.tile | 0;
      if (!this.isLand(i) || this.owner[i] === p.id || (this.owner[i] >= 0 && p.allies.includes(this.owner[i]))) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick a coast that is not yours or an ally\'s.' }); return; }
      const troops = Math.floor(p.troops * Math.max(0.05, Math.min(1, c.pct || 0.3)));
      if (troops < 10) { this.emit({ type: 'toast', pid: p.id, msg: 'Not enough reserves to embark.' }); return; }
      if (p.gold < cost) return;
      if (!this.launchBoat(p, i, troops)) return;
      p.gold -= cost; p.cd[d] = this.tick + D.cd;
      return;
    }
    if (d === 'rebels' && (tgt.tiles < 80 || this.players.length >= MAX_PLAYERS - 2 || this.players.filter(q => q.rebel && q.alive).length >= 5)) { this.emit({ type: 'toast', pid: p.id, msg: 'No room for a rebellion there right now.' }); return; }
    if (d === 'orbital' && !this.isLand(c.tile | 0)) return;
    if ((d === 'airstrike' || d === 'gravlance') && (!this.isLand(c.tile | 0) || (this.owner[c.tile | 0] >= 0 && p.allies.includes(this.owner[c.tile | 0])))) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick land that is not an ally\'s.' }); return; }
    if (d === 'genesis' && !this.genesisValid(p, c.tile | 0)) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick open ocean within 12 tiles of your coast.' }); return; }
    if (d === 'shell' && !this.shellValid(p, c.tile | 0)) { this.emit({ type: 'toast', pid: p.id, msg: 'Pick an enemy coast within 25 tiles of one of your Naval Bases.' }); return; }
    p.gold -= cost; p.cd[d] = this.tick + D.cd;
    p.infamy = Math.min(100, p.infamy + D.infamy);
    const ev = { type: 'decree', pid: p.id, d, target: tgt?.id ?? -1, ok: true, cost };
    switch (d) {
      case 'mercs': { const n = Math.round(this.maxTroops(p) * 0.3 + p.tiles * 2 + 2000); p.troops += n; ev.troops = n; break; }
      case 'rebels': Object.assign(ev, this.raiseRebels(p, tgt, cost)); break;
      case 'propaganda': p.fx.propaganda = this.tick + 250; p.stability = Math.min(100, p.stability + 15); break;
      case 'smuggle':
        if (this.r() < 0.15) { const fine = Math.round(p.gold * 0.5); p.gold -= fine; ev.ok = false; ev.fine = fine; }
        else p.fx.smuggle = this.tick + 400;
        break;
      case 'martial': p.fx.martial = this.tick + 200; p.stability = Math.min(100, p.stability + 10); break;
      case 'scorched': {
        const i = c.tile | 0; const [cx, cy] = this.xy(i); const until = this.tick + 300;
        for (let y = cy - 8; y <= cy + 8; y++) for (let x = cx - 8; x <= cx + 8; x++) {
          if (x < 0 || y < 0 || x >= this.W || y >= this.H || (x - cx) ** 2 + (y - cy) ** 2 > 64) continue;
          const j = y * this.W + x; if (this.owner[j] === p.id) { this.scorched[j] = until; this.changed.push(j); }
        }
        ev.tile = i; break;
      }
      case 'bribe': {
        if (tgt.fx.martial > this.tick) { ev.ok = false; ev.msg = 'Martial law: their generals refused your money.'; break; }
        const border = this.borderTiles(p.id, tgt.id);
        const q = border.slice(); let n = 0; const nb = []; const seen = new Set(q);
        const max = Math.round(80 * (1.4 - tgt.stability / 100));
        while (q.length && n < max) {
          const k = (this.r() * Math.min(q.length, 6)) | 0; const i = q.splice(k, 1)[0];
          if (this.owner[i] !== tgt.id) continue;
          this.setOwner(i, p.id); n++;
          this.neighbors(i, nb); for (const j of nb) if (!seen.has(j) && this.owner[j] === tgt.id) { seen.add(j); q.push(j); }
        }
        const stolen = Math.round(tgt.troops * 0.08); tgt.troops -= stolen; p.troops += stolen;
        tgt.stability = Math.max(0, tgt.stability - 5);
        ev.tiles = n; this.checkElim(tgt, p.id); break;
      }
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
        } else { ev.ok = false; p.infamy = Math.min(100, p.infamy + 10); tgt.troops += 1500; tgt.stability = Math.min(100, tgt.stability + 10); }
        break;
      }
      case 'betray': {
        p.allies = p.allies.filter(a => a !== tgt.id); tgt.allies = tgt.allies.filter(a => a !== p.id);
        const loot = Math.round(tgt.gold * 0.1 + 1500 * this.priceMult()); tgt.gold = Math.max(0, tgt.gold - loot); p.gold += loot; p.earned += loot; ev.loot = loot;
        p.fx['backstab' + tgt.id] = this.tick + 200; this.addXp(p, 80); break;
      }
      case 'nuke': {
        p.nukes++;
        const s = { id: this.nextId++, pid: p.id, from: p.capital, tile: c.tile | 0, at: this.tick + (this.has(p, 'rocketry') ? 16 : NUKE_FLIGHT), r: 10, icbm: this.has(p, 'rocketry') };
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
      case 'airstrike': {
        const i = c.tile | 0; const from = this.nearestOwn(p, i);
        const s = { id: this.nextId++, pid: p.id, kind: 'air', from, tile: i, at: this.tick + 20, r: (this.has(p, 'air') ? 4 : 3) + (this.has(p, 'drones') ? 1 : 0) };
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
      case 'doomsday': {
        this.doomsday = { pid: p.id, tile: p.capital, at: this.tick + 600 };
        this.emit({ type: 'doomArm', pid: p.id, tile: p.capital, at: this.doomsday.at });
        break;
      }
    }
    this.emit(ev);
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
      if (b && b.type !== 'city' && b.owner >= 0 && this.r() < 0.3 * m) { this.removeBuilding(j); wrecked++; }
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
    if (q.fx.martial > this.tick) risk *= 4;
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
    p.infamy = Math.min(100, p.infamy + 6);
    this.ops.push({ pid: p.id, tile: i, target: info.owner, start: this.tick, end: this.tick + info.ticks, risk: info.risk, price: info.price, name: info.name });
    this.emit({ type: 'opStart', pid: p.id, tile: i, name: info.name, target: info.owner, ticks: info.ticks });
  }
  stepOps() {
    this.ops = this.ops.filter(op => {
      const p = this.players[op.pid], b = this.buildings.get(op.tile);
      if (!p.alive || !b || b.owner !== op.target) { this.emit({ type: 'opFail', pid: op.pid, tile: op.tile, name: op.name, why: 'gone' }); return false; }
      const q = this.players[op.target];
      if (this.tick % 10 === 0 && this.r() < op.risk) {
        p.infamy = Math.min(100, p.infamy + 8);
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

  // ---------------- tick ----------------
  step() {
    this.tick++;
    if (this.phase === 'spawn') {
      if (this.tick >= this.spawnTicks) {
        for (const p of this.players) if (!p.spawned) this.randomSpawn(p);
        this.phase = 'play';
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
      const growEvery = (bo && this.has(bo, 'oil') ? 200 : 400) / (bo && this.has(bo, 'nanoforge') ? 2 : 1);
      if (t - b.since >= growEvery && b.lvl < TOWN_MAX && (bo ? this.winterFor(bo) <= 0.5 : this.winter <= 0.5)) { b.lvl++; b.since = t; this.buildingsDirty = true; if (b.owner >= 0) this.emit({ type: 'townUp', pid: b.owner, lvl: b.lvl, name: b.name }); }
      if (b.owner >= 0) { townInc[b.owner] += townIncome(b.lvl); townPop[b.owner] += 120000 * Math.pow(1.45, b.lvl); }
      else b.stash = (b.stash || 0) + townIncome(b.lvl) * 0.05 * MONEY * this.gdp;
    }
    for (const p of this.players) {
      if (!p.alive) continue;
      if (t % 10 === p.id % 10) { p.frontCache = this.frontTroops(p); p.mobCache = p.pop > 0 ? Math.min(1, Math.max(0, p.troops + p.frontCache - p.robots - STANDING) * SOLDIERS / p.pop) : 0; this.stepPopulation(p, townPop[p.id] || 0); this.stepRobots(p); }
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
      // the budget: gross income x1.3 (the whole economy), of which 'spend' goes to the ministries
      const gross = inc * 1.3; p.gross = gross;
      this.stepBudget(p, gross);
      const net = gross * (1 - p.spend);
      p.baseInc = net;
      p.incomeCache = net + interest;
      p.gold += p.incomeCache / 10; p.earned += p.incomeCache / 10;
      if (p.gold > p.peakGold) p.peakGold = p.gold;
      p.infamy = Math.max(0, p.infamy - 0.012);
      const base = (this.has(p, 'media') ? 80 : 70) + 5 * (p.lv.police - 1) - p.infamy * 0.4 - (this.has(p, 'printer') ? 8 : 0) + (this.has(p, 'lattice') ? 20 : 0) + (this.has(p, 'asimov') ? 10 : 0) - p.unrest;
      p.stability += (base - p.stability) * 0.002 - Math.min(2, (p.lostRecent || 0) * 0.004) - (p.famine || 0) * 0.015;
      p.stability = Math.max(0, Math.min(100, p.stability)); p.lostRecent = 0;
      if (p.combo > 0 && --p.comboTimer <= 0) { if (p.combo >= 25) this.emit({ type: 'comboEnd', pid: p.id, combo: p.combo }); p.combo = 0; }
      if (p.capital < 0 && p.tiles > 0) this.relocateCapital(p);
      if (p.stability < 25 && !this.has(p, 'lattice') && this.r() < (25 - p.stability) / 25 * 0.004 / (0.5 + 0.5 * p.lv.police) && p.tiles > 60) this.uprising(p);
    }
    this.stepAttacks();
    if (t % 2 === 0) this.stepFronts();
    this.stepBoats();
    this.stepOps();
    if (this.phase === 'play') this.stepWorld();
    this.strikes = this.strikes.filter(s => {
      const p = this.players[s.pid];
      if (!s.aaDone && t >= s.at - (s.kind === 'air' ? 4 : 8)) {
        s.aaDone = true;
        const res = this.aaIntercept(p, s, s.kind === 'air' ? 'airstrike' : s.icbm ? 'icbm' : 'nuke');
        if (res === 2) return false; // shot down
        if (res === 1) s.mult = 0.3;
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
      p.famine = Math.max(0, (w - 0.3) / 0.7);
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
        else cost *= 4;
        if (this.scorched[i] > this.tick && !(this.bombed[i] > this.tick)) cost *= 4;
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
      let cost = TERRAIN_COST[this.world.terrain[i]] * (def >= 0 ? (2 + this.players[def].troops / Math.max(1, this.players[def].tiles) * 1.1) * this.defenseMult(this.players[def], i) : 4);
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

  // a rebel nation splits off from tgt's heartland, armed and allied to the sponsor
  raiseRebels(p, tgt, funds) {
    let tile = -1, bd = -1;
    const [cx, cy] = tgt.capital >= 0 ? this.xy(tgt.capital) : [0, 0];
    for (let k = 0; k < 40; k++) {
      const i = this.randomTileOf(tgt); if (i < 0) break;
      const [x, y] = this.xy(i); const d = (x - cx) ** 2 + (y - cy) ** 2 + this.r() * 50;
      if (d > bd) { bd = d; tile = i; }
    }
    if (tile < 0) return { ok: false };
    const reg = this.world.region[tile];
    const place = reg ? this.world.regions[reg - 1].name : 'the Frontier';
    const names = ['Liberation Front', 'People\'s Army', 'Free Republic', 'Resistance', 'Revolutionary Guard'];
    let name = place + ' ' + names[(this.r() * names.length) | 0];
    if (name.length > 40) name = 'Free ' + place;
    const q = this.addPlayer(name, { bot: true, doctrine: 'warlord' });
    if (!q) return { ok: false };
    q.rebel = true; q.sponsor = p.id;
    const r = Math.round(4 + (100 - tgt.stability) / 14);
    let n = 0;
    this.disc(tile, r, j => { if (this.owner[j] === tgt.id && j !== tgt.capital) { this.setOwner(j, q.id); n++; } });
    if (!n) { q.alive = false; return { ok: false }; }
    q.spawned = true; q.capital = tile;
    const b = this.buildings.get(tile);
    if (b && b.type === 'city') { if (b.owner !== q.id) this.transferBuilding(tile, b, q.id); b.capital = true; }
    else this.addBuilding(q.id, 'city', tile, { lvl: 1, capital: true });
    const lost = Math.round(tgt.troops * Math.min(0.3, n / Math.max(1, tgt.tiles + n) * 2));
    tgt.troops -= lost;
    q.troops = 3000 + n * 45 + lost; q.gold = Math.round(funds * 0.4);
    q.tech = tgt.tech.filter(t => TECHS[t].branch === 'mil' && TECHS[t].tier <= 2);
    q.allies.push(p.id); p.allies.push(q.id);
    q.aiNext = this.tick + 10; q.aiMood = 0.1;
    tgt.stability = Math.max(0, tgt.stability - 10);
    this.checkElim(tgt, q.id);
    return { ok: true, tile, rebel: q.id, tiles: n, name };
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
  stepWorld() {
    const t = this.tick;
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
      if (c.kind === 'hurricane') this.disc(c.tile, 10, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') { b.lvl = Math.max(1, b.lvl - 2); this.buildingsDirty = true; } });
      this.emit({ type: 'crisisFail', pid: c.pid, kind: c.kind, tile: c.tile });
      return false;
    });
  }
  worldEvent(p) {
    const roll = this.r();
    if (roll < 0.55) {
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
      const avail = Object.keys(TECHS).filter(k => this.canResearch(p, k)).sort((a, b) => TECHS[a].cost - TECHS[b].cost);
      if (!avail.length) return;
      const k = avail[0]; p.tech.push(k);
      this.emit({ type: 'wevent', kind: 'breakthrough', pid: p.id, tile: p.capital, t: k });
      this.emit({ type: 'tech', pid: p.id, t: k });
    } else {
      const rivals = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.troops > 1000);
      if (!rivals.length) return;
      const q = rivals[(this.r() * rivals.length) | 0];
      const n = Math.round(q.troops * 0.15); q.troops -= n; p.troops += n;
      this.emit({ type: 'wevent', kind: 'defectors', pid: p.id, from: q.id, tile: p.capital, troops: n });
    }
  }
  disaster(p, kind) {
    const t = this.tick; let tile = -1; const extra = {};
    if (kind === 'quake') {
      tile = this.randomTileOf(p, i => this.world.terrain[i] === T.HILLS || this.world.terrain[i] === T.MOUNTAIN);
      if (tile < 0) tile = this.randomTileOf(p);
      if (tile < 0) return;
      let razed = 0;
      this.disc(tile, 6, j => {
        const b = this.buildings.get(j);
        if (b && b.owner === p.id) {
          if (b.type === 'city') { b.lvl = Math.max(1, b.lvl - 2); this.buildingsDirty = true; razed++; }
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
        const b = this.buildings.get(j); if (b && b.type === 'port') this.removeBuilding(j);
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
      tile = this.randomTileOf(p, i => this.isCoastal(i, 1));
      if (tile < 0) return this.disaster(p, 'drought');
      let hit = 0;
      this.disc(tile, 10, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') { b.lvl = Math.max(1, b.lvl - 1); hit++; this.buildingsDirty = true; } });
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
  }
  cmdRespond(p, id) {
    const c = this.crises.find(x => x.id === id && x.pid === p.id); if (!c || p.gold < c.cost) return;
    p.gold -= c.cost;
    this.crises = this.crises.filter(x => x !== c);
    if (c.kind === 'quake') { p.stability = Math.min(100, p.stability + 15); p.troops *= 1.08; }
    if (c.kind === 'tsunami') for (const j of c.lost || []) if (this.owner[j] === -1) this.setOwner(j, p.id);
    if (c.kind === 'wildfire') { p.fx.burning = 0; this.disc(c.tile, 6, j => { if (this.scorched[j] > this.tick) { this.scorched[j] = 0; this.changed.push(j); } }); p.stability = Math.min(100, p.stability + 5); }
    if (c.kind === 'plague') { p.fx.plague = 0; p.stability = Math.min(100, p.stability + 8); }
    if (c.kind === 'drought') { p.fx.drought = 0; p.stability = Math.min(100, p.stability + 5); }
    if (c.kind === 'volcano') { p.troops *= 1.1; this.disc(c.tile, 5, j => { if (this.scorched[j] > this.tick) { this.scorched[j] = 0; this.changed.push(j); } }); }
    if (c.kind === 'hurricane') this.disc(c.tile, 10, j => { const b = this.buildings.get(j); if (b && b.owner === p.id && b.type === 'city') { b.lvl = Math.min(TOWN_MAX, b.lvl + 1); this.buildingsDirty = true; } });
    this.addXp(p, 50);
    this.emit({ type: 'crisisFixed', pid: p.id, kind: c.kind, tile: c.tile, cost: c.cost });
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

  botBudget(p) {
    if (this.tick < p.budgetNext) return;
    p.budgetNext = this.tick + 250 + ((this.r() * 100) | 0);
    let k = 'balanced';
    if (p.fx.plague > this.tick || p.famine > 0.2) k = 'welfare';
    else if (p.stability < 35) k = 'iron';
    else if (this.enemiesOf(p).length) k = 'war';
    else if (p.tiles > 2000 && this.r() < 0.6) k = 'tech';
    p.budget = { ...BUDGET_PRESETS[k].alloc };
    p.spend = k === 'war' ? 0.45 : k === 'tech' ? 0.4 : 0.35;
  }
  botThink(p) {
    this.botBudget(p);
    const max = this.maxTroops(p);
    // reach out to human players who fight the same enemy
    if (this.r() < 0.01 && p.allies.length < 4) {
      for (const h of this.players) {
        if (h.bot || !h.alive || !h.spawned || h.id === p.id || p.allies.includes(h.id) || h.allyReq.includes(p.id) || (this.allyCd.get(this.frontKey(p.id, h.id)) || 0) > this.tick) continue;
        const ctx = this.allyCtx(h, p);
        if (ctx.commonEnemy && !ctx.atWar && allyOdds(h, p, ctx).odds > 0.55) { this.cmdAlly(p, h.id); this.allyCd.set(this.frontKey(p.id, h.id), this.tick + 900); break; }
      }
    }
    // air defense: one umbrella over the capital, then over contested fronts
    if (this.r() < 0.04 && p.aa.length < 1 + p.tiles / 2500 && p.gold > this.buildCost(p, 'aa') * 2) {
      let spot = -1;
      if (!p.aa.length && p.capital >= 0) spot = p.capital;
      else for (const f of this.fronts.values()) { if ((f.a === p.id || f.b === p.id) && (f.ta + f.tb) > 0) { const mine = f.a === p.id ? f.bA : f.bB; if (mine.length) { spot = mine[(this.r() * mine.length) | 0]; break; } } }
      if (spot >= 0) {
        const [sx, sy] = this.xy(spot);
        for (let k = 0; k < 30; k++) {
          const x = sx + Math.round((this.r() - 0.5) * 16), y = sy + Math.round((this.r() - 0.5) * 16); if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
          const i = y * this.W + x; if (this.owner[i] === p.id && !this.buildings.has(i) && !this.nearBuilding(i, 4)) { this.cmdBuild(p, 'aa', i); break; }
        }
      }
    }
    const avail = Object.keys(TECHS).filter(t => this.canResearch(p, t)).map(t => [t, TECHS[t].cost * (0.85 + this.r() * 0.3) * (TECHS[t].branch === 'robo' ? (p.roboBias ??= 0.6 + this.r() * 1.4) : 1)]).sort((a, b) => a[1] - b[1]).map(x => x[0]);
    if (avail.length && p.gold > this.techCost(p, avail[0]) * 1.5 && this.r() < 0.5) this.cmdResearch(p, avail[0]);
    if (p.gold > 6000 * this.priceMult() && this.r() < 0.3) {
      const type = this.has(p, 'ships') && p.ports.length < 4 && this.r() < 0.3 ? 'port' : this.r() < 0.55 ? 'city' : (this.r() < 0.5 ? 'bank' : 'fort');
      if (p.gold > this.buildCost(p, type) * 1.3) for (let k = 0; k < 40; k++) { const i = (this.r() * this.N) | 0; if (this.owner[i] === p.id && !this.nearBuilding(i, 6) && (type !== 'port' || this.isCoastal(i))) { this.cmdBuild(p, type, i); break; } }
    }
    if (!p.rebel && this.r() < 0.025 && p.gold > this.decreeCost(p, 'rebels') * 2.5 && (p.cd.rebels || 0) <= this.tick) {
      const foes = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && !q.rebel && q.tiles > 120 && (q.tiles > p.tiles * 0.6 || this.attacks.some(a => a.a === q.id && a.t === p.id)));
      if (foes.length) this.cmdDecree(p, 'rebels', { target: foes[(this.r() * foes.length) | 0].id });
    }
    if (this.r() < 0.12 && p.gold > this.decreeCost(p, 'mercs') * 2) this.cmdDecree(p, this.r() < 0.6 ? 'mercs' : 'propaganda', {});
    // bots fear nuclear winter: they rarely go nuclear, and almost never once the sky is already dark
    if (this.has(p, 'nuke') && this.r() < (this.winter > 0.4 ? 0.002 : 0.01) && p.gold > this.decreeCost(p, 'nuke') * 1.5 && this.enemiesOf(p).length) {
      const foes = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.capital >= 0).sort((a, b) => b.tiles - a.tiles);
      if (foes[0]) this.cmdDecree(p, 'nuke', { tile: foes[0].capital });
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
    if (this.has(p, 'laser') && this.r() < 0.04 && p.gold > this.decreeCost(p, 'orbital') * 1.5) {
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
    if (this.has(p, 'gravlance') && this.r() < 0.03 && p.gold > this.decreeCost(p, 'gravlance') * 1.5) {
      const foes = this.players.filter(q => q.alive && q.id !== p.id && !p.allies.includes(q.id) && q.capital >= 0).sort((a, b) => b.tiles - a.tiles);
      if (foes[0]) this.cmdDecree(p, 'gravlance', { tile: foes[0].capital });
    }
    if (this.has(p, 'genesis') && this.r() < 0.02 && p.gold > this.decreeCost(p, 'genesis') * 1.5 && (p.cd.genesis || 0) <= this.tick) {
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
    if (p.troops < max * (0.25 + p.aiMood * 0.3)) return;
    const bi = this.borders(), seen = new Map();
    for (const [o, j] of bi.seen[p.id] || []) if (this.players[o]?.alive && !p.allies.includes(o) && this.owner[j] === o) seen.set(o, j);
    const nl = bi.neut[p.id] || []; let neutral = 0, neutralTile = -1;
    for (let k = 0; k < 12 && nl.length; k++) { const j = nl[(this.r() * nl.length) | 0]; if (this.owner[j] === -1 && !(this.rad[j] > this.tick)) { neutral = nl.length; neutralTile = j; break; } }
    if (seen.size && this.r() < 0.06) {
      for (const [i, b] of this.buildings) {
        if (b.type === 'city' && seen.has(b.owner) && !b.capital) { const info = this.townPrice(p, i); if (info && p.gold > info.price * 2) { this.cmdBuyTown(p, i); break; } }
      }
    }
    if (neutral > 0 && (seen.size === 0 || this.r() < 0.7)) { this.cmdAttack(p, neutralTile, 0.35 + this.r() * 0.25); return; }
    if (seen.size) {
      let best = -1, score = -1e9;
      for (const [o, j] of seen) {
        const q = this.players[o];
        const s = -q.troops / Math.max(1, q.tiles) + q.infamy * 0.08 + (q.bot ? 0 : 1.2) + this.r() * 3;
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

  checkVictory() {
    if (this.phase !== 'play') return;
    const alive = this.players.filter(p => p.alive);
    // outright conquest (55% of all land), or clear dominance: 35% of the world and 1.4x anyone else
    const ranked = [...alive].sort((a, b) => b.tiles - a.tiles);
    const top = ranked[0], second = ranked[1];
    const win = alive.find(p => p.tiles >= this.landTotal * WIN_SHARE) ||
      (top && top.tiles >= this.landTotal * 0.35 && (!second || top.tiles >= second.tiles * 1.4) ? top : null);
    let group = null;
    if (!win && alive.length && alive.every(p => alive.every(q => q === p || p.allies.includes(q.id)))) group = alive;
    if (win || group) {
      this.phase = 'over';
      const winners = win ? [win.id] : group.map(p => p.id);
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
      tiles: p.tiles, capital: p.capital, doctrine: p.doctrine, xp: Math.floor(p.xp), level: p.level, combo: p.combo, bestCombo: p.bestCombo,
      infamy: Math.round(p.infamy), stability: Math.round(p.stability), allies: p.allies, allyReq: p.allyReq, fx: p.fx, cd: p.cd, kills: p.kills, peak: p.peak, captured: p.captured,
      towns: p.towns, looted: Math.floor(p.looted), earned: Math.floor(p.earned), peakGold: Math.floor(p.peakGold), regions: p.regions.length, maxTroops: Math.floor(this.maxTroops(p)),
      income: Math.round(p.incomeCache), interest: this.interestRate(p), growth: +(this.growth(p) * 10).toFixed(1), built: p.built, tech: p.tech, cities: p.cities, banks: p.banks, nukes: p.nukes, bribes: p.bribes, ports: p.ports.length, aa: p.aa.length, famine: +(p.famine || 0).toFixed(2), popLoss: +(p.popLoss || 0).toFixed(3), pop: Math.round(p.pop), popGrowth: +p.popGrowth.toFixed(1), front,
      mobil: +(p.pop > 0 ? Math.min(100, Math.max(0, p.troops + front - (p.robots || 0) - STANDING) * SOLDIERS / p.pop * 100) : 0).toFixed(1), recruits: Math.max(0, Math.round((this.maxTroops(p) - this.robotCap(p) - (p.troops + front - (p.robots || 0))) * SOLDIERS)), year: +this.year.toFixed(1),
      auto: +(p.auto * 100).toFixed(1), robots: Math.round(p.robots || 0), robotInflow: +((p.robotIn || 0) * 10).toFixed(1), robotCap: Math.round(this.robotCap(p)), unrest: +(p.unrest || 0).toFixed(1), replic: +(p.replic || 0).toFixed(2),
      budget: p.budget, spend: p.spend, inv: p.inv ? Object.fromEntries(BUDGET_KEYS.map(k => [k, +p.inv[k].toPrecision(3)])) : null, lv: Object.fromEntries(BUDGET_KEYS.map(k => [k, +p.lv[k].toFixed(2)])),
      bfx: p.bot ? null : this.budgetFx(p), upkeep: Math.round((p.gross || 0) * p.spend * p.budget.military), gross: Math.round(p.gross || 0),
      tanks: this.has(p, 'armor') ? Math.round((p.troops + front) * SOLDIERS / 40000) : 0, planes: this.has(p, 'air') ? Math.round((p.troops + front) * SOLDIERS / 80000) : 0, sunk: p.sunk, gdp: +this.gdp.toFixed(4),
      prices: p.bot ? null : { b: Object.fromEntries(Object.keys(BUILDINGS).map(k => [k, this.buildCost(p, k)])), d: Object.fromEntries(Object.keys(DECREES).map(k => [k, this.decreeCost(p, k)])), t: Object.fromEntries(Object.keys(TECHS).map(k => [k, this.techCost(p, k)])) },
    };
  }
  buildingList() { return [...this.buildings].map(([i, b]) => [i, b.type, b.owner, b.lvl || 1, b.name || '', b.capital ? 1 : 0]); }
  snapshot() {
    return {
      tick: this.tick, phase: this.phase, spawnTicks: this.spawnTicks,
      owner: this.owner, players: this.players.map(p => this.playerView(p)),
      buildings: this.buildingList(), winner: this.winner,
      scorched: this.flagList(this.scorched), rad: this.flagList(this.rad), doomsday: this.doomsday,
      winter: this.winter, weather: this.weather.snapshot(), terr: this.terrain.snapshot(), volcanoes: this.terrain.volcanoList(),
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
      fronts: [...this.fronts.values()].map(f => [f.id, f.a, f.b, Math.floor(f.ta), Math.floor(f.tb), Math.round(f.adv * 100), f.anch, f.anchB || [], f.last]),
      ops: this.ops.map(o => [o.pid, o.tile, o.start, o.end, o.target]),
      buildings: this.buildingsDirty ? this.buildingList() : null,
      doomsday: this.doomsday, winner: this.winner, winter: +this.winter.toFixed(3), year: +this.year.toFixed(2),
      weather: this.weather.delta(), terr: this.terrain.delta(), volcanoes: this.tick % 10 === 0 ? this.terrain.volcanoList() : null,
      crises: this.crises.map(c => [c.id, c.pid, c.kind, c.tile, c.cost, c.deadline]),
      deposits: this.deposits.map(d => [d.tile, d.kind, d.until, d.holder]),
    };
    this.buildingsDirty = false;
    return d;
  }
}

// player views are big (81 nations): send every 3rd tick, or at once when one of these changes a nation
const PV_EVENTS = new Set(['ally', 'allyReq', 'allyReply', 'elim', 'tech', 'capital', 'decree', 'build', 'city', 'victory', 'start', 'levelup', 'opWin', 'uprising', 'townBought', 'crisisFixed', 'rebels', 'intercept', 'landSink', 'landRise', 'machineRevolt', 'emp']);
export function comboMult(c) { return c >= 1000 ? 20 : c >= 500 ? 10 : c >= 200 ? 5 : c >= 75 ? 3 : c >= 25 ? 2 : 1; }
