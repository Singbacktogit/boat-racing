# Race start and driving

Starting a race puts eight boats on the grid with the player at the back. A 3-2-1 countdown runs, then GO!. Holding throttle during the last second of the countdown gives a rocket start. After that, the player steers, drifts, and sees position, lap, time, and speed on the HUD.

## Sub-features

- `race-countdown` shows the HUD and runs 3, 2, 1, GO! (`#center-msg`). The state goes `countdown` → `race`.
- `race-rocket` gives a boost and the toast `🚀 Rocket start!` when throttle is held with ≤ 1 s of countdown left.
- `race-throttle` makes the boat gain speed and progress while W is held.
- `race-steer-drift` turns with A/D. Holding Space while turning charges `#drift-fill`, and releasing it boosts.
- `race-hud` shows `#hud-pos` (8th at the start), `#hud-lap` `LAP 1/3`, `#hud-time` counting up, `#speed-num`, the standings list, and the minimap.

## How to get to it (user POV)

- From captain select, click the `Race!` button.
- From captain select, press `Enter`.
- Double-click a captain card.
- Every entry point races on the course shown in `#course-name` on captain select (see [courses](./courses.md)).
- From the pause menu, `Restart race`. From results, `Race again` or `Enter`.

## Driving it with Claude in Chrome + tide driver

Preconditions:

- Baseline (title screen, driver loaded, tab visible).

- **Open select.** Press Enter. Run `await tide.tap('Enter'); await tide.waitFor(s => s.gameState === 'select')`. `screens` is `['select-screen']` and `selectedCaptain` is `Captain Brine`.
- **Pick a captain.** Press → twice. Run `await tide.tap('ArrowRight'); await tide.tap('ArrowRight')`. `selectedCaptain` is `Splash`. Snap `02-select`.
- **Start.** Click `Race!` (`find "Race! button"` → `left_click` ref) or `await tide.tap('Enter')`. Run `await tide.waitFor(s => s.gameState === 'countdown')`. `screens` is `['hud']`, `player.place` is 8, `player.speed` is 0.
- **Rocket start.** Hold throttle in the last second. Run `await tide.waitFor(() => game.countdown < 0.8, 6000, 20); tide.down('KeyW'); const go = await tide.waitFor(s => s.gameState === 'race', 3000, 20)`. `go.hud.toast` is `🚀 Rocket start!` and `go.hud.center` is `GO!`. (Reading `game.countdown` here is for timing only.)
- **Drive.** Keep W held and nudge left right after GO: `await tide.hold('KeyA', 350)`. Sample `tide.state().player` every 250 ms. Speed climbs to about 60 within 1.5 s (observed 30.9 → 41 → 51.5 → 59.9) while `progress` rises (−39 → 13). `hud.lap` is `LAP 1/3`. Snap `03-racing`.
- **Steer/drift.** While still fast (speed > 16), run `tide.down('KeyA'); tide.down('Space')` and sample `document.getElementById('drift-fill').style.width` every 150 ms. It rises steadily (observed 8% → 82% in 1.5 s). Release Space: `player.boost` > 0 (observed 0.55, a blue-spark small boost). Snap `06-after-drift`.
- **Proof.** Snap before and after, plus a composite `computer screenshot` copied to `verify-artifacts/race-start/`.

## Gotchas

- The player starts on the **right edge** of the grid, and the course bears left. Holding W with no steering runs the boat into the right-hand beach by progress ≈ 6, where speed stays at about 2 forever. A small left nudge after GO avoids it. Even so, the first bend at progress ≈ 20 needs steering.
- Drift only engages above forward speed 16 with |steer| > 0.3, so a beached boat shows `drift-fill` stuck at `0px`. That means the boat is beached, not that drift is broken.
- The rocket-start window is the last 1.0 s. Pressing earlier and *keeping it held* still counts. Pressing early and releasing does not.
- The toast is overwritten by later events (for example `🦑 Inked!` from an AI). Read it at the `race` transition, not seconds later.
- Rivals are random each race, and AIs may hit you right after GO. Don't assert on rivals or placings.
- Proven on 2026-12-01: title → select (Splash) → countdown → rocket start → driving → drift charge → boost, plus restart from the pause menu. Evidence is in `verify-artifacts/race-start/`.
