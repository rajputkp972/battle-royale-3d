# Project memory

## Product intent & audience

- Browser-based 3D game; current build is the foundation for a future 3D Battle Royale.
- Must run on desktop and Android mobile browsers.
- No UI, menus, login, or backend services — gameplay foundation only.

## Brand personality & voice

- Clean, simple, modular, and easy to extend.
- Avoid unnecessary complexity; keep starting point minimal for future growth.

## Visual design & UX direction

- Full-window HTML canvas; no scroll, no zoom, viewport-fit aware for mobile.
- Scene primitives: ArcRotateCamera with zoom limits, HemisphericLight, ground plane, one test box.
- Drag to orbit, scroll/pinch to zoom.
- Responsive to window resizing.

## Decisions, constraints & rationale

- Stack: Vite + Vanilla TypeScript only — explicitly no React/Vue or other frontend frameworks.
- 3D engine: `@babylonjs/core` only.
- Project structure:
  - `src/main.ts` — engine init, scene creation, render loop, resize handling.
  - `src/scene/GameScene.ts` — world objects (camera, light, ground, test box); future gameplay objects go here.
  - `index.html` + `src/style.css` — full-screen canvas with mobile-friendly settings.
- `vite-env.d.ts` must be preserved (Vite relies on it for type defs).
- Build chunk-size warning is expected for Babylon.js and does not affect runtime.
- No paid services or external paid assets.

## Open questions & assumptions

- Future gameplay scope (player movement, terrain, networking, combat) not yet defined.
- Mobile input controls beyond orbit/zoom not yet designed.
- Target browsers/devices beyond "Android mobile browsers" not specified.