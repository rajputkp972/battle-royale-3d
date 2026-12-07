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
 * Realistic flowing river + surrounding island ocean.
 * No floating sand-bank mesh — river water sits cleanly inside the carved terrain channel.
 */
export class WaterSystem {
  private readonly riverMesh: Mesh
  private readonly oceanMesh: Mesh
  private readonly riverMat: StandardMaterial
  private readonly oceanMat: StandardMaterial
  private readonly waterTex: DynamicTexture
  private readonly oceanTex: DynamicTexture

  constructor(scene: Scene, _getHeightAt: (x: number, z: number) => number) {
    this.waterTex = this.createWaterTexture(scene, 'riverWaterDynTex', false)
    this.oceanTex = this.createWaterTexture(scene, 'oceanWaterDynTex', true)

    this.riverMat = new StandardMaterial('realisticRiverMat', scene)
    this.riverMat.diffuseTexture = this.waterTex
    this.riverMat.diffuseColor = new Color3(0.88, 0.96, 1.0)
    this.riverMat.emissiveColor = new Color3(0.05, 0.14, 0.18)
    this.riverMat.specularColor = new Color3(0.45, 0.55, 0.6)
    this.riverMat.specularPower = 64
    this.riverMat.alpha = 0.9
    this.riverMat.backFaceCulling = false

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
    this.riverMat.specularColor =
      q === 'low' ? new Color3(0.25, 0.32, 0.36) : new Color3(0.48, 0.58, 0.64)
  }

  dispose(): void {
    this.riverMesh.dispose()
    this.oceanMesh.dispose()
    this.riverMat.dispose()
    this.oceanMat.dispose()
    this.waterTex.dispose()
    this.oceanTex.dispose()
  }

  /** Builds a level water ribbon tucked cleanly inside the carved riverbanks. */
  private buildRiverSurface(scene: Scene): Mesh {
    const zMin = -485
    const zMax = 485
    const segments = 96
    const halfWidth = 22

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

      const v = (z - zMin) / 28
      uvs.push(0, v)
      uvs.push(1.6, v)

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

  /** Builds a surrounding ocean ring starting near the coast so it never overlaps inland terrain. */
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

  /** Procedural teal-blue ripple texture for realistic water without external files. */
  private createWaterTexture(
    scene: Scene,
    name: string,
    deepOcean: boolean,
  ): DynamicTexture {
    const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()

    ctx.fillStyle = deepOcean ? '#124c66' : '#1b6378'
    ctx.fillRect(0, 0, 256, 256)

    // Soft layered water currents and light ripples
    let seed = deepOcean ? 54321 : 12345
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }

    for (let i = 0; i < 180; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const w = 18 + rand() * 44
      const h = 3 + rand() * 7
      const pick = rand()
      if (pick < 0.45) {
        ctx.fillStyle = deepOcean
          ? 'rgba(10, 56, 78, 0.35)'
          : 'rgba(16, 74, 92, 0.35)'
      } else if (pick < 0.85) {
        ctx.fillStyle = deepOcean
          ? 'rgba(34, 118, 148, 0.32)'
          : 'rgba(44, 138, 162, 0.34)'
      } else {
        ctx.fillStyle = 'rgba(180, 232, 245, 0.22)'
      }
      ctx.beginPath()
      ctx.ellipse(x, y, w * 0.5, h * 0.5, 0, 0, Math.PI * 2)
      ctx.fill()
    }

    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.update()
    return tex
  }
                 }
