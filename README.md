[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/erlansyahm90-code/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/erlansyahm90-code/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

# Seri Piala Senja — 3D Racing

A 3D circuit racing game built for the [make.fun "Make the best racing game" bounty](https://make.fun/bounty/best-racing-game-20261202-2000).

Race the **Seri Piala Senja** (Senja Cup Series): 5 named rounds with a full championship points system (10-8-6-5-4-3-2-1), reversed grids from the standings, deepening dusk and fog as the series progresses, and a tire-wear model ("Ban Tipis" wear ×1.6). Visible drifting with sliding physics and tire tracks, sector deltas from lap 1, a live TARGET chip, a brake-ghost telemetry panel, living grandstands at the finish, and a **Buku Prestasi** — a book of 12 named achievements to unlock across the series.

## Play

The game is a static site in `game/` — open it via GitHub Pages or serve the folder locally. The entry point logic lives in `main.ts` (Node 22), with the untouched make.fun game vendor library in `vendor/`.

## Layout

- `main.ts` — game entry / build source
- `game/` — playable static build
- `screenshots/` — in-game captures
- `vendor/` — make.fun game library (unmodified)
