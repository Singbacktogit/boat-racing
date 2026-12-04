# Environment upgrade plan

Goal: physically-motivated, stylized environment shading under a 60-30-10 palette (jade 60%, sky blue 30%, pastel yellow 10%). The palette is defined once and feeds course themes, CSS and a LUT grade. Everything stays code-only (no image files, no new npm packages beyond `three`).

## Order and dependencies

| Phase | Depends on | Main files |
|---|---|---|
| P1 Palette + grade | baseline | new `src/palette.js`, new `src/scene/grade.js`, `src/scene/courses.js`, `src/style.css`, `src/scene/world.js`, `src/main.js` |
| P2 Water depth | P1 | `src/scene/track.js` (`_buildLaneMap`), `src/scene/water.js` |
| P3 Sky + light | P2 | `src/scene/world.js`, `src/scene/water.js` |
| P4 Atlas pipeline | P1 | new `src/gfx/atlas.js`, `src/scene/track.js` (banners), `src/ui/*` (icons) |
| P5 Particles | P4 | `src/fx/particles.js`, emit call sites |
| P6 Trees | P4, P3 | `src/scene/track.js` (`_buildDecor`, `_buildScenery`), new `src/scene/foliage.js` |

Phases run one after another, one commit each.

## Measurement protocol (every phase)

- Probe: `/verify-tide-rush`. Sunny Shoals, a fixed captain, the countdown camera (frozen view) and one cruise segment.
- Draw calls: `game.world.renderer.info.render.calls`, the median of 30 frames.
  Since P1, `World.render()` resets `info` itself, so the count covers the whole frame: the shadow pass (about 165 calls on Sunny Shoals) and the two post passes. Before P1 the counter dropped the shadow pass. The P1 baseline on the whole-frame count is 490–500 (the rival line-up moves it by about ±5).
- Frame time: the median and p95 of `performance.now()` deltas over 300 frames in the active visible tab, as 3 runs. Report the spread. When the spread is larger than the change, say so.
- The baseline is the commit before the phase. Fail if the median frame time regresses by more than 25% or draw calls rise by more than 20% without a stated reason.
- Frames: before and after PNGs in `verify-artifacts/env-pN/` (the folder is gitignored).

## P1 Palette and grade
- [x] `src/palette.js`: tokens `jade`, `sky`, `sand` (pastel yellow) as ramps, plus `ink`/`foam` neutrals, plus a `ROLE` map. `applyCssTokens()` writes `--jade-500`-style variables on `:root`.
- [x] Course themes take their colours from tokens. Glacier Fjord keeps its icy identity while staying inside the palette.
- [x] CSS repainted from `var(--…)` only. Pastel yellow is used for fills and accents with dark text, and the contrast is checked.
- [x] `grade.js`: a 32³ LUT generated in code per course from a small grade spec, applied after ACES tonemapping (EffectComposer: RenderPass, then OutputPass, then LUTPass, with MSAA kept via the render target's samples).
- [x] Live: title, select, HUD and both courses checked. The colour share is measured on frames (the jade/sky/sand pixel share).

## P2 Water depth
- [x] A new `bedTex` baked next to `laneTex`: R = depth (bathymetry from the lane SDF, rocks and shore), G = ambient occlusion (rocks, arch, lighthouse, banks), B = bed type (sand or rock).
- [x] The water shader uses per-channel Beer–Lambert absorption over a lit bed colour. The `uDeep`/`uLane`/`uShallow` mixes are deleted. Translucent shallows, edge fade at the shore, and caustics scaled by depth.
- [x] The CPU `waveHeight` parity is unchanged.

## P3 Sky and light
- [x] A Preetham `Sky` with palette tint replaces the gradient dome. The clouds stay.
- [x] PMREM from the sky drives `scene.environment` and the water's Fresnel reflection (this replaces `uSky`).
- [x] Exponential height fog coloured by the sky in the view direction, on the water, the banks and the scenery.

## P4 Atlas pipeline
- [x] `buildAtlas(entries, { padding })`: shelf packing, edge-extruded padding, a JSON frame map `{ name: { x, y, w, h, u0, v0, u1, v1 } }`, and an optional flipbook (`name_0..n`). The atlas is drawn with canvas at load time. Built as `src/gfx/atlas.js`: entries register through `defineSprite`/`defineFlipbook`, and a later `buildAtlas()` appends pages for late entries.
- [x] Banners and UI icons move onto the atlas. Repeating textures stay separate. The start-line checker stays separate because it needs `NearestFilter`. Ability icons stay emoji because they sit inline in text (toasts, captain select).
- [x] Measured against `5362429` with the buffer pinned to 1280x1282. Frame time shows no regression: P4 runs at 1.43–1.63 ms/frame against 1.53–2.25 on main, and the spread is wider than any change. Draw calls are unchanged within the rival line-up spread, because each atlas frame keeps its own material. GPU textures fall from 15 to 13. Texture memory rises by about 4.5 MB, because one 1024² page also holds the item icons and the P5 flipbooks. The atlas builds in 63–142 ms at load.

## P5 Particles
- [x] Flipbooks for spray, splash, foam and sparkle. A per-particle frame attribute is sampled from the atlas inside the single `Points` draw. Built in `src/fx/particles.js`: one `aParams` attribute (size, alpha, frame, rotation) indexes a `uRects` uniform array of 31 frame rects on atlas page 0. `PRESETS` names each look (flipbook, size, life, gravity, spin, palette colour, burst spread) and `emit(name, …)` / `burst(name, …)` replace the old 10-argument emit. The plain soft dot is a 1-frame `dot` flipbook, and smoke and ink use a new `puff` flipbook.
- [x] Measured against `616c4d7` with the buffer and point scale pinned: the particle draw stays 1 call, the whole frame is unchanged within spread (1.33–1.39 ms before, 1.31–1.45 after), the isolated particle pass falls from 0.56–0.58 to 0.49–0.50 ms, and `particles.update` costs 11–15% more per particle (0.076 to 0.084 ms at 6000). Numbers are in `verify-artifacts/env-p5/results.json`.

## P6 Trees
- [x] Detailed near trees (palms, pines) with alpha-tested leaf cards and vertex wind bending. Built in `src/scene/foliage.js`: a species table (palm, broadleaf, which doubles as the bush, pine and snowy pine), each with a near-mesh builder (bark tube plus leaf cards on atlas sprites), wind (amp, freq, stiffness, flutter) and impostor settings. Cards are alpha-tested Lambert with alpha-to-coverage, crown-shaped normals, wrap lighting and a back-lit translucency term. One shared `WIND` uniform object bends every tree by height and flutters the cards; the shadow depth material bends the same way. Course themes set the mix and density (`theme.foliage`); `_buildDecor` and `_buildScenery` hand placement to foliage.js on its own seeded sequence, so rocks, hills and the bed are unchanged.
- [x] Impostors baked to the atlas at load, used beyond about 100 units. Each species is rendered from 8 azimuths into albedo and object-space normal frames (2x supersampled) on one late atlas page (1024x2048), in 245-325 ms at load. An impostor is a quad turned about the tree's up axis that blends the two nearest views and is relit with the baked normals by the near mesh's lighting, so the colour drifts across the switch only with the fog. The far hills and the course-facing sides of the peaks now carry 3400-5700 trees.
- [x] Instancing kept, with LOD swaps that don't pop visibly. Between 90 and 110 m both levels draw with complementary screen-space dither. The impostor mesh holds every tree and collapses those nearer than 90 m on the GPU; the near mesh holds those within 120 m, re-picked on the CPU when the camera moves 5 m. One draw per species per level plus one shadow draw; only near trees within 75 m cast shadows (the crowns' shadow-map fill cost 0.2 ms on Glacier Fjord).
- [x] Measured against `b597812` with the buffer pinned: draw calls are flat (404-412 before, 405-410 after on Sunny Shoals). The frozen countdown costs 7-9% more on Sunny Shoals (1.33-1.39 to 1.44-1.49 ms) and 12% more on Glacier Fjord (1.34-1.39 to 1.51-1.55 ms). The view with the most foliage on screen costs 31-43% more (0.80-0.84 to 1.05-1.20 ms), for 30-60x as many trees (119 and 177 before, 7459 and 10850 after); the near crowns are fill-bound there. The jade share of the countdown frame rises from 5.7 to 10.0% (Sunny Shoals) and 0.2 to 2.6% (Glacier Fjord). Numbers are in `verify-artifacts/env-p6/results.json`.

The game canvas is composited with its alpha, and alpha-to-coverage leaves alpha < 1 in edge samples, so the LUT pass now writes alpha 1. The atlas now packs late builds onto the fewest pages first (a material samples one page).
