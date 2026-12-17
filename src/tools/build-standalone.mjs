// Bundles the game into one offline HTML file (no server needed).
import { execSync } from 'node:child_process';
import fs from 'node:fs';
const root = new URL('..', import.meta.url).pathname;
const js = execSync('npx -y esbuild@0.24.0 public/client.js --bundle --format=iife --minify', { cwd: root, maxBuffer: 64e6 }).toString();
// the solo simulation runs in a Web Worker; bundle it on its own and embed it so file:// can start it from a Blob
const workerJs = execSync('npx -y esbuild@0.24.0 public/sim-worker.js --bundle --format=iife --minify', { cwd: root, maxBuffer: 64e6 }).toString();
const workerTag = `<script>window.FC_WORKER_SRC=${JSON.stringify(workerJs).replace(/<\//g, '<\\/').replace(/<!--/g, '<\\!--')};</script>`;
const css = fs.readFileSync(root + 'public/style.css', 'utf8');
let html = fs.readFileSync(root + 'public/index.html', 'utf8');
const desc = 'A browser grand strategy game where you conquer a real world map dotted with real cities against AI nations. War runs on a front system inspired by Hearts of Iron and Victoria: commit reserves to the front line with a rival and the line pushes toward whoever is weaker, with millions of soldiers on each side. Zoom out for a flat strategic map; zoom in and the camera tilts down over 3D mountains as tanks, mountain rangers and fighter planes hold the front. Research a tech tree with forks where you pick one path: armored divisions rule open plains, rangers own the mountains, air power is countered by flak. Loot treasuries, bribe governors to flip towns, and watch an inflating economy climb from thousands to billions. Launch naval invasions, build naval bases whose fleets sink enemy transports, and shell enemy coasts with battleships. Nuclear strikes erupt into realistic mushroom clouds, and an endgame Space Age branch costing billions unlocks ICBMs, spy satellites, an orbital laser and a Dyson swarm. A huge, detailed world holds up to 80 AI nations at once. Regional weather like monsoons, blizzards and sandstorms shapes growth, income and combat. Call in airstrikes, and watch bombs and nukes permanently crater and flatten the 3D terrain. Bomb an erupting volcano and the land around it collapses into the sea, nuclear winter dims the planet, and a Far Future research branch unlocks wild technologies from centuries ahead.';
html = html.replace('<link rel="stylesheet" href="style.css">', `<meta name="claude:search" content="${desc}">\n<style>${css}</style>`);
html = html.replace(/<a href="CREDITS.md"[^>]*id="credits">Credits<\/a>/, `<a href="#" id="credits" onclick="event.preventDefault();document.getElementById('menuerr').textContent='Credits: map data and city names Natural Earth countries and populated places (public domain). Fonts Oswald and Inter (SIL OFL). All sound and music synthesized in the browser. All art drawn in code.'">Credits</a>`);
const shim = `<script>window.FC_STANDALONE=true;try{localStorage.getItem('x')}catch(e){const m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]}}})}</script>`;
html = html.replace('<script type="module" src="client.js"></script>', () => `${shim}\n${workerTag}\n<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`);
const out = process.argv[2] || root + 'FrontlineCommanders.html';
fs.writeFileSync(out, html);
console.log('wrote', out, (html.length / 1e6).toFixed(2) + ' MB');
