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
 * 100% GLB Forest with 4-Quadrant Frustum Culling (240 total trees):
 * - 30 detailed heavy GLB trees (tree_1.glb + tree_3.glb) at landmarks & groves
 * - 210 lightweight green pine GLB trees (tree_2.glb) spread across open grounds for cover
 */
export class TreeSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly shadowDiscMesh: Mesh
  private readonly shadowTotal: number
  private readonly pineTotal: number
  private readonly heavyTotal: number
  private currentQuality: GraphicsQuality = 'medium'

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
      { radius: 3.0, tessellation: 10 },
      scene,
    )
    this.shadowDiscMesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2))
    this.shadowDiscMesh.material = shadowMat
    this.shadowDiscMesh.isPickable = false
    this.shadowDiscMesh.alwaysSelectAsActiveMesh = true

    const forest = this.generateGlbForest()
    this.pineTotal = forest.pineSpots.length
    this.heavyTotal = forest.leafySpots.length + forest.twistedSpots.length
    this.shadowTotal = forest.shadowCount

    if (forest.shadowCount > 0) {
      this.shadowDiscMesh.thinInstanceSetBuffer(
        'matrix',
        new Float32Array(forest.shadowMatrices),
        16,
        true,
      )
    }

    void this.populateGlbForest(
      forest.pineSpots,
      forest.leafySpots,
      forest.twistedSpots,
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
      oak: this.heavyTotal,
      total: this.pineTotal + this.heavyTotal,
      activeShadows: this.shadowDiscMesh.thinInstanceCount,
    }
  }

  private async populateGlbForest(
    pineSpots: TreePlacement[],
    leafySpots: TreePlacement[],
    twistedSpots: TreePlacement[],
  ): Promise<void> {
    await Promise.all([
      this.spawnGlbSpecies('tree_2.glb', pineSpots, true),
      this.spawnGlbSpecies('tree_1.glb', leafySpots, false),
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

      const buckets: TreePlacement[][] = [[], [], [], []]
      for (const s of spots) {
        const idx = (s.x >= 0 ? 1 : 0) + (s.z >= 0 ? 2 : 0)
        buckets[idx]?.push(s)
      }
      const activeQuads = buckets.filter((b) => b.length > 0)

      for (const part of parts) {
        const quadMeshes: Mesh[] = activeQuads.map((_, qi) => {
          if (qi === 0) return part.mesh
          const cloned = part.mesh.clone(`${part.mesh.name}_q${qi}`, null, true)
          cloned.isPickable = false
          cloned.alwaysSelectAsActiveMesh = false
          return cloned
        })

        for (let qi = 0; qi < activeQuads.length; qi++) {
          const qSpots = activeQuads[qi]
          const qMesh = quadMeshes[qi]
          if (!qSpots || !qMesh) continue

          const buffer = new Float32Array(qSpots.length * 16)
          for (let i = 0; i < qSpots.length; i++) {
            const s = qSpots[i]
            if (!s) continue
            const wMat = Matrix.Compose(
              new Vector3(s.height * s.widthMul, s.height, s.height * s.widthMul),
              Quaternion.FromEulerAngles(s.tiltX, s.rotY, s.tiltZ),
              new Vector3(s.x, s.y - 0.35, s.z),
            )
            part.preTransform.multiply(wMat).copyToArray(buffer, i * 16)
          }

          qMesh.thinInstanceSetBuffer('matrix', buffer, 16, true)
          qMesh.thinInstanceCount = qSpots.length
          qMesh.alwaysSelectAsActiveMesh = false
          qMesh.thinInstanceRefreshBoundingInfo(true)
          qMesh.freezeWorldMatrix()
        }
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
            std.diffuseColor = new Color3(
              Math.min(1, baseCol.r * 1.15),
              Math.min(1, baseCol.g * 1.4),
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
      m.alwaysSelectAsActiveMesh = false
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

  private generateGlbForest(): {
    pineSpots: TreePlacement[]
    leafySpots: TreePlacement[]
    twistedSpots: TreePlacement[]
    shadowMatrices: number[]
    shadowCount: number
  } {
    const rand = this.createRng(20261205)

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
      { x: -120, z: -110, radius: 100 },
      { x: 135, z: -95, radius: 110 },
      { x: -140, z: 130, radius: 105 },
      { x: 145, z: 140, radius: 115 },
      { x: -290, z: -40, radius: 125 },
      { x: 430, z: 30, radius: 115 },
      { x: 20, z: -270, radius: 115 },
      { x: -30, z: 285, radius: 115 },
      { x: -340, z: -290, radius: 130 },
      { x: 435, z: -260, radius: 120 },
      { x: -330, z: 320, radius: 125 },
      { x: 430, z: 310, radius: 120 },
      { x: 0, z: -95, radius: 55 },
      { x: 95, z: 18, radius: 55 },
    ]

    const placed: Array<{ x: number; z: number }> = []
    const pineSpots: TreePlacement[] = []
    const leafySpots: TreePlacement[] = []
    const twistedSpots: TreePlacement[] = []
    const shadowMatrices: number[] = []

    const addShadow = (x: number, y: number, z: number, h: number, rotY: number): void => {
      const hR = this.getHeightAt(x + 2.5, z)
      const hL = this.getHeightAt(x - 2.5, z)
      const hF = this.getHeightAt(x, z + 2.5)
      const hB = this.getHeightAt(x, z - 2.5)
      const shadowScale = (h / 11) * 1.15
      const sm = Matrix.Compose(
        new Vector3(shadowScale, 1, shadowScale),
        Quaternion.FromEulerAngles(-Math.atan2(hF - hB, 5.0), rotY, Math.atan2(hR - hL, 5.0)),
        new Vector3(x, y + 0.08, z),
      ).asArray()
      for (let k = 0; k < 16; k++) shadowMatrices.push(sm[k] ?? 0)
    }

    // 1. Hand-picked landmark trees (kept strictly clear of the river & concrete banks)
    const landmarkHeavy: Array<{ type: 'leafy' | 'twisted'; x: number; z: number; h: number; rot: number }> = [
      { type: 'leafy', x: -70, z: -14, h: 10.8, rot: 0.6 },
      { type: 'leafy', x: 78, z: -10, h: 11.2, rot: 2.1 },
      { type: 'twisted', x: 38, z: -62, h: 10.6, rot: 1.1 },
      { type: 'twisted', x: -38, z: 62, h: 11.0, rot: 2.4 },
      { type: 'leafy', x: 232, z: -42, h: 11.0, rot: 0.5 },
      { type: 'leafy', x: 356, z: 32, h: 11.2, rot: 1.4 },
      { type: 'twisted', x: 234, z: 44, h: 10.8, rot: 2.7 },
      { type: 'leafy', x: 476, z: 22, h: 11.0, rot: 0.4 },
      { type: 'twisted', x: 454, z: 72, h: 11.2, rot: 2.1 },
      { type: 'leafy', x: -64, z: 316, h: 11.0, rot: 0.9 },
      { type: 'twisted', x: 68, z: 318, h: 10.6, rot: 2.5 },
      { type: 'leafy', x: 28, z: -175, h: 11.2, rot: 1.6 },
      { type: 'leafy', x: -28, z: 165, h: 10.8, rot: 2.3 },
      { type: 'twisted', x: -195, z: -348, h: 11.4, rot: 1.9 },
    ]

    for (const s of landmarkHeavy) {
      if (Math.abs(s.x - this.getRiverCenterX(s.z)) < 36) continue
      const y = this.getHeightAt(s.x, s.z)
      if (y < 1.5) continue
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
      if (s.type === 'leafy') leafySpots.push(item)
      else twistedSpots.push(item)
      placed.push({ x: s.x, z: s.z })
      addShadow(s.x, y, s.z, s.h, s.rot)
    }

    const pickSpot = (minDistSq: number): { x: number; y: number; z: number } | null => {
      let x: number
      let z: number
      // Spread 52% of trees across open grounds for player cover, 48% in groves
      if (rand() < 0.48) {
        const g = groves[Math.floor(rand() * groves.length)]
        if (!g) return null
        const angle = rand() * Math.PI * 2
        const dist = Math.sqrt(rand()) * g.radius
        x = g.x + Math.cos(angle) * dist
        z = g.z + Math.sin(angle) * dist
      } else {
        x = (rand() - 0.5) * 1080
        z = (rand() - 0.5) * 1080
      }

      for (const zone of noTreeZones) {
        if (Math.hypot(x - zone.x, z - zone.z) < zone.r) return null
      }
      // Keep 36m clearance from river centerline so NO tree ever spawns in water or on banks
      if (Math.abs(x - this.getRiverCenterX(z)) < 36) return null
      if (Math.abs(z) < 12 && x > -440 && x < 465) return null
      if (Math.abs(x) < 12 && z > -430 && z < 435) return null
      if (Math.abs(z - 260) < 11 && x > -350 && x < 455) return null

      const y = this.getHeightAt(x, z)
      if (y < 2.2 || y > 44) return null

      const hR = this.getHeightAt(x + 2.5, z)
      const hL = this.getHeightAt(x - 2.5, z)
      const hF = this.getHeightAt(x, z + 2.5)
      const hB = this.getHeightAt(x, z - 2.5)
      if (Math.abs(hR - hL) > 2.3 || Math.abs(hF - hB) > 2.3) return null

      for (let i = placed.length - 1; i >= 0; i--) {
        const prev = placed[i]
        if (!prev) continue
        const dx = prev.x - x
        const dz = prev.z - z
        if (dx * dx + dz * dz < minDistSq) return null
      }
      return { x, y, z }
    }

    // 2. Fill remaining heavy GLB trees up to 30 total
    let attempts = 0
    while (leafySpots.length + twistedSpots.length < 30 && attempts < 4000) {
      attempts++
      const pt = pickSpot(100)
      if (!pt) continue
      const rotY = rand() * Math.PI * 2
      const height = 9.8 + rand() * 3.2
      const item: TreePlacement = {
        x: pt.x,
        y: pt.y,
        z: pt.z,
        height,
        widthMul: 0.94 + rand() * 0.18,
        rotY,
        tiltX: (rand() - 0.5) * 0.04,
        tiltZ: (rand() - 0.5) * 0.04,
      }
      if (rand() < 0.65) leafySpots.push(item)
      else twistedSpots.push(item)
      placed.push({ x: pt.x, z: pt.z })
      addShadow(pt.x, pt.y, pt.z, height, rotY)
    }

    // 3. Place 210 lightweight green pine GLB trees (tree_2.glb) across open fields
    attempts = 0
    while (pineSpots.length < 210 && attempts < 14000) {
      attempts++
      const pt = pickSpot(56)
      if (!pt) continue
      const rotY = rand() * Math.PI * 2
      const height = 11.0 + rand() * 5.2
      pineSpots.push({
        x: pt.x,
        y: pt.y,
        z: pt.z,
        height,
        widthMul: 0.92 + rand() * 0.24,
        rotY,
        tiltX: (rand() - 0.5) * 0.05,
        tiltZ: (rand() - 0.5) * 0.05,
      })
      placed.push({ x: pt.x, z: pt.z })
      addShadow(pt.x, pt.y, pt.z, height, rotY)
    }

    return {
      pineSpots,
      leafySpots,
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
      
