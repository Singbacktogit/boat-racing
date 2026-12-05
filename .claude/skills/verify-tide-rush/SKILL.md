---
name: verify-tide-rush
description: Drive the Tide Rush three.js boat racer (D:\Claude\3jsgame) in a real Chrome tab the way a player does: launch a private Vite dev server, press keys and click menu buttons, and save state and frame evidence. Use it to prove a gameplay, menu, HUD, or visual change works in the running game, not just that it builds.
---

# Verify Tide Rush

Tide Rush is a single-page browser game: a WebGL canvas plus DOM menus and HUD (`index.html`). The user touches it through the **keyboard** (driving, items, ability, pause) and **mouse clicks on menu buttons**. There is no backend, no persistence, and no auth. The harness is **Claude in Chrome** (`mcp__claude-in-chrome__*`) plus two helpers in `scripts/`.

Read `features/README.md` before driving, then use the matching feature file as the recipe.

## Launch

From the repo root (`D:\Claude\3jsgame`). Deps are already in `node_modules`. Run `npm install` only if `node_modules/vite` is missing, and ask the user first because it contacts the npm registry.

```
node .claude/skills/verify-tide-rush/scripts/ctl.mjs launch
```

- Starts Vite in **dev mode** on `http://127.0.0.1:5199/` (strict port, set `TIDE_VERIFY_PORT` to change it). The user's own `npm run dev` on 5173 is never touched.
- Runs detached. The PID goes to `.verify-run/server-5199.json` and the log to `.verify-run/server-5199.log`.
- **Ready** means the script prints `READY http://127.0.0.1:5199/ pid=<n> evidence=<dir>`. That only happens after the page HTML has title `Tide Rush` and the verify routes answer.
- Then open a **new** tab: `tabs_context_mcp` (createIfEmpty), `navigate` to `http://127.0.0.1:5199/`, and in `javascript_tool` run:
  ```js
  await import('/__verify/driver.js'); await tide.waitFor(s => s.gameState === 'title', 15000)
  ```
  The game is usable when `gameState === 'title'` (the scene and menus are built and the render loop is running).

## Doctor

Read-only. Run it first whenever anything looks off:

```
node .claude/skills/verify-tide-rush/scripts/ctl.mjs doctor
```

It prints JSON and exits 0 only if `healthy: true`. That requires the PID from the pid file to be alive, `/__verify/ping` to report that same PID (so the port is ours), the page title to be `Tide Rush`, `devMode: true` (the `/@vite/client` script is present, so dev cheats work), and `/src/main.js` to return 200. In the page, `typeof window.tide` must be `'object'` (re-import the driver after every reload) and `window.game` must exist.

## Drive

Two input paths, both real user paths:

1. **Menu buttons:** use `find` (for example "Race! button") to get a ref, then `computer left_click` with `ref`. Stable handles are the button ids and labels in `index.html`: `#btn-start` "Start", `#btn-race` "Race!", `#btn-back` "Back", `#btn-resume` "Resume", `#btn-restart` "Restart race", `#btn-quit` "Quit to captain select", `#btn-again` "Race again", `#btn-change` "Change captain". Captain cards are `.char-card` inside `#char-grid` (click selects, double-click starts).
2. **Keyboard:** the `computer` tool can only tap keys, but racing needs held keys. Use the driver (`scripts/driver.js`, served at `/__verify/driver.js`). It dispatches real `keydown`/`keyup` events on `window`, the same listeners the physical keyboard feeds:
   - `await tide.tap('Enter')` presses and releases (80 ms by default, so at least one frame sees it).
   - `await tide.hold(['KeyW','KeyD'], 1500)` holds several keys together, then releases them.
   - `tide.down('KeyW')` / `tide.up('KeyW')` / `tide.releaseAll()` give manual control.
   - Key codes: `KeyW`/`ArrowUp` throttle, `KeyS` brake/reverse, `KeyA`/`KeyD` steer, `Space` drift, `KeyE` item, `KeyQ` ability, `KeyC` look back, `Escape`/`KeyP` pause, `Enter` confirm in menus. Dev cheats: `Digit1`…`Digit0`, `Minus`, `Equal` give an item (order: kelp, kelp3, shield, ink, torpedo, eel, mine, whirlpool, tidal, anchor, gold, chest), `Backquote` resets the ability cooldown.
   - `tide.state()` is a read-only snapshot: `gameState` (`title|select|countdown|race|results`), `paused`, visible `screens`, `selectedCaptain`, `raceTime`, `player{place,lap,progress,speed,boost,item,itemCharges,rolling,abilityCd,finished,pos}`, the `hud` text (`pos,lap,time,speed,item,ability,toast,center,status`), and the `results` table.
   - `await tide.waitFor(s => <predicate>, ms)` polls the state and throws with the last state on timeout.

Never set game fields (`game.player.item = …`, `game.startRace()`) to make a journey pass. Only read them. The dev cheat keys are the exception, because they are a real (dev-only) key path.

## Evidence

- `await tide.snap('<feature>', '<NN-label>')` writes `verify-artifacts/<feature>/<NN-label>.json` (state + HUD text) and `.png` (the WebGL frame, rendered on demand). The tool result returns both paths.
- The PNG does **not** include the DOM HUD or menus. For a composite view, take `computer screenshot` with `save_to_disk: true` and copy the returned file into `verify-artifacts/<feature>/`.
- Proof standards:
  - Snap **before and after** each action. A proof is the transition, such as `paused: true` and race time frozen, then unpaused with time advancing. A final screen alone is not proof.
  - Drive through keys and buttons, never by calling game methods.
  - For visual changes, open the PNG with `Read` and look at it. A file that exists is not a proof that it renders right.
  - Check the console for errors: `read_console_messages` with pattern `error|Error|THREE`.
  - Name the feature id and the entry point used (button or key) in your report.
- Evidence lives in `D:\Claude\3jsgame\verify-artifacts\` and survives cleanup. Delete old runs there yourself only when asked.

## Cleanup

```
node .claude/skills/verify-tide-rush/scripts/ctl.mjs stop
```

This stops only the PID this script recorded (`taskkill /T` on Windows) and removes the pid file. Never kill `node` by name: the user may have their own dev server or tools running. Close the Chrome tab you created with `tabs_close_mcp`. `verify-artifacts/` is kept. Run `stop` after every failed attempt too.

## Isolation

Each instance needs its own port, for example `TIDE_VERIFY_PORT=5201 node …/ctl.mjs launch` (pass the same variable to `doctor` and `stop`). The game has no shared data, so parallel instances do not interfere. Two agents must not drive the **same tab**: keys from one would steer the other's boat.

## Helpers

- `scripts/ctl.mjs`: `launch | doctor | stop` (plus internal `serve`). It uses Vite's JS API with no config file, so `package.json` and the project config are untouched. It adds `/__verify/ping`, `/__verify/driver.js`, and `POST /__verify/evidence?name=<feature>/<file>`, which only writes inside `verify-artifacts/`.
- `scripts/driver.js`: the in-page `window.tide` API described above.
