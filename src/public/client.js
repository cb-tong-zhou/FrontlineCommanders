// In the name of Freedom client: UI, input, event FX. Works with LocalTransport (solo) or NetTransport (rooms).
import { getWorld, DOCTRINES, DECREES, TECHS, comboMult, townIncome, MONEY, DISASTERS, DEPOSITS, IMPROVEMENTS, IMP_KEYS, IMP_MAX, FOCI, CITY_MAX, REGIME, START_YEAR, YEAR_TICKS, PROJECTS, PROJECT_KEYS, CAPITAL_TIERS, ORIGINS } from './sim.js';
import { playCinematic, prepareCinematic } from './cinematic.js';
import { pop, burst, shake, ripple, confetti, flashNum } from './juice.js';
import { Advisor } from './tutorial.js';
import { FIELDS, ERAS, techBlock, techAvailable, eraOf, picksIn, repCount, hasFlag, TECH_KEYS } from './science.js';
import { TERRAIN_NAMES } from './world.js';
import { Renderer, fmt } from './render.js';
import { Audio } from './audio.js';
import { LocalTransport, NetTransport } from './net.js';
import * as SIMNS from './sim.js';
import * as WX from './weather.js';
// one troop unit in the sim stands for this many soldiers on screen
const SOLDIERS = SIMNS.SOLDIERS ?? 400;
const sol = n => fmt(Math.round((n || 0) * SOLDIERS));

const $ = id => document.getElementById(id);
const world = getWorld();
{ const css = document.createElement('style');
  css.textContent = `.lname{max-width:260px!important;white-space:normal!important;overflow:visible!important;text-overflow:clip!important;line-height:1.15}
.brow .n{white-space:normal!important;overflow:visible!important;text-overflow:clip!important;overflow-wrap:break-word;line-height:1.2;min-width:0}
.frow .fn{white-space:normal!important;overflow:visible!important;text-overflow:clip!important;overflow-wrap:break-word}
.fx{white-space:normal}`;
  document.head.append(css); }
if (!world._pt) { world._pt = world.terrain.slice(); world._pe = world.elev.slice(); }
const audio = new Audio();
const R = new Renderer($('map'), world);
const landTotal = world.terrain.reduce((a, t) => a + (t ? 1 : 0), 0);

let st = null, me = -1, net = null, mode = 'menu';
// the menu asks how the rebellion seized power; the origin key travels to the sim in the doctrine field
let doctrine = localStorage.getItem('fc_origin') || 'uprising';
if (!ORIGINS[doctrine]) doctrine = 'uprising';
let ratio = 0.3;
let armed = null;
let ended = false;

// ---------------- MENU ----------------
$('name').value = localStorage.getItem('fc_name') || '';
function renderDoctrines() {
  $('doctrines').innerHTML = Object.entries(ORIGINS).map(([k, d]) => `<div class="doc ${k === doctrine ? 'sel' : ''}" data-k="${k}"><b><span class="di">${d.icon}</span>${d.name}</b><i>${d.tag}</i><small>${d.desc}</small></div>`).join('');
  $('doctrines').querySelectorAll('.doc').forEach(el => el.onclick = () => { doctrine = el.dataset.k; localStorage.setItem('fc_origin', doctrine); audio.init(); audio.click(); renderDoctrines(); });
}
renderDoctrines();
$('bots').oninput = () => $('botsv').textContent = $('bots').value;
$('lbots').oninput = () => { $('lbotsv').textContent = $('lbots').value; };
const playerName = () => { const n = $('name').value.trim() || 'Commander ' + ['Nobody', 'Maximus', 'Ironside', 'Vex', 'Goldtooth'][(Math.random() * 5) | 0]; localStorage.setItem('fc_name', $('name').value.trim()); return n; };
$('howto').onclick = e => { e.preventDefault(); $('how').classList.remove('hidden'); };
$('storyLink').onclick = e => { e.preventDefault(); $('story').classList.remove('hidden'); };
// boot: a terminal of the Directorate's network asks for a click (browsers only allow sound after one), then the cinematic plays
let cine = null;
function bootCinematic() {
  const gate = $('gate'); if (!gate || window.__noCine || /[?&]nocine/.test(location.search)) { $('gate')?.classList.add('hidden'); menuIn(); return; }
  // build the sound bank and paint the scenes while the terminal "connects", so the film never stutters
  try { audio.init(); } catch (e) { /* audio is optional */ }
  setTimeout(() => prepareCinematic(), 30);
  const goEl = gate.querySelector('.gate-go'), t0 = performance.now();
  const bar = () => {
    const pr = audio.bank?.progress ?? 1, ready = pr >= 1 || performance.now() - t0 > 9000;
    if (ready) { goEl.innerHTML = '&gt; CLICK OR PRESS ANY KEY TO CONNECT<span class="gate-cur">▌</span>'; gate.classList.add('ready'); return; }
    const n = Math.round(pr * 20); goEl.textContent = `> ESTABLISHING SECURE LINK [${'█'.repeat(n)}${'░'.repeat(20 - n)}] ${Math.round(pr * 100)}%`;
    requestAnimationFrame(bar);
  };
  bar();
  const go = () => {
    if (!gate.classList.contains('ready')) return;
    removeEventListener('keydown', go); gate.removeEventListener('pointerdown', go);
    gate.classList.add('hidden'); audio.init(); if (audio.ctx?.state === 'suspended') audio.ctx.resume();
    cine = playCinematic({ audio, root: $('cine'), onDone: () => { cine = null; menuIn(); } });
  };
  addEventListener('keydown', go); gate.addEventListener('pointerdown', go);
}
function menuIn() { $('menu').classList.add('menu-in'); audio.mood('menu'); }
bootCinematic();

const handlers = {
  onSnap(snap, you) { loadSnap(snap, you); },
  onDelta(d) { applyDelta(d); },
  onLobby(m) { showLobby(m); },
  onError(msg) { $('menuerr').textContent = msg; },
  onClose() { if (mode !== 'menu' && !ended) toast('Disconnected from server.'); },
};

$('solo').onclick = () => { audio.init(); audio.horn(); net = new LocalTransport(handlers); net.start({ name: playerName(), doctrine, bots: +$('bots').value }); };
$('host').onclick = async () => {
  audio.init(); audio.click();
  try { net = new NetTransport(handlers); await net.connect(); net.create({ name: playerName(), doctrine }); }
  catch (e) { $('menuerr').textContent = 'Multiplayer needs the game server running.'; }
};
async function joinRoom(code) {
  audio.init(); audio.click();
  try { net = new NetTransport(handlers); await net.connect(); net.join({ code: code.toUpperCase(), name: playerName(), doctrine }); }
  catch (e) { $('menuerr').textContent = e.message; }
}
$('joinb').onclick = () => joinRoom($('code').value.trim());
if (window.FC_STANDALONE) { $('host').remove(); document.querySelector('.join').remove(); }
const urlCode = new URLSearchParams(location.search).get('room');
if (urlCode && $('code')) $('code').value = urlCode.toUpperCase();

function showLobby(m) {
  mode = 'lobby';
  $('menu').classList.add('hidden'); $('lobby').classList.remove('hidden');
  $('lcode').textContent = m.code;
  $('lplayers').innerHTML = m.players.map(p => `<div class="lp"><div class="sw" style="background:rgb(${p.color})"></div><b>${esc(p.name)}</b><span style="margin-left:auto;color:#8ea0c8">${ORIGINS[p.doctrine]?.icon || DOCTRINES[p.doctrine]?.icon || ''} ${p.host ? 'host' : ''}</span></div>`).join('');
  const host = m.host === m.you;
  $('lhost').classList.toggle('hidden', !host); $('lstart').classList.toggle('hidden', !host); $('lwait').classList.toggle('hidden', host);
  $('copylink').onclick = () => { const url = `${location.origin}${location.pathname}?room=${m.code}`; navigator.clipboard?.writeText(url); toast('Invite link copied: ' + url); };
  $('lstart').onclick = () => { audio.horn(); net.startGame(+$('lbots').value); };
}

// ---------------- advisor (tutorial), truce, speed, milestones ----------------
let advisor = null;
function tutEvent(name, val) { advisor?.event(name === 'projauto' ? 'project' : name, val); }
const ptrAt = { x: innerWidth / 2, y: innerHeight / 2 };
addEventListener('pointerdown', e => {
  ptrAt.x = e.clientX; ptrAt.y = e.clientY;
  // every press gets a ripple; buttons and cards also get a tactile squish
  const b = e.target.closest?.('button, .card, .doc, .crow, .chip, .tgl, .dbtn');
  if (b || e.target === $('map')) ripple(e.clientX, e.clientY, b ? 'rgba(255,216,74,.7)' : 'rgba(255,255,255,.45)');
  if (b) { b.classList.remove('jsquish'); void b.offsetWidth; b.classList.add('jsquish'); }
}, true);
let gameSpeed = 1;
function setSpeed(v) {
  if (!net?.setSpeed) return;
  gameSpeed = v; net.setSpeed(v);
  $('speedc')?.querySelectorAll('button').forEach(b => b.classList.toggle('on', +b.dataset.s === v));
  $('hud')?.classList.toggle('paused', v === 0);
}
$('speedc')?.querySelectorAll('button').forEach(b => b.onclick = () => { audio.init(); audio.click(); setSpeed(+b.dataset.s); pop(b, +b.dataset.s ? `${b.dataset.s}x speed` : 'Paused', '#9fd3ff'); });
// milestones: territory, treasury, discoveries and cities each fire a celebration the first time they are crossed
const MILE = { land: [0.5, 1, 2, 3, 5, 8, 12, 20, 30, 45, 60, 75], gold: [1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12], tech: [1, 5, 10, 20, 30, 45, 60], cities: [2, 5, 10, 20, 40, 80] };
const mileHit = { land: 0, gold: 0, tech: 0, cities: 0 };
let truceShown = false, lastGoldShown = 0, tutPoll = 0;
function milestones(p) {
  const share = p.tiles / landTotal * 100, nc = myCities().length;
  const chk = (k, v, label) => {
    let hit = null; while (mileHit[k] < MILE[k].length && v >= MILE[k][mileHit[k]]) hit = MILE[k][mileHit[k]++];
    if (hit != null && st.tick > (st.spawnTicks || 0) + 20) { label(hit); audio.fanfare?.(); confetti(70); }
  };
  chk('land', share, h => banner('🗺️ TERRITORY MILESTONE', `You now hold ${h}% of the world's land`, '#7bed9f', 1));
  chk('gold', p.gold, h => banner('💰 TREASURY MILESTONE', `$${fmt(h)} in the treasury`, '#ffd84a', 1));
  chk('tech', (p.tech || []).length, h => banner('🔬 SCIENCE MILESTONE', `${h} ${h > 1 ? 'discoveries' : 'discovery'} adopted`, '#7df9e8', 1));
  chk('cities', nc, h => banner('🏙️ CITIES MILESTONE', `${h} cities fly your flag`, '#f1d27a', 1));
}
function truceHud() {
  const el = $('trucechip'); if (!el || !st) return;
  const left = ((st.spawnTicks || 0) + (st.peaceTicks || 300) - st.tick) / 10;
  const on = mode === 'game' && st.phase === 'play' && left > 0;
  el.classList.toggle('hidden', !on);
  if (on) { el.innerHTML = `🕊️ REBEL TRUCE <b>${Math.ceil(left)}s</b> · rebels cannot attack each other. Strike the Directorate!`; truceShown = true; }
  else if (truceShown && st.phase === 'play' && left <= 0) { truceShown = false; banner('⚔️ THE TRUCE IS OVER', 'Rebel movements may now attack each other. Watch your borders.', '#ff9f1c', 1); audio.horn?.(); R.shake = Math.max(R.shake, 6); }
}
{ const tc = document.createElement('div'); tc.id = 'trucechip'; tc.className = 'trucechip hidden'; document.body.append(tc); }

// ---------------- STATE ----------------
const toBuildings = list => new Map(list.map(([i, type, owner, lvl, name, capital, imp, focus, inc, pop, cap, ctier]) => [i, { type, owner, lvl, name, capital: !!capital, imp: imp || {}, focus: focus || 'none', inc: inc || 0, pop: pop || 0, cap: cap || CITY_MAX, ctier: ctier || 0 }]));
const prevOwnerMine = new Set();
function loadSnap(s, you) {
  me = you; R.myId = you;
  st = {
    owner: s.owner, players: s.players, buildings: toBuildings(s.buildings),
    boats: [], attacks: [], ops: [], scorched: new Set(s.scorched), rad: new Set(s.rad || []), tick: s.tick, phase: s.phase, spawnTicks: s.spawnTicks, winner: s.winner, doomsday: s.doomsday, crises: [], deposits: [], fronts: [],
    winter: s.winter || 0, weather: s.weather || null, volcanoes: s.volcanoes || [], regime: s.regime || null, rops: [], year: START_YEAR,
  };
  prevOwnerMine.clear(); for (let i = 0; i < st.owner.length; i++) if (st.owner[i] === me) prevOwnerMine.add(i);
  world.terrain.set(world._pt); world.elev.set(world._pe);
  R.setState(st); if (s.terr?.length) applyTerr(s.terr); R.paintAll(); R.computeLabels();
  R.setWeather?.(st.weather, st.winter); lastWinterSent = st.winter;
  mode = 'game'; ended = false;
  $('menu').classList.add('hidden'); $('lobby').classList.add('hidden'); $('hud').classList.remove('hidden'); $('end').classList.add('hidden');
  R.cam.z = R.cam.tz = R.minZ * 1.15; R.cam.x = world.W / 2; R.cam.y = world.H / 2.2; R.clampCam();
  renderCities();
  const tk = $('towns').previousElementSibling; if (tk) tk.textContent = 'Cities · Improvements';
  $('how').classList.add('hidden'); // never pop the manual over the map mid-game
}

let lastWinterSent = 0;
// terrain changes from sim: flat [tile, terrainType, elevByte, ...]
function applyTerr(t) {
  for (let k = 0; k + 2 < t.length; k += 3) { const i = t[k]; world.terrain[i] = t[k + 1]; if (world.elev) world.elev[i] = t[k + 2] / 230; }
  R.applyTerrain?.(t);
}
let lastLossSnd = 0, lastBlip = 0, attackersOnMe = new Set(), lastShot = 0;
function applyDelta(d) {
  if (!st) return;
  const ch = d.ch; const changed = [];
  let myGain = 0, myLoss = 0;
  for (let k = 0; k < ch.length; k += 3) {
    const i = ch[k], o = ch[k + 1], fl = ch[k + 2];
    if (o === me && st.owner[i] !== me) myGain++;
    if (prevOwnerMine.has(i) && o !== me) myLoss++;
    if (o === me) prevOwnerMine.add(i); else prevOwnerMine.delete(i);
    st.owner[i] = o; changed.push(i);
    if (fl & 1) st.scorched.add(i); else st.scorched.delete(i);
    if (fl & 2) st.rad.add(i); else st.rad.delete(i);
  }
  if (changed.length) R.paintTiles(changed);
  st.tick = d.tick; st.phase = d.phase; st.boats = d.boats; st.attacks = d.attacks; st.ops = d.ops || []; st.winner = d.winner; st.doomsday = d.doomsday; st.crises = d.crises || []; st.deposits = d.deposits || []; st.fronts = d.fronts || [];
  if (d.players) st.players = d.players;
  if (d.year != null) st.year = d.year;
  if (d.regime) st.regime = d.regime;
  st.rops = d.rops || [];
  if (d.buildings) { // patch the map in place instead of rebuilding every object
    const B = st.buildings, seen = new Set();
    for (const [i, type, owner, lvl, name, capital, imp, focus, inc, pop, cap, ctier] of d.buildings) {
      seen.add(i); const b = B.get(i);
      if (b) { b.type = type; b.owner = owner; b.lvl = lvl; b.name = name; b.capital = !!capital; b.imp = imp || {}; b.focus = focus || 'none'; b.inc = inc || 0; b.pop = pop || 0; b.cap = cap || CITY_MAX; b.ctier = ctier || 0; }
      else B.set(i, { type, owner, lvl, name, capital: !!capital, imp: imp || {}, focus: focus || 'none', inc: inc || 0, pop: pop || 0, cap: cap || CITY_MAX, ctier: ctier || 0 });
    }
    if (B.size !== seen.size) for (const i of B.keys()) if (!seen.has(i)) B.delete(i);
  }
  if (d.terr?.length) applyTerr(d.terr);
  if (d.volcanoes) st.volcanoes = d.volcanoes;
  { let wch = false;
    if (d.weather) { st.weather = d.weather; wch = true; }
    if (d.winter != null) { st.winter = d.winter; if (Math.abs(st.winter - lastWinterSent) > 0.01 || (st.winter === 0) !== (lastWinterSent === 0)) wch = true; }
    if (wch) { R.setWeather?.(st.weather, st.winter); lastWinterSent = st.winter; } }
  if (myLoss > 2 && performance.now() - lastLossSnd > 450) { audio.loss(); lastLossSnd = performance.now(); }
  const hostile = new Set(d.attacks.filter(a => a[1] === me).map(a => a[0]));
  for (const a of hostile) if (!attackersOnMe.has(a) && st.phase === 'play') { audio.underAttack(); feed(`🚨 ${tag(a)} is invading you!`, 'bad'); }
  attackersOnMe = hostile;
  if (myGain) {
    const pl = st.players[me];
    if (pl && pl.combo > 0 && performance.now() - lastBlip > 80) { audio.blip(Math.floor(Math.sqrt(pl.combo) * 3)); lastBlip = performance.now(); }
    else audio.capture();
    audio.bump(0.01 * Math.min(10, myGain));
  }
  for (const e of d.ev) handleEvent(e);
  if (d.tick % 5 === 0) R.computeLabels();
}
R.onShot = (owner, x, y) => {
  if (performance.now() - lastShot < 120) return;
  const p = R.project(x, y, 0, R.basis()); if (!p || p[0] < 0 || p[0] > innerWidth || p[1] < 0 || p[1] > innerHeight) return;
  lastShot = performance.now(); audio.shot(owner === me ? 0.08 : 0.04);
};

// ---------------- EVENTS / FX ----------------
const REGIME_P = { id: -1, name: REGIME.name, color: REGIME.color, allies: [], tech: [], troops: 0, gold: 0, stability: 0, fx: {} };
const P = id => id === -1 ? REGIME_P : (st.players[id] || { name: '???', color: [200, 200, 200], allies: [], tech: [], fx: {} });
const nm = id => id === me ? 'You' : esc(P(id).name);
const col = id => `rgb(${P(id).color})`;
const tag = id => `<b style="color:${col(id)}">${nm(id)}</b>`;
let lastCash = 0;
function cashFx(tile, gold, big) {
  if (!gold) return;
  R.float(tile, '+$' + fmt(gold), '#f1d27a', big);
  if (performance.now() - lastCash > 120) { audio.register(); lastCash = performance.now(); }
  if (big) { pulseTreasury(); audio.coin(4); }
}
function pulseTreasury() { const t = $('treasury'); t.classList.remove('pulse'); void t.offsetWidth; t.classList.add('pulse'); }
function handleEvent(e) {
  const mine = e.pid === me;
  switch (e.type) {
    case 'start':
      banner('THE UPRISING BEGINS', 'Liberate the world from the Sovereign Directorate', '#e76f51'); audio.horn(); audio.boom(0.4); audio.bump(0.4);
      if (P(me).capital >= 0) R.flyTo(P(me).capital, Math.max(R.minZ * 3, 5));
      if (!advisor && !window.__noTut && !/[?&]notut/.test(location.search)) { advisor = new Advisor({ send: c => net.send(c), audio, juice: { pop, burst, confetti }, onClose: () => { if (gameSpeed === 0) setSpeed(1); }, onStart: () => { if (gameSpeed === 0) setSpeed(1); } }); setTimeout(() => { advisor.offer(); if (net?.setSpeed) setSpeed(0); }, 1800); }
      break;
    case 'plunder': if (mine) cashFx(e.tile, e.gold, e.gold > (P(me).income || 1) * 20); break;
    case 'tutReward': if (mine) { feed(`🎖️ Advisor's reward: <b>+$${fmt(e.gold)}</b>`, 'gold'); } break;
    case 'seize':
      if (mine) {
        const what = e.name || 'the city';
        cashFx(e.tile, e.gold, true); R.explosion(...R.wxy(e.tile), 1);
        feed(`🏙️ Captured <b>${esc(what)}</b>${e.from >= 0 ? ' from ' + tag(e.from) : ''}: looted <b style="color:#f1d27a">$${fmt(e.gold)}</b>`, 'gold');
        audio.win(1);
      } else if (e.from === me) { feed(`Your city ${esc(e.name || '')} fell to ${e.pid >= 0 ? tag(e.pid) : 'the Directorate'}`, 'bad'); audio.boom(0.3); }
      break;
    case 'spoils': if (mine) { banner(e.reason === 'elimination' ? 'SPOILS OF WAR' : 'TREASURY SEIZED', `+$${fmt(e.gold)}${e.troops ? ' · +' + sol(e.troops) + ' soldiers' : ''}`, '#f1d27a', 1); audio.cash(); pulseTreasury(); } break;
    case 'region':
      if (mine) { banner(world.regions[e.reg - 1].name.toUpperCase(), `ANNEXED · +$${fmt(e.gold)}`, '#7bed9f', 1); audio.win(1); feed(`🗺️ You annexed all of <b>${esc(world.regions[e.reg - 1].name)}</b> +$${fmt(e.gold)}`, 'good'); }
      else if (e.size > 600) feed(`${tag(e.pid)} annexed all of <b>${esc(world.regions[e.reg - 1].name)}</b>`);
      break;
    case 'continent':
      if (mine) { banner(`${e.name.toUpperCase()} IS YOURS`, `CONTINENTAL DOMINION +$${fmt(e.gold)}`, '#f1d27a'); audio.fanfare(); pulseTreasury(); }
      else feed(`🌍 ${tag(e.pid)} now rules all of <b>${esc(e.name)}</b>!`, 'bad');
      break;
    case 'combo': if (mine) { banner(`BLITZ x${e.mult}`, `${e.combo} tiles without stopping · plunder x${e.mult}`, '#ff8a65', 1); audio.win(Math.min(4, e.mult / 3)); audio.bump(0.3); } break;
    case 'comboEnd': if (mine) feed(`Blitz ended at ${e.combo} tiles`); break;
    case 'capital':
      R.ring(e.tile, '#ff4757', 35); R.explosion(...R.wxy(e.tile), 2); audio.boom(mine || e.from === me ? 0.6 : 0.15);
      if (mine) { banner('CAPITAL FALLEN', `${esc(P(e.from).name)} is in chaos`, '#ff9f1c'); R.shake = 14; }
      else if (e.from === me) { banner('YOUR CAPITAL FELL', 'The government flees to another town', '#ff4757'); R.shake = 20; flash('#ff0000'); audio.alarm(); }
      else feed(`🏛️ ${tag(e.pid)} sacked the capital of ${tag(e.from)}`);
      break;
    case 'elim':
      if (e.pid === me) { R.shake = 25; audio.boom(0.8); audio.dirge(); showEnd(false); }
      else if (e.by === me) { banner('ELIMINATED', `${esc(P(e.pid).name)} is wiped off the map`, '#ff4757'); audio.boom(0.7); audio.win(3); R.shake = 16; flash('#ff4757'); }
      else { feed(`☠️ ${tag(e.pid)} was eliminated${e.by >= 0 ? ' by ' + tag(e.by) : ''}`, 'bad'); audio.boom(0.15); }
      break;
    case 'decree': decreeFx(e); break;
    case 'tech':
      if (mine) { banner(`${TECHS[e.t].icon} ${TECHS[e.t].name.toUpperCase()}`, 'DISCOVERY ADOPTED · ' + TECHS[e.t].desc, FIELDS[TECHS[e.t].field].color, 1); audio.research(); renderScience(); burst($('openTech'), FIELDS[TECHS[e.t].field].color, 20); pop($('openTech'), `${TECHS[e.t].icon} ${TECHS[e.t].name}`, FIELDS[TECHS[e.t].field].color); tutEvent('tech'); }
      else if (e.t === 'nuke' || e.t === 'rocketry') { feed(`⚠️ ${tag(e.pid)} now has the <b>${TECHS[e.t].name}</b>`, 'bad'); audio.alarm(); }
      break;
    case 'townUp': if (mine && e.lvl % 3 === 0) feed(`🏙️ ${esc(e.name || 'Your town')} grew to level ${e.lvl}: +$${fmt(townIncome(e.lvl) * MONEY * (P(me).gdp || 1))}/s`, 'gold'); break;
    case 'downsize': if (mine) { feed(`${IMPROVEMENTS[e.k].icon} ${esc(e.name || 'City')}: ${IMPROVEMENTS[e.k].name} ${e.lvl ? 'downsized to level ' + e.lvl : 'demolished'} (+$${fmt(e.refund || 0)})`); renderCityPanel(true); } break;
    case 'improve': if (mine) { audio.hammer(); audio.coin(2); R.burst(e.tile, '#f1d27a', 24); R.ring(e.tile, '#f1d27a', 8); { const [sx, sy] = R.tileToScreen(e.tile); if (sx > 0 && sy > 0 && sx < innerWidth && sy < innerHeight) pop({ x: sx, y: sy - 10 }, `${IMPROVEMENTS[e.k].icon} ${IMPROVEMENTS[e.k].name}${e.lvl > 1 ? ' L' + e.lvl : ''}`, '#f1d27a'); } if (!e.auto) tutEvent('improve'); feed(`${e.auto ? '🏗️ ' : ''}${IMPROVEMENTS[e.k].icon} ${esc(e.name || 'City')}: ${IMPROVEMENTS[e.k].name} ${e.lvl > 1 ? 'upgraded to level ' + e.lvl : 'built'}${e.auto ? ' (auto-construction)' : ''}`, 'gold'); renderCityPanel(); } break;
    case 'focus': if (mine) { feed(`${FOCI[e.f].icon} ${esc(e.name || 'City')} now focuses on ${FOCI[e.f].name}`); renderCityPanel(); } break;
    case 'offer': if (mine && !e.auto) { if (!e.reroll) audio.research?.(); openDraw(); } break;
    case 'regimePlan':
      if (e.pid === me) {
        banner(e.nuke ? '☢️ DIRECTORATE NUCLEAR THREAT' : '⚠️ DIRECTORATE OFFENSIVE PLANNED', e.nuke ? `Intelligence: a warhead is being readied against your land. Impact in ${Math.round((e.at - st.tick) / 10)}s` : `Intelligence: troops massing on your border. Attack in ${Math.round((e.at - st.tick) / 10)}s. Keep reserves at home!`, '#ff4757');
        audio.alarm(); R.ring(e.tile, '#ff4757', 16);
        const el = feed(`🕵️ The Sovereign Directorate plans ${e.nuke ? 'a nuclear strike' : 'a counteroffensive'} near ${esc(nearCityName(e.tile))}. <u>Show me</u>`, 'bad');
        if (el) { el.style.cursor = 'pointer'; el.onclick = () => R.flyTo(e.tile, Math.max(R.cam.z, 6)); }
      } else if (Math.random() < 0.35) feed(`🕵️ The Directorate is massing troops against ${tag(e.pid)}`);
      break;
    case 'regimeOp':
      if (e.pid === me) { banner('DIRECTORATE COUNTEROFFENSIVE', `${sol(e.troops)} Directorate soldiers storm your border`, '#ff4757'); audio.underAttack(); R.shake = Math.max(R.shake, 10); R.ring(e.tile, '#ff4757', 22); }
      break;
    case 'regimeOpEnd': if (e.pid === me) feed('🛡️ The Directorate offensive against you has run its course', 'good'); break;
    case 'project': {
      if (mine) { tutEvent('project'); confetti(40); }
      const J = PROJECTS[e.k] || { name: 'Project', icon: '🏛️' };
      if (mine) {
        audio.cash?.(); audio.fanfare?.();
        if (e.k === 'capital') { banner(`🏛️ ${String(e.tier || '').toUpperCase()}`, `${esc(e.name || 'Your capital')} rises to stage ${e.n} of 5`, '#f1d27a'); if (e.tile >= 0) R.flyTo(e.tile, Math.max(R.cam.z, 8)); }
        else if (e.k === 'megacity') { feed(`🌆 <b>Megacity Charter</b>: ${esc(e.name || 'your city')} grows to level ${e.lvl} (cap ${e.cap}) · $${fmt(e.cost)}`, 'gold'); if (e.tile >= 0) R.flyTo(e.tile, Math.max(R.cam.z, 7)); }
        else if (e.k === 'nukeprog') { banner('☢️ NUCLEAR CAPABILITY RESTORED', 'Three silos are dug. Nuclear Command is open (N). Next: an Enrichment Complex.', '#ffd84a', 3); audio.sting?.(); renderArsenal(true); if (e.silos?.[0] >= 0) { R.flyTo(e.silos[0], Math.max(R.cam.z, 5)); for (const t of e.silos) R.ring(t, '#ffd84a', 14); } }
        else if (e.k === 'enrichproj') { if (e.n === 1) banner('⚛️ ENRICHMENT ONLINE', `${e.added} plants spin up${e.names?.length ? ' in ' + e.names.map(esc).join(', ') : ''}. Your first warhead is on its way.`, '#7df9e8', 3); else feed(`⚛️ <b>Enrichment Complex</b>: a new plant${e.names?.[0] ? ' in ' + esc(e.names[0]) : ''} · ${e.plants} plants, +${e.plants}%/month · $${fmt(e.cost)}`, 'gold'); renderArsenal(true); }
        else if (e.k === 'silos') { banner('🗼 SILOS READY', `${(e.silos || []).length} hardened silos stand on your land. Bombs launch from the Arsenal (N).`, '#ffd84a'); if (e.silos?.[0] >= 0) R.flyTo(e.silos[0], Math.max(R.cam.z, 5)); }
        else if (e.k === 'decap') banner('🎯 DECAPITATION STRIKE', `${sol(e.lost)} Directorate soldiers lost; its punch is down to ${Math.round(e.weak * 100)}% for good`, '#7bed9f');
        else if (e.k === 'blackout') banner('🔌 GRID BLACKOUT', `${fmt(e.tiles || 0)} Directorate tiles collapse into your hands; its garrisons hold at ${Math.round(e.weak * 100)}%`, '#7df9e8');
        else feed(`${J.icon} <b>${J.name}</b> complete${e.name ? ': ' + esc(e.name) : ''}${e.troops ? ` (+${sol(e.troops)} soldiers)` : ''}${e.missiles ? ` (${e.missiles} missiles ready)` : ''} · $${fmt(e.cost)}`, 'gold');
        if (e.tile >= 0) R.ring(e.tile, '#f1d27a', 18);
        renderProjects(true);
      } else if (e.k === 'capital' && Math.random() < 0.5) feed(`🏛️ ${tag(e.pid)} built a ${esc(e.tier || 'grand capital')}`);
      else if (e.k === 'decap' || e.k === 'blackout') feed(`${J.icon} ${tag(e.pid)} struck the Directorate: <b>${J.name}</b>`, 'good');
      else if (/prog$/.test(e.k) || e.k === 'silos') feed(`${J.icon} ${tag(e.pid)} completed the ${J.name}`, 'bad');
      break;
    }
    case 'perk': if (mine) { const K = PERKS[e.k]; if (K) { banner(`${K.icon} ${K.name.toUpperCase()} UNLOCKED`, K.desc, '#7bed9f'); audio.fanfare?.(); } lastHud = 0; } break;
    case 'bombReady': if (mine) { feed(`☢️ A nuclear warhead is ready (${e.bombs} in the arsenal). Open <b>Nuclear Command</b> (N).`, 'gold'); if (e.bombs === 1) { banner('☢️ FIRST WARHEAD READY', 'Open Nuclear Command (N) to strike.', '#ffd84a'); audio.sting?.(); } pop($('openArsenal'), `☢️ ${e.bombs} ready`, '#ffd84a', true); renderArsenal(true); } break;
    case 'siloLost': if (mine) { feed(`🗼 A nuclear silo has fallen to the enemy (${e.left} left)`, 'bad'); audio.alarm(); } break;
    case 'launch': if (mine) feed(`☢️ ${e.n} warhead${e.n > 1 ? 's' : ''} launched at ${e.targets.map(t => t < 0 ? 'the Directorate' : tag(t)).join(', ')}`, 'bad');
      else if (e.targets.includes(me)) { banner('☢️ NUCLEAR LAUNCH DETECTED', `${esc(P(e.pid).name)} fired ${e.n} warhead${e.n > 1 ? 's' : ''} at you`, '#ff4757', 3); audio.alarm(); audio.airSiren?.(10, 0.13); }
      else feed(`☢️ ${tag(e.pid)} launched ${e.n} nuclear warhead${e.n > 1 ? 's' : ''}`, 'bad');
      break;
    case 'pandemic': banner(`🦠 PANDEMIC: ${String(e.name).toUpperCase()}`, `An outbreak in ${esc(P(e.pid).name)} is spreading across borders. Fund vaccination when it reaches you.`, '#c6ff7a'); audio.alarm(); break;
    case 'pandemicEnd': feed(`🦠 The ${esc(e.name)} has burned out after striking ${e.n} nations`); break;
    case 'regimeCede': if (e.pid === me) feed(`🏳️ The Directorate abandoned an isolated pocket: <b>${fmt(e.tiles)}</b> tiles fall to you without a fight`, 'good'); else if (Math.random() < 0.3) feed(`🏳️ The Directorate abandoned a pocket to ${tag(e.pid)}`); break;
    case 'regimeBroken': banner('THE DIRECTORATE IS BROKEN', 'Down to its last scraps, it can only defend, and its forces are badly weakened.', '#7bed9f'); audio.fanfare(); break;
    case 'regimeTech': if (['nuke', 'jets', 'bombers', 'laser', 'rocketry', 'plasma', 'drones', 'armor'].includes(e.t)) feed(`🏴 The Sovereign Directorate developed <b>${TECHS[e.t]?.name || e.t}</b>`, 'bad'); break;
    case 'regimePhase': {
      const PH = [null, null, ['THE DIRECTORATE CONSOLIDATES', 'It abandons its small, isolated holdings and digs into its largest landmass. Its heartland will not fall cheaply.'], ['THE DIRECTORATE AWAKENS', 'Consolidated and rearmed, it strikes its neighbours one by one. Movements that keep fighting each other will be divided and conquered. Ally, or it will retake the world.'], null][e.phase];
      if (e.phase === 3) awaken();
      else if (PH) { banner(PH[0], PH[1], '#b9a6ff'); audio.sting?.(); }
      break;
    }
    case 'regimeCollapse': banner('THE DIRECTORATE COLLAPSES', 'Its last strongholds fall. Now the rebels fight for the world.', '#7bed9f'); audio.fanfare(); break;
    case 'boat': if (mine) audio.horn(); break;
    case 'front':
      if (mine) feed(`⚔️ Sent <b>${sol(e.troops)}</b> soldiers to the ${tag(e.target)} front`, 'good');
      else if (e.target === me) { feed(`⚔️ ${tag(e.pid)} sent ${sol(e.troops)} soldiers to the front against you`, 'bad'); if (!frontAlerted.has(e.pid) || performance.now() - frontAlerted.get(e.pid) > 15000) { audio.underAttack(); frontAlerted.set(e.pid, performance.now()); } }
      break;
    case 'withdraw': if (mine && e.troops) feed(`↩️ Pulled ${sol(e.troops)} soldiers back from the ${tag(e.target)} front`); break;
    case 'landing': if (mine) { feed('🚢 Your marines stormed the beach', 'good'); R.ring(e.tile, '#4fa3ff', 14); audio.boom(0.3); R.explosion(...R.wxy(e.tile), 1); } break;
    case 'ally':
      if (e.a === me || e.b === me) { const o = e.a === me ? e.b : e.a; feed(`🤝 Alliance formed with ${tag(o)}`, 'good'); audio.win(1); }
      else feed(`🤝 ${tag(e.a)} allied with ${tag(e.b)}`);
      break;
    case 'allyReq': if (mine) allyPrompt(e.from); break;
    case 'allyReply': {
      if (!mine) break;
      const who = esc(P(e.from).name), odds = e.odds != null ? ` (${pct(e.odds)}% odds)` : '';
      const why = reasonsHtml(e.reasons).replace(/<br>/g, ' · ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
      const msg = e.ok ? `${P(e.from).name} accepted your alliance${odds}.` : `${P(e.from).name} refused your alliance${odds}.`;
      toast(why ? `${msg} ${why}` : msg);
      if (!e.ok) { feed(`🤝 ${who} turned you down${why ? ': ' + esc(why) : ''}`); audio.click(); }
      break;
    }
    case 'flak': {
      R.flakFx?.(e.site, e.tile, e.shot); audio.flak?.();
      const KIND = { airstrike: 'airstrike', nuke: 'nuclear bomber', bomber: 'bomber', missile: 'missile', icbm: 'ICBM', orbital: 'orbital strike' };
      const what = KIND[e.kind] || 'air attack';
      const siteOwner = e.site >= 0 ? st.owner[e.site] : (e.defender ?? -1);
      const attacker = e.attacker ?? e.by ?? (e.pid !== siteOwner ? e.pid : -1);
      const region = e.tile >= 0 && world.region[e.tile] ? world.regions[world.region[e.tile] - 1]?.name : '';
      const over = region ? ` over ${esc(region)}` : '';
      if (siteOwner === me) feed(e.shot ? `🛡️ Air defense shot down ${attacker >= 0 ? tag(attacker) + "'s" : 'an enemy'} ${what}${over}` : `🛡️ Air defense fired but the ${what} got through${over}`, e.shot ? 'good' : 'bad');
      else if (attacker === me) feed(e.shot ? `🛡️ ${siteOwner >= 0 ? tag(siteOwner) : 'Enemy'} air defense shot down your ${what}${over}` : `✈️ Your ${what} slipped past ${siteOwner >= 0 ? tag(siteOwner) : 'enemy'} air defense`, e.shot ? 'bad' : 'good');
      break;
    }
    case 'intercept': {
      const KIND = { airstrike: 'airstrike', nuke: 'nuclear bomber', icbm: 'ICBM' };
      const what = KIND[e.kind] || 'air attack';
      if (e.pid === me) {
        feed(e.full ? `🛡️ Your air defense stopped ${tag(e.attacker)}'s ${what}` : `🛡️ Your air defense damaged ${tag(e.attacker)}'s ${what}`, 'good');
        if (e.full) { banner('INTERCEPTED', `Your air defense destroyed ${esc(P(e.attacker).name)}'s ${what}`, '#7dd3fc'); audio.register?.(); }
      } else if (e.attacker === me) feed(e.full ? `🛡️ ${tag(e.pid)} intercepted your ${what}` : `🛡️ ${tag(e.pid)}'s air defense damaged your ${what}`, 'bad');
      break;
    }
    case 'abm': {
      const defs = [...st.buildings].filter(([, b]) => b.type === 'city' && b.owner === e.pid).map(([i]) => i).slice(0, 3);
      R.abmFx?.(defs.length ? defs : [e.tile], e.tile, e.hit, e.shots);
      const nm = e.pid < 0 ? 'The Directorate' : null;
      if (e.pid === me) { feed(e.hit ? `🛡️ Missile defense destroyed a warhead from ${tag(e.attacker)} (${e.shots} interceptor${e.shots > 1 ? 's' : ''}, ${e.left} left)` : `🛡️ ${e.shots} interceptor${e.shots > 1 ? 's' : ''} missed ${tag(e.attacker)}'s warhead (${e.left} left)`, e.hit ? 'good' : 'bad'); if (e.hit) audio.register?.(); }
      else if (e.attacker === me) feed(e.hit ? `🛡️ ${nm || tag(e.pid)} shot down one of your warheads` : `☢️ Your warhead got past ${nm || tag(e.pid)}'s missile defense`, e.hit ? 'bad' : '');
      break;
    }
    case 'craterLake': {
      R.craterLakeFx?.(e.tile);
      const n = Array.isArray(e.tiles) ? e.tiles.length : (e.tiles || 0);
      const hit = Array.isArray(e.victims) && e.victims.includes(me);
      const region = e.tile >= 0 && world.region[e.tile] ? world.regions[world.region[e.tile] - 1]?.name : '';
      feed(`🌊 The sea floods a blast crater${region ? ' in ' + esc(region) : ''}${n ? ` (${n} tile${n > 1 ? 's' : ''} lost)` : ''}`, hit ? 'bad' : '');
      break;
    }
    case 'machineRevolt':
      if (e.pid === me) { banner('MACHINE REVOLT', `Your war machines broke free: ${esc(e.name || 'a Machine Collective')} seized ${e.tiles || 0} tiles`, '#f0a04b'); audio.alarm(); R.shake = Math.max(R.shake, 20); }
      else feed(`🤖 Machines revolt in ${tag(e.pid)}: ${esc(e.name || 'a Machine Collective')} rises`);
      R.ring?.(e.tile, '#f0a04b', 18);
      break;
    case 'emp':
      if (e.pid === me) feed(`⚡ EMP from ${e.by >= 0 && e.by != null ? tag(e.by) + "'s" : 'a'} strike fried ${fmt(e.lost || 0)} of your robot troops`, 'bad');
      else if (e.by === me) feed(`⚡ Your strike's EMP fried ${fmt(e.lost || 0)} of ${tag(e.pid)}'s robots`, 'good');
      break;
    case 'uprising':
      if (mine) { banner('UPRISING!', `Your people revolt. ${e.tiles} tiles lost`, '#ff4757'); audio.alarm(); R.ring(e.tile, '#ff4757', 15); }
      else feed(`🔥 Uprising in ${tag(e.pid)}`);
      break;
    case 'opStart': if (mine) { feed(`💵 Agents sent to buy off the governor of <b>${esc(e.name || 'the town')}</b>`, 'gold'); audio.register(); } break;
    case 'opFail':
      if (mine && e.why === 'caught') { banner('AGENTS EXPOSED', `The plot in ${esc(e.name || 'the town')} was uncovered`, '#ff4757', 1); audio.alarm(); }
      else if (mine) feed(`Operation in ${esc(e.name || 'the town')} called off`);
      else if (e.target === me && e.why === 'caught') { feed(`🔦 Your secret police caught ${tag(e.pid)}'s agents in ${esc(e.name || 'a town')}`, 'good'); audio.win(1); }
      break;
    case 'opWin':
      if (mine) { banner('GOVERNOR BOUGHT', `${esc(e.name || 'The town')} defects with ${e.tiles} tiles and ${sol(e.troops)} soldiers`, '#7bed9f'); audio.cash(); audio.win(2); R.ring(e.tile, '#7bed9f', 14); R.flyTo(e.tile, Math.max(R.cam.z, 5)); }
      else if (e.target === me) { banner('TREASON!', `${esc(e.name || 'A town')} defected to ${esc(P(e.pid).name)}`, '#ff4757'); audio.sting(); }
      break;
    case 'bomber': {
      const ms = (e.at - e.start) * 100;
      if (e.silo && R.icbm) { R.icbm(e.pid, e.from, e.tile, ms, st.owner[e.tile] === me); if (st.owner[e.tile] === me && e.pid !== me) incomingNuke(e); }
      else { if (e.icbm && R.missile) R.missile(e.pid, e.from, e.tile, ms); else R.bomber(e.pid, e.from, e.tile, ms, null); if (st.owner[e.tile] === me && e.pid !== me) incomingNuke(e); }
      if (mine || st.owner[e.tile] === me) audio.airRaid();
      if (e.icbm) audio.rocket?.(); else audio.drone(4);
      if (st.owner[e.tile] === me) banner(e.icbm ? 'INCOMING ICBM' : 'INCOMING NUCLEAR BOMBER', `${esc(P(e.pid).name)} is targeting your land`, '#ff4757');
      else if (mine && e.icbm && !e.silo) feed('🚀 ICBM launched. Impact in under 2 seconds.', 'bad');
      break;
    }
    case 'orbital': {
      if (R.orbitalFx) R.orbitalFx(e.tile, e.r); else R.nukeFx(e.tile, e.r);
      audio.laser?.(); flash('#c8fff8'); R.shake = Math.max(R.shake, 25);
      const victim = e.victims?.includes(me);
      if (mine) banner('ORBITAL STRIKE', `${e.razed?.length ? 'Erased ' + e.razed.slice(0, 3).map(esc).join(', ') + ' · ' : ''}${sol(e.casualties)} soldiers lost`, '#7df9e8');
      else if (victim) banner('ORBITAL STRIKE ON YOUR LAND', `${sol(e.casualties)} soldiers lost`, '#ff4757');
      else feed(`🔆 ${tag(e.pid)} fired an orbital laser`, 'bad');
      break;
    }
    case 'sink': {
      const near = e.pid === me || e.victim === me;
      if (R.sinkFx) R.sinkFx(e.tile); else R.explosion(...R.wxy(e.tile), 0.8);
      if (near) audio.torpedo?.();
      if (e.pid === me) feed(`🚢 Your fleet sank ${sol(e.lost)} enemy soldiers${e.gold ? ` and seized <b style="color:#f1d27a">$${fmt(e.gold)}</b>` : ''}`, 'good');
      else if (e.victim === me) feed(`🌊 Your transport lost ${sol(e.lost)} soldiers to ${tag(e.pid)}'s navy`, 'bad');
      break;
    }
    case 'nuke': {
      R.nukeFx(e.tile, e.r); audio.nuke(); flash('#fff8e0');
      const victim = e.victims?.includes(me);
      if (mine) banner('NUCLEAR STRIKE', `${e.razed?.length ? 'Razed ' + e.razed.slice(0, 3).map(esc).join(', ') + ' · ' : ''}${sol(e.casualties)} soldiers lost`, '#ffcf6a');
      else if (victim) banner('NUCLEAR STRIKE ON YOUR LAND', `${sol(e.casualties)} soldiers lost`, '#ff4757');
      else feed(`☢️ ${tag(e.pid)} dropped a nuclear bomb`, 'bad');
      break;
    }
    case 'doomArm': audio.airRaid(); feed(`💀 ${tag(e.pid)} is arming a <b>DOOMSDAY DEVICE</b>!`, 'bad'); if (!mine) banner('DOOMSDAY DEVICE ARMING', `Take ${esc(P(e.pid).name)}'s capital within 60 seconds`, '#ff4757'); else banner('DOOMSDAY DEVICE ARMING', 'Hold your capital for 60 seconds', '#ff4757'); break;
    case 'doomStop': banner('DOOMSDAY AVERTED', `${esc(P(e.pid).name)}'s device was captured`, '#7bed9f'); audio.win(2); break;
    case 'doomsday': flash('#ff2a00'); R.shake = 60; audio.nuke(); setTimeout(() => audio.nuke(), 400); banner('DOOMSDAY', mine ? `The world burns. +$${fmt(e.gold)} seized` : `${esc(P(e.pid).name)} unleashed the Doomsday Device`, '#ff4757'); break;
    case 'toast': if (mine) toast(e.msg); break;
    case 'disaster': {
      const D = DISASTERS[e.kind] || { name: e.kind, icon: '⚠️' };
      R.disasterFx?.(e.kind, e.tile);
      if (!mine) { if (Math.random() < 0.4) feed(`${D.icon} ${D.name} strikes ${tag(e.pid)}`); break; }
      const what = { quake: `${e.razed || 0} buildings damaged, 10% of the army lost`, tsunami: `${e.tiles || 0} coastal tiles swept away`, wildfire: 'Your forests are burning. Income -30%',
        plague: 'Troop growth and income collapsing', volcano: 'Ash and lava bury the region', hurricane: `${e.razed || 0} towns battered`, drought: 'Harvests failing. Income -25%', flood: `Rivers burst their banks: ${e.razed || 0} towns flooded` }[e.kind] || '';
      banner(`${D.icon} ${D.name.toUpperCase()}`, what, '#ff6b4a');
      flash('#ff6b4a'); R.shake = Math.max(R.shake, e.kind === 'quake' || e.kind === 'volcano' ? 22 : 10);
      if (typeof audio[e.kind] === 'function') audio[e.kind](); else audio.boom(0.7);
      audio.alarm();
      if (e.tile >= 0) R.ring(e.tile, '#ff6b4a', 14);
      { const el = feed(`${D.icon} <b>${D.name}!</b> ${D.fix} before it gets worse. <u>Show me</u>`, 'bad'); if (el && e.tile >= 0) { el.style.cursor = 'pointer'; el.onclick = () => R.flyTo(e.tile, Math.max(R.cam.z, 5)); } }
      break;
    }
    case 'crisisFail': {
      if (!mine) break;
      const D = DISASTERS[e.kind] || { name: e.kind, icon: '⚠️' };
      const why = { quake: 'Riots break out over the abandoned survivors', tsunami: 'The flooded coast is lost for good', wildfire: 'The fire rages on. Income -30%',
        plague: 'The pandemic spreads. Growth and income crippled', volcano: 'The ash zone slips out of your control', hurricane: 'Coastal towns lose more levels', drought: 'Famine and unrest. Income -25%' }[e.kind] || '';
      banner(`${D.icon} CRISIS IGNORED`, why, '#ff4757'); audio.lose(); R.shake = Math.max(R.shake, 8);
      break;
    }
    case 'crisisFixed': if (mine) { const D = DISASTERS[e.kind] || { name: e.kind, icon: '✅' }; feed(`✅ ${D.fix}: the ${D.name.toLowerCase()} is contained ($${fmt(e.cost)})`, 'good'); audio.crisisFixed ? audio.crisisFixed() : audio.win(1); } break;
    case 'wevent':
      if (!mine) { if (e.kind === 'defectors' && e.from === me) feed(`🏳️ ${sol(e.troops)} of your soldiers defected to ${tag(e.pid)}`, 'bad'); break; }
      if (e.kind === 'harvest') { banner('🌾 BUMPER HARVEST', `+$${fmt(e.gold)} · troop growth x1.6 for 30s · +10 stability`, '#f1d27a', 1); audio.cash(); pulseTreasury(); if (e.tile >= 0) R.float(e.tile, '+$' + fmt(e.gold), '#f1d27a', true); }
      else if (e.kind === 'breakthrough') { banner('🔬 SCIENTIFIC BREAKTHROUGH', `+${fmt(e.sp || 0)} science points`, '#7df9e8', 1); audio.research(); }
      else if (e.kind === 'defectors') { banner('🏳️ DEFECTORS', `${sol(e.troops)} soldiers desert ${esc(P(e.from).name)} and join you`, '#7bed9f', 1); audio.win(1); }
      break;
    case 'depositFound': {
      const D = DEPOSITS[e.kind] || { name: 'Deposit', icon: '💎' };
      R.ring(e.tile, '#7df9e8', 10);
      const region = world.regions[world.region[e.tile] - 1]?.name || 'the frontier';
      const el = feed(`${D.icon} <b>${D.name}</b> discovered in ${esc(region)}${e.near === me ? ' near your border' : ''}! Take the tile to claim it.`, e.near === me ? 'gold' : '');
      if (el) { el.style.cursor = 'pointer'; el.onclick = () => R.flyTo(e.tile, Math.max(R.cam.z, 6)); }
      if (e.near === me) { if (audio.sonar) audio.sonar(); else audio.blip(6); toast(`${D.name} found near your border. Click the feed line to fly there.`); }
      break;
    }
    case 'deposit': {
      const D = DEPOSITS[e.kind] || { name: 'Deposit', icon: '💎' };
      if (mine) { banner(`${D.icon} ${D.name.toUpperCase()} CLAIMED`, `+$${fmt(e.gold)} · +${Math.round(30 * D.mult)}% income while you hold it`, '#f1d27a'); cashFx(e.tile, e.gold, true); audio.cash(); }
      else if (e.from === me) { feed(`${D.icon} ${tag(e.pid)} seized your ${D.name}!`, 'bad'); audio.sting(); }
      else feed(`${D.icon} ${tag(e.pid)} claimed a ${D.name}`);
      break;
    }
    case 'depositEnd': if (e.pid === me) feed(`${(DEPOSITS[e.kind] || {}).icon || '💎'} Your ${(DEPOSITS[e.kind] || { name: 'deposit' }).name} has run dry`); break;
    case 'airstrike': {
      const ms = e.at != null && e.start != null ? (e.at - e.start) * 100 : 2000;
      if (e.missile && R.missile) { R.missile(e.pid, e.from, e.tile, ms); audio.rocket?.(); } else { R.airstrike?.(e.pid, e.from, e.tile, ms); audio.jets?.(); }
      if (st.owner[e.tile] === me && !mine) banner(e.missile ? 'INCOMING MISSILE' : 'AIR RAID', `${esc(P(e.pid).name)} ${e.missile ? 'fired a ballistic missile at you' : 'jets inbound'}`, '#ff4757', 1);
      else if (mine) feed(e.missile ? '🚀 Missile away' : '✈️ Strike package airborne', 'good');
      break;
    }
    case 'airstrikeHit': {
      R.airstrikeHit?.(e.tile, e.r || 3); audio.bombs?.(); R.shake = Math.max(R.shake, 6);
      if (!R.airstrikeHit) R.explosion(...R.wxy(e.tile), 1.4);
      const dmg = e.damaged ? ' (partly shot down)' : '';
      if (mine) feed(`✈️ Airstrike hit${dmg}: ${sol(e.kills || 0)} enemy soldiers killed`, 'good');
      else if (e.victim === me || e.victims?.includes?.(me) || st.owner[e.tile] === me) feed(`💥 ${tag(e.pid)} bombed you${dmg}: ${sol(e.kills || 0)} soldiers lost`, 'bad');
      break;
    }
    case 'eruption': {
      R.eruptionFx?.(e.tile); audio.eruption?.(); R.shake = Math.max(R.shake, 10);
      const near = e.tile >= 0 && st.owner[e.tile] === me;
      feed(`🌋 Mount ${esc(e.name || 'unknown')} erupts${near ? ' on your land!' : ''}`, near ? 'bad' : '');
      if (near) R.ring(e.tile, '#ff6b3d', 12);
      break;
    }
    case 'cataclysm': {
      R.cataclysmFx?.(e.tile); audio.cataclysm?.(); flash('#ff3d00'); R.shake = 60;
      banner('CATACLYSM', `${e.name ? 'Mount ' + esc(e.name) + ' tears the crust open' : 'The earth itself gives way'}${e.pid != null && e.pid >= 0 ? ' · triggered by ' + esc(P(e.pid).name) : ''}`, '#ff3d00');
      if (e.tile >= 0) { const [sx, sy] = R.tileToScreen(e.tile); if (sx < 0 || sy < 0 || sx > innerWidth || sy > innerHeight) R.flyTo(e.tile, Math.max(R.cam.z, 5)); }
      break;
    }
    case 'landSink': {
      R.landSinkFx?.(e.tile, e.r, e.tiles); audio.collapse?.();
      const n = Array.isArray(e.tiles) ? e.tiles.length : (e.tiles || e.n || 0);
      const region = e.tile >= 0 && world.region[e.tile] ? world.regions[world.region[e.tile] - 1]?.name : '';
      if (n >= 30) banner(`${esc((region || 'THE LAND').toUpperCase())} SINKS INTO THE SEA`, `${fmt(n)} tiles swallowed by the ocean`, '#4fc3ff');
      else if (n) feed(`🌊 ${fmt(n)} tiles${region ? ' of ' + esc(region) : ''} sank beneath the waves`, 'bad');
      R.computeLabels();
      break;
    }
    case 'gravlance': {
      R.gravlanceFx?.(e.tile); audio.laser?.(); R.shake = Math.max(R.shake, 20); flash('#b39dff');
      if (mine) banner('GRAVITON LANCE', 'The ground folds in on itself', '#b39dff', 1);
      else if (e.victims?.includes(me) || st.owner[e.tile] === me) banner('GRAVITON LANCE ON YOUR LAND', `${esc(P(e.pid).name)} is reshaping your mountains`, '#ff4757');
      break;
    }
    case 'landRise': {
      R.landRiseFx?.(e.tile, e.r); if (audio.rumble) audio.rumble(); else audio.boom(0.4);
      banner('NEW LAND RISES', mine ? 'The Genesis Terraformer lifts a new coast from the sea' : `${esc(P(e.pid).name)} raised land from the ocean`, '#7bed9f', mine ? 2 : 1);
      R.computeLabels();
      break;
    }
    case 'victory': onVictory(e); break;
  }
}

function decreeFx(e) {
  const mine = e.pid === me, vs = e.target === me;
  if (mine) {
    switch (e.d) {
      case 'symposium': feed(`🔬 Science symposium: +${fmt(e.sp)} science points`, 'good'); audio.research(); break;
      case 'appeal':
        if (e.tiles) { banner('GARRISONS DEFECT', `${fmt(e.tiles)} tiles of Directorate land join you${e.city ? ', including ' + esc(e.city) : ''}`, '#7bed9f', 1); audio.win(1); R.ring(e.tile, '#7bed9f', 9); }
        else toast('Nobody answered the appeal there.');
        break;
      case 'broadcast': banner('LIBERATION BROADCAST', 'Directorate land is 40% easier to take for 20s', '#ffd36a', 1); audio.megaphone?.(); break;
      case 'festival': banner('HARVEST FESTIVAL', 'The people celebrate: growth up, +6 stability', '#f1d27a', 1); audio.cash(); break;
      case 'exchange': feed(`🤝 Research exchange with ${tag(e.target)}: +${fmt(e.sp)} science points each`, 'good'); audio.research(); break;
      case 'barrage': banner('FOCUSED BARRAGE', `Every gun on the ${esc(P(e.target).name)} front: +30% for 15s`, '#ff9f1c', 1); audio.barrage?.(); R.shake = Math.max(R.shake, 8); break;
      case 'fieldhosp': feed('💉 Field hospitals deployed: front losses -40% for 20s', 'good'); audio.click(); break;
      case 'fortify': banner('FORTIFY THE LINE', 'Defense +40% for 20s', '#4fa3ff', 1); audio.hammer?.(); break;
      case 'railpush': banner('RAIL SURGE', 'Reserves rush to the front: +50% front speed for 15s', '#ffd36a', 1); audio.horn(); break;
      case 'rebuild': feed(`🏗️ ${esc(e.name || 'City')} rebuilt to level ${e.lvl}`, 'gold'); R.ring(e.tile, '#f1d27a', 10); audio.hammer?.(); break;
      case 'eureka': banner('EUREKA GRANT', 'Your next draw in each field offers 4 discoveries', '#7df9e8', 1); audio.research(); break;
      case 'braindrain': feed(`🧳 Scientists defect from ${tag(e.target)}: +${fmt(e.sp)} science points`, 'good'); audio.cash(); break;
      case 'recon': feed('🛰️ Recon sweep: +15% attack on every front for 15s', 'good'); audio.sonar?.(); break;
      case 'coup':
        audio.drumroll(1.0);
        setTimeout(() => {
          if (e.ok) { banner('COUP SUCCESSFUL', `${Math.round(e.odds * 100)}% odds · seized $${fmt(e.loot)}`, '#f1d27a'); audio.cymbal(); audio.cash(); flash('#f1d27a'); R.shake = 18; pulseTreasury(); }
          else { banner('COUP FAILED', `${Math.round(e.odds * 100)}% odds. The plotters were arrested.`, '#ff4757'); audio.lose(); }
        }, 1050);
        break;
      case 'betray': banner('BACKSTAB', `You betrayed ${esc(P(e.target).name)} · +$${fmt(e.loot)}`, '#ff4757', 1); audio.sting(); R.shake = 10; break;
      case 'nuke': if (!e.icbm) feed('☢️ Bomber launched. Time on target: 4 seconds.', 'bad'); break;
      case 'shell':
        if (e.ok) {
          banner('SHORE BOMBARDMENT', `${e.tiles} coastal tiles taken from ${esc(P(e.target).name)} · ${sol(e.dead)} soldiers killed`, '#4fb3ff', 1);
          audio.barrage?.(); R.shake = Math.max(R.shake, 12);
          const [sx, sy] = R.wxy(e.tile);
          for (let k = 0; k < 14; k++) setTimeout(() => R.explosion(sx + (Math.random() - 0.5) * 9, sy + (Math.random() - 0.5) * 9, 0.8 + Math.random() * 0.6), k * 110);
        } else if (e.msg) toast(e.msg);
        break;
    }
  } else if (vs) {
    if (e.d === 'coup') { if (e.ok) { banner('COUP!', `${esc(P(e.pid).name)} toppled your capital`, '#ff4757'); R.shake = 20; audio.alarm(); } else feed(`🛡️ Coup attempt by ${tag(e.pid)} was crushed. +${sol(1500)} loyal soldiers`, 'good'); }
    if (e.d === 'shell' && e.ok) { banner('SHELLED FROM THE SEA', `${esc(P(e.pid).name)}'s battleships took ${e.tiles} coastal tiles`, '#ff4757', 1); audio.alarm(); }
    if (e.d === 'betray') { banner('BETRAYED!', `${esc(P(e.pid).name)} stabbed you in the back`, '#ff4757'); audio.sting(); R.shake = 12; }
    if (e.d === 'braindrain') feed(`🧳 ${tag(e.pid)} lured away your scientists: −${fmt(e.sp)} science points`, 'bad');
    if (e.d === 'barrage') feed(`🎯 ${tag(e.pid)} concentrated its artillery on you`, 'bad');
    if (e.d === 'exchange') feed(`🤝 ${tag(e.pid)} shared research with you: +${fmt(e.sp)} science points`, 'good');
  } else if (e.d === 'coup' && e.ok) feed(`🎭 ${tag(e.pid)} staged a coup in ${tag(e.target)}`);
  else if (e.d === 'betray') feed(`🗡️ ${tag(e.pid)} betrayed ${tag(e.target)}`);
}

// ---------------- UI helpers ----------------
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
let bannerQ = [], bannerBusy = false;
function banner(t1, t2, color, prio = 2) {
  if (bannerQ.length > 3) bannerQ = bannerQ.filter(b => b.prio >= 2);
  bannerQ.push({ t1, t2, color, prio }); if (!bannerBusy) nextBanner();
}
function nextBanner() {
  const b = bannerQ.shift(); if (!b) { bannerBusy = false; return; }
  bannerBusy = true; const el = $('banner');
  el.innerHTML = `<div class="b1" style="color:${b.color};text-shadow:0 0 30px ${b.color},0 6px 0 rgba(0,0,0,.5)">${b.t1}</div><div class="b2">${b.t2}</div>`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  setTimeout(nextBanner, 1700);
}
// hints on the road to the bomb: halfway there, affordable now, and a glowing Projects button while it is
const nukeHint = {};
function nuclearHints(p) {
  if (!p?.alive || st.phase !== 'play') return;
  let glow = false;
  for (const k of ['nukeprog', 'enrichproj', 'silos']) {
    if (!projShown(p, k)) continue;
    const lock = projLock(p, k), cost = p.prices?.proj?.[k] ?? PROJECTS[k].base, J = PROJECTS[k], h = nukeHint[k] ||= {};
    if (lock && lock !== 'Not enough money') continue;
    const frac = p.gold / cost;
    if (frac >= 1) {
      glow = true;
      if (!h.ok && (!h.t || performance.now() - h.t > 45000)) {
        h.ok = true; h.t = performance.now();
        const why = k === 'nukeprog' ? 'Open Projects (P) to restore your nuclear arsenal.' : k === 'enrichproj' ? `Open Projects (P) or Nuclear Command (N) for ${p.proj?.enrichproj ? 'one more plant' : 'three plants at once'}.` : 'Open Projects (P) to rebuild your silos.';
        if (k === 'nukeprog') { banner('☢️ THE BOMB IS WITHIN REACH', `You can afford ${J.name} ($${fmt(cost)}).`, '#ffd84a'); audio.sting?.(); }
        feed(`${J.icon} You can afford <b>${J.name}</b> ($${fmt(cost)}). ${why}`, 'gold');
        pop($('openProjects'), `${J.icon} affordable!`, '#ffd84a', true);
      }
    } else {
      if (frac < 0.9) h.ok = false;
      if (k === 'nukeprog' && frac >= 0.5 && !h.half) { h.half = true; feed(`☢️ Halfway to <b>${J.name}</b>: $${fmt(cost - p.gold)} to go.`); }
    }
  }
  $('openProjects')?.classList.toggle('nukeglow', glow);
}
// the Directorate awakens: a long, unmissable alarm (7 seconds) with a short message
function awaken() {
  const el = $('awaken'); if (!el) return;
  el.innerHTML = `<div class="aw-eye"></div><div class="aw-t1">THE DIRECTORATE AWAKENS</div><div class="aw-t2">It strikes back. Unite, or fall.</div><div class="aw-t3">New projects to cripple it are open in Grand Projects (P).</div><div class="aw-bar"><i></i></div>`;
  el.classList.remove('hidden', 'aw-out'); void el.offsetWidth; el.classList.add('aw-on');
  audio.sting?.(); audio.airSiren?.(7, 0.12); setTimeout(() => audio.alarm?.(), 900); R.shake = Math.max(R.shake || 0, 8);
  const done = () => { el.classList.add('aw-out'); setTimeout(() => { el.classList.add('hidden'); el.classList.remove('aw-on', 'aw-out'); }, 700); };
  clearTimeout(awaken.t); awaken.t = setTimeout(done, 7000);
  el.onclick = () => { if (el.classList.contains('aw-on') && performance.now() - awaken.at > 3000) { clearTimeout(awaken.t); done(); } };
  awaken.at = performance.now();
}
function flash(c) { const f = $('flash'); f.style.background = `radial-gradient(circle, ${c}, transparent 70%)`; f.classList.remove('go'); void f.offsetWidth; f.classList.add('go'); }
function feed(html, cls = '') { const el = document.createElement('div'); el.className = 'fi ' + cls; el.innerHTML = html; $('feed').prepend(el); while ($('feed').children.length > 7) $('feed').lastChild.remove(); setTimeout(() => el.remove(), 12000); return el; }
function toast(msg, actions) {
  const el = document.createElement('div'); el.className = 'toast'; el.innerHTML = `<span>${esc(msg)}</span>`;
  if (actions) for (const [label, fn] of actions) { const b = document.createElement('button'); b.className = 'btn tiny gold'; b.textContent = label; b.onclick = () => { fn(); el.remove(); }; el.append(b); }
  $('toasts').append(el); setTimeout(() => el.remove(), actions ? 15000 : 3500);
}
function allyPrompt(from) { audio.horn(); toast(`${P(from).name} proposes an alliance`, [['Accept', () => net.send({ type: 'allyAccept', target: from })]]); }

// ---------------- HUD update ----------------
let lastHud = 0, comboShown = 0, goldDisplay = 0, lastHudFast = 0, lastBoardSig = '';
const txtCache = new Map();
// write DOM only when the value changed
function setText(id, v) { if (txtCache.get(id) === v) return; txtCache.set(id, v); const el = $(id); if (el) el.textContent = v; }
function setHtmlId(id, v) { if (txtCache.get(id) === v) return; txtCache.set(id, v); const el = $(id); if (el) el.innerHTML = v; }
function setStyle(id, prop, v) { const key = id + '.' + prop; if (txtCache.get(key) === v) return; txtCache.set(key, v); const el = $(id); if (el) el.style[prop] = v; }
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const commas = n => Math.abs(n) < 1e21 ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') : n.toExponential(3);
function updateHud(dt) {
  if (!st) return;
  const p = st.players[me]; if (!p) return;
  // treasury rolls every frame; everything else refreshes at most 5x a second
  const target = p.gold + (p.income || 0) * 0.05;
  goldDisplay += (target - goldDisplay) * Math.min(1, dt * 8);
  if (Math.abs(target - goldDisplay) > Math.max(1e6, target)) goldDisplay = target;
  setText('tval', '$' + commas(Math.floor(goldDisplay)));
  const nowH = performance.now();
  if (nowH - lastHudFast < 200 && lastHud) return;
  lastHudFast = nowH;
  setStyle('lflag', 'background', `rgb(${p.color})`); setStyle('lflag', 'color', `rgb(${p.color})`);
  setText('lname', p.name); setText('lrank', ORIGINS[p.origin] ? `${ORIGINS[p.origin].icon} ${ORIGINS[p.origin].name}` : `${DOCTRINES[p.doctrine]?.icon || ''} ${DOCTRINES[p.doctrine]?.name || ''}`);
  setText('troops', sol(p.troops + (p.front || 0)));
  if (!$('reserves')) { const rf = document.createElement('div'); rf.id = 'reserves'; rf.className = 'reserves'; $('troopfill').parentElement.after(rf); }
  setHtmlId('reserves', `Reserves <b>${sol(p.troops)}</b> · At the front <b class="atf">${sol(p.front || 0)}</b>`); setStyle('troopfill', 'width', Math.min(100, p.troops / p.maxTroops * 100).toFixed(1) + '%');
  setText('land', fmt(p.tiles)); setText('share', `${(p.tiles / landTotal * 100).toFixed(1)}% of world · +${sol(p.growth)} soldiers/s`);
  { const parts = []; if (p.pop) parts.push(`<span title="Your people. Population fills the recruit pool, so a bigger, healthier nation fields a bigger army and earns more. Healthcare speeds growth; famine, war losses and nukes shrink it.">Population ${fmt(p.pop)}${p.popGrowth != null ? ` · <span style="color:${p.popGrowth >= 0 ? '#9fd39a' : '#ff8a65'}">${p.popGrowth >= 0 ? '+' : ''}${(+p.popGrowth).toFixed(1)}%/yr</span>` : ''}</span>${p.famine > 0 ? ` · <span style="color:#ff8a65;font-weight:700">🌾 Famine −${(p.famine * 8).toFixed(1)}%/min${p.popLoss > 0.005 ? ` (${Math.round(p.popLoss * 100)}% starved)` : ''}</span>` : ''}`); const mech = []; if (p.tanks) mech.push(`🚜 ${p.tanks.toLocaleString('en-US')} tanks`); if (p.planes) mech.push(`✈️ ${p.planes.toLocaleString('en-US')} aircraft`); if (p.recruits != null) parts.push(`<span title="Recruits: people of fighting age ready to be called up. They flow into your reserves; the Military budget raises mobilization.">Recruits ${fmt(p.recruits)}${p.mobil != null ? ` · mobilization ${(+p.mobil).toFixed(1)}%` : ''}</span>`); if (mech.length) parts.push(mech.join(' · ')); if (p.auto > 0) parts.push(`<span title="Robots work factories and fill the ranks: automation raises output, and robot troops fight without drawing on your population.">🤖 Automation ${Math.round(p.auto)}%${p.robots ? ` · ${sol(p.robots)} robot troops` : ''}</span>`); setHtmlId('pop', parts.join('<br>')); }
  setText('towns', `${p.cities} · ${p.improved || 0}`);
  setStyle('stab', 'width', p.stability + '%'); setText('stabv', Math.round(p.stability));
  { const k = (p.stability - 50) / 50, m = v => (v >= 0 ? '+' : '−') + Math.abs(Math.round(v)) + '%';
    setText('stabfx', k >= 0 ? `${m(25 * k)} income · ${m(20 * k)} recruits · ${m(10 * k)} morale` : `${m(50 * k)} income · ${m(60 * k)} recruits · ${m(25 * k)} morale${p.stability < 20 ? ' · DESERTIONS' : ''}`);
    const sm = $('stabm'); if (sm) sm.className = 'meter ' + (p.stability < 25 ? 'crit' : p.stability < 45 ? 'warn' : p.stability > 75 ? 'great' : ''); }
  setText('ratiot', '· ' + sol(p.troops * ratio) + ' soldiers');
  { const yr = st.year ?? p.year; if (yr) { const m = Math.floor((yr % 1) * 12 + 1e-6); setText('tyear', `📅 ${MONTHS[m]} ${Math.floor(yr)}`); } }
  { const ready = !p.offer && !p.autoSci && p.prices && p.sp >= p.prices.draw, pend = !!p.offer?.length && !p.autoSci;
    setHtmlId('tsci', `🔬 <b>${fmt(p.sp || 0)}</b> SP <span>+${fmt(p.spRate || 0)}/s</span>${p.autoSci ? ' · <em>📋 auto</em>' : pend ? ' · <em>choose a discovery!</em>' : ready ? ' · <em>discovery ready</em>' : ''}`);
    const hot = ready || pend; $('openTech').classList.toggle('ready', hot); $('tsci').classList.toggle('ready', hot); }
  updateRegimeHud();
  setText('tinc', `${p.income >= 0 ? '+' : '−'}$${fmt(Math.abs(p.income))}/s · tax ${Math.round((p.tax ?? 0.3) * 100)}%${p.interest ? ` · interest ${(p.interest * 100).toFixed(2)}%/s` : ''}`);
  const fx = [];
  const t = st.tick, left = k => Math.ceil((p.fx[k] - t) / 10);
  const FXN = { broadcast: '📻 Broadcast', festival: '🌾 Festival', fieldhosp: '💉 Field hospitals', fortify: '🧱 Fortified', railpush: '🚂 Rail surge', recon: '🛰️ Recon' };
  for (const k in FXN) if (p.fx[k] > t) fx.push(`${FXN[k]} ${left(k)}s`);
  if (p.extra?.mil || p.extra?.soc) fx.push('💡 Eureka ready');
  const unit = unitBadge(p); if (unit) fx.push(unit);
  for (const a of p.allies) fx.push(`🤝 ${esc(P(a).name)}`);
  if (p.stability < 30) fx.push(`<span class="fx bad">⚠️ Unrest</span>`);
  setHtmlId('effects', fx.map(f => f.startsWith('<') ? f : `<span class="fx">${f}</span>`).join(''));
  if (p.combo >= 5) {
    $('combo').classList.remove('hidden'); setText('cnum', String(p.combo)); setText('cmult', 'x' + comboMult(p.combo));
    if (p.combo !== comboShown) { $('combo').classList.remove('bump'); void $('combo').offsetWidth; $('combo').classList.add('bump'); }
  } else $('combo').classList.add('hidden');
  comboShown = p.combo;
  if (st.phase === 'spawn') {
    const s = Math.max(0, Math.ceil((st.spawnTicks - st.tick) / 10));
    setHtmlId('phase', `${p.spawned ? 'Homeland chosen' : 'CHOOSE YOUR HOMELAND'} · ${s}s<small>Click any land to plant your flag. Click again to move.</small>`);
  } else if (!p.alive && st.phase !== 'over') setHtmlId('phase', `SPECTATING<small>You were eliminated</small>`);
  else setHtmlId('phase', armed ? `<small style="color:#ffcf6a">${armedHint()} · Esc to cancel</small>` : '');
  if (st.doomsday) {
    const s = Math.max(0, Math.ceil((st.doomsday.at - st.tick) / 10));
    $('doom').classList.remove('hidden');
    setHtmlId('doom', `💀 DOOMSDAY DEVICE · ${s}s<small>${st.doomsday.pid === me ? 'Hold your capital!' : `Capture ${esc(P(st.doomsday.pid).name)}'s capital to stop it`}</small>`);
    $('doom').onclick = () => R.flyTo(st.doomsday.tile, Math.max(R.cam.z, 6));
  } else $('doom').classList.add('hidden');
  renderCrises(p);
  if (performance.now() - lastHud > 500) {
    lastHud = performance.now();
    // leaderboard: top 12 + you, rebuilt only when it changed
    const list = st.players.filter(q => q.alive).sort((a, b) => b.tiles - a.tiles);
    const mine = list.findIndex(q => q.id === me);
    const show = list.slice(0, 12); if (mine >= 12) show.push(list[mine]);
    const canAlly = st.phase === 'play' && p.alive;
    const rows = show.map(q => {
      const rk = q.id === me ? mine + 1 : list.indexOf(q) + 1;
      let ab = '';
      if (canAlly && q.id !== me && !q.allies.includes(me)) { const ai = allyInfo(q.id); if (ai) ab = `<span class="ally-btn" data-ally="${q.id}" style="margin-left:4px;padding:0 5px;border-radius:6px;border:1px solid #3a5288;font-size:10.5px;cursor:pointer;color:#bfe3ff">🤝${pct(ai.odds)}%</span>`; }
      return `<div class="brow ${q.id === me ? 'me' : ''}" data-id="${q.id}"><span class="rk">${rk}</span><div class="sw" style="background:rgb(${q.color})"></div><span class="n">${q.allies.includes(me) ? '🤝 ' : ''}${q.bot ? '' : '🧑 '}${esc(q.name)}</span>${ab}<span class="pct">${(q.tiles / landTotal * 100).toFixed(1)}%</span></div>`;
    }).join('');
    const RG = st.regime; let rrow = '';
    if (RG && !RG.collapsed) rrow = `<div class="brow regime" title="The Sovereign Directorate never negotiates: no peace, no alliances, no diplomacy."><span class="rk">🏴</span><div class="sw" style="background:rgb(${REGIME.color})"></div><span class="n">${esc(REGIME.name)}</span><span class="pct">${(RG.tiles / landTotal * 100).toFixed(1)}%</span></div>`;
    const boardHtml = rrow + rows + (list.length > show.length ? `<div class="brow more" style="opacity:.55;font-size:11px;justify-content:center">+${list.length - show.length} more nations</div>` : '');
    if (boardHtml !== lastBoardSig && !$('blist').matches(':hover')) {
      lastBoardSig = boardHtml; $('blist').innerHTML = boardHtml;
      $('blist').querySelectorAll('.brow[data-id]').forEach(el => el.onclick = ev => {
        const ab = ev.target.closest('[data-ally]');
        if (ab) { ev.stopPropagation(); audio.click(); net.send({ type: 'ally', target: +ab.dataset.ally }); ab.textContent = '🤝…'; return; }
        const q = P(+el.dataset.id); if (q.capital >= 0) R.flyTo(q.capital);
      });
    }
    renderCities(); renderBudget(); renderProjects(); renderArsenal(); renderRetal(); R.silos = st.players[me]?.silos || []; if (!$('tech').classList.contains('hidden')) renderScience(); renderCityPanel();
  }
}
let crisisSig = '';
const REGIME_PHASE = ['', 'hollow', 'consolidating', 'awake: on the offensive', 'broken: defending'];
function regimeWord(s) { return s < 0.35 ? 'hollow' : s < 0.8 ? 'weak' : s < 1.4 ? 'reforming' : s < 2 ? 'strong' : s < 2.5 ? 'formidable' : 'fearsome'; }
let regimeSig = '';
function updateRegimeHud() {
  const el = $('regime'); const RG = st?.regime; if (!el) return;
  if (!RG || st.phase !== 'play') { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const plan = RG.plan && RG.plan.pid === me ? Math.max(0, Math.ceil((RG.plan.at - st.tick) / 10)) : -1;
  const onMe = (st.rops || []).filter(o => o[0] === me);
  const html = RG.collapsed ? '🏴 The Sovereign Directorate has collapsed' :
    `<div class="rgh">🏴 SOVEREIGN DIRECTORATE <span>${(RG.tiles / landTotal * 100).toFixed(1)}% of the world</span></div>` +
    `<div class="rgs">${RG.broken ? '<b>Broken</b>' : `Strength <b>${regimeWord(RG.str)}</b>`}<div class="rgbar"><div style="width:${Math.min(100, RG.str / 3 * 100).toFixed(1)}%"></div></div>${REGIME_PHASE[RG.phase] || ''} · ${sol(RG.troops || 0)} soldiers</div>` +
    (plan >= 0 ? `<div class="rgw">${RG.plan.nuke ? '☢️ Warhead aimed at you' : '⚠️ Offensive against you'} in ${plan}s</div>` : '') +
    (onMe.length ? `<div class="rgw">⚔️ Under attack: ${sol(onMe.reduce((a, o) => a + o[1], 0))} soldiers</div>` : '');
  if (html !== regimeSig) { regimeSig = html; el.innerHTML = html; el.classList.toggle('alert', plan >= 0 || onMe.length > 0); }
  el.onclick = () => { const t = RG.plan?.pid === me ? RG.plan.tile : onMe[0]?.[2]; if (t >= 0) R.flyTo(t, Math.max(R.cam.z, 6)); };
}
function renderCrises(p) {
  const box = $('crises'); if (!box) return;
  const mine = (st.crises || []).filter(c => c[1] === me);
  const sig = mine.map(c => c[0] + ':' + (p.gold >= c[4] ? 1 : 0)).join(',');
  if (sig !== crisisSig) {
    crisisSig = sig;
    box.innerHTML = mine.map(([id, , kind, , cost]) => {
      const D = DISASTERS[kind] || { name: kind, icon: '⚠️', fix: 'Respond', fixDesc: '' };
      return `<div class="crisis" data-id="${id}"><div class="ch">${D.icon} ${D.name.toUpperCase()} <span class="cc" data-cd="${id}"></span></div><div class="cfx"><b>${D.fix}</b> · ${D.fixDesc}</div><button class="btn tiny ${p.gold >= cost ? 'gold' : ''}" data-pay="${id}" ${p.gold >= cost ? '' : 'disabled'}>Pay $${fmt(cost)}</button></div>`;
    }).join('');
    box.querySelectorAll('[data-pay]').forEach(b => b.onclick = () => { audio.init(); audio.register(); net.send({ type: 'respond', id: +b.dataset.pay }); b.disabled = true; });
  }
  for (const [id, , , , , deadline] of mine) { const el = box.querySelector(`[data-cd="${id}"]`); if (el) el.textContent = Math.max(0, Math.ceil((deadline - st.tick) / 10)) + 's'; }
}
function depositAt(tile) { return (st?.deposits || []).find(d => d[0] === tile); }
function depositLine(tile) {
  const d = depositAt(tile); if (!d) return '';
  const D = DEPOSITS[d[1]] || { name: 'Deposit', icon: '💎', mult: 1 };
  const secs = Math.max(0, Math.ceil((d[2] - st.tick) / 10));
  return `${D.icon} ${D.name}: capture for a cash prize, then +${Math.round(30 * D.mult)}% income while held (${secs}s left)${d[3] >= 0 ? ' · held by ' + (d[3] === me ? 'you' : esc(P(d[3]).name)) : ''}`;
}
function armedHint() {
  if (!armed) return '';
  if (armed.kind === 'project') return { megacity: 'Click one of your cities to grant it a Megacity Charter', found: 'Click your own land, at least 6 tiles from any city, to found a new city', revolution: 'Click a rival nation to export the revolution there', climate: 'Click a rival nation to strike it with engineered weather' }[armed.id] || 'Click the target';
  if (armed.id === 'missile') return 'Click any land to fire a ballistic missile';
  const D = DECREES[armed.id];
  if (armed.id === 'nuke') return 'Click the target for the nuclear strike';
  if (armed.id === 'orbital') return 'Click the target for the orbital laser';
  if (armed.id === 'shell') return 'Click an enemy coast within 25 tiles of your Naval Bases';
  if (armed.id === 'invade') return `Click any shore to land ${sol(st.players[me].troops * ratio)} soldiers by sea`;
  return D.target === 'tile' ? 'Click your own land' : D.target === 'ally' ? 'Click an ally' : 'Click the target nation';
}

// ---------------- decrees / science / cities ----------------
const has = (p, t) => p.tech?.includes(t);
function coastal(tile, r = 2) {
  const x = tile % world.W, y = (tile / world.W) | 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= world.W || yy >= world.H) continue; if (!world.terrain[yy * world.W + xx]) return true; }
  return false;
}
function decreeCost(p, d) { return p.prices?.d[d] ?? DECREES[d].cost * MONEY; }
function decreeSp(p, d) { return p.prices?.dsp?.[d] ?? 0; }
// don't rebuild a card list under the cursor, so clicks never land on a replaced element
function setHTML(el, html) { if (el.childElementCount && el.matches(':hover')) return; if (el.innerHTML !== html) el.innerHTML = html; }
const decreeLocked = (p, k) => (DECREES[k].tech && !has(p, DECREES[k].tech)) || (DECREES[k].proj && !p.proj?.[DECREES[k].proj]);
function decreeDisabled(p, k) {
  const D = DECREES[k], cost = decreeCost(p, k), spc = decreeSp(p, k), cd = Math.ceil(((p.cd[k] || 0) - st.tick) / 10);
  return decreeLocked(p, k) || p.gold < cost || (p.sp || 0) < spc || cd > 0 || st.phase !== 'play' || (D.target === 'ally' && !p.allies.length);
}
function priceTag(p, k) { const c = decreeCost(p, k), s = decreeSp(p, k); return [c ? '$' + fmt(c) : '', s ? `🔬${fmt(s)}` : ''].filter(Boolean).join(' + ') || 'free'; }
function renderDecrees() {}

// ----- science: one pool of discoveries from both fields, pick one of three -----
let sciTab = 'mil', codexOpen = false, sciSig = '';
function renderScience() {
  if (!st || $('tech').classList.contains('hidden')) return;
  const p = st.players[me]; if (!p) return;
  const yr = st.year || START_YEAR;
  const tsub = `<b class="spv">🔬 ${fmt(p.sp || 0)}</b> science points · <span>+${fmt(p.spRate || 0)}/s</span>. Spend them to draw three discoveries from Military Science and Society, and keep the one you like.`;
  if ($('tsub').innerHTML !== tsub) $('tsub').innerHTML = tsub;
  const n = picksIn(p), era = eraOf(p, 'all', yr), cost = p.prices?.draw ?? 0, offer = p.offer, nextEra = ERAS[era];
  const pctv = Math.min(100, (p.sp || 0) / Math.max(1, cost) * 100);
  const avail = TECH_KEYS.filter(k => techAvailable(p, k, yr)).length;
  const eta = cost > (p.sp || 0) && p.spRate > 0 ? ` · next draw in ${Math.ceil((cost - p.sp) / p.spRate)}s` : '';
  const btn = offer ? `<button class="btn gold sbtn" data-open="1">Choose your discovery</button>`
    : avail ? `<button class="btn ${p.sp >= cost ? 'gold' : ''} sbtn" data-draw="1" ${p.sp >= cost ? '' : 'disabled'}>Draw ${3 + (p.extra ? 1 : 0)} discoveries · 🔬${fmt(cost)}</button>`
      : `<button class="btn sbtn" disabled>Nothing open: next era in ${nextEra ? Math.round(nextEra.year) : '—'}</button>`;
  const auto = `<div class="sauto"><label class="tgl"><input type="checkbox" id="autoSci" ${p.autoSci ? 'checked' : ''}> 📋 Planning Bureau: draw and choose discoveries automatically</label></div>`;
  const chips = f => { const seen = new Set(); return (p.tech || []).filter(k => TECHS[k]?.field === f && !seen.has(k) && seen.add(k)).map(k => { const c = TECHS[k].repeat ? repCount(p, k) : 0; return `<span class="chip" data-k="${k}" title="${esc(TECHS[k].name + ': ' + TECHS[k].desc)}">${TECHS[k].icon}${c > 1 ? `<sub>${c}</sub>` : ''}</span>`; }).join(''); };
  const owned = Object.entries(FIELDS).map(([f, F]) => `<div class="sown2" style="--fc:${F.color}"><div class="sfn">${F.icon} ${F.name}</div><div class="sowned">${chips(f) || '<i>No discoveries yet</i>'}</div></div>`).join('');
  const pool = `<div class="sfield one"><div class="sera">Era ${era}: <b style="color:${ERAS[era - 1].color}">${ERAS[era - 1].name}</b> · ${n} discoveries${nextEra ? ` · <span title="An era opens when the calendar reaches its year and you hold enough discoveries">next: ${nextEra.name} (${Math.round(nextEra.year)}, ${Math.max(0, nextEra.picks - n)} more)</span>` : ''}${eta}</div>
    <div class="sbar"><div style="width:${pctv.toFixed(1)}%"></div></div>${btn}${auto}
    <div class="srep">♻️ Repeatable discoveries (drills, fortification works, fiscal reform...) can turn up in any draw and stack up to 10 times. Key discoveries are favored so you don't miss them.</div>${owned}</div>`;
  const html = `<div class="sfields">${pool}</div><div class="codexbar"><button class="btn tiny" id="codexBtn">${codexOpen ? 'Hide' : 'Show'} the full codex (${TECH_KEYS.length} discoveries)</button><span class="cx-tabs">${codexOpen ? Object.entries(FIELDS).map(([f, F]) => `<button class="btn tiny ${sciTab === f ? 'gold' : ''}" data-tab="${f}">${F.icon} ${F.short}</button>`).join('') : ''}</span></div>${codexOpen ? codexHtml(p, sciTab, yr) : ''}`;
  if (html === sciSig) return; sciSig = html;
  $('tcols').innerHTML = html;
  $('tcols').querySelectorAll('[data-draw]').forEach(b => b.onclick = () => { audio.click(); net.send({ type: 'draw' }); });
  $('tcols').querySelectorAll('[data-open]').forEach(b => b.onclick = () => openDraw());
  const as = $('autoSci'); if (as) as.onchange = () => { audio.click(); net.send({ type: 'auto', sci: as.checked }); pop(as.parentElement, as.checked ? '📋 Bureau at work' : 'You choose again', as.checked ? '#7bed9f' : '#ffb46b'); tutEvent('autosci', as.checked); };
  $('codexBtn').onclick = () => { codexOpen = !codexOpen; audio.swoosh(); renderScience(); };
  $('tcols').querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { sciTab = b.dataset.tab; audio.click(); renderScience(); });
}
function codexHtml(p, f, yr) {
  return `<div class="codex">${ERAS.map((E, k) => {
    const list = TECH_KEYS.filter(x => TECHS[x].field === f && TECHS[x].era === k + 1); if (!list.length) return '';
    return `<div class="cxera"><div class="cxh" style="color:${E.color}">ERA ${k + 1} · ${E.name.toUpperCase()} <small>${E.years}</small></div><div class="cxrow">${list.map(x => {
      const T = TECHS[x], cnt = T.repeat ? repCount(p, x) : 0, own = T.repeat ? cnt >= (T.max || 10) : has(p, x), av = techAvailable(p, x, yr), why = own ? '' : techBlock(p, x, yr);
      return `<div class="cx ${own ? 'own' : av ? 'av' : why.startsWith('Closed') ? 'closed' : 'lock'}" data-k="${x}"><b>${T.icon} ${T.name}</b><small>${T.desc}</small>${T.group ? '<i class="fork">rival paths</i>' : ''}${T.repeat ? `<i class="fork">♻️ ${cnt}/${T.max || 10}</i>` : ''}${!own && !av && why ? `<em>${why}</em>` : own ? '<em class="ok">✓ adopted</em>' : '<em class="ok">in the draw pool</em>'}</div>`;
    }).join('')}</div></div>`;
  }).join('')}</div>`;
}
function openTech() { audio.init(); audio.swoosh(); $('tech').classList.remove('hidden'); sciSig = ''; renderScience(); tutEvent('sciopen'); }
// the 1-of-3 draft
let drawField = null;
function openDraw() {
  const p = st?.players[me]; if (!p?.offer?.length) return;
  drawField = 'all'; const offer = p.offer;
  const rr = Math.round((p.prices?.draw || 0) * 0.3);
  $('draw').classList.remove('hidden');
  $('draw').innerHTML = `<div class="drawm" style="--fc:#f1d27a"><div class="dh">🔬 SCIENCE</div><div class="ds">Choose one discovery. The others return to the pool.</div>
    <div class="dcards">${offer.map((k, n) => { const T = TECHS[k], E = ERAS[T.era - 1], F = FIELDS[T.field]; return `<div class="dcard" data-k="${k}" style="animation-delay:${n * 0.08}s;--fc:${F.color}"><div class="dera" style="color:${E.color}">${F.icon} ${F.short} · ${T.repeat ? `♻️ REPEATABLE ${repCount(p, k)}/${T.max || 10}` : `ERA ${T.era} · ${E.name}`}</div><div class="dicon">${T.icon}</div><div class="dname">${T.name}</div><div class="ddesc">${T.desc}</div>${T.group ? '<div class="dfork">Taking this closes its rival paths</div>' : ''}<div class="dkey">${n + 1}</div></div>`; }).join('')}</div>
    <div class="dfoot"><button class="btn tiny" id="drawReroll" ${(p.sp || 0) >= rr ? '' : 'disabled'}>🎲 Redraw · 🔬${fmt(rr)}</button><button class="btn tiny" id="drawLater">Decide later</button></div></div>`;
  $('draw').querySelectorAll('.dcard').forEach(el => el.onclick = () => pickDraw(el.dataset.k));
  $('drawReroll').onclick = () => { audio.click(); net.send({ type: 'reroll' }); };
  $('drawLater').onclick = () => { $('draw').classList.add('hidden'); drawField = null; };
  audio.swoosh();
}
function pickDraw(k) { if (!drawField) return; net.send({ type: 'pick', field: 'all', t: k }); $('draw').classList.add('hidden'); drawField = null; audio.click(); }

// ----- cities: improvements, focus, names -----
let cityTile = -1;
const myCities = () => [...st.buildings].filter(([, b]) => b.type === 'city' && b.owner === me).sort((a, b) => (b[1].capital - a[1].capital) || b[1].lvl - a[1].lvl);
function impCost(p, k, lvl) { return p.prices?.imp?.[k]?.[lvl] ?? IMPROVEMENTS[k].base * MONEY * Math.pow(3, lvl); }
const usedLv = b => Object.values(b.imp || {}).reduce((a, v) => a + (v || 0), 0);
function impProblem(p, k, i, b) {
  const I = IMPROVEMENTS[k], lvl = b.imp?.[k] || 0;
  if (I.tech && !has(p, I.tech)) return `Unlock with ${TECHS[I.tech].name}`;
  if (I.proj && !p.proj?.[I.proj]) return `Needs the ${PROJECTS[I.proj].name} project`;
  if (I.coastal && !coastal(i, 3)) return 'Coastal cities only';
  if (lvl >= (I.max || IMP_MAX)) return 'Fully upgraded';
  if (usedLv(b) >= b.lvl) return 'No room: grow the city';
  if (p.gold < impCost(p, k, lvl)) return `Need $${fmt(impCost(p, k, lvl) - p.gold)} more`;
  return '';
}
function renderCities() {
  if ($('cities').classList.contains('hidden') || !st) return;
  const list = myCities(), p = st.players[me];
  const on = (p?.autoBuild || 0) > 0, nb = p?.nextBuild;
  const ab = `<div class="cauto"><label class="tgl big"><input type="checkbox" id="cAutoBuild" ${on ? 'checked' : ''}> 🏗️ <b>Auto construction</b> <span class="muted">· 25% of taxes builds the most useful improvement it can</span></label>` +
    (on ? `<div class="cautos">Fund <b>$${fmt(p.buildFund || 0)}</b> · +$${fmt(p.buildFlow || 0)}/s${nb ? ` · next: ${IMPROVEMENTS[nb.k]?.icon || ''} ${IMPROVEMENTS[nb.k]?.name || ''} in ${esc(nb.name || 'a city')} at $${fmt(nb.cost)}` : ' · every city is full right now'}</div>` : '') + '</div>';
  { const box = $('cautobox'); if (box && box.dataset.sig !== ab) { box.dataset.sig = ab; box.innerHTML = ab; const cb = $('cAutoBuild'); if (cb) cb.onchange = () => { net.send({ type: 'tax', build: cb.checked ? 0.25 : 0 }); bud.build = cb.checked ? 0.25 : 0; audio.click(); pop(cb.parentElement, cb.checked ? '🏗️ Builders hired!' : 'Builders sent home', cb.checked ? '#7bed9f' : '#ffb46b'); tutEvent('autobuild', cb.checked); }; } }
  setHTML($('clist'), list.length ? list.map(([i, b]) => {
    const used = usedLv(b);
    return `<div class="crow ${i === cityTile ? 'sel' : ''}" data-t="${i}"><span class="cn">${b.capital ? '⭐ ' : ''}${esc(b.name || 'City')}</span><span class="cl">Lv ${b.lvl}</span><span class="cim">${Object.entries(b.imp || {}).filter(([, v]) => v > 0).map(([k, v]) => IMPROVEMENTS[k].icon + (v > 1 ? `<sub>${v}</sub>` : '')).join('')}${'<i class="slot"></i>'.repeat(Math.max(0, b.lvl - used))}</span><span class="cf">${FOCI[b.focus]?.icon || ''}</span></div>`;
  }).join('') : '<div class="tag">You hold no cities. Liberate one from the Directorate!</div>');
  $('clist').querySelectorAll('.crow').forEach(el => el.onclick = () => { openCity(+el.dataset.t, true); });
}
// ----- grand projects -----
let projSig = '';
function projCount(p, k) { return k === 'capital' ? p.ctier || 0 : p.proj?.[k] || 0; }
function projLock(p, k) {
  const J = PROJECTS[k];
  if (J.tech && !has(p, J.tech)) return `Needs ${TECHS[J.tech]?.name || J.tech}`;
  if (J.req && !p.proj?.[J.req]) return `Needs ${PROJECTS[J.req].name}`;
  if (J.awake && (st.regime?.phase || 1) < 3) return 'Opens when the Directorate awakens';
  if (projCount(p, k) >= J.max) return 'Completed';
  const cd = p.projCd?.[k] || 0; if (cd > st.tick) return `Ready again in ${Math.ceil((cd - st.tick) / 10)}s`;
  if (k === 'silos' && (p.silos || []).length >= 3) return 'All three silos are standing';
  if (J.regime && st.regime?.collapsed) return 'The Directorate has fallen';
  return '';
}
// a project shows only once its discovery (or the project it builds on) is in hand; one-off programs leave once done
function projShown(p, k) {
  const J = PROJECTS[k];
  if (J.tech && !has(p, J.tech)) return false;
  if (J.req && !p.proj?.[J.req]) return false;
  if (J.awake && ((st.regime?.phase || 1) < 3 || st.regime?.collapsed)) return false; // weapons against the Directorate appear when it awakens
  if (k === 'nukeprog' && p.proj?.nukeprog) return false; // its card makes way for the Enrichment Complex
  if (k === 'silos' && (p.silos || []).length >= 3) return false; // only needed to rebuild lost silos
  return true;
}
const PERKS = {
  crisis: { name: 'Crisis Management Agency', icon: '🚨', desc: 'Disaster relief is now paid for you whenever the treasury can afford it. You can switch it off in the Budget tab.' },
};
function renderProjects(force) {
  if ($('projects').classList.contains('hidden') || !st) return;
  const p = st.players[me]; if (!p) return;
  const card = k => {
    const J = PROJECTS[k], n = projCount(p, k), lock = projLock(p, k), cost = p.prices?.proj?.[k] ?? J.base, poor = p.gold < cost;
    const cnt = J.max > 1 ? `<div class="pcnt">${k === 'capital' ? `stage ${n}/5` : k === 'silos' ? `${(p.silos || []).length}/3 standing` : k === 'abm' && n ? `lvl ${n} · ${p.abm || 0}/${5 * n}` : n ? `×${n}` : ''}${k === 'missiles' && p.missiles ? ` · ${p.missiles} ready` : ''}</div>` : '';
    const auto = J.auto ? `<label class="pauto1" title="Buy this project automatically whenever it is ready and costs no more than half your treasury"><input type="checkbox" data-auto="${k}" ${p.autoProjSet?.[k] ? 'checked' : ''}> auto</label>` : '';
    const prog = !lock && poor ? `<div class="pbar"><i style="width:${Math.min(100, p.gold / cost * 100).toFixed(0)}%"></i></div>` : '';
    return `<div class="card pj ${lock || poor ? 'dis' : 'ready'} ${lock === 'Completed' ? 'done' : ''} ${armed?.id === k ? 'armed' : ''}" data-k="${k}">${cnt}<div class="t">${J.icon} ${k === 'capital' && n < 5 ? CAPITAL_TIERS[n] : J.name}</div>${lock ? `<div class="req">${esc(lock)}</div>` : ''}<div class="c">$${fmt(cost)}</div>${prog}${auto}</div>`;
  };
  const sect = (cat, label) => { const ks = PROJECT_KEYS.filter(k => PROJECTS[k].cat === cat && projShown(p, k)); return ks.length ? `<div class="psec">${label}</div>` + ks.map(card).join('') : ''; };
  const html = `<div class="pauto">Hover a project to read what it does. Tick <b>auto</b> to have it bought for you.</div>` + sect('civ', '🏙️ Civilian') + sect('mil', '⚔️ Military');
  if (!force && (html === projSig || $('plist').matches(':hover'))) return;
  projSig = html; $('plist').innerHTML = html;
  $('plist').querySelectorAll('[data-auto]').forEach(cb => { cb.onclick = e => e.stopPropagation(); cb.onchange = () => { const k = cb.dataset.auto; net.send({ type: 'auto', projKey: k, on: cb.checked }); audio.click(); pop(cb.parentElement, cb.checked ? '🤖 On autopilot' : 'Manual', cb.checked ? '#7bed9f' : '#ffb46b'); if (cb.checked) tutEvent('project'); }; });
  $('plist').querySelectorAll('.card').forEach(el => el.onclick = () => {
    const k = el.dataset.k, J = PROJECTS[k], p2 = st.players[me];
    const lock = projLock(p2, k); audio.click();
    if (lock) { toast(`${J.name}: ${lock}.`); shake(el); return; }
    if (p2.gold < (p2.prices?.proj?.[k] ?? J.base)) { toast(`${J.name}: you need $${fmt((p2.prices?.proj?.[k] ?? J.base) - p2.gold)} more.`); shake(el); return; }
    if (J.target) { armed = { kind: 'project', id: k }; R.aimRadius = k === 'found' ? 6 : 0; $('projects').classList.add('hidden'); return; }
    net.send({ type: 'project', k }); burst(el, '#ffd84a'); pop(el, '−$' + fmt(p2.prices?.proj?.[k] ?? J.base), '#ffd84a');
  });
}
wireTips($('plist'), '.card.pj', (p, k) => { const J = PROJECTS[k]; if (!J) return ''; const lock = projLock(p, k); return `<b>${J.icon} ${esc(J.name)}</b><br>${J.desc}${lock ? `<br><span style="color:#ff8a8a">${esc(lock)}</span>` : ''}${J.auto ? '<br><span style="color:#9fd3ff">Can be automated.</span>' : ''}`; });
// ----- retaliation: warheads inbound on your land -----
let retal = null;
function incomingNuke(e) {
  const p = st.players[me]; if (!p?.alive) return;
  const now = performance.now();
  if (!retal || now > retal.until) retal = { by: new Map(), until: 0, first: e.at };
  retal.by.set(e.pid, (retal.by.get(e.pid) || 0) + 1); retal.until = Math.max(retal.until, now + (e.at - st.tick) * 100); retal.at = Math.max(retal.at || 0, e.at);
  renderRetal();
}
function renderRetal() {
  const el = $('retal'), p = st?.players?.[me]; if (!el || !p) return;
  if (!retal || performance.now() > retal.until) { el.classList.add('hidden'); retal = null; return; }
  const bombs = p.bombs || 0, silos = (p.silos || []).length, inc = [...retal.by.values()].reduce((a, b) => a + b, 0);
  const who = [...retal.by.keys()], names = who.map(id => id < 0 ? 'the Sovereign Directorate' : esc(P(id).name)).join(', ');
  const left = Math.max(0, (retal.at - st.tick) / 10).toFixed(1);
  const can = bombs > 0 && silos > 0, prop = Math.max(1, Math.min(bombs, inc));
  const html = `<div class="rth">☢️ NUCLEAR ATTACK · ${inc} warhead${inc > 1 ? 's' : ''} inbound · impact in <b id="rtT">${left}</b>s</div><div class="rtb">Launched by ${names}.</div>` +
    (can ? `<div class="rtbtn"><button class="btn red" data-r="all">Retaliate with everything (${bombs})</button><button class="btn gold" data-r="prop">Proportional response (${prop})</button><button class="btn" data-r="pick">Choose targets…</button><button class="btn" data-r="hold">Hold fire</button></div>`
      : `<div class="rtb muted">${bombs ? 'You hold no silo to launch from.' : 'You have no warheads to answer with.'}</div><div class="rtbtn"><button class="btn" data-r="hold">Dismiss</button></div>`);
  if (el.dataset.sig !== html.replace(/<b id="rtT">[^<]*<\/b>/, '')) {
    el.dataset.sig = html.replace(/<b id="rtT">[^<]*<\/b>/, ''); el.innerHTML = html; el.classList.remove('hidden');
    el.querySelectorAll('[data-r]').forEach(b => b.onclick = () => {
      const r = b.dataset.r, pp = st.players[me]; audio.click();
      if (r === 'all') net.send({ type: 'launch', n: pp.bombs, targets: who, mode: 'capital' });
      if (r === 'prop') net.send({ type: 'launch', n: Math.max(1, Math.min(pp.bombs, inc)), targets: who, mode: 'capital' });
      if (r === 'pick') { arsSel = new Set(who); if ($('arsenal').classList.contains('hidden')) toggleDrawer('arsenal'); else renderArsenal(true); }
      retal = null; el.classList.add('hidden');
    });
  } else { const t = $('rtT'); if (t) t.textContent = left; }
}
// ----- nuclear arsenal -----
let arsSig = '', arsSel = new Set(), arsN = 1, arsMode = 'capital', arsArmed = 0, arsFire = 'single';
const ARS_MODES = { capital: ['🎯 Decapitation', 'Their capital first, then their biggest cities'], cities: ['🏙️ Counter-value', 'Their largest cities'], force: ['⚔️ Counter-force', 'Their ground nearest your lines, to break the front'] };
function renderArsenal(force) {
  const btn = $('openArsenal'), p = st?.players?.[me]; if (!btn || !p) return;
  const show = !!p.proj?.nukeprog || (p.bombs || 0) >= 1;
  if (btn.classList.contains('hidden') === show) { btn.classList.toggle('hidden', !show); if (show) { btn.classList.add('nukenew'); setTimeout(() => btn.classList.remove('nukenew'), 12000); } }
  if ($('arsenal').classList.contains('hidden')) return;
  const foes = st.players.filter(q => q.alive && q.id !== me && !(p.allies || []).includes(q.id)).sort((a, b) => b.tiles - a.tiles);
  const opts = [...(st.regime && !st.regime.collapsed ? [{ id: -1, name: 'The Sovereign Directorate', tiles: st.regime.tiles }] : []), ...foes];
  for (const id of [...arsSel]) if (!opts.some(o => o.id === id)) arsSel.delete(id);
  const bombs = p.bombs || 0, plants = p.plants || 0, prog = p.nukeProg || 0;
  if (arsFire === 'single') arsN = 1; else arsN = Math.max(Math.min(2, bombs || 1), Math.min(bombs || 1, arsN));
  const silos = (p.silos || []).length;
  const eta = plants ? Math.ceil((100 - prog) / plants) : 0; // one month per second
  const ecost = p.prices?.proj?.enrichproj ?? PROJECTS.enrichproj.base, elock = projLock(p, 'enrichproj');
  const level = !silos ? ['OFFLINE', 'bad'] : bombs >= 5 ? ['DEFCON 1', 'd1'] : bombs >= 2 ? ['DEFCON 2', 'd2'] : bombs >= 1 ? ['DEFCON 3', 'd3'] : ['DEFCON 4', 'd4'];
  const heads = bombs ? `<div class="nheads">${'<i>☢️</i>'.repeat(Math.min(bombs, 24))}${bombs > 24 ? `<b>+${bombs - 24}</b>` : ''}</div>` : '<div class="nheads empty">No warheads yet</div>';
  const head = `<div class="ncmd"><div class="nstat ${level[1]}"><span>${level[0]}</span><small>${silos}/3 silos · ${plants} plant${plants === 1 ? '' : 's'}</small></div>${heads}` +
    `<div class="nprod"><div class="nbar"><i style="width:${Math.min(100, prog).toFixed(0)}%"></i></div><div class="nprodt">${plants ? `Next warhead <b>${prog.toFixed(0)}%</b> · about <b>${eta}s</b> (+${plants}%/month)` : '<span class="bad">No enrichment plants: nothing is being built.</span>'}</div>` +
    `<button class="btn tiny gold" id="nEnrich" ${elock || p.gold < ecost ? 'disabled' : ''} title="${elock ? esc(elock) : 'Build an Enrichment Complex now'}">⚛️ ${p.proj?.enrichproj ? '+1 plant' : '+3 plants'} · $${fmt(ecost)}</button></div>` +
    `<div class="nabm">🛡️ Missile defense: ${p.abmLv ? `level ${p.abmLv}, <b>${p.abm}</b>/${5 * p.abmLv} interceptors` : 'none (Grand Projects)'}</div></div>`;
  const fm = `<div class="asec">Fire mode</div><div class="nfire"><button class="nseg ${arsFire === 'single' ? 'on' : ''}" data-f="single">🎯 Single warhead<small>one precise strike</small></button><button class="nseg ${arsFire === 'salvo' ? 'on' : ''}" data-f="salvo" ${bombs > 1 ? '' : 'disabled'}>💥 Salvo<small>${bombs > 1 ? 'several at once' : 'needs 2+ warheads'}</small></button></div>`;
  const tg = `<div class="asec">Targets <span class="muted">(pick one or more; a salvo is shared out between them)</span></div><div class="atg">${opts.map(o => `<label class="atgt ${arsSel.has(o.id) ? 'on' : ''}"><input type="checkbox" data-t="${o.id}" ${arsSel.has(o.id) ? 'checked' : ''}> ${o.id < 0 ? '🏴' : `<i style="background:${col(o.id)}"></i>`} ${esc(o.name)} <small>${fmt(o.tiles)} tiles</small></label>`).join('') || '<i class="muted">No enemies to target</i>'}</div>`;
  const md = `<div class="asec">Doctrine</div><div class="amode">${Object.entries(ARS_MODES).map(([k, [n, d]]) => `<button class="btn tiny ${arsMode === k ? 'gold' : ''}" data-m="${k}" title="${esc(d)}">${n}</button>`).join('')}<span class="muted">${esc(ARS_MODES[arsMode][1])}</span></div>`;
  const sizes = [2, 3, 5, 10].filter(n => n < bombs);
  const cnt = arsFire === 'salvo' && bombs > 1 ? `<div class="asec">Salvo size</div><div class="acnt">${sizes.map(n => `<button class="btn tiny ${arsN === n ? 'gold' : ''}" data-n="${n}">${n}</button>`).join('')}<button class="btn tiny ${arsN === bombs ? 'gold' : ''}" data-n="${bombs}">All ${bombs}</button><input type="range" id="arsN" min="2" max="${bombs}" value="${arsN}"><b id="arsNv">${arsN}</b></div>` : '';
  const can = bombs > 0 && silos > 0 && arsSel.size > 0;
  const what = arsN > 1 ? `SALVO OF ${arsN}` : '1 WARHEAD';
  const fire = `<button class="btn red sbtn nlaunch ${arsArmed > performance.now() ? 'armed' : ''}" id="arsFire" ${can ? '' : 'disabled'}>${arsArmed > performance.now() ? `⚠️ CONFIRM: LAUNCH ${what}` : `☢️ LAUNCH ${what}`}</button><div class="muted small">${!bombs ? 'Warheads come from your enrichment plants.' : !silos ? 'You hold no silo: rebuild the Nuclear Silo Network in Grand Projects.' : !arsSel.size ? 'Pick a target first.' : 'Click twice to launch. Air and missile defenses may shoot some down, and every blast darkens the world\'s sky.'}</div>`;
  const html = head + fm + tg + md + cnt + fire;
  if (!force && html === arsSig) return;
  arsSig = html; $('alist').innerHTML = html;
  $('alist').querySelectorAll('[data-t]').forEach(el => el.onchange = () => { const id = +el.dataset.t; if (el.checked) arsSel.add(id); else arsSel.delete(id); audio.click(); if (el.checked) pop(el.parentElement, '🎯 Target locked', '#ff8a7a'); renderArsenal(true); });
  $('alist').querySelectorAll('[data-m]').forEach(el => el.onclick = () => { arsMode = el.dataset.m; audio.click(); renderArsenal(true); });
  $('alist').querySelectorAll('[data-f]').forEach(el => el.onclick = () => { arsFire = el.dataset.f; if (arsFire === 'salvo') arsN = Math.min(bombs, Math.max(2, arsN)); audio.click(); renderArsenal(true); });
  $('alist').querySelectorAll('[data-n]').forEach(el => el.onclick = () => { arsN = +el.dataset.n; audio.click(); renderArsenal(true); });
  const r = $('arsN'); if (r) { r.oninput = () => { arsN = +r.value; $('arsNv').textContent = arsN; }; r.onchange = () => renderArsenal(true); }
  const en = $('nEnrich'); if (en) en.onclick = () => { audio.click(); net.send({ type: 'project', k: 'enrichproj' }); burst(en, '#7df9e8'); pop(en, '−$' + fmt(ecost), '#ffd84a'); };
  const f = $('arsFire'); if (f) f.onclick = () => {
    if (arsArmed < performance.now()) { arsArmed = performance.now() + 4000; audio.alarm?.(); shake(f); renderArsenal(true); setTimeout(() => renderArsenal(true), 4100); return; }
    arsArmed = 0; audio.init(); net.send({ type: 'launch', n: arsN, targets: [...arsSel], mode: arsMode }); flash('rgba(255,90,40,.35)'); renderArsenal(true);
  };
}
function openCity(i, fly) {
  const b = st?.buildings.get(i); if (!b || b.owner !== me) return;
  cityTile = i; $('citypanel').classList.remove('hidden'); renderCityPanel(true); audio.swoosh(); tutEvent('cityopen');
  if (fly) R.flyTo(i, Math.max(R.cam.z, 7));
}
let cityPanelSig = '';
function renderCityPanel(force) {
  const el = $('citypanel'); if (!el || el.classList.contains('hidden') || !st) return;
  const b = st.buildings.get(cityTile), p = st.players[me];
  if (!b || b.owner !== me) { el.classList.add('hidden'); return; }
  const used = usedLv(b), slots = b.lvl;
  const rows = IMP_KEYS.filter(k => !IMPROVEMENTS[k].proj || p.proj?.[IMPROVEMENTS[k].proj] || b.imp?.[k]).map(k => {
    const I = IMPROVEMENTS[k], lvl = b.imp?.[k] || 0, why = impProblem(p, k, cityTile, b), MX = I.max || IMP_MAX, cost = lvl < MX ? impCost(p, k, lvl) : 0;
    const dn = lvl ? `<span class="idn"><button class="btn tiny" data-down="${k}" title="Downsize one level (25% refund)">▼</button><button class="btn tiny red" data-demo="${k}" title="Demolish (25% refund)">✖</button></span>` : '';
    return `<div class="imp ${lvl ? 'has' : ''} ${why ? 'dis' : ''}" data-k="${k}" title="${esc(I.desc)}"><span class="ii">${I.icon}</span><span class="in">${I.name}<small>${I.desc}</small></span><span class="il">${'●'.repeat(lvl)}${'○'.repeat(MX - lvl)}</span><span class="ic">${lvl >= MX ? 'MAX' : (why && !why.startsWith('Need') ? esc(why) : (lvl ? 'Upgrade ' : 'Build ') + '$' + fmt(cost))}</span>${dn}</div>`;
  }).join('');
  const html = `<div class="cph"><div><div class="cpn">${b.capital ? '⭐ ' : ''}<span id="cpname">${esc(b.name || 'City')}</span> <button class="btn tiny" id="cpren" title="Rename">✏️</button></div><div class="cps">Level ${b.lvl}/${b.cap || CITY_MAX}${b.ctier ? ` · 🏛️ ${CAPITAL_TIERS[b.ctier - 1]}` : ''} · ${fmt(b.pop || 0)} people · income $${fmt(b.inc || 0)}/s</div><div class="cps">Building levels ${used}/${slots}${b.lvl < (b.cap || CITY_MAX) ? ' · the city levels up as its population grows (about +30% per level)' : ''}</div></div><div class="sx" id="cpx">✕</div></div>
    <div class="cpf">${Object.entries(FOCI).map(([k, F]) => `<button class="foc ${b.focus === k ? 'on' : ''}" data-f="${k}" title="${esc(F.desc)}">${F.icon} ${F.name}</button>`).join('')}</div>
    <div class="cpi">${rows}</div>`;
  const sig = html + p.gold.toString().length;
  if (!force && (sig === cityPanelSig || el.matches(':hover'))) return;
  cityPanelSig = sig; el.innerHTML = html;
  $('cpx').onclick = () => { el.classList.add('hidden'); cityTile = -1; };
  $('cpren').onclick = () => { const n = prompt('Rename this city', b.name || ''); if (n && n.trim()) net.send({ type: 'rename', tile: cityTile, name: n.trim() }); };
  el.querySelectorAll('.foc').forEach(x => x.onclick = () => { audio.click(); net.send({ type: 'focus', tile: cityTile, f: x.dataset.f }); });
  el.querySelectorAll('[data-down],[data-demo]').forEach(x => x.onclick = ev => {
    ev.stopPropagation(); audio.click();
    const k = x.dataset.down || x.dataset.demo, all = !!x.dataset.demo;
    net.send({ type: 'downsize', tile: cityTile, k, all });
  });
  el.querySelectorAll('.imp').forEach(x => x.onclick = () => {
    const k = x.dataset.k, why = impProblem(p, k, cityTile, b);
    if (why) { toast(`${IMPROVEMENTS[k].name}: ${why}.`); audio.click(); return; }
    net.send({ type: 'improve', tile: cityTile, k }); audio.click();
  });
}
function cityNear(tile, r = 4, owner = me) {
  const x = tile % world.W, y = (tile / world.W) | 0; let best = -1, bd = r * r + 0.1;
  for (const [i, b] of st.buildings) { if (b.type !== 'city' || (owner !== undefined && b.owner !== owner)) continue; const dx = i % world.W - x, dy = ((i / world.W) | 0) - y, d = dx * dx + dy * dy; if (d < bd) { bd = d; best = i; } }
  return best;
}
function nearCityName(tile) { const i = cityNear(tile, 40, undefined); return i >= 0 ? st.buildings.get(i).name || 'a city' : 'your border'; }
// kept for older code paths: there is no build mode any more
function disarm() { armed = null; R.aimRadius = 0; R.showAACoverage = false; R.buildGhost = null; lastHud = 0; }
function updateBuildUi() {}
function moveGhost() {}
let shiftHeld = false, lastPtr = null;
addEventListener('keyup', e => { if (e.key === 'Shift') shiftHeld = false; });
addEventListener('blur', () => { shiftHeld = false; });

// ---------- alliance odds ----------
let nbCache = { t: -1e9, set: new Set() };
function myNeighbors() {
  const now = performance.now(); if (now - nbCache.t < 2000) return nbCache.set;
  const set = new Set(), W = world.W, H = world.H, ow = st.owner;
  for (const f of st.fronts || []) { if (f[1] === me) set.add(f[2]); else if (f[2] === me) set.add(f[1]); }
  for (let i = 0; i < ow.length; i++) {
    if (ow[i] !== me) continue;
    const x = i % W;
    if (x > 0 && ow[i - 1] >= 0) set.add(ow[i - 1]); if (x < W - 1 && ow[i + 1] >= 0) set.add(ow[i + 1]);
    if (i >= W && ow[i - W] >= 0) set.add(ow[i - W]); if (i < W * (H - 1) && ow[i + W] >= 0) set.add(ow[i + W]);
  }
  set.delete(me); nbCache = { t: now, set }; return set;
}
function warSet(id) {
  const s0 = new Set();
  for (const f of st.fronts || []) { if (f[1] === id) s0.add(f[2]); else if (f[2] === id) s0.add(f[1]); }
  for (const a of st.attacks || []) { if (a[0] === id && a[1] >= 0) s0.add(a[1]); else if (a[1] === id) s0.add(a[0]); }
  return s0;
}
function allyInfo(o) {
  const p = st?.players[me], q = st?.players[o];
  if (!p || !q || typeof SIMNS.allyOdds !== 'function') return null;
  const mine = warSet(me), theirs = warSet(o);
  let qLosing = false;
  for (const f of st.fronts || []) { if (f[1] === o && f[5] < -30) qLosing = true; if (f[2] === o && f[5] > 30) qLosing = true; }
  const ctx = {
    atWar: mine.has(o),
    commonEnemy: [...mine].some(x => x !== o && theirs.has(x)),
    neighbors: myNeighbors().has(o),
    qLosing,
    qAlliedWithMyEnemy: (q.allies || []).some(x => mine.has(x)),
  };
  try { const r = SIMNS.allyOdds(p, q, ctx); return r && typeof r.odds === 'number' ? r : null; } catch { return null; }
}
function reasonsHtml(r) {
  if (!r) return '';
  const list = Array.isArray(r) ? r : typeof r === 'string' ? [r] : Object.entries(r).map(([k, v]) => `${k}: ${v}`);
  return list.map(x => typeof x === 'string' ? esc(x) : esc(x.text || x.label || JSON.stringify(x))).join('<br>');
}
const pct = x => Math.round((x > 1 ? x / 100 : x) * 100);

const hovertip = (() => { let el = $('hovertip'); if (!el) { el = document.createElement('div'); el.id = 'hovertip'; el.className = 'hovertip hidden'; document.body.append(el); } return el; })();
function wireTips(container, sel, why) {
  if (!container) return;
  container.addEventListener('mousemove', e => {
    const n = e.target.closest?.(sel); if (!n || !st) { hovertip.classList.add('hidden'); return; }
    const p = st.players[me]; if (!p) return;
    hovertip.innerHTML = why(p, n.dataset.k);
    hovertip.classList.remove('hidden');
    const w = hovertip.offsetWidth, h = hovertip.offsetHeight;
    hovertip.style.left = Math.min(innerWidth - w - 8, e.clientX + 14) + 'px';
    hovertip.style.top = Math.max(8, Math.min(innerHeight - h - 8, e.clientY + 14)) + 'px';
  });
  container.addEventListener('mouseleave', () => hovertip.classList.add('hidden'));
}


// ---------------- national budget ----------------
const BKEYS5 = ['military', 'health', 'research'];
const BUDGET_DEF = SIMNS.BUDGET;
const BUDGET_PRESETS = SIMNS.BUDGET_PRESETS;
const PRESET_TIPS = { balanced: 'A bit of everything. Safe default.', war: 'Pour money into the army: more recruits and faster troop growth, slower everything else.', welfare: 'Healthier, faster-growing, happier population. Weak army.', tech: 'Research gets steadily cheaper. Good before the Space Age.', iron: 'Security state: a big army and rock-solid order, but slow growth and little science.' };
const bud = { alloc: null, spend: 0.3, tax: 0.3, build: 0.25, dragUntil: 0, sendT: 0, taxT: 0, built: false };
function budNorm(a) { const s = BKEYS5.reduce((t, k) => t + Math.max(0, a[k] || 0), 0) || 1; const o = {}; for (const k of BKEYS5) o[k] = Math.max(0, a[k] || 0) / s; return o; }
function budSetOne(k, v) {
  const a = bud.alloc; v = Math.max(0, Math.min(1, v));
  const rest = BKEYS5.filter(x => x !== k), others = rest.reduce((t, x) => t + a[x], 0);
  for (const x of rest) a[x] = others > 1e-6 ? a[x] / others * (1 - v) : (1 - v) / rest.length;
  a[k] = v;
}
function budSend() {
  clearTimeout(bud.sendT);
  tutEvent('budget');
  bud.sendT = setTimeout(() => { net?.send({ type: 'budget', alloc: { ...bud.alloc }, reserve: Math.max(0, 1 - bud.spend - bud.build) }); }, 150);
}
function taxSend() {
  clearTimeout(bud.taxT);
  tutEvent('budget');
  bud.taxT = setTimeout(() => { net?.send({ type: 'tax', tax: bud.tax, build: bud.build }); }, 150);
}
function budBusy() { return performance.now() < bud.dragUntil; }
// stability per second from the tax rate, the same curve as the simulation: 30% is the break-even
function taxStabDrift(tx) { const over = Math.max(0, tx - 0.3); return tx <= 0.3 ? (0.3 - tx) * 3 : -(over * 1.2 + over * over * 8); }
function buildBudgetDom() {
  const box = $('bglist'); if (!box) return;
  box.innerHTML = `<div class="bsec">INCOME</div><div class="bspend"><div class="bsl">Tax rate <b id="btaxv">30%</b> <span id="btaxh"></span></div>` +
    `<input id="btax" type="range" min="5" max="100" value="30"><div class="bsflow"><span title="Taxes = population × prosperity × tax rate">🧾 Taxes <b id="bgross">$0/s</b></span><span id="bprosw">📈 Prosperity <b id="bpros">1.00</b> <small id="bprosr"></small></span></div></div>` +
    `<div class="bsec">WHERE YOUR MONEY GOES</div>` +
    `<div class="bflowbar" id="bflowbar"><div class="bf-res"></div><div class="bf-min"></div><div class="bf-bld"></div></div>` +
    `<div class="bspend"><div class="bsl">🏦 Reserves <b id="bresv">45%</b> of taxes, saved in your treasury</div>` +
    `<input id="bres" type="range" min="0" max="100" value="45"><div class="bsflow"><span>🏦 To treasury <b id="btflow">$0/s</b></span><span>💼 To ministries <b id="bsflow">$0/s</b></span></div>` +
    `<div class="bsflow"><span id="bbuildl">🏗️ Auto construction <b id="bflow">$0/s</b> <small class="muted">(25% of taxes · switch it in the Cities tab)</small></span></div></div>` +
    `<div class="bauto" id="bauto"></div>` +
    `<div class="bsec">MINISTRIES</div>` +
    `<div class="bbar" id="bbar">${BKEYS5.map(k => `<div class="bseg bseg-${k}" data-k="${k}"></div>`).join('')}</div>` +
    `<div class="brows">${BKEYS5.map(k => { const D = BUDGET_DEF[k] || { name: k, icon: '•' }; return `<div class="brow2" data-k="${k}" title="${esc(D.desc || '')}">` +
      `<div class="bh2"><span class="bic">${D.icon}</span><span class="bnm">${esc(D.name)}</span><span class="bpc" id="bpc-${k}">0%</span><span class="bms" id="bms-${k}">$0/s</span></div>` +
      `<input class="bsl2 bseg-${k}" type="range" min="0" max="100" value="33" data-k="${k}"><div class="bfx" id="bfx-${k}"></div></div>`; }).join('')}</div>` +
    `<div class="bpre">${Object.entries(BUDGET_PRESETS).map(([k, v]) => `<button data-pre="${k}" title="${esc(PRESET_TIPS[k] || '')}">${esc(v.name)}</button>`).join('')}</div>`;
  const hold = () => { bud.dragUntil = performance.now() + 1500; };
  const rs = $('bres');
  rs.oninput = () => { hold(); const r = Math.min(+rs.value / 100, 1 - bud.build); bud.spend = Math.max(0, 1 - bud.build - r); budSend(); budPaint(); audio.tick?.(); };
  const tx = $('btax'); tx.oninput = () => { hold(); bud.tax = +tx.value / 100; taxSend(); budPaint(); audio.tick?.(); };
  box.querySelectorAll('.bsl2').forEach(el => {
    el.oninput = () => { hold(); budSetOne(el.dataset.k, +el.value / 100); budSend(); budPaint(true); };
  });
  box.querySelectorAll('input').forEach(el => { el.onpointerdown = hold; el.onpointerup = hold; });
  box.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => {
    hold(); bud.alloc = budNorm(BUDGET_PRESETS[b.dataset.pre].alloc); budSend(); budPaint(); audio.click(); pop(b, '✓ ' + BUDGET_PRESETS[b.dataset.pre].name, '#7bed9f');
  });
  bud.built = true;
}
// paint values; skipSliders=true leaves the inputs alone while the user drags one
function budPaint(skipActive) {
  const p = st?.players?.[me]; if (!p || !bud.alloc) return;
  // taxes scale with the rate: preview the new rate right away
  const gross = (p.gross ?? p.income ?? 0) * (bud.tax / Math.max(0.01, p.tax ?? 0.3)), toBudget = gross * bud.spend, toBuild = gross * bud.build, reserve = Math.max(0, 1 - bud.spend - bud.build);
  setText('btaxv', Math.round(bud.tax * 100) + '%'); setText('bresv', Math.round(reserve * 100) + '%');
  { const d = taxStabDrift(bud.tax), el = $('btaxh'); if (el) { el.textContent = Math.abs(d) < 0.01 ? '· stability steady (break-even)' : `· stability ${d > 0 ? '+' : '−'}${Math.abs(d * 60).toFixed(0)}/min${d < -1 ? ' ⚠️ revolt risk' : ''}`; el.style.color = d > 0.01 ? '#9fd39a' : d < -1 ? '#ff5e57' : d < -0.01 ? '#ffb46b' : '#8ea0c8'; } }
  setText('bgross', '$' + fmt(gross) + '/s'); setText('bpros', (p.prosper ?? 1).toFixed(2) + '×');
  { const el = $('bprosw'); if (el) el.title = `Prosperity ${(p.prosper ?? 1).toFixed(2)}× = the real-world wealth of the land you hold (${(p.wealth ?? 1).toFixed(2)}×, 2001 GDP per person, world average = 1) × your own development (${(p.dev ?? 1).toFixed(2)}×). It multiplies your taxes, science, city growth and how well each recruit is equipped. It grows in stable, peaceful times (poorer lands catch up faster) and falls with war losses, famine and plague.`; }
  { const r = p.prosperRate || 0, el = $('bprosr'); if (el) { el.textContent = `${r >= 0 ? '+' : ''}${r.toFixed(1)}%/yr`; el.style.color = r >= 0 ? '#9fd39a' : '#ff8a65'; } }
  setText('bsflow', '$' + fmt(toBudget) + '/s'); setText('btflow', '$' + fmt(gross * reserve) + '/s');
  setText('bflow', bud.build > 0 ? '$' + fmt(toBuild) + '/s' : 'off');
  { const fb = $('bflowbar'); if (fb) { fb.children[0].style.width = (reserve * 100) + '%'; fb.children[1].style.width = (bud.spend * 100) + '%'; fb.children[2].style.width = (bud.build * 100) + '%'; } }
  { const r = $('bres'); if (r) r.max = String(Math.round((1 - bud.build) * 100)); }
  { const ab = $('bauto');
    const html = p.perks?.crisis ? `<label class="tgl"><input type="checkbox" id="autoCrisis" ${p.autoCrisis ? 'checked' : ''}> 🚨 Crisis Management Agency</label>` : '';
    if (ab && ab.dataset.sig !== html) { ab.dataset.sig = html; ab.innerHTML = html; const cc = $('autoCrisis'); if (cc) cc.onchange = () => { audio.click(); net.send({ type: 'auto', crisis: cc.checked }); }; } }
  for (const [id, v] of [['bres', reserve], ['btax', bud.tax]]) { const el = $(id); if (el && document.activeElement !== el) el.value = Math.round(v * 100); }
  for (const k of BKEYS5) {
    const v = bud.alloc[k];
    setText('bpc-' + k, Math.round(v * 100) + '%'); setText('bms-' + k, '$' + fmt(toBudget * v) + '/s');
    const fx = p.bfx?.[k] || '';
    const el = $('bfx-' + k); if (el && el.dataset.v !== fx) { el.dataset.v = fx; el.textContent = fx; el.className = 'bfx ' + (/^\s*[−-]/.test(fx) ? 'bad' : fx ? 'good' : ''); }
    const seg = $('bbar')?.querySelector(`[data-k="${k}"]`); if (seg) seg.style.width = (v * 100).toFixed(1) + '%';
    const sl = $('bglist').querySelector(`.bsl2[data-k="${k}"]`); if (sl && !(skipActive && document.activeElement === sl)) sl.value = Math.round(v * 100);
  }
}
function renderBudget(force) {
  if ($('budget').classList.contains('hidden') || !st) return;
  const p = st.players[me]; if (!p) return;
  if (!bud.built) buildBudgetDom();
  // pull the sim's numbers unless the player is mid-edit (or just sent an edit that hasn't echoed back yet)
  if (force || !budBusy()) {
    if (p.budget) bud.alloc = budNorm(p.budget); else if (!bud.alloc) bud.alloc = budNorm(BUDGET_PRESETS.balanced.alloc);
    if (p.spend != null) bud.spend = p.spend;
    if (p.tax != null) bud.tax = p.tax;
    if (p.autoBuild != null) bud.build = p.autoBuild;
  }
  if (!bud.alloc) bud.alloc = budNorm(BUDGET_PRESETS.balanced.alloc);
  budPaint(true);
}

function toggleDrawer(id) { for (const o of ['cities', 'budget', 'projects', 'arsenal']) if (o !== id) $(o).classList.add('hidden'); $(id).classList.toggle('hidden'); lastHud = 0; audio.init(); audio.swoosh(); if (id === 'cities') renderCities(); if (id === 'projects') renderProjects(true); if (id === 'arsenal') renderArsenal(true); if (!$(id).classList.contains('hidden')) tutEvent({ cities: 'citiesopen', budget: 'budgetopen', projects: 'projopen' }[id] || ''); }
$('openTech').onclick = openTech; $('tsci').onclick = openTech;
$('techClose').onclick = () => $('tech').classList.add('hidden');
$('tech').onclick = e => { if (e.target === $('tech')) $('tech').classList.add('hidden'); };
$('openCities').onclick = () => toggleDrawer('cities');
$('openProjects').onclick = () => toggleDrawer('projects');
$('openArsenal').onclick = () => toggleDrawer('arsenal');
$('openBudget').onclick = () => { toggleDrawer('budget'); renderBudget(true); };
$('homeBtn').onclick = () => { const p = st?.players[me]; if (p?.capital >= 0) { R.flyTo(p.capital, Math.max(R.cam.z, 7)); audio.swoosh(); } };
$('muteBtn').onclick = () => { audio.init(); audio.setMuted(!audio.muted); $('muteBtn').textContent = audio.muted ? '🔇' : '🔊'; };
$('muteBtn').textContent = audio.muted ? '🔇' : '🔊';
$('ratio').oninput = () => { ratio = $('ratio').value / 100; $('ratiov').textContent = $('ratio').value + '%'; audio.tick(); };
$('treasury').onclick = openTech;

// ---------------- end ----------------
function onVictory(e) {
  const won = (e.winners || []).includes(me);
  if (won) { audio.fanfare(); R.flash(0.5); } else audio.dirge();
  setTimeout(() => showEnd(won, e), 1600);
}
function showEnd(won, e) {
  ended = true;
  const p = st.players[me];
  $('end').classList.remove('hidden');
  $('etitle').textContent = won ? 'VICTORY' : (e ? 'DEFEAT' : 'ELIMINATED'); $('etitle').className = 'etitle' + (won ? '' : ' lose');
  $('esub').innerHTML = won ? `In the name of freedom, ${esc(p.name)} now leads the world.` : e?.regime ? 'The Sovereign Directorate has restored its rule over the world. The uprising is over.' : e ? `${e.winners.map(id => esc(P(id).name)).join(' & ')} took the world.` : 'Your movement has been crushed. History is written by the winners.';
  $('estats').innerHTML = [
    ['Origin', ORIGINS[p.origin]?.name || DOCTRINES[p.doctrine]?.name || '-'], ['Peak territory', `${(p.peak / landTotal * 100).toFixed(1)}%`], ['Peak treasury', '$' + fmt(p.peakGold)], ['Total earned', '$' + fmt(p.earned)],
    ['Plundered', '$' + fmt(p.looted)], ['Towns captured', p.towns], ['Nations eliminated', p.kills], ['Best blitz', p.bestCombo],
    ['Nukes dropped', p.nukes], ['Discoveries', (p.tech || []).length], ['Science earned', fmt(p.spEarned || 0)], ['Cities improved', p.improved || 0], ['Year', Math.floor(st.year || START_YEAR)],
  ].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('');
}
$('spectate').onclick = () => $('end').classList.add('hidden');
$('again').onclick = () => location.reload();

// ---------------- context menu ----------------
function coupOdds(p, q) {
  const r = p.tiles / Math.max(1, q.tiles);
  return Math.max(0.1, Math.min(0.85, 0.25 + r * 0.08 + (70 - q.stability) / 150 - (q.fx.martial > st.tick ? 0.25 : 0) + (has(p, 'deep') ? 0.2 : 0)));
}
const ROUGH_T = new Set([2, 3, 4, 6]);
function unitBadge(p) { return has(p, 'armor') ? '🚜 Armor' : has(p, 'rangers') ? '🏔️ Rangers' : has(p, 'air') ? '✈️ Air' : ''; }
function matchupHint(p, tile, q) {
  const rough = ROUGH_T.has(world.terrain[tile]);
  if (has(p, 'armor')) return rough ? '<span style="color:#ff8a8a">Tanks -40% here</span>' : '<span style="color:#7bed9f">Tanks +70% here</span>';
  if (has(p, 'rangers')) return rough ? '<span style="color:#7bed9f">Rangers +60% here</span>' : 'Rangers: no bonus on open ground';
  if (has(p, 'air')) return q && has(q, 'flak') ? '<span style="color:#ff8a8a">Air -20% (enemy Flak)</span>' : '<span style="color:#7bed9f">Air +35% here</span>';
  return '';
}
function nearestTown(tile) {
  const x = tile % world.W, y = (tile / world.W) | 0; let best = -1, bd = 10;
  for (const [i, b] of st.buildings) { if (b.type !== 'city') continue; const d = Math.hypot(i % world.W - x, ((i / world.W) | 0) - y); if (d < bd) { bd = d; best = i; } }
  return best;
}
function openCtx(sx, sy, tile) {
  if (!st || tile < 0) return;
  const p = st.players[me]; const o = st.owner[tile]; const q = o >= 0 ? st.players[o] : null;
  const items = [];
  const terr = TERRAIN_NAMES[world.terrain[tile]];
  const region = world.region[tile] ? world.regions[world.region[tile] - 1].name : 'Open sea';
  const town = nearestTown(tile); const tb = town >= 0 ? st.buildings.get(town) : null;
  let head = `<b>${q ? esc(q.name) : (world.terrain[tile] ? (st.rad.has(tile) ? 'Irradiated wasteland' : 'The Sovereign Directorate') : 'Ocean')}</b><small>${esc(region)} · ${terr}${tb ? ` · near ${esc(tb.name || 'town')} (level ${tb.lvl})` : ''}</small>`;
  const mh = world.terrain[tile] && o !== me ? matchupHint(p, tile, q) : ''; if (mh) head += `<small>${mh}</small>`;
  if (depositAt(tile)) head += `<small style="color:#7df9e8">${depositLine(tile)}</small>`;
  { const wl = weatherLine(tile); if (wl) head += `<small>${wl}</small>`; const v = volcanoAt(tile); if (v) head += `<small style="color:#ff8a65">🌋 Mount ${esc(v[1])}${v[2] ? ' · ' + volcState(v[2]) : ''}. Bombing it can sink the land.</small>`; }
  if (q) head += `<small>Army ${sol(q.troops)} soldiers · Treasury $${fmt(q.gold)} · Stability ${q.stability}%${q.allies.includes(me) ? ' · ally' : ''}</small>`;
  if (st.phase === 'play' && p.alive && world.terrain[tile]) {
    if (o !== me && !(q && q.allies.includes(me))) items.push([`⚔️ Attack with ${Math.round(ratio * 100)}%`, '', () => attack(tile)]);
    if (o !== me && !(q && q.allies.includes(me)) && DECREES.invade) { const ci = decreeCost(p, 'invade'), cdi = (p.cd.invade || 0) > st.tick; items.push([`🚢 Naval invasion with ${sol(p.troops * ratio)} soldiers`, ci ? '$' + fmt(ci) : '', () => invade(tile), p.gold < ci || cdi]); }
    if (o === me) {
      const ct = cityNear(tile, 6);
      if (ct >= 0) { const cb = st.buildings.get(ct); items.push([`🏙️ Manage ${esc(cb.name || 'city')} (level ${cb.lvl})`, '', () => openCity(ct)]); }
      else items.push(['🏙️ Your cities', '', () => { toggleDrawer('cities'); }]);
    }
    if (q && o !== me && q.alive) {
      if (!q.allies.includes(me)) {
        { const ai = allyInfo(o); items.push([`🤝 Propose alliance${ai ? ` (${pct(ai.odds)}%)` : ''}`, '', () => net.send({ type: 'ally', target: o }), false, false, ai ? reasonsHtml(ai.reasons) : '']); }
      } else {
        items.push([`🗡️ Betray this ally`, 'free', () => net.send({ type: 'decree', d: 'betray', target: o }), (p.cd.betray || 0) > st.tick, true]);
      }
    }
    if (has(p, 'battleships') && q && o !== me && !q.allies.includes(me) && coastal(tile, 4)) { const cs = decreeCost(p, 'shell'); items.push([`💣 Shore bombardment`, '$' + fmt(cs), () => net.send({ type: 'decree', d: 'shell', tile }), p.gold < cs || (p.cd.shell || 0) > st.tick, true]); }
    if (has(p, 'laser') && p.proj?.orbitalprog) { const co = decreeCost(p, 'orbital'); items.push([`🔆 Orbital strike here`, '$' + fmt(co), () => net.send({ type: 'decree', d: 'orbital', tile }), p.gold < co || (p.cd.orbital || 0) > st.tick, true]); }
    if (p.missiles > 0 && DECREES.missile) items.push([`🚀 Missile strike here (${p.missiles} left)`, 'arsenal', () => net.send({ type: 'decree', d: 'missile', tile }), (p.cd.missile || 0) > st.tick, true]);
    if (p.bombs > 0 && o !== me && !(q && q.allies.includes(me))) items.push([`☢️ Nuclear arsenal (${p.bombs} ready)…`, 'N', () => { arsSel = new Set([o]); toggleDrawer('arsenal'); }, false, true]);
    if (DECREES.airstrike && o !== me && !(q && q.allies.includes(me))) ctxDecree(items, p, 'airstrike', tile, '✈️ Airstrike here');
  }
  const el = $('ctx');
  el.innerHTML = `<div class="ctxh">${head}</div>` + items.map(([t, c, , dis, evil], k) => `<div class="ci ${dis ? 'dis' : ''} ${evil ? 'evil' : ''}" data-k="${k}"><span>${t}</span><span class="c">${c}</span></div>`).join('');
  el.querySelectorAll('.ci').forEach(it => { const tipHtml = items[+it.dataset.k][5]; if (!tipHtml) return;
    it.addEventListener('mousemove', ev => { hovertip.innerHTML = tipHtml; hovertip.classList.remove('hidden'); hovertip.style.left = Math.min(innerWidth - 280, ev.clientX + 14) + 'px'; hovertip.style.top = Math.min(innerHeight - 120, ev.clientY + 14) + 'px'; });
    it.addEventListener('mouseleave', () => hovertip.classList.add('hidden')); });
  el.classList.remove('hidden'); audio.init(); audio.swoosh();
  el.style.left = Math.min(sx, innerWidth - 330) + 'px'; el.style.top = Math.min(sy, innerHeight - el.offsetHeight - 10) + 'px';
  el.querySelectorAll('.ci').forEach(it => it.onclick = () => { audio.click(); hovertip.classList.add('hidden'); items[+it.dataset.k][2](); el.classList.add('hidden'); });
}
function nearMine(tile, r) {
  const x = tile % world.W, y = (tile / world.W) | 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= world.W || yy >= world.H) continue; if (st.owner[yy * world.W + xx] === me) return true; }
  return false;
}
function decreeOwned(p, k) { const D = DECREES[k]; return !!D && (!D.tech || has(p, D.tech)) && (!D.proj || !!p.proj?.[D.proj]); }
function ctxDecree(items, p, k, tile, label, target) {
  const D = DECREES[k]; if (!D || !decreeOwned(p, k)) return;
  const evil = ['airstrike', 'nuke', 'orbital', 'gravlance', 'shell', 'braindrain', 'barrage'].includes(k);
  items.push([label || `${D.icon} ${D.name} here`, priceTag(p, k), () => net.send({ type: 'decree', d: k, tile, target }), decreeDisabled(p, k), evil]);
}
function decreeWhy(p, k) {
  const D = DECREES[k]; if (!D) return '';
  const lines = [];
  if (st.phase !== 'play') lines.push('Wait until the war begins.');
  if (decreeLocked(p, k)) lines.push(`Adopt the discovery ${TECHS[D.tech].icon} ${TECHS[D.tech].name} (${FIELDS[TECHS[D.tech].field].short}, era ${TECHS[D.tech].era}) to unlock this.`);
  const cost = decreeCost(p, k), spc = decreeSp(p, k);
  if (p.gold < cost) lines.push(`Need $${fmt(cost - p.gold)} more.`);
  if ((p.sp || 0) < spc) lines.push(`Need ${fmt(spc - (p.sp || 0))} more science points.`);
  const cd = Math.ceil(((p.cd?.[k] || 0) - st.tick) / 10); if (cd > 0) lines.push(`Ready in ${cd}s.`);
  if (D.target === 'ally' && !p.allies?.length) lines.push('You need an ally.');
  if (k === 'invade') lines.push('Needs a coastline you own and a sea route to the target shore.');
  if (k === 'shell') lines.push('Target an enemy coast within 25 tiles of one of your Naval Bases.');
  const how = D.target === 'none' ? 'Click to issue.' : D.target === 'tile' ? 'Click, then click the target on the map.' : D.target === 'ally' ? 'Click, then click the ally.' : 'Click, then click the target nation.';
  return (lines.length ? '' : how + '<br>') + lines.join('<br>');
}
function closeCtx() { $('ctx').classList.add('hidden'); }
document.querySelectorAll('.dbtn, .btn').forEach(b => b.addEventListener('pointerenter', () => audio.ctx && audio.hover()));

function invade(tile) {
  net.send({ type: 'decree', d: 'invade', tile, pct: ratio });
  R.ring(tile, '#4fa3ff', 8); audio.horn(); audio.shipHorn?.();
}
// does my land touch this nation's land anywhere?
function bordersNation(o) {
  if ((st.fronts || []).some(f => (f[1] === me && f[2] === o) || (f[2] === me && f[1] === o))) return true;
  const W = world.W, H = world.H, ow = st.owner;
  for (let i = 0; i < ow.length; i++) {
    if (ow[i] !== me) continue;
    const x = i % W;
    if ((x > 0 && ow[i - 1] === o) || (x < W - 1 && ow[i + 1] === o) || (i >= W && ow[i - W] === o) || (i < W * (H - 1) && ow[i + W] === o)) return true;
  }
  return false;
}
function openFront(target, tile, pct = ratio) {
  net.send({ type: 'front', target, pct, tile });
  R.ring(tile, '#ffd36a', 7); pop(ptrAt, `⚔️ ${sol(Math.floor((P(me).troops || 0) * pct))} to the front`, '#ffd36a'); tutEvent('attack'); audio.attack(pct, false); audio.reinforce?.();
  R.shake = Math.max(R.shake, 2 + pct * 5);
}
function attack(tile) {
  const o = st.owner[tile];
  if (o >= 0 && o !== me) {
    if (bordersNation(o)) { openFront(o, tile); return; }
    toast(`${P(o).name} is across the sea. Use a Naval Invasion to land there.`, [['🚢 Invade here', () => invade(tile)]]);
    return;
  }
  net.send({ type: 'attack', tile, pct: ratio });
  R.ring(tile, '#ffffff', 6); pop(ptrAt, `⚔️ ${sol(Math.floor((P(me).troops || 0) * ratio))} advance`, '#ffffff'); tutEvent('attack');
  audio.attack(ratio, false);
  R.shake = Math.max(R.shake, 2 + ratio * 6);
}

function clickTile(tile, sx, sy, shift = false) {
  if (!st || tile < 0) return;
  audio.init();
  if (st.phase === 'spawn') { if (world.terrain[tile]) { net.send({ type: 'spawn', tile }); audio.plant(); R.ring(tile, '#fff', 8); R.burst(tile, '#ffffff', 24, 1.2); R.shake = 5; } return; }
  if (st.phase !== 'play' || !st.players[me].alive) return;
  if (armed) {
    const a = armed;
    armed = null; R.aimRadius = 0;
    if (a.kind === 'project') { net.send({ type: 'project', k: a.id, tile }); return; }
    { const D = DECREES[a.id]; if (a.id === 'invade') invade(tile); else if (D.target === 'tile') net.send({ type: 'decree', d: a.id, tile }); else net.send({ type: 'decree', d: a.id, target: st.owner[tile] }); }
    return;
  }
  if (!world.terrain[tile]) return;
  if (st.owner[tile] === me) { const ct = cityNear(tile, 3); if (ct >= 0) openCity(ct); else openCtx(sx, sy, tile); return; }
  attack(tile);
}

// drag-to-push: a drag that starts on my own land near a border draws a campaign arrow instead of panning
function pushStart(tile, e) {
  if (e.button !== 0 || e.pointerType === 'touch' || armed || !st || st.phase !== 'play' || !st.players[me]?.alive || tile < 0 || st.owner[tile] !== me) return -1;
  const W = world.W, H = world.H, x0 = tile % W, y0 = (tile / W) | 0;
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
    const y = y0 + dy; if (y < 0 || y >= H) continue;
    const j = y * W + (((x0 + dx) % W) + W) % W;
    if (world.terrain[j] && st.owner[j] !== me) return tile;
  }
  return -1;
}
function sendPush(from, to) {
  if (to < 0 || !world.terrain[to] || st.owner[to] === me) return;
  audio.init(); net.send({ type: 'push', from, to, pct: ratio });
  R.ring(to, '#ffd84a', 7); pop(ptrAt, `➤ ${sol(Math.floor((P(me).troops || 0) * ratio))} push`, '#ffd84a'); tutEvent('push'); audio.attack(ratio, false); R.shake = Math.max(R.shake, 2 + ratio * 5);
}

// ---------------- input ----------------
const cv = $('map');
let drag = null, pinch = null, longPress = null;
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  closeCtx(); cv.setPointerCapture(e.pointerId);
  if (e.button === 2) { if (armed) { disarm(); return; } openCtx(e.clientX, e.clientY, R.screenToTile(e.clientX, e.clientY)); return; }
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId, push: pushStart(R.screenToTile(e.clientX, e.clientY), e) };
  if (e.pointerType === 'touch') longPress = setTimeout(() => { if (drag && !drag.moved) { openCtx(e.clientX, e.clientY, R.screenToTile(e.clientX, e.clientY)); drag = null; } }, 500);
});
cv.addEventListener('pointermove', e => {
  R.hover = R.screenToTile(e.clientX, e.clientY);
  shiftHeld = e.shiftKey;
  lastPtr = { x: e.clientX, y: e.clientY, tile: R.hover };
  showTip(e.clientX, e.clientY, R.hover);
  if (!drag || drag.id !== e.pointerId || pinch) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 6) { drag.moved = true; clearTimeout(longPress); }
  if (drag.moved && drag.push >= 0) { const [wx, wy] = R.pick(e.clientX, e.clientY), [ax, ay] = R.wxy(drag.push), t = R.hover; R.pushPreview = { ax, ay, bx: wx, by: wy, ok: t >= 0 && world.terrain[t] && st.owner[t] !== me && !st.players[me].allies?.includes(st.owner[t]) }; }
  else if (drag.moved) R.pan(dx, dy, e.clientX, e.clientY);
  drag.x = e.clientX; drag.y = e.clientY;
});
cv.addEventListener('pointerup', e => {
  clearTimeout(longPress);
  if (drag && !drag.moved && e.button === 0 && !pinch) clickTile(R.screenToTile(e.clientX, e.clientY), e.clientX, e.clientY, e.shiftKey);
  else if (drag?.moved && drag.push >= 0 && R.pushPreview) { if (R.pushPreview.ok) sendPush(drag.push, R.screenToTile(e.clientX, e.clientY)); }
  R.pushPreview = null;
  drag = null;
});
cv.addEventListener('pointerleave', () => { R.hover = -1; $('tip').classList.add('hidden'); lastPtr = null; });
cv.addEventListener('wheel', e => { e.preventDefault(); R.zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0018)); }, { passive: false });
cv.addEventListener('touchstart', e => { if (e.touches.length === 2) { clearTimeout(longPress); drag = null; pinch = dist2(e.touches); } }, { passive: true });
cv.addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { const d = dist2(e.touches); const cx = (e.touches[0].clientX + e.touches[1].clientX) / 2, cy = (e.touches[0].clientY + e.touches[1].clientY) / 2; R.zoomAt(cx, cy, d / pinch); pinch = d; } }, { passive: true });
cv.addEventListener('touchend', e => { if (e.touches.length < 2) setTimeout(() => pinch = null, 50); });
const dist2 = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);

function showTip(x, y, tile) {
  const tip = $('tip');
  if (!st || tile < 0 || !world.terrain[tile] || drag?.moved) { tip.classList.add('hidden'); return; }
  const o = st.owner[tile]; const q = o >= 0 ? st.players[o] : null;
  const region = world.regions[world.region[tile] - 1]?.name || '';
  tip.innerHTML = q ? `<b style="color:rgb(${q.color})">${esc(q.name)}</b><br>Army ${sol(q.troops)} · $${fmt(q.gold)} · ${esc(region)}` : `<b>${st.rad.has(tile) ? 'Irradiated wasteland' : '🏴 Sovereign Directorate'}</b> · ${esc(region)} · ${TERRAIN_NAMES[world.terrain[tile]]}${st.regime ? `<br><span style="color:#b9a6ff">Garrison strength: ${regimeWord(st.regime.str)}</span>` : ''}`;
  const dl = depositLine(tile); if (dl) tip.innerHTML += `<br><span style="color:#7df9e8">${dl}</span>`;
  const wl = weatherLine(tile); if (wl) tip.innerHTML += `<br><span style="color:#b8c7e8">${wl}</span>`;
  const v = volcanoAt(tile); if (v) tip.innerHTML += `<br><span style="color:#ff8a65">🌋 Mount ${esc(v[1])}</span>`;
  tip.classList.remove('hidden'); tip.style.left = (x + 16) + 'px'; tip.style.top = (y + 16) + 'px';
}

const panKeys = new Set();
// WASD and the arrow keys pan the camera; Q and E zoom
const PAN_CODES = { KeyW: 'ArrowUp', KeyA: 'ArrowLeft', KeyS: 'ArrowDown', KeyD: 'ArrowRight', KeyQ: 'ZoomOut', KeyE: 'ZoomIn' };
addEventListener('keyup', e => { panKeys.delete(e.key); if (PAN_CODES[e.code]) panKeys.delete(PAN_CODES[e.code]); });
addEventListener('blur', () => panKeys.clear());
addEventListener('keydown', e => {
  if (mode !== 'game' || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
  if (/^Arrow(Left|Right|Up|Down)$/.test(e.key)) { panKeys.add(e.key); e.preventDefault(); return; }
  if (PAN_CODES[e.code] && !e.ctrlKey && !e.metaKey && !e.altKey) { panKeys.add(PAN_CODES[e.code]); e.preventDefault(); return; }
  if (e.key === 'Shift') { shiftHeld = true; return; }
  const dig = /^Digit([1-9])$/.exec(e.code) || /^Numpad([1-9])$/.exec(e.code);
  const n = dig ? +dig[1] : 0;
  if (n && drawField && n <= (st.players[me].offer?.length || 0)) pickDraw(st.players[me].offer[n - 1]);
  else if (n) { $('ratio').value = n * 10 + (n === 9 ? 10 : 0); $('ratio').oninput(); }
  else if (e.key === '[' || e.key === ']') { $('ratio').value = Math.max(1, Math.min(100, +$('ratio').value + (e.key === ']' ? 10 : -10))); $('ratio').oninput(); }
  else if (e.key === ' ') { e.preventDefault(); $('homeBtn').onclick(); }
  else if (e.key === 't' || e.key === 'T') $('tech').classList.contains('hidden') ? openTech() : $('tech').classList.add('hidden');
  else if (e.key === 'c' || e.key === 'C' || e.key === 'b' || e.key === 'B') toggleDrawer('cities');
  else if (e.key === 'g' || e.key === 'G') { toggleDrawer('budget'); renderBudget(true); }
  else if (e.key === 'p' || e.key === 'P') toggleDrawer('projects');
  else if ((e.key === 'n' || e.key === 'N') && !$('openArsenal').classList.contains('hidden')) toggleDrawer('arsenal');
  else if (e.key === 'f' || e.key === 'F') { frontsCollapsed = !frontsCollapsed; fp.classList.toggle('collapsed', frontsCollapsed); }
  else if (e.key === 'm' || e.key === 'M') { audio.setMusic(!audio.musicOn); toast(audio.musicOn ? 'Music on' : 'Music off'); }
  else if (e.key === 'Escape') { disarm(); closeCtx(); for (const id of ['tech', 'cities', 'budget', 'projects', 'arsenal', 'citypanel', 'draw', 'story']) document.getElementById(id)?.classList.add('hidden'); drawField = null; }
});

// ---------------- fronts panel ----------------
const frontAlerted = new Map(), frontMood = new Map();
const fp = document.createElement('div'); fp.id = 'fronts'; fp.className = 'fronts hidden';
fp.innerHTML = '<div class="fh"><b>⚔️ FRONTS</b><span class="fk">F</span><button class="fx" title="Collapse">–</button></div><div class="fl"></div>';
document.body.append(fp);
let frontsCollapsed = false, lastFrontsHtml = '', lastBattle = 0;
fp.querySelector('.fx').onclick = () => { frontsCollapsed = !frontsCollapsed; fp.classList.toggle('collapsed', frontsCollapsed); audio.click(); };
function myFronts() {
  return (st?.fronts || []).filter(f => f[1] === me || f[2] === me).map(f => {
    const a = f[1] === me;
    return { id: f[0], foe: a ? f[2] : f[1], mine: a ? f[3] : f[4], theirs: a ? f[4] : f[3], adv: a ? f[5] : -f[5], anch: (a ? f[6] : f[7]) || [], last: f[8] };
  });
}
let lastFrontsT = 0;
function updateFronts() {
  const nowF = performance.now(); if (nowF - lastFrontsT < 200) return; lastFrontsT = nowF;
  const list = myFronts();
  const hideF = mode !== 'game' || !list.length; if (fp.classList.contains('hidden') !== hideF) fp.classList.toggle('hidden', hideF);
  if (!list.length) return;
  const html = list.map(f => {
    const q = P(f.foe), adv = Math.max(-100, Math.min(100, f.adv));
    const pos = 50 + adv / 2;
    return `<div class="frow" data-id="${f.id}" data-foe="${f.foe}"><div class="fn"><span class="sw" style="background:rgb(${q.color})"></span>${esc(q.name)}</div>` +
      `<div class="fnums"><span class="me">${sol(f.mine)}</span><span class="vs">vs</span><span class="th">${sol(f.theirs)}</span></div>` +
      `<div class="tug"><div class="tmine ${adv >= 0 ? 'win' : 'lose'}" style="width:${pos}%"></div><div class="tmark" style="left:${pos}%"></div></div>` +
      `<div class="fb"><button data-p="0.1">+10%</button><button data-p="0.25">+25%</button><button data-w="1" class="wd">Withdraw</button></div></div>`;
  }).join('');
  if (html !== lastFrontsHtml) {
    lastFrontsHtml = html; fp.querySelector('.fl').innerHTML = html;
    fp.querySelectorAll('.frow').forEach(row => {
      const foe = +row.dataset.foe;
      row.onclick = ev => {
        const b = ev.target.closest('button');
        const f = myFronts().find(x => x.foe === foe);
        if (b?.dataset.p) { ev.stopPropagation(); const tile = f?.anch?.[0] ?? -1; net.send({ type: 'front', target: foe, pct: +b.dataset.p, tile }); audio.reinforce?.(); audio.click(); return; }
        if (b?.dataset.w) { ev.stopPropagation(); net.send({ type: 'withdraw', target: foe, pct: 1 }); audio.swoosh(); return; }
        const t = f?.anch?.[0] ?? f?.last; if (t >= 0) { R.flyTo(t, Math.max(R.cam.z, 6)); audio.swoosh(); }
      };
    });
  }
  // momentum banners, debounced per front
  for (const f of list) {
    const m = frontMood.get(f.id) || { s: 0, t: 0 }, now = performance.now();
    if (f.adv > 60 && m.s !== 1 && now - m.t > 8000) { m.s = 1; m.t = now; banner('BREAKTHROUGH', `The ${esc(P(f.foe).name)} line is breaking`, '#7bed9f', 1); audio.breakthrough ? audio.breakthrough() : audio.win(2); }
    else if (f.adv < -60 && m.s !== -1 && now - m.t > 8000) { m.s = -1; m.t = now; banner('FRONT COLLAPSING', `${esc(P(f.foe).name)} is overrunning your line. Send reserves!`, '#ff4757', 1); audio.alarm(); }
    else if (Math.abs(f.adv) < 25) m.s = 0;
    frontMood.set(f.id, m);
  }
}
function battleAudio() {
  const now = performance.now(); if (now - lastBattle < 1000) return; lastBattle = now;
  const p = st?.players[me]; if (!p) return;
  const committed = myFronts().reduce((a, f) => a + f.mine + f.theirs, 0);
  const level = Math.max(0, Math.min(1, committed / Math.max(1, (p.maxTroops || 1) * 1.5)));
  if (committed > 0) audio.battle?.(level);
}


// the soundtrack follows the world: rebel anthems early on, the Directorate's themes once it awakens, ash after the bombs
let lastMood = 0, lastTitle = '';
function musicDirector(t) {
  if (t - lastMood < 1500 || !audio.ctx || cine) return; lastMood = t;
  let set = 'menu';
  if (mode === 'game' && st) {
    const RG = st.regime, p = st.players[me];
    if ((st.winter || 0) > 0.4) set = 'ashfall';
    else if (ended && p && !p.alive) set = 'ashfall';
    else if (RG && RG.phase >= 3 && !RG.broken && !RG.collapsed) set = 'empire';
    else set = 'rebel';
  }
  audio.mood(set);
  const ti = audio.musicTitle();
  if (mode === 'game' && ti && ti !== lastTitle && audio.musicOn && !audio.muted) toast('♪ ' + ti);
  lastTitle = ti;
}

// ---------------- weather & aftermath HUD ----------------
const SEASONS = WX.SEASONS || ['Spring', 'Summer', 'Autumn', 'Winter'];
function weatherAt(tile) {
  const w = st?.weather; if (!w || tile < 0) return 0;
  const x = tile % world.W, y = (tile / world.W) | 0;
  return w.cells[Math.min(w.ch - 1, (y * w.ch / world.H) | 0) * w.cw + Math.min(w.cw - 1, (x * w.cw / world.W) | 0)] || 0;
}
const wxInfo = id => WX.WEATHER[id] || WX.WEATHER[0] || { key: 'clear', name: 'Clear', icon: '☀️' };
function weatherLine(tile) {
  if (!st?.weather) return '';
  const W0 = wxInfo(weatherAt(tile)); const fx = W0.fx || W0.desc || '';
  return `${W0.icon} ${W0.name}${fx ? ' · ' + fx : ''}`;
}
function volcanoAt(tile) {
  const vs = st?.volcanoes; if (!vs?.length || tile < 0) return null;
  const x = tile % world.W, y = (tile / world.W) | 0;
  for (const v of vs) { const vx = v[0] % world.W, vy = (v[0] / world.W) | 0; if (Math.abs(vx - x) <= 4 && Math.abs(vy - y) <= 4) return v; }
  return null;
}
const volcState = s => typeof s === 'string' ? s : (['dormant', 'rumbling', 'erupting', 'extinct'][s] || '');
const wxEl = document.createElement('div'); wxEl.id = 'wxw'; wxEl.className = 'wxw hidden';
wxEl.style.cssText = 'position:fixed;right:14px;bottom:14px;z-index:6;padding:6px 10px;border-radius:10px;background:rgba(10,16,30,.78);border:1px solid rgba(140,170,230,.25);color:#dfe8ff;font:12px/1.35 system-ui,sans-serif;max-width:240px;pointer-events:auto';
document.body.append(wxEl);
const winterEl = document.createElement('div'); winterEl.id = 'winterchip'; winterEl.className = 'winterchip hidden';
winterEl.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:7;padding:4px 12px;border-radius:999px;background:rgba(40,60,90,.85);border:1px solid #9fd3ff;color:#e6f4ff;font:700 12px system-ui,sans-serif;letter-spacing:.08em;box-shadow:0 0 18px rgba(159,211,255,.45)';
document.body.append(winterEl);
let lastWx = 0, lastWxHtml = '', lastAmb = 0;
function camTile() { const x = ((Math.floor(R.cam.x) % world.W) + world.W) % world.W, y = Math.max(0, Math.min(world.H - 1, R.cam.y | 0)); return y * world.W + x; }
function updateWeatherHud() {
  const now = performance.now(); if (now - lastWx < 250) return; lastWx = now;
  const show = mode === 'game' && !!st;
  wxEl.classList.toggle('hidden', !show || !st?.weather);
  const wv = st?.winter || 0;
  winterEl.classList.toggle('hidden', !show || wv <= 0.15);
  if (show && wv > 0.15) winterEl.textContent = `☢️❄️ NUCLEAR WINTER ${Math.round(wv * 100)}% · income −${Math.round(35 * wv)}% · growth −${Math.round(40 * wv)}%`;
  if (!show || !st.weather) return;
  const t = camTile(), W0 = wxInfo(weatherAt(t));
  const region = world.region[t] ? world.regions[world.region[t] - 1]?.name : 'Open sea';
  const season = SEASONS[st.weather.season % SEASONS.length] ?? '';
  const html = `<div style="font-weight:700">${W0.icon} ${esc(W0.name)}</div><div style="color:#8ea0c8">${esc(region || '')}</div>${W0.fx || W0.desc ? `<div style="color:#b8c7e8">${W0.fx || W0.desc}</div>` : ''}`;
  if (html !== lastWxHtml) { lastWxHtml = html; wxEl.innerHTML = html; }
  if (now - lastAmb > 1000) {
    lastAmb = now;
    const zr = R.cam.z / Math.max(0.0001, R.minZ);
    const inten = Math.max(0, Math.min(1, (zr - 2) / 6));
    audio.weatherAmbience?.(W0.key, inten);
  }
}

// ---------------- main loop ----------------
let lastT = performance.now();
function loop(t) {
  const dt = Math.min(0.1, (t - lastT) / 1000); lastT = t;
  if (mode === 'menu' || mode === 'lobby') { R.cam.x = world.W / 2 + Math.sin(t / 9000) * world.W * 0.18; R.cam.y = world.H * 0.48; }
  if (mode === 'game' && (panKeys.has('ZoomIn') || panKeys.has('ZoomOut'))) R.zoomAt(innerWidth / 2, innerHeight / 2, Math.exp((panKeys.has('ZoomIn') ? 1.6 : -1.6) * dt));
  if (mode === 'game' && panKeys.size) { const v = 900 * dt; R.pan((panKeys.has('ArrowLeft') ? v : 0) - (panKeys.has('ArrowRight') ? v : 0), (panKeys.has('ArrowUp') ? v : 0) - (panKeys.has('ArrowDown') ? v : 0)); }
  if (!cine) R.frame(dt, t / 1000); // the map stays still under the cinematic, so the film gets the whole frame budget
  if (mode === 'game') {
    updateHud(dt); updateFronts(); battleAudio(); truceHud();
    if (t - tutPoll > 500 && st) {
      tutPoll = t; const p = st.players[me];
      if (p) {
        milestones(p);
        if (p.tiles >= 400) tutEvent('tiles400');
        if (advisor?.step()?.id === 'autobuild' && (p.autoBuild || 0) > 0) tutEvent('autobuild');
        if (p.gold > lastGoldShown * 1.25 && lastGoldShown > 0) flashNum($('tval'), true);
        lastGoldShown = p.gold;
        nuclearHints(p);
      }
    }
  }
  musicDirector(t);
  updateWeatherHud();
  requestAnimationFrame(loop);
}
R.setState({ owner: new Int16Array(world.N).fill(-1), players: [], scorched: new Set(), rad: new Set(), buildings: new Map(), boats: [], attacks: [], crises: [], deposits: [], fronts: [] });
R.paintAll(); R.setState(null); R.cam.z = R.cam.tz = R.minZ * 1.6;
requestAnimationFrame(loop);
window.__fc = { R, get st() { return st; }, get net() { return net; } };

// graphics quality toggle: Auto -> High -> Low
{
  const gb = $('gfxBtn');
  const lbl = () => { const q = R.gl?.quality?.pref || 'auto'; gb.innerHTML = `🎨<small style="display:block;font-size:9px;line-height:1">${q === 'high' ? 'HIGH' : q === 'low' ? 'LOW' : 'AUTO'}</small>`; };
  if (gb) {
    if (!R.gl) gb.style.display = 'none';
    gb.onclick = () => { const cur = R.gl?.quality?.pref || 'auto'; const nx = cur === 'auto' ? 'high' : cur === 'high' ? 'low' : 'auto'; R.gl?.setQualityPref?.(nx); lbl(); toast?.(`Graphics: ${nx === 'auto' ? 'Auto (adapts to your PC)' : nx === 'high' ? 'High (always full detail)' : 'Low (fastest)'}`); };
    lbl();
  }
}
// read-only handle for automated tests and the browser console
window.__itnof = { get st() { return st; }, get me() { return me; }, send: c => net?.send(c), simEval: src => net?.eval?.(src), openCity, openDraw, R, audio };

// ---------------- FIELD MANUAL MODAL FIX (scrollable + Esc/backdrop close) ----------------
// Close any open modal on Escape
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
  }
});
// Close modal when clicking the backdrop (outside the card)
document.querySelectorAll('.modal').forEach(m => {
  m.addEventListener('click', e => {
    if (e.target === m) m.classList.add('hidden');
  });
});
