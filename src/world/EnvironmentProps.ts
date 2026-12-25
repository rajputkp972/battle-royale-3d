import {
  BaseTexture,
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../core/GameConfig'
import { AssetManager } from '../core/AssetManager'
import { getRiverCenterX } from './terrain/TerrainSystem'

export class EnvironmentProps {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly rocksMesh: Mesh
  private readonly sandbagsMesh: Mesh
  private readonly barrelsMesh: Mesh
  private readonly glbRockMat: StandardMaterial
  private readonly materials: StandardMaterial[] = []
  private readonly textures: Texture[] = []
  private readonly glbWrappers: TransformNode[] = []
  private disposed = false

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const rockTex = this.trackTexture(new Texture('/assets/textures/soil.jpg', scene))
    rockTex.uScale = 2
    rockTex.vScale = 2
    const rockMat = this.trackMaterial(new StandardMaterial('islandRockMat', scene))
    rockMat.diffuseTexture = rockTex
    // Clean natural grey-brown stone tone (no green tint)
    rockMat.diffuseColor = new Color3(0.62, 0.6, 0.58)
    rockMat.emissiveColor = new Color3(0.11, 0.105, 0.1)
    rockMat.specularColor = new Color3(0.06, 0.06, 0.06)
    rockMat.backFaceCulling = true // closed organic boulders
    rockMat.freeze()

    // Shared StandardMaterial for GLB boulders so they match procedural rocks
    // and avoid PBR shader cost across 12 large cover rocks.
    this.glbRockMat = this.trackMaterial(new StandardMaterial('glbRockStoneMat', scene))
    this.glbRockMat.diffuseTexture = rockTex
    this.glbRockMat.diffuseColor = new Color3(0.6, 0.58, 0.55)
    this.glbRockMat.emissiveColor = new Color3(0.1, 0.095, 0.09)
    this.glbRockMat.specularColor = new Color3(0.06, 0.06, 0.06)
    this.glbRockMat.backFaceCulling = false
    this.glbRockMat.freeze()

    const sandbagTex = this.trackTexture(new Texture('/assets/textures/sand.jpg', scene))
    sandbagTex.uScale = 2
    sandbagTex.vScale = 1
    const sandbagMat = this.trackMaterial(new StandardMaterial('militarySandbagMat', scene))
    sandbagMat.diffuseTexture = sandbagTex
    sandbagMat.diffuseColor = new Color3(0.86, 0.79, 0.64)
    sandbagMat.emissiveColor = new Color3(0.08, 0.072, 0.056)
    sandbagMat.specularColor = new Color3(0.04, 0.04, 0.04)
    sandbagMat.backFaceCulling = true
    sandbagMat.freeze()

    const barrelTex = this.trackTexture(new Texture('/assets/textures/container.jpg', scene))
    const barrelMat = this.trackMaterial(new StandardMaterial('steelBarrelMat', scene))
    barrelMat.diffuseTexture = barrelTex
    barrelMat.diffuseColor = new Color3(0.84, 0.35, 0.27)
    barrelMat.emissiveColor = new Color3(0.08, 0.032, 0.025)
    barrelMat.specularColor = new Color3(0.16, 0.16, 0.16)
    barrelMat.backFaceCulling = true
    barrelMat.freeze()

    this.rocksMesh = this.buildIslandRocks(scene)
    this.rocksMesh.name = 'islandCoverRocks'
    this.rocksMesh.material = rockMat
    this.rocksMesh.isPickable = true
    this.rocksMesh.checkCollisions = true
    this.rocksMesh.freezeWorldMatrix()

    const props = this.buildSmallTacticalObjects(scene)
    this.sandbagsMesh = props.sandbags
    this.sandbagsMesh.name = 'tacticalSandbags'
    this.sandbagsMesh.material = sandbagMat
    this.sandbagsMesh.isPickable = true
    this.sandbagsMesh.checkCollisions = true
    this.sandbagsMesh.freezeWorldMatrix()

    this.barrelsMesh = props.barrels
    this.barrelsMesh.name = 'tacticalBarrels'
    this.barrelsMesh.material = barrelMat
    this.barrelsMesh.isPickable = true
    this.barrelsMesh.checkCollisions = true
    this.barrelsMesh.freezeWorldMatrix()

    void this.loadGlbProps(scene)
  }

  /**
   * Rocks, sandbags, barrels, and GLB props are identical on LOW/MEDIUM/HIGH so
   * cover and collisions never change — only texture filtering scales with quality.
   */
  setQuality(quality: GraphicsQuality): void {
    const aniso = quality === 'low' ? 1 : quality === 'medium' ? 4 : 8
    for (const tex of this.textures) {
      tex.anisotropicFilteringLevel = aniso
    }
  }

  /** Releases all GPU meshes, materials, textures, and spawned GLB wrappers. */
  dispose(): void {
    this.disposed = true
    for (const wrapper of this.glbWrappers) {
      if (!wrapper.isDisposed()) wrapper.dispose(false, false)
    }
    this.glbWrappers.length = 0

    if (!this.rocksMesh.isDisposed()) this.rocksMesh.dispose()
    if (!this.sandbagsMesh.isDisposed()) this.sandbagsMesh.dispose()
    if (!this.barrelsMesh.isDisposed()) this.barrelsMesh.dispose()

    for (const mat of this.materials) {
      mat.dispose(false, false)
    }
    this.materials.length = 0

    for (const tex of this.textures) {
      tex.dispose()
    }
    this.textures.length = 0
  }

  private trackTexture(tex: Texture): Texture {
    this.textures.push(tex)
    return tex
  }

  private trackMaterial(mat: StandardMaterial): StandardMaterial {
    this.materials.push(mat)
    return mat
  }

  private async loadGlbProps(scene: Scene): Promise<void> {
    const assets = AssetManager.forScene(scene)
    const folder = '/assets/environment/'
    const replacedRockTextures = new Set<BaseTexture>()
    const ownTextures = new Set<BaseTexture>(this.textures)

    const placements: Array<{
      file: string
      x: number
      z: number
      rotY: number
      targetHeight: number
      foliage?: boolean
    }> = [
      // Large Cover Boulders (rock_1.glb) - shared natural stone material
      { file: 'rock_1.glb', x: 38, z: -26, rotY: 0.4, targetHeight: 5.5 },
      { file: 'rock_1.glb', x: -42, z: -20, rotY: 1.8, targetHeight: 7.5 },
      { file: 'rock_1.glb', x: 242, z: 22, rotY: 0.9, targetHeight: 6.5 },
      { file: 'rock_1.glb', x: 336, z: -24, rotY: 2.5, targetHeight: 8.0 },
      { file: 'rock_1.glb', x: 368, z: 48, rotY: 1.1, targetHeight: 5.2 },
      { file: 'rock_1.glb', x: -24, z: 356, rotY: 3.0, targetHeight: 7.0 },

      // Cover Rocks (rock_2.glb) - shared natural stone material
      { file: 'rock_2.glb', x: -34, z: 36, rotY: 0.7, targetHeight: 5.0 },
      { file: 'rock_2.glb', x: 46, z: 34, rotY: 2.1, targetHeight: 6.5 },
      { file: 'rock_2.glb', x: 242, z: -22, rotY: 1.4, targetHeight: 5.5 },
      { file: 'rock_2.glb', x: 340, z: 20, rotY: 0.2, targetHeight: 7.5 },
      { file: 'rock_2.glb', x: 444, z: -42, rotY: 2.8, targetHeight: 6.2 },
      { file: 'rock_2.glb', x: -250, z: -334, rotY: 1.6, targetHeight: 7.5 },

      // Flower Bushes (bush_1.glb)
      { file: 'bush_1.glb', x: 18, z: -44, rotY: 0.5, targetHeight: 1.5, foliage: true },
      { file: 'bush_1.glb', x: -18, z: 44, rotY: 2.2, targetHeight: 1.6, foliage: true },
      { file: 'bush_1.glb', x: 44, z: -10, rotY: 1.0, targetHeight: 1.4, foliage: true },
      { file: 'bush_1.glb', x: -46, z: 8, rotY: 2.7, targetHeight: 1.5, foliage: true },
      { file: 'bush_1.glb', x: 246, z: 16, rotY: 0.3, targetHeight: 1.5, foliage: true },
      { file: 'bush_1.glb', x: 346, z: -16, rotY: 1.9, targetHeight: 1.6, foliage: true },
      { file: 'bush_1.glb', x: 392, z: 22, rotY: 0.8, targetHeight: 1.4, foliage: true },
      { file: 'bush_1.glb', x: 424, z: -16, rotY: 2.4, targetHeight: 1.5, foliage: true },

      // Small Plants & Flowers (plant_1.glb)
      { file: 'plant_1.glb', x: 15, z: -42, rotY: 0.2, targetHeight: 0.9, foliage: true },
      { file: 'plant_1.glb', x: -16, z: -43, rotY: 1.5, targetHeight: 0.85, foliage: true },
      { file: 'plant_1.glb', x: 16, z: 43, rotY: 2.6, targetHeight: 0.9, foliage: true },
      { file: 'plant_1.glb', x: 46, z: -22, rotY: 0.9, targetHeight: 0.85, foliage: true },
      { file: 'plant_1.glb', x: 246, z: -14, rotY: 1.8, targetHeight: 0.9, foliage: true },
      { file: 'plant_1.glb', x: 350, z: 14, rotY: 3.1, targetHeight: 0.85, foliage: true },
      { file: 'plant_1.glb', x: 398, z: -12, rotY: 0.6, targetHeight: 0.9, foliage: true },
      { file: 'plant_1.glb', x: 416, z: 24, rotY: 2.1, targetHeight: 0.85, foliage: true },
    ]

    await Promise.all(
      placements.map(async (p) => {
        const h0 = this.getHeightAt(p.x, p.z)
        const h1 = this.getHeightAt(p.x + 1.5, p.z)
        const h2 = this.getHeightAt(p.x - 1.5, p.z)
        const h3 = this.getHeightAt(p.x, p.z + 1.5)
        const h4 = this.getHeightAt(p.x, p.z - 1.5)
        const minGround = Math.min(h0, h1, h2, h3, h4)
        const sink = p.foliage ? 0.35 : Math.min(1.2, p.targetHeight * 0.24)
        const gy = minGround - sink

        const wrapper = await assets.placeModel(
          folder,
          p.file,
          new Vector3(p.x, gy, p.z),
          p.rotY,
          {
            targetHeight: p.targetHeight,
            fixPbrMaterials: true,
            useAlphaTestForFoliage: p.foliage === true,
          },
        )

        if (!wrapper) return
        if (this.disposed) {
          wrapper.dispose(false, false)
          return
        }
        this.glbWrappers.push(wrapper)

        // Plants are not solid: the player walks through them
        if (p.foliage) {
          for (const m of wrapper.getChildMeshes(false)) {
            m.isPickable = false
            m.checkCollisions = false
            if (m.material && !m.material.isFrozen) {
              m.material.freeze()
            }
          }
        }

        if (p.file.startsWith('rock_')) {
          // Swap embedded PBR/moss material to shared frozen stone StandardMaterial
          for (const m of wrapper.getChildMeshes(false)) {
            m.name = `glbRock_${m.name}`
            m.isPickable = true
            m.checkCollisions = true
            const oldMat = m.material
            if (oldMat && oldMat !== this.glbRockMat) {
              if (oldMat instanceof PBRMaterial) {
                for (const t of [
                  oldMat.albedoTexture,
                  oldMat.bumpTexture,
                  oldMat.metallicTexture,
                  oldMat.ambientTexture,
                  oldMat.emissiveTexture,
                ]) {
                  if (t && !ownTextures.has(t)) replacedRockTextures.add(t)
                }
              } else if (oldMat instanceof StandardMaterial) {
                for (const t of [
                  oldMat.diffuseTexture,
                  oldMat.bumpTexture,
                  oldMat.specularTexture,
                  oldMat.ambientTexture,
                  oldMat.emissiveTexture,
                ]) {
                  if (t && !ownTextures.has(t)) replacedRockTextures.add(t)
                }
              }
              m.material = this.glbRockMat
            }
          }
        }

        wrapper.computeWorldMatrix(true)
        for (const m of wrapper.getChildMeshes(false)) {
          m.computeWorldMatrix(true)
          m.freezeWorldMatrix()
        }
      }),
    )

    // Safe to dispose unused embedded rock textures now that every instance uses glbRockMat
    for (const tex of replacedRockTextures) {
      tex.dispose()
    }
  }

  private createOrganicBoulder(scene: Scene, seed: number): Mesh {
    const rock = MeshBuilder.CreatePolyhedron(
      `rockTemplate_${seed}`,
      { type: 2, size: 1.0 },
      scene,
    )
    const positions = rock.getVerticesData(VertexBuffer.PositionKind)
    if (positions) {
      let s = (seed * 9301 + 49297) >>> 0
      for (let i = 0; i < positions.length; i += 3) {
        const vx = positions[i] ?? 0
        const vy = positions[i + 1] ?? 0
        const vz = positions[i + 2] ?? 0
        s = (s * 1664525 + 1013904223) >>> 0
        const jitter = 0.78 + ((s % 1000) / 1000) * 0.44
        const flattenY = vy < 0 ? 0.65 : 0.88
        positions[i] = vx * jitter
        positions[i + 1] = vy * jitter * flattenY
        positions[i + 2] = vz * jitter
      }
      rock.setVerticesData(VertexBuffer.PositionKind, positions)
      rock.createNormals(false)
    }
    return rock
  }

  /**
   * Low-poly rounded sandbag pillow template keeping exact 1.1 × 0.42 × 0.58 cover size
   * while looking organic instead of sharp cardboard bricks.
   */
  private createSandbagTemplate(scene: Scene): Mesh {
    const bag = MeshBuilder.CreateSphere(
      'sandbagTemplate',
      { diameterX: 1.12, diameterY: 0.44, diameterZ: 0.6, segments: 5 },
      scene,
    )
    const positions = bag.getVerticesData(VertexBuffer.PositionKind)
    if (positions) {
      for (let i = 0; i < positions.length; i += 3) {
        const vx = positions[i] ?? 0
        const vy = positions[i + 1] ?? 0
        const vz = positions[i + 2] ?? 0
        // Slightly square off ends and flatten underside so bags stack firmly
        const flatY = vy < -0.08 ? -0.21 + (vy + 0.08) * 0.25 : vy
        const bulge = 1 + (1 - Math.min(1, Math.abs(vx) / 0.56)) * 0.06
        positions[i] = vx
        positions[i + 1] = flatY
        positions[i + 2] = vz * bulge
      }
      bag.setVerticesData(VertexBuffer.PositionKind, positions)
      bag.createNormals(false)
    }
    return bag
  }

  private buildIslandRocks(scene: Scene): Mesh {
    const templates = [
      this.createOrganicBoulder(scene, 11),
      this.createOrganicBoulder(scene, 29),
      this.createOrganicBoulder(scene, 47),
    ]

    const rockParts: Mesh[] = []
    const scratchScale = new Vector3()
    const scratchPos = new Vector3()
    const scratchRot = new Quaternion()
    const scratchMatrix = new Matrix()

    let s = 771239
    const rand = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0
      return (s % 10000) / 10000
    }

    // Guaranteed 44m jittered grid across EVERY open field so NO ground is ever empty
    // Every 5th boulder = Giant Squad-Cover Rock Formation (4-player squad cover)
    const cellSize = 44
    let placed = 0
    for (let gx = -440; gx <= 440; gx += cellSize) {
      for (let gz = -440; gz <= 440; gz += cellSize) {
        const x = gx + (rand() - 0.5) * (cellSize * 0.68)
        const z = gz + (rand() - 0.5) * (cellSize * 0.68)

        if (Math.hypot(x, z) > 495) continue
        if (Math.hypot(x, z) < 54) continue
        if (Math.hypot(x + 265, z + 305) < 84) continue
        if (x > 346 && x < 468 && Math.abs(z) < 84) continue
        if (Math.abs(x) < 70 && z > 338 && z < 428) continue
        if (Math.abs(z) < 18 || Math.abs(x) < 18 || Math.abs(z - 260) < 18) continue

        const riverX = getRiverCenterX(z)
        if (Math.abs(x - riverX) < 34) continue

        const y = this.getHeightAt(x, z)
        if (y < 1.1) continue

        const tmpl = templates[placed % templates.length]
        if (!tmpl) continue

        const rotY = rand() * Math.PI * 2
        const isSquadRock = placed % 5 === 0

        if (isSquadRock) {
          // Huge 2-rock formation (13-19m wide, 4.2-5.8m tall) for full squad fights
          const sx = 6.6 + rand() * 3.0
          const sy = 4.4 + rand() * 1.6
          const sz = 4.2 + rand() * 2.0

          const mainRock = tmpl.clone(`squadRockMain_${placed}`)
          scratchScale.set(sx, sy, sz)
          Quaternion.FromEulerAnglesToRef(rand() * 0.16, rotY, rand() * 0.16, scratchRot)
          scratchPos.set(x, y + sy * 0.1 - 0.8, z)
          Matrix.ComposeToRef(scratchScale, scratchRot, scratchPos, scratchMatrix)
          mainRock.bakeTransformIntoVertices(scratchMatrix)
          rockParts.push(mainRock)

          const sideTmpl = templates[(placed + 1) % templates.length] ?? tmpl
          const ox = Math.cos(rotY) * (sx * 0.62)
          const oz = -Math.sin(rotY) * (sx * 0.62)
          const sideY = this.getHeightAt(x + ox, z + oz)
          const sideSy = 3.0 + rand() * 1.3
          const sideRock = sideTmpl.clone(`squadRockSide_${placed}`)
          scratchScale.set(4.0 + rand() * 1.6, sideSy, 3.4 + rand() * 1.4)
          Quaternion.FromEulerAnglesToRef(rand() * 0.18, rotY + 0.75, rand() * 0.18, scratchRot)
          scratchPos.set(x + ox, sideY + sideSy * 0.1 - 0.65, z + oz)
          Matrix.ComposeToRef(scratchScale, scratchRot, scratchPos, scratchMatrix)
          sideRock.bakeTransformIntoVertices(scratchMatrix)
          rockParts.push(sideRock)
        } else {
          // Large solo/duo cover boulder (5-8m wide, 2.2-3.4m tall)
          const baseScale = y > 16 ? 2.8 + rand() * 2.0 : 2.4 + rand() * 1.6
          const sx = baseScale * (0.95 + rand() * 0.45)
          const sy = baseScale * (0.82 + rand() * 0.34)
          const sz = baseScale * (0.95 + rand() * 0.45)

          const clone = tmpl.clone(`islandRock_${placed}`)
          scratchScale.set(sx, sy, sz)
          Quaternion.FromEulerAnglesToRef(rand() * 0.22, rotY, rand() * 0.22, scratchRot)
          scratchPos.set(x, y + sy * 0.12 - 0.5, z)
          Matrix.ComposeToRef(scratchScale, scratchRot, scratchPos, scratchMatrix)
          clone.bakeTransformIntoVertices(scratchMatrix)
          rockParts.push(clone)
        }

        placed++
      }
    }

    for (const t of templates) {
      t.dispose()
    }

    const merged = Mesh.MergeMeshes(rockParts, true, true)
    return merged ?? (rockParts[0] as Mesh)
  }

  private buildSmallTacticalObjects(scene: Scene): { sandbags: Mesh; barrels: Mesh } {
    const sandbagTemplate = this.createSandbagTemplate(scene)
    const sandbagParts: Mesh[] = []
    const barrelParts: Mesh[] = []

    const oneScale = Vector3.One()
    const scratchPos = new Vector3()
    const scratchRot = new Quaternion()
    const scratchMatrix = new Matrix()

    const addSandbagWall = (cx: number, cz: number, rotY: number): void => {
      const gy = this.getHeightAt(cx, cz)
      const cos = Math.cos(rotY)
      const sin = Math.sin(rotY)
      Quaternion.FromEulerAnglesToRef(0, rotY, 0, scratchRot)

      for (let row = 0; row < 2; row++) {
        const count = row === 0 ? 3 : 2
        for (let i = 0; i < count; i++) {
          const lx = (i - (count - 1) * 0.5) * 1.15
          const ly = 0.2 + row * 0.38
          const wx = cx + lx * cos
          const wz = cz - lx * sin

          const bag = sandbagTemplate.clone(`sandbag_${row}_${i}`)
          scratchPos.set(wx, gy + ly, wz)
          Matrix.ComposeToRef(oneScale, scratchRot, scratchPos, scratchMatrix)
          bag.bakeTransformIntoVertices(scratchMatrix)
          sandbagParts.push(bag)
        }
      }
    }

    const addBarrelCluster = (cx: number, cz: number): void => {
      const offsets = [
        { dx: 0, dz: 0 },
        { dx: 0.85, dz: 0.25 },
        { dx: 0.35, dz: -0.82 },
      ]
      for (let i = 0; i < offsets.length; i++) {
        const o = offsets[i]
        if (!o) continue
        const x = cx + o.dx
        const z = cz + o.dz
        const gy = this.getHeightAt(x, z)
        const barrel = MeshBuilder.CreateCylinder(
          `oilBarrel_${i}`,
          { diameter: 0.72, height: 1.15, tessellation: 10 },
          scene,
        )
        barrel.bakeTransformIntoVertices(Matrix.Translation(x, gy + 0.575, z))
        barrelParts.push(barrel)
      }
    }

    const coverSpots: Array<{ x: number; z: number; rot: number }> = [
      { x: -16, z: -34, rot: 0.1 },
      { x: 16, z: 34, rot: -0.1 },
      { x: 248, z: -9, rot: 1.57 },
      { x: 248, z: 9, rot: 1.57 },
      { x: 332, z: -9, rot: 1.57 },
      { x: 388, z: -2, rot: 0.2 },
      { x: 416, z: 12, rot: -0.3 },
      { x: -8, z: 365, rot: 0.0 },
      { x: 10, z: 365, rot: 0.15 },
      { x: -265, z: -292, rot: 0.25 },
    ]

    for (const spot of coverSpots) {
      addSandbagWall(spot.x, spot.z, spot.rot)
    }

    sandbagTemplate.dispose()

    const barrelSpots: Array<{ x: number; z: number }> = [
      { x: -20, z: -18 },
      { x: 22, z: 18 },
      { x: 382, z: -18 },
      { x: 414, z: 26 },
      { x: -28, z: 376 },
      { x: 28, z: 376 },
      { x: -285, z: -286 },
      { x: -242, z: -278 },
    ]

    for (const b of barrelSpots) {
      addBarrelCluster(b.x, b.z)
    }

    const mergedSandbags =
      Mesh.MergeMeshes(sandbagParts, true, true) ?? (sandbagParts[0] as Mesh)
    const mergedBarrels = Mesh.MergeMeshes(barrelParts, true, true) ?? (barrelParts[0] as Mesh)

    return { sandbags: mergedSandbags, barrels: mergedBarrels }
  }
}
