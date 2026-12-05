# Items and abilities

Driving through an item box spins a roulette in the item slot, weighted so boats at the back get stronger items. The player fires the item with E or Shift (holding S fires backwards). Each captain also has a Q ability with a cooldown ring.

## Sub-features

- `item-pickup`: hitting a box starts the roulette (`player.rolling` is true for about 1.5 s), then `player.item` is set and `#item-name` shows its name.
- `item-use`: E consumes the item. Effects include Turbo Kelp boost, Bubble Shield, torpedo/eel projectiles, mine/whirlpool hazards, and the Ink/Tidal/Anchor/Gold toasts.
- `item-backfire`: holding S + E fires a torpedo backwards.
- `ability-use`: Q triggers the captain's ability. `#ability-name` changes from `<Name> READY` to `<Name> <n>s`, and `abilityCd` is the ability's cooldown.
- `dev-cheats`: in dev mode only, `1`–`0` and `-` give items and `` ` `` resets the cooldown.

## How to get to it (user POV)

- Drive into the floating item boxes on the course.
- Press `E` or `Shift` to use an item, and `Q` for the ability.
- Dev build: number keys for a specific item.

## Driving it with Claude in Chrome + tide driver

Preconditions:

- A race is in state `race` (after GO). The instance is the dev server (doctor `devMode: true`) for the cheat path.

- **Get an item (cheat path).** Press 1. Run `await tide.tap('Digit1')`. `player.item` is `kelp` and `hud.item` is `Turbo Kelp`.
- **Icon.** The slot draws the item as an atlas sprite (`cssSprite('item_<id>')`), not an emoji. After a cheat key, `#item-icon`'s `style.backgroundImage` is a `blob:` URL (the atlas page); after the item is used it is `none`. Prove the look with `computer zoom` on the slot (bottom left) and `save_to_disk`. All 12 icons: tap `Digit1`…`Digit0`, `Minus`, `Equal` one at a time, unpaused (cheats are ignored while paused), and zoom after each.
- **Use it.** Press E. Run `await tide.tap('KeyE')`. `player.item` is null and `player.boost` is about 1.0.
- **Ability.** Press Q. Run `await tide.tap('KeyQ')`. For Splash: `abilityCd` is about 7.9 and `hud.ability` is `Quick Paddle 8s`.
- **Reset cooldown.** Press `` ` ``. Run `await tide.tap('Backquote')`. `abilityCd` is 0.
- **Real pickup path.** Steer through a box row (hold W and steer to stay on course). Wait for `s.player.rolling`, then for `s.player.item`. Snap before and after.
- **Proof.** Snap before and after each use. For projectiles and hazards, also take a composite screenshot right after firing.

## Gotchas

- The cheat path skips the roulette and the pickup. A change to boxes or the roulette weighting must be proven through the **real pickup path**, not the cheats.
- E is ignored while the roulette is spinning (`rolling: true`).
- Some abilities are blocked while spun out (all except Coral's heal).
- `hud.item` in `tide.state()` is the item's name only. The icon is a CSS background, so only a screenshot shows it. `game.atlas.json()` lists the frames, and `?atlas` on the URL (dev) overlays the atlas pages.
- Proven on 2026-12-01 (cheat path only): kelp → E boost 1.02, Q cooldown 7.83, `` ` `` reset to 0. The real pickup path has not been driven yet. 2026-12-03: all 11 slot icons checked from the atlas via the cheat keys (env-p4).
