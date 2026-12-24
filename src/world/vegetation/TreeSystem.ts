import {
  Color3,
  DynamicTexture,
  Material,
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
import { getRiverCenterX } from '../terrain/TerrainSystem'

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
 * 100% GLB Forest with:
 * - Strict MATERIAL_ALPHATEST depth sorting (back trees NEVER render over front trees)
 * - Bright sunlit natural foliage colors
 * - Even jittered-grid coverage across open fields (not too dense, zero empty deserts)
 * - Single merged invisible trunk collider mesh (player CANNOT walk through trees)
 */
export class TreeSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly shadowDiscMesh: Mesh
  private readonly trunkColliderMesh: Mesh | null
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
    this.shadowDiscMesh.alwaysSelectAsActiveMesh = false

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
      this.shadowDiscMesh.thinInstanceRefreshBoundingInfo(true)
    }
    this.shadowDiscMesh.freezeWorldMatrix()

    // Build single merged solid trunk collider for all trees (0 draw calls, blocks player)
    const allTrees = [...forest.pineSpots, ...forest.leafySpots, ...forest.twistedSpots]
    this.trunkColliderMesh = this.buildTrunkColliders(scene, allTrees)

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
    if (this.trunkColliderMesh) {
      this.trunkColliderMesh.setEnabled(true)
    }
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

  private buildTrunkColliders(scene: Scene, spots: TreePlacement[]): Mesh | null {
    if (spots.length === 0) return null
    const parts: Mesh[] = []
    for (let i = 0; i < spots.length; i++) {
      const s = spots[i]
      if (!s) continue
      const radius = Math.max(0.45, Math.min(0.85, s.height * 0.055))
      const cyl = MeshBuilder.CreateCylinder(
        `trunkCol_${i}`,
        { diameter: radius * 2, height: 4.5, tessellation: 6 },
        scene,
      )
      cyl.bakeTransformIntoVertices(Matrix.Translation(s.x, s.y + 1.8, s.z))
      parts.push(cyl)
    }
    const merged = Mesh.MergeMeshes(parts, true, true)
    if (merged) {
      merged.name = 'treeTrunkColliders'
      merged.isVisible = false
      merged.isPickable = true
      merged.checkCollisions = true
      merged.freezeWorldMatrix()
    }
    return merged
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
              // Strict ALPHATEST keeps depth-write ON so back trees NEVER show through front trees
              std.diffuseTexture.hasAlpha = true
              std.useAlphaFromDiffuseTexture = true
              std.transparencyMode = Material.MATERIAL_ALPHATEST
              std.alphaCutOff = 0.45
              std.backFaceCulling = false
            } else {
              std.transparencyMode = Material.MATERIAL_OPAQUE
              std.backFaceCulling = true
            }
          } else {
            std.transparencyMode = Material.MATERIAL_OPAQUE
            std.backFaceCulling = true
          }

          // Brighter, lively sunlit tree tones (fixes dark/blackish foliage)
          const baseCol = pbr.albedoColor ? pbr.albedoColor.clone() : Color3.White()
          if (brightenPine) {
            std.diffuseColor = new Color3(
              Math.min(1, baseCol.r * 1.45),
              Math.min(1, baseCol.g * 1.85),
              Math.min(1, baseCol.b * 1.35),
            )
            std.emissiveColor = new Color3(0.14, 0.28, 0.12)
          } else {
            std.diffuseColor = new Color3(
              Math.min(1, baseCol.r * 1.3),
              Math.min(1, baseCol.g * 1.35),
              Math.min(1, baseCol.b * 1.2),
            )
            std.emissiveColor = new Color3(0.16, 0.2, 0.13)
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

  private generateGlbForest(): {
    pineSpots: TreePlacement[]
    leafySpots: TreePlacement[]
    twistedSpots: TreePlacement[]
    shadowMatrices: number[]
    shadowCount: number
  } {
    const rand = this.createRng(20261207)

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

    const isValidTreeSpot = (x: number, z: number, minDistSq: number): number | null => {
      if (Math.hypot(x, z) > 490) return null
      for (const zone of noTreeZones) {
        if (Math.hypot(x - zone.x, z - zone.z) < zone.r) return null
      }
      if (Math.abs(x - getRiverCenterX(z)) < 36) return null
      if (Math.abs(z) < 13 && x > -440 && x < 465) return null
      if (Math.abs(x) < 13 && z > -430 && z < 435) return null
      if (Math.abs(z - 260) < 12 && x > -350 && x < 455) return null

      const y = this.getHeightAt(x, z)
      if (y < 1.8 || y > 44) return null

      const hR = this.getHeightAt(x + 2.5, z)
      const hL = this.getHeightAt(x - 2.5, z)
      const hF = this.getHeightAt(x, z + 2.5)
      const hB = this.getHeightAt(x, z - 2.5)
      if (Math.abs(hR - hL) > 2.4 || Math.abs(hF - hB) > 2.4) return null

      for (let i = placed.length - 1; i >= 0; i--) {
        const prev = placed[i]
        if (!prev) continue
        const dx = prev.x - x
        const dz = prev.z - z
        if (dx * dx + dz * dz < minDistSq) return null
      }
      return y
    }

    // Evenly spread jittered grid (68m cells) across the ENTIRE island so no open field is ever empty
    // and trees stay nicely spaced (never overcrowded)
    const cellSize = 68
    for (let gx = -440; gx <= 440; gx += cellSize) {
      for (let gz = -440; gz <= 440; gz += cellSize) {
        const x = gx + (rand() - 0.5) * (cellSize * 0.72)
        const z = gz + (rand() - 0.5) * (cellSize * 0.72)
        const y = isValidTreeSpot(x, z, 225)
        if (y === null) continue

        const rotY = rand() * Math.PI * 2
        const pick = rand()
        if (pick < 0.14 && leafySpots.length < 20) {
          const height = 10.2 + rand() * 2.6
          leafySpots.push({
            x,
            y,
            z,
            height,
            widthMul: 0.96 + rand() * 0.16,
            rotY,
            tiltX: (rand() - 0.5) * 0.03,
            tiltZ: (rand() - 0.5) * 0.03,
          })
          placed.push({ x, z })
          addShadow(x, y, z, height, rotY)
        } else if (pick < 0.22 && twistedSpots.length < 10) {
          const height = 10.0 + rand() * 2.4
          twistedSpots.push({
            x,
            y,
            z,
            height,
            widthMul: 0.96 + rand() * 0.16,
            rotY,
            tiltX: (rand() - 0.5) * 0.03,
            tiltZ: (rand() - 0.5) * 0.03,
          })
          placed.push({ x, z })
          addShadow(x, y, z, height, rotY)
        } else if (pineSpots.length < 135) {
          const height = 11.0 + rand() * 4.5
          pineSpots.push({
            x,
            y,
            z,
            height,
            widthMul: 0.92 + rand() * 0.22,
            rotY,
            tiltX: (rand() - 0.5) * 0.04,
            tiltZ: (rand() - 0.5) * 0.04,
          })
          placed.push({ x, z })
          addShadow(x, y, z, height, rotY)
        }
      }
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
                                  
