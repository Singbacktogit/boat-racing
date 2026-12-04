# Courses

The captain select screen has a course picker (`#course-picker`, top right). It shows the course outline, name, blurb, and an index such as `2 / 2`. Switching courses rebuilds the track, item boxes, minimap, water lane map, sky, fog, and lights. Every race start uses the selected course, and the choice holds until it is changed or the page is reloaded. The courses are Sunny Shoals (`shoals`, the default, tropical) and Glacier Fjord (`fjord`, icy, with peaks, pines, floes and an ice arch). Both are defined in `src/scene/courses.js`.

## Sub-features

- `course-picker-keys`: on select, ↑/W picks the previous course and ↓/S the next, wrapping around. `#course-name` and `#course-count` update, and `#course-picker` has `aria-label` `Course: <name>`.
- `course-picker-click`: the `Previous course` / `Next course` buttons (`#course-prev`, `#course-next`) do the same and give focus back, so a later Enter starts the race.
- `course-race`: `Race!`, Enter, double-clicking a card, `Restart race`, and `Race again` all race on the selected course (`game.course.id`).
- `course-cleanup`: switching disposes the old course. `game.scene.children.length` is the same before and after a round trip, and GPU geometry and texture counts stay flat across repeated switches.
- `course-sky`: each course has its own Preetham sky (sun elevation and azimuth from `theme.sky`), clouds that reflect in the water, and exponential height fog that fades distant land and water into the sky colour in the view direction. The sun direction (`game.world.sunDir`) differs per course, so shadows and the water's sun glint move with the course.
- `course-foliage`: dense forests on the banks (palms and broadleaf on Sunny Shoals, pines and snowy pines on Glacier Fjord) and on the far hills and peaks, swaying in the wind. `game.track.foliage.stats()` gives the tree counts per species. Within 90 m a tree is a leaf-card mesh, beyond 110 m a baked impostor, and between the two they crossfade with dither. `verify-artifacts/env-p6/p6.js` has the views, a dolly through the switch, a wind pair and a cost probe.
- `course-water`: the water shelves from the bed showing through in the shallows to deep scatter colour in the lane centre and the open sea (Beer–Lambert over `bedTex`), fades into the bank colour at the waterline, has foam at the shore and around rocks, dashed streaks and ripples that flow along the lane, and caustics that fade with depth.

## How to get to it (user POV)

- Title → `Start` (or Enter) → captain select. Use ↑/↓/W/S or click ◀ ▶ in the course panel. Then start with `Race!`, Enter, or a double-click on a captain card.

## Driving it with Claude in Chrome + tide driver

Preconditions:

- Baseline (title screen, driver loaded, tab visible).

- **Baseline count.** On title, record `game.scene.children.length` (observed 36) and `game.course.id` (`shoals`).
- **Keys.** Run `await tide.tap('Enter'); await tide.waitFor(s => s.gameState === 'select'); await tide.tap('ArrowDown'); await tide.waitFor(() => game.course.id === 'fjord', 5000)`. `#course-name` changes from `Sunny Shoals` to `Glacier Fjord`. `KeyS` and `KeyW` work the same way.
- **Click.** Run `find "Next course button"`, then `left_click` the ref. `#course-name` wraps to `Sunny Shoals`, and `document.activeElement` is `BODY`.
- **Race on course 2.** With `Glacier Fjord` selected, press Enter. `gameState` goes to `countdown` and `game.course.id` is `fjord`. Sample `game.boats.filter(b => !b.isPlayer).map(b => b.progress)` every 2 s. It climbs about 60 samples/s per AI (observed 353–592 → 1226–1727 over 18 s), and all 7 AIs reach `lap` 2 by race time ≈ 45 s.
- **Restart and switch back.** Pause, click `Restart race`: still `fjord`. Pause, click `Quit to captain select`, press `KeyW`: `Sunny Shoals`, and `scene.children.length` is back to 36. Press Enter: `game.course.id` is `shoals`.
- **Proof.** Snap `courses/<NN>-countdown-<id>` and `courses/<NN>-racing-<id>`, open the PNGs, and check the lane water. Take a composite `computer screenshot` of the select screen for the picker panel.

## Gotchas

- Near trees are re-picked in `scene.onBeforeRender` for the game camera, so a probe that moves the camera gets the right level of detail on its next render. The wind follows game time, so it freezes while paused; unpause to see it move.

- Since P3 a switch also re-bakes the sky into a PMREM (≈ 2–6 ms) and refits the fog colours (≈ 1 ms). `renderer.info.memory.textures` stays flat across switches.
- A course switch rebuilds the whole track (the lane and bed maps take ≈ 170 ms since P2, up from ≈ 95 ms). A `tide.snap` taken in the same tick as the switch can still show the previous camera, so wait one frame first.
- The canvas PNG shows no DOM. The picker is only visible in a composite screenshot.
- The player still beaches on the right bank of Sunny Shoals if nothing steers after GO (see race-start). Racing frames of a beached boat show only the shallow lane edge.
- With two courses, every ↑/↓/W/S press flips the course. Auto-repeat keydowns (`e.repeat`) are ignored since 2026-12-01: three repeat events after a tap left `Glacier Fjord` selected, and Enter raced `fjord`. This is the likely cause of an earlier one-off wrong-course start. Still check `game.course.id` right after Enter.
- GPU geometry count grows with each race (from about 39 to 600+), because `Boat.dispose` only removes boats from the scene. That predates the courses work, and course switches themselves stay flat.
