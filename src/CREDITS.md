# Credits

In the name of Freedom is an original game. All code, visuals and audio are made for this project.

## Map data
- **Natural Earth** 1:50m Admin 0 Countries, public domain. "Made with Natural Earth. Free vector and raster map data @ naturalearthdata.com." Source: https://github.com/nvkelso/natural-earth-vector
  - Rasterized by `tools/build-map.mjs` into the game's tile grid (country regions) and a 4x high-resolution land mask used for coastlines.
- **Natural Earth** 1:10m Populated Places (simple), public domain. Real city and town names and locations, snapped to the tile grid by `tools/build-cities.mjs` into `public/city-data.js`.

## Terrain
- Mountain ranges, deserts and forests are hand-placed approximations of real geography, blended with procedural noise. No third-party imagery is used.
- Volcano locations are approximate positions of well-known real volcanic regions, placed by hand from general geographic knowledge (facts, not a third-party dataset).
- Weather climates are derived in code from latitude and the generated terrain. No weather data or imagery is used.
- Far Future technology names and concepts are original to this game.

## Fonts (loaded from Google Fonts)
- **Oswald** by Vernon Adams, SIL Open Font License 1.1
- **Inter** by Rasmus Andersson, SIL Open Font License 1.1

## Audio
- All sound effects and music are synthesized in the browser with the Web Audio API (`public/audio.js`). No samples are used.

## Libraries
- **ws** (MIT) for the multiplayer WebSocket server.

## Genre inspiration
- Inspired by the territory-painting io genre (for example OpenFront). No code, names, art or maps from other games are used.
