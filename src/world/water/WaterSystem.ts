import {
  Color3,
  DynamicTexture,
  Mesh,
  Observer,
  Scene,
  StandardMaterial,
  Texture,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { getRiverCenterX } from '../terrain/TerrainSystem'

/** Water surface height (bed is -0.75m => 0.95m waist-deep fightable river). */
export const RIVER_WATER_Y = 0.2

/**
 * Dual-layer realistic waist-deep flowing river (surface + deep body volume)
 * with concrete embankments, surrounding ocean, and underwater tint.
 */
export class WaterSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly riverMesh: Mesh
  private readonly riverDepthMesh: Mesh
  private readonly concreteBanksMesh: Mesh
  private readonly oceanMesh: Mesh
  private readonly riverMat: StandardMaterial
  private readonly riverDepthMat: StandardMaterial
  private readonly bankMat: StandardMaterial
  private readonly oceanMat: StandardMaterial
  private readonly waterTex: DynamicTexture
  private readonly waterBumpTex: DynamicTexture
  private readonly bankTex: DynamicTexture
  private readonly oceanTex: DynamicTexture
  private readonly underwaterOverlay: HTMLDivElement
  private animObserver: Observer<Scene> | null = null
  private isCameraUnderwater = false

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.scene = scene
    this.getHeightAt = getHeightAt

    this.waterTex = this.createOrganicWaterTexture(scene, 'riverWaterDynTex', false)
    this.waterBumpTex = this.createWaterBumpTexture(scene)
    this.oceanTex = this.createOrganicWaterTexture(scene, 'oceanWaterDynTex', true)
    this.bankTex = this.createConcretePlasterTexture(scene)

    // Upper shimmering water surface
    this.riverMat = new StandardMaterial('realisticRiverMat', scene)
    this.riverMat.diffuseTexture = this.waterTex
    this.riverMat.bumpTexture = this.waterBumpTex
    this.riverMat.bumpTexture.level = 0.45
    this.riverMat.diffuseColor = new Color3(0.84, 0.96, 1.0)
    this.riverMat.emissiveColor = new Color3(0.05, 0.16, 0.22)
    this.riverMat.specularColor = new Color3(0.68, 0.82, 0.9)
    this.riverMat.specularPower = 96
    this.riverMat.alpha = 0.72
    this.riverMat.backFaceCulling = false

    // Lower submerged water volume layer so river feels deep & filled (not a flat thin sheet)
    this.riverDepthMat = new StandardMaterial('riverDepthVolumeMat', scene)
    this.riverDepthMat.diffuseColor = new Color3(0.06, 0.28, 0.36)
    this.riverDepthMat.emissiveColor = new Color3(0.03, 0.12, 0.16)
    this.riverDepthMat.specularColor = Color3.Black()
    this.riverDepthMat.alpha = 0.58
    this.riverDepthMat.backFaceCulling = false

    this.bankMat = new StandardMaterial('concreteRiverBankMat', scene)
    this.bankMat.diffuseTexture = this.bankTex
    this.bankMat.diffuseColor = new Color3(0.92, 0.91, 0.88)
    this.bankMat.emissiveColor = new Color3(0.1, 0.1, 0.095)
    this.bankMat.specularColor = new Color3(0.08, 0.08, 0.08)
    this.bankMat.backFaceCulling = false
    this.bankMat.freeze()

    this.oceanMat = new StandardMaterial('realisticOceanMat', scene)
    this.oceanMat.diffuseTexture = this.oceanTex
    this.oceanMat.diffuseColor = new Color3(0.76, 0.91, 1.0)
    this.oceanMat.emissiveColor = new Color3(0.03, 0.11, 0.17)
    this.oceanMat.specularColor = new Color3(0.58, 0.7, 0.8)
    this.oceanMat.specularPower = 84
    this.oceanMat.alpha = 0.88
    this.oceanMat.backFaceCulling = false

    this.riverMesh = this.buildRiverRibbon(scene, 'riverWaterSurface', RIVER_WATER_Y, 17.4)
    this.riverMesh.material = this.riverMat
    this.riverMesh.isPickable = false
    this.riverMesh.freezeWorldMatrix()

    this.riverDepthMesh = this.buildRiverRibbon(scene, 'riverWaterDepth', RIVER_WATER_Y - 0.42, 16.5)
    this.riverDepthMesh.material = this.riverDepthMat
    this.riverDepthMesh.isPickable = false
    this.riverDepthMesh.freezeWorldMatrix()

    this.concreteBanksMesh = this.buildConcreteEmbankments(scene)
    this.concreteBanksMesh.material = this.bankMat
    this.concreteBanksMesh.isPickable = true
    this.concreteBanksMesh.checkCollisions = true
    this.concreteBanksMesh.freezeWorldMatrix()

    this.oceanMesh = this.buildOceanRing(scene)
    this.oceanMesh.material = this.oceanMat
    this.oceanMesh.isPickable = false
    this.oceanMesh.freezeWorldMatrix()

    for (const staticMesh of [
      this.riverMesh,
      this.riverDepthMesh,
      this.concreteBanksMesh,
      this.oceanMesh,
    ]) {
      staticMesh.computeWorldMatrix(true)
      staticMesh.refreshBoundingInfo(true)
      staticMesh.doNotSyncBoundingInfo = true
      staticMesh.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY
    }

    this.underwaterOverlay = document.createElement('div')
    this.underwaterOverlay.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:12;opacity:0;' +
      'background:radial-gradient(circle at 50% 35%, rgba(22,126,152,0.38), rgba(6,54,74,0.68));' +
      'transition:opacity 0.12s ease-out;'
    document.body.appendChild(this.underwaterOverlay)

    this.animObserver = scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(scene.getEngine().getDeltaTime() / 1000, 0.05)
      const t = performance.now() * 0.001

      this.waterTex.vOffset -= dt * 0.16
      this.waterTex.uOffset += Math.sin(t * 0.9) * dt * 0.02
      this.waterBumpTex.vOffset -= dt * 0.24
      this.waterBumpTex.uOffset -= Math.cos(t * 0.7) * dt * 0.03
      this.oceanTex.uOffset += dt * 0.016
      this.oceanTex.vOffset += dt * 0.011

      this.updateUnderwaterState()
    })
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    const aniso = q === 'low' ? 1 : q === 'medium' ? 4 : 8
    this.waterTex.anisotropicFilteringLevel = aniso
    this.oceanTex.anisotropicFilteringLevel = aniso
    this.bankTex.anisotropicFilteringLevel = aniso
    this.riverMat.bumpTexture = q === 'low' ? null : this.waterBumpTex
    this.riverMat.specularColor =
      q === 'low' ? new Color3(0.4, 0.5, 0.58) : new Color3(0.68, 0.8, 0.88)
  }

  dispose(): void {
    if (this.animObserver) {
      this.scene.onBeforeRenderObservable.remove(this.animObserver)
      this.animObserver = null
    }
    this.underwaterOverlay.remove()
    this.riverMesh.dispose()
    this.riverDepthMesh.dispose()
    this.concreteBanksMesh.dispose()
    this.oceanMesh.dispose()
    this.riverMat.dispose()
    this.riverDepthMat.dispose()
    this.bankMat.dispose()
    this.oceanMat.dispose()
    this.waterTex.dispose()
    this.waterBumpTex.dispose()
    this.bankTex.dispose()
    this.oceanTex.dispose()
  }

  private updateUnderwaterState(): void {
    const cam = this.scene.activeCamera
    if (!cam) return

    const cx = cam.position.x
    const cy = cam.position.y
    const cz = cam.position.z
    const inRiverZone =
      cz > -485 && cz < 485 && Math.abs(cx - getRiverCenterX(cz)) < 20
    const inOceanZone = Math.hypot(cx, cz) > 480
    const underwater = cy < RIVER_WATER_Y - 0.03 && (inRiverZone || inOceanZone)

    if (underwater !== this.isCameraUnderwater) {
      this.isCameraUnderwater = underwater
      this.underwaterOverlay.style.opacity = underwater ? '1' : '0'
    }
      }

  private buildRiverRibbon(scene: Scene, name: string, yLevel: number, halfWidth: number): Mesh {
    const zMin = -485
    const zMax = 485
    const segments = 110

    const positions: number[] = []
    const normals: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const z = zMin + (zMax - zMin) * t
      const cx = getRiverCenterX(z)

      positions.push(cx - halfWidth, yLevel, z)
      positions.push(cx + halfWidth, yLevel, z)
      normals.push(0, 1, 0, 0, 1, 0)

      const v = (z - zMin) / 22
      uvs.push(0, v)
      uvs.push(1.8, v)

      if (i < segments) {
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

    const mesh = new Mesh(name, scene)
    vd.applyToMesh(mesh)
    return mesh
  }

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

        const gWalkRaw =
          (this.getHeightAt(xWalkOut, z - 2.5) +
            this.getHeightAt(xWalkOut, z) +
            this.getHeightAt(xWalkOut, z + 2.5)) /
          3
        const gSkirtRaw =
          (this.getHeightAt(xSkirt, z - 2.5) +
            this.getHeightAt(xSkirt, z) +
            this.getHeightAt(xSkirt, z + 2.5)) /
          3
        // Clamp neighbouring samples towards the centre sample so one odd terrain
        // triangle cannot spike a single row into a zigzag sawtooth along the bank.
        const gWalk = (gWalkRaw + this.getHeightAt(xWalkOut, z)) * 0.5
        const gSkirt = (gSkirtRaw + this.getHeightAt(xSkirt, z)) * 0.5

        // Smooth the walk-top across three z-samples so one odd terrain triangle
        // cannot spike a single row into a zigzag sawtooth along the bank.
        const topY = Math.max(
          RIVER_WATER_Y + 0.9,
          Math.min(RIVER_WATER_Y + 2.4, gWalk + 0.22),
        )
        const innerY = RIVER_WATER_Y - 1.1
        const skirtY = Math.min(topY - 0.5, gSkirt - 0.9)

        const v = (z - zMin) / 8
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
        indices.push(row0, row1, row0 + 1)
        indices.push(row0 + 1, row1, row1 + 1)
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

  private createConcretePlasterTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('concretePlasterTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()

    ctx.fillStyle = '#9a9790'
    ctx.fillRect(0, 0, 256, 256)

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

    ctx.strokeStyle = 'rgba(58, 56, 52, 0.45)'
    ctx.lineWidth = 2
    for (let y = 0; y < 256; y += 64) {
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(256, y)
      ctx.stroke()
    }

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

  private createOrganicWaterTexture(
    scene: Scene,
    name: string,
    deepOcean: boolean,
  ): DynamicTexture {
    const tex = new DynamicTexture(name, { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()

    ctx.fillStyle = deepOcean ? '#0f4c68' : '#146885'
    ctx.fillRect(0, 0, 256, 256)

    let seed = deepOcean ? 91237 : 44813
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }

    for (let i = 0; i < 140; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const r = 14 + rand() * 34
      const pick = rand()
      const col =
        pick < 0.42
          ? deepOcean
            ? 'rgba(7, 46, 68, 0.36)'
            : 'rgba(10, 66, 88, 0.34)'
          : pick < 0.82
            ? deepOcean
              ? 'rgba(36, 132, 166, 0.28)'
              : 'rgba(54, 174, 202, 0.32)'
            : 'rgba(205, 246, 255, 0.24)'

      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          const cx = x + ox
          const cy = y + oy
          if (cx + r < 0 || cx - r > 256 || cy + r < 0 || cy - r > 256) continue
          const g = ctx.createRadialGradient(cx, cy, 1, cx, cy, r)
          g.addColorStop(0, col)
          g.addColorStop(1, 'rgba(20, 98, 124, 0)')
          ctx.fillStyle = g
          ctx.beginPath()
          ctx.arc(cx, cy, r, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }

    for (let i = 0; i < 85; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const w = 4 + rand() * 14
      const h = 1.5 + rand() * 2.5
      ctx.fillStyle = 'rgba(225, 248, 255, 0.26)'
      ctx.fillRect(x, y, w, h)
    }

    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.update()
    return tex
  }

  private createWaterBumpTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('waterBumpDynTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#808080'
    ctx.fillRect(0, 0, 128, 128)

    let seed = 33199
    const rand = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }

    for (let i = 0; i < 90; i++) {
      const x = rand() * 128
      const y = rand() * 128
      const r = 8 + rand() * 18
      const bright = rand() > 0.5
      const g = ctx.createRadialGradient(x, y, 1, x, y, r)
      g.addColorStop(0, bright ? 'rgba(220,220,220,0.45)' : 'rgba(40,40,40,0.45)')
      g.addColorStop(1, 'rgba(128,128,128,0)')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
    }

    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.update()
    return tex
  }
        }
      
