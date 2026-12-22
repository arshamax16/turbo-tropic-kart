# Turbo Tropic Kart

[![make.fun bounty](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/arshamax16/turbo-tropic-kart/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/arshamax16/turbo-tropic-kart/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600)

A 3D kart racer in the browser: eight karts on the banked, hilly Pelican Bay
Circuit, three laps, item boxes, drift boost and a finish gantry to cross first.
The 3D world — track, karts, palms, grandstand, mountains — is rendered by a
small software renderer written for this game; there are no libraries and no
network requests. Open `game/index.html` in desktop Chrome and race.

## How to play

- **WASD / arrow keys** — drive and steer
- **SPACE** — use the item you picked up (turbo, shield, oil slick, rocket)
- **SHIFT + steer** — drift; release for a drift boost
- **Mouse drag** — look around; **wheel** — camera zoom
- **R** restart, **P** pause, **M** mute

You start last on the grid. Item boxes sit in rows across the road and the draw
favours trailers, so a rocket or a turbo can turn last place into a win.
Boost pads reward a clean racing line, oil spins whoever touches it (unless
their shield is up), and the minimap tracks the whole field. Rivals rubber-band
gently, so the pack stays in sight and the last lap is rarely a formality.

## Layout

- `game/index.html` + `game/style.css` — page and HUD
- `game/js/track.js` — circuit spline, banking, scenery placement
- `game/js/render3d.js` — the polygon renderer
- `game/js/karts.js` — racers and kart models
- `game/js/items.js` — item boxes, items, slicks, rockets, boost pads
- `game/js/game.js` — race logic, AI rivals, camera, HUD
- `main.ts` — hands the game and screenshots in as a dossier
- `screenshots/` — renders of the game itself
