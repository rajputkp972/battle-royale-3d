import {
  Color3,
  Mesh,
  MeshBuilder,
  Matrix,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { BUILDING_PADS } from '../terrain/BuildingPads'
import { TERRAIN_SIZE } from '../terrain/TerrainSystem'

/**
 * Fixed instance counts — identical on LOW/MEDIUM/HIGH so cover and world detail never
 * change with the graphics preset (render cost is reduced elsewhere, not by thinning).
 */
const GRASS_COUNT = 4000
const BUSH_COUNT = 520

/** Maximum precomputed candidates. */
const MAX_GRASS = GRASS_COUNT
const MAX_BUSH = BUSH_COUNT

/** Elevation bounds for vegetation placement. */
const MIN_ELEVATION = 2.2
const MAX_ELEVATION = 20
const MAX_SLOPE = 0.38

/** Exclusion zone radii / bounds. */
const HQ_RADIUS = 78
const AIRFIELD_RADIUS = 120
const COAST_RADIUS = 510

/** Open-field cover huts (same list as BuildingSystem.buildFieldHuts / BuildingPads). */
const HUT_ZONES: ReadonlyArray<{ x: number; z: number }> = [
  { x: 150, z: 150 },
  { x: -160, z: 145 },
  { x: 145, z: -160 },
  { x: -150, z: -165 },
]

/** A single precomputed vegetation transform. */
interface VegetationTransform {
  x: number
  y: number
  z: number
  rotY: number
  scale: number
}

/**
 * Deterministic seeded PRNG (mulberry32) so vegetation placement is
 * identical across reloads and devices.
 */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Grass and vegetation system using Babylon.js Thin Instances.
 *
 * Two low-poly procedural base meshes (grass tuft + bush) are
 * instanced thousands of times via `thinInstanceSetBuffer` so the
 * entire vegetation layer renders in only 2 draw calls. Placement is
 * deterministic and filtered by terrain height, slope, and exclusion
 * zones so tufts and bushes only appear on grassy inland ground.
 */
export class GrassSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly grassMesh: Mesh
  private readonly bushMesh: Mesh

  private readonly grassTransforms: VegetationTransform[] = []
  private readonly bushTransforms: VegetationTransform[] = []

  constructor(
    scene: Scene,
    getHeightAt: (x: number, z: number) => number,
  ) {
    this.scene = scene
    this.getHeightAt = getHeightAt
    this.grassMesh = this.createGrassTuftMesh()
    this.bushMesh = this.createBushMesh()
    this.precomputeTransforms()
    this.applyTransforms(this.grassMesh, this.grassTransforms)
    this.applyTransforms(this.bushMesh, this.bushTransforms)
  }

  /**
   * Bush and grass counts are the same on every quality preset, so cover never
   * changes — quality only affects shadows, water and texture filtering elsewhere.
   */
  setQuality(_quality: GraphicsQuality): void {}

  /** Releases GPU resources. */
  dispose(): void {
    this.grassMesh.material?.dispose()
    this.bushMesh.material?.dispose()
    this.grassMesh.dispose()
    this.bushMesh.dispose()
  }

  // --- Base mesh creation ----------------------------------------

  /**
   * Grass tuft: 3 intersecting angled low-poly blade planes.
   * Built from a custom vertex buffer for minimal triangle count.
   */
  private createGrassTuftMesh(): Mesh {
    const mesh = new Mesh('grassTuft', this.scene)

    const positions: number[] = []
    const indices: number[] = []

    // 3 intersecting tapered blades (wider base, pointed natural tip, gentle lean)
    const bladeHeight = 0.68
    const baseHalfW = 0.14
    const tipHalfW = 0.025
    for (let b = 0; b < 3; b++) {
      const angle = (b * Math.PI) / 3
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const tilt = (b === 1 ? -0.16 : 0.18)

      const baseIdx = positions.length / 3
      const corners = [
        [-baseHalfW, 0, 0],
        [baseHalfW, 0, 0],
        [tipHalfW + tilt, bladeHeight, 0],
        [-tipHalfW + tilt, bladeHeight, 0],
      ]
      for (const c of corners) {
        positions.push(c[0] * cos - c[2] * sin, c[1], c[0] * sin + c[2] * cos)
      }
      indices.push(
        baseIdx, baseIdx + 1, baseIdx + 2,
        baseIdx, baseIdx + 2, baseIdx + 3,
      )
    }

    // Upward normals give uniform, sunlit grass blades without dark back-faces
    const normals: number[] = []
    for (let i = 0; i < positions.length; i += 3) {
      normals.push(0, 1, 0)
    }

    mesh.setVerticesData('position', positions, false)
    mesh.setVerticesData('normal', normals, false)
    mesh.setIndices(indices)

    const material = new StandardMaterial('grassMat', this.scene)
    material.diffuseColor = new Color3(0.38, 0.52, 0.2)
    material.emissiveColor = new Color3(0.08, 0.12, 0.04)
    material.specularColor = Color3.Black()
    material.backFaceCulling = false // blades visible from both sides
    material.twoSidedLighting = false
    material.freeze()
    mesh.material = material
    mesh.isPickable = false
    mesh.receiveShadows = false
    mesh.alwaysSelectAsActiveMesh = false

    return mesh
  }

  /**
   * Realistic shrub: a flatter, wider cluster of low-poly icospheres with per-sphere
   * vertex colours — darker woody green low down, lighter sunlit tips — so it reads
   * as foliage instead of a dark blob.
   */
  private createBushMesh(): Mesh {
    const mesh = new Mesh('bush', this.scene)

    const positions: number[] = []
    const colors: number[] = []
    const indices: number[] = []

    // Flat, wide, sunlit shrub cluster: warm mossy base transitioning to bright leafy crown
    // (avoids dark/black ball silhouettes on mobile screens).
    const offsets: Array<{
      x: number
      y: number
      z: number
      r: number
      sy: number
      c: [number, number, number]
    }> = [
      { x: 0, y: 0.24, z: 0, r: 0.62, sy: 0.62, c: [0.22, 0.38, 0.14] },
      { x: 0.56, y: 0.28, z: 0.18, r: 0.48, sy: 0.68, c: [0.34, 0.54, 0.19] },
      { x: -0.48, y: 0.3, z: 0.28, r: 0.5, sy: 0.66, c: [0.3, 0.49, 0.17] },
      { x: 0.12, y: 0.36, z: -0.46, r: 0.46, sy: 0.72, c: [0.38, 0.58, 0.21] },
      { x: -0.08, y: 0.46, z: 0.06, r: 0.44, sy: 0.7, c: [0.46, 0.68, 0.24] },
    ]

    for (const o of offsets) {
      this.appendIcosphere(positions, colors, indices, o.x, o.y, o.z, o.r, o.sy, 0, o.c)
    }

    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)

    mesh.setVerticesData('position', positions, false)
    mesh.setVerticesData('normal', normals, false)
    mesh.setVerticesData('color', colors, false)
    mesh.setIndices(indices)

    const material = new StandardMaterial('bushMat', this.scene)
    material.diffuseColor = new Color3(1, 1, 1) // vertex colours carry the tint
    material.emissiveColor = new Color3(0.09, 0.14, 0.05) // keeps shaded sides lush green, never black
    material.specularColor = Color3.Black()
    material.backFaceCulling = true
    material.freeze()
    mesh.material = material
    mesh.isPickable = false
    mesh.receiveShadows = false
    mesh.alwaysSelectAsActiveMesh = false

    return mesh
  }

  /** Appends a low-subdivision flattened icosphere's vertices/indices (+ flat colour) to the arrays. */
  private appendIcosphere(
    positions: number[],
    colors: number[],
    indices: number[],
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    scaleY: number,
    subdivisions: number,
    tint: [number, number, number],
  ): void {
    const sphere = MeshBuilder.CreateIcoSphere('tmp', { radius, subdivisions }, this.scene)
    const sp = sphere.getVerticesData('position')!
    const si = sphere.getIndices()!
    const baseIdx = positions.length / 3
    for (let i = 0; i < sp.length; i += 3) {
      positions.push(sp[i] + cx, sp[i + 1] * scaleY + cy, sp[i + 2] + cz)
      colors.push(tint[0], tint[1], tint[2], 1)
    }
    for (let i = 0; i < si.length; i++) {
      indices.push(si[i] + baseIdx)
    }
    sphere.dispose()
  }

  // --- Transform precomputation ----------------------------------

  /** Pre-generates all candidate transforms once at startup. */
  private precomputeTransforms(): void {
    const rng = mulberry32(1337)
    const half = TERRAIN_SIZE / 2

    // Generate grass tuft candidates.
    let grassAttempts = 0
    while (this.grassTransforms.length < MAX_GRASS && grassAttempts < MAX_GRASS * 4) {
      grassAttempts++
      const x = (rng() * 2 - 1) * half
      const z = (rng() * 2 - 1) * half
      const t = this.tryTransform(x, z, rng, 0.45, 0.75)
      if (t) this.grassTransforms.push(t)
    }

    // Generate bush candidates.
    let bushAttempts = 0
    while (this.bushTransforms.length < MAX_BUSH && bushAttempts < MAX_BUSH * 6) {
      bushAttempts++
      const x = (rng() * 2 - 1) * half
      const z = (rng() * 2 - 1) * half
      const t = this.tryTransform(x, z, rng, 0.8, 1.4)
      if (t) this.bushTransforms.push(t)
    }
  }

  /**
   * Checks whether (x, z) is a valid vegetation spot and, if so,
   * returns a transform seated on the terrain surface.
   */
  private tryTransform(
    x: number,
    z: number,
    rng: () => number,
    minScale: number,
    maxScale: number,
  ): VegetationTransform | null {
    const y = this.getHeightAt(x, z)

    // Elevation filter: only on grassy ground.
    if (y < MIN_ELEVATION || y > MAX_ELEVATION) return null

    // Slope filter: skip steep rocky terrain.
    const s = 4
    const grad =
      (Math.abs(this.getHeightAt(x + s, z) - this.getHeightAt(x - s, z)) +
        Math.abs(this.getHeightAt(x, z + s) - this.getHeightAt(x, z - s))) /
      (2 * s)
    if (grad > MAX_SLOPE) return null

    // Exclusion: Command HQ courtyard, East Village plaza, South Port, NW Airfield.
    if (Math.sqrt(x * x + z * z) < HQ_RADIUS) return null
    if (x > 362 && x < 450 && z > -54 && z < 58) return null
    if (Math.abs(x) < 62 && z > 356 && z < 418) return null

    const afDx = x + 265
    const afDz = z + 300
    if (Math.sqrt(afDx * afDx + afDz * afDz) < AIRFIELD_RADIUS) return null

    // Exclusion: main cross-island roads so bushes never block asphalt.
    if (Math.abs(z) < 7.5 && x > -435 && x < 460) return null
    if (Math.abs(x) < 7.5 && z > -425 && z < 430) return null
    if (Math.abs(z - 260) < 6.8 && x > -345 && x < 450) return null

    // Exclusion: ALL code-built & GLB building pads (interiors + yards/steps).
    for (let i = 0; i < BUILDING_PADS.length; i++) {
      const p = BUILDING_PADS[i]
      if (!p) continue
      const dx = x - p.x
      const dz = z - p.z
      const padMargin = 2.0
      const maxR = p.hx + p.hz + padMargin
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue
      const cos = Math.cos(p.rot)
      const sin = Math.sin(p.rot)
      const lx = Math.abs(dx * cos - dz * sin)
      const lz = Math.abs(dx * sin + dz * cos)
      if (lx < p.hx + padMargin && lz < p.hz + padMargin) return null
    }

    // Exclusion: open-field cover huts.
    for (const hut of HUT_ZONES) {
      const hx = x - hut.x
      const hz = z - hut.z
      if (hx * hx + hz * hz < 144) return null
    }

    // Exclusion: Eastern River Valley floor (x 250..350 where y < 3.5).
    if (x > 250 && x < 350 && y < 3.5) return null

    // Exclusion: outer coastal beach / waterline.
    if (Math.sqrt(x * x + z * z) > COAST_RADIUS) return null

    const scale = minScale + rng() * (maxScale - minScale)
    return {
      x,
      y,
      z,
      rotY: rng() * Math.PI * 2,
      scale,
    }
  }

  // --- Thin instance application ---------------------------------

  /** Writes all precomputed transforms as a thin-instance matrix buffer. */
  private applyTransforms(mesh: Mesh, transforms: VegetationTransform[]): void {
    const n = transforms.length
    if (n <= 0) {
      mesh.thinInstanceCount = 0
      return
    }

    const matrices = new Float32Array(n * 16)
    const scratch = new Matrix()
    const rotQuat = new Quaternion()
    const scratchScale = new Vector3()
    const scratchPos = new Vector3()

    for (let i = 0; i < n; i++) {
      const t = transforms[i]
      if (!t) continue
      // Rotate around Y axis (yaw) so grass tufts and bushes stand upright on the ground
      Quaternion.FromEulerAnglesToRef(0, t.rotY, 0, rotQuat)
      scratchScale.set(t.scale, t.scale, t.scale)
      scratchPos.set(t.x, t.y, t.z)
      Matrix.ComposeToRef(scratchScale, rotQuat, scratchPos, scratch)
      scratch.copyToArray(matrices, i * 16)
    }

    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true)
    mesh.thinInstanceCount = n
    mesh.thinInstanceRefreshBoundingInfo(true)
    mesh.freezeWorldMatrix()
  }
}
