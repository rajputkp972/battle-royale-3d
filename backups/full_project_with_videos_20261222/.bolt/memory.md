# Project memory

## Product intent & audience

- Third-person battle royale game: Babylon.js + TypeScript + Vite, browser-based.
- Targets budget Android phones (Realme C21Y class) and PC; FPS on low-end mobile matters.
- User does not code; explanations must be simple (Hinglish when requested), code changes cautious and incremental.

## Brand personality & voice

- Not yet established (gameplay-foundation stage); user communicates in Hinglish and expects plain-language explanations.

## Visual design & UX direction

- No menus/UI/login yet; gameplay-only focus.
- Camera: third-person boom with ray-based obstruction (expanded to 5–6 rays with wider spread planned).
- House visual variety: 8 painted-plaster colour palette cycles across houses; interior stairs match house paint; boundary walls painted-plaster look.
- World-space UV mapping standard for boxes (~2 m per tile) to avoid texture smear.
- Bridge: iron/steel look — grey-blue steel girders (span-length bottom girders), truss posts, diagonal cross-braces, top handrail; concrete deck and ramps.
- Bushes: realistic two-tone (deep woody green below, lighter sunlit green above), wider/flatter shape, not dark blobs.
- River banks must read as smooth/continuous, no zigzag edges on curves.

## Decisions, constraints & rationale

- Stack: Vite + Vanilla TypeScript, `@babylonjs/core` only; no React/Vue; no rewrites without approval.
- No paid services/assets; `npm run build` must pass (Vercel deploys).
- LOW/MEDIUM/HIGH graphics tiers must keep ALL gameplay objects and collisions identical — quality only affects shadows/water/filtering/render cost, never cover or object counts. Grass 4000 + bushes 520 fixed at all tiers (top-end HIGH-only effects trimmed for FPS instead).
- Collision architecture (intentional, keep): ray-based via `scene.pickWithRay` in `src/player/Movement.ts` and `src/player/Camera.ts`; no `checkCollisions`/`moveWithCollisions`. Terrain not pickable — `TerrainSystem.getHeightAt` reads drawn triangles. Tree trunks use invisible merged collider "treeTrunkColliders" (TreeSystem.ts); bush colliders follow the same merged invisible-cylinder pattern (one mesh). Props in `src/world/EnvironmentProps.ts`, buildings/GLB houses & towers + field huts in `src/world/buildings/BuildingSystem.ts`. Decided NOT to switch to Babylon ellipsoid collision.
- Walkable step limit ≤0.6 m; window vaulting via jump intended; windows 1.6 m.
- Terrain has flat pads for every building (`src/world/terrain/BuildingPads.ts`) — must stay in sync with BuildingSystem.ts positions/sizes.
- Open-field cover: 4 small enterable huts at (150,150), (-160,145), (145,-160), (-150,-165) with synced pads; grass/bush exclusion around them.
- Airfield is at ≈(-265, -300) — grass/bush exclusion zone corrected there (was wrongly (-380, +380)).
- Bridge in `src/world/RoadSystem.ts` rebuilt as steel (was cream wall-texture railing that looked wooden).
- River bank tops in WaterSystem.ts smoothed by averaging ~3 ground samples (±2.5 m) instead of a single `getHeightAt` sample, to kill zigzag from terrain triangle spikes.
- World.ts: yellow `scaleMarker` debug pillar removed; bunker now enterable via front doorway with lintel; dead `buildingPlasterMat` block removed. Bunker constructor now calls `applyTransforms` directly (previously only via setQuality).
- Prior fixes kept: GLB house filename `colourfull_house.glb`; Movement.ts stuck-in-solids fixes (normal-check ordering, isLowStep, window vault, looser unstuck fallback with safe-position guard); balcony walls per-house pickable meshes; village long walls as 4 m ground-following segments.
- Risks accepted: sandbags/crates jump-only cover; looser unstuck adds small false-teleport risk; sandbag/crate vaulting and GLB tower stairs pending playtest. Plan B for GLB stairs: invisible step colliders in BuildingSystem.

## Open questions & assumptions

- Full battle royale scope (networking, combat, looting, zone) still undefined.
- Mobile touch controls beyond orbit/zoom not designed.
- Exact browser/device matrix beyond "Android mobile + PC" unspecified.
- Unverified in-game by user: steel bridge look, smoothed river banks, new bushes + their collision, fixed grass/bush counts at all tiers, 4 field huts and their pads, enterable bunker, airfield exclusion reposition.
- Whether Movement.ts fixes resolve GLB tower stairs or plan B is needed — pending testing.