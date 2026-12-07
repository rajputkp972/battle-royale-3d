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

/** Total island size in meters (1300 × 1300, 5×5 chunk plan). */
export const TERRAIN_SIZE = 1300

/** Side length of one chunk in meters (260 × 5 = 1300). */
export const CHUNK_SIZE = 260

/** Subdivisions per axis. 128 keeps the mesh mobile-friendly. */
const TERRAIN_SUBDIVISIONS = 128

/** Shared curved centerline of the east river (matches roads, trees, and water). */
export function getRiverCenterX(z: number): number {
  return 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
}

/**
 * Procedural, deterministic terrain for the Battle Royale island.
 */
export class TerrainSystem {
  readonly scene: Scene
  private readonly mesh: Mesh

  constructor(scene: Scene) {
    this.scene = scene
    this.mesh = this.createTerrainMesh()
  }

  /** World-space height of the terrain at the given XZ coordinates. */
  getHeightAt(x: number, z: number): number {
    return terrainHeight(x, z)
  }

  /** The terrain mesh (for culling, picking, etc.). */
  getMesh(): Mesh {
    return this.mesh
  }

  /** Releases GPU resources held by the terrain. */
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

    this.applyHeights(mesh)
    this.applyVertexColors(mesh)

    const material = new StandardMaterial('terrainMat', this.scene)
    material.specularColor = new Color3(0.04, 0.04, 0.04)
    material.backFaceCulling = true
    mesh.material = material

    return mesh
  }

  private applyHeights(mesh: Mesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    if (!positions) return

    for (let i = 0; i < positions.length; i += 3) {
      const x = positions[i]
      const z = positions[i + 2]
      positions[i + 1] = terrainHeight(x, z)
    }

    mesh.updateVerticesData(VertexBuffer.PositionKind, positions)

    const indices = mesh.getIndices()
    if (!indices) return

    const normals = new Float32Array(positions.length)
    VertexData.ComputeNormals(positions, indices, normals)
    mesh.updateVerticesData(VertexBuffer.NormalKind, normals as unknown as number[])
  }

  private applyVertexColors(mesh: Mesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    if (!positions) return

    const vertexCount = positions.length / 3
    const colors = new Float32Array(vertexCount * 4)

    const sand = new Color3(0.76, 0.7, 0.55)
    const grass = new Color3(0.32, 0.38, 0.22)
    const riverMud = new Color3(0.24, 0.23, 0.18)
    const slope = new Color3(0.4, 0.34, 0.27)
    const rock = new Color3(0.38, 0.35, 0.33)
    const slate = new Color3(0.3, 0.3, 0.34)

    for (let i = 0; i < vertexCount; i++) {
      const x = positions[i * 3]
      const y = positions[i * 3 + 1]
      const z = positions[i * 3 + 2]
      const dist = Math.hypot(x, z)

      const s = 6
      const hL = terrainHeight(x - s, z)
      const hR = terrainHeight(x + s, z)
      const hD = terrainHeight(x, z - s)
      const hU = terrainHeight(x, z + s)
      const grad = (Math.abs(hR - hL) + Math.abs(hU - hD)) / (2 * s)
      const slopeFactor = Math.min(grad / 0.55, 1)

      // Sand only along outer ocean coast (dist > 485m), NOT along the inland river
      let base: Color3
      if (dist > 485) {
        const coastBlend = clamp01(inverseLerp(-3.5, 1.4, y))
        base = blend(sand, grass, coastBlend)
      } else {
        // Natural dark wet soil inside the deep river channel, green grass on riverbanks
        const wetBank = clamp01(inverseLerp(-1.2, 0.55, y))
        base = blend(riverMud, grass, wetBank)
      }

      let final = blend(base, slope, slopeFactor * 0.7)

      const highAlt = clamp01(inverseLerp(22, 40, y))
      final = blend(final, rock, slopeFactor * 0.65)
      final = blend(final, slate, highAlt)

      colors[i * 4] = final.r
      colors[i * 4 + 1] = final.g
      colors[i * 4 + 2] = final.b
      colors[i * 4 + 3] = 1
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

/**
 * Height of the terrain at world coordinates (x, z), in meters.
 */
export function terrainHeight(x: number, z: number): number {
  const dist = Math.sqrt(x * x + z * z)

  // --- Base rolling inland hills via multi-octave noise ----------
  const nx = x * 0.0035
  const nz = z * 0.0035
  let h = fbm(nx, nz, 4) * 14

  h += fbm(x * 0.0012, z * 0.0012, 2) * 4 - 2

  // --- Mountains and tactical hills -----------------------------
  h += getMountainElevation(x, z)

  // --- Central plateau (Command HQ / test structures) -----------
  const plateauRadius = 90
  const plateauCenter = 4
  const plateauFalloff = plateauRadius + 40
  if (dist < plateauFalloff) {
    const t = smoothstep(clamp01((dist - plateauRadius) / 40))
    h = h + (plateauCenter - h) * (1 - t)
  }

  // --- North-West flat strip (Airfield) -------------------------
  const afX = x + 380
  const afZ = z - 380
  const afDist = Math.sqrt(afX * afX + afZ * afZ)
  const afRadius = 120
  if (afDist < afRadius + 40) {
    const t = smoothstep(clamp01((afDist - afRadius) / 40))
    h = h + (3.5 - h) * (1 - t)
  }

  // --- Deep curved East River channel (Free Fire style) ---------
  const riverX = getRiverCenterX(z)
  const dxRiver = Math.abs(x - riverX)
  const riverBankOuter = 30
  const riverBedHalf = 11
  if (dxRiver < riverBankOuter) {
    const t =
      dxRiver <= riverBedHalf
        ? 1
        : smoothstep(clamp01((riverBankOuter - dxRiver) / (riverBankOuter - riverBedHalf)))
    // Carve bed to -1.55m so water at +0.15m is ~1.7m deep
    h = h + (-1.55 - h) * t
  }

  // --- Island coastal falloff -----------------------------------
  const islandRadius = 540
  if (dist > islandRadius) {
    const edge = clamp01((dist - islandRadius) / (TERRAIN_SIZE * 0.5 - islandRadius))
    h = h - edge * (h + 8)
  }

  return h
                           }
