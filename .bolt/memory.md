# Project memory

## Product intent & audience

- Third-person battle royale game: Babylon.js + TypeScript + Vite, browser-based.
- Targets budget Android phones (Realme C21Y class) and PC; FPS on low-end mobile matters.
- User does not code; explanations must be simple (Hinglish when requested), code changes cautious and incremental.

## Brand personality & voice

- Not yet established (gameplay-foundation stage); user communicates in Hinglish and wants plain-language technical explanations.

## Visual design & UX direction

- No menus/UI/login yet; gameplay-only focus.
- Camera: third-person boom with ray-based obstruction (expanded to 5–6 rays with wider spread planned).
- House visual variety: 8 painted-plaster colour palette (cream, sky blue, sage, terracotta, rose, grey-blue, etc.) cycles across houses; interior stairs match house paint (not wood); boundary walls use painted-plaster look, not brick-cement.
- World-space UV mapping standard for boxes (~2 m per tile) to avoid texture smear on stretched walls.

## Decisions, constraints & rationale

- Stack: Vite + Vanilla TypeScript, `@babylonjs/core` only; no React/Vue; no rewrites without approval.
- No paid services/assets; `npm run build` must pass (Vercel deploys).
- LOW/MEDIUM/HIGH graphics tiers must keep ALL gameplay objects and collisions identical (never remove trees/rocks/buildings/cover for FPS).
- Collision architecture (intentional, keep): ray-based via `scene.pickWithRay` in `src/player/Movement.ts` and `src/player/Camera.ts`; no `checkCollisions`/`moveWithCollisions`. Terrain is not pickable — `TerrainSystem.getHeightAt` reads drawn triangles. Tree trunks use invisible merged collider "treeTrunkColliders" (TreeSystem.ts). Props in `src/world/EnvironmentProps.ts`, buildings/GLB houses & towers in `src/world/buildings/BuildingSystem.ts`. Decided NOT to switch to Babylon ellipsoid collision — keep ray system, targeted fixes only.
- Walkable step limit: ≤0.6 m (stairs/kerbs); window vaulting via jump intended.
- Terrain has flat pads for every building (`src/world/terrain/BuildingPads.ts`) — BuildingSystem.ts and BuildingPads.ts must stay in sync when positions/sizes change.
- Fixed GLB house loading: filename typo corrected to `colourfull_house.glb` (6 houses previously silently failed to load).
- Fixed "stuck in solids" root causes in Movement.ts: normal-check ordering (was skipping sloped boulder faces before isLowStep), isLowStep ceiling confusion, airborne window-vault handling, loosened unstuck fallback (~4 blocked rays + timeout → last safe position, also on jump). Unverified until playtest.
- BuildingSystem fixes applied: balcony walls now part of per-house wall mesh (pickable/colliding); windows enlarged 1.25 → 1.6 m for vaulting; village long walls rebuilt as 4 m ground-following segments (each segment samples terrain height) instead of single `getHeightAt(405,0)` wall.
- Risks accepted: sandbags (~0.83 m)/crates (1.2–1.4 m) remain jump-only cover; looser unstuck adds small false-teleport risk (guard with safe-position check).
- Plan B if GLB stairs still fail: invisible step colliders in BuildingSystem.

## Open questions & assumptions

- Full battle royale scope (networking, combat, looting, zone) still undefined.
- Mobile touch controls beyond orbit/zoom not designed.
- Exact browser/device matrix beyond "Android mobile + PC" unspecified.
- Whether Movement.ts fixes resolve GLB tower stairs or BuildingSystem plan B is needed — pending testing.
- Visual results of new house colours, window vaulting, and segmented walls not yet verified in-game by user.