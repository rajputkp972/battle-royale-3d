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

/**
 * High-detail 3D procedural forest system with bark/foliage textures,
 * forked branches, 18-cluster organic canopies, per-tree color tinting,
 * and ground contact shadows at 60 FPS on mobile.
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
    barkMat.diffuseColor = new Color3(0.88, 0.82, 0.76)
    barkMat.specularColor = new Color3(0.03, 0.03, 0.03)

    const pineLeafMat = new StandardMaterial('realisticPineMat', scene)
    pineLeafMat.diffuseTexture = pineLeafTex
    pineLeafMat.diffuseColor = new Color3(0.95, 0.98, 0.95)
    pineLeafMat.specularColor = new Color3(0.04, 0.05, 0.04)

    const oakLeafMat = new StandardMaterial('realisticOakMat', scene)
    oakLeafMat.diffuseTexture = oakLeafTex
    oakLeafMat.diffuseColor = new Color3(0.96, 0.98, 0.94)
    oakLeafMat.specularColor = new Color3(0.05, 0.06, 0.04)

    const shadowMat = new StandardMaterial('treeGroundShadowMat', scene)
    shadowMat.diffuseColor = new Color3(0.04, 0.07, 0.03)
    shadowMat.specularColor = Color3.Black()
    shadowMat.opacityTexture = shadowTex
    shadowMat.zOffset = -2

    // 1. 3D Pine Trunk (root flare + tall tapered stem)
    const pRoot = MeshBuilder.CreateCylinder(
      'pineRoot',
      { height: 1.1, diameterTop: 0.44, diameterBottom: 0.82, tessellation: 9 },
      scene,
    )
    pRoot.bakeTransformIntoVertices(Matrix.Translation(0, 0.55, 0))

    const pStem = MeshBuilder.CreateCylinder(
      'pineStem',
      { height: 7.4, diameterTop: 0.1, diameterBottom: 0.44, tessellation: 9 },
      scene,
    )
    pStem.bakeTransformIntoVertices(Matrix.Translation(0, 4.7, 0))

    const mergedPineTrunk = Mesh.MergeMeshes([pRoot, pStem], true, true)
    this.pineTrunkMesh = mergedPineTrunk ?? pStem
    this.pineTrunkMesh.material = barkMat
    this.pineTrunkMesh.alwaysSelectAsActiveMesh = true

    // 2. 3D Pine Foliage (7 jagged drooping branch tiers)
    const pineTiers: Mesh[] = []
    const tierSpecs = [
      { y: 2.7, h: 2.1, rBot: 2.35, rTop: 0.65 },
      { y: 3.9, h: 2.0, rBot: 2.05, rTop: 0.55 },
      { y: 5.0, h: 1.9, rBot: 1.75, rTop: 0.45 },
      { y: 6.0, h: 1.7, rBot: 1.45, rTop: 0.35 },
      { y: 6.9, h: 1.5, rBot: 1.12, rTop: 0.25 },
      { y: 7.7, h: 1.3, rBot: 0.78, rTop: 0.14 },
      { y: 8.4, h: 1.1, rBot: 0.44, rTop: 0.02 },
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
          tessellation: 14,
        },
        scene,
      )
      this.deformPineTier(tier, t)
      tier.bakeTransformIntoVertices(Matrix.Translation(0, spec.y, 0))
      pineTiers.push(tier)
    }

    const mergedPineFoliage = Mesh.MergeMeshes(pineTiers, true, true)
    this.pineFoliageMesh = mergedPineFoliage ?? (pineTiers[0] as Mesh)
    this.pineFoliageMesh.material = pineLeafMat
    this.pineFoliageMesh.alwaysSelectAsActiveMesh = true

    // 3. 3D Broadleaf Oak Trunk + Root Flare + 4 Forked Branches
    const oRoot = MeshBuilder.CreateCylinder(
      'oakRoot',
      { height: 1.0, diameterTop: 0.54, diameterBottom: 1.02, tessellation: 10 },
      scene,
    )
    oRoot.bakeTransformIntoVertices(Matrix.Translation(0, 0.5, 0))

    const oLowerTrunk = MeshBuilder.CreateCylinder(
      'oakLowerTrunk',
      { height: 2.1, diameterTop: 0.44, diameterBottom: 0.54, tessellation: 9 },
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
      const len = 2.35 + (b % 2) * 0.35
      const branch = MeshBuilder.CreateCylinder(
        `oakBranch_${b}`,
        { height: len, diameterTop: 0.14, diameterBottom: 0.28, tessellation: 7 },
        scene,
      )
      const q = Quaternion.FromEulerAngles(tilt, yaw, 0)
      const dir = new Vector3(
        Math.sin(yaw) * Math.sin(tilt),
        Math.cos(tilt),
        Math.cos(yaw) * Math.sin(tilt),
      )
      const startPos = new Vector3(0.06, 2.75, 0.04).add(dir.scale(len * 0.48))
      branch.bakeTransformIntoVertices(Matrix.Compose(Vector3.One(), q, startPos))
      trunkParts.push(branch)
    }

    const mergedOakTrunk = Mesh.MergeMeshes(trunkParts, true, true)
    this.oakTrunkMesh = mergedOakTrunk ?? oLowerTrunk
    this.oakTrunkMesh.material = barkMat
    this.oakTrunkMesh.alwaysSelectAsActiveMesh = true

    // 4. 3D Multi-Cluster Leafy Canopy (18 organic foliage clusters)
    const leafClusters: Mesh[] = []
    const clusterSpecs: Array<{ x: number; y: number; z: number; r: number }> = [
      { x: 0.0, y: 5.75, z: 0.0, r: 1.55 },
      { x: 0.85, y: 5.45, z: 0.55, r: 1.35 },
      { x: -0.85, y: 5.5, z: 0.45, r: 1.3 },
      { x: 0.35, y: 5.4, z: -0.9, r: 1.32 },
      { x: -0.55, y: 5.35, z: -0.75, r: 1.28 },
      { x: 1.65, y: 4.65, z: 0.35, r: 1.45 },
      { x: -1.6, y: 4.7, z: 0.4, r: 1.42 },
      { x: 0.3, y: 4.75, z: 1.65, r: 1.4 },
      { x: -0.25, y: 4.65, z: -1.65, r: 1.44 },
      { x: 1.25, y: 4.6, z: 1.25, r: 1.3 },
      { x: -1.3, y: 4.55, z: 1.2, r: 1.28 },
      { x: 1.2, y: 4.55, z: -1.25, r: 1.32 },
      { x: -1.25, y: 4.6, z: -1.2, r: 1.3 },
      { x: 1.85, y: 3.95, z: -0.45, r: 1.15 },
      { x: -1.8, y: 3.9, z: -0.35, r: 1.18 },
      { x: -0.65, y: 3.95, z: 1.75, r: 1.12 },
      { x: 0.75, y: 3.9, z: -1.7, r: 1.15 },
      { x: 0.0, y: 4.35, z: 0.0, r: 1.5 },
    ]

    for (let c = 0; c < clusterSpecs.length; c++) {
      const cs = clusterSpecs[c]
      if (!cs) continue
      const puff = MeshBuilder.CreateIcoSphere(
        `oakLeafCluster_${c}`,
        { radius: cs.r, subdivisions: 2 },
        scene,
      )
      this.deformOrganic(puff, 0.16, c * 17 + 5)
      puff.bakeTransformIntoVertices(
        Matrix.Compose(
          new Vector3(1.12, 0.68, 1.12),
          Quaternion.FromEulerAngles(0, c * 0.7, 0),
          new Vector3(cs.x, cs.y, cs.z),
        ),
      )
      leafClusters.push(puff)
    }

    const mergedOakFoliage = Mesh.MergeMeshes(leafClusters, true, true)
    this.oakFoliageMesh = mergedOakFoliage ?? (leafClusters[0] as Mesh)
    this.oakFoliageMesh.material = oakLeafMat
    this.oakFoliageMesh.alwaysSelectAsActiveMesh = true

    // 5. Soft Ground Contact Shadow Disc
    this.shadowDiscMesh = MeshBuilder.CreateDisc(
      'treeContactShadow',
      { radius: 2.9, tessellation: 14 },
      scene,
    )
    this.shadowDiscMesh.bakeTransformIntoVertices(
      Matrix.RotationX(Math.PI / 2),
    )
    this.shadowDiscMesh.material = shadowMat
    this.shadowDiscMesh.isPickable = false
    this.shadowDiscMesh.alwaysSelectAsActiveMesh = true

    const counts = this.populateForest()
    this.pineTotal = counts.pine
    this.oakTotal = counts.oak
    this.shadowTotal = counts.shadows
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    const ratio = q === 'low' ? 0.35 : q === 'medium' ? 0.65 : 1.0
    this.pineTrunkMesh.thinInstanceCount = Math.floor(this.pineTotal * ratio)
    this.pineFoliageMesh.thinInstanceCount = Math.floor(this.pineTotal * ratio)
    this.oakTrunkMesh.thinInstanceCount = Math.floor(this.oakTotal * ratio)
    this.oakFoliageMesh.thinInstanceCount = Math.floor(this.oakTotal * ratio)
    this.shadowDiscMesh.thinInstanceCount =
      q === 'low' ? 0 : Math.floor(this.shadowTotal * ratio)
  }

  private populateForest(): { pine: number; oak: number; shadows: number } {
    const rand = this.createRng(20261201)

    const groves: Array<{ x: number; z: number; radius: number }> = [
      { x: -120, z: -110, radius: 95 },
      { x: 135, z: -95, radius: 105 },
      { x: -140, z: 130, radius: 100 },
      { x: 145, z: 140, radius: 110 },
      { x: -290, z: -40, radius: 120 },
      { x: 280, z: 30, radius: 115 },
      { x: 20, z: -270, radius: 110 },
      { x: -30, z: 285, radius: 115 },
      { x: -340, z: -290, radius: 130 },
      { x: 350, z: -280, radius: 130 },
      { x: -330, z: 320, radius: 125 },
      { x: 340, z: 310, radius: 125 },
      { x: 0, z: -95, radius: 55 },
      { x: 95, z: 15, radius: 55 },
    ]

    const placed: Array<{ x: number; z: number }> = []
    const pineMatrices: number[] = []
    const oakMatrices: number[] = []
    const pineColors: number[] = []
    const oakColors: number[] = []
    const shadowMatrices: number[] = []

    const maxTrees = 600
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

      if (Math.hypot(x, z) < 46) continue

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
        if (dx * dx + dz * dz < 20) {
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

      const shade = 0.78 + rand() * 0.38
      const warmTint = (rand() - 0.45) * 0.16
      const rCol = Math.min(1.18, Math.max(0.65, shade + warmTint))
      const gCol = Math.min(1.18, Math.max(0.7, shade + 0.04))
      const bCol = Math.min(1.05, Math.max(0.6, shade - warmTint * 0.5))

      const mArr = matrix.asArray()
      const isPine = y > 16 ? rand() < 0.72 : rand() < 0.34
      if (isPine) {
        for (let k = 0; k < 16; k++) {
          pineMatrices.push(mArr[k] ?? 0)
        }
        pineColors.push(rCol * 0.92, gCol, bCol * 0.95, 1)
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
        Math.sin(px * 3.1 + seed) *
        Math.cos(py * 2.7 + seed * 1.3) *
        Math.sin(pz * 3.4 + seed * 0.7)
      positions[i] = px * (1 + n * amp)
      positions[i + 1] = py * (1 + n * amp * 0.75)
      positions[i + 2] = pz * (1 + n * amp)
    }
    mesh.updateVerticesData(VertexBuffer.PositionKind, positions)
    mesh.createNormals(false)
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
    ctx.fillStyle = '#4b3320'
    ctx.fillRect(0, 0, 256, 256)

    const rand = this.createRng(7711)
    for (let i = 0; i < 140; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const h = 24 + rand() * 65
      ctx.strokeStyle = rand() > 0.45 ? '#2b1b0f' : '#68482f'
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
    ctx.fillStyle = '#1f4019'
    ctx.fillRect(0, 0, 256, 256)

    const rand = this.createRng(8822)
    const palette = ['#163012', '#264f1e', '#366b27', '#4b8632', '#62993a']
    for (let i = 0; i < 520; i++) {
      const cx = rand() * 256
      const cy = rand() * 256
      const rad = 5 + rand() * 11
      ctx.fillStyle = palette[Math.floor(rand() * palette.length)] ?? '#2e5d22'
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
    ctx.fillStyle = '#142f18'
    ctx.fillRect(0, 0, 256, 256)

    const rand = this.createRng(9933)
    const palette = ['#0d2110', '#1a3d1f', '#25522b', '#336b38']
    for (let i = 0; i < 650; i++) {
      const x = rand() * 256
      const y = rand() * 256
      const ang = rand() * Math.PI * 2
      const len = 8 + rand() * 14
      ctx.strokeStyle = palette[Math.floor(rand() * palette.length)] ?? '#1f4624'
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
      
