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
const desc = 'In the name of Freedom: a browser grand strategy game on a real world map. In the year 2000 the Sovereign Directorate rules every nation on Earth, and dozens of rebel movements rise at once, each named for the city where it starts. Liberate real cities, then customize them with factories, universities, hospitals, fortifications, rail hubs and spaceports. Spend science points to draw three discoveries and keep one, across Military Science and Society and Integration, from the 2000s into the 22nd century. Fronts surge when one side clearly outnumbers the other. The Directorate grows stronger every year, plans counterattacks and never negotiates. Rail lines and trains link your cities, farms and wind farms fill liberated land, and an original synthesized orchestral soundtrack follows the war.';
html = html.replace('<link rel="stylesheet" href="style.css">', `<meta name="claude:search" content="${desc}">\n<style>${css}</style>`);
html = html.replace(/<a href="CREDITS.md"[^>]*id="credits">Credits<\/a>/, `<a href="#" id="credits" onclick="event.preventDefault();document.getElementById('menuerr').textContent='Credits: map data and city names Natural Earth countries and populated places (public domain). Fonts Oswald and Inter (SIL OFL). All sound and music synthesized in the browser. All art drawn in code.'">Credits</a>`);
const shim = `<script>window.FC_STANDALONE=true;try{localStorage.getItem('x')}catch(e){const m={};Object.defineProperty(window,'localStorage',{value:{getItem:k=>k in m?m[k]:null,setItem:(k,v)=>{m[k]=String(v)},removeItem:k=>{delete m[k]}}})}</script>`;
html = html.replace('<script type="module" src="client.js"></script>', () => `${shim}\n${workerTag}\n<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`);
const out = process.argv[2] || root + 'PLAY - In the name of Freedom.html';
fs.writeFileSync(out, html);
console.log('wrote', out, (html.length / 1e6).toFixed(2) + ' MB');
