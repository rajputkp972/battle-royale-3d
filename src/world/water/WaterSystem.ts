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
 * Separate seamless Ocean + East Valley River with shoreline foam
 * and bridge-cleared sandy riverbanks at 60 FPS on mobile.
 */
export class WaterSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly oceanMesh: Mesh
  private readonly riverMesh: Mesh
  private readonly riverBankMesh: Mesh
  private readonly oceanMat: StandardMaterial
  private readonly riverMat: StandardMaterial
  private readonly oceanTex: DynamicTexture
  private readonly riverTex: DynamicTexture
  private animObserver: Observer<Scene> | null = null
  private animateWaves = true

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.scene = scene
    this.getHeightAt = getHeightAt

    this.oceanTex = this.createOceanWaterTexture(scene)
    this.riverTex = this.createRiverWaterTexture(scene)
    const sandTex = this.createSandyBankTexture(scene)

    // Seamless deep ocean material (no horizontal shore stripes)
    this.oceanMat = new StandardMaterial('islandOceanMat', scene)
    this.oceanMat.diffuseTexture = this.oceanTex
    this.oceanMat.diffuseColor = new Color3(0.75, 0.92, 1.0)
    this.oceanMat.emissiveColor = new Color3(0.06, 0.24, 0.38)
    this.oceanMat.specularColor = new Color3(0.42, 0.5, 0.56)
    this.oceanMat.specularPower = 44
    this.oceanMat.alpha = 0.9
    this.oceanMat.backFaceCulling = false
    this.oceanMat.zOffset = -3

    // Foamy-edge river material
    this.riverMat = new StandardMaterial('islandRiverMat', scene)
    this.riverMat.diffuseTexture = this.riverTex
    this.riverMat.diffuseColor = new Color3(0.85, 0.96, 1.0)
    this.riverMat.emissiveColor = new Color3(0.08, 0.28, 0.42)
    this.riverMat.specularColor = new Color3(0.5, 0.58, 0.64)
    this.riverMat.specularPower = 36
    this.riverMat.alpha = 0.88
    this.riverMat.backFaceCulling = false
    this.riverMat.zOffset = -3

    const bankMat = new StandardMaterial('riverSandyBankMat', scene)
    bankMat.diffuseTexture = sandTex
    bankMat.diffuseColor = new Color3(0.95, 0.88, 0.72)
    bankMat.specularColor = new Color3(0.05, 0.05, 0.04)
    bankMat.backFaceCulling = false
    bankMat.zOffset = -2

    // 1. Surrounding Ocean around the 1300m island
    this.oceanMesh = MeshBuilder.CreateGround(
      'islandOcean',
      { width: 2800, height: 2800, subdivisions: 12 },
      scene,
    )
    this.oceanMesh.position.y = 0.25
    this.oceanMesh.material = this.oceanMat
    this.oceanMesh.isPickable = false

    // 2. Continuous River + Bridge-Safe Sandy Riverbanks
    const built = this.buildRiverAndBanks(scene)
    this.riverMesh = built.water
    this.riverMesh.material = this.riverMat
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
      this.riverMat.alpha = 0.94
      this.oceanMat.alpha = 0.95
      this.riverMat.specularColor = new Color3(0.12, 0.14, 0.16)
      this.oceanMat.specularColor = new Color3(0.12, 0.14, 0.16)
    } else if (q === 'medium') {
      this.animateWaves = true
      this.riverMat.alpha = 0.88
      this.oceanMat.alpha = 0.9
      this.riverMat.specularColor = new Color3(0.35, 0.42, 0.48)
      this.oceanMat.specularColor = new Color3(0.32, 0.38, 0.44)
    } else {
      this.animateWaves = true
      this.riverMat.alpha = 0.85
      this.oceanMat.alpha = 0.88
      this.riverMat.specularColor = new Color3(0.52, 0.6, 0.66)
      this.oceanMat.specularColor = new Color3(0.45, 0.52, 0.58)
    }
  }

  private buildRiverAndBanks(scene: Scene): { water: Mesh; banks: Mesh } {
    const segments = 150
    const zStart = -630
    const zEnd = 630
    const bridgeZs = [0, 260]

    const rawHeights: number[] = []
    const centerXs: number[] = []
    const halfWidths: number[] = []

    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const z = zStart + (zEnd - zStart) * t
      const centerX = 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
      const halfWidth = 18 + Math.sin(z * 0.014) * 3.5

      let maxBedY = 0.35
      for (let s = -4; s <= 4; s++) {
        const sampleX = centerX + (s / 4) * (halfWidth * 0.9)
        const h = this.getHeightAt(sampleX, z)
        if (h > maxBedY) maxBedY = h
      }

      centerXs.push(centerX)
      halfWidths.push(halfWidth)
      rawHeights.push(maxBedY + 0.65)
    }

    const smooth1: number[] = []
    for (let i = 0; i <= segments; i++) {
      const h0 = rawHeights[Math.max(0, i - 1)] ?? 0.8
      const h1 = rawHeights[i] ?? 0.8
      const h2 = rawHeights[Math.min(segments, i + 1)] ?? 0.8
      smooth1.push(Math.max(h1, (h0 + h1 + h2) / 3))
    }
    const smoothHeights: number[] = []
    for (let i = 0; i <= segments; i++) {
      const h0 = smooth1[Math.max(0, i - 1)] ?? 0.8
      const h1 = smooth1[i] ?? 0.8
      const h2 = smooth1[Math.min(segments, i + 1)] ?? 0.8
      smoothHeights.push(Math.max(h1, (h0 + h1 + h2) / 3))
    }

    const wPos: number[] = []
    const wUvs: number[] = []
    const wIdx: number[] = []

    const bPos: number[] = []
    const bUvs: number[] = []
    const bIdx: number[] = []

    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const z = zStart + (zEnd - zStart) * t
      const centerX = centerXs[i] ?? 290
      const halfWidth = halfWidths[i] ?? 18
      const waterY = smoothHeights[i] ?? 0.8

      const waterL = centerX - halfWidth
      const waterR = centerX + halfWidth

      wPos.push(waterL, waterY, z)
      wPos.push(waterR, waterY, z)
      wUvs.push(0, t * 22)
      wUvs.push(1, t * 22)

      // Keep banks low under the twin bridges (z = 0 & z = 260) so ramps never clip
      let nearBridge = false
      for (let b = 0; b < bridgeZs.length; b++) {
        const bz = bridgeZs[b] ?? 0
        if (Math.abs(z - bz) < 16) {
          nearBridge = true
          break
        }
      }

      const bankLift = nearBridge ? 0.04 : 0.25
      const outerL = waterL - 9.5
      const innerL = waterL + 1.5
      const innerR = waterR - 1.5
      const outerR = waterR + 9.5

      const outerLY = nearBridge
        ? waterY + 0.05
        : Math.max(waterY + bankLift, this.getHeightAt(outerL, z) + 0.18)
      const outerRY = nearBridge
        ? waterY + 0.05
        : Math.max(waterY + bankLift, this.getHeightAt(outerR, z) + 0.18)

      bPos.push(outerL, outerLY, z)
      bPos.push(innerL, waterY - 0.16, z)
      bPos.push(innerR, waterY - 0.16, z)
      bPos.push(outerR, outerRY, z)

      bUvs.push(0, t * 26)
      bUvs.push(0.35, t * 26)
      bUvs.push(0.65, t * 26)
      bUvs.push(1, t * 26)

      if (i < segments) {
        const wRow0 = i * 2
        const wRow1 = (i + 1) * 2
        wIdx.push(wRow0, wRow1, wRow0 + 1)
        wIdx.push(wRow0 + 1, wRow1, wRow1 + 1)

        const bRow0 = i * 4
        const bRow1 = (i + 1) * 4
        for (let col = 0; col < 3; col++) {
          bIdx.push(bRow0 + col, bRow1 + col, bRow0 + col + 1)
          bIdx.push(bRow0 + col + 1, bRow1 + col, bRow1 + col + 1)
        }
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
      this.riverTex.vOffset -= dt * 0.24
      this.oceanTex.uOffset += dt * 0.02
      this.oceanTex.vOffset -= dt * 0.02
    })
  }

  private createOceanWaterTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('oceanRippleTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#156a94'
    ctx.fillRect(0, 0, 256, 256)

    for (let y = 0; y < 256; y += 16) {
      ctx.strokeStyle =
        y % 32 === 0 ? 'rgba(180, 235, 255, 0.24)' : 'rgba(8, 48, 74, 0.28)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (let x = 0; x <= 256; x += 16) {
        const waveY = y + Math.sin((x / 256) * Math.PI * 2 + y * 0.08) * 4
        if (x === 0) ctx.moveTo(x, waveY)
        else ctx.lineTo(x, waveY)
      }
      ctx.stroke()
    }

    tex.uScale = 24
    tex.vScale = 24
    tex.update()
    return tex
  }

  private createRiverWaterTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('waterRippleTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()

    const grad = ctx.createLinearGradient(0, 0, 256, 0)
    grad.addColorStop(0.0, '#d8f7ff')
    grad.addColorStop(0.09, '#57c4e5')
    grad.addColorStop(0.28, '#1a7fa8')
    grad.addColorStop(0.5, '#12648a')
    grad.addColorStop(0.72, '#1a7fa8')
    grad.addColorStop(0.91, '#57c4e5')
    grad.addColorStop(1.0, '#d8f7ff')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 256, 256)

    for (let y = 0; y < 256; y += 12) {
      ctx.strokeStyle =
        y % 24 === 0 ? 'rgba(235, 252, 255, 0.45)' : 'rgba(10, 58, 86, 0.32)'
      ctx.lineWidth = 2.5
      ctx.beginPath()
      for (let x = 0; x <= 256; x += 16) {
        const waveY = y + Math.sin((x / 256) * Math.PI * 4 + y * 0.14) * 3.5
        if (x === 0) ctx.moveTo(x, waveY)
        else ctx.lineTo(x, waveY)
      }
      ctx.stroke()
    }

    tex.update()
    return tex
  }

  private createSandyBankTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('riverSandTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#c8b282'
    ctx.fillRect(0, 0, 128, 128)

    let s = 334455
    for (let i = 0; i < 650; i++) {
      s = (s * 1664525 + 1013904223) >>> 0
      const x = s % 128
      s = (s * 1664525 + 1013904223) >>> 0
      const y = s % 128
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,245,215,0.28)' : 'rgba(115,92,58,0.26)'
      ctx.fillRect(x, y, 2, 2)
    }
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
    this.oceanMat.dispose()
    this.riverMat.dispose()
    this.oceanTex.dispose()
    this.riverTex.dispose()
  }
      }
      
