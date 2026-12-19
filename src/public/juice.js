// Feedback for every action: floating numbers, bursts of sparks, shakes, ripples and confetti.
// Everything is plain DOM on a fixed layer above the map, cheap enough to fire on every click.
const layer = (() => {
  const el = document.createElement('div'); el.id = 'juice'; el.className = 'juice'; document.body.append(el); return el;
})();
const rect = t => {
  if (!t) return { x: innerWidth / 2, y: innerHeight / 2 };
  if (typeof t.x === 'number') return t;
  const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};
let live = 0;
function add(el, ms) { if (live > 140) return; live++; layer.append(el); setTimeout(() => { el.remove(); live--; }, ms); }

// a short message that floats up from an element or a screen point
export function pop(target, text, color = '#ffd84a', big = false) {
  const { x, y } = rect(target), el = document.createElement('div');
  el.className = 'jpop' + (big ? ' big' : ''); el.textContent = text; el.style.cssText = `left:${x}px;top:${y}px;color:${color}`;
  add(el, 1400);
}
// sparks flying out of an element or a point
export function burst(target, color = '#ffd84a', n = 14) {
  const { x, y } = rect(target);
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i'), a = Math.random() * Math.PI * 2, d = 30 + Math.random() * 60;
    el.className = 'jspark'; el.style.cssText = `left:${x}px;top:${y}px;background:${color};--dx:${Math.cos(a) * d}px;--dy:${Math.sin(a) * d}px`;
    add(el, 700);
  }
}
// a refusal: the element shakes its head
export function shake(el) { if (!el?.classList) return; el.classList.remove('jshake'); void el.offsetWidth; el.classList.add('jshake'); setTimeout(() => el.classList.remove('jshake'), 450); }
// a soft ring where the pointer went down
export function ripple(x, y, color = 'rgba(255,255,255,.55)') {
  const el = document.createElement('i'); el.className = 'jripple'; el.style.cssText = `left:${x}px;top:${y}px;border-color:${color}`; add(el, 600);
}
// celebration: confetti from the top of the screen
export function confetti(n = 90) {
  const cols = ['#ffd84a', '#ff5e57', '#7bed9f', '#4fa3ff', '#c8b6ff', '#ff9f1c'];
  for (let i = 0; i < n; i++) {
    const el = document.createElement('i'); el.className = 'jconf';
    el.style.cssText = `left:${Math.random() * 100}vw;background:${cols[i % cols.length]};--r:${(Math.random() * 720 - 360) | 0}deg;--dx:${(Math.random() * 200 - 100) | 0}px;animation-delay:${(Math.random() * 0.5).toFixed(2)}s;animation-duration:${(1.8 + Math.random()).toFixed(2)}s`;
    add(el, 3400);
  }
}
// a number that briefly glows when it rises or falls
export function flashNum(el, up) { if (!el) return; el.classList.remove('jup', 'jdown'); void el.offsetWidth; el.classList.add(up ? 'jup' : 'jdown'); }
