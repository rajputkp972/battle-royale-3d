import {
  Color3,
  DynamicTexture,
  Mesh,
  Scene,
  StandardMaterial,
  Texture,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { getRiverCenterX } from '../terrain/TerrainSystem'

/** Water surface height for the deep carved river channel. */
export const RIVER_WATER_Y = 0.15

/**
 * Realistic flowing river with Free Fire style concrete/cement-plaster embankments
 * + surrounding island ocean.
 */
export class WaterSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly riverMesh: Mesh
  private readonly concreteBanksMesh: Mesh
  private readonly oceanMesh: Mesh
  private readonly riverMat: StandardMaterial
  private readonly bankMat: StandardMaterial
  private readonly oceanMat: StandardMaterial
  private readonly waterTex: DynamicTexture
  private readonly bankTex: DynamicTexture
  private readonly oceanTex: DynamicTexture

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    this.waterTex = this.createWaterTexture(scene, 'riverWaterDynTex', false)
    this.oceanTex = this.createWaterTexture(scene, 'oceanWaterDynTex', true)
    this.bankTex = this.createConcretePlasterTexture(scene)

    this.riverMat = new StandardMaterial('realisticRiverMat', scene)
    this.riverMat.diffuseTexture = this.waterTex
    this.riverMat.diffuseColor = new Color3(0.88, 0.96, 1.0)
    this.riverMat.emissiveColor = new Color3(0.05, 0.14, 0.18)
    this.riverMat.specularColor = new Color3(0.45, 0.55, 0.6)
    this.riverMat.specularPower = 64
    this.riverMat.alpha = 0.9
    this.riverMat.backFaceCulling = false

    this.bankMat = new StandardMaterial('concreteRiverBankMat', scene)
    this.bankMat.diffuseTexture = this.bankTex
    this.bankMat.diffuseColor = new Color3(0.92, 0.91, 0.88)
    this.bankMat.emissiveColor = new Color3(0.1, 0.1, 0.095)
    this.bankMat.specularColor = new Color3(0.08, 0.08, 0.08)
    this.bankMat.backFaceCulling = false

    this.oceanMat = new StandardMaterial('realisticOceanMat', scene)
    this.oceanMat.diffuseTexture = this.oceanTex
    this.oceanMat.diffuseColor = new Color3(0.8, 0.92, 1.0)
    this.oceanMat.emissiveColor = new Color3(0.04, 0.12, 0.18)
    this.oceanMat.specularColor = new Color3(0.5, 0.6, 0.68)
    this.oceanMat.specularPower = 72
    this.oceanMat.alpha = 0.94
    this.oceanMat.backFaceCulling = false

    this.riverMesh = this.buildRiverSurface(scene)
    this.riverMesh.material = this.riverMat
    this.riverMesh.isPickable = false

    this.concreteBanksMesh = this.buildConcreteEmbankments(scene)
    this.concreteBanksMesh.material = this.bankMat
    this.concreteBanksMesh.isPickable = true

    this.oceanMesh = this.buildOceanRing(scene)
    this.oceanMesh.material = this.oceanMat
    this.oceanMesh.isPickable = false

    // Smooth flowing river current + gentle ocean drift
    scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.05)
      this.waterTex.vOffset -= dt * 0.18
      this.waterTex.uOffset += Math.sin(performance.now() * 0.0008) * dt * 0.015
      this.oceanTex.uOffset += dt * 0.018
      this.oceanTex.vOffset += dt * 0.012
    })
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    const aniso = q === 'low' ? 1 : q === 'medium' ? 4 : 8
    this.waterTex.anisotropicFilteringLevel = aniso
    this.oceanTex.anisotropicFilteringLevel = aniso
    this.bankTex.anisotropicFilteringLevel = aniso
    this.riverMat.specularColor =
      q === 'low' ? new Color3(0.25, 0.32, 0.36) : new Color3(0.48, 0.58, 0.64)
  }

  dispose(): void {
    this.riverMesh.dispose()
    this.concreteBanksMesh.dispose()
    this.oceanMesh.dispose()
    this.riverMat.dispose()
    this.bankMat.dispose()
    this.oceanMat.dispose()
    this.waterTex.dispose()
    this.bankTex.dispose()
    this.oceanTex.dispose()
  }

  /** Builds a level water ribbon tucked cleanly inside the concrete embankments. */
  private buildRiverSurface(scene: Scene): Mesh {
    const zMin = -485
    const zMax = 485
    const segments = 110
    const halfWidth = 16.8

    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const z = zMin + (zMax - zMin) * t
      const cx = getRiverCenterX(z)

      positions.push(cx - halfWidth, RIVER_WATER_Y, z)
      positions.push(cx + halfWidth, RIVER_WATER_Y, z)
      normals.push(0, 1, 0, 0, 1, 0)

      const v = (z - zMin) / 26
      uvs.push(0, v)
      uvs.push(1.5, v)

      if (i < segments) {
        const row0 = i * 2
        const row1 = (i + 1) * 2
        indices.push(row0, row1, row0 + 1)
        indices.push(row0 + 1, row1, row1 + 1)
      }
    }

    const vd = new VertexData()
    vd.positions = positions
    vd.normals = normals
    vd.uvs = uvs
    vd.indices = indices

    const mesh = new Mesh('riverWaterSurface', scene)
    vd.applyToMesh(mesh)
    return mesh
  }

  /**
   * Builds pakke sloped concrete/plaster riverbanks on both sides of the river.
   * Each side has: outer buried skirt -> flat top walkway -> smooth ramp into water.
   */
  private buildConcreteEmbankments(scene: Scene): Mesh {
    const zMin = -485
    const zMax = 485
    const segments = 110

    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    const addBankSide = (side: -1 | 1): void => {
      const baseVertex = positions.length / 3

      for (let i = 0; i <= segments; i++) {
        const t = i / segments
        const z = zMin + (zMax - zMin) * t
        const cx = getRiverCenterX(z)

        const xInner = cx + side * 12.2
        const xLip = cx + side * 17.4
        const xWalkOut = cx + side * 20.6
        const xSkirt = cx + side * 23.0

        const gWalk = this.getHeightAt(xWalkOut, z)
        const gSkirt = this.getHeightAt(xSkirt, z)

        // Keep top concrete ledge cleanly above water and hugging natural ground
        const topY = Math.max(
          RIVER_WATER_Y + 0.95,
          Math.min(RIVER_WATER_Y + 2.6, gWalk + 0.22),
        )
        const innerY = RIVER_WATER_Y - 1.45
        const skirtY = Math.min(topY - 0.5, gSkirt - 0.9)

        const v = (z - zMin) / 8

        // 4 profile points per cross-section
        positions.push(xSkirt, skirtY, z)
        positions.push(xWalkOut, topY, z)
        positions.push(xLip, topY, z)
        positions.push(xInner, innerY, z)

        uvs.push(0.0, v)
        uvs.push(0.45, v)
        uvs.push(1.0, v)
        uvs.push(2.1, v)

        if (i < segments) {
          const row0 = baseVertex + i * 4
          const row1 = baseVertex + (i + 1) * 4
          for (let col = 0; col < 3; col++) {
            indices.push(row0 + col, row1 + col, row0 + col + 1)
            indices.push(row0 + col + 1, row1 + col, row1 + col + 1)
          }
        }
      }
    }

    addBankSide(-1)
    addBankSide(1)

    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    for (let n = 0; n < normals.length; n += 3) {
      if ((normals[n + 1] ?? 0) < 0) {
        normals[n] = -(normals[n] ?? 0)
        normals[n + 1] = -(normals[n + 1] ?? 0)
        normals[n + 2] = -(normals[n + 2] ?? 0)
      }
    }

    const vd = new VertexData()
    vd.positions = positions
    vd.normals = normals
    vd.uvs = uvs
    vd.indices = indices

    const mesh = new Mesh('riverConcreteBanks', scene)
    vd.applyToMesh(mesh)
    return mesh
  }

  /** Builds a surrounding ocean ring starting near the coast. */
  private buildOceanRing(scene: Scene): Mesh {
    const innerR = 480
    const outerR = 1650
    const radialSegs = 72
    const y = RIVER_WATER_Y - 0.02

    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= radialSegs; i++) {
      const ang = (i / radialSegs) * Math.PI * 2
      const cos = Math.cos(ang)
      const sin = Math.sin(ang)

      const ix = cos * innerR
      const iz = sin * innerR
      const ox = cos * outerR
      const oz = sin * outerR

      positions.push(ix, y, iz)
      positions.push(ox, y, oz)
      normals.push(0, 1, 0, 0, 1, 0)

      uvs.push(ix / 90, iz / 90)
      uvs.push(ox / 90, oz / 90)

      if (i < radialSegs) {
        const row0 = i * 2
        const row1 = (i + 1) * 2
        indices.push(row0, row0 + 1, row1)
        indices.push(row0 + 1, row1 + 1, row1)
      }
    }

    const vd = new VertexData()
    vd.positions = positions
    vd.normals = normals
    vd.uvs = uvs
    vd.indices = indices

    const mesh = new Mesh('islandOceanRing', scene)
    vd.applyToMesh(mesh)
    return mesh
  }

  /** Procedural rough cement-plaster (ret + cement + bajri) texture. */
  private createConcretePlasterTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('concretePlasterTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()

    // Base cement-plaster grey
    ctx.fillStyle = '#9a9790'
    ctx.fillRect(0, 0, 256, 256)

    // Fine sand, cement, and bajri aggregate grain
    let seed = 88421
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }

    for (let i = 0; i < 2400; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const sz = 1 + rand() * 2.5
      const p = rand()
      if (p < 0.35) ctx.fillStyle = 'rgba(72, 70, 65, 0.34)'
      else if (p < 0.72) ctx.fillStyle = 'rgba(130, 126, 118, 0.32)'
      else ctx.fillStyle = 'rgba(182, 178, 168, 0.28)'
      ctx.fillRect(x, y, sz, sz)
    }

    // Concrete slab expansion joints so embankment looks built in real sections
    ctx.strokeStyle = 'rgba(58, 56, 52, 0.45)'
    ctx.lineWidth = 2
    for (let y = 0; y < 256; y += 64) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(256, y)
      ctx.stroke()
    }

    // Slight darker water-damp shading along the lower edge
    const grad = ctx.createLinearGradient(0, 0, 256, 0)
    grad.addColorStop(0.0, 'rgba(0, 0, 0, 0.0)')
    grad.addColorStop(0.6, 'rgba(0, 0, 0, 0.04)')
    grad.addColorStop(1.0, 'rgba(32, 42, 38, 0.38)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 256, 256)

    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.update()
    return tex
  }

  /** Procedural teal-blue ripple texture using standard canvas methods. */
  private createWaterTexture(
    scene: Scene,
    name: string,
    deepOcean: boolean,
  ): DynamicTexture {
    const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()

    ctx.fillStyle = deepOcean ? '#124c66' : '#1b6378'
    ctx.fillRect(0, 0, 256, 256)

    for (let y = 0; y < 256; y += 12) {
      ctx.strokeStyle =
        y % 24 === 0
          ? 'rgba(180, 232, 245, 0.28)'
          : deepOcean
            ? 'rgba(10, 56, 78, 0.36)'
            : 'rgba(16, 74, 92, 0.34)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (let x = 0; x <= 256; x += 16) {
        const waveY = y + Math.sin((x / 256) * Math.PI * 4 + y * 0.12) * 3.5
        if (x === 0) ctx.moveTo(x, waveY)
        else ctx.lineTo(x, waveY)
      }
      ctx.stroke()
    }

    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.update()
    return tex
  }
}
