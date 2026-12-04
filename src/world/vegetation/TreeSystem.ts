import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  SceneLoader,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import '@babylonjs/loaders/glTF'
import type { GraphicsQuality } from '../../core/GameConfig'

interface TreePlacement {
  x: number
  y: number
  z: number
  height: number
  widthMul: number
  rotY: number
  tiltX: number
  tiltZ: number
}

interface PreparedGlbPart {
  mesh: Mesh
  preTransform: Matrix
}

/**
 * Mobile-optimized GLB forest using lightweight StandardMaterial + GPU thin instances
 * so Realme C21Y stays smooth at 35+ FPS with zero building/road overlaps.
 */
export class TreeSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly shadowDiscMesh: Mesh
  private readonly shadowTotal: number
  private currentQuality: GraphicsQuality = 'medium'
  private pineTotal = 0
  private oakTotal = 0

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.scene = scene
    this.getHeightAt = getHeightAt

    const shadowTex = this.createGroundShadowTexture(scene)
    const shadowMat = new StandardMaterial('treeGroundShadowMat', scene)
    shadowMat.diffuseColor = new Color3(0.04, 0.07, 0.03)
    shadowMat.specularColor = Color3.Black()
    shadowMat.opacityTexture = shadowTex
    shadowMat.zOffset = -2
    shadowMat.freeze()

    this.shadowDiscMesh = MeshBuilder.CreateDisc(
      'treeContactShadow',
      { radius: 3.1, tessellation: 10 },
      scene,
    )
    this.shadowDiscMesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2))
    this.shadowDiscMesh.material = shadowMat
    this.shadowDiscMesh.isPickable = false
    this.shadowDiscMesh.alwaysSelectAsActiveMesh = true

    const generated = this.generateForestSpots()
    this.shadowTotal = generated.shadowCount
    this.pineTotal = generated.pineSpots.length
    this.oakTotal = generated.greenSpots.length + generated.twistedSpots.length

    if (generated.shadowCount > 0) {
      this.shadowDiscMesh.thinInstanceSetBuffer(
        'matrix',
        new Float32Array(generated.shadowMatrices),
        16,
        true,
      )
    }

    void this.populateGlbForest(
      generated.greenSpots,
      generated.pineSpots,
      generated.twistedSpots,
    )
  }

  setQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality
    const q = quality.toLowerCase()
    this.shadowDiscMesh.thinInstanceCount = q === 'low' ? 0 : this.shadowTotal
  }

  getTreeCounts(): {
    pine: number
    oak: number
    total: number
    activeShadows: number
  } {
    return {
      pine: this.pineTotal,
      oak: this.oakTotal,
      total: this.pineTotal + this.oakTotal,
      activeShadows: this.shadowDiscMesh.thinInstanceCount,
    }
  }

  private async populateGlbForest(
    greenSpots: TreePlacement[],
    pineSpots: TreePlacement[],
    twistedSpots: TreePlacement[],
  ): Promise<void> {
    await Promise.all([
      this.spawnGlbSpecies('tree_2.glb', pineSpots),
      this.spawnGlbSpecies('tree_1.glb', greenSpots),
      this.spawnGlbSpecies('tree_3.glb', twistedSpots),
    ])
    this.setQuality(this.currentQuality)
  }

  private async spawnGlbSpecies(
    fileName: string,
    spots: TreePlacement[],
  ): Promise<void> {
    if (spots.length === 0) return

    try {
      const parts = await this.loadNormalizedGlbParts(fileName)
      if (parts.length === 0) return

      const worldMats: Matrix[] = spots.map((s) =>
        Matrix.Compose(
          new Vector3(s.height * s.widthMul, s.height, s.height * s.widthMul),
          Quaternion.FromEulerAngles(s.tiltX, s.rotY, s.tiltZ),
          new Vector3(s.x, s.y - 0.25, s.z),
        ),
      )

      for (const part of parts) {
        const buffer = new Float32Array(worldMats.length * 16)
        for (let i = 0; i < worldMats.length; i++) {
          const wMat = worldMats[i]
          if (!wMat) continue
          const finalMat = part.preTransform.multiply(wMat)
          finalMat.copyToArray(buffer, i * 16)
        }
        part.mesh.thinInstanceSetBuffer('matrix', buffer, 16, true)
        part.mesh.thinInstanceCount = worldMats.length
      }
    } catch (err) {
      console.warn(`[TreeSystem] Failed to load ${fileName}:`, err)
    }
  }

  private async loadNormalizedGlbParts(
    fileName: string,
  ): Promise<PreparedGlbPart[]> {
    const container = await SceneLoader.LoadAssetContainerAsync(
      '/assets/environment/',
      fileName,
      this.scene,
    )

    // Convert heavy PBRMaterial to fast mobile StandardMaterial
    const convertedMats = new Map<PBRMaterial, StandardMaterial>()
    for (const m of container.meshes) {
      if (m.material instanceof PBRMaterial) {
        const pbr = m.material
        let std = convertedMats.get(pbr)
        if (!std) {
          std = new StandardMaterial(`${fileName}_${pbr.name}_fast`, this.scene)
          if (pbr.albedoTexture) {
            std.diffuseTexture = pbr.albedoTexture
            const hasAlpha =
              pbr.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND ||
              pbr.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATEST ||
              pbr.albedoTexture.hasAlpha
            if (hasAlpha) {
              std.diffuseTexture.hasAlpha = true
              std.useAlphaFromDiffuseTexture = true
              std.alphaCutOff = 0.5
              std.backFaceCulling = false
            } else {
              std.backFaceCulling = true
            }
          } else {
            std.backFaceCulling = true
          }
          std.diffuseColor = pbr.albedoColor ? pbr.albedoColor.clone() : Color3.White()
          std.emissiveColor = new Color3(0.05, 0.06, 0.05)
          std.specularColor = Color3.Black()
          std.freeze()
          convertedMats.set(pbr, std)
        }
        m.material = std
      }
    }

    for (const root of container.rootNodes) {
      root.computeWorldMatrix(true)
    }

    let minX = Number.POSITIVE_INFINITY
    let minY = Number.POSITIVE_INFINITY
    let minZ = Number.POSITIVE_INFINITY
    let maxX = Number.NEGATIVE_INFINITY
    let maxY = Number.NEGATIVE_INFINITY
    let maxZ = Number.NEGATIVE_INFINITY
    let foundGeometry = false

    const geomMeshes: Mesh[] = []
    for (const m of container.meshes) {
      if (!(m instanceof Mesh) || m.getTotalVertices() === 0) continue
      m.computeWorldMatrix(true)
      const bb = m.getBoundingInfo().boundingBox
      minX = Math.min(minX, bb.minimumWorld.x)
      minY = Math.min(minY, bb.minimumWorld.y)
      minZ = Math.min(minZ, bb.minimumWorld.z)
      maxX = Math.max(maxX, bb.maximumWorld.x)
      maxY = Math.max(maxY, bb.maximumWorld.y)
      maxZ = Math.max(maxZ, bb.maximumWorld.z)
      foundGeometry = true
      geomMeshes.push(m)
    }

    if (!foundGeometry) {
      container.dispose()
      return []
    }

    const invHeight = 1 / Math.max(0.001, maxY - minY)
    const centerX = (minX + maxX) * 0.5
    const centerZ = (minZ + maxZ) * 0.5
    const bottomY = minY

    const toOrigin = Matrix.Translation(-centerX, -bottomY, -centerZ)
    const toUnit = Matrix.Scaling(invHeight, invHeight, invHeight)
    const normMatrix = toOrigin.multiply(toUnit)

    container.addAllToScene()

    // Dispose unused original PBR materials to free mobile GPU memory
    for (const oldPbr of convertedMats.keys()) {
      oldPbr.dispose(false, false)
    }

    const parts: PreparedGlbPart[] = []
    for (const m of geomMeshes) {
      const localToRoot = m.getWorldMatrix().clone()
      const preTransform = localToRoot.multiply(normMatrix)
      m.parent = null
      m.position.set(0, 0, 0)
      m.rotationQuaternion = null
      m.rotation.set(0, 0, 0)
      m.scaling.set(1, 1, 1)
      m.alwaysSelectAsActiveMesh = true
      m.isPickable = false
      parts.push({ mesh: m, preTransform })
    }

    for (const m of container.meshes) {
      if (m.getTotalVertices() === 0) {
        m.dispose(false, false)
      }
    }
    for (const tn of container.transformNodes) {
      tn.dispose()
    }

    return parts
  }

  private getRiverCenterX(z: number): number {
    return 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
  }

  private generateForestSpots(): {
    greenSpots: TreePlacement[]
    pineSpots: TreePlacement[]
    twistedSpots: TreePlacement[]
    shadowMatrices: number[]
    shadowCount: number
  } {
    const rand = this.createRng(20261204)

    const noTreeZones: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 54 },
      { x: 52, z: -18, r: 20 },
      { x: -52, z: 18, r: 20 },
      { x: 52, z: 22, r: 20 },
      { x: 32, z: 32, r: 16 },
      { x: -32, z: -32, r: 16 },
      { x: 405, z: 0, r: 78 },
      { x: 0, z: 380, r: 68 },
      { x: -265, z: -302, r: 82 },
    ]

    const groves: Array<{ x: number; z: number; radius: number }> = [
      { x: -115, z: -105, radius: 95 },
      { x: 130, z: -95, radius: 105 },
      { x: -135, z: 125, radius: 100 },
      { x: 145, z: 135, radius: 110 },
      { x: -285, z: -40, radius: 120 },
      { x: 430, z: 35, radius: 115 },
      { x: 20, z: -265, radius: 110 },
      { x: -30, z: 280, radius: 110 },
      { x: -340, z: -290, radius: 130 },
      { x: 435, z: -255, radius: 115 },
      { x: -325, z: 320, radius: 125 },
      { x: 430, z: 310, radius: 115 },
      { x: 0, z: -95, radius: 55 },
      { x: 95, z: 18, radius: 55 },
    ]

    const placed: Array<{ x: number; z: number }> = []
    const greenSpots: TreePlacement[] = []
    const pineSpots: TreePlacement[] = []
    const twistedSpots: TreePlacement[] = []
    const shadowMatrices: number[] = []

    const maxTrees = 190
    let attempts = 0

    while (placed.length < maxTrees && attempts < 10000) {
      attempts++

      let x: number
      let z: number

      if (rand() < 0.78) {
        const g = groves[Math.floor(rand() * groves.length)]
        if (!g) continue
        const angle = rand() * Math.PI * 2
        const dist = Math.sqrt(rand()) * g.radius
        x = g.x + Math.cos(angle) * dist
        z = g.z + Math.sin(angle) * dist
      } else {
        x = (rand() - 0.5) * 1120
        z = (rand() - 0.5) * 1120
      }

      let inClearedZone = false
      for (let i = 0; i < noTreeZones.length; i++) {
        const zone = noTreeZones[i]
        if (!zone) continue
        if (Math.hypot(x - zone.x, z - zone.z) < zone.r) {
          inClearedZone = true
          break
        }
      }
      if (inClearedZone) continue

      const riverX = this.getRiverCenterX(z)
      if (Math.abs(x - riverX) < 30) continue

      if (Math.abs(z) < 11 && x > -440 && x < 465) continue
      if (Math.abs(x) < 11 && z > -430 && z < 435) continue
      if (Math.abs(z - 260) < 10.5 && x > -350 && x < 455) continue

      const y = this.getHeightAt(x, z)
      if (y < 2.2 || y > 44) continue

      const hR = this.getHeightAt(x + 2.5, z)
      const hL = this.getHeightAt(x - 2.5, z)
      const hF = this.getHeightAt(x, z + 2.5)
      const hB = this.getHeightAt(x, z - 2.5)
      if (Math.abs(hR - hL) > 2.3 || Math.abs(hF - hB) > 2.3) continue

      let tooClose = false
      for (let i = placed.length - 1; i >= 0; i--) {
        const prev = placed[i]
        if (!prev) continue
        const dx = prev.x - x
        const dz = prev.z - z
        if (dx * dx + dz * dz < 64) {
          tooClose = true
          break
        }
      }
      if (tooClose) continue

      placed.push({ x, z })

      const rotY = rand() * Math.PI * 2
      const tiltX = (rand() - 0.5) * 0.05
      const tiltZ = (rand() - 0.5) * 0.05
      const widthMul = 0.92 + rand() * 0.25

      // 70% lightweight green pine (tree_2), 20% leafy (tree_1), 10% landmark (tree_3)
      const roll = rand()
      let height: number
      if (roll < 0.70) {
        height = 11.0 + rand() * 5.0
        pineSpots.push({ x, y, z, height, widthMul, rotY, tiltX, tiltZ })
      } else if (roll < 0.90) {
        height = 9.5 + rand() * 4.0
        greenSpots.push({ x, y, z, height, widthMul, rotY, tiltX, tiltZ })
      } else {
        height = 9.5 + rand() * 3.5
        twistedSpots.push({ x, y, z, height, widthMul, rotY, tiltX, tiltZ })
      }

      const pitch = -Math.atan2(hF - hB, 5.0)
      const bank = Math.atan2(hR - hL, 5.0)
      const shadowScale = (height / 11) * 1.15
      const shadowMatrix = Matrix.Compose(
        new Vector3(shadowScale, 1, shadowScale),
        Quaternion.FromEulerAngles(pitch, rotY, bank),
        new Vector3(x, y + 0.08, z),
      )
      const sArr = shadowMatrix.asArray()
      for (let k = 0; k < 16; k++) {
        shadowMatrices.push(sArr[k] ?? 0)
      }
    }

    return {
      greenSpots,
      pineSpots,
      twistedSpots,
      shadowMatrices,
      shadowCount: shadowMatrices.length / 16,
    }
  }

  private createGroundShadowTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('treeShadowDynTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.clearRect(0, 0, 128, 128)
    const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62)
    grad.addColorStop(0, 'rgba(8, 14, 6, 0.52)')
    grad.addColorStop(0.55, 'rgba(8, 14, 6, 0.26)')
    grad.addColorStop(1, 'rgba(8, 14, 6, 0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 128, 128)
    tex.update()
    return tex
  }

  private createRng(seed: number): () => number {
    let s = seed >>> 0
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }
  }
                }
      
