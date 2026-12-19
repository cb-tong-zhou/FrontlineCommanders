// In the name of Freedom: the science system.
// Science points (SP) are earned every second. One shared pool: a draw deals three discoveries from both
// Military (expansion: armies, fronts, weapons) and Society (running what you hold); you keep one.
// Every pick makes the next draw a little pricier. Eras open once the calendar reaches their year AND you
// hold enough discoveries. Repeatable programmes give a fixed bonus each time and never crowd out more
// than one card of a draw.
//
// Effects: TECHS[k].fx holds numeric effects. Keys in ADDITIVE are summed; every other key multiplies (1 + v).
// Several classic technologies keep their ids because the simulation applies their special rules directly.

export const FIELDS = {
  mil: { name: 'Military Science', short: 'Military', color: '#ff7b5c', icon: '⚔️', blurb: 'Expansion: armies, fronts, air power and the weapons that end wars.' },
  soc: { name: 'Society & Integration', short: 'Society', color: '#5cc8ff', icon: '🏛️', blurb: 'Running what you hold: economy, science, stability, cities and people.' },
};
export const ERAS = [
  { name: 'Uprising', years: '2000+', year: 2000, picks: 0, color: '#c9d4e8' },
  { name: 'Information Age', years: '2012+', year: 2000 + 4 * 365 / 120, picks: 5, color: '#9fe0b4' },
  { name: 'Automation', years: '2027+', year: 2000 + 9 * 365 / 120, picks: 11, color: '#ffd37a' },
  { name: 'Orbital', years: '2046+', year: 2000 + 15 * 365 / 120, picks: 18, color: '#ffa36b' },
  { name: 'Post-Human', years: '2067+', year: 2000 + 22 * 365 / 120, picks: 26, color: '#ff7ad9' },
  { name: 'Stellar', years: '2091+', year: 2000 + 30 * 365 / 120, picks: 35, color: '#b39dff' },
];
export const ADDITIVE = new Set(['stab', 'pop', 'coup', 'airR', 'aaHit', 'evade', 'sciFlat']);

const t = (field, era, name, icon, desc, fx = {}, extra = {}) => ({ field, era, name, icon, desc, fx, ...extra });

export const TECHS = {
  // ================= MILITARY · era 1: Uprising (2000s) =================
  draft: t('mil', 1, 'Conscription', '🪖', 'Troop cap and troop growth +40%.'),
  militia: t('mil', 1, 'Rebel Militias', '✊', 'Taking Directorate land costs 25% fewer troops.', { expand: 0.25 }),
  logistics: t('mil', 1, 'Field Logistics', '🚚', 'Fronts advance 25% faster.', { fspd: 0.25 }),
  artillery: t('mil', 1, 'Artillery', '💥', '+25% attack power everywhere.'),
  medic: t('mil', 1, 'Combat Medics', '⛑️', 'Front losses -20%.', { loss: -0.2 }),
  trenches: t('mil', 1, 'Entrenchment', '🪏', 'Defense +20%.', { def: 0.2 }),
  guerrilla: t('mil', 1, 'Guerrilla Doctrine', '🌿', 'Your troops hit the Directorate 30% harder, attacking and defending.', { regime: 0.3 }),
  radar: t('mil', 1, 'Radar Networks', '📡', 'Unlocks the Air Defense city improvement. Your air defense hits 10% more often.', { aaHit: 0.1 }),
  ships: t('mil', 1, 'Shipyards', '⚓', 'Unlocks the Naval Base city improvement. Transports sail 50% faster.'),

  // ================= MILITARY · era 2: Information Age (2008+) =================
  armor: t('mil', 2, 'Armored Divisions', '🚜', 'Tanks. Fronts move 35% faster. +70% attack on plains and desert, -40% in mountains, hills, forest and tundra.', {}, { group: 'm3' }),
  rangers: t('mil', 2, 'Mountain Rangers', '🏔️', 'Elite infantry. +60% attack and +40% defense in mountains, hills, forest and tundra.', {}, { group: 'm3' }),
  air: t('mil', 2, 'Air Power', '✈️', '+35% attack on any terrain, faster landings, bigger airstrikes. Against enemies with Flak: -20% instead.', {}, { group: 'm3' }),
  jets: t('mil', 2, 'Jet Squadrons', '🛩️', 'Airstrikes cost 25% less and fly faster.', { airCost: -0.25 }),
  motorized: t('mil', 2, 'Motorized Infantry', '🛻', 'Fronts advance 30% faster, expansion 15% cheaper.', { fspd: 0.3, expand: 0.15 }),
  sappers: t('mil', 2, 'Combat Engineers', '🧰', 'Rough terrain costs your armies 25% less. +10% attack.', { rough: 0.25, atk: 0.1 }),
  blitz: t('mil', 2, 'Blitzkrieg Doctrine', '⚡', 'When a front is clearly won (40%+ advantage) it advances 50% faster.', {}, { flag: 'blitz' }),
  destroyers: t('mil', 2, 'Destroyer Screens', '🚢', 'Your Naval Bases sink 40% of enemy troops sailing within 16 tiles (base: 15%).'),
  nightops: t('mil', 2, 'Night Operations', '🌙', '+12% attack, and bad weather hurts your attacks half as much.', { atk: 0.12 }, { flag: 'allweather' }),
  insurgency: t('mil', 2, 'Insurgent Networks', '🕸️', 'Directorate land costs 20% fewer troops.', { expand: 0.2 }, { flag: 'appeal2' }),

  // ================= MILITARY · era 3: Automation (2020+) =================
  flak: t('mil', 3, 'Flak Network', '🎯', 'Enemies with Air Power attack you at -20% instead of +35%. +15% defense. Air defense covers 18 tiles.', {}, { group: 'm4' }),
  bunker: t('mil', 3, 'Bunker Lines', '🧱', '+40% defense everywhere, but -10% attack.', {}, { group: 'm4' }),
  drones: t('mil', 3, 'Drone Swarms', '🛸', 'Robot divisions begin rolling off the lines. Airstrikes 35% cheaper with +1 radius, air defense +15% hits.', {}, { group: 'r2' }),
  bombers: t('mil', 3, 'Strategic Bombers', '✈️', 'Long-range bombers: airstrikes +1 radius and +30% damage. A step toward nuclear delivery.', { airR: 1, airDmg: 0.3 }, { req: ['jets'] }),
  fission: t('mil', 3, 'Nuclear Physics', '⚛️', 'The first step on the road to the bomb. +10% income from reactors.', { inc: 0.1 }, { req: ['artillery'] }),
  special: t('mil', 3, 'Special Forces', '🎖️', '+10% attack, and +25% against the Directorate.', { atk: 0.1, regime: 0.25 }),
  precision: t('mil', 3, 'Precision Munitions', '🎯', 'Airstrikes +50% damage and 50% more likely to wreck city improvements.', { airDmg: 0.5 }, { flag: 'precision' }),
  netwar: t('mil', 3, 'Cyber Warfare', '💻', 'Hacked command networks: +10% attack.', { atk: 0.1 }, { flag: 'netwar' }),
  carriers: t('mil', 3, 'Carrier Groups', '🛩️', 'Landings cost half the troops, and enemy navies sink half as many of your troops.', {}, { req: ['ships'] }),
  walkers: t('mil', 3, 'Ironclad Walker Corps', '🤖', 'Big robot divisions that need no recruits. The more of your army is machine, the harder it hits (+25% at full share). Robots ignore famine, weather and nuclear winter, but nukes fry their circuits.', {}, { group: 'r3' }),

  // ================= MILITARY · era 4: Orbital (2035+) =================
  enrich: t('mil', 4, 'Uranium Enrichment', '☢️', 'Weapons-grade material. The last step before a nuclear arsenal.', {}, { req: ['fission'] }),
  nuke: t('mil', 4, 'Nuclear Arsenal', '💣', 'Unlocks nuclear strikes delivered by bomber. Every nuke darkens the sky for the whole world.', {}, { req: ['enrich', 'bombers'] }),
  satellites: t('mil', 4, 'Spy Satellites', '🛰️', '+20% attack, and airstrikes and missiles hit 15% harder.', { airDmg: 0.15 }),
  battleships: t('mil', 4, 'Battleship Fleet', '⛴️', 'Unlocks Shore Bombardment: shell any enemy coast within 25 tiles of your Naval Bases.', {}, { req: ['ships'] }),
  subs: t('mil', 4, 'Submarine Wolfpacks', '🦈', 'Your Naval Bases hit transports up to 30 tiles away, sink 10% more and steal 3% of the victim\'s gold.', {}, { group: 'n4', req: ['ships'] }),
  marines: t('mil', 4, 'Amphibious Marines', '🪖', 'Landings seize a 3-tile beachhead and attack at +50%.', {}, { group: 'n4', req: ['ships'] }),
  exo: t('mil', 4, 'Powered Exoskeletons', '🦿', '+20% attack and front losses -15%.', { atk: 0.2, loss: -0.15 }),
  railguns: t('mil', 4, 'Railgun Artillery', '🔩', '+25% attack.', { atk: 0.25 }),
  stealth: t('mil', 4, 'Stealth Airframes', '🦇', 'Enemy air defense is 50% less likely to touch your airstrikes and bombers.', { evade: 0.5 }),
  hypersonic: t('mil', 4, 'Hypersonic Strike', '🚀', 'Airstrikes and bombers arrive twice as fast. +10% attack.', { atk: 0.1 }, { flag: 'hyper' }),

  // ================= MILITARY · era 5: Post-Human (2055+) =================
  rocketry: t('mil', 5, 'ICBM Rocketry', '🚀', 'Nukes ride true ICBMs: hard for air defenses to intercept.', {}, { req: ['nuke'] }),
  laser: t('mil', 5, 'Orbital Laser Grid', '🔆', 'Unlocks Orbital Strike: a beam from orbit erases any 6-tile area. No fallout.', {}, { req: ['satellites'] }),
  autonomous: t('mil', 5, 'Autonomous War Machines', '☠️', 'Robot divisions build themselves x2.5 faster, hold 50% more and fight +30%. Risk: with weak Police funding the machines may revolt.', {}, { group: 'r4', req: ['walkers'] }),
  plasma: t('mil', 5, 'Plasma Weaponry', '🔥', '+30% attack.', { atk: 0.3 }),
  shields: t('mil', 5, 'Personal Energy Shields', '🛡️', '+35% defense and front losses -20%.', { def: 0.35, loss: -0.2 }),
  nanodrones: t('mil', 5, 'Nanodrone Clouds', '🌫️', 'Fronts advance 40% faster and expansion costs 25% less.', { fspd: 0.4, expand: 0.25 }),
  skyhook: t('mil', 5, 'Orbital Drop Troops', '🪂', 'Transports land almost at once (x3 speed) and landings attack +50%.', { boat: 2 }, { flag: 'drop' }),

  // ================= MILITARY · era 6: Stellar (2075 onward) =================
  gravlance: t('mil', 6, 'Graviton Lance', '🌀', 'Unlocks the Graviton Lance: a gravity beam that wipes a 7-tile area and gouges a permanent crater.', {}, { group: 'f3' }),
  aegis: t('mil', 6, 'Aegis Skyshield', '🛡️', 'A climate dome over your land. Bad weather and nuclear winter cannot hurt you, natural disasters skip you, +30% defense.', {}, { group: 'f3' }),
  chronoflux: t('mil', 6, 'Chronoflux Logistics', '⏳', 'Supplies arrive before they are ordered. Fronts move 2x faster and reserves fight at 60% strength instead of 25%.', {}, { group: 'f4' }),
  synthetic: t('mil', 6, 'Synthetic Legions', '🤖', 'Vat-grown android armies. Troop growth x3, troop cap x2, half the losses on every front.', {}, { group: 'f4' }),
  genesis: t('mil', 6, 'Genesis Terraformer', '🌋', 'Unlocks Genesis: raise brand-new land out of the sea next to your coast. Income +50%.'),
  omega: t('mil', 6, 'Omega Doctrine', 'Ω', 'Total war perfected: +25% attack, fronts 50% faster.', { atk: 0.25, fspd: 0.5 }),
  antimatter: t('mil', 6, 'Antimatter Warheads', '✴️', 'Airstrikes hit 3x harder with +2 radius.', { airDmg: 2, airR: 2 }, { req: ['bombers'] }),

  // ================= SOCIETY · era 1: Uprising (2000s) =================
  tax: t('soc', 1, 'Tax Collectors', '🧾', '+30% income.'),
  schools: t('soc', 1, 'Public Schools', '🏫', 'Science +20%.', { sci: 0.2 }),
  radio: t('soc', 1, 'Free Radio', '📻', '+6 stability.', { stab: 6 }),
  agri: t('soc', 1, 'Green Revolution', '🌾', 'Population growth +0.3%/yr and famine 30% milder.', { pop: 0.3 }, { flag: 'agri' }),
  clinics: t('soc', 1, 'Field Clinics', '🩺', 'Population growth +0.2%/yr, plagues 30% milder.', { pop: 0.2 }, { flag: 'clinics' }),
  civil: t('soc', 1, 'Civil Administration', '🗂️', 'Conquered land settles in faster: towns grow 15% faster, +4 stability.', { town: 0.15, stab: 4 }),
  rails: t('soc', 1, 'National Railways', '🚂', 'Income +10%, fronts 10% faster. Unlocks the Rail Hub building.', { inc: 0.1, fspd: 0.1 }),
  bank: t('soc', 1, 'Central Bank', '🏦', 'Treasury earns 0.15%/s interest (more with Financial Districts).', {}, { group: 'e2' }),
  war: t('soc', 1, 'War Economy', '💰', 'Plunder and town loot +60%.', {}, { group: 'e2' }),
  media: t('soc', 1, 'Free Press', '📰', 'Strikes and invasions 25% cheaper, +stability.'),

  // ================= SOCIETY · era 2: Information Age (2008+) =================
  merchant: t('soc', 2, 'Merchant Marine', '📦', 'Each Naval Base pays 4x trade income.'),
  assembly: t('soc', 2, 'Assembly Automata', '🦾', 'Industrial robot arms: automation +15%. Automation raises output per worker and adds income that needs no people. Jobless workers cost stability unless Healthcare and Police cushion them.'),
  universities: t('soc', 2, 'Research Universities', '🎓', 'Science +25%, Universities give 50% more.', { sci: 0.25 }, { flag: 'univ' }),
  spies: t('soc', 2, 'Intelligence Bureau', '🕵️', 'Agents inside the Directorate: your troops hit it 15% harder. +3 stability.', { regime: 0.15, stab: 3 }),
  counter: t('soc', 2, 'Counterintelligence', '🔦', 'Defense +10% and +10 stability.', { def: 0.1 }, { group: 's3' }),
  deep: t('soc', 2, 'Deep State', '🎭', 'Military orders 20% cheaper. +8 stability.', { stab: 8, decCost: -0.2 }, { group: 's3' }),
  urban: t('soc', 2, 'Urban Planning', '📐', 'City improvements 25% cheaper, cities grow 25% faster.', { impCost: -0.25, town: 0.25 }),
  internet: t('soc', 2, 'The Internet', '🌐', 'Science +25%, income +10%.', { sci: 0.25, inc: 0.1 }),
  welfare: t('soc', 2, 'Social Safety Net', '🤲', '+5 stability, unemployment unrest halved, population growth +0.2%/yr.', { stab: 5, unrest: -0.5, pop: 0.2 }),
  census: t('soc', 2, 'National Census', '📊', 'Better taxes and recruiting: income +15%, troop growth +10%.', { inc: 0.15, growth: 0.1 }),

  // ================= SOCIETY · era 3: Automation (2020+) =================
  printer: t('soc', 3, 'Money Printer', '🖨️', 'Income x2, but stability drifts 8 lower.'),
  oil: t('soc', 3, 'Oil Monopoly', '🛢️', 'Towns grow twice as fast.', {}, { group: 'e4' }),
  industry: t('soc', 3, 'Heavy Industry', '🏭', 'City improvements 40% cheaper, troop growth +30%.', {}, { group: 'e4' }),
  cobots: t('soc', 3, 'Cobot Workforce', '🤝', 'Robots that work beside people: automation +20%, and only 60% of the usual unemployment unrest.', {}, { group: 'r2' }),
  lights: t('soc', 3, 'Lights-Out Factories', '🏭', 'Factories with no one inside: automation +35%, improvements 30% cheaper.', {}, { group: 'r3' }),
  genomics: t('soc', 3, 'Genomics', '🧬', 'Population growth +0.4%/yr, plagues half as deadly.', { pop: 0.4 }, { flag: 'genomics' }),
  greengrid: t('soc', 3, 'Renewable Grid', '🔋', 'Income +20%, and nuclear winter hurts your economy half as much.', { inc: 0.2 }, { flag: 'greengrid' }),
  black: t('soc', 3, 'Grand Research Fund', '🗄️', 'Science +30%.', { sci: 0.3 }),
  ml: t('soc', 3, 'Machine Learning', '🧠', 'Science +35%, income +10%.', { sci: 0.35, inc: 0.1 }),
  federal: t('soc', 3, 'Federal Integration', '🗺️', '+10 stability, uprisings half as likely, annexing a whole region pays double.', { stab: 10 }, { flag: 'federal' }),

  // ================= SOCIETY · era 4: Orbital (2035+) =================
  mint: t('soc', 4, 'Global Reserve Currency', '💵', 'Income x3, interest x2.', {}, { req: ['bank'] }),
  station: t('soc', 4, 'Orbital Space Station', '🌐', 'Income x2, +15 stability, troop cap +50%. Unlocks the Spaceport building.'),
  replicator: t('soc', 4, 'Von Neumann Foundries', '🔁', 'Factories that build factories. Robot output and robot divisions compound over ~3 minutes, up to x2.5.', {}, { group: 'r4' }),
  asimov: t('soc', 4, 'Asimov Protocols', '📜', 'Safe, shielded machines: no unemployment unrest, nukes destroy 70% fewer robots, +10 stability.', {}, { group: 'r4' }),
  fusion: t('soc', 4, 'Fusion Power', '☀️', 'Income x2.', { inc: 1 }, { req: ['fission'] }),
  vertical: t('soc', 4, 'Vertical Farms', '🥬', 'Room for 30% more people, and famine 60% milder.', { popcap: 0.3 }, { flag: 'vertical' }),
  smartcity: t('soc', 4, 'Smart Cities', '🏙️', 'City improvements 30% cheaper, towns grow 30% faster, +5 stability.', { impCost: -0.3, town: 0.3, stab: 5 }),
  quantum: t('soc', 4, 'Quantum Computing', '🔮', 'Science +50%.', { sci: 0.5 }),

  // ================= SOCIETY · era 5: Post-Human (2055+) =================
  asteroid: t('soc', 5, 'Asteroid Mining', '☄️', 'Income x4. Platinum from the belt.', {}, { req: ['station'] }),
  singularity: t('soc', 5, 'Machine Singularity', '🌐', 'Automation +30%, robot output and robot divisions x2, science +25%.', { sci: 0.25 }),
  lattice: t('soc', 5, 'Noosphere Lattice', '🧠', 'A neural mesh links every citizen: +20 stability, no uprisings, strikes 30% cheaper.'),
  helion: t('soc', 5, 'Helion Fusion Grid', '⚛️', 'Star-in-a-bottle reactors. Income x6, and nuclear winter no longer touches your economy or growth.', {}, { group: 'f2' }),
  nanoforge: t('soc', 5, 'Nanoforge Swarms', '🦠', 'Self-building machines. Improvements 80% cheaper, towns grow 2x faster, troop cap +60%.', {}, { group: 'f2' }),
  longevity: t('soc', 5, 'Longevity Therapy', '💊', 'Population growth +0.5%/yr, +8 stability.', { pop: 0.5, stab: 8 }),
  arcology: t('soc', 5, 'Arcologies', '🌆', 'Room for 50% more people. Unlocks the Arcology building.', { popcap: 0.5 }),

  // ================= SOCIETY · era 6: Stellar (2075 onward) =================
  dyson: t('soc', 6, 'Dyson Swarm', '☀️', 'Income x10 and troop growth x2. You own the sun.', {}, { req: ['asteroid'] }),
  postscarcity: t('soc', 6, 'Post-Scarcity Economy', '♾️', 'Income x3, +15 stability.', { inc: 2, stab: 15 }),
  upload: t('soc', 6, 'Digital Consciousness', '💠', 'Science x2.', { sci: 1 }),
  harmony: t('soc', 6, 'Planetary Harmony', '🕊️', 'Unrest vanishes: +20 stability, strikes 30% cheaper, troop growth +30%.', { stab: 20, decCost: -0.3, growth: 0.3 }),
  terraform: t('soc', 6, 'Climate Engineering', '🌍', 'Weather can only help you and nuclear winter fades 3x faster from your skies.', {}, { flag: 'terraform' }),
};
// automation: hand routine work to the state
TECHS.bureau = t('soc', 3, 'Planning Bureau', '📋', 'Unlocks automatic science: the bureau draws and keeps discoveries for you (toggle in Science).', {}, { flag: 'autosci', key: true });
TECHS.technocracy = t('soc', 4, 'Technocratic Cabinet', '🤖', 'Unlocks the automatic budget: taxes and ministries adjust themselves to the situation (toggle in Budget).', {}, { flag: 'autobud', key: true });
TECHS.nuke.key = true; TECHS.rails.key = true; TECHS.universities.key = true;
// repeatable programmes: a fixed bonus every time you take one (up to 10 times each)
const rp = (field, name, icon, desc, fx) => ({ ...t(field, 1, name, icon, desc, fx), repeat: true, max: 10 });
Object.assign(TECHS, {
  r_drill: rp('mil', 'Military Drills', '🎯', 'Repeatable: +5% attack.', { atk: 0.05 }),
  r_works: rp('mil', 'Defensive Works', '🧱', 'Repeatable: +5% defense.', { def: 0.05 }),
  r_supply: rp('mil', 'Supply Lines', '📦', 'Repeatable: fronts 6% faster.', { fspd: 0.06 }),
  r_recruit: rp('mil', 'Recruitment Drive', '📣', 'Repeatable: troop cap and troop growth +5%.', { cap: 0.05, growth: 0.05 }),
  r_fiscal: rp('soc', 'Fiscal Reform', '💹', 'Repeatable: +5% income.', { inc: 0.05 }),
  r_health: rp('soc', 'Public Health Drive', '🩺', 'Repeatable: population growth +0.1%/yr, room for 3% more people.', { pop: 0.1, popcap: 0.03 }),
  r_grant: rp('soc', 'Research Grants', '🧪', 'Repeatable: +6% science.', { sci: 0.06 }),
  r_civic: rp('soc', 'Civic Education', '🗳️', 'Repeatable: +2 stability.', { stab: 2 }),
});
// retired from the draw: the bureau and the cabinet are now earned by playing (see the sim's perks),
// and the Graviton Lance and Genesis were removed from the game
for (const k of ['bureau', 'technocracy', 'gravlance', 'genesis']) TECHS[k].off = true;
export const TECH_KEYS = Object.keys(TECHS).filter(k => !TECHS[k].off);

// legacy tree names some old UI code asks for
export const BRANCHES = Object.fromEntries(Object.entries(FIELDS).map(([k, f]) => [k, { name: f.short, color: f.color }]));

// ---- effect aggregation (cached per owner, rebuilt when its tech list grows) ----
function fxCache(p) {
  const list = p.tech || [];
  if (p._fx && p._fx.n === list.length) return p._fx;
  const m = {}, s = {}, flags = new Set();
  for (const k of list) {
    const T = TECHS[k]; if (!T) continue;
    if (T.flag) flags.add(T.flag);
    for (const [key, v] of Object.entries(T.fx || {})) {
      if (ADDITIVE.has(key)) s[key] = (s[key] || 0) + v;
      else m[key] = (m[key] ?? 1) * (1 + v);
    }
  }
  Object.defineProperty(p, '_fx', { value: { n: list.length, m, s, flags }, writable: true, configurable: true, enumerable: false });
  return p._fx;
}
export const fxm = (p, k) => fxCache(p).m[k] ?? 1;
export const fxs = (p, k) => fxCache(p).s[k] ?? 0;
export const hasFlag = (p, f) => fxCache(p).flags.has(f);

// ---- availability: one shared pool ----
export function picksAll(p) { return (p.tech || []).length; }
// kept for older callers: the field argument no longer matters
export function picksIn(p) { return picksAll(p); }
export function repCount(p, k) { let n = 0; for (const x of p.tech || []) if (x === k) n++; return n; }
export function eraOpen(p, field, era, year) {
  const E = ERAS[era - 1]; if (!E) return false;
  return year >= E.year && picksAll(p) >= E.picks;
}
// highest open era (1..6)
export function eraOf(p, field, year) { let e = 1; for (let k = 2; k <= ERAS.length; k++) if (eraOpen(p, field, k, year)) e = k; return e; }
export function techAvailable(p, k, year) {
  const T = TECHS[k]; if (!T || T.off) return false;
  if (T.repeat) return repCount(p, k) < T.max;
  if ((p.tech || []).includes(k)) return false;
  if (T.group && (p.tech || []).some(x => TECHS[x]?.group === T.group)) return false;
  if (T.req && !T.req.every(x => (p.tech || []).includes(x))) return false;
  return eraOpen(p, T.field, T.era, year);
}
export function availableIn(p, field, year) { return TECH_KEYS.filter(k => techAvailable(p, k, year)); }
// why a discovery is not on the table yet (for the codex)
export function techBlock(p, k, year) {
  const T = TECHS[k]; if (!T) return 'Unknown';
  if (T.repeat) return repCount(p, k) >= T.max ? 'Maxed out' : '';
  if ((p.tech || []).includes(k)) return '';
  if (T.group && (p.tech || []).some(x => TECHS[x]?.group === T.group)) { const o = p.tech.find(x => TECHS[x]?.group === T.group); return `Closed: you chose ${TECHS[o].name}, a rival path.`; }
  const E = ERAS[T.era - 1], n = picksAll(p), out = [];
  if (year < E.year) out.push(`opens in ${Math.round(E.year)}`);
  if (n < E.picks) out.push(`needs ${E.picks - n} more discoveries`);
  if (T.req && !T.req.every(x => (p.tech || []).includes(x))) out.push('needs ' + T.req.filter(x => !(p.tech || []).includes(x)).map(x => TECHS[x].name).join(' + '));
  return out.join(' · ');
}
// SP price of the next draw: rises a little with every discovery you keep
export const DRAW_BASE = 70;
export function drawCost(p) { return Math.round(DRAW_BASE * Math.pow(1.13, picksAll(p))); }
// a draw: n cards from the whole pool, weighted toward the newest open era, chains and key discoveries.
// At most one card is a repeatable programme (and only now and then while new discoveries remain),
// so the big milestones are never crowded out.
export function rollOffer(p, field, year, rnd, n = 3) {
  const all = availableIn(p, 'all', year);
  const pool = all.filter(k => !TECHS[k].repeat), reps = all.filter(k => TECHS[k].repeat);
  const top = eraOf(p, 'all', year);
  const w = pool.map(k => { const T = TECHS[k]; return Math.pow(1.7, T.era - top + 3) * (T.req ? 1.3 : 1) * (T.key ? 2.5 : 1); });
  const out = [];
  const nNew = pool.length >= n ? (rnd() < 0.4 ? n - 1 : n) : pool.length;
  while (out.length < nNew && pool.length) {
    let s = 0; for (const x of w) s += x;
    let r = rnd() * s, i = 0; for (; i < w.length - 1; i++) { r -= w[i]; if (r <= 0) break; }
    out.push(pool[i]); pool.splice(i, 1); w.splice(i, 1);
  }
  while (out.length < n && reps.length) { const i = (rnd() * reps.length) | 0; out.push(reps[i]); reps.splice(i, 1); }
  return out;
}
