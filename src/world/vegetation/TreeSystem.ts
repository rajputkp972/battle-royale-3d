import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { AssetManager } from '../../core/AssetManager'

/**
 * Smooth-shaded 3D forest system with bark/leaf textures, forked branches,
 * ground contact shadows, building/runway/river/road clearance, and GLB hero trees.
 */
export class TreeSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly pineTrunkMesh: Mesh
  private readonly pineFoliageMesh: Mesh
  private readonly oakTrunkMesh: Mesh
  private readonly oakFoliageMesh: Mesh
  private readonly shadowDiscMesh: Mesh
  private readonly pineTotal: number
  private readonly oakTotal: number
  private readonly shadowTotal: number

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const barkTex = this.createBarkTexture(scene)
    const oakLeafTex = this.createOakLeafTexture(scene)
    const pineLeafTex = this.createPineNeedleTexture(scene)
    const shadowTex = this.createGroundShadowTexture(scene)

    const barkMat = new StandardMaterial('realisticBarkMat', scene)
    barkMat.diffuseTexture = barkTex
    barkMat.diffuseColor = new Color3(0.92, 0.86, 0.8)
    barkMat.emissiveColor = new Color3(0.05, 0.03, 0.02)
    barkMat.specularColor = new Color3(0.03, 0.03, 0.03)

    const pineLeafMat = new StandardMaterial('realisticPineMat', scene)
    pineLeafMat.diffuseTexture = pineLeafTex
    pineLeafMat.diffuseColor = new Color3(1.04, 1.08, 1.0)
    pineLeafMat.emissiveColor = new Color3(0.04, 0.09, 0.04)
    pineLeafMat.specularColor = new Color3(0.05, 0.06, 0.04)

    const oakLeafMat = new StandardMaterial('realisticOakMat', scene)
    oakLeafMat.diffuseTexture = oakLeafTex
    oakLeafMat.diffuseColor = new Color3(1.06, 1.1, 0.98)
    oakLeafMat.emissiveColor = new Color3(0.06, 0.11, 0.04)
    oakLeafMat.specularColor = new Color3(0.06, 0.07, 0.05)

    const shadowMat = new StandardMaterial('treeGroundShadowMat', scene)
    shadowMat.diffuseColor = new Color3(0.04, 0.07, 0.03)
    shadowMat.specularColor = Color3.Black()
    shadowMat.opacityTexture = shadowTex
    shadowMat.zOffset = -2

    // 1. Pine Trunk
    const pRoot = MeshBuilder.CreateCylinder(
      'pineRoot',
      { height: 1.0, diameterTop: 0.42, diameterBottom: 0.78, tessellation: 8 },
      scene,
    )
    pRoot.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0))

    const pStem = MeshBuilder.CreateCylinder(
      'pineStem',
      { height: 7.2, diameterTop: 0.1, diameterBottom: 0.42, tessellation: 8 },
      scene,
    )
    pStem.bakeTransformIntoVertices(Matrix.Translation(0, 4.5, 0))

    this.pineTrunkMesh = Mesh.MergeMeshes([pRoot, pStem], true, true) ?? pStem
    this.pineTrunkMesh.material = barkMat
    this.pineTrunkMesh.alwaysSelectAsActiveMesh = true

    // 2. Pine Foliage (6 jagged branch tiers)
    const pineTiers: Mesh[] = []
    const tierSpecs = [
      { y: 2.6, h: 2.1, rBot: 2.3, rTop: 0.65 },
      { y: 3.8, h: 2.0, rBot: 1.98, rTop: 0.52 },
      { y: 4.9, h: 1.85, rBot: 1.65, rTop: 0.42 },
      { y: 5.9, h: 1.65, rBot: 1.32, rTop: 0.3 },
      { y: 6.8, h: 1.45, rBot: 0.96, rTop: 0.18 },
      { y: 7.6, h: 1.2, rBot: 0.55, rTop: 0.02 },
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
          tessellation: 12,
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

    // 3. Broadleaf Oak Trunk + 4 Forked Branches
    const oRoot = MeshBuilder.CreateCylinder(
      'oakRoot',
      { height: 1.0, diameterTop: 0.52, diameterBottom: 0.98, tessellation: 8 },
      scene,
    )
    oRoot.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0))

    const oLowerTrunk = MeshBuilder.CreateCylinder(
      'oakLowerTrunk',
      { height: 2.1, diameterTop: 0.42, diameterBottom: 0.52, tessellation: 8 },
      scene,
    )
    oLowerTrunk.bakeTransformIntoVertices(
      Matrix.Compose(
        Vector3.One(),
        Quaternion.FromEulerAngles(0.04, 0, -0.03),
        new Vector3(0, 1.95, 0),
      ),
    )

    const trunkParts: Mesh[] = [oRoot, oLowerTrunk]
    const branchAngles = [0.2, 1.85, 3.4, 4.95]
    for (let b = 0; b < branchAngles.length; b++) {
      const yaw = branchAngles[b] ?? 0
      const tilt = 0.58 + (b % 2) * 0.14
      const len = 2.25 + (b % 2) * 0.3
      const branch = MeshBuilder.CreateCylinder(
        `oakBranch_${b}`,
        { height: len, diameterTop: 0.14, diameterBottom: 0.26, tessellation: 6 },
        scene,
      )
      const q = Quaternion.FromEulerAngles(tilt, yaw, 0)
      const dir = new Vector3(
        Math.sin(yaw) * Math.sin(tilt),
        Math.cos(tilt),
        Math.cos(yaw) * Math.sin(tilt),
      )
      const startPos = new Vector3(0.05, 2.75, 0.04).add(dir.scale(len * 0.48))
      branch.bakeTransformIntoVertices(Matrix.Compose(Vector3.One(), q, startPos))
      trunkParts.push(branch)
    }

    this.oakTrunkMesh = Mesh.MergeMeshes(trunkParts, true, true) ?? oLowerTrunk
    this.oakTrunkMesh.material = barkMat
    this.oakTrunkMesh.alwaysSelectAsActiveMesh = true

    // 4. Smooth-Shaded Multi-Cluster Leafy Canopy
    const leafClusters: Mesh[] = []
    const clusterSpecs: Array<{ x: number; y: number; z: number; r: number }> = [
      { x: 0.0, y: 5.65, z: 0.0, r: 1.75 },
      { x: 0.95, y: 5.35, z: 0.65, r: 1.55 },
      { x: -0.95, y: 5.4, z: 0.55, r: 1.5 },
      { x: 0.4, y: 5.3, z: -1.0, r: 1.52 },
      { x: -0.65, y: 5.25, z: -0.85, r: 1.48 },
      { x: 1.75, y: 4.55, z: 0.35, r: 1.65 },
      { x: -1.7, y: 4.6, z: 0.4, r: 1.62 },
      { x: 0.35, y: 4.65, z: 1.75, r: 1.6 },
      { x: -0.3, y: 4.55, z: -1.75, r: 1.64 },
      { x: 1.4, y: 4.2, z: 1.35, r: 1.42 },
      { x: -1.45, y: 4.15, z: -1.35, r: 1.42 },
    ]

    for (let c = 0; c < clusterSpecs.length; c++) {
      const cs = clusterSpecs[c]
      if (!cs) continue
      const puff = MeshBuilder.CreateSphere(
        `oakLeafCluster_${c}`,
        { diameter: cs.r * 2, segments: 7 },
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

    // 5. Soft Ground Contact Shadow Disc
    this.shadowDiscMesh = MeshBuilder.CreateDisc(
      'treeContactShadow',
      { radius: 2.9, tessellation: 12 },
      scene,
    )
    this.shadowDiscMesh.bakeTransformIntoVertices(Matrix.RotationX(Math.PI / 2))
    this.shadowDiscMesh.material = shadowMat
    this.shadowDiscMesh.isPickable = false
    this.shadowDiscMesh.alwaysSelectAsActiveMesh = true

    const counts = this.populateForest()
    this.pineTotal = counts.pine
    this.oakTotal = counts.oak
    this.shadowTotal = counts.shadows

    void this.loadGlbTrees(scene)
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()

    // Gameplay fairness: LOW, MEDIUM, HIGH teeno mein trees ki ginti aur position 100% same rahegi
    this.pineTrunkMesh.thinInstanceCount = this.pineTotal
    this.pineFoliageMesh.thinInstanceCount = this.pineTotal
    this.oakTrunkMesh.thinInstanceCount = this.oakTotal
    this.oakFoliageMesh.thinInstanceCount = this.oakTotal

    // Sirf ground shadow disc LOW par band hogi (cover/gameplay par koi asar nahi)
    this.shadowDiscMesh.thinInstanceCount = q === 'low' ? 0 : this.shadowTotal
  }

  getTreeCounts(): {
    pine: number
    oak: number
    total: number
    activeShadows: number
  } {
    return {
      pine: this.pineTrunkMesh.thinInstanceCount,
      oak: this.oakTrunkMesh.thinInstanceCount,
      total:
        this.pineTrunkMesh.thinInstanceCount +
        this.oakTrunkMesh.thinInstanceCount,
      activeShadows: this.shadowDiscMesh.thinInstanceCount,
    }
  }

  private async loadGlbTrees(scene: Scene): Promise<void> {
    const assets = AssetManager.forScene(scene)
    const folder = '/assets/environment/'

    // Mobile-safe hero GLB trees placed clear of roads, rivers, buildings, and runway
    const placements: Array<{
      file: string
      x: number
      z: number
      rotY: number
      targetHeight: number
    }> = [
      // Green Trees (tree_1.glb - lightweight 118 KB)
      { file: 'tree_1.glb', x: 68, z: -32, rotY: 0.4, targetHeight: 10.5 },
      { file: 'tree_1.glb', x: -68, z: -28, rotY: 1.8, targetHeight: 11.2 },
      { file: 'tree_1.glb', x: 68, z: 36, rotY: 2.5, targetHeight: 10.0 },
      { file: 'tree_1.glb', x: -65, z: 34, rotY: 0.9, targetHeight: 11.5 },
      { file: 'tree_1.glb', x: 245, z: -32, rotY: 1.4, targetHeight: 10.8 },
      { file: 'tree_1.glb', x: 342, z: 34, rotY: 2.9, targetHeight: 10.2 },

      // Pine Trees (tree_2.glb - tall pines)
      { file: 'tree_2.glb', x: -74, z: -18, rotY: 0.6, targetHeight: 13.0 },
      { file: 'tree_2.glb', x: 76, z: -18, rotY: 2.1, targetHeight: 12.2 },
      { file: 'tree_2.glb', x: 240, z: 34, rotY: 1.1, targetHeight: 13.5 },
      { file: 'tree_2.glb', x: 340, z: -38, rotY: 2.7, targetHeight: 12.5 },
      { file: 'tree_2.glb', x: -45, z: 330, rotY: 0.3, targetHeight: 13.0 },

      // Twisted Trees (tree_3.glb - landmark trees)
      { file: 'tree_3.glb', x: 36, z: -64, rotY: 0.8, targetHeight: 11.0 },
      { file: 'tree_3.glb', x: -36, z: 64, rotY: 2.3, targetHeight: 11.5 },
      { file: 'tree_3.glb', x: 248, z: 42, rotY: 1.6, targetHeight: 10.5 },
      { file: 'tree_3.glb', x: 468, z: 18, rotY: 3.0, targetHeight: 11.8 },
    ]

    await Promise.all(
      placements.map((t) => {
        const gy = this.getHeightAt(t.x, t.z) - 0.15
        return assets.placeModel(
          folder,
          t.file,
          new Vector3(t.x, gy, t.z),
          t.rotY,
          {
            targetHeight: t.targetHeight,
            fixPbrMaterials: true,
            useAlphaTestForFoliage: true,
          },
        )
      }),
    )
  }

  private getRiverCenterX(z: number): number {
    return 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
  }

  private populateForest(): { pine: number; oak: number; shadows: number } {
    const rand = this.createRng(20261201)

    // No-tree clearance zones: HQ, all GLB buildings/watchtowers, Village, Port, Airfield Runway
    const noTreeZones: Array<{ x: number; z: number; r: number }> = [
      { x: 0, z: 0, r: 52 },          // Command HQ compound
      { x: 52, z: -18, r: 18 },       // HQ house_1
      { x: -52, z: 16, r: 18 },       // HQ house_2
      { x: 52, z: 20, r: 18 },        // HQ building_1
      { x: 32, z: 32, r: 14 },        // HQ watchtower NE
      { x: -32, z: -32, r: 14 },      // HQ watchtower SW
      { x: 405, z: 0, r: 74 },        // East Village + GLB houses + watchtower
      { x: 0, z: 382, r: 64 },        // South Supply Port + containers + building_1
      { x: -265, z: -305, r: 78 },    // NorthWest Airfield + Runway + ATC + watchtower
    ]

    const groves: Array<{ x: number; z: number; radius: number }> = [
      { x: -120, z: -110, radius: 95 },
      { x: 135, z: -95, radius: 105 },
      { x: -140, z: 130, radius: 100 },
      { x: 145, z: 140, radius: 110 },
      { x: -290, z: -40, radius: 120 },
      { x: 430, z: 30, radius: 110 },
      { x: 20, z: -270, radius: 110 },
      { x: -30, z: 285, radius: 115 },
      { x: -340, z: -290, radius: 130 },
      { x: 435, z: -260, radius: 115 },
      { x: -330, z: 320, radius: 125 },
      { x: 430, z: 310, radius: 115 },
      { x: 0, z: -95, radius: 55 },
      { x: 95, z: 15, radius: 55 },
    ]

    const placed: Array<{ x: number; z: number }> = []
    const pineMatrices: number[] = []
    const oakMatrices: number[] = []
    const pineColors: number[] = []
    const oakColors: number[] = []
    const shadowMatrices: number[] = []

    const maxTrees = 540
    let attempts = 0

    while (placed.length < maxTrees && attempts < 14000) {
      attempts++

      let x: number
      let z: number

      if (rand() < 0.76) {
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

      // Skip all buildings, compounds, watchtowers, and airfield runway
      let inClearedZone = false
      for (let zIdx = 0; zIdx < noTreeZones.length; zIdx++) {
        const zone = noTreeZones[zIdx]
        if (!zone) continue
        if (Math.hypot(x - zone.x, z - zone.z) < zone.r) {
          inClearedZone = true
          break
        }
      }
      if (inClearedZone) continue

      // Keep East Valley River & sandy banks completely clear of trees
      const riverX = this.getRiverCenterX(z)
      if (Math.abs(x - riverX) < 28) continue

      // Keep main highways clear of trees
      if (Math.abs(z) < 9.5 && x > -440 && x < 465) continue
      if (Math.abs(x) < 9.5 && z > -430 && z < 435) continue
      if (Math.abs(z - 260) < 9.0 && x > -350 && x < 455) continue

      const y = this.getHeightAt(x, z)
      if (y < 2.2 || y > 44) continue

      const hR = this.getHeightAt(x + 2.5, z)
      const hL = this.getHeightAt(x - 2.5, z)
      const hF = this.getHeightAt(x, z + 2.5)
      const hB = this.getHeightAt(x, z - 2.5)
      const slopeX = Math.abs(hR - hL)
      const slopeZ = Math.abs(hF - hB)
      if (slopeX > 2.3 || slopeZ > 2.3) continue

      let tooClose = false
      for (let i = placed.length - 1; i >= 0; i--) {
        const prev = placed[i]
        if (!prev) continue
        const dx = prev.x - x
        const dz = prev.z - z
        if (dx * dx + dz * dz < 24) {
          tooClose = true
          break
        }
      }
      if (tooClose) continue

      placed.push({ x, z })

      const scaleXZ = 0.85 + rand() * 0.65
      const scaleY = 0.88 + rand() * 0.75
      const rotY = rand() * Math.PI * 2
      const tiltX = (rand() - 0.5) * 0.06
      const tiltZ = (rand() - 0.5) * 0.06

      const matrix = Matrix.Compose(
        new Vector3(scaleXZ, scaleY, scaleXZ),
        Quaternion.FromEulerAngles(tiltX, rotY, tiltZ),
        new Vector3(x, y - 0.25, z),
      )

      const pitch = -Math.atan2(hF - hB, 5.0)
      const roll = Math.atan2(hR - hL, 5.0)
      const shadowScale = scaleXZ * 1.15
      const shadowMatrix = Matrix.Compose(
        new Vector3(shadowScale, 1, shadowScale),
        Quaternion.FromEulerAngles(pitch, rotY, roll),
        new Vector3(x, y + 0.08, z),
      )
      const sArr = shadowMatrix.asArray()
      for (let k = 0; k < 16; k++) {
        shadowMatrices.push(sArr[k] ?? 0)
      }

      const shade = 0.86 + rand() * 0.32
      const warmTint = (rand() - 0.45) * 0.14
      const rCol = Math.min(1.2, Math.max(0.75, shade + warmTint))
      const gCol = Math.min(1.2, Math.max(0.78, shade + 0.05))
      const bCol = Math.min(1.08, Math.max(0.68, shade - warmTint * 0.5))

      const mArr = matrix.asArray()
      const isPine = y > 16 ? rand() < 0.72 : rand() < 0.34
      if (isPine) {
        for (let k = 0; k < 16; k++) {
          pineMatrices.push(mArr[k] ?? 0)
        }
        pineColors.push(rCol * 0.94, gCol, bCol * 0.96, 1)
      } else {
        for (let k = 0; k < 16; k++) {
          oakMatrices.push(mArr[k] ?? 0)
        }
        oakColors.push(rCol, gCol, bCol, 1)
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
        const scaleR = 1 + frondWave * 0.24
        const droopY = frondWave > 0 ? -frondWave * 0.34 : 0.08
        positions[i] = px * scaleR
        positions[i + 1] = py + droopY
        positions[i + 2] = pz * scaleR
      }
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions)
    mesh.createNormals(false)
  }

  private createBarkTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('treeBarkDynTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#563a24'
    ctx.fillRect(0, 0, 256, 256)

    const rand = this.createRng(7711)
    for (let i = 0; i < 140; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const h = 24 + rand() * 65
      ctx.strokeStyle = rand() > 0.45 ? '#332012' : '#745136'
      ctx.lineWidth = 1.5 + rand() * 2.5
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + (rand() - 0.5) * 6, y + h)
      ctx.stroke()
    }
    tex.uScale = 2
    tex.vScale = 3
    tex.update()
    return tex
  }

    private createOakLeafTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('oakLeafDynTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#2c5c24'
    ctx.fillRect(0, 0, 256, 256)

    const rand = this.createRng(8822)
    const palette = ['#21471b', '#336b29', '#458a34', '#5ba642', '#73bd50']
    for (let i = 0; i < 520; i++) {
      const cx = rand() * 256
      const cy = rand() * 256
      const rad = 5 + rand() * 11
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? '#3d7d30'
      ctx.beginPath()
      ctx.arc(cx, cy, rad, 0, Math.PI * 2)
      ctx.fill()
    }
    tex.uScale = 2
    tex.vScale = 2
    tex.update()
    return tex
  }

  private createPineNeedleTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('pineNeedleDynTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#1b4220'
    ctx.fillRect(0, 0, 256, 256)

    const rand = this.createRng(9933)
    const palette = ['#122e16', '#214f27', '#2f6b35', '#3e8544']
    for (let i = 0; i < 650; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const ang = rand() * Math.PI * 2
      const len = 8 + rand() * 14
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
