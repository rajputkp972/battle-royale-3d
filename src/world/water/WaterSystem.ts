import {
  Color3,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Observer,
  Scene,
  StandardMaterial,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'

/**
 * Bright turquoise-blue Ocean + East Valley River with sandy banks
 * and lightweight UV ripple flow at 60 FPS on mobile.
 */
export class WaterSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly oceanMesh: Mesh
  private readonly riverMesh: Mesh
  private readonly riverBankMesh: Mesh
  private readonly waterMat: StandardMaterial
  private readonly waterTex: DynamicTexture
  private animObserver: Observer<Scene> | null = null
  private animateWaves = true

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.scene = scene
    this.getHeightAt = getHeightAt

    this.waterTex = this.createWaterTexture(scene)

    this.waterMat = new StandardMaterial('islandWaterMat', scene)
    this.waterMat.diffuseTexture = this.waterTex
    this.waterMat.diffuseColor = new Color3(0.45, 0.86, 1.0)
    this.waterMat.emissiveColor = new Color3(0.11, 0.36, 0.5)
    this.waterMat.specularColor = new Color3(0.45, 0.52, 0.58)
    this.waterMat.specularPower = 40
    this.waterMat.alpha = 0.82
    this.waterMat.backFaceCulling = false
    this.waterMat.zOffset = -2

    const bankMat = new StandardMaterial('riverSandyBankMat', scene)
    bankMat.diffuseColor = new Color3(0.68, 0.61, 0.46)
    bankMat.specularColor = new Color3(0.04, 0.04, 0.04)
    bankMat.zOffset = -1

    // 1. Surrounding Ocean around the 1300m island
    this.oceanMesh = MeshBuilder.CreateGround(
      'islandOcean',
      { width: 2800, height: 2800, subdivisions: 12 },
      scene,
    )
    this.oceanMesh.position.y = 0.25
    this.oceanMesh.material = this.waterMat
    this.oceanMesh.isPickable = false

    // 2. Sandy/Pebble Riverbed & Banks + Shimmering Blue River Surface
    const built = this.buildRiverAndBanks(scene)
    this.riverMesh = built.water
    this.riverMesh.material = this.waterMat
    this.riverMesh.isPickable = false

    this.riverBankMesh = built.banks
    this.riverBankMesh.material = bankMat
    this.riverBankMesh.isPickable = false

    this.startFlowAnimation()
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    if (q === 'low') {
      this.animateWaves = false
      this.waterMat.alpha = 0.9
      this.waterMat.specularColor = new Color3(0.1, 0.12, 0.14)
    } else if (q === 'medium') {
      this.animateWaves = true
      this.waterMat.alpha = 0.84
      this.waterMat.specularColor = new Color3(0.32, 0.38, 0.42)
    } else {
      this.animateWaves = true
      this.waterMat.alpha = 0.8
      this.waterMat.specularColor = new Color3(0.48, 0.55, 0.6)
    }
  }

  private buildRiverAndBanks(scene: Scene): { water: Mesh; banks: Mesh } {
    const segments = 120
    const zStart = -620
    const zEnd = 620

    const wPos: number[] = []
    const wUvs: number[] = []
    const wIdx: number[] = []

    const bPos: number[] = []
    const bUvs: number[] = []
    const bIdx: number[] = []

    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const z = zStart + (zEnd - zStart) * t

      const centerX =
        290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
      const halfWidth = 17 + Math.sin(z * 0.014) * 3.5

      const leftX = centerX - halfWidth
      const rightX = centerX + halfWidth

      const hCenter = this.getHeightAt(centerX, z)
      const hLeft = this.getHeightAt(leftX, z)
      const hRight = this.getHeightAt(rightX, z)
      const waterY = Math.max(0.32, Math.max(hCenter, (hLeft + hRight) * 0.5) + 0.24)

      wPos.push(leftX, waterY, z)
      wPos.push(rightX, waterY, z)
      wUvs.push(0, t * 18)
      wUvs.push(1, t * 18)

      // Wider sandy/stone banks framing both sides of the river
      const bankHalfW = halfWidth + 5.5
      bPos.push(centerX - bankHalfW, waterY - 0.1, z)
      bPos.push(centerX + bankHalfW, waterY - 0.1, z)
      bUvs.push(0, t * 18)
      bUvs.push(1, t * 18)

      if (i < segments) {
        const row0 = i * 2
        const row1 = (i + 1) * 2
        wIdx.push(row0, row1, row0 + 1)
        wIdx.push(row0 + 1, row1, row1 + 1)

        bIdx.push(row0, row1, row0 + 1)
        bIdx.push(row0 + 1, row1, row1 + 1)
      }
    }

    const wNorm: number[] = []
    VertexData.ComputeNormals(wPos, wIdx, wNorm)
    const wVd = new VertexData()
    wVd.positions = wPos
    wVd.indices = wIdx
    wVd.normals = wNorm
    wVd.uvs = wUvs
    const waterMesh = new Mesh('eastValleyRiver', scene)
    wVd.applyToMesh(waterMesh)

    const bNorm: number[] = []
    VertexData.ComputeNormals(bPos, bIdx, bNorm)
    const bVd = new VertexData()
    bVd.positions = bPos
    bVd.indices = bIdx
    bVd.normals = bNorm
    bVd.uvs = bUvs
    const bankMesh = new Mesh('eastValleyRiverBanks', scene)
    bVd.applyToMesh(bankMesh)

    return { water: waterMesh, banks: bankMesh }
  }

  private startFlowAnimation(): void {
    this.animObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (!this.animateWaves) return
      const dt = this.scene.getEngine().getDeltaTime() * 0.001
      this.waterTex.vOffset -= dt * 0.22
      this.waterTex.uOffset += Math.sin(performance.now() * 0.001) * dt * 0.03
    })
  }

  private createWaterTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('waterRippleTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#2694b8'
    ctx.fillRect(0, 0, 256, 256)

    for (let y = 0; y < 256; y += 10) {
      ctx.strokeStyle =
        y % 20 === 0 ? 'rgba(215, 248, 255, 0.42)' : 'rgba(22, 112, 148, 0.35)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (let x = 0; x <= 256; x += 16) {
        const waveY = y + Math.sin((x / 256) * Math.PI * 4 + y * 0.12) * 3.5
        if (x === 0) ctx.moveTo(x, waveY)
        else ctx.lineTo(x, waveY)
      }
      ctx.stroke()
    }

    tex.uScale = 2
    tex.vScale = 2
    tex.update()
    return tex
  }

  dispose(): void {
    if (this.animObserver) {
      this.scene.onBeforeRenderObservable.remove(this.animObserver)
      this.animObserver = null
    }
    this.oceanMesh.dispose()
    this.riverMesh.dispose()
    this.riverBankMesh.dispose()
    this.waterMat.dispose()
    this.waterTex.dispose()
  }
        }
      
