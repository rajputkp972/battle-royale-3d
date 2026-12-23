# `core/` — Engine bootstrap and global systems

| File | Responsibility |
| --- | --- |
| `Game.ts` | Top-level bootstrap. Creates the Babylon.js `Engine` and `Scene`, starts the render loop, and wires up the world. |
| `SceneManager.ts` | Owns the active `Scene` and will host scene-level systems (streaming, replication, match state). |
| `AssetManager.ts` | Thin wrapper around Babylon's `AssetsManager` for loading and caching textures, meshes, and audio. |
| `GameConfig.ts` | Central, tweakable configuration (canvas id, engine options, scene clear color). |
