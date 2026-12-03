# Pause

During a countdown or race, the player can pause the game. That freezes the simulation and race clock and shows a pause panel with Resume, Restart race, and Quit to captain select.

## Sub-features

- `pause-toggle`: Esc or P toggles pause. `#pause-screen` shows, and `raceTime` stops advancing.
- `pause-resume`: the `Resume` button (or Esc again) hides the panel, and time advances again.
- `pause-restart`: `Restart race` starts a fresh countdown with the same captain.
- `pause-quit`: `Quit to captain select` ends the race and returns to the select screen.

## How to get to it (user POV)

- Press `Esc` or `P` during a countdown or race.
- Click the buttons in the pause panel.

## Driving it with Claude in Chrome + tide driver

Preconditions:

- A race is running (follow `race-start.md` through **Start**).

- **Pause.** Press Esc. Run `await tide.tap('Escape'); const a = tide.state()`. `a.paused` is true and `a.screens` includes `pause-screen`. Wait 1.5 s. `tide.state().raceTime === a.raceTime`. Snap `04-paused`.
- **Resume.** Click `Resume` (`find "Resume button"` → `left_click` ref). `paused` is false, `screens` is `['hud']`, and `raceTime` grows by about 1 per second. Snap `05-resumed`.
- **Restart.** Pause, then click `Restart race`. `gameState` is `countdown`, `raceTime` is 0, and `player.name` is unchanged.
- **Quit.** Pause, then click `Quit to captain select`. `gameState` is `select` and `screens` is `['select-screen']`.

## Gotchas

- Pause does nothing on the title, select, or results screens (`setPaused` forces it off there).
- `game.t` stops while paused too, so the water animation freezes. That is expected.
- Proven on 2026-12-01 (pause with Esc, resume by clicking the button, then Restart race by clicking the button: `countdown`, raceTime 0, same captain): `verify-artifacts/race-start/04-paused.*` and `05-resumed.*`.
