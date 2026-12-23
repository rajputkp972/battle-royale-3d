/**
 * Flat building pads.
 *
 * Every building sits on a perfectly flat rectangle of ground, so houses no longer float on
 * slopes, sink into hills, or show soil through their floors. Outside the rectangle the ground
 * blends smoothly back into the natural terrain over `margin` metres.
 *
 * KEEP IN SYNC with the building positions in BuildingSystem.ts. If a building is moved,
 * move its pad here too.
 */
export interface BuildingPad {
  /** Pad centre (world metres). */
  x: number
  z: number
  /** Half size along the building's own X and Z axes (metres), including porch / steps. */
  hx: number
  hz: number
  /** Building rotation around Y (same value used when placing the building). */
  rot: number
  /** Width of the smooth blend zone around the pad (metres). */
  margin: number
  /** Optional: sample the pad height at this point instead of the pad centre. */
  refX?: number
  refZ?: number
}

function pad(
  x: number,
  z: number,
  hx: number,
  hz: number,
  rot = 0,
  margin = 9,
  refX?: number,
  refZ?: number,
): BuildingPad {
  const p: BuildingPad = { x, z, hx, hz, rot, margin }
  if (refX !== undefined) p.refX = refX
  if (refZ !== undefined) p.refZ = refZ
  return p
}

type GlbKind = 'factory' | 'house' | 'manjil' | 'colourful' | 'village' | 'tower'

/** Half footprint of each GLB model (model size / 2 + 2 m for yard and steps). */
const GLB_HALF: Record<GlbKind, readonly [number, number]> = {
  factory: [27.2, 12.5],
  house: [10.4, 7.9],
  manjil: [8.6, 7.8],
  colourful: [8.0, 7.1],
  village: [13.1, 12.6],
  tower: [6.0, 5.6],
}

const glb = (kind: GlbKind, x: number, z: number, rot: number): BuildingPad => {
  const [hx, hz] = GLB_HALF[kind]
  return pad(x, z, hx, hz, rot)
}

/** Code-built enterable house: half size from the house width/depth plus porch and rear steps. */
const house = (x: number, z: number, w: number, d: number, rot: number): BuildingPad =>
  pad(x, z, w * 0.5 + 1.8, d * 0.5 + 2.4, rot)

export const BUILDING_PADS: readonly BuildingPad[] = [
  // ---- GLB buildings (positions match BuildingSystem.loadGlbBuildings) ----
  glb('factory', 34, -72, 0),

  glb('tower', 32, 32, -0.78),
  glb('tower', -32, -32, 2.35),
  glb('tower', -24, -76, 0.8),
  glb('tower', 362, -42, 0.4),
  glb('tower', 58, 362, -1.57),
  glb('tower', -228, -286, 1.2),

  glb('colourful', -48, -64, 1.57),
  glb('colourful', 56, 24, -1.57),
  glb('colourful', 358, -18, 1.57),
  glb('colourful', 424, -58, 0),
  glb('colourful', -54, 352, 1.57),
  glb('colourful', -265, -256, 0.25),

  glb('manjil', 74, -68, -1.57),
  glb('manjil', 56, -18, -1.57),
  glb('manjil', 454, -18, -1.57),
  glb('manjil', 396, 64, 3.14),
  glb('manjil', 32, 352, -1.57),
  glb('manjil', -302, -262, 0.25),

  glb('village', 352, 22, 1.57),
  glb('village', 456, 24, -1.57),
  glb('village', 438, 68, 3.14),
  glb('village', 185, -26, 0),
  glb('village', -185, -26, 0),
  glb('village', -26, 215, 1.57),

  glb('house', -56, 22, 1.57),
  glb('house', 24, 58, 3.14),
  glb('house', 404, 84, 3.14),
  glb('house', -22, 348, 0),
  glb('house', 205, 24, 3.14),
  glb('house', -195, 24, 3.14),

  // ---- East village: code-built houses ----
  house(375, -28, 11, 8.5, 0.05),
  house(405, -24, 9.5, 8, -0.1),
  house(432, -30, 12, 9, 0.0),
  house(378, 34, 10, 8, 0.08),
  house(408, 38, 12, 9, -0.05),
  house(438, 32, 9.5, 7.5, 0.12),
  house(422, 65, 11, 8.5, 1.55),
  house(386, -62, 10, 8, 1.5),

  // East village: flat centre yard (crates). The long boundary walls are rebuilt to follow
  // the ground in the BuildingSystem step, so they need no pad of their own.
  pad(405, 1, 24, 20, 0, 9, 405, 0),

  // ---- South supply port: two big houses and the container yard on one flat area ----
  pad(1, 388, 55, 22, 0, 12),

  // ---- Open-field cover huts (must match buildFieldHuts in BuildingSystem.ts
  // and HUT_ZONES in GrassSystem.ts) ----
  house(150, 150, 6.5, 5.5, 0.3),
  house(-160, 145, 6.5, 5.5, -0.5),
  house(145, -160, 6.5, 5.5, 1.1),
  house(-150, -165, 6.5, 5.5, 2.2),

  // ---- North-west airfield houses (ground is already flat there) ----
  house(-285, -284, 15, 11, -0.245),
  house(-245, -274, 15, 11, -0.245),
]
