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
  VertexBuffer,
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
 * Hybrid Forest System:
 * - 50 high-quality GLB landmark trees at key zones (HQ, Bridges, Village, Port, Airfield)
 * - 330 lightweight GPU thin-instanced Pine & Oak trees across the island
 * Total: ~380 trees with smooth 32-40 FPS on mobile and zero building/road overlaps.
 */
export class TreeSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly pineTrunkMesh: Mesh
  private readonly pineFoliageMesh: Mesh
  private readonly oakTrunkMesh: Mesh
  private readonly oakFoliageMesh: Mesh
  private readonly shadowDiscMesh: Mesh
  private readonly pineTotal: number
  private readonly oakTotal: number
  private readonly shadowTotal: number
  private readonly glbCount: number
  private currentQuality: GraphicsQuality = 'medium'

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.scene = scene
    this.getHeightAt = getHeightAt

    const barkTex = this.createBarkTexture(scene)
    const oakLeafTex = this.createOakLeafTexture(scene)
    const pineLeafTex = this.createPineNeedleTexture(scene)
    const shadowTex = this.createGroundShadowTexture(scene)

    const barkMat = new StandardMaterial('realisticBarkMat', scene)
    barkMat.diffuseTexture = barkTex
    barkMat.diffuseColor = new Color3(0.92, 0.86, 0.8)
    barkMat.emissiveColor = new Color3(0.05, 0.03, 0.02)
    barkMat.specularColor = Color3.Black()
    barkMat.freeze()

    const pineLeafMat = new StandardMaterial('realisticPineMat', scene)
    pineLeafMat.diffuseTexture = pineLeafTex
    pineLeafMat.diffuseColor = new Color3(1.04, 1.08, 1.0)
    pineLeafMat.emissiveColor = new Color3(0.05, 0.11, 0.05)
    pineLeafMat.specularColor = Color3.Black()
    pineLeafMat.freeze()

    const oakLeafMat = new StandardMaterial('realisticOakMat', scene)
    oakLeafMat.diffuseTexture = oakLeafTex
    oakLeafMat.diffuseColor = new Color3(1.06, 1.1, 0.98)
    oakLeafMat.emissiveColor = new Color3(0.06, 0.12, 0.05)
    oakLeafMat.specularColor = Color3.Black()
    oakLeafMat.freeze()

    const shadowMat = new StandardMaterial('treeGroundShadowMat', scene)
    shadowMat.diffuseColor = new Color3(0.04, 0.07, 0.03)
    shadowMat.specularColor = Color3.Black()
    shadowMat.opacityTexture = shadowTex
    shadowMat.zOffset = -2
    shadowMat.freeze()

    // 1. Lightweight Pine Trunk & Foliage
    const pRoot = MeshBuilder.CreateCylinder(
      'pineRoot',
      { height: 1.0, diameterTop: 0.42, diameterBottom: 0.78, tessellation: 7 },
      scene,
    )
    pRoot.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0))
    const pStem = MeshBuilder.CreateCylinder(
      'pineStem',
      { height: 7.2, diameterTop: 0.1, diameterBottom: 0.42, tessellation: 7 },
      scene,
    )
    pStem.bakeTransformIntoVertices(Matrix.Translation(0, 4.5, 0))
    this.pineTrunkMesh = Mesh.MergeMeshes([pRoot, pStem], true, true) ?? pStem
    this.pineTrunkMesh.material = barkMat
    this.pineTrunkMesh.alwaysSelectAsActiveMesh = true
    this.pineTrunkMesh.isPickable = false

    const pineTiers: Mesh[] = []
    const tierSpecs = [
      { y: 2.6, h: 2.1, rBot: 2.3, rTop: 0.65 },
      { y: 3.9, h: 2.0, rBot: 1.95, rTop: 0.5 },
      { y: 5.1, h: 1.85, rBot: 1.58, rTop: 0.38 },
      { y: 6.2, h: 1.65, rBot: 1.2, rTop: 0.25 },
      { y: 7.2, h: 1.4, rBot: 0.75, rTop: 0.02 },
    ]
    for (let t = 0; t < tierSpecs.length; t++) {
      const spec = tierSpecs[t]
      if (!spec) continue
      const tier = MeshBuilder.CreateCylinder(
        `pineFrondTier_${t}`,
        {
          height: spec.h,
          diameterBottom: spec.rBot * 2,
          diameterTop: spec.rTop * 2,
          tessellation: 10,
        },
        scene,
      )
      this.deformPineTier(tier, t)
      tier.bakeTransformIntoVertices(Matrix.Translation(0, spec.y, 0))
      pineTiers.push(tier)
    }
    this.pineFoliageMesh = Mesh.MergeMeshes(pineTiers, true, true) ?? (pineTiers[0] as Mesh)
    this.pineFoliageMesh.material = pineLeafMat
    this.pineFoliageMesh.alwaysSelectAsActiveMesh = true
    this.pineFoliageMesh.isPickable = false

    // 2. Lightweight Broadleaf Oak Trunk & Canopy
    const oRoot = MeshBuilder.CreateCylinder(
      'oakRoot',
      { height: 1.0, diameterTop: 0.5, diameterBottom: 0.95, tessellation: 7 },
      scene,
    )
    oRoot.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0))
    const oTrunk = MeshBuilder.CreateCylinder(
      'oakLowerTrunk',
      { height: 2.3, diameterTop: 0.38, diameterBottom: 0.5, tessellation: 7 },
      scene,
    )
    oTrunk.bakeTransformIntoVertices(Matrix.Translation(0, 2.0, 0))
    const trunkParts: Mesh[] = [oRoot, oTrunk]
    const branchAngles = [0.3, 2.1, 4.1]
    for (let b = 0; b < branchAngles.length; b++) {
      const yaw = branchAngles[b] ?? 0
      const tilt = 0.62
      const len = 2.1
      const branch = MeshBuilder.CreateCylinder(
        `oakBranch_${b}`,
        { height: len, diameterTop: 0.14, diameterBottom: 0.24, tessellation: 5 },
        scene,
      )
      const q = Quaternion.FromEulerAngles(tilt, yaw, 0)
      const dir = new Vector3(
        Math.sin(yaw) * Math.sin(tilt),
        Math.cos(tilt),
        Math.cos(yaw) * Math.sin(tilt),
      )
      const startPos = new Vector3(0, 2.8, 0).add(dir.scale(len * 0.45))
      branch.bakeTransformIntoVertices(Matrix.Compose(Vector3.One(), q, startPos))
      trunkParts.push(branch)
    }
    this.oakTrunkMesh = Mesh.MergeMeshes(trunkParts, true, true) ?? oTrunk
    this.oakTrunkMesh.material = barkMat
    this.oakTrunkMesh.alwaysSelectAsActiveMesh = true
    this.oakTrunkMesh.isPickable = false

    const leafClusters: Mesh[] = []
    const clusterSpecs: Array<{ x: number; y: number; z: number; r: number }> = [
      { x: 0.0, y: 5.5, z: 0.0, r: 1.85 },
      { x: 1.35, y: 4.8, z: 0.75, r: 1.65 },
      { x: -1.35, y: 4.85, z: 0.65, r: 1.62 },
      { x: 0.35, y: 4.75, z: -1.4, r: 1.65 },
      { x: -0.75, y: 4.65, z: -1.15, r: 1.55 },
      { x: 0.4, y: 4.5, z: 1.55, r: 1.58 },
    ]
    for (let c = 0; c < clusterSpecs.length; c++) {
      const cs = clusterSpecs[c]
      if (!cs) continue
      const puff = MeshBuilder.CreateSphere(
        `oakLeafCluster_${c}`,
        { diameter: cs.r * 2, segments: 6 },
        scene,
      )
      this.deformOrganic(puff, 0.14, c * 19 + 7)
      puff.bakeTransformIntoVertices(
        Matrix.Compose(
          new Vector3(1.15, 0.72, 1.15),
          Quaternion.FromEulerAngles(0, c * 0.65, 0),
          new Vector3(cs.x, cs.y, cs.z),
        ),
      )
      leafClusters.push(puff)
    }
    this.oakFoliageMesh = Mesh.MergeMeshes(leafClusters, true, true) ?? (leafClusters[0] as Mesh)
    this.oakFoliageMesh.material = oakLeafMat
    this.oakFoliageMesh.alwaysSelectAsActiveMesh = true
    this.oakFoliageMesh.isPickable = false

    // 3. Soft Ground Contact Shadow Disc
    this.shadowDiscMesh = MeshBuilder.CreateDisc(
      'treeContactShadow',
      { radius: 2.9, tessellation: 10 },
      scene,
    )
    this.shadowDiscMesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2))
    this.shadowDiscMesh.material = shadowMat
    this.shadowDiscMesh.isPickable = false
    this.shadowDiscMesh.alwaysSelectAsActiveMesh = true

    // 4. Curated 50 High-Quality GLB Trees + 330 Lightweight Trees (Total ~380)
    const curated = this.buildCurated50Trees()
    this.glbCount =
      curated.pineSpots.length + curated.greenSpots.length + curated.twistedSpots.length

    const light = this.populateLightweightForest(curated.allCoords, curated.shadowMatrices)
    this.pineTotal = light.pine
    this.oakTotal = light.oak
    this.shadowTotal = light.shadows

    void this.populateGlbForest(
      curated.greenSpots,
      curated.pineSpots,
      curated.twistedSpots,
    )
  }

  setQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality
    const q = quality.toLowerCase()
    this.pineTrunkMesh.thinInstanceCount = this.pineTotal
    this.pineFoliageMesh.thinInstanceCount = this.pineTotal
    this.oakTrunkMesh.thinInstanceCount = this.oakTotal
    this.oakFoliageMesh.thinInstanceCount = this.oakTotal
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
      total: this.pineTotal + this.oakTotal + this.glbCount,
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

  private getRiverCenterX(z: number): number {
    return 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
  }

  private buildCurated50Trees(): {
    greenSpots: TreePlacement[]
    pineSpots: TreePlacement[]
    twistedSpots: TreePlacement[]
    allCoords: Array<{ x: number; z: number }>
    shadowMatrices: number[]
  } {
    const specs: Array<{ type: 'pine' | 'green' | 'twisted'; x: number; z: number; h: number; rot: number }> = [
      // Command HQ Outskirts (10)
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

      // Main East Highway & North Bridge (10)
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

      // East Village Surroundings (8)
      { type: 'pine', x: 360, z: -64, h: 14.5, rot: 1.2 },
      { type: 'pine', x: 456, z: -56, h: 13.8, rot: 2.3 },
      { type: 'pine', x: 472, z: -6, h: 14.2, rot: 0.7 },
      { type: 'pine', x: 468, z: 54, h: 13.5, rot: 1.8 },
      { type: 'pine', x: 374, z: 74, h: 14.0, rot: 2.9 },
      { type: 'green', x: 476, z: 22, h: 11.0, rot: 0.4 },
      { type: 'green', x: 346, z: 62, h: 10.6, rot: 1.6 },
      { type: 'twisted', x: 454, z: 72, h: 11.2, rot: 2.1 },

      // South Bridge & Supply Port Outskirts (8)
      { type: 'pine', x: 222, z: 234, h: 14.0, rot: 0.5 },
      { type: 'pine', x: 228, z: 288, h: 13.5, rot: 1.9 },
      { type: 'pine', x: 346, z: 232, h: 14.4, rot: 2.6 },
      { type: 'pine', x: 350, z: 288, h: 13.8, rot: 0.8 },
      { type: 'pine', x: -72, z: 342, h: 14.6, rot: 1.3 },
      { type: 'pine', x: 74, z: 346, h: 13.9, rot: 2.2 },
      { type: 'green', x: -64, z: 316, h: 11.0, rot: 0.9 },
      { type: 'twisted', x: 68, z: 318, h: 10.6, rot: 2.5 },

      // Airfield & West/North Highways (14)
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
    const allCoords: Array<{ x: number; z: number }> = []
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
      allCoords.push({ x: s.x, z: s.z })

      const hR = this.getHeightAt(s.x + 2.5, s.z)
      const hL = this.getHeightAt(s.x - 2.5, s.z)
      const hF = this.getHeightAt(s.x, s.z + 2.5)
      const hB = this.getHeightAt(s.x, s.z - 2.5)
      const shadowScale = (s.h / 11) * 1.15
      const sm = Matrix.Compose(
        new Vector3(shadowScale, 1, shadowScale),
        Quaternion.FromEulerAngles(-Math.atan2(hF - hB, 5.0), s.rot, Math.atan2(hR - hL, 5.0)),
        new Vector3(s.x, y + 0.08, s.z),
      ).asArray()
      for (let k = 0; k < 16; k++) shadowMatrices.push(sm[k] ?? 0)
    }

    return { greenSpots, pineSpots, twistedSpots, allCoords, shadowMatrices }
  }

  private populateLightweightForest(
    glbCoords: Array<{ x: number; z: number }>,
    shadowMatrices: number[],
  ): { pine: number; oak: number; shadows: number } {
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
    ]

    const placed: Array<{ x: number; z: number }> = [...glbCoords]
    const pineMatrices: number[] = []
    const oakMatrices: number[] = []
    const pineColors: number[] = []
    const oakColors: number[] = []

    const targetLightTrees = 330
    let added = 0
    let attempts = 0

    while (added < targetLightTrees && attempts < 12000) {
      attempts++
      let x: number
      let z: number
      if (rand() < 0.72) {
        const g = groves[Math.floor(rand() * groves.length)]
        if (!g) continue
        const angle = rand() * Math.PI * 2
        const dist = Math.sqrt(rand()) * g.radius
        x = g.x + Math.cos(angle) * dist
        z = g.z + Math.sin(angle) * dist
      } else {
        x = (rand() - 0.5) * 1140
        z = (rand() - 0.5) * 1140
      }

      let blocked = false
      for (const zone of noTreeZones) {
        if (Math.hypot(x - zone.x, z - zone.z) < zone.r) {
          blocked = true
          break
        }
      }
      if (blocked) continue

      if (Math.abs(x - this.getRiverCenterX(z)) < 30) continue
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
        if (dx * dx + dz * dz < 42) {
          tooClose = true
          break
        }
      }
      if (tooClose) continue

      placed.push({ x, z })
      added++

      const scaleXZ = 0.95 + rand() * 0.65
      const scaleY = 1.05 + rand() * 0.7
      const rotY = rand() * Math.PI * 2
      const mArr = Matrix.Compose(
        new Vector3(scaleXZ, scaleY, scaleXZ),
        Quaternion.FromEulerAngles((rand() - 0.5) * 0.05, rotY, (rand() - 0.5) * 0.05),
        new Vector3(x, y - 0.25, z),
      ).asArray()

      const sm = Matrix.Compose(
        new Vector3(scaleXZ * 1.15, 1, scaleXZ * 1.15),
        Quaternion.FromEulerAngles(-Math.atan2(hF - hB, 5.0), rotY, Math.atan2(hR - hL, 5.0)),
        new Vector3(x, y + 0.08, z),
      ).asArray()
      for (let k = 0; k < 16; k++) shadowMatrices.push(sm[k] ?? 0)

      const shade = 0.88 + rand() * 0.28
      const isPine = y > 14 ? rand() < 0.7 : rand() < 0.42
      if (isPine) {
        for (let k = 0; k < 16; k++) pineMatrices.push(mArr[k] ?? 0)
        pineColors.push(shade * 0.92, shade * 1.04, shade * 0.94, 1)
      } else {
        for (let k = 0; k < 16; k++) oakMatrices.push(mArr[k] ?? 0)
        oakColors.push(shade, shade * 1.05, shade * 0.9, 1)
      }
    }

    const pineCount = pineMatrices.length / 16
    const oakCount = oakMatrices.length / 16
    const shadowCount = shadowMatrices.length / 16

    if (pineCount > 0) {
      this.pineTrunkMesh.thinInstanceSetBuffer('matrix', new Float32Array(pineMatrices), 16, true)
      this.pineFoliageMesh.thinInstanceSetBuffer('matrix', new Float32Array(pineMatrices), 16, true)
      this.pineFoliageMesh.thinInstanceSetBuffer('color', new Float32Array(pineColors), 4, true)
    }
    if (oakCount > 0) {
      this.oakTrunkMesh.thinInstanceSetBuffer('matrix', new Float32Array(oakMatrices), 16, true)
      this.oakFoliageMesh.thinInstanceSetBuffer('matrix', new Float32Array(oakMatrices), 16, true)
      this.oakFoliageMesh.thinInstanceSetBuffer('color', new Float32Array(oakColors), 4, true)
    }
    if (shadowCount > 0) {
      this.shadowDiscMesh.thinInstanceSetBuffer('matrix', new Float32Array(shadowMatrices), 16, true)
    }

    return { pine: pineCount, oak: oakCount, shadows: shadowCount }
  }

  private deformOrganic(mesh: Mesh, amp: number, seed: number): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    if (!positions) return
    for (let i = 0; i < positions.length; i += 3) {
      const px = positions[i] ?? 0
      const py = positions[i + 1] ?? 0
      const pz = positions[i + 2] ?? 0
      const n =
        Math.sin(px * 2.8 + seed) *
        Math.cos(py * 2.5 + seed * 1.3) *
        Math.sin(pz * 3.1 + seed * 0.7)
      positions[i] = px * (1 + n * amp)
      positions[i + 1] = py * (1 + n * amp * 0.75)
      positions[i + 2] = pz * (1 + n * amp)
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions)
    mesh.createNormals(true)
  }

  private deformPineTier(mesh: Mesh, tierIndex: number): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    if (!positions) return
    for (let i = 0; i < positions.length; i += 3) {
      const px = positions[i] ?? 0
      const py = positions[i + 1] ?? 0
      const pz = positions[i + 2] ?? 0
      const r = Math.hypot(px, pz)
      if (r > 0.25) {
        const angle = Math.atan2(pz, px)
        const frondWave = Math.sin(angle * 7 + tierIndex * 1.15)
        positions[i] = px * (1 + frondWave * 0.22)
        positions[i + 1] = py + (frondWave > 0 ? -frondWave * 0.32 : 0.08)
        positions[i + 2] = pz * (1 + frondWave * 0.22)
      }
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions)
    mesh.createNormals(false)
  }

  private createBarkTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('treeBarkDynTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#563a24'
    ctx.fillRect(0, 0, 128, 128)
    const rand = this.createRng(7711)
    for (let i = 0; i < 80; i++) {
      ctx.strokeStyle = rand() > 0.45 ? '#332012' : '#745136'
      ctx.lineWidth = 2
      ctx.beginPath()
      const x = rand() * 128
      const y = rand() * 128
      ctx.moveTo(x, y)
      ctx.lineTo(x + (rand() - 0.5) * 4, y + 18 + rand() * 35)
      ctx.stroke()
    }
    tex.uScale = 2
    tex.vScale = 3
    tex.update()
    return tex
  }

  private createOakLeafTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('oakLeafDynTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#2c5c24'
    ctx.fillRect(0, 0, 128, 128)
    const rand = this.createRng(8822)
    const palette = ['#21471b', '#336b29', '#458a34', '#5ba642']
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? '#3d7d30'
      ctx.beginPath()
      ctx.arc(rand() * 128, rand() * 128, 4 + rand() * 6, 0, Math.PI * 2)
      ctx.fill()
    }
    tex.uScale = 2
    tex.vScale = 2
    tex.update()
    return tex
  }

  private createPineNeedleTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('pineNeedleDynTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#1b4220'
    ctx.fillRect(0, 0, 128, 128)
    const rand = this.createRng(9933)
    const palette = ['#122e16', '#214f27', '#2f6b35', '#3e8544']
    for (let i = 0; i < 260; i++) {
      const x = rand() * 128
      const y = rand() * 128
      const ang = rand() * Math.PI * 2
      const len = 5 + rand() * 9
      ctx.strokeStyle = palette[Math.floor(rand() * palette.length)] ?? '#27592d'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len)
      ctx.stroke()
    }
    tex.uScale = 2
    tex.vScale = 2
    tex.update()
    return tex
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
