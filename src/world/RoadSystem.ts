import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../core/GameConfig'
import { TextureCache } from '../core/TextureCache'
import { getRiverCenterX } from './terrain/TerrainSystem'

interface BridgeSpec {
  z: number
  centerX: number
  deckY: number
}

export class RoadSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly roadMesh: Mesh
  private readonly bridgeDeckMesh: Mesh
  private readonly bridgeRailMesh: Mesh
  private readonly roadTex: Texture
  private readonly bridgeWallTex: Texture
  private readonly materials: StandardMaterial[] = []
  private readonly bridges: BridgeSpec[]

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    this.roadTex = TextureCache.get(scene, '/assets/textures/asphalt.jpg', 1, 1)

    const roadMat = new StandardMaterial('islandAsphaltMat', scene)
    roadMat.diffuseTexture = this.roadTex
    roadMat.diffuseColor = new Color3(0.68, 0.7, 0.73)
    roadMat.emissiveColor = new Color3(0.08, 0.08, 0.09)
    roadMat.specularColor = new Color3(0.06, 0.06, 0.06)
    roadMat.backFaceCulling = false
    roadMat.zOffset = -4
    roadMat.freeze()
    this.materials.push(roadMat)

    this.bridgeWallTex = TextureCache.get(scene, '/assets/textures/wall.jpg', 3, 3)

    const concreteMat = new StandardMaterial('bridgeConcreteMat', scene)
    concreteMat.diffuseTexture = this.bridgeWallTex
    concreteMat.diffuseColor = new Color3(0.76, 0.75, 0.72)
    concreteMat.emissiveColor = new Color3(0.08, 0.08, 0.08)
    concreteMat.specularColor = new Color3(0.06, 0.06, 0.06)
    concreteMat.freeze()
    this.materials.push(concreteMat)

    const steelMat = new StandardMaterial('bridgeSteelMat', scene)
    steelMat.diffuseColor = new Color3(0.28, 0.31, 0.34)
    steelMat.emissiveColor = new Color3(0.05, 0.055, 0.06)
    steelMat.specularColor = new Color3(0.3, 0.32, 0.34)
    steelMat.specularPower = 64
    steelMat.freeze()
    this.materials.push(steelMat)

    this.bridges = [this.computeBridgeSpec(0), this.computeBridgeSpec(260)]

    this.roadMesh = this.buildRoadNetwork(scene)
    this.roadMesh.material = roadMat
    this.roadMesh.isPickable = true
    this.roadMesh.checkCollisions = true
    this.roadMesh.computeWorldMatrix(true)
    this.roadMesh.refreshBoundingInfo(true)
    this.roadMesh.freezeWorldMatrix()
    this.roadMesh.doNotSyncBoundingInfo = true
    this.roadMesh.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY

    const builtBridges = this.buildTwinBridges(scene, concreteMat, steelMat)
    this.bridgeDeckMesh = builtBridges.deck
    this.bridgeRailMesh = builtBridges.rails
  }

  setQuality(quality: GraphicsQuality): void {
    const aniso = quality === 'low' ? 1 : quality === 'medium' ? 4 : 8
    this.roadTex.anisotropicFilteringLevel = aniso
    this.bridgeWallTex.anisotropicFilteringLevel = aniso
  }

  dispose(): void {
    if (!this.roadMesh.isDisposed()) this.roadMesh.dispose()
    if (!this.bridgeDeckMesh.isDisposed()) this.bridgeDeckMesh.dispose()
    if (!this.bridgeRailMesh.isDisposed()) this.bridgeRailMesh.dispose()
    for (const mat of this.materials) {
      mat.dispose(false, false)
    }
    this.materials.length = 0
  }

  private computeBridgeSpec(z: number): BridgeSpec {
    const cx = getRiverCenterX(z)
    const westBank = this.getHeightAt(cx - 28, z)
    const eastBank = this.getHeightAt(cx + 28, z)
    const centerBed = this.getHeightAt(cx, z)
    const deckY = Math.max(westBank, eastBank, centerBed + 0.65, 1.0) + 2.3
    return { z, centerX: cx, deckY }
  }

  private sampleRoadHeight(x: number, z: number): number {
    const baseY = Math.max(0.62, this.getHeightAt(x, z) + 0.24)

    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i]
      if (!b) continue
      const dz = Math.abs(z - b.z)
      const dx = Math.abs(x - b.centerX)
      if (dz < 9 && dx < 40) {
        if (dx <= 24) {
          return b.deckY + 0.06
        }
        const t = 1 - (dx - 24) / 16
        return baseY * (1 - t) + (b.deckY + 0.06) * t
      }
    }

    return baseY
  }

  private buildRoadNetwork(scene: Scene): Mesh {
    const routes: Array<{ points: Vector3[]; width: number }> = [
      {
        width: 9.5,
        points: [
          new Vector3(-430, 0, -10),
          new Vector3(-260, 0, -4),
          new Vector3(-110, 0, 0),
          new Vector3(0, 0, 0),
          new Vector3(140, 0, 0),
          new Vector3(getRiverCenterX(0), 0, 0),
          new Vector3(455, 0, 4),
        ],
      },
      {
        width: 9.5,
        points: [
          new Vector3(-8, 0, -420),
          new Vector3(-4, 0, -240),
          new Vector3(0, 0, -100),
          new Vector3(0, 0, 0),
          new Vector3(0, 0, 130),
          new Vector3(4, 0, 260),
          new Vector3(0, 0, 425),
        ],
      },
      {
        width: 8.5,
        points: [
          new Vector3(-340, 0, 260),
          new Vector3(-170, 0, 262),
          new Vector3(4, 0, 260),
          new Vector3(165, 0, 260),
          new Vector3(getRiverCenterX(260), 0, 260),
          new Vector3(445, 0, 256),
        ],
      },
      {
        width: 8.0,
        points: [
          new Vector3(210, 0, -370),
          new Vector3(-8, 0, -420),
          new Vector3(-220, 0, -375),
          new Vector3(-355, 0, -295),
          new Vector3(-385, 0, -135),
          new Vector3(-430, 0, -10),
          new Vector3(-385, 0, 145),
          new Vector3(-340, 0, 260),
          new Vector3(-210, 0, 385),
          new Vector3(0, 0, 425),
        ],
      },
    ]

    const roadMeshes: Mesh[] = []
    for (let r = 0; r < routes.length; r++) {
      const route = routes[r]
      if (!route) continue
      const ribbon = this.buildSmoothRibbon(scene, `roadRoute_${r}`, route.points, route.width)
      roadMeshes.push(ribbon)
    }

    const merged = Mesh.MergeMeshes(roadMeshes, true, true)
    return merged ?? (roadMeshes[0] as Mesh)
  }

  private buildSmoothRibbon(
    scene: Scene,
    name: string,
    controlPoints: Vector3[],
    width: number,
  ): Mesh {
    const densePoints: Vector3[] = []
    const stepSpacing = 3.0

    for (let i = 0; i < controlPoints.length - 1; i++) {
      const p0 = controlPoints[i]
      const p1 = controlPoints[i + 1]
      if (!p0 || !p1) continue
      const segLen = Vector3.Distance(p0, p1)
      const steps = Math.max(2, Math.ceil(segLen / stepSpacing))
      for (let s = 0; s < steps; s++) {
        const t = s / steps
        densePoints.push(Vector3.Lerp(p0, p1, t))
      }
    }
    const lastPt = controlPoints[controlPoints.length - 1]
    if (lastPt) densePoints.push(lastPt.clone())

    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []
    const halfW = width * 0.5
    let distAccum = 0

    for (let i = 0; i < densePoints.length; i++) {
      const curr = densePoints[i]
      if (!curr) continue
      const prev = densePoints[Math.max(0, i - 1)] ?? curr
      const next = densePoints[Math.min(densePoints.length - 1, i + 1)] ?? curr

      if (i > 0) {
        distAccum += Math.hypot(curr.x - prev.x, curr.z - prev.z)
      }

      let tx = next.x - prev.x
      let tz = next.z - prev.z
      const len = Math.hypot(tx, tz) || 1
      tx /= len
      tz /= len

      const rx = -tz
      const rz = tx

      const lx = curr.x - rx * halfW
      const lz = curr.z - rz * halfW
      const rxPos = curr.x + rx * halfW
      const rzPos = curr.z + rz * halfW

      const leftY = this.sampleRoadHeight(lx, lz)
      const centerY = this.sampleRoadHeight(curr.x, curr.z)
      const rightY = this.sampleRoadHeight(rxPos, rzPos)

      positions.push(lx, leftY, lz)
      positions.push(curr.x, centerY, curr.z)
      positions.push(rxPos, rightY, rzPos)

      const vCoord = distAccum / 14
      uvs.push(0, vCoord)
      uvs.push(0.5, vCoord)
      uvs.push(1, vCoord)

      if (i < densePoints.length - 1) {
        const row0 = i * 3
        const row1 = (i + 1) * 3
        indices.push(row0, row1, row0 + 1)
        indices.push(row0 + 1, row1, row1 + 1)
        indices.push(row0 + 1, row1 + 1, row0 + 2)
        indices.push(row0 + 2, row1 + 1, row1 + 2)
      }
    }

    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    for (let n = 0; n < normals.length; n += 3) {
      if ((normals[n + 1] ?? 0) < 0) {
        normals[n] = -(normals[n] ?? 0)
        normals[n + 1] = -(normals[n + 1] ?? 0)
        normals[n + 2] = -(normals[n + 2] ?? 0)
      }
    }

    const vd = new VertexData()
    vd.positions = positions
    vd.indices = indices
    vd.normals = normals
    vd.uvs = uvs

    const mesh = new Mesh(name, scene)
    vd.applyToMesh(mesh)
    return mesh
  }

  private buildTwinBridges(
    scene: Scene,
    concreteMat: StandardMaterial,
    steelMat: StandardMaterial,
  ): { deck: Mesh; rails: Mesh } {
    const deckParts: Mesh[] = []
    const railParts: Mesh[] = []
    const spanLen = 48
    const deckWidth = 10.6
    const rampHoriz = 16

    for (let i = 0; i < this.bridges.length; i++) {
      const b = this.bridges[i]
      if (!b) continue

      const slab = MeshBuilder.CreateBox(
        `bridgeSlab_${i}`,
        { width: spanLen, height: 0.75, depth: deckWidth },
        scene,
      )
      slab.bakeTransformIntoVertices(Matrix.Translation(b.centerX, b.deckY - 0.38, b.z))
      deckParts.push(slab)

      const westGroundY = Math.max(0.58, this.getHeightAt(b.centerX - 40, b.z))
      const dyW = b.deckY - westGroundY
      const lenW = Math.hypot(rampHoriz, dyW) + 0.6
      const angleW = Math.atan2(dyW, rampHoriz)
      const westRamp = MeshBuilder.CreateBox(
        `bridgeWestRamp_${i}`,
        { width: lenW, height: 0.6, depth: deckWidth },
        scene,
      )
      westRamp.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(0, 0, angleW),
          new Vector3(b.centerX - 32, (westGroundY + b.deckY) * 0.5 - 0.3, b.z),
        ),
      )
      deckParts.push(westRamp)

      const eastGroundY = Math.max(0.58, this.getHeightAt(b.centerX + 40, b.z))
      const dyE = b.deckY - eastGroundY
      const lenE = Math.hypot(rampHoriz, dyE) + 0.6
      const angleE = Math.atan2(dyE, rampHoriz)
      const eastRamp = MeshBuilder.CreateBox(
        `bridgeEastRamp_${i}`,
        { width: lenE, height: 0.6, depth: deckWidth },
        scene,
      )
      eastRamp.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(0, 0, -angleE),
          new Vector3(b.centerX + 32, (eastGroundY + b.deckY) * 0.5 - 0.3, b.z),
        ),
      )
      deckParts.push(eastRamp)

      // Grounded bridge pillars reaching deep into the carved riverbed (never float)
      const pillarOffsetsX = [-16, 0, 16]
      const pillarOffsetsZ = [-deckWidth * 0.4, deckWidth * 0.4]
      for (let px = 0; px < pillarOffsetsX.length; px++) {
        for (let pz = 0; pz < pillarOffsetsZ.length; pz++) {
          const ox = pillarOffsetsX[px] ?? 0
          const oz = pillarOffsetsZ[pz] ?? 0
          const wx = b.centerX + ox
          const wz = b.z + oz
          const bedY = this.getHeightAt(wx, wz)
          const bottomY = Math.min(bedY, -2.2) - 1.5
          const topY = b.deckY - 0.35
          const pillarH = Math.max(4.0, topY - bottomY)
          const centerY = (topY + bottomY) * 0.5

          const pillar = MeshBuilder.CreateBox(
            `bridgePillar_${i}_${px}_${pz}`,
            { width: 1.5, height: pillarH, depth: 1.5 },
            scene,
          )
          pillar.bakeTransformIntoVertices(Matrix.Translation(wx, centerY, wz))
          deckParts.push(pillar)
        }
      }

      for (const side of [-1, 1]) {
        const zPos = b.z + side * (deckWidth * 0.5 - 0.15)

        // Top handrail tube-walk (steel)
        const topBeam = MeshBuilder.CreateBox(
          `bridgeTopBeam_${i}_${side}`,
          { width: spanLen + 4, height: 0.3, depth: 0.3 },
          scene,
        )
        topBeam.bakeTransformIntoVertices(Matrix.Translation(b.centerX, b.deckY + 4.5, zPos))
        railParts.push(topBeam)

        // Heavy bottom girder running the full span under the railing line (steel)
        const bottomGirder = MeshBuilder.CreateBox(
          `bridgeBottomGirder_${i}_${side}`,
          { width: spanLen + 4, height: 0.7, depth: 0.55 },
          scene,
        )
        bottomGirder.bakeTransformIntoVertices(
          Matrix.Translation(b.centerX, b.deckY + 0.3, zPos),
        )
        railParts.push(bottomGirder)

        // Truss posts (steel, taller for diagonal cross-bracing)
        for (const postX of [-20, -12, -4, 4, 12, 20]) {
          const post = MeshBuilder.CreateBox(
            `bridgePost_${i}_${side}_${postX}`,
            { width: 0.32, height: 4.2, depth: 0.32 },
            scene,
          )
          post.bakeTransformIntoVertices(
            Matrix.Translation(b.centerX + postX, b.deckY + 2.4, zPos),
          )
          railParts.push(post)

          // Diagonal cross-brace between this post and the next (X pattern on outer sides)
          if (postX < 20) {
            const braceLen = Math.hypot(8, 3.6)
            const brace = MeshBuilder.CreateBox(
              `bridgeBrace_${i}_${side}_${postX}`,
              { width: braceLen, height: 0.18, depth: 0.18 },
              scene,
            )
            brace.bakeTransformIntoVertices(
              Matrix.Compose(
                Vector3.One(),
                Quaternion.FromEulerAngles(0, 0, side * Math.atan2(3.6, 8)),
                new Vector3(b.centerX + postX + 4, b.deckY + 2.4, zPos),
              ),
            )
            railParts.push(brace)
          }
        }
      }
    }

    const mergedDeck = Mesh.MergeMeshes(deckParts, true, true) ?? (deckParts[0] as Mesh)
    mergedDeck.material = concreteMat
    mergedDeck.isPickable = true
    mergedDeck.checkCollisions = true
    mergedDeck.computeWorldMatrix(true)
    mergedDeck.refreshBoundingInfo(true)
    mergedDeck.freezeWorldMatrix()
    mergedDeck.doNotSyncBoundingInfo = true
    mergedDeck.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY

    const mergedRails = Mesh.MergeMeshes(railParts, true, true) ?? (railParts[0] as Mesh)
    mergedRails.material = steelMat
    mergedRails.isPickable = true
    mergedRails.checkCollisions = true
    mergedRails.computeWorldMatrix(true)
    mergedRails.refreshBoundingInfo(true)
    mergedRails.freezeWorldMatrix()
    mergedRails.doNotSyncBoundingInfo = true
    mergedRails.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY

    return { deck: mergedDeck, rails: mergedRails }
  }
    }
         
