// The field advisor: an optional tutorial that walks a new commander from the first click to the mid-game.
// Every step is a small objective with a cash reward paid by the simulation (so it works in multiplayer too).
// Skipping pays the whole purse at once. Rewards live in sim.js (TUT_REWARDS) so they cannot be inflated here.
import { TUT_REWARDS } from './sim.js';

const fmt = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 2).replace(/\.?0+$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);

// id, who to point at, the lesson, the objective, and the event that completes it
export const STEPS = [
  { id: 'click', at: null, title: 'Expand · 1', text: 'The <b>hatched red land</b> is the Directorate. <b>Click</b> it next to your border to advance on every side.', goal: 'Click Directorate land', on: 'attack' },
  { id: 'drag', at: null, title: 'Expand · 2', text: 'Well done! To push in <b>one direction</b>, <b>drag</b> from your land into enemy land.', goal: 'Drag a push arrow', on: 'push' },
  { id: 'grow', at: null, title: 'Momentum', text: 'More land means more people, soldiers and taxes. Rebels cannot fight each other for the first 30 seconds.', goal: 'Hold 400 tiles', on: 'tiles400' },
  { id: 'sciopen', at: '#openTech', title: 'Science', text: 'Great progress! Open <b>Science</b> (T). A research grant is waiting for you.', goal: 'Open Science', on: 'sciopen' },
  { id: 'pick', at: '#tech', title: 'Discover', text: 'Draw three discoveries and <b>keep one</b>. There is no wrong choice.', goal: 'Draw and pick one', on: 'tech' },
  { id: 'autosci', at: '#autoSci', title: 'Planning Bureau', text: 'Excellent! Want the <b>Planning Bureau</b> to pick for you from now on? You can change this any time.', goal: 'Automate science, or not', ask: [['Automate science', 'autosci-on'], ['I will choose', 'autosci-off']], on: 'autosci' },
  { id: 'citiesopen', at: '#openCities', title: 'Cities', text: 'Now your cities. Open <b>Cities</b> (C).', goal: 'Open Cities', on: 'citiesopen' },
  { id: 'cityopen', at: '#clist', title: 'Explore a city', text: 'Click one of your cities to see its buildings.', goal: 'Open a city', on: 'cityopen' },
  { id: 'improve', at: '#citypanel', title: 'Build', text: 'Buy an <b>improvement</b>. Factories and banks pay for themselves.', goal: 'Build something', on: 'improve' },
  { id: 'autobuild', at: '#cautobox', title: 'Auto construction', text: 'Nicely done! <b>Auto construction</b> spends 25% of taxes on the best building for you.', goal: 'Turn auto construction on', on: 'autobuild' },
  { id: 'budgetopen', at: '#openBudget', title: 'Budget', text: 'Let us check the money. Open <b>Budget</b> (G).', goal: 'Open Budget', on: 'budgetopen' },
  { id: 'budget', at: '#bglist', title: 'Taxes', text: '<b>30% tax</b> keeps stability steady; higher drains it fast. <b>Reserves</b> go to your treasury, the rest to ministries. Try a slider.', goal: 'Move a slider', on: 'budget' },
  { id: 'projopen', at: '#openProjects', title: 'Projects', text: 'Spend big on <b>Grand Projects</b>, nuclear weapons included. Open <b>Projects</b> (P).', goal: 'Open Projects', on: 'projopen' },
  { id: 'project', at: '#plist', title: 'Your first project', text: 'Hover a card for details. Buy one, or tick <b>auto</b>.', goal: 'Buy or automate one', on: 'project' },
  { id: 'graduate', at: null, title: 'Ready', text: 'You are ready, Commander. The Directorate will <b>awaken</b> and strike back, so make allies. I believe in you!', goal: 'Finish training', ask: [['To war!', 'graduate']], on: 'graduate' },
];
const PRAISE = ['WELL DONE, COMMANDER!', 'EXCELLENT WORK!', 'SPLENDID!', 'PERFECTLY DONE!', 'YOU ARE A NATURAL!', 'OUTSTANDING!'];
export const TUT_TOTAL = STEPS.reduce((a, s) => a + (TUT_REWARDS[s.id] || 0), 0);

export class Advisor {
  constructor({ send, audio, juice, onClose, onStart }) {
    this.send = send; this.audio = audio; this.j = juice; this.onClose = onClose; this.onStart = onStart;
    this.i = -1; this.on = false; this.done = new Set();
    const el = this.el = document.createElement('div'); el.id = 'advisor'; el.className = 'advisor hidden';
    document.body.append(el);
  }
  // first contact: tutorial or not
  offer() {
    this.el.classList.remove('hidden'); clearInterval(this.pt); this.pt = setInterval(() => this.place(), 400);
    this.el.innerHTML = `<div class="adv-face">🎖️</div><div class="adv-body"><div class="adv-name">FIELD ADVISOR</div>` +
      `<div class="adv-text">Welcome, Commander! Want a quick tour? Each lesson pays out, <b>$${fmt(TUT_TOTAL)}</b> in all.</div>` +
      `<div class="adv-btns"><button class="btn gold" data-a="yes">Yes, guide me</button><button class="btn" data-a="no">Skip (take $${fmt(TUT_TOTAL)} now)</button></div></div>`;
    this.el.querySelector('[data-a="yes"]').onclick = () => { this.audio.click(); this.on = true; this.onStart?.(); this.next(); };
    this.el.querySelector('[data-a="no"]').onclick = () => {
      this.audio.click(); this.send({ type: 'tutSkip' }); this.audio.cash?.(); this.j.confetti(60);
      this.j.pop(this.el, `+$${fmt(TUT_TOTAL)}`, '#ffd84a', true); this.close();
    };
  }
  // find the open area: score a few anchor spots by how much they would cover, pick the clearest
  place() {
    const el = this.el; if (el.classList.contains('hidden')) return;
    const W = innerWidth, H = innerHeight, w = el.offsetWidth, h = el.offsetHeight;
    const S = this.on ? this.step() : null, obs = [];
    const add = (n, wt) => { if (!n) return; const r = n.getBoundingClientRect(); if (r.width && r.height) obs.push([r, wt]); };
    add(S?.at && document.querySelector(S.at), 8);
    document.querySelectorAll('.drawer:not(.hidden), #citypanel:not(.hidden)').forEach(n => add(n, 6));
    document.querySelectorAll('.modal:not(.hidden)').forEach(n => add(n.firstElementChild, 6));
    ['treasury', 'board', 'dock', 'me', 'regime', 'fronts'].forEach(id => add(document.getElementById(id), 2));
    document.querySelectorAll('#hud .panel:not(.hidden)').forEach(n => add(n, 2));
    const spots = [[16, H - h - 120], [W - w - 16, H - h - 110], [16, (H - h) / 2], [W - w - 16, (H - h) / 2], [(W - w) / 2, 150], [(W - w) / 2, H - h - 120], [16, 290], [W - w - 16, 390]];
    let best = spots[0], bs = Infinity;
    for (const [x0, y0] of spots) {
      const x = Math.max(8, Math.min(W - w - 8, x0)), y = Math.max(8, Math.min(H - h - 8, y0));
      let sc = 0;
      for (const [r, wt] of obs) { const ox = Math.max(0, Math.min(x + w, r.right) - Math.max(x, r.left)), oy = Math.max(0, Math.min(y + h, r.bottom) - Math.max(y, r.top)); sc += ox * oy * wt; }
      if (sc < bs - 1) { bs = sc; best = [x, y]; }
    }
    el.style.left = Math.round(best[0]) + 'px'; el.style.top = Math.round(best[1]) + 'px'; el.style.bottom = 'auto'; el.style.right = 'auto';
  }
  close() { clearInterval(this.pt); this.on = false; this.hi(null); this.el.classList.add('adv-out'); setTimeout(() => { this.el.classList.add('hidden'); this.el.classList.remove('adv-out'); }, 400); this.onClose?.(); }
  hi(sel) {
    document.querySelectorAll('.tut-hi').forEach(n => n.classList.remove('tut-hi'));
    if (sel) document.querySelector(sel)?.classList.add('tut-hi');
  }
  step() { return STEPS[this.i]; }
  next() {
    this.i++;
    while (this.i < STEPS.length && this.done.has(STEPS[this.i].id)) this.i++;
    if (this.i >= STEPS.length) { this.close(); return; }
    const S = STEPS[this.i], R = TUT_REWARDS[S.id] || 0;
    if (S.id === 'sciopen') this.send({ type: 'tut', id: 'grant' }); // the research grant: enough science for a draw
    this.el.classList.remove('hidden');
    const dots = STEPS.map((s, k) => `<i class="${k < this.i ? 'd' : k === this.i ? 'c' : ''}"></i>`).join('');
    const btns = S.ask ? `<div class="adv-btns">${S.ask.map(([l, a]) => `<button class="btn ${a.endsWith('-on') || a === 'graduate' ? 'gold' : ''}" data-ask="${a}">${l}</button>`).join('')}</div>` : '';
    this.el.innerHTML = `<div class="adv-face">🎖️</div><div class="adv-body"><div class="adv-name">FIELD ADVISOR · ${S.title.toUpperCase()}</div>` +
      `<div class="adv-text">${S.text}</div><div class="adv-goal"><span class="adv-box"></span>${S.goal}<span class="adv-rew">+$${fmt(R)}</span></div>${btns}` +
      `<div class="adv-foot"><span class="adv-dots">${dots}</span><button class="adv-skip" data-a="skip">Skip tutorial</button></div></div>`;
    this.el.classList.remove('adv-pop'); void this.el.offsetWidth; this.el.classList.add('adv-pop');
    this.el.querySelectorAll('[data-ask]').forEach(b => b.onclick = () => {
      const a = b.dataset.ask;
      if (a === 'autosci-on') this.send({ type: 'auto', sci: true });
      if (a === 'autosci-off') this.send({ type: 'auto', sci: false });
      this.complete(S.id);
    });
    this.el.querySelector('[data-a="skip"]').onclick = () => { this.audio.click(); this.send({ type: 'tutSkip' }); this.j.pop(this.el, 'Good luck, Commander! Rewards paid', '#ffd84a'); this.audio.cash?.(); this.close(); };
    this.hi(S.at); this.place();
    this.audio.blip?.(7);
  }
  // an action happened in the game
  event(name, val) {
    if (!this.on) return;
    const S = this.step(); if (!S) return;
    if (S.on === name && (name !== 'autobuild' || val !== false)) this.complete(S.id);
  }
  complete(id) {
    if (this.done.has(id)) return;
    this.done.add(id);
    this.send({ type: 'tut', id });
    const R = TUT_REWARDS[id] || 0;
    const box = this.el.querySelector('.adv-goal');
    box?.classList.add('ok');
    this.j.pop(box || this.el, `✓ +$${fmt(R)}`, '#7bed9f', true); this.j.burst(box || this.el, '#7bed9f', 18);
    const nm = this.el.querySelector('.adv-name'); if (nm) nm.textContent = 'FIELD ADVISOR · ' + PRAISE[(Math.random() * PRAISE.length) | 0];
    this.audio.coin?.(3); this.audio.levelUp?.();
    if (id === 'graduate') this.j.confetti(120);
    setTimeout(() => { if (this.on) this.next(); }, 1100);
  }
}
