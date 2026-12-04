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
 * Curated 50-tree GLB landmark forest placed at key tactical spots
 * (HQ, Bridges, Village, Port, Airfield, Highways) for smooth 35+ mobile FPS.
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

    const curated = this.buildCurated50Trees()
    this.shadowTotal = curated.shadowCount
    this.pineTotal = curated.pineSpots.length
    this.oakTotal = curated.greenSpots.length + curated.twistedSpots.length

    if (curated.shadowCount > 0) {
      this.shadowDiscMesh.thinInstanceSetBuffer(
        'matrix',
        new Float32Array(curated.shadowMatrices),
        16,
        true,
      )
    }

    void this.populateGlbForest(
      curated.greenSpots,
      curated.pineSpots,
      curated.twistedSpots,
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
      this.spawnGlbSpecies('tree_2.glb', pineSpots, true),
      this.spawnGlbSpecies('tree_1.glb', greenSpots, false),
      this.spawnGlbSpecies('tree_3.glb', twistedSpots, false),
    ])
    this.setQuality(this.currentQuality)
  }

  private async spawnGlbSpecies(
    fileName: string,
    spots: TreePlacement[],
    brightenPine: boolean,
  ): Promise<void> {
    if (spots.length === 0) return

    try {
      const parts = await this.loadNormalizedGlbParts(fileName, brightenPine)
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
    brightenPine: boolean,
  ): Promise<PreparedGlbPart[]> {
    const container = await SceneLoader.LoadAssetContainerAsync(
      '/assets/environment/',
      fileName,
      this.scene,
    )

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

          const baseCol = pbr.albedoColor ? pbr.albedoColor.clone() : Color3.White()
          if (brightenPine) {
            // Lift dark pine foliage into natural fresh green
            std.diffuseColor = new Color3(
              Math.min(1, baseCol.r * 1.15),
              Math.min(1, baseCol.g * 1.38),
              Math.min(1, baseCol.b * 1.12),
            )
            std.emissiveColor = new Color3(0.08, 0.18, 0.08)
          } else {
            std.diffuseColor = baseCol
            std.emissiveColor = new Color3(0.07, 0.09, 0.07)
          }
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

  private buildCurated50Trees(): {
    greenSpots: TreePlacement[]
    pineSpots: TreePlacement[]
    twistedSpots: TreePlacement[]
    shadowMatrices: number[]
    shadowCount: number
  } {
    // 50 hand-picked tactical landmark spots (34 Pine + 10 Leafy + 6 Twisted)
    const specs: Array<{ type: 'pine' | 'green' | 'twisted'; x: number; z: number; h: number; rot: number }> = [
      // --- Command HQ Outskirts (10 trees) ---
      { type: 'pine', x: 74, z: -34, h: 13.5, rot: 0.4 },
      { type: 'pine', x: -74, z: -32, h: 14.0, rot: 1.8 },
      { type: 'pine', x: 76, z: 42, h: 13.0, rot: 2.5 },
      { type: 'pine', x: -72, z: 40, h: 14.2, rot: 0.9 },
      { type: 'pine', x: 24, z: -68, h: 12.8, rot: 1.3 },
      { type: 'pine', x: -24, z: 68, h: 13.4, rot: 2.9 },
      { type: 'green', x: -70, z: -12, h: 10.5, rot: 0.6 },
      { type: 'green', x: 78, z: -8, h: 11.0, rot: 2.1 },
      { type: 'twisted', x: 38, z: -62, h: 10.5, rot: 1.1 },
      { type: 'twisted', x: -38, z: 62, h: 11.0, rot: 2.4 },

      // --- Main East Highway & North Bridge Approach (10 trees) ---
      { type: 'pine', x: 128, z: -24, h: 14.5, rot: 0.2 },
      { type: 'pine', x: 138, z: 26, h: 13.2, rot: 1.7 },
      { type: 'pine', x: 188, z: -28, h: 15.0, rot: 2.8 },
      { type: 'pine', x: 194, z: 28, h: 13.8, rot: 0.8 },
      { type: 'pine', x: 238, z: -26, h: 14.2, rot: 1.9 },
      { type: 'pine', x: 236, z: 28, h: 13.5, rot: 2.2 },
      { type: 'green', x: 242, z: -48, h: 10.8, rot: 0.5 },
      { type: 'green', x: 342, z: 32, h: 11.2, rot: 1.4 },
      { type: 'twisted', x: 244, z: 46, h: 10.8, rot: 2.7 },
      { type: 'pine', x: 340, z: -34, h: 14.0, rot: 0.9 },

      // --- East Village Surroundings (8 trees) ---
      { type: 'pine', x: 360, z: -64, h: 14.5, rot: 1.2 },
      { type: 'pine', x: 456, z: -56, h: 13.8, rot: 2.3 },
      { type: 'pine', x: 472, z: -6, h: 14.2, rot: 0.7 },
      { type: 'pine', x: 468, z: 54, h: 13.5, rot: 1.8 },
      { type: 'pine', x: 374, z: 74, h: 14.0, rot: 2.9 },
      { type: 'green', x: 476, z: 22, h: 11.0, rot: 0.4 },
      { type: 'green', x: 346, z: 62, h: 10.6, rot: 1.6 },
      { type: 'twisted', x: 454, z: 72, h: 11.2, rot: 2.1 },

      // --- South Bridge & South Supply Port Outskirts (8 trees) ---
      { type: 'pine', x: 222, z: 234, h: 14.0, rot: 0.5 },
      { type: 'pine', x: 228, z: 288, h: 13.5, rot: 1.9 },
      { type: 'pine', x: 346, z: 232, h: 14.4, rot: 2.6 },
      { type: 'pine', x: 350, z: 288, h: 13.8, rot: 0.8 },
      { type: 'pine', x: -72, z: 342, h: 14.6, rot: 1.3 },
      { type: 'pine', x: 74, z: 346, h: 13.9, rot: 2.2 },
      { type: 'green', x: -64, z: 316, h: 11.0, rot: 0.9 },
      { type: 'twisted', x: 68, z: 318, h: 10.6, rot: 2.5 },

      // --- NorthWest Airfield & West/North Highways (14 trees) ---
      { type: 'pine', x: -185, z: -270, h: 14.8, rot: 0.3 },
      { type: 'pine', x: -240, z: -242, h: 13.6, rot: 1.5 },
      { type: 'pine', x: -310, z: -248, h: 14.2, rot: 2.7 },
      { type: 'pine', x: -354, z: -315, h: 15.0, rot: 0.6 },
      { type: 'pine', x: -260, z: -362, h: 14.0, rot: 1.8 },
      { type: 'pine', x: -155, z: -24, h: 13.8, rot: 2.4 },
      { type: 'pine', x: -162, z: 28, h: 14.4, rot: 0.9 },
      { type: 'pine', x: -280, z: -26, h: 13.5, rot: 1.7 },
      { type: 'pine', x: -275, z: 32, h: 14.2, rot: 2.8 },
      { type: 'pine', x: -26, z: -165, h: 14.6, rot: 0.4 },
      { type: 'green', x: 28, z: -175, h: 11.2, rot: 1.6 },
      { type: 'green', x: -28, z: 165, h: 10.8, rot: 2.3 },
      { type: 'green', x: 30, z: 172, h: 11.0, rot: 0.7 },
      { type: 'twisted', x: -195, z: -348, h: 11.4, rot: 1.9 },
    ]

    const greenSpots: TreePlacement[] = []
    const pineSpots: TreePlacement[] = []
    const twistedSpots: TreePlacement[] = []
    const shadowMatrices: number[] = []

    for (const s of specs) {
      const y = this.getHeightAt(s.x, s.z)
      if (y < 0.8) continue

      const item: TreePlacement = {
        x: s.x,
        y,
        z: s.z,
        height: s.h,
        widthMul: 1.0,
        rotY: s.rot,
        tiltX: 0,
        tiltZ: 0,
      }

      if (s.type === 'pine') pineSpots.push(item)
      else if (s.type === 'green') greenSpots.push(item)
      else twistedSpots.push(item)

      const hR = this.getHeightAt(s.x + 2.5, s.z)
      const hL = this.getHeightAt(s.x - 2.5, s.z)
      const hF = this.getHeightAt(s.x, s.z + 2.5)
      const hB = this.getHeightAt(s.x, s.z - 2.5)
      const pitch = -Math.atan2(hF - hB, 5.0)
      const bank = Math.atan2(hR - hL, 5.0)
      const shadowScale = (s.h / 11) * 1.15
      const shadowMatrix = Matrix.Compose(
        new Vector3(shadowScale, 1, shadowScale),
        Quaternion.FromEulerAngles(pitch, s.rot, bank),
        new Vector3(s.x, y + 0.08, s.z),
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
        }
          
