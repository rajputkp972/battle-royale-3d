# Project memory

## Product intent & audience

- Third-person battle royale game: Babylon.js + TypeScript + Vite, browser-based.
- Targets budget Android phones (Realme C21Y class) and PC; FPS on low-end mobile matters.
- User does not code; explanations must be simple (Hinglish when requested), code changes cautious and incremental.

## Brand personality & voice

- Not yet established (gameplay-foundation stage); user communicates in Hinglish and wants plain-language technical explanations.

## Visual design & UX direction

- No menus/UI/login yet; gameplay-only focus.
- Camera: third-person boom with ray-based obstruction (currently only 3 rays, 0.25 m spread — insufficient for thick walls/boulders).

## Decisions, constraints & rationale

- Stack: Vite + Vanilla TypeScript, `@babylonjs/core` only; no React/Vue; no rewrites without approval.
- No paid services/assets; `npm run build` must pass (Vercel deploys).
- LOW/MEDIUM/HIGH graphics tiers must keep ALL gameplay objects and collisions identical (never remove trees/rocks/buildings/cover for FPS).
- Collision architecture (intentional, keep): ray-based via `scene.pickWithRay` in `src/player/Movement.ts` and `src/player/Camera.ts`; no `checkCollisions`/`moveWithCollisions`. Terrain is not pickable — `TerrainSystem.getHeightAt` reads drawn triangles. Tree trunks use invisible merged collider "treeTrunkColliders" (TreeSystem.ts). Props in `src/world/EnvironmentProps.ts`, buildings/GLB houses & towers in `src/world/buildings/BuildingSystem.ts`. Decided NOT to switch to Babylon ellipsoid collision (would require rewriting movement/grounding/camera; too risky) — keep ray system, targeted fixes only.
- Walkable step limit: ≤0.6 m (stairs/kerbs); window vaulting via jump intended.
- Verified root causes of "stuck in solids" bug:
  - `Movement.rayBlocked` skips hits with `|normal.y| > 0.65` BEFORE `isLowStep` check → player passes into sloped boulder/rock faces (main cause).
  - `isLowStep` top-check (ray from feet +1.1 m) hits GLB ceilings/upper stairs first → GLB house/tower stairs blocked, only jumpable.
  - Window sill 1.05 m with 0.85 m interior gap exceeds 0.6 m step limit → stuck in frames mid-jump.
  - Props/GLB meshes are pickable (suspected isPickable/instancing cause ruled out).
  - Unstuck fallback (`updateStuckState`) too strict (needs 6/8 rays blocked) — fails inside large boulders/crates.
- Agreed fix plan (not yet implemented): fix normal-check ordering + isLowStep ceiling confusion in Movement.ts; add airborne window-vault handling; strengthen unstuck (loosen to ~4 blocked + timeout → last safe position, also on jump); expand camera boom rays to 5–6 with wider spread and shrink-to-min-radius when target is inside geometry. Plan B: invisible step colliders in BuildingSystem if GLB stairs still fail.
- Risks accepted: sandbags (~0.83 m)/crates (1.2–1.4 m) remain jump-only cover; looser unstuck adds small false-teleport risk (guard with safe-position check).

## Open questions & assumptions

- Full battle royale scope (networking, combat, looting, zone) still undefined.
- Mobile touch controls beyond orbit/zoom not designed.
- Exact browser/device matrix beyond "Android mobile + PC" unspecified.
- Whether Movement.ts fixes alone resolve GLB tower stairs, or BuildingSystem plan B is needed — pending implementation/testing.