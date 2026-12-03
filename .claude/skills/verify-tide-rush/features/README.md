# Tide Rush verification map

This directory is the maintained source for verifying the user-facing behavior of Tide Rush. Read this index before driving the game, then use the matching feature file as the recipe.

## Baseline preconditions

- `ctl.mjs launch` printed `READY http://127.0.0.1:5199/`, and `ctl.mjs doctor` reports `healthy: true`.
- A new Chrome tab created by this run is open at `http://127.0.0.1:5199/`, the driver is imported, and `tide.state().gameState === 'title'`.
- The tab is the active, visible tab. Chrome throttles `requestAnimationFrame` in background tabs, so the game freezes and `waitFor` times out.
- Never drive an instance or tab that this verification run did not start.

## Driving conventions

- Start every recipe from the title screen. Reload the tab (and re-import the driver) for a clean state. Nothing persists across reloads.
- Menu actions: click the button by its label (`find` + `left_click` with `ref`). Gameplay: `tide.tap` / `tide.hold` with `KeyboardEvent.code` values.
- AI opponents and the captain order are randomized per race. Assert on the player's own state and on transitions, not on a specific rival or placing.
- Always `tide.releaseAll()` after a scripted hold that may have thrown.

## Proof and skip reporting

- Snap before and after each action with `tide.snap('<feature-id>', '<NN-label>')`. A state JSON + frame PNG lands in `verify-artifacts/<feature-id>/`.
- For HUD or menu visuals, also save a `computer screenshot` (save_to_disk) and copy it into the same folder.
- Record the feature ID and the entry point used (button label or key) with every artifact.
- If a journey can't be completed (for example, results needs three steered laps), report it as unverified, with the attempted steps and the blocker. Do not claim it was verified through a different path.

## Feature entry contract

Each feature file has an H1, one paragraph, then exactly these H2s in order: `Sub-features`, `How to get to it (user POV)`, `Driving it with Claude in Chrome + tide driver`, `Gotchas`.

## Features

- [Menus and captain select](./menus-captain-select.md): title, captain browsing, stat/ability panel, back.
- [Race start and driving](./race-start.md): countdown, rocket start, throttle/steer/drift, HUD. **Proven end to end on 2026-12-01.**
- [Courses](./courses.md): course picker on captain select, switching courses, per-course scenery and lane water. **Proven end to end on 2026-12-01.**
- [Pause](./pause.md): Esc/P pause, Resume, Restart race, Quit to captain select.
- [Items and abilities](./items-abilities.md): item boxes and roulette, using items, the captain's Q ability, dev cheats.
- [Results](./results.md): finishing three laps, results table, Race again, Change captain.
