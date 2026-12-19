# In the name of Freedom

A browser grand-strategy game on a real world map. The year is 2000 and the Sovereign Directorate rules every nation on Earth. You lead one of dozens of rebel movements rising at once, each named for the place it starts, and you race them to liberate (and then rule) the world. Solo against AI movements, or host a room for up to 8 friends.

## Run it
```
npm install
npm start            # http://localhost:8080
```
- **Solo**: click "Start the uprising". Runs entirely in the browser.
- **Multiplayer**: one person clicks "Host room for friends" and shares the invite link or 5-letter code. Friends must reach the same server (LAN, port-forward, or deploy to any Node host such as Render, Fly.io or Railway; set `PORT`).

## What's in the box
- **Cities**: real cities from Natural Earth, with a few extra in Africa, Central Asia, Indonesia, Australia and Russia so every region has places to fight for.
- **The Sovereign Directorate**: the authoritarian regime that holds all unclaimed land. It is fought like a country, on fronts, and every tile costs troops to clear its garrison. It starts hollow, then abandons its isolated pockets and consolidates on its largest landmass, picks off the weakest, loneliest movements one at a time (announced a few seconds ahead), then wakes up as a real threat; reduced to a few cities, it falls back to defending only. Movements that ally against it keep it stretched. It never negotiates: no peace, no alliances, no diplomacy of any kind.
- **Science** (T): science points come from your people, cities and universities. Spend them to draw three discoveries from one shared pool (Military Science and Society & Integration) and keep one; early on a draw comes about every 30 seconds. Repeatable discoveries stack fixed bonuses up to 10 times, key discoveries are favored in the draw, and the Planning Bureau can run science for you. Over 110 discoveries across six eras from the 2000s to the 22nd century, with rival paths that close each other and nuclear weapons several layers deep.
- **Cities** (C): no founding new towns. Liberate real cities, then customize them with improvements (Factories, Financial District, University, Barracks, Fortifications, Hospital, Civic Plaza, Air Defense, Naval Base, Rail Hub, Spaceport, Arcology), a focus and a name. Cities start at level 1-5 by real population and grow to level 10; each level holds one building level, buildings go up to level 3 with exponential benefits and costs, and can be downsized or demolished.
- **Budget** (G): taxes (population x prosperity x tax rate, 5-100%) are your income. 30% is the stability break-even; above it stability falls faster and faster, and stability now touches income, recruits, science, morale and desertion. Starting prosperity follows each region's real 2001 GDP per person (CIA World Factbook 2002). A Reserves slider sets what goes to the treasury; the rest funds three ministries (Defense & Security, Health & Welfare, Science & Industry).
- **Special actions** (right-click): naval invasions, airstrikes, betraying an ally, and the super-weapons science unlocks.
- **Fronts** move fast when one side clearly outnumbers the other. Click and drag from your border into enemy land to draw a push arrow that aims the front's advance along that line for a minute.
- **Grand Projects** (P): Civilian and Military sections, with descriptions on hover, repeatable at most once a calendar year. Prices combine a fixed cost with seconds of your income, so they stay meaningful late. Includes Megacity and New City Charters, a five-stage Grand Capital, Sovereign Wealth Fund, Space Elevator, Foreign Legion, Missile Arsenal, the nuclear programs, a Missile Defense Shield, an Orbital Weapons Platform, and two strikes that open when the Directorate awakens and permanently weaken it. Nuclear restoration and the missile shield are available from the start.
- **Nuclear Command** (N): Restore Nuclear Capability (cheap enough for the early game) digs three silos and opens Nuclear Command. Then the repeatable Enrichment Complex adds plants (3 the first time, 1 after); each plant adds 1% to the next warhead per month. Fire a single warhead or a salvo at one or more enemies with a doctrine; flight time grows with distance, AI nations retaliate, and a pop-up offers you retaliation. Interceptors from the Missile Defense Shield are the only reliable answer.
- **Automation**: the Planning Bureau runs science from the start; auto construction (a flat 25% of taxes) is switched in the Cities tab; Sovereign Wealth Fund, Foreign Legion, Missile Arsenal and Missile Defense Shield each have their own auto toggle; the Crisis Management Agency switches on by itself after 5 disasters handled by hand.
- **Field advisor**: an optional guided tour at the start that pays about $1.1M in lesson rewards (or the full amount at once if skipped).
- **Rebel truce**: no movement can attack another for the first 30 seconds.
- **Game speed**: pause, 1x, 2x, 3x (solo only).
- **Victory**: hold 85% of the world's land, alone or as an alliance. After it consolidates and wakes, the Directorate becomes a real threat that divides and conquers quarrelling neighbours, and wins if it retakes 85%. Cut down to scraps, it falls back to defending only.
- **Disasters and pandemics** strike at roughly real-world frequency, matched to geography (quakes in mountains, hurricanes on warm coasts, floods on plains), and pandemics spread across borders.
- **Calendar**: one month per second, from January 2000 onward; a match runs about 20-30 minutes.
- **Living map**: cities grow skylines and landmarks for their improvements, rail lines and trains link a movement's cities, farms, wind turbines, oil pumps, mines and factories fill liberated land, and Directorate land is drawn in hatched oxblood red and watched by searchlights.
- **Opening cinematic**: four pixel-art scenes (8, 8, 8 and 5 seconds) (1943, half a century of the Directorate, the Y2K midnight, the uprising) with narration and a skip button after 2 seconds.
- **Origins**: "How did your rebellion seize power?" Popular Uprising, Merchant Co-op, Military Mutiny, Underground Network, Student Revolt or Mountain Partisans, each with a head start and a lasting doctrine.
- **Soundtrack**: an original synthesized orchestra (strings, brass, choir, timpani). Rebel anthems in the early game (The Barricade Hymn, Dawn Over the Squares, March of a Thousand Flags), the Directorate's themes once it awakens (The Directorate Returns, Iron Dominion, The Last Barricade), and Ashfall under nuclear winter. It swells in combat.
- **Battle sound**: rifles, machine guns, artillery, falling shells, shouted orders and crowds, rendered in many variations; mechanical air-raid sirens and a full nuclear blast.
- **Camera**: WASD or the arrow keys pan, Q and E zoom.
- Kept from before: the real world map, weather and climate, volcanoes, nuclear winter, naval invasions, national budget, doctrines (Warlord, Spymaster, Tycoon, Strongman, plus Scholar), alliances between rebel movements and betrayal.

## Project layout
- `public/sim.js` authoritative simulation shared by browser (solo) and server (multiplayer)
- `public/science.js` the discovery codex, eras and the 1-of-3 draw
- `public/factions.js` region-based names for AI rebel movements
- `public/cityart.js` city skylines, rail lines, trains and countryside detail
- `public/world.js` map decoding and terrain generation
- `public/gl.js` WebGL2 map shader; `public/render.js` overlays, camera, FX (2D fallback)
- `public/weather.js` climate and weather cells; `public/terrain.js` craters, volcanoes and sinking or rising land
- `public/client.js` UI and input; `public/audio.js` synth audio; `public/net.js` transports
- `server/server.js` static server and WebSocket rooms
- `tools/build-map.mjs` rebuilds `public/map-data.js` from Natural Earth GeoJSON

See `CREDITS.md` for asset sources and licenses.
