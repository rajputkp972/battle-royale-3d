# `src/` — Game source code

All TypeScript source for the browser game lives here. `src/main.ts` is the
Vite entry point and does nothing except locate the canvas and start the
`Game` bootstrap.

## Folder layout

| Folder | Purpose |
| --- | --- |
| `core/` | Engine bootstrap, scene management, asset loading, global config. |
| `world/` | Static world contents: terrain, buildings, vegetation, water, weather, and chunk streaming. |
| `player/` | Everything tied to a single player: character, movement, animation, camera, parachute. |
| `weapons/` | Weapon systems: manager, shooting, reload, damage. |
| `vehicles/` | Drivable vehicles (not yet implemented). |
| `gameplay/` | Match-level gameplay: inventory, AI bots, rules. |
| `ui/` | In-game HUD and menus (not yet implemented). |
| `audio/` | Sound playback and mixing (not yet implemented). |
| `physics/` | Physics integration (not yet implemented). |
| `multiplayer/` | Networking and replication (not yet implemented). |
| `optimization/` | Performance passes: LOD, instancing, pooling (not yet implemented). |

Each folder that is not yet implemented contains a `README.md` describing its
intended contents so the structure is ready to grow without placeholder code.
