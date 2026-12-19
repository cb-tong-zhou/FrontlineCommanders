// Headless balance runner: node tools/simtest.mjs [bots] [seconds] [every]
// Plays an all-bot match with the real simulation and prints the leaders every N seconds.
import { Game } from '../public/sim.js';

const bots = +(process.argv[2] || 15), secs = +(process.argv[3] || 600), every = +(process.argv[4] || 60);
const g = new Game({ seed: +(process.env.SEED || 11), spawnTicks: 5 });
g.addPlayer('Bot Zero', { bot: true }); g.addBots(bots);
const cnt = {}, e = n => n.toExponential(1);
const t0 = Date.now();
for (let t = 0; t < secs * 10; t++) {
  g.step();
  for (const ev of g.delta().ev) cnt[ev.type] = (cnt[ev.type] || 0) + 1;
  if (t % (every * 10) === 0 || g.phase === 'over') {
    const al = g.players.filter(p => p.alive).sort((a, b) => b.tiles - a.tiles);
    const R = g.regime, rp = g.regimeP;
    console.log(`${t / 10}s y${g.year.toFixed(1)} alive ${al.length} regime ${(g.regimeTiles / g.landTotal * 100).toFixed(0)}% ph${R.phase} coop${(R.coop||0).toFixed(2)} gen${(R.gen||0).toFixed(0)} str ${R.str.toFixed(2)} tr ${e(rp.troops + g.frontTroops(rp))} heart ${R.heartSize} | ` + al.slice(0, 3).map(p => `${p.name.slice(0, 22)} ${p.tiles}t $${e(p.gold)} pros${p.prosper.toFixed(2)} stab${p.stability.toFixed(0)} tech${p.tech.length} draw${g.constructor.name ? '' : ''} imp${p.improved} c${p.cities} tr${e(p.troops)} ft${e(g.frontTroops(p))}`).join(' | '));
  }
  if (g.phase === 'over') { console.log('game over at', t / 10 + 's', g.winner.map(i => g.players[i].name)); break; }
}
console.log(`ran in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(Object.fromEntries(Object.entries(cnt).filter(([k]) => /regime|ally|elim|victory|cede|project|pandemic|disaster|crisis|launch|abm|bomb|perk/i.test(k))));
