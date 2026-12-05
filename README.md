# Tide Rush

A three.js boat battle racer with kart-racer mechanics: item boxes, offensive and defensive items, drift mini-turbos, and 8 captains, each with their own stats and ability. All art and sound is generated in code; there are no external assets.

## Run
```
npm install
npm run dev      # then open http://localhost:5173
npm run build    # production build in dist/
```

## Play online
Every push to `main` builds the game and deploys it to GitHub Pages through `.github/workflows/deploy.yml`. The game is served at https://singbacktogit.github.io/boat-racing/.

One-time setup: in the repository's Settings → Pages, set Source to "GitHub Actions".

## Controls
| Key | Action |
|---|---|
| W / ↑ | Throttle |
| S / ↓ | Brake / reverse (hold while firing to shoot a torpedo backwards) |
| A D / ← → | Steer |
| Space | Drift (hold while turning: blue spark = small boost, orange spark = big boost) |
| E / Shift | Use item |
| Q | Character ability |
| C | Look back |
| Esc / P | Pause |

Press W during the last second of the countdown for a rocket start.

## Courses
Pick the course on the captain select screen with ↑ / ↓ (or W / S) or the ◀ ▶ buttons. The choice holds for every race until you change it.

| Course | Look | Layout |
|---|---|---|
| Sunny Shoals | Tropical lagoon, palm beaches, lighthouse | Sweeping bends and one big jump, ~1.9 km |
| Glacier Fjord | Icy fjord, snowy peaks, pines, ice floes, ice arch | Long straight, tight S-bends and a hairpin, ~2.1 km |

## Captains (Speed / Accel / Handling / Weight)
| Captain | Stats | Ability (Q) |
|---|---|---|
| Captain Brine (walrus) | 4/2/2/5 | Ram Hull: bumped boats spin out for 3s |
| Coral (mermaid) | 3/4/4/2 | Reef Heal: cleanses debuffs, then 2.5s immunity |
| Splash (otter) | 3/5/3/2 | Quick Paddle: instant dash, 8s cooldown |
| Rusty (robot tug) | 5/1/2/4 | Overdrive: +25% top speed for 4s, then 2s cooldown |
| Pearl (penguin) | 2/4/5/1 | Ice Slide: 3x mini-turbo charge and sharper drifts |
| Kraken Kid (octopus) | 3/3/3/3 | Ink Cloud: drops ink that blinds followers |
| Gale (seagull) | 4/3/4/1 | Tailwind: hop over hazards and +15% speed for 5s |
| Duchess Finn (shark) | 4/3/3/4 | Treasure Sense: next roll uses last-place odds |

## Items
Turbo Kelp (x1/x3), Bubble Shield, Squid Ink, Torpedo, Homing Eel, Floating Mine, Whirlpool, Tidal Wave, Anchor Drop, Golden Propeller. The roulette is weighted by position, so boats at the back get the strongest items.

Dev-mode cheats (`npm run dev` only): keys `1`-`0` and `-` give you each item, and `` ` `` resets your ability cooldown.

## Code map
- `src/main.js`: game state machine, loop, camera, boat collisions
- `src/scene/`: renderer, sky and lighting (`world.js`), lane-aware water shader (`water.js`), course registry with layouts and themes (`courses.js`), course geometry, banks, scenery and the lane map (`track.js`)
- `src/boat/`: procedural boat models, arcade physics, keyboard input
- `src/ai/aiDriver.js`: AI racers (line following, drifting, rubber-banding, item and ability use)
- `src/items/`: item boxes, roulette and item effects
- `src/race/raceManager.js`: laps, positions, finish
- `src/ui/`: HUD, minimap and menus
- `src/fx/particles.js`, `src/audio/sfx.js`: particles and WebAudio sound
- `src/characters.js`, `src/config.js`: data and tuning
