// Transports: Local (solo vs bots, simulation runs in this tab) and Net (WebSocket to the room server).
import { Game, TICK_MS } from './sim.js';

export function b64ToI16(s) { const bin = atob(s); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return new Int16Array(u8.buffer); }

// The sim runs in a Web Worker when possible (sim-worker.js; the offline build injects its source as
// window.FC_WORKER_SRC and we start it from a Blob URL). If no worker can be made it runs right here as before.
export class LocalTransport {
  constructor(h) { this.h = h; this.worker = null; this.game = undefined; this._evals = new Map(); this._eid = 0; this.speed = 1; }
  // solo games only: 0 pauses, 1 is normal speed (multiplayer will not offer this)
  setSpeed(v) { this.speed = Math.max(0, Math.min(4, +v || 0)); if (this.worker) this.worker.postMessage({ t: 'speed', v: this.speed }); }
  makeWorker() {
    if (typeof Worker === 'undefined' || (typeof location !== 'undefined' && /[?&]noworker\b/.test(location.search))) return null;
    try {
      if (typeof window !== 'undefined' && window.FC_WORKER_SRC) {
        const url = URL.createObjectURL(new Blob([window.FC_WORKER_SRC], { type: 'text/javascript' }));
        return new Worker(url);
      }
      if (typeof window !== 'undefined' && window.FC_STANDALONE) return null;
      return new Worker(new URL('./sim-worker.js', import.meta.url), { type: 'module' });
    } catch (e) { console.warn('sim worker unavailable, running on the main thread', e); return null; }
  }
  start(opts) {
    const w = this.makeWorker();
    if (!w) return this.startLocal(opts);
    this.worker = w; let gotSnap = false;
    w.onmessage = e => {
      const m = e.data;
      if (m.t === 'd') { for (const d of m.ds) this.h.onDelta(d); }
      else if (m.t === 'snap') { gotSnap = true; this.me = m.me; this.h.onSnap(m.snap, m.me); }
      else if (m.t === 'evalr') { const r = this._evals.get(m.id); if (r) { this._evals.delete(m.id); m.ok ? r[0](m.v) : r[1](new Error(m.v)); } }
      else if (m.t === 'err') console.error('[sim worker]', m.msg);
    };
    w.onerror = e => {
      console.error('[sim worker]', e.message || e);
      // a worker that dies before the first snapshot (e.g. a blocked script) falls back to the main thread
      if (!gotSnap) { e.preventDefault?.(); w.terminate(); this.worker = null; this.startLocal(opts); }
    };
    w.postMessage({ t: 'start', name: opts.name, doctrine: opts.doctrine, bots: opts.bots });
    // a sandbox that silently blocks the worker: fall back after 4s with no snapshot
    setTimeout(() => { if (!gotSnap && this.worker === w) { w.terminate(); this.worker = null; this.startLocal(opts); } }, 4000);
  }
  startLocal({ name, doctrine, bots }) {
    const g = this.game = new Game({ bots });
    this.me = g.addPlayer(name, { doctrine }).id;
    g.addBots(bots);
    this.h.onSnap(g.snapshot(), this.me);
    let last = performance.now(), acc = 0;
    this.timer = setInterval(() => {
      const now = performance.now(); acc += Math.min(1000, now - last) * this.speed; last = now;
      while (acc >= TICK_MS) { acc -= TICK_MS; g.step(); this.h.onDelta(g.delta()); }
    }, 25);
  }
  send(c) { if (this.worker) this.worker.postMessage({ t: 'cmd', c }); else this.game?.command(this.me, c); }
  // QA hook: run code against the live game (args: g, me). Resolves with the (cloneable) return value.
  eval(src) {
    if (typeof src === 'function') src = `return (${src})(g, me);`;
    if (!this.worker) { try { return Promise.resolve(new Function('g', 'me', src)(this.game, this.me)); } catch (e) { return Promise.reject(e); } }
    const id = ++this._eid;
    return new Promise((res, rej) => { this._evals.set(id, [res, rej]); this.worker.postMessage({ t: 'eval', id, src }); });
  }
  stop() { clearInterval(this.timer); if (this.worker) { this.worker.postMessage({ t: 'stop' }); this.worker.terminate(); this.worker = null; } }
}

export class NetTransport {
  constructor(h) { this.h = h; this.q = []; }
  connect() {
    return new Promise((res, rej) => {
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      this.ws = new WebSocket(`${proto}://${location.host}/ws`);
      this.ws.onopen = () => res();
      this.ws.onerror = () => rej(new Error('Could not reach the game server.'));
      this.ws.onclose = () => this.h.onClose?.();
      this.ws.onmessage = e => {
        const m = JSON.parse(e.data);
        if (m.t === 'lobby') this.h.onLobby(m);
        else if (m.t === 'snap') { m.snap.owner = b64ToI16(m.snap.owner); this.h.onSnap(m.snap, m.you); }
        else if (m.t === 'd') this.h.onDelta(m.d);
        else if (m.t === 'err') this.h.onError(m.msg);
      };
    });
  }
  raw(o) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(o)); }
  create(o) { this.raw({ t: 'create', ...o }); }
  join(o) { this.raw({ t: 'join', ...o }); }
  startGame(bots) { this.raw({ t: 'start', bots }); }
  send(c) { this.raw({ t: 'cmd', c }); }
  stop() { this.ws?.close(); }
}
