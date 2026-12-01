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
 * Procedural Ocean + East Valley River system for the 1300m island.
 * Uses a single shared water material and lightweight UV flow animation
 * so mobile devices stay locked at 60 FPS.
 */
export class WaterSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly oceanMesh: Mesh
  private readonly riverMesh: Mesh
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
    this.waterMat.diffuseColor = new Color3(0.14, 0.46, 0.62)
    this.waterMat.emissiveColor = new Color3(0.03, 0.12, 0.18)
    this.waterMat.specularColor = new Color3(0.32, 0.38, 0.42)
    this.waterMat.specularPower = 48
    this.waterMat.alpha = 0.86
    this.waterMat.backFaceCulling = false
    this.waterMat.zOffset = -1

    // 1. Surrounding Ocean around the 1300m island (sea level y = 0.25m)
    this.oceanMesh = MeshBuilder.CreateGround(
      'islandOcean',
      { width: 2800, height: 2800, subdivisions: 16 },
      scene,
    )
    this.oceanMesh.position.y = 0.25
    this.oceanMesh.material = this.waterMat
    this.oceanMesh.isPickable = false

    // 2. Winding North-to-South River along the East River Valley
    this.riverMesh = this.buildRiverMesh(scene)
    this.riverMesh.material = this.waterMat
    this.riverMesh.isPickable = false

    this.startFlowAnimation()
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    if (q === 'low') {
      this.animateWaves = false
      this.waterMat.alpha = 0.94
      this.waterMat.specularColor = new Color3(0.05, 0.05, 0.05)
    } else if (q === 'medium') {
      this.animateWaves = true
      this.waterMat.alpha = 0.88
      this.waterMat.specularColor = new Color3(0.22, 0.28, 0.32)
    } else {
      this.animateWaves = true
      this.waterMat.alpha = 0.84
      this.waterMat.specularColor = new Color3(0.35, 0.42, 0.46)
    }
  }

  private buildRiverMesh(scene: Scene): Mesh {
    const segments = 120
    const zStart = -620
    const zEnd = 620
    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= segments; i++) {
      const t = i / segments
      const z = zStart + (zEnd - zStart) * t

      // Smooth meandering river path along East Valley (x ≈ +290)
      const centerX =
        290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
      const halfWidth = 17 + Math.sin(z * 0.014) * 3.5

      const leftX = centerX - halfWidth
      const rightX = centerX + halfWidth

      const hCenter = this.getHeightAt(centerX, z)
      const hLeft = this.getHeightAt(leftX, z)
      const hRight = this.getHeightAt(rightX, z)
      const waterY = Math.max(0.28, Math.max(hCenter, (hLeft + hRight) * 0.5) + 0.16)

      positions.push(leftX, waterY, z)
      positions.push(rightX, waterY, z)

      uvs.push(0, t * 24)
      uvs.push(1, t * 24)

      if (i < segments) {
        const row0 = i * 2
        const row1 = (i + 1) * 2
        indices.push(row0, row1, row0 + 1)
        indices.push(row0 + 1, row1, row1 + 1)
      }
    }

    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)

    const vertexData = new VertexData()
    vertexData.positions = positions
    vertexData.indices = indices
    vertexData.normals = normals
    vertexData.uvs = uvs

    const mesh = new Mesh('eastValleyRiver', scene)
    vertexData.applyToMesh(mesh)
    return mesh
  }

  private startFlowAnimation(): void {
    this.animObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (!this.animateWaves) return
      const dt = this.scene.getEngine().getDeltaTime() * 0.001
      this.waterTex.vOffset -= dt * 0.18
      this.waterTex.uOffset += Math.sin(performance.now() * 0.001) * dt * 0.02
    })
  }

  private createWaterTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('waterRippleTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#1c6d8c'
    ctx.fillRect(0, 0, 256, 256)

    for (let y = 0; y < 256; y += 8) {
      ctx.strokeStyle = y % 16 === 0 ? 'rgba(165, 225, 245, 0.24)' : 'rgba(12, 58, 78, 0.25)'
      ctx.lineWidth = 2
      ctx.beginPath()
      for (let x = 0; x <= 256; x += 16) {
        const waveY = y + Math.sin((x / 256) * Math.PI * 4 + y * 0.1) * 3
        if (x === 0) ctx.moveTo(x, waveY)
        else ctx.lineTo(x, waveY)
      }
      ctx.stroke()
    }

    tex.uScale = 18
    tex.vScale = 18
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
    this.waterMat.dispose()
    this.waterTex.dispose()
  }
}
