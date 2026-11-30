import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'

/**
 * Procedural forest system using GPU thin instances so 600+ trees
 * render in just 4 draw calls at 60 FPS on mobile devices.
 */
export class TreeSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly pineTrunkMesh: Mesh
  private readonly pineFoliageMesh: Mesh
  private readonly oakTrunkMesh: Mesh
  private readonly oakFoliageMesh: Mesh
  private readonly pineTotal: number
  private readonly oakTotal: number

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const barkMat = new StandardMaterial('treeBarkMat', scene)
    barkMat.diffuseColor = new Color3(0.32, 0.22, 0.14)
    barkMat.specularColor = new Color3(0.04, 0.04, 0.04)

    const pineLeafMat = new StandardMaterial('pineLeafMat', scene)
    pineLeafMat.diffuseColor = new Color3(0.13, 0.31, 0.16)
    pineLeafMat.specularColor = new Color3(0.05, 0.05, 0.05)

    const oakLeafMat = new StandardMaterial('oakLeafMat', scene)
    oakLeafMat.diffuseColor = new Color3(0.22, 0.42, 0.17)
    oakLeafMat.specularColor = new Color3(0.06, 0.06, 0.06)

    // 1. Pine master meshes (base baked at y = 0)
    this.pineTrunkMesh = MeshBuilder.CreateCylinder(
      'pineTrunkMaster',
      { height: 4.2, diameterTop: 0.26, diameterBottom: 0.52, tessellation: 7 },
      scene,
    )
    this.pineTrunkMesh.bakeTransformIntoVertices(Matrix.Translation(0, 2.1, 0))
    this.pineTrunkMesh.material = barkMat
    this.pineTrunkMesh.alwaysSelectAsActiveMesh = true

    const pTier1 = MeshBuilder.CreateCylinder(
      'pineTier1',
      { height: 3.6, diameterTop: 0.4, diameterBottom: 3.8, tessellation: 7 },
      scene,
    )
    pTier1.bakeTransformIntoVertices(Matrix.Translation(0, 3.4, 0))

    const pTier2 = MeshBuilder.CreateCylinder(
      'pineTier2',
      { height: 3.2, diameterTop: 0.3, diameterBottom: 2.9, tessellation: 7 },
      scene,
    )
    pTier2.bakeTransformIntoVertices(Matrix.Translation(0, 5.2, 0))

    const pTier3 = MeshBuilder.CreateCylinder(
      'pineTier3',
      { height: 2.6, diameterTop: 0.05, diameterBottom: 1.9, tessellation: 7 },
      scene,
    )
    pTier3.bakeTransformIntoVertices(Matrix.Translation(0, 6.9, 0))

    const mergedPine = Mesh.MergeMeshes([pTier1, pTier2, pTier3], true, true)
    this.pineFoliageMesh = mergedPine ?? pTier1
    this.pineFoliageMesh.material = pineLeafMat
    this.pineFoliageMesh.alwaysSelectAsActiveMesh = true

    // 2. Broadleaf Oak master meshes (base baked at y = 0)
    this.oakTrunkMesh = MeshBuilder.CreateCylinder(
      'oakTrunkMaster',
      { height: 3.4, diameterTop: 0.44, diameterBottom: 0.72, tessellation: 7 },
      scene,
    )
    this.oakTrunkMesh.bakeTransformIntoVertices(Matrix.Translation(0, 1.7, 0))
    this.oakTrunkMesh.material = barkMat
    this.oakTrunkMesh.alwaysSelectAsActiveMesh = true

    const oMain = MeshBuilder.CreateIcoSphere(
      'oakCrownMain',
      { radius: 2.35, subdivisions: 1 },
      scene,
    )
    oMain.bakeTransformIntoVertices(Matrix.Translation(0, 4.4, 0))

    const oLobe1 = MeshBuilder.CreateIcoSphere(
      'oakCrownLobe1',
      { radius: 1.65, subdivisions: 1 },
      scene,
    )
    oLobe1.bakeTransformIntoVertices(Matrix.Translation(1.35, 3.85, 0.7))

    const oLobe2 = MeshBuilder.CreateIcoSphere(
      'oakCrownLobe2',
      { radius: 1.55, subdivisions: 1 },
      scene,
    )
    oLobe2.bakeTransformIntoVertices(Matrix.Translation(-1.25, 3.95, -0.8))

    const mergedOak = Mesh.MergeMeshes([oMain, oLobe1, oLobe2], true, true)
    this.oakFoliageMesh = mergedOak ?? oMain
    this.oakFoliageMesh.material = oakLeafMat
    this.oakFoliageMesh.alwaysSelectAsActiveMesh = true

    const counts = this.populateForest()
    this.pineTotal = counts.pine
    this.oakTotal = counts.oak
  }

  setQuality(quality: GraphicsQuality): void {
    const ratio = quality === 'LOW' ? 0.3 : quality === 'MEDIUM' ? 0.62 : 1.0
    this.pineTrunkMesh.thinInstanceCount = Math.floor(this.pineTotal * ratio)
    this.pineFoliageMesh.thinInstanceCount = Math.floor(this.pineTotal * ratio)
    this.oakTrunkMesh.thinInstanceCount = Math.floor(this.oakTotal * ratio)
    this.oakFoliageMesh.thinInstanceCount = Math.floor(this.oakTotal * ratio)
  }

  private populateForest(): { pine: number; oak: number } {
    const rand = this.createRng(20261130)

    // Natural forest grove centers across the 1300x1300 island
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

    const maxTrees = 620
    let attempts = 0

    while (placed.length < maxTrees && attempts < 14000) {
      attempts++

      let x: number
      let z: number

      // 75% clustered inside natural groves, 25% scattered across the island
      if (rand() < 0.75) {
        const g = groves[Math.floor(rand() * groves.length)]
        const angle = rand() * Math.PI * 2
        const dist = Math.sqrt(rand()) * g.radius
        x = g.x + Math.cos(angle) * dist
        z = g.z + Math.sin(angle) * dist
      } else {
        x = (rand() - 0.5) * 1140
        z = (rand() - 0.5) * 1140
      }

      // Keep Command HQ courtyard clear
      if (Math.hypot(x, z) < 46) continue

      const y = this.getHeightAt(x, z)
      // Avoid water/beaches (< 2.2m) and high rocky peaks (> 44m)
      if (y < 2.2 || y > 44) continue

      // Skip steep cliffs
      const slopeX = Math.abs(this.getHeightAt(x + 2.5, z) - this.getHeightAt(x - 2.5, z))
      const slopeZ = Math.abs(this.getHeightAt(x, z + 2.5) - this.getHeightAt(x, z - 2.5))
      if (slopeX > 2.4 || slopeZ > 2.4) continue

      // Enforce minimum spacing between trunks
      let tooClose = false
      for (let i = placed.length - 1; i >= 0; i--) {
        const dx = placed[i].x - x
        const dz = placed[i].z - z
        if (dx * dx + dz * dz < 18) {
          tooClose = true
          break
        }
      }
      if (tooClose) continue

      placed.push({ x, z })

      const scaleXZ = 0.8 + rand() * 0.65
      const scaleY = 0.85 + rand() * 0.8
      const rotY = rand() * Math.PI * 2
      const tiltX = (rand() - 0.5) * 0.08
      const tiltZ = (rand() - 0.5) * 0.08

      const matrix = Matrix.Compose(
        new Vector3(scaleXZ, scaleY, scaleXZ),
        Quaternion.FromEulerAngles(tiltX, rotY, tiltZ),
        new Vector3(x, y - 0.3, z),
      )

      // Higher elevation favors Pine trees; lower valleys favor Oak trees
      const isPine = y > 16 ? rand() < 0.72 : rand() < 0.35
      if (isPine) {
        pineMatrices.push(...matrix.asArray())
      } else {
        oakMatrices.push(...matrix.asArray())
      }
    }

    const pineCount = pineMatrices.length / 16
    const oakCount = oakMatrices.length / 16

    if (pineCount > 0) {
      const pineBuf = new Float32Array(pineMatrices)
      this.pineTrunkMesh.thinInstanceSetBuffer('matrix', pineBuf, 16, true)
      this.pineFoliageMesh.thinInstanceSetBuffer('matrix', new Float32Array(pineMatrices), 16, true)
    }

    if (oakCount > 0) {
      const oakBuf = new Float32Array(oakMatrices)
      this.oakTrunkMesh.thinInstanceSetBuffer('matrix', oakBuf, 16, true)
      this.oakFoliageMesh.thinInstanceSetBuffer('matrix', new Float32Array(oakMatrices), 16, true)
    }

    return { pine: pineCount, oak: oakCount }
  }

  private createRng(seed: number): () => number {
    let s = seed >>> 0
    return () => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }
  }
      }
      
