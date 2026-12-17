# Frontline Commanders

A browser world-conquest game: paint the real world map in your colors, loot enemy treasuries, and rule by any means necessary. Solo against AI nations, or host a room for up to 8 friends.

## Run it
```
npm install
npm start            # http://localhost:8080
```
- **Solo**: click "Play solo vs AI". Runs entirely in the browser.
- **Multiplayer**: one person clicks "Host room for friends" and shares the invite link or 5-letter code. Friends must reach the same server (LAN, port-forward, or deploy to any Node host such as Render, Fly.io or Railway; set `PORT`).

## What's in the box
- **Real world map** from Natural Earth (public domain), GPU shader rendering with high-res coastlines, relief shading, animated ocean, drifting clouds and smooth glowing nation borders.
- **Territory war**: send a % of your army into neutral land; against rivals, commit reserves to a front and push the line. Use the Naval Invasion decree to cross the sea.
- **War economy**: plunder enemy treasuries as your fronts advance, towns that grow every 45s, blitz combos up to x20 plunder, a 6-branch tech tree (money printer, nuclear bombers, navy, space age), bribing governors to flip enemy towns, and 11 ranks of promotions.
- **Camera**: flat strategic map when zoomed out; zoom in and it tilts down over the battlefield with tanks, fighters, bombers and destruction.
- **Round 3**: real city names at their real locations (new towns take the nearest real town's name), 3D mountains that rise as you zoom in, exclusive tech forks with unit matchups (tanks vs rough terrain, mountain rangers, air power vs flak), and an inflating economy that runs from tens of thousands to billions.
- **Round 4**: a Navy branch (coastal Naval Bases with trade income and patrol fleets that sink part of passing enemy transports, Destroyers or Merchant Marine, Submarines or Marines, Battleship shore bombardment) and an endgame Space Age branch that costs billions (Rocketry ICBMs, Spy Satellites, Space Station or Orbital Laser, Asteroid Mining, Dyson Swarm).
- **Round 5**: a frontline system: commit reserves to the border with a rival and the line pushes toward the weaker side (AI nations do the same), a Naval Invasion decree for reliable sea landings, armies counted in millions of soldiers (tanks and aircraft in thousands), a full nuclear blast animation, and hover tooltips explaining why locked items can't be bought.
- **Round 6**: a much larger, more detailed world (1440x562 grid, about 250,000 land tiles) with room for up to 80 AI nations; a climate-based weather system with seasons (rain, monsoon, snow, blizzards, sandstorms, heatwaves, fog) that changes growth, income and combat and shows on the map when zoomed in; an Airstrike decree; terrain that is permanently cratered and flattened by bombs, nukes and future weapons; volcanoes at real hotspots that erupt as random events and sink the surrounding land into the sea when bombed; nuclear winter and radioactive fallout; and a Far Future research branch of original sci-fi technologies (Noosphere Lattice, Helion Fusion Grid, Nanoforge Swarms, Graviton Lance, Aegis Skyshield, Chronoflux Logistics, Synthetic Legions, Genesis Terraformer).
- **Round 7**: faster 80-nation games (the simulation runs in the background, lighter rendering); one Build tab for every construction with hotkeys 1-5 (Town, Fortress, Bank, Naval Base, Air Defense) and Shift to place several; a new Air Defense building that shoots down airstrikes, bombers and the odd ICBM; AI nations that explain their alliance answers with visible odds; a more realistic nuclear winter that keeps nation colors readable and hits cold countries hardest with famine; and re-picking your starting spot no longer leaves extra cities behind. Troop send % moved to Shift+1-9, keys 6-9 or [ and ]. Nation names are never cut off, and the world has realistic climate zones that shape weather and seasons.
- **Round 8**: a national budget (G) that splits a share of your income across Military, Healthcare, Infrastructure, Research & Education and Police & Intelligence, with live effects and one-click presets; population that grows realistically from 2020 onward and feeds your recruit pool; and a calendar year under the treasury.
- **Leader decrees**: mercenaries, propaganda, sanctions smuggling, martial law, scorched earth, bribing enemy generals, coups with visible odds, betraying allies. Infamy rises with each dirty deed: more fear-tax gold, but uprisings and a target on your back.
- **Doctrines**: Warlord, Spymaster, Tycoon, Strongman.
- **Sound**: every sound and the war-drum soundtrack are synthesized live; the music intensifies with combat.

## Project layout
- `public/sim.js` authoritative simulation shared by browser (solo) and server (multiplayer)
- `public/world.js` map decoding and terrain generation
- `public/gl.js` WebGL2 map shader; `public/render.js` overlays, camera, FX (2D fallback)
- `public/weather.js` climate and weather cells; `public/terrain.js` craters, volcanoes and sinking or rising land
- `public/client.js` UI and input; `public/audio.js` synth audio; `public/net.js` transports
- `server/server.js` static server and WebSocket rooms
- `tools/build-map.mjs` rebuilds `public/map-data.js` from Natural Earth GeoJSON

See `CREDITS.md` for asset sources and licenses.
