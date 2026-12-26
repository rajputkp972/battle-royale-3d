import {
  Color3,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  VertexData,
  VertexBuffer,
} from '@babylonjs/core'
import { getMountainElevation } from './Mountains'
import { BUILDING_PADS } from './BuildingPads'

/** Total island size in meters (1300 × 1300, 5×5 chunk plan). */
export const TERRAIN_SIZE = 1300

/** Side length of one chunk in meters (260 × 5 = 1300). */
export const CHUNK_SIZE = 260

/**
 * Subdivisions per axis. 256 gives a ~5 m grid: fine enough for flat building pads and a
 * smooth river bank. The ground is no longer ray-tested (see getHeightAt), so the extra
 * triangles cost almost nothing on the CPU.
 */
const TERRAIN_SUBDIVISIONS = 256

/** Shared curved centerline of the east river (matches roads, trees, and water). */
export function getRiverCenterX(z: number): number {
  return 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
}

export class TerrainSystem {
  readonly scene: Scene
  private readonly mesh: Mesh
  private readonly cellSize = TERRAIN_SIZE / TERRAIN_SUBDIVISIONS
  private heightGrid: Float32Array = new Float32Array(0)
  private cellDiagonal: Uint8Array = new Uint8Array(0)

  constructor(scene: Scene) {
    this.scene = scene
    this.mesh = this.createTerrainMesh()
  }

  /**
   * Ground height at (x, z), read from the exact same triangles that are drawn on screen,
   * so characters, buildings, trees and grass always touch the visible ground.
   */
  getHeightAt(x: number, z: number): number {
    const half = TERRAIN_SIZE / 2
    if (x <= -half || x >= half || z <= -half || z >= half || this.heightGrid.length === 0) {
      return terrainHeight(x, z)
    }

    const n = TERRAIN_SUBDIVISIONS
    const stride = n + 1
    const fx = (x + half) / this.cellSize
    const fz = (z + half) / this.cellSize
    const i = Math.min(n - 1, Math.max(0, Math.floor(fx)))
    const j = Math.min(n - 1, Math.max(0, Math.floor(fz)))
    const u = fx - i
    const v = fz - j

    const g = this.heightGrid
    const h00 = g[j * stride + i] ?? 0
    const h10 = g[j * stride + i + 1] ?? 0
    const h01 = g[(j + 1) * stride + i] ?? 0
    const h11 = g[(j + 1) * stride + i + 1] ?? 0

    if ((this.cellDiagonal[j * n + i] ?? 0) === 0) {
      // Diagonal runs from (0,0) to (1,1)
      return u >= v
        ? h00 + (h10 - h00) * u + (h11 - h10) * v
        : h00 + (h01 - h00) * v + (h11 - h01) * u
    }
    // Diagonal runs from (1,0) to (0,1)
    return u + v <= 1
      ? h00 + (h10 - h00) * u + (h01 - h00) * v
      : h11 + (h10 - h11) * (1 - v) + (h01 - h11) * (1 - u)
  }

  getMesh(): Mesh {
    return this.mesh
  }

  dispose(): void {
    this.mesh.dispose()
  }

  private createTerrainMesh(): Mesh {
    const mesh = MeshBuilder.CreateGround(
      'terrain',
      {
        width: TERRAIN_SIZE,
        height: TERRAIN_SIZE,
        subdivisions: TERRAIN_SUBDIVISIONS,
        updatable: true,
      },
      this.scene,
    )
    mesh.receiveShadows = true
    // Player / camera heights come from getHeightAt(), so the ground is never ray-tested.
    mesh.isPickable = false

    this.applyHeights(mesh)
    this.buildHeightLookup(mesh)
    this.applyVertexColors(mesh)

    const material = new StandardMaterial('terrainMat', this.scene)
    material.specularColor = new Color3(0.04, 0.04, 0.04)
    material.backFaceCulling = true
    mesh.material = material
    mesh.computeWorldMatrix(true)
    mesh.refreshBoundingInfo(true)
    mesh.freezeWorldMatrix()
    mesh.doNotSyncBoundingInfo = true
    mesh.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY

    return mesh
  }

  private applyHeights(mesh: Mesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    if (!positions) return

    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i] ?? 0
      const z = positions[i + 2] ?? 0
      positions[i + 1] = terrainHeight(x, z)
    }

    mesh.updateVerticesData(VertexBuffer.PositionKind, positions)

    const indices = mesh.getIndices()
    if (!indices) return

    const normals = new Float32Array(positions.length)
    VertexData.ComputeNormals(positions, indices, normals)
    mesh.updateVerticesData(VertexBuffer.NormalKind, normals as unknown as number[])
  }

  /**
   * Stores the vertex heights in a regular grid and remembers which way each grid cell is
   * split into two triangles, so getHeightAt() can reproduce the drawn surface exactly.
   */
  private buildHeightLookup(mesh: Mesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    const indices = mesh.getIndices()
    if (!positions || !indices) return

    const n = TERRAIN_SUBDIVISIONS
    const stride = n + 1
    const half = TERRAIN_SIZE / 2
    const count = positions.length / 3

    const vi = new Int16Array(count)
    const vj = new Int16Array(count)
    const grid = new Float32Array(stride * stride)

    for (let k = 0; k < count; k++) {
      const x = positions[k * 3] ?? 0
      const y = positions[k * 3 + 1] ?? 0
      const z = positions[k * 3 + 2] ?? 0
      const i = Math.round((x + half) / this.cellSize)
      const j = Math.round((z + half) / this.cellSize)
      vi[k] = i
      vj[k] = j
      grid[j * stride + i] = y
    }

    const diagonal = new Uint8Array(n * n)
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const a = indices[t] ?? 0
      const b = indices[t + 1] ?? 0
      const c = indices[t + 2] ?? 0
      const ai = vi[a] ?? 0
      const bi = vi[b] ?? 0
      const ci = vi[c] ?? 0
      const aj = vj[a] ?? 0
      const bj = vj[b] ?? 0
      const cj = vj[c] ?? 0
      const i0 = Math.min(ai, bi, ci)
      const j0 = Math.min(aj, bj, cj)
      const has00 =
        (ai === i0 && aj === j0) || (bi === i0 && bj === j0) || (ci === i0 && cj === j0)
      const has11 =
        (ai === i0 + 1 && aj === j0 + 1) ||
        (bi === i0 + 1 && bj === j0 + 1) ||
        (ci === i0 + 1 && cj === j0 + 1)
      if (i0 >= 0 && i0 < n && j0 >= 0 && j0 < n) {
        diagonal[j0 * n + i0] = has00 && has11 ? 0 : 1
      }
    }

    this.heightGrid = grid
    this.cellDiagonal = diagonal
  }
    private applyVertexColors(mesh: Mesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    if (!positions) return

    const n = TERRAIN_SUBDIVISIONS
    const stride = n + 1
    const half = TERRAIN_SIZE / 2
    const grid = this.heightGrid
    const vertexCount = positions.length / 3
    const colors = new Float32Array(vertexCount * 4)

    const coastSand = new Color3(0.86, 0.78, 0.6)
    const warmSoil = new Color3(0.84, 0.68, 0.5)
    const dryClay = new Color3(0.72, 0.56, 0.4)
    const riverBed = new Color3(0.22, 0.3, 0.32)
    const rock = new Color3(0.52, 0.47, 0.42)
    const slate = new Color3(0.4, 0.39, 0.4)

    for (let k = 0; k < vertexCount; k++) {
      const x = positions[k * 3] ?? 0
      const y = positions[k * 3 + 1] ?? 0
      const z = positions[k * 3 + 2] ?? 0
      const dist = Math.hypot(x, z)

      // Slope from the neighbouring grid heights (no extra terrain calls)
      const i = Math.round((x + half) / this.cellSize)
      const j = Math.round((z + half) / this.cellSize)
      const iL = Math.max(i - 1, 0)
      const iR = Math.min(i + 1, n)
      const jD = Math.max(j - 1, 0)
      const jU = Math.min(j + 1, n)
      const hL = grid[j * stride + iL] ?? y
      const hR = grid[j * stride + iR] ?? y
      const hD = grid[jD * stride + i] ?? y
      const hU = grid[jU * stride + i] ?? y
      const gradX = Math.abs(hR - hL) / (Math.max(iR - iL, 1) * this.cellSize)
      const gradZ = Math.abs(hU - hD) / (Math.max(jU - jD, 1) * this.cellSize)
      const grad = (gradX + gradZ) / 2
      const slopeFactor = Math.min(grad / 0.55, 1)

      const patch = valueNoise(x * 0.015, z * 0.015)
      const inlandSoil = blend(dryClay, warmSoil, patch)

      let base: Color3
      if (dist > 485) {
        const coastBlend = clamp01(inverseLerp(-3.5, 1.4, y))
        base = blend(coastSand, inlandSoil, coastBlend)
      } else {
        // Dark wet blue-grey riverbed below water level
        const wetBank = clamp01(inverseLerp(-0.65, 0.55, y))
        base = blend(riverBed, inlandSoil, wetBank)
      }

      let final = blend(base, rock, slopeFactor * 0.65)
      const highAlt = clamp01(inverseLerp(22, 40, y))
      final = blend(final, slate, highAlt)

      colors[k * 4] = final.r
      colors[k * 4 + 1] = final.g
      colors[k * 4 + 2] = final.b
      colors[k * 4 + 3] = 1
    }

    mesh.setVerticesData(VertexBuffer.ColorKind, colors as unknown as number[], true)
    mesh.useVertexColors = true
  }
}

function hash2(ix: number, iz: number): number {
  let h = ix * 374761393 + iz * 668265263
  h = (h ^ (h >> 13)) * 1274126177
  h = h ^ (h >> 16)
  return (h & 0xffff) / 0xffff
}

function smoothstep(t: number): number {
  return t * t * (3 - 2 * t)
}

function valueNoise(x: number, z: number): number {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  const fx = x - ix
  const fz = z - iz
  const v00 = hash2(ix, iz)
  const v10 = hash2(ix + 1, iz)
  const v01 = hash2(ix, iz + 1)
  const v11 = hash2(ix + 1, iz + 1)
  const sx = smoothstep(fx)
  const sz = smoothstep(fz)
  const nx0 = v00 + (v10 - v00) * sx
  const nx1 = v01 + (v11 - v01) * sx
  return nx0 + (nx1 - nx0) * sz
}

function fbm(x: number, z: number, octaves: number): number {
  let value = 0
  let amplitude = 0.5
  let frequency = 1
  let max = 0
  for (let o = 0; o < octaves; o++) {
    value += amplitude * valueNoise(x * frequency, z * frequency)
    max += amplitude
    amplitude *= 0.5
    frequency *= 2
  }
  return value / max
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v
}

function inverseLerp(a: number, b: number, v: number): number {
  if (a === b) return 0
  return (v - a) / (b - a)
}

function blend(a: Color3, b: Color3, t: number): Color3 {
  const tt = clamp01(t)
  return new Color3(
    a.r + (b.r - a.r) * tt,
    a.g + (b.g - a.g) * tt,
    a.b + (b.b - a.b) * tt,
  )
      }
/** Natural ground before building pads, river and island edge are applied. */
function landHeight(x: number, z: number): number {
  const dist = Math.sqrt(x * x + z * z)

  const nx = x * 0.0035
  const nz = z * 0.0035
  let h = fbm(nx, nz, 4) * 14
  h += fbm(x * 0.0012, z * 0.0012, 2) * 4 - 2
  h += getMountainElevation(x, z)

  const plateauRadius = 90
  const plateauCenter = 4
  const plateauFalloff = plateauRadius + 40
  if (dist < plateauFalloff) {
    const t = smoothstep(clamp01((dist - plateauRadius) / 40))
    h = h + (plateauCenter - h) * (1 - t)
  }

  // North-west airfield: flat ground under the runway and its two houses (runway runs from
  // (-325,-328) to (-205,-298); this used to be flattened at the wrong place by mistake).
  const afX = x + 265
  const afZ = z + 300
  const afDist = Math.sqrt(afX * afX + afZ * afZ)
  const afRadius = 85
  const afFalloff = 45
  if (afDist < afRadius + afFalloff) {
    const t = smoothstep(clamp01((afDist - afRadius) / afFalloff))
    h = h + (3.5 - h) * (1 - t)
  }

  return h
}

interface PreparedPad {
  x: number
  z: number
  cos: number
  sin: number
  hx: number
  hz: number
  margin: number
  reach2: number
  height: number
}

let preparedPads: PreparedPad[] | null = null

function getPreparedPads(): PreparedPad[] {
  if (preparedPads) return preparedPads
  preparedPads = BUILDING_PADS.map((p) => {
    const reach = Math.hypot(p.hx, p.hz) + p.margin
    return {
      x: p.x,
      z: p.z,
      cos: Math.cos(p.rot),
      sin: Math.sin(p.rot),
      hx: p.hx,
      hz: p.hz,
      margin: p.margin,
      reach2: reach * reach,
      height: landHeight(p.refX ?? p.x, p.refZ ?? p.z),
    }
  })
  return preparedPads
}

/** Flattens the ground under buildings. Overlapping pads are blended smoothly. */
function applyBuildingPads(x: number, z: number, h: number): number {
  let weightMax = 0
  let weightSum = 0
  let heightSum = 0

  for (const p of getPreparedPads()) {
    const dx = x - p.x
    const dz = z - p.z
    if (dx * dx + dz * dz > p.reach2) continue

    // Position in the building's own rotated axes
    const lx = Math.abs(dx * p.cos - dz * p.sin)
    const lz = Math.abs(dx * p.sin + dz * p.cos)
    const ex = Math.max(0, lx - p.hx)
    const ez = Math.max(0, lz - p.hz)
    const dist = Math.sqrt(ex * ex + ez * ez)
    if (dist >= p.margin) continue

    const w = 1 - smoothstep(dist / p.margin)
    // Strongest pad dominates (w^4) so a building's own pad stays flat even when another pad
    // overlaps its blend zone.
    const w2 = w * w
    const w4 = w2 * w2
    weightSum += w4
    heightSum += w4 * p.height
    if (w > weightMax) weightMax = w
  }

  if (weightSum <= 0) return h
  return h + (heightSum / weightSum - h) * weightMax
}

export function terrainHeight(x: number, z: number): number {
  const dist = Math.sqrt(x * x + z * z)

  let h = applyBuildingPads(x, z, landHeight(x, z))

  // Waist-deep curved East River channel: bed at -0.75m, water at +0.20m => 0.95m deep (exact waist height)
  const riverX = getRiverCenterX(z)
  const dxRiver = Math.abs(x - riverX)
  const riverBankOuter = 30
  const riverBedHalf = 12
  if (dxRiver < riverBankOuter) {
    const t =
      dxRiver <= riverBedHalf
        ? 1
        : smoothstep(clamp01((riverBankOuter - dxRiver) / (riverBankOuter - riverBedHalf)))
    h = h + (-0.75 - h) * t
  }

  const islandRadius = 540
  if (dist > islandRadius) {
    const edge = clamp01((dist - islandRadius) / (TERRAIN_SIZE * 0.5 - islandRadius))
    h = h - edge * (h + 8)
  }

  return h
      }
