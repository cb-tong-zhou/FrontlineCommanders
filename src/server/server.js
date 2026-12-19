// In the name of Freedom room server: serves the static client and runs authoritative games per room.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { Game, TICK_MS } from '../public/sim.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUB = path.join(ROOT, 'public');
const PORT = +process.env.PORT || 8080;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.md': 'text/markdown; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/') p = '/index.html';
  let file = path.join(PUB, p);
  if (p === '/CREDITS.md') file = path.join(ROOT, 'CREDITS.md');
  if (!file.startsWith(PUB) && file !== path.join(ROOT, 'CREDITS.md')) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// permessage-deflate: deltas are repetitive JSON, level 1 keeps CPU low while cutting bandwidth several times over
const wss = new WebSocketServer({
  server, path: '/ws',
  perMessageDeflate: { threshold: 1024, zlibDeflateOptions: { level: 1, memLevel: 8 }, concurrencyLimit: 4 },
});
const BEHIND = 2 * 1024 * 1024, CAUGHT_UP = 256 * 1024;
// fields that carry full state whenever present (null = unchanged this tick): a lagging client keeps only the newest
const LATEST = ['players', 'buildings', 'weather', 'volcanoes'];
const rooms = new Map();
const PAL = [[231, 76, 60], [52, 152, 219], [46, 204, 113], [241, 196, 15], [155, 89, 182], [230, 126, 34], [26, 188, 156], [236, 64, 122]];

function code() { const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; let c; do { c = Array.from({ length: 5 }, () => A[(Math.random() * A.length) | 0]).join(''); } while (rooms.has(c)); return c; }
const send = (ws, o) => { if (ws.readyState === 1) ws.send(JSON.stringify(o)); };

function lobbyMsg(room) {
  const players = room.members.map((m, k) => ({ name: m.name, doctrine: m.doctrine, color: PAL[k % PAL.length], host: m.ws === room.host }));
  for (const m of room.members) send(m.ws, { t: 'lobby', code: room.code, players, host: room.members.findIndex(x => x.ws === room.host), you: room.members.indexOf(m) });
}

function startRoom(room, bots) {
  const g = room.game = new Game({ bots, spawnTicks: 200 });
  for (const m of room.members) m.pid = g.addPlayer(m.name, { doctrine: m.doctrine }).id;
  g.addBots(Math.max(0, Math.min(72, bots | 0)));
  const snap = g.snapshot();
  const ownerB64 = Buffer.from(snap.owner.buffer).toString('base64');
  for (const m of room.members) send(m.ws, { t: 'snap', you: m.pid, snap: { ...snap, owner: ownerB64 } });
  room.stats = { ticks: 0, simMs: 0, sendMs: 0, bytes: 0 };
  room.timer = setInterval(() => {
    const t0 = performance.now();
    let d;
    try { g.step(); d = g.delta(); } catch (e) { console.error(`room ${room.code} tick failed:`, e); return; }
    const t1 = performance.now();
    const msg = JSON.stringify({ t: 'd', d }); // serialize once, share the string with every client
    for (const m of room.members) {
      const ws = m.ws; if (ws.readyState !== 1) continue;
      if (m.lag) {
        mergeLag(m.lag, d);
        if (ws.bufferedAmount > CAUGHT_UP && g.tick % 5) continue;
        if (ws.bufferedAmount > BEHIND) continue;
        ws.send(JSON.stringify({ t: 'd', d: flushLag(m.lag, d) })); m.lag = null; continue;
      }
      if (ws.bufferedAmount > BEHIND) { m.lag = newLag(); mergeLag(m.lag, d); continue; }
      ws.send(msg);
    }
    const st = room.stats; st.ticks++; st.simMs += t1 - t0; st.sendMs += performance.now() - t1; st.bytes += msg.length;
    if (process.env.FC_STATS && st.ticks % (+process.env.FC_STATS || 600) === 0) console.log(`room ${room.code}: sim ${(st.simMs / st.ticks).toFixed(2)}ms/tick, send ${(st.sendMs / st.ticks).toFixed(2)}ms/tick, ${(st.bytes / st.ticks / 1024).toFixed(1)}KB/tick raw`);
    if (g.phase === 'over' && !room.overAt) room.overAt = Date.now();
    if (room.overAt && Date.now() - room.overAt > 120000) closeRoom(room);
  }, TICK_MS);
  console.log(`room ${room.code} started: ${room.members.length} humans, ${bots} bots`);
}
// A client whose socket backs up stops receiving per-tick deltas; owner/terrain changes and the newest
// full-state fields pile up here and go out as one merged delta once its buffer drains, so nothing is lost.
function newLag() { return { ch: new Map(), terr: new Map(), latest: {}, ev: [] }; }
function mergeLag(L, d) {
  for (let k = 0; k + 2 < d.ch.length; k += 3) L.ch.set(d.ch[k], [d.ch[k + 1], d.ch[k + 2]]);
  if (d.terr) for (let k = 0; k + 2 < d.terr.length; k += 3) L.terr.set(d.terr[k], [d.terr[k + 1], d.terr[k + 2]]);
  for (const f of LATEST) if (d[f] != null) L.latest[f] = d[f];
  if (d.ev?.length && L.ev.length < 400) L.ev.push(...d.ev);
}
function flushLag(L, d) {
  const ch = [], terr = [];
  for (const [i, [o, fl]] of L.ch) ch.push(i, o, fl);
  for (const [i, [t, e]] of L.terr) terr.push(i, t, e);
  const out = { ...d, ch, terr: terr.length ? terr : null, ev: L.ev };
  for (const f of LATEST) if (out[f] == null && L.latest[f] != null) out[f] = L.latest[f];
  return out;
}
function closeRoom(room) { clearInterval(room.timer); rooms.delete(room.code); }

wss.on('connection', ws => {
  let room = null, member = null;
  ws.on('message', buf => {
    let m; try { m = JSON.parse(buf); } catch { return; }
    if (m.t === 'create' && !room) {
      room = { code: code(), host: ws, members: [], game: null };
      member = { ws, name: String(m.name || 'Host').slice(0, 24), doctrine: m.doctrine };
      room.members.push(member); rooms.set(room.code, room); lobbyMsg(room);
    } else if (m.t === 'join' && !room) {
      const r = rooms.get(String(m.code || '').toUpperCase());
      if (!r) return send(ws, { t: 'err', msg: 'Room not found.' });
      if (r.game) return send(ws, { t: 'err', msg: 'That war already started.' });
      if (r.members.length >= 8) return send(ws, { t: 'err', msg: 'Room is full (8 players).' });
      room = r; member = { ws, name: String(m.name || 'Commander').slice(0, 24), doctrine: m.doctrine };
      room.members.push(member); lobbyMsg(room);
    } else if (m.t === 'start' && room && room.host === ws && !room.game) {
      startRoom(room, m.bots | 0);
    } else if (m.t === 'cmd' && room?.game && member?.pid !== undefined) {
      room.game.command(member.pid, m.c);
    }
  });
  ws.on('close', () => {
    if (!room) return;
    if (!room.game) {
      room.members = room.members.filter(x => x !== member);
      if (!room.members.length) return closeRoom(room);
      if (room.host === ws) room.host = room.members[0].ws;
      lobbyMsg(room);
    } else if (room.members.every(x => x.ws.readyState > 1)) closeRoom(room);
  });
});

server.listen(PORT, () => console.log(`In the name of Freedom on http://localhost:${PORT}`));
