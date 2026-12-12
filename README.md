# Lantern Thread — The Cartographer's Maze

[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/gptdouyin/makefun-maze-game-20261212/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/gptdouyin/makefun-maze-game-20261212/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)

Entered in the make.fun bounty [Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200).

An original maze game built for the make.fun "Make the best maze game"
bounty. You are a cartographer carrying a lantern into three depths of
shifting maze. Your lantern light reveals the walls near you, and every
cell you visit is inked onto the map in the side panel, so the map fills
in as you explore. A golden thread marks the path you have taken.

In each depth, find the **three brass keys**, then take the **glowing
EXIT gate** (locked until you hold all three keys) to descend. Finish all
three depths to reach the dawn gate. Every run is **timed and counted**
(run number, clock, steps, best time), and runs are saved locally.

## Play

- **WASD / arrow keys** — walk cell to cell
- **Click a cell** — walk there along the shortest open route
- **P / Esc** — pause · **R** — new run · **M** — sound on/off

The game is plain static files under `game/` (no build step, no network).
Serve the repo root with `node serve.ts` and open http://localhost:8080,
or serve `game/` with any static server and open its `index.html`.

## Layout

- `main.ts` — entry program: copies `game/` and `screenshots/` to the
  output directory and writes `dossier.json` (Node 22 standard library).
- `game/index.html` — the page; all styling is inline.
- `game/src/main.js` — game loop, rendering, input, HUD, screenshot staging.
- `game/src/maze.js` — maze generation (recursive backtracker plus extra
  loops), BFS pathfinding, key/exit placement.
- `game/src/audio.js` — WebAudio synth: footsteps, keys, locks, doors.
- `vendor/makefun-game.ts` — the make.fun kit library, unchanged.
- `screenshots/` — real browser renders of the game.

MIT licensed. All art, sound, names and code are original to this entry.
