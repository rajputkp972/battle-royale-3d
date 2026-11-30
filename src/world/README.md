# `world/` — Static world contents

Builds the non-player parts of the map.

## Folders (planned)

- `terrain/` — heightmaps, terrain meshes, ground materials.
- `buildings/` — structures and props placed on the map.
- `vegetation/` — trees, grass, foliage.
- `water/` — rivers, lakes, ocean shaders.
- `weather/` — sky, clouds, fog, rain.
- `streaming/` — chunk-based world streaming for large maps.

## Current

`World.ts` constructs the placeholder scene: hemispheric light, a 40×40 ground
plane, and a single test box. World content will replace the placeholders as
art and terrain systems are added.
