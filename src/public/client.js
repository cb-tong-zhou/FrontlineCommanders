// Frontline Commanders client: UI, input, event FX. Works with LocalTransport (solo) or NetTransport (rooms).
import { getWorld, DOCTRINES, DECREES, BUILDINGS, TECHS, BRANCHES, RANKS, xpForLevel, comboMult, townIncome, MONEY, DISASTERS, DEPOSITS } from './sim.js';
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
let doctrine = localStorage.getItem('fc_doc') || 'warlord';
if (!DOCTRINES[doctrine]) doctrine = 'warlord';
let ratio = 0.3;
let armed = null;
let ended = false;

// ---------------- MENU ----------------
$('name').value = localStorage.getItem('fc_name') || '';
function renderDoctrines() {
  $('doctrines').innerHTML = Object.entries(DOCTRINES).map(([k, d]) => `<div class="doc ${k === doctrine ? 'sel' : ''}" data-k="${k}"><b>${d.icon} ${d.name}</b><small>${d.desc}</small></div>`).join('');
  $('doctrines').querySelectorAll('.doc').forEach(el => el.onclick = () => { doctrine = el.dataset.k; localStorage.setItem('fc_doc', doctrine); audio.init(); audio.click(); renderDoctrines(); });
}
renderDoctrines();
$('bots').oninput = () => $('botsv').textContent = $('bots').value;
$('lbots').oninput = () => { $('lbotsv').textContent = $('lbots').value; };
const playerName = () => { const n = $('name').value.trim() || 'Generalissimo ' + ['Nobody', 'Maximus', 'Ironside', 'Vex', 'Goldtooth'][(Math.random() * 5) | 0]; localStorage.setItem('fc_name', $('name').value.trim()); return n; };
try { if (!localStorage.getItem('fc_seen_howto2')) { localStorage.setItem('fc_seen_howto2', '1'); $('how').classList.remove('hidden'); } } catch (_) {}
$('howto').onclick = e => { e.preventDefault(); $('how').classList.remove('hidden'); };
$('how').onclick = e => { if (e.target === $('how')) $('how').classList.add('hidden'); };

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
  $('lplayers').innerHTML = m.players.map(p => `<div class="lp"><div class="sw" style="background:rgb(${p.color})"></div><b>${esc(p.name)}</b><span style="margin-left:auto;color:#8ea0c8">${DOCTRINES[p.doctrine]?.icon || ''} ${p.host ? 'host' : ''}</span></div>`).join('');
  const host = m.host === m.you;
  $('lhost').classList.toggle('hidden', !host); $('lstart').classList.toggle('hidden', !host); $('lwait').classList.toggle('hidden', host);
  $('copylink').onclick = () => { const url = `${location.origin}${location.pathname}?room=${m.code}`; navigator.clipboard?.writeText(url); toast('Invite link copied: ' + url); };
  $('lstart').onclick = () => { audio.horn(); net.startGame(+$('lbots').value); };
}

// ---------------- STATE ----------------
const toBuildings = list => new Map(list.map(([i, type, owner, lvl, name, capital]) => [i, { type, owner, lvl, name, capital: !!capital }]));
const prevOwnerMine = new Set();
function loadSnap(s, you) {
  me = you; R.myId = you;
  st = {
    owner: s.owner, players: s.players, buildings: toBuildings(s.buildings),
    boats: [], attacks: [], ops: [], scorched: new Set(s.scorched), rad: new Set(s.rad || []), tick: s.tick, phase: s.phase, spawnTicks: s.spawnTicks, winner: s.winner, doomsday: s.doomsday, crises: [], deposits: [], fronts: [],
    winter: s.winter || 0, weather: s.weather || null, volcanoes: s.volcanoes || [],
  };
  prevOwnerMine.clear(); for (let i = 0; i < st.owner.length; i++) if (st.owner[i] === me) prevOwnerMine.add(i);
  world.terrain.set(world._pt); world.elev.set(world._pe);
  R.setState(st); if (s.terr?.length) applyTerr(s.terr); R.paintAll(); R.computeLabels();
  R.setWeather?.(st.weather, st.winter); lastWinterSent = st.winter;
  mode = 'game'; ended = false;
  $('menu').classList.add('hidden'); $('lobby').classList.add('hidden'); $('hud').classList.remove('hidden'); $('end').classList.add('hidden');
  R.cam.z = R.cam.tz = R.minZ * 1.15; R.cam.x = world.W / 2; R.cam.y = world.H / 2.2; R.clampCam();
  renderDecrees(); renderBuild();
  const tk = $('towns').previousElementSibling; if (tk) tk.textContent = 'Towns · Banks · Ports';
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
  if (d.buildings) { // patch the map in place instead of rebuilding every object
    const B = st.buildings, seen = new Set();
    for (const [i, type, owner, lvl, name, capital] of d.buildings) {
      seen.add(i); const b = B.get(i);
      if (b) { b.type = type; b.owner = owner; b.lvl = lvl; b.name = name; b.capital = !!capital; }
      else B.set(i, { type, owner, lvl, name, capital: !!capital });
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
const P = id => st.players[id] || { name: '???', color: [200, 200, 200] };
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
      banner('WAR HAS BEGUN', 'Expand. Plunder. Rule.', '#e76f51'); audio.horn(); audio.boom(0.4); audio.bump(0.4);
      if (P(me).capital >= 0) R.flyTo(P(me).capital, Math.max(R.minZ * 3, 5));
      break;
    case 'plunder': if (mine) cashFx(e.tile, e.gold, e.gold > (P(me).income || 1) * 20); break;
    case 'seize':
      if (mine) {
        const what = e.b === 'city' ? (e.name || 'Town') : BUILDINGS[e.b].name;
        cashFx(e.tile, e.gold, true); R.explosion(...R.wxy(e.tile), 1);
        feed(`🏙️ Captured <b>${esc(what)}</b>${e.from >= 0 ? ' from ' + tag(e.from) : ''}: looted <b style="color:#f1d27a">$${fmt(e.gold)}</b>`, 'gold');
        audio.win(1);
      } else if (e.from === me) { feed(`Your ${e.b === 'city' ? 'town ' + esc(e.name || '') : BUILDINGS[e.b].name.toLowerCase()} fell to ${tag(e.pid)}`, 'bad'); audio.boom(0.3); }
      break;
    case 'spoils': if (mine) { banner(e.reason === 'elimination' ? 'SPOILS OF WAR' : 'TREASURY SEIZED', `+$${fmt(e.gold)}${e.troops ? ' · +' + sol(e.troops) + ' soldiers' : ''}`, '#f1d27a', 1); audio.cash(); pulseTreasury(); } break;
    case 'levelup': if (mine) { banner('PROMOTED', `${e.rank.toUpperCase()} · +$${fmt(e.gold)}`, '#c8b6ff'); audio.levelUp(); R.ring(P(me).capital, '#c8b6ff', 30); } break;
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
      if (mine) { banner(TECHS[e.t].name.toUpperCase(), 'RESEARCH COMPLETE · ' + TECHS[e.t].desc, BRANCHES[TECHS[e.t].branch].color, 1); audio.research(); renderTech(); }
      else if (e.t === 'nuke' || e.t === 'doom') { feed(`⚠️ ${tag(e.pid)} has completed the <b>${TECHS[e.t].name}</b>`, 'bad'); audio.alarm(); }
      break;
    case 'townUp': if (mine && e.lvl % 3 === 0) feed(`🏙️ ${esc(e.name || 'Your town')} grew to level ${e.lvl}: +$${fmt(townIncome(e.lvl) * MONEY * (P(me).gdp || 1))}/s`, 'gold'); break;
    case 'build': if (mine) { audio.hammer(); audio.coin(2); R.burst(e.tile, '#f1d27a', 24); R.ring(e.tile, '#f1d27a', 8); } break;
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
      if (e.icbm && R.missile) R.missile(e.pid, e.from, e.tile, ms); else R.bomber(e.pid, e.from, e.tile, ms, null);
      if (mine || st.owner[e.tile] === me) audio.airRaid();
      if (e.icbm) audio.rocket?.(); else audio.drone(4);
      if (st.owner[e.tile] === me) banner(e.icbm ? 'INCOMING ICBM' : 'INCOMING NUCLEAR BOMBER', `${esc(P(e.pid).name)} is targeting your land`, '#ff4757');
      else if (mine && e.icbm) feed('🚀 ICBM launched. Impact in under 2 seconds.', 'bad');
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
        plague: 'Troop growth and income collapsing', volcano: 'Ash and lava bury the region', hurricane: `${e.razed || 0} towns battered`, drought: 'Harvests failing. Income -25%' }[e.kind] || '';
      banner(`${D.icon} ${D.name.toUpperCase()}`, what, '#ff6b4a');
      flash('#ff6b4a'); R.shake = Math.max(R.shake, e.kind === 'quake' || e.kind === 'volcano' ? 22 : 10);
      if (typeof audio[e.kind] === 'function') audio[e.kind](); else audio.boom(0.7);
      audio.alarm();
      if (e.tile >= 0) { const [sx, sy] = R.tileToScreen(e.tile); if (sx < 0 || sy < 0 || sx > innerWidth || sy > innerHeight) R.flyTo(e.tile, Math.max(R.cam.z, 5)); R.ring(e.tile, '#ff6b4a', 14); }
      feed(`${D.icon} <b>${D.name}!</b> ${D.fix} before it gets worse.`, 'bad');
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
      else if (e.kind === 'breakthrough') { banner('🔬 SCIENTIFIC BREAKTHROUGH', `${TECHS[e.t]?.name || 'New tech'} researched for free`, '#7df9e8', 1); audio.research(); }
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
      R.airstrike?.(e.pid, e.from, e.tile, ms); audio.jets?.();
      if (st.owner[e.tile] === me && !mine) banner('AIR RAID', `${esc(P(e.pid).name)} jets inbound`, '#ff4757', 1);
      else if (mine) feed('✈️ Strike package airborne', 'good');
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
      case 'mercs': feed(`💼 Mercenaries hired: +${sol(e.troops)} soldiers`, 'good'); audio.cash(); audio.attack(0.5); break;
      case 'propaganda': banner('PROPAGANDA BLITZ', 'Recruitment surging', '#ff9f1c', 1); audio.megaphone(); break;
      case 'smuggle': if (e.ok) { feed('🚢 Smuggling ring active: income x3', 'gold'); audio.cash(); } else { banner('BUSTED!', `Customs fined you $${fmt(e.fine)}`, '#ff4757'); audio.lose(); } break;
      case 'martial': banner('MARTIAL LAW', 'Defense x2.2', '#4fa3ff', 1); audio.siren(); R.shake = 6; break;
      case 'scorched': R.ring(e.tile, '#ff6b3d', 10); R.explosion(...R.wxy(e.tile), 2); audio.fire(); R.shake = 10; flash('#ff6b3d'); break;
      case 'bribe': if (e.ok) { banner('GENERALS BRIBED', `${e.tiles} tiles of ${esc(P(e.target).name)} defect`, '#7bed9f', 1); audio.cash(); audio.win(2); } else toast(e.msg); break;
      case 'coup':
        audio.drumroll(1.0);
        setTimeout(() => {
          if (e.ok) { banner('COUP SUCCESSFUL', `${Math.round(e.odds * 100)}% odds · seized $${fmt(e.loot)}`, '#f1d27a'); audio.cymbal(); audio.cash(); flash('#f1d27a'); R.shake = 18; pulseTreasury(); }
          else { banner('COUP FAILED', `${Math.round(e.odds * 100)}% odds. The plotters were arrested.`, '#ff4757'); audio.lose(); }
        }, 1050);
        break;
      case 'betray': banner('BACKSTAB', `You betrayed ${esc(P(e.target).name)} · +$${fmt(e.loot)}`, '#ff4757', 1); audio.sting(); R.shake = 10; break;
      case 'rebels':
        if (e.ok) { banner('REBELLION FUNDED', `${esc(e.name)} rises inside ${esc(P(e.target).name)}: ${e.tiles} tiles`, '#ff9f1c'); audio.drumroll?.(0.6); R.ring(e.tile, '#ff9f1c', 14); R.explosion(...R.wxy(e.tile), 1.2); }
        break;
      case 'nuke': if (!e.icbm) feed('☢️ Bomber launched. Time on target: 4 seconds.', 'bad'); break;
      case 'shell':
        if (e.ok) {
          banner('SHORE BOMBARDMENT', `${e.tiles} coastal tiles taken from ${esc(P(e.target).name)} · ${sol(e.dead)} soldiers killed`, '#4fb3ff', 1);
          audio.barrage?.(); R.shake = Math.max(R.shake, 12);
          const [sx, sy] = R.wxy(e.tile);
          for (let k = 0; k < 14; k++) setTimeout(() => R.explosion(sx + (Math.random() - 0.5) * 9, sy + (Math.random() - 0.5) * 9, 0.8 + Math.random() * 0.6), k * 110);
        } else if (e.msg) toast(e.msg);
        break;
      case 'orbital': break;
    }
  } else if (vs) {
    if (e.d === 'bribe' && e.ok) { banner('TREASON', `${esc(P(e.pid).name)} bribed your generals`, '#ff4757', 1); audio.alarm(); }
    if (e.d === 'coup') { if (e.ok) { banner('COUP!', `${esc(P(e.pid).name)} toppled your capital`, '#ff4757'); R.shake = 20; audio.alarm(); } else feed(`🛡️ Coup attempt by ${tag(e.pid)} was crushed. +${sol(1500)} loyal soldiers`, 'good'); }
    if (e.d === 'shell' && e.ok) { banner('SHELLED FROM THE SEA', `${esc(P(e.pid).name)}'s battleships took ${e.tiles} coastal tiles`, '#ff4757', 1); audio.alarm(); }
    if (e.d === 'rebels' && e.ok) { banner('REBELLION!', `${esc(P(e.pid).name)} armed the ${esc(e.name)} in your land`, '#ff4757'); audio.alarm(); R.shake = 12; R.ring(e.tile, '#ff4757', 14); R.flyTo(e.tile, Math.max(R.cam.z, 5)); }
    if (e.d === 'betray') { banner('BETRAYED!', `${esc(P(e.pid).name)} stabbed you in the back`, '#ff4757'); audio.sting(); R.shake = 12; }
  } else if (e.d === 'coup' && e.ok) feed(`🎭 ${tag(e.pid)} staged a coup in ${tag(e.target)}`);
  else if (e.d === 'rebels' && e.ok) feed(`✊ ${tag(e.pid)} funded the <b>${esc(e.name)}</b> inside ${tag(e.target)}`);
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
  updateBuildUi();
  setStyle('lflag', 'background', `rgb(${p.color})`); setStyle('lflag', 'color', `rgb(${p.color})`);
  setText('lname', p.name); setText('lrank', `${DOCTRINES[p.doctrine]?.icon || ''} ${RANKS[p.level - 1]}`);
  const prev = p.level > 1 ? xpForLevel(p.level - 1) : 0, nxt = xpForLevel(p.level);
  const xpPct = p.level >= RANKS.length ? 100 : Math.max(0, Math.min(100, (p.xp - prev) / (nxt - prev) * 100));
  setStyle('xpfill', 'width', xpPct.toFixed(1) + '%'); setText('xptext', p.level >= RANKS.length ? 'MAX RANK' : `${fmt(p.xp)} / ${fmt(nxt)} XP`);
  setText('troops', sol(p.troops + (p.front || 0)));
  if (!$('reserves')) { const rf = document.createElement('div'); rf.id = 'reserves'; rf.className = 'reserves'; $('troopfill').parentElement.after(rf); }
  setHtmlId('reserves', `Reserves <b>${sol(p.troops)}</b> · At the front <b class="atf">${sol(p.front || 0)}</b>`); setStyle('troopfill', 'width', Math.min(100, p.troops / p.maxTroops * 100).toFixed(1) + '%');
  setText('land', fmt(p.tiles)); setText('share', `${(p.tiles / landTotal * 100).toFixed(1)}% of world · +${sol(p.growth)} soldiers/s`);
  { const parts = []; if (p.pop) parts.push(`<span title="Your people. Population fills the recruit pool, so a bigger, healthier nation fields a bigger army and earns more. Healthcare speeds growth; famine, war losses and nukes shrink it.">Population ${fmt(p.pop)}${p.popGrowth != null ? ` · <span style="color:${p.popGrowth >= 0 ? '#9fd39a' : '#ff8a65'}">${p.popGrowth >= 0 ? '+' : ''}${(+p.popGrowth).toFixed(1)}%/yr</span>` : ''}</span>${p.famine > 0 ? ` · <span style="color:#ff8a65;font-weight:700">🌾 Famine −${(p.famine * 8).toFixed(1)}%/min${p.popLoss > 0.005 ? ` (${Math.round(p.popLoss * 100)}% starved)` : ''}</span>` : ''}`); const mech = []; if (p.tanks) mech.push(`🚜 ${p.tanks.toLocaleString('en-US')} tanks`); if (p.planes) mech.push(`✈️ ${p.planes.toLocaleString('en-US')} aircraft`); if (p.recruits != null) parts.push(`<span title="Recruits: people of fighting age ready to be called up. They flow into your reserves; the Military budget raises mobilization.">Recruits ${fmt(p.recruits)}${p.mobil != null ? ` · mobilization ${(+p.mobil).toFixed(1)}%` : ''}</span>`); if (mech.length) parts.push(mech.join(' · ')); if (p.auto > 0) parts.push(`<span title="Robots work factories and fill the ranks: automation raises output, and robot troops fight without drawing on your population.">🤖 Automation ${Math.round(p.auto)}%${p.robots ? ` · ${sol(p.robots)} robot troops` : ''}</span>`); setHtmlId('pop', parts.join('<br>')); }
  setText('towns', `${p.cities} · ${p.banks} · ${p.ports || 0}`);
  setStyle('stab', 'width', p.stability + '%'); setStyle('infamy', 'width', p.infamy + '%');
  setText('ratiot', '· ' + sol(p.troops * ratio) + ' soldiers');
  { const yr = p.year ?? st.year; setText('tyear', yr ? `📅 ${Math.floor(yr)}` : ''); }
  setText('tinc', `+$${fmt(p.income)}/s${p.interest ? ` · interest ${(p.interest * 100).toFixed(2)}%/s` : ''}`);
  const fx = [];
  const t = st.tick, left = k => Math.ceil((p.fx[k] - t) / 10);
  if (p.fx.propaganda > t) fx.push(`📢 Propaganda ${left('propaganda')}s`);
  if (p.fx.smuggle > t) fx.push(`🚢 Smuggling ${left('smuggle')}s`);
  if (p.fx.martial > t) fx.push(`🚨 Martial law ${left('martial')}s`);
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
  else setHtmlId('phase', armed && armed.kind !== 'build' ? `<small style="color:#ffcf6a">${armedHint()} · Esc to cancel</small>` : '');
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
    const boardHtml = rows + (list.length > show.length ? `<div class="brow more" style="opacity:.55;font-size:11px;justify-content:center">+${list.length - show.length} more nations</div>` : '');
    if (boardHtml !== lastBoardSig && !$('blist').matches(':hover')) {
      lastBoardSig = boardHtml; $('blist').innerHTML = boardHtml;
      $('blist').querySelectorAll('.brow[data-id]').forEach(el => el.onclick = ev => {
        const ab = ev.target.closest('[data-ally]');
        if (ab) { ev.stopPropagation(); audio.click(); net.send({ type: 'ally', target: +ab.dataset.ally }); ab.textContent = '🤝…'; return; }
        const q = P(+el.dataset.id); if (q.capital >= 0) R.flyTo(q.capital);
      });
    }
    renderDecrees(); renderBuild(); renderBudget(); if (!$('tech').classList.contains('hidden')) renderTech();
  }
}
let crisisSig = '';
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
  if (armed.kind === 'build') return `Click your land to build a ${BUILDINGS[armed.id].name} · Shift-click to place more`;
  const D = DECREES[armed.id];
  if (armed.id === 'nuke') return 'Click the target for the nuclear strike';
  if (armed.id === 'orbital') return 'Click the target for the orbital laser';
  if (armed.id === 'shell') return 'Click an enemy coast within 25 tiles of your Naval Bases';
  if (armed.id === 'invade') return `Click any shore to land ${sol(st.players[me].troops * ratio)} soldiers by sea`;
  return D.target === 'tile' ? 'Click your own land' : D.target === 'ally' ? 'Click an ally' : 'Click the target nation';
}

// ---------------- decrees / build / tech ----------------
const has = (p, t) => p.tech?.includes(t);
const BICON = { city: '🏙️', fort: '🏰', bank: '🏦', port: '⚓', aa: '🛡️' };
const bicon = k => BICON[k] || '🏗️';
// build hotkeys follow BUILDINGS order: 1 Town, 2 Fortress, 3 Bank, 4 Naval Base, 5 Air Defense ...
const BKEYS = Object.keys(BUILDINGS);
const buildLocked = (p, k) => BUILDINGS[k].tech && !has(p, BUILDINGS[k].tech) ? `Needs ${TECHS[BUILDINGS[k].tech].name}` : '';
function coastal(tile, r = 2) {
  const x = tile % world.W, y = (tile / world.W) | 0;
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) { const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= world.W || yy >= world.H) continue; if (!world.terrain[yy * world.W + xx]) return true; }
  return false;
}
function decreeCost(p, d) { return p.prices?.d[d] ?? DECREES[d].cost * MONEY; }
function buildCost(p, type) { return p.prices?.b[type] ?? BUILDINGS[type].base * MONEY; }
function techCost(p, t) { return p.prices?.t[t] ?? TECHS[t].cost * MONEY; }
// don't rebuild a card list under the cursor, so clicks never land on a replaced element
function setHTML(el, html) { if (el.childElementCount && el.matches(':hover')) return; if (el.innerHTML !== html) el.innerHTML = html; }
function renderDecrees() {
  if ($('decrees').classList.contains('hidden') || !st) return;
  const p = st.players[me];
  setHTML($('dlist'), Object.entries(DECREES).map(([k, D]) => {
    const locked = D.tech && !has(p, D.tech);
    const cost = decreeCost(p, k), cd = Math.ceil(((p.cd[k] || 0) - st.tick) / 10);
    const dis = locked || p.gold < cost || cd > 0 || st.phase !== 'play' || (D.target === 'ally' && !p.allies.length) || (k === 'doomsday' && st.doomsday);
    return `<div class="card ${dis ? 'dis' : ''} ${armed?.id === k ? 'armed' : ''}" data-k="${k}"><div class="t">${D.icon} ${D.name}</div><div class="d">${locked ? `Requires ${TECHS[D.tech].name} research.` : D.desc}</div><div class="c">$${fmt(cost)}</div><div class="inf">+${D.infamy} infamy</div>${cd > 0 ? `<div class="cd">${cd}s</div>` : ''}</div>`;
  }).join(''));
  $('dlist').querySelectorAll('.card').forEach(el => el.onclick = () => {
    const k = el.dataset.k, D = DECREES[k];
    if (el.classList.contains('dis')) { audio.click(); return; }
    audio.click();
    if (D.target === 'none') { net.send({ type: 'decree', d: k }); return; }
    armed = { kind: 'decree', id: k }; R.aimRadius = k === 'nuke' ? 10 : k === 'scorched' ? 8 : k === 'orbital' ? 6 : k === 'shell' ? 5 : k === 'invade' ? 3 : k === 'airstrike' ? 3 : k === 'gravlance' ? 7 : k === 'genesis' ? 5 : 0;
    $('decrees').classList.add('hidden'); if (k === 'nuke') audio.alarm();
  });
}
function renderBuild() {
  if ($('build').classList.contains('hidden') || !st) return;
  const p = st.players[me];
  setHTML($('bblist'), Object.entries(BUILDINGS).map(([k, B]) => {
    const cost = buildCost(p, k), lock = buildLocked(p, k), poor = p.gold < cost; const dis = !!lock || st.phase !== 'play';
    const hk = BKEYS.indexOf(k) + 1;
    return `<div class="card ${dis ? 'dis' : ''} ${lock ? 'locked' : ''} ${poor ? 'poor' : ''} ${armed?.id === k ? 'armed' : ''}" data-k="${k}">${hk && hk <= 9 ? `<span class="hk">${hk}</span>` : ''}<div class="t">${bicon(k)} ${B.name}</div><div class="d">${lock ? lock + '. ' : ''}${B.desc}</div><div class="c">$${fmt(cost)}</div><div class="cnt">built ${(p.built && p.built[k]) || 0}</div></div>`;
  }).join(''));
  $('bblist').querySelectorAll('.card').forEach(el => el.onclick = () => {
    if (el.classList.contains('dis')) { audio.click(); return; }
    armBuild(el.dataset.k);
  });
}
// ---------- build mode (hotkeys 1-5 or a Build card) ----------
const buildBar = (() => { let el = $('buildbar'); if (!el) { el = document.createElement('div'); el.id = 'buildbar'; el.className = 'hidden'; document.body.append(el); } return el; })();
const ghost = document.createElement('div'); ghost.id = 'bghost';
ghost.style.cssText = 'position:fixed;z-index:9;pointer-events:none;padding:3px 8px;border-radius:8px;font:12px/1.3 system-ui,sans-serif;color:#fff;white-space:nowrap;transform:translate(14px,-120%);display:none';
document.body.append(ghost);
let shiftHeld = false, lastPtr = null, bbSig = '';
function nearAnyBuilding(tile, d) {
  const x = tile % world.W, y = (tile / world.W) | 0;
  for (const [j] of st.buildings) { const dx = j % world.W - x, dy = ((j / world.W) | 0) - y; if (dx * dx + dy * dy < d * d) return true; }
  return false;
}
// '' when the building can go on this tile, otherwise the reason it can't
function buildProblem(p, k, tile) {
  const B = BUILDINGS[k]; if (!B || !p) return 'Unknown building';
  if (st.phase !== 'play') return 'Wait until the war begins';
  const lock = buildLocked(p, k); if (lock) return lock;
  if (tile < 0 || !world.terrain[tile]) return 'Must be on land';
  if (st.owner[tile] !== me) return 'Must be on your land';
  if (st.buildings.has(tile) || nearAnyBuilding(tile, 4)) return 'Too close to another building';
  if (B.coastal && !coastal(tile)) return 'Must be on the coast';
  const c = buildCost(p, k); if (p.gold < c) return `Need $${fmt(c - p.gold)} more`;
  return '';
}
function armBuild(k) {
  const p = st?.players[me]; if (!p || !BUILDINGS[k]) return;
  if (st.phase !== 'play') { toast('You can build once the war begins.'); return; }
  const lock = buildLocked(p, k); if (lock) { toast(`${BUILDINGS[k].name}: ${lock}.`); audio.click(); return; }
  armed = { kind: 'build', id: k }; R.aimRadius = 0; R.showAACoverage = k === 'aa';
  closeCtx(); for (const id of ['decrees', 'build', 'budget']) $(id).classList.add('hidden');
  audio.init(); audio.click(); bbSig = ''; updateBuildUi(); lastHud = 0;
}
function disarm() {
  armed = null; R.aimRadius = 0; R.showAACoverage = false; R.buildGhost = null;
  buildBar.classList.add('hidden'); ghost.style.display = 'none'; bbSig = ''; lastHud = 0;
}
function updateBuildUi() {
  if (!armed || armed.kind !== 'build' || !st) {
    if (!buildBar.classList.contains('hidden')) { buildBar.classList.add('hidden'); ghost.style.display = 'none'; R.showAACoverage = false; R.buildGhost = null; bbSig = ''; }
    return;
  }
  const p = st.players[me], k = armed.id, B = BUILDINGS[k], c = buildCost(p, k), poor = p.gold < c;
  const sig = k + (poor ? 1 : 0) + (shiftHeld ? 1 : 0) + '|' + fmt(c);
  if (sig !== bbSig) {
    bbSig = sig;
    buildBar.innerHTML = `<span class="bi">${bicon(k)}</span><span class="bn">Placing ${esc(B.name)}</span><span class="bp ${poor ? 'poor' : ''}">$${fmt(c)}</span><span class="bh">Click your land · Shift to place more · Esc to cancel</span>`;
    buildBar.classList.toggle('multi', shiftHeld);
  }
  buildBar.classList.remove('hidden');
  if (lastPtr) moveGhost(lastPtr.x, lastPtr.y, lastPtr.tile);
}
function moveGhost(x, y, tile) {
  if (!armed || armed.kind !== 'build' || !st) { ghost.style.display = 'none'; return; }
  const p = st.players[me], k = armed.id, why = buildProblem(p, k, tile), ok = !why;
  R.buildGhost = { tile, type: k, ok };
  const html = `${bicon(k)} <b>${esc(BUILDINGS[k].name)}</b> · $${fmt(buildCost(p, k))}${ok ? '' : `<br><span style="color:#ffb3bd">${esc(why)}</span>`}`;
  if (ghost.innerHTML !== html) ghost.innerHTML = html;
  ghost.style.background = ok ? 'rgba(20,70,40,.88)' : 'rgba(90,20,30,.88)';
  ghost.style.border = `1px solid ${ok ? '#7bed9f' : '#ff6b81'}`;
  ghost.style.left = x + 'px'; ghost.style.top = y + 'px'; ghost.style.display = tile >= 0 ? 'block' : 'none';
}
addEventListener('keyup', e => { if (e.key === 'Shift') { shiftHeld = false; if (armed?.kind === 'build') updateBuildUi(); } });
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

function forkTaken(p, t) { const g = TECHS[t].group; return !!g && !has(p, t) && p.tech.some(x => TECHS[x].group === g); }
function canResearch(p, t) {
  const T0 = TECHS[t]; if (has(p, t) || forkTaken(p, t)) return false;
  if (T0.req && !T0.req.every(x => has(p, x))) return false;
  return T0.tier === 1 || p.tech.some(x => TECHS[x].branch === T0.branch && TECHS[x].tier === T0.tier - 1);
}
function renderTech() {
  if (!st) return; const p = st.players[me];
  const nb = Object.keys(BRANCHES).length; $('tcols').style.setProperty('--tcn', nb); $('tcols').classList.toggle('six', nb >= 6);
  if (innerWidth > 1100) $('tcols').style.gridTemplateColumns = `repeat(${nb}, minmax(0, 1fr))`; else $('tcols').style.gridTemplateColumns = '';
  $('tcols').innerHTML = Object.entries(BRANCHES).map(([b, B]) => {
    const rows = [];
    for (let tier = 1; tier <= 5; tier++) {
      const opts = Object.entries(TECHS).filter(([, t]) => t.branch === b && t.tier === tier); if (!opts.length) continue;
      rows.push(`<div class="trow ${opts.length > 1 ? 'fork' : ''}">${opts.length > 1 ? '<div class="fork-tag">CHOOSE ONE</div>' : ''}` + opts.map(([k, t]) => {
        const owned = has(p, k), lockedOut = forkTaken(p, k), avail = canResearch(p, k), cost = techCost(p, k), cant = avail && p.gold < cost;
        return `<div class="tnode ${owned ? 'owned' : lockedOut ? 'closed' : avail ? 'avail' : 'locked'} ${cant ? 'cant' : ''}" data-k="${k}"><div class="tn">${t.icon} ${t.name}</div><div class="td">${t.desc}</div><div class="tc">${owned ? '✓ Researched' : lockedOut ? '✕ Path not taken' : '$' + fmt(cost)}</div>${!owned && !lockedOut && t.req && !t.req.every(x => has(p, x)) ? `<div class="td" style="color:#ff9f80">Needs ${t.req.map(x => TECHS[x].name).join(' + ')}</div>` : ''}</div>`;
      }).join('') + '</div>');
    }
    return `<div class="tcol" style="--bc:${B.color}"><h3 style="color:${B.color}">${B.name}</h3>${rows.join('')}</div>`;
  }).join('');
  $('tcols').querySelectorAll('.tnode.avail').forEach(el => el.onclick = () => {
    const k = el.dataset.k, t = TECHS[k], cost = techCost(st.players[me], k);
    if (st.players[me].gold < cost) { toast(`Need $${fmt(cost)} for ${t.name}.`); audio.lose(); return; }
    net.send({ type: 'research', t: k });
  });
}
// ---------- why-can't-I-buy-this tooltips ----------
const techName = k => TECHS[k]?.name || k;
function techWhy(p, k) {
  const T0 = TECHS[k]; if (!T0) return '';
  if (has(p, k)) return '✓ Already researched.';
  if (forkTaken(p, k)) { const other = p.tech.find(x => TECHS[x].group === T0.group); return `You chose ${techName(other)} in this row, so this path is closed for the rest of the match.`; }
  const lines = [];
  if (T0.tier > 1 && !p.tech.some(x => TECHS[x].branch === T0.branch && TECHS[x].tier === T0.tier - 1)) {
    const above = Object.entries(TECHS).filter(([, t]) => t.branch === T0.branch && t.tier === T0.tier - 1).map(([x]) => techName(x));
    lines.push(above.length > 1 ? `Research one of: ${above.join(' or ')} first.` : `Research ${above[0]} first.`);
  }
  if (T0.req && !T0.req.every(x => has(p, x))) lines.push(`Needs ${T0.req.map(techName).join(' + ')} (missing: ${T0.req.filter(x => !has(p, x)).map(techName).join(', ')}).`);
  const cost = techCost(p, k);
  if (p.gold < cost) lines.push(`Need $${fmt(cost - p.gold)} more (costs $${fmt(cost)}; prices rise as the world economy grows).`);
  if (T0.group && !lines.length) lines.push('Choosing this locks the other options in this row.');
  return lines.length ? lines.join('<br>') : `Click to research for $${fmt(cost)}.`;
}
function buildWhy(p, k) {
  const B = BUILDINGS[k]; if (!B) return '';
  const lines = [];
  if (st.phase !== 'play') lines.push('Wait until the war begins.');
  if (B.tech && !has(p, B.tech)) lines.push(`Research ${techName(B.tech)} first.`);
  const cost = buildCost(p, k);
  if (p.gold < cost) lines.push(`Need $${fmt(cost - p.gold)} more (costs $${fmt(cost)}).`);
  if (B.coastal) lines.push('Must be placed on your land within 2 tiles of the sea.');
  lines.push('Must be at least 4 tiles from another building.');
  const hk = BKEYS.indexOf(k) + 1;
  return (lines.length > (B.coastal ? 2 : 1) ? '' : `Click${hk && hk <= 9 ? ` (or press ${hk})` : ''}, then click your land to build. Shift-click to place several.<br>`) + lines.join('<br>');
}
function decreeWhy(p, k) {
  const D = DECREES[k]; if (!D) return '';
  const lines = [];
  if (st.phase !== 'play') lines.push('Wait until the war begins.');
  if (D.tech && !has(p, D.tech)) lines.push(`Research ${techName(D.tech)} first.`);
  const cost = decreeCost(p, k);
  if (p.gold < cost) lines.push(`Need $${fmt(cost - p.gold)} more (costs $${fmt(cost)}).`);
  const cd = Math.ceil(((p.cd?.[k] || 0) - st.tick) / 10); if (cd > 0) lines.push(`Ready in ${cd}s.`);
  if (D.target === 'ally' && !p.allies?.length) lines.push('You need an ally to betray.');
  if (k === 'doomsday' && st.doomsday) lines.push('A Doomsday Device is already arming somewhere.');
  if (k === 'invade') lines.push('Needs a coastline you own and a sea route to the target shore.');
  if (k === 'shell') lines.push('Target an enemy coast within 25 tiles of one of your Naval Bases.');
  if (k === 'rebels') lines.push('Target nation needs 80+ tiles.');
  const blocked = lines.some(l => !l.startsWith('Needs a coast') && !l.startsWith('Target'));
  const how = D.target === 'none' ? 'Click to issue.' : D.target === 'tile' ? 'Click, then click the target on the map.' : D.target === 'ally' ? 'Click, then click the ally.' : 'Click, then click the target nation.';
  return (blocked ? '' : how + '<br>') + lines.join('<br>');
}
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
wireTips($('tcols'), '.tnode', techWhy);
wireTips($('bblist'), '.card', buildWhy);
wireTips($('dlist'), '.card', decreeWhy);


// ---------------- national budget ----------------
const BKEYS5 = ['military', 'health', 'infra', 'research', 'police'];
const BUDGET_DEF = SIMNS.BUDGET || {
  military: { name: 'Military', icon: '🎖️', desc: 'Mobilization, troop growth and the army cap.' },
  health: { name: 'Healthcare', icon: '🏥', desc: 'Population growth, plague and famine resistance.' },
  infra: { name: 'Infrastructure', icon: '🏗️', desc: 'Income growth, cheaper buildings, faster logistics.' },
  research: { name: 'Research & Education', icon: '🎓', desc: 'Cheaper research over time.' },
  police: { name: 'Police & Intelligence', icon: '🕵️', desc: 'Stability, resistance to coups, bribes and rebels.' },
};
const BUDGET_PRESETS = SIMNS.BUDGET_PRESETS || {
  balanced: { name: 'Balanced', alloc: { military: 0.25, health: 0.2, infra: 0.25, research: 0.15, police: 0.15 } },
  war: { name: 'War Footing', alloc: { military: 0.6, health: 0.1, infra: 0.15, research: 0.05, police: 0.1 } },
  welfare: { name: 'Welfare State', alloc: { military: 0.1, health: 0.4, infra: 0.25, research: 0.15, police: 0.1 } },
  tech: { name: 'Tech Race', alloc: { military: 0.15, health: 0.15, infra: 0.2, research: 0.45, police: 0.05 } },
  iron: { name: 'Iron Fist', alloc: { military: 0.35, health: 0.05, infra: 0.15, research: 0.05, police: 0.4 } },
};
const PRESET_TIPS = { balanced: 'A bit of everything. Safe default.', war: 'Pour money into the army: more recruits and faster troop growth, slower everything else.', welfare: 'Healthier, faster-growing, happier population. Weak army.', tech: 'Research gets steadily cheaper. Good before the Space Age.', iron: 'Police state: rock-solid stability and coup protection, unhappy and slow-growing people.' };
const bud = { alloc: null, spend: 0.3, dragUntil: 0, sendT: 0, built: false };
function budNorm(a) { const s = BKEYS5.reduce((t, k) => t + Math.max(0, a[k] || 0), 0) || 1; const o = {}; for (const k of BKEYS5) o[k] = Math.max(0, a[k] || 0) / s; return o; }
function budSetOne(k, v) {
  const a = bud.alloc; v = Math.max(0, Math.min(1, v));
  const rest = BKEYS5.filter(x => x !== k), others = rest.reduce((t, x) => t + a[x], 0);
  for (const x of rest) a[x] = others > 1e-6 ? a[x] / others * (1 - v) : (1 - v) / rest.length;
  a[k] = v;
}
function budSend() {
  clearTimeout(bud.sendT);
  bud.sendT = setTimeout(() => { net?.send({ type: 'budget', alloc: { ...bud.alloc }, spend: bud.spend }); }, 150);
}
function budBusy() { return performance.now() < bud.dragUntil; }
function buildBudgetDom() {
  const box = $('bglist'); if (!box) return;
  box.innerHTML = `<div class="bspend"><div class="bsl">Spend <b id="bspv">30%</b> of income on the budget</div>` +
    `<input id="bspend" type="range" min="0" max="80" value="30"><div class="bsflow"><span>💼 Budget <b id="bsflow">$0/s</b></span><span>🏦 Treasury <b id="btflow">$0/s</b></span></div></div>` +
    `<div class="bbar" id="bbar">${BKEYS5.map(k => `<div class="bseg bseg-${k}" data-k="${k}"></div>`).join('')}</div>` +
    `<div class="brows">${BKEYS5.map(k => { const D = BUDGET_DEF[k] || { name: k, icon: '•' }; return `<div class="brow2" data-k="${k}" title="${esc(D.desc || '')}">` +
      `<div class="bh2"><span class="bic">${D.icon}</span><span class="bnm">${esc(D.name)}</span><span class="bpc" id="bpc-${k}">0%</span><span class="bms" id="bms-${k}">$0/s</span></div>` +
      `<input class="bsl2 bseg-${k}" type="range" min="0" max="100" value="20" data-k="${k}"><div class="bfx" id="bfx-${k}"></div></div>`; }).join('')}</div>` +
    `<div class="bpre">${Object.entries(BUDGET_PRESETS).map(([k, v]) => `<button data-pre="${k}" title="${esc(PRESET_TIPS[k] || '')}">${esc(v.name)}</button>`).join('')}</div>`;
  const hold = () => { bud.dragUntil = performance.now() + 1500; };
  const sp = $('bspend');
  sp.oninput = () => { hold(); bud.spend = +sp.value / 100; budSend(); budPaint(); };
  box.querySelectorAll('.bsl2').forEach(el => {
    el.oninput = () => { hold(); budSetOne(el.dataset.k, +el.value / 100); budSend(); budPaint(true); };
  });
  box.querySelectorAll('input').forEach(el => { el.onpointerdown = hold; el.onpointerup = hold; });
  box.querySelectorAll('[data-pre]').forEach(b => b.onclick = () => {
    hold(); bud.alloc = budNorm(BUDGET_PRESETS[b.dataset.pre].alloc); budSend(); budPaint(); audio.click();
  });
  bud.built = true;
}
// paint values; skipSliders=true leaves the inputs alone while the user drags one
function budPaint(skipActive) {
  const p = st?.players?.[me]; if (!p || !bud.alloc) return;
  const gross = p.gross ?? p.income ?? 0, toBudget = gross * bud.spend;
  setText('bspv', Math.round(bud.spend * 100) + '%');
  setText('bsflow', '$' + fmt(toBudget) + '/s'); setText('btflow', '$' + fmt(gross - toBudget) + '/s');
  const sp = $('bspend'); if (sp && document.activeElement !== sp) sp.value = Math.round(bud.spend * 100);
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
  }
  if (!bud.alloc) bud.alloc = budNorm(BUDGET_PRESETS.balanced.alloc);
  budPaint(true);
}

function toggleDrawer(id) { for (const o of ['decrees', 'build', 'budget']) if (o !== id) $(o).classList.add('hidden'); $(id).classList.toggle('hidden'); lastHud = 0; audio.init(); audio.swoosh(); }
function openTech() { audio.init(); audio.swoosh(); renderTech(); $('tech').classList.remove('hidden'); }
$('openTech').onclick = openTech;
$('techClose').onclick = () => $('tech').classList.add('hidden');
$('tech').onclick = e => { if (e.target === $('tech')) $('tech').classList.add('hidden'); };
$('openDecrees').onclick = () => toggleDrawer('decrees');
$('openBuild').onclick = () => toggleDrawer('build');
$('openBudget').onclick = () => { toggleDrawer('budget'); renderBudget(true); };
$('homeBtn').onclick = () => { const p = st?.players[me]; if (p?.capital >= 0) { R.flyTo(p.capital, Math.max(R.cam.z, 7)); audio.swoosh(); } };
$('muteBtn').onclick = () => { audio.init(); audio.setMuted(!audio.muted); $('muteBtn').textContent = audio.muted ? '🔇' : '🔊'; };
$('muteBtn').textContent = audio.muted ? '🔇' : '🔊';
$('ratio').oninput = () => { ratio = $('ratio').value / 100; $('ratiov').textContent = $('ratio').value + '%'; audio.tick(); };
$('treasury').onclick = openTech;

// ---------------- end ----------------
function onVictory(e) {
  const won = e.winners.includes(me);
  if (won) { audio.fanfare(); R.flash(0.5); } else audio.dirge();
  setTimeout(() => showEnd(won, e), 1600);
}
function showEnd(won, e) {
  ended = true;
  const p = st.players[me];
  $('end').classList.remove('hidden');
  $('etitle').textContent = won ? 'VICTORY' : (e ? 'DEFEAT' : 'ELIMINATED'); $('etitle').className = 'etitle' + (won ? '' : ' lose');
  $('esub').innerHTML = won ? `The world kneels before ${esc(p.name)}.` : e ? `${e.winners.map(id => esc(P(id).name)).join(' & ')} conquered the world.` : 'Your regime has fallen. History is written by the winners.';
  $('estats').innerHTML = [
    ['Final rank', RANKS[p.level - 1]], ['Peak territory', `${(p.peak / landTotal * 100).toFixed(1)}%`], ['Peak treasury', '$' + fmt(p.peakGold)], ['Total earned', '$' + fmt(p.earned)],
    ['Plundered', '$' + fmt(p.looted)], ['Towns captured', p.towns], ['Nations eliminated', p.kills], ['Best blitz', p.bestCombo],
    ['Governors bribed', p.bribes], ['Nukes dropped', p.nukes], ['Enemy soldiers sunk', sol(p.sunk)],
  ].map(([k, v]) => `<div>${k}<b>${v}</b></div>`).join('');
}
$('spectate').onclick = () => $('end').classList.add('hidden');
$('again').onclick = () => location.reload();

// ---------------- context menu ----------------
function coupOdds(p, q) {
  const r = p.tiles / Math.max(1, q.tiles);
  return Math.max(0.1, Math.min(0.85, 0.25 + r * 0.08 + (70 - q.stability) / 150 - (q.fx.martial > st.tick ? 0.25 : 0) + (has(p, 'deep') ? 0.2 : 0) + (q.infamy > 50 ? 0.1 : 0)));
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
function townQuote(p, i) {
  const b = st.buildings.get(i); if (!b || b.type !== 'city' || b.owner < 0 || b.owner === me) return null;
  const q = P(b.owner); const baseInc = Math.max(q.income / 3.5, q.income - q.gold * (q.interest || 0));
  let price = ((3000 + townIncome(b.lvl) * 60) * MONEY * Math.pow(p.gdp || 1, 0.8) + baseInc * 25) * (0.5 + q.stability / 100);
  if (b.capital) price *= 3; if (p.doctrine === 'spymaster') price *= 0.7; if (has(p, 'spies')) price *= 0.7;
  let secs = 14 + b.lvl * 1.5 + (b.capital ? 10 : 0); if (has(p, 'spies')) secs *= 0.7;
  let risk = 0.012 + (q.stability / 100) * 0.02; if (has(q, 'counter')) risk *= 3; if (q.fx.martial > st.tick) risk *= 4; if (p.doctrine === 'spymaster') risk *= 0.6; if (has(p, 'deep')) risk *= 0.5;
  return { price: Math.round(price), secs: Math.round(secs), caught: 1 - Math.pow(1 - Math.min(0.9, risk), secs), b, q };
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
  let head = `<b>${q ? esc(q.name) : (world.terrain[tile] ? 'Unclaimed land' : 'Ocean')}</b><small>${esc(region)} · ${terr}${tb ? ` · near ${esc(tb.name || 'town')} (level ${tb.lvl})` : ''}</small>`;
  const mh = world.terrain[tile] && o !== me ? matchupHint(p, tile, q) : ''; if (mh) head += `<small>${mh}</small>`;
  if (depositAt(tile)) head += `<small style="color:#7df9e8">${depositLine(tile)}</small>`;
  { const wl = weatherLine(tile); if (wl) head += `<small>${wl}</small>`; const v = volcanoAt(tile); if (v) head += `<small style="color:#ff8a65">🌋 Mount ${esc(v[1])}${v[2] ? ' · ' + volcState(v[2]) : ''}. Bombing it can sink the land.</small>`; }
  if (q) head += `<small>Army ${sol(q.troops)} soldiers · Treasury $${fmt(q.gold)} · Stability ${q.stability}%${q.allies.includes(me) ? ' · ally' : ''}</small>`;
  if (st.phase === 'play' && p.alive && world.terrain[tile]) {
    if (o !== me && !(q && q.allies.includes(me))) items.push([`⚔️ Attack with ${Math.round(ratio * 100)}%`, '', () => attack(tile)]);
    if (o !== me && !(q && q.allies.includes(me)) && DECREES.invade) { const ci = decreeCost(p, 'invade'), cdi = (p.cd.invade || 0) > st.tick; items.push([`🚢 Naval invasion with ${sol(p.troops * ratio)} soldiers`, ci ? '$' + fmt(ci) : '', () => invade(tile), p.gold < ci || cdi]); }
    if (o === me) {
      for (const [k, B] of Object.entries(BUILDINGS)) {
        if (B.coastal && !coastal(tile)) continue;
        const c = buildCost(p, k), lock = buildLocked(p, k);
        const hk = BKEYS.indexOf(k) + 1;
        items.push([`${bicon(k)} Build ${B.name}${lock ? ' (' + lock + ')' : ''}${hk && hk <= 9 ? ` <kbd>${hk}</kbd>` : ''}`, '$' + fmt(c), () => net.send({ type: 'build', b: k, tile }), !!lock || p.gold < c]);
      }
      const c = decreeCost(p, 'scorched'); items.push([`🔥 Scorched earth here`, '$' + fmt(c), () => net.send({ type: 'decree', d: 'scorched', tile }), p.gold < c || (p.cd.scorched || 0) > st.tick, true]);
    }
    if (q && o !== me && q.alive) {
      if (!q.allies.includes(me)) {
        if (tb && tb.owner === o) {
          const tq = townQuote(p, town);
          if (tq) items.push([`💵 Bribe the governor of ${esc(tb.name || 'this town')} · ${tq.secs}s · ${Math.round(tq.caught * 100)}% risk`, '$' + fmt(tq.price), () => net.send({ type: 'buyTown', tile: town }), p.gold < tq.price, true]);
        }
        { const ai = allyInfo(o); items.push([`🤝 Propose alliance${ai ? ` (${pct(ai.odds)}%)` : ''}`, '', () => net.send({ type: 'ally', target: o }), false, false, ai ? reasonsHtml(ai.reasons) : '']); }
        const cb = decreeCost(p, 'bribe'); items.push([`💵 Bribe their border generals`, '$' + fmt(cb), () => net.send({ type: 'decree', d: 'bribe', target: o }), p.gold < cb || (p.cd.bribe || 0) > st.tick, true]);
        const cc = decreeCost(p, 'coup'); items.push([`🎭 Stage a coup (${Math.round(coupOdds(p, q) * 100)}% odds)`, '$' + fmt(cc), () => net.send({ type: 'decree', d: 'coup', target: o }), p.gold < cc || (p.cd.coup || 0) > st.tick, true]);
      } else items.push([`🗡️ Betray this ally`, 'free', () => net.send({ type: 'decree', d: 'betray', target: o }), (p.cd.betray || 0) > st.tick, true]);
    }
    if (has(p, 'battleships') && q && o !== me && !q.allies.includes(me) && coastal(tile, 4)) { const cs = decreeCost(p, 'shell'); items.push([`💣 Shore bombardment`, '$' + fmt(cs), () => net.send({ type: 'decree', d: 'shell', tile }), p.gold < cs || (p.cd.shell || 0) > st.tick, true]); }
    if (has(p, 'laser')) { const co = decreeCost(p, 'orbital'); items.push([`🔆 Orbital strike here`, '$' + fmt(co), () => net.send({ type: 'decree', d: 'orbital', tile }), p.gold < co || (p.cd.orbital || 0) > st.tick, true]); }
    if (has(p, 'nuke')) { const cn = decreeCost(p, 'nuke'); items.push([`☢️ Nuclear strike here`, '$' + fmt(cn), () => net.send({ type: 'decree', d: 'nuke', tile }), p.gold < cn || (p.cd.nuke || 0) > st.tick, true]); }
    if (DECREES.airstrike && o !== me && !(q && q.allies.includes(me))) ctxDecree(items, p, 'airstrike', tile, '✈️ Airstrike here');
    if (DECREES.gravlance && decreeOwned(p, 'gravlance')) ctxDecree(items, p, 'gravlance', tile);
  }
  if (st.phase === 'play' && p.alive && !world.terrain[tile] && DECREES.genesis && decreeOwned(p, 'genesis') && nearMine(tile, 6)) ctxDecree(items, p, 'genesis', tile);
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
function decreeOwned(p, k) { const D = DECREES[k]; return !!D && (!D.tech || has(p, D.tech)); }
function ctxDecree(items, p, k, tile, label) {
  const D = DECREES[k]; if (!D || !decreeOwned(p, k)) return;
  const c = decreeCost(p, k);
  items.push([label || `${D.icon} ${D.name} here`, '$' + fmt(c), () => net.send({ type: 'decree', d: k, tile }), p.gold < c || (p.cd[k] || 0) > st.tick, k !== 'genesis']);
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
  R.ring(tile, '#ffd36a', 7); audio.attack(pct, false); audio.reinforce?.();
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
  R.ring(tile, '#ffffff', 6);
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
    if (a.kind === 'build') {
      const why = buildProblem(st.players[me], a.id, tile);
      if (why) { toast(`${BUILDINGS[a.id].name}: ${why}.`); audio.click(); return; }
      net.send({ type: 'build', b: a.id, tile });
      if (!shift) disarm(); else updateBuildUi();
      return;
    }
    armed = null; R.aimRadius = 0;
    { const D = DECREES[a.id]; if (a.id === 'invade') invade(tile); else if (D.target === 'tile') net.send({ type: 'decree', d: a.id, tile }); else net.send({ type: 'decree', d: a.id, target: st.owner[tile] }); }
    return;
  }
  if (!world.terrain[tile]) return;
  if (st.owner[tile] === me) { openCtx(sx, sy, tile); return; }
  attack(tile);
}

// ---------------- input ----------------
const cv = $('map');
let drag = null, pinch = null, longPress = null;
cv.addEventListener('contextmenu', e => e.preventDefault());
cv.addEventListener('pointerdown', e => {
  closeCtx(); cv.setPointerCapture(e.pointerId);
  if (e.button === 2) { if (armed) { disarm(); return; } openCtx(e.clientX, e.clientY, R.screenToTile(e.clientX, e.clientY)); return; }
  drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, id: e.pointerId };
  if (e.pointerType === 'touch') longPress = setTimeout(() => { if (drag && !drag.moved) { openCtx(e.clientX, e.clientY, R.screenToTile(e.clientX, e.clientY)); drag = null; } }, 500);
});
cv.addEventListener('pointermove', e => {
  R.hover = R.screenToTile(e.clientX, e.clientY);
  shiftHeld = e.shiftKey;
  lastPtr = { x: e.clientX, y: e.clientY, tile: R.hover };
  if (armed?.kind === 'build') moveGhost(e.clientX, e.clientY, R.hover);
  showTip(e.clientX, e.clientY, R.hover);
  if (!drag || drag.id !== e.pointerId || pinch) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.abs(e.clientX - drag.sx) + Math.abs(e.clientY - drag.sy) > 6) { drag.moved = true; clearTimeout(longPress); }
  if (drag.moved) R.pan(dx, dy, e.clientX, e.clientY);
  drag.x = e.clientX; drag.y = e.clientY;
});
cv.addEventListener('pointerup', e => {
  clearTimeout(longPress);
  if (drag && !drag.moved && e.button === 0 && !pinch) clickTile(R.screenToTile(e.clientX, e.clientY), e.clientX, e.clientY, e.shiftKey);
  drag = null;
});
cv.addEventListener('pointerleave', () => { R.hover = -1; $('tip').classList.add('hidden'); ghost.style.display = 'none'; lastPtr = null; });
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
  tip.innerHTML = q ? `<b style="color:rgb(${q.color})">${esc(q.name)}</b><br>Army ${sol(q.troops)} · $${fmt(q.gold)} · ${esc(region)}` : `<b>${st.rad.has(tile) ? 'Irradiated wasteland' : 'Unclaimed'}</b> · ${esc(region)} · ${TERRAIN_NAMES[world.terrain[tile]]}`;
  const dl = depositLine(tile); if (dl) tip.innerHTML += `<br><span style="color:#7df9e8">${dl}</span>`;
  const wl = weatherLine(tile); if (wl) tip.innerHTML += `<br><span style="color:#b8c7e8">${wl}</span>`;
  const v = volcanoAt(tile); if (v) tip.innerHTML += `<br><span style="color:#ff8a65">🌋 Mount ${esc(v[1])}</span>`;
  tip.classList.remove('hidden'); tip.style.left = (x + 16) + 'px'; tip.style.top = (y + 16) + 'px';
}

const panKeys = new Set();
addEventListener('keyup', e => panKeys.delete(e.key));
addEventListener('blur', () => panKeys.clear());
addEventListener('keydown', e => {
  if (mode !== 'game' || e.target.tagName === 'INPUT') return;
  if (/^Arrow(Left|Right|Up|Down)$/.test(e.key)) { panKeys.add(e.key); e.preventDefault(); return; }
  if (e.key === 'Shift') { shiftHeld = true; if (armed?.kind === 'build') updateBuildUi(); return; }
  const dig = /^Digit([1-9])$/.exec(e.code) || /^Numpad([1-9])$/.exec(e.code);
  const n = dig ? +dig[1] : 0;
  if (n && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey && n <= BKEYS.length) {
    // number keys arm a building; same key again cancels
    const k = BKEYS[n - 1];
    if (armed?.kind === 'build' && armed.id === k) disarm(); else armBuild(k);
  }
  else if (n) { $('ratio').value = n * 10 + (n === 9 ? 10 : 0); $('ratio').oninput(); }
  else if (e.key === '[' || e.key === ']') { $('ratio').value = Math.max(1, Math.min(100, +$('ratio').value + (e.key === ']' ? 10 : -10))); $('ratio').oninput(); }
  else if (e.key === ' ') { e.preventDefault(); $('homeBtn').onclick(); }
  else if (e.key === 't' || e.key === 'T') $('tech').classList.contains('hidden') ? openTech() : $('tech').classList.add('hidden');
  else if (e.key === 'd' || e.key === 'D') toggleDrawer('decrees');
  else if (e.key === 'b' || e.key === 'B') toggleDrawer('build');
  else if (e.key === 'g' || e.key === 'G') { toggleDrawer('budget'); renderBudget(true); }
  else if (e.key === 'f' || e.key === 'F') { frontsCollapsed = !frontsCollapsed; fp.classList.toggle('collapsed', frontsCollapsed); }
  else if (e.key === 'm' || e.key === 'M') { audio.setMusic(!audio.musicOn); toast(audio.musicOn ? 'Music on' : 'Music off'); }
  else if (e.key === 'Escape') { disarm(); closeCtx(); for (const id of ['tech', 'decrees', 'build', 'budget', 'how']) $(id).classList.add('hidden'); }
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
  const html = `<div style="font-weight:700">${W0.icon} ${esc(W0.name)} <span style="color:#8ea0c8;font-weight:400">· ${esc(season)}</span></div><div style="color:#8ea0c8">${esc(region || '')}</div>${W0.fx || W0.desc ? `<div style="color:#b8c7e8">${W0.fx || W0.desc}</div>` : ''}`;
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
  if (mode === 'game' && panKeys.size) { const v = 900 * dt; R.pan((panKeys.has('ArrowLeft') ? v : 0) - (panKeys.has('ArrowRight') ? v : 0), (panKeys.has('ArrowUp') ? v : 0) - (panKeys.has('ArrowDown') ? v : 0)); }
  R.frame(dt, t / 1000);
  if (mode === 'game') { updateHud(dt); updateFronts(); battleAudio(); }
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
