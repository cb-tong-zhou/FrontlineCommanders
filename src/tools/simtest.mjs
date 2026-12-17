// Headless balance runner: node tools/simtest.mjs [bots] [seconds]
// Plays an all-bot match with the real simulation and prints the leaders every 60s.
import { Game } from '../public/sim.js';

const bots = +(process.argv[2] || 15), secs = +(process.argv[3] || 600);
const g = new Game({ seed: 11, spawnTicks: 5 });
g.addPlayer('Bot Zero', { bot: true }); g.addBots(bots);
const cnt = {}, e = n => n.toExponential(1);
const t0 = Date.now();
for (let t = 0; t < secs * 10; t++) {
  g.step();
  for (const ev of g.delta().ev) cnt[ev.type] = (cnt[ev.type] || 0) + 1;
  if (t % 600 === 0 || g.phase === 'over') {
    const al = g.players.filter(p => p.alive).sort((a, b) => b.tiles - a.tiles);
    console.log(`${t / 10}s alive ${al.length} | ` + al.slice(0, 3).map(p => `${p.tiles}t $${e(p.gold)} +${e(p.incomeCache)}/s tech${p.tech.length}`).join(' | '));
  }
  if (g.phase === 'over') { console.log('game over at', t / 10 + 's'); break; }
}
console.log(`ran in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(cnt);
