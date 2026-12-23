# Bubble Tank Grand Prix

[![make.fun](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/rosswell716/bubble-tank-grand-prix/rank.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/rosswell716/bubble-tank-grand-prix/reward.svg)](https://make.fun/c/best-kart-racer-game-20261222-1600)

Bubble Tank Grand Prix — a tropical fish tank kart racer built for the make.fun bounty
["Make the best kart racer game"](https://make.fun/c/best-kart-racer-game-20261222-1600)
([bounty page](https://make.fun/bounty/best-kart-racer-game-20261222-1600)).

Eight bubble-canopy karts race three laps around a glass aquarium circuit: a sandy road
with pebbled edges, coral and swaying seaweed, bubble boost strips, algae oil-slicks, a
filter-outflow current on the top-right corner — and a shortcut through the old castle's
arch. Collect power pearls for items (Turbo Snail, Bubble Shield, Puffer Mine, Star Toss,
Angelfish Ally), hold a drift to charge a tiered mini-turbo, and cross the line first.

## Play

- **Offline static files, no build step.** Serve `game/` with any static server and open
  `game/index.html` in desktop Chrome — every script and asset is a local file, nothing
  loads over the network.

```bash
node serve.ts            # serves game/ at http://localhost:8080
```

### Controls

| Keyboard | Mouse |
| --- | --- |
| W / ↑ accelerate | Steer with the cursor |
| S / ↓ brake / reverse | Hold **left button** to accelerate |
| A D / ← → steer | Hold **right button** to drift |
| **SPACE** hold in a turn: drift, release: boost | Click the item slot (or SHIFT) to use an item |
| SHIFT / E use item · M mute · P pause · R restart | |

## Repository layout

- `game/` — the game itself: `index.html` plus ES modules under `game/src/`, one job each
  (`track.js` circuit geometry, `kart.js` physics and drift, `items.js` pearls and power
  items, `ai.js` drivers, `race.js` the running grand prix, `render.js` the fishbowl,
  `hud.js` overlay and screens, `input.js` keyboard + mouse, `audio.js` synthesized
  sound, `shots.js` deterministic screenshot scenes).
- `screenshots/` — four real renders of the game (grid, items & drift, final lap,
  results).
- `main.ts` — the hand-in program (Node 22, standard library only): copies `game/` and
  `screenshots/` to `/output` and writes the dossier with the vendored make.fun library.
- `vendor/makefun-game.ts` — the kit's library, unmodified.
- `tools/` — development helpers (screenshot capture, CDP playtest); not part of the
  entry.

## License

MIT — see [LICENSE](LICENSE).
