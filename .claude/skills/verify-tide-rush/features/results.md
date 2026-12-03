# Results

When the player completes three laps, the HUD flashes their place. After about 3.5 s (or once every boat has finished), the results screen lists all eight racers with places and times. The player can race again or change captain.

## Sub-features

- `results-finish`: crossing the line on lap 3 sets `player.finished` and flashes `<n>th PLACE!`. An autopilot takes over the player's boat.
- `results-table`: `#results-title` reads `You finished <n><suffix>!`. `#results-table` has 8 rows, the player's row is marked `(You)`, and unfinished rivals show `racing...` until they finish.
- `results-again`: `Race again` or Enter starts a new countdown with the same captain.
- `results-change`: `Change captain` returns to select.

## How to get to it (user POV)

- Finish three laps of the course.

## Driving it with Claude in Chrome + tide driver

Preconditions:

- A race in state `race`, and a steering loop that keeps the boat on course for three laps.

- **Finish.** Drive three laps with a key-based steering loop. For example, every 100 ms compare `player.pos` and heading against the course direction, and `tide.down`/`tide.up` A/D while holding W. Use `await tide.waitFor(s => s.player.finished, 300000)`. `hud.center` matches `/PLACE!/`.
- **Table.** Run `await tide.waitFor(s => s.gameState === 'results', 10000)`. `results.rows.length` is 8 and exactly one row contains `(You)`. Snap.
- **Again.** Click `Race again`. `gameState` is `countdown`.
- **Change.** Return to results and click `Change captain`. `gameState` is `select`.

## Gotchas

- There is no user shortcut to the finish. You must drive three real laps (about 2–3 minutes of game time). Do not set `progress` or `finished` to shortcut it. If you can't write a steering loop, report this feature as unverified.
- Holding W without steering beaches the boat on the right-hand bank within seconds (see `race-start.md`).
- Not yet driven end to end.
