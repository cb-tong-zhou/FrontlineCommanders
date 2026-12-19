// Solo simulation in a Web Worker: the Game lives here so the 80-nation sim never blocks rendering.
// Protocol (main -> worker): {t:'start', name, doctrine, bots} · {t:'cmd', c} · {t:'eval', id, src} · {t:'speed', v} · {t:'stop'}
// Protocol (worker -> main): {t:'snap', snap, me} · {t:'d', ds:[delta...]} · {t:'evalr', id, ok, v} · {t:'err', msg}
import { Game, TICK_MS } from './sim.js';

let g = null, me = -1, timer = 0, speed = 1;

function snapMsg() {
  const snap = g.snapshot();
  snap.owner = snap.owner.slice(); // the live array stays in the worker; send a copy we can transfer
  postMessage({ t: 'snap', snap, me }, [snap.owner.buffer]);
}

function start({ name, doctrine, bots }) {
  g = new Game({ bots });
  me = g.addPlayer(name, { doctrine }).id;
  g.addBots(bots);
  snapMsg();
  let last = performance.now(), acc = 0;
  timer = setInterval(() => {
    const now = performance.now(); acc += Math.min(1000, now - last) * speed; last = now;
    if (acc < TICK_MS) return;
    const ds = [];
    while (acc >= TICK_MS) { acc -= TICK_MS; g.step(); ds.push(g.delta()); }
    try { postMessage({ t: 'd', ds }); }
    catch (e) { postMessage({ t: 'err', msg: 'delta clone failed: ' + e.message }); }
  }, 25);
}

self.onmessage = e => {
  const m = e.data;
  if (m.t === 'start') start(m);
  else if (m.t === 'cmd') { if (g) g.command(me, m.c); }
  else if (m.t === 'speed') speed = Math.max(0, Math.min(4, +m.v || 0));
  else if (m.t === 'eval') {
    let ok = true, v;
    try { v = new Function('g', 'me', m.src)(g, me); } catch (err) { ok = false; v = String(err && err.stack || err); }
    try { postMessage({ t: 'evalr', id: m.id, ok, v }); } catch { postMessage({ t: 'evalr', id: m.id, ok, v: String(v) }); }
  } else if (m.t === 'stop') { clearInterval(timer); g = null; }
};
