# Menus and captain select

The title screen leads to a captain select screen. It shows eight captain cards, a rotating boat preview, and a detail panel with name, species, four stat bars, and the Q ability with its cooldown.

## Sub-features

- `menu-title`: the title screen with the `Start` button and controls help. The camera orbits the course.
- `menu-select-browse`: ←/→ or A/D, or clicking a card, changes the selection. `.char-card.sel` moves, `#cd-name` updates, and the 3D preview swaps boats.
- `menu-select-detail`: `#cd-stats` shows 4 rows of 5 pips matching the README table. `#cd-ability` shows the icon, name, description, and cooldown.
- `menu-course`: ↑/↓ or W/S and the ◀ ▶ buttons switch the course. See [courses](./courses.md).
- `menu-back`: the `Back` button or Esc returns to the title.

## How to get to it (user POV)

- Load the page, then click `Start` or press Enter/Space.
- On select: arrows/A/D, click a card, `Back`, Esc.

## Driving it with Claude in Chrome + tide driver

Preconditions:

- Baseline (title screen).

- **Enter select.** Click `Start` (`find "Start button"` → `left_click` ref). `gameState` is `select` and `selectedCaptain` is `Captain Brine`.
- **Browse.** Run `await tide.tap('ArrowLeft')`. Selection wraps to the last captain (`Duchess Finn`). Then click the `Rusty` card (`find "Rusty captain card"`). `selectedCaptain` is `Rusty`.
- **Detail.** Read `document.querySelectorAll('#cd-stats .stat')`. There are 4 rows, and the count of `.pip.on` per row matches the README (Rusty is 5/1/2/4).
- **Back.** Click `Back`. `gameState` is `title`.
- **Proof.** Snap the select screen (the PNG shows the 3D boat preview). Take a composite screenshot for the cards and panel.

## Gotchas

- The canvas PNG shows only the 3D preview. Cards and stats are DOM, so use a composite screenshot.
- The selection persists across races within a page load, but not across reloads.
- Not yet driven end to end. Only Enter and → were exercised (inside the race-start proof on 2026-12-01).
