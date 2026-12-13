# أرض النجاة — Weastland

An original low-poly 3D survival game that runs in a mobile browser. Written from scratch
for phones: touch controls, no server, no account, no network calls after the page loads.

It is inspired by the survival genre (Westland Survival was the reference), but the map,
the characters, the code and the art here are this project's own. Nothing is copied from
another game.

## Play

Open `index.html` in a browser, or play the hosted build on GitHub Pages:

**https://yosef001196-98.github.io/weastland/**

## What is in this version (M1)

- One clearing in a forest, camera above and behind the player.
- Left stick moves, the big right button chops a tree, breaks a rock, or attacks.
- Gather wood and stone, craft an **axe** (3 wood + 2 stone) and a **campfire** (4 wood + 3 stone).
- Day lasts 150 seconds, then night for 90. At night a wolf hunts you: the lit fire keeps it
  away, and three axe hits kill it.
- Survive the first night to win. Death and victory both offer a restart.
- Progress is saved in `localStorage` under `weastland.m1.v1`.

Not here yet: sound, real 3D models, more map, animals, towns, horse travel, base building.

## Files

| file | what it is |
| --- | --- |
| `index.html` | the page: canvas, HUD, touch controls, overlay cards |
| `style.css` | all UI styling |
| `game.js` | the game source: one ES module that imports three.js |
| `build.mjs` | optional esbuild config that bundles `game.js` into a single offline `game.bundle.js` |
| `test-smoke.mjs` | headless Chrome smoke test: 20 assertions over the real game |
| `THIRD-PARTY-LICENSES.md` | three.js MIT notice |

## How it loads

`index.html` imports `three.js` (pinned to 0.180.0) from jsDelivr through an import map and
runs `game.js` as a module. Nothing else is fetched: no analytics, no fonts, no network calls
after the page loads. If you want a fully offline copy, run the build below and point the page
at `game.bundle.js` instead.

## Build and test

```
npm install
npm run build     # game.js -> game.bundle.js (optional, for an offline single file)
npm test          # headless Chrome at a 390x844 phone viewport
```

The test drives the real game (start, gather, craft, night, wolf, win, death, reload) and
writes screenshots to `shots/` plus `test-report.json`.

## Performance notes

Measured in headless Chrome on a CPU rasterizer: 50 draw calls, about 7.2k triangles,
500 KB bundle, no textures. That is a light load for a phone GPU, but it is not a
measurement of any particular phone. Real-device frame rate is still unmeasured.

## License

Game code and art: this repository. three.js is MIT, see `THIRD-PARTY-LICENSES.md`.
