import {
  Color3,
  Mesh,
  MeshBuilder,
  Matrix,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { TERRAIN_SIZE } from '../terrain/TerrainSystem'

/** Per-quality instance counts. */
const QUALITY_COUNTS: Record<GraphicsQuality, { grass: number; bush: number }> = {
  low: { grass: 1200, bush: 180 },
  medium: { grass: 2800, bush: 380 },
  high: { grass: 5000, bush: 650 },
}

/** Maximum precomputed candidates (the `high` preset count). */
const MAX_GRASS = QUALITY_COUNTS.high.grass
const MAX_BUSH = QUALITY_COUNTS.high.bush

/** Elevation bounds for vegetation placement. */
const MIN_ELEVATION = 2.2
const MAX_ELEVATION = 20
const MAX_SLOPE = 0.38

/** Exclusion zone radii / bounds. */
const HQ_RADIUS = 78
const AIRFIELD_RADIUS = 120
const COAST_RADIUS = 510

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
  private currentQuality: GraphicsQuality | null = null

  constructor(
    scene: Scene,
    getHeightAt: (x: number, z: number) => number,
  ) {
    this.scene = scene
    this.getHeightAt = getHeightAt
    this.grassMesh = this.createGrassTuftMesh()
    this.bushMesh = this.createBushMesh()
    this.precomputeTransforms()
  }

  /** Updates vegetation density for the given quality preset. */
  setQuality(quality: GraphicsQuality): void {
    if (this.currentQuality === quality) return
    this.currentQuality = quality
    const counts = QUALITY_COUNTS[quality]
    this.applyTransforms(this.grassMesh, this.grassTransforms, counts.grass)
    this.applyTransforms(this.bushMesh, this.bushTransforms, counts.bush)
  }

  /** Releases GPU resources. */
  dispose(): void {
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

    // 3 angled blades, each a thin quad (2 triangles).
    const bladeHeight = 0.6
    const bladeWidth = 0.12
    for (let b = 0; b < 3; b++) {
      const angle = (b * Math.PI) / 3
      const cos = Math.cos(angle)
      const sin = Math.sin(angle)
      const tilt = 0.15 // slight lean

      const baseIdx = positions.length / 3
      // 4 corners per blade.
      const corners = [
        [-bladeWidth / 2, 0, 0],
        [bladeWidth / 2, 0, 0],
        [bladeWidth / 2 + tilt, bladeHeight, 0],
        [-bladeWidth / 2 + tilt, bladeHeight, 0],
      ]
      for (const c of corners) {
        // Rotate around Y.
        positions.push(c[0] * cos - c[2] * sin, c[1], c[0] * sin + c[2] * cos)
      }
      indices.push(
        baseIdx, baseIdx + 1, baseIdx + 2,
        baseIdx, baseIdx + 2, baseIdx + 3,
      )
    }

    mesh.setVerticesData('position', positions, false)
    mesh.setIndices(indices)

    const material = new StandardMaterial('grassMat', this.scene)
    material.diffuseColor = new Color3(0.28, 0.36, 0.18)
    material.specularColor = new Color3(0.02, 0.02, 0.02)
    material.backFaceCulling = false // blades visible from both sides
    material.twoSidedLighting = true
    mesh.material = material
    mesh.isPickable = false
    mesh.receiveShadows = false
    mesh.alwaysSelectAsActiveMesh = true

    return mesh
  }

  /**
   * Low shrub / bush: a small cluster of merged low-poly icospheres.
   * Built by merging 4 small spheres into one mesh.
   */
  private createBushMesh(): Mesh {
    const mesh = new Mesh('bush', this.scene)

    const positions: number[] = []
    const indices: number[] = []

    // 4 small spheres offset to form a cluster.
    const offsets: Array<{ x: number; y: number; z: number; r: number }> = [
      { x: 0, y: 0.5, z: 0, r: 0.55 },
      { x: 0.45, y: 0.4, z: 0.2, r: 0.4 },
      { x: -0.35, y: 0.45, z: 0.3, r: 0.42 },
      { x: 0.1, y: 0.6, z: -0.35, r: 0.38 },
    ]

    for (const o of offsets) {
      this.appendIcosphere(positions, indices, o.x, o.y, o.z, o.r, 1)
    }

    mesh.setVerticesData('position', positions, false)
    mesh.setIndices(indices)

    const material = new StandardMaterial('bushMat', this.scene)
    material.diffuseColor = new Color3(0.2, 0.28, 0.14)
    material.specularColor = new Color3(0.02, 0.02, 0.02)
    material.backFaceCulling = true
    mesh.material = material
    mesh.isPickable = false
    mesh.receiveShadows = false
    mesh.alwaysSelectAsActiveMesh = true

    return mesh
  }

  /** Appends a low-subdivision icosphere's vertices/indices to the arrays. */
  private appendIcosphere(
    positions: number[],
    indices: number[],
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    subdivisions: number,
  ): void {
    const sphere = MeshBuilder.CreateIcoSphere('tmp', { radius, subdivisions }, this.scene)
    const sp = sphere.getVerticesData('position')!
    const si = sphere.getIndices()!
    const baseIdx = positions.length / 3
    for (let i = 0; i < sp.length; i += 3) {
      positions.push(sp[i] + cx, sp[i + 1] + cy, sp[i + 2] + cz)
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

    // Exclusion: Command HQ courtyard.
    if (Math.sqrt(x * x + z * z) < HQ_RADIUS) return null

    // Exclusion: NW Airfield.
    const afDx = x + 380
    const afDz = z - 380
    if (Math.sqrt(afDx * afDx + afDz * afDz) < AIRFIELD_RADIUS) return null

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

  /** Writes a sliced subset of transforms as a thin-instance matrix buffer. */
  private applyTransforms(
    mesh: Mesh,
    transforms: VegetationTransform[],
    count: number,
  ): void {
    const n = Math.min(count, transforms.length)
    if (n <= 0) {
      mesh.thinInstanceCount = 0
      return
    }

    const matrices = new Float32Array(n * 16)
    const scratch = new Matrix()
    const rotQuat = new Quaternion()

    for (let i = 0; i < n; i++) {
      const t = transforms[i]
      Quaternion.FromEulerAnglesToRef(t.rotY, 0, 0, rotQuat)
      Matrix.ComposeToRef(
        new Vector3(t.scale, t.scale, t.scale),
        rotQuat,
        new Vector3(t.x, t.y, t.z),
        scratch,
      )
      scratch.copyToArray(matrices, i * 16)
    }

    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true)
    mesh.thinInstanceCount = n
  }
}
