import {
  ArcRotateCamera,
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Observer,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core'
import { Camera } from '../player/Camera'
import { Character } from '../player/Character'
import { CharacterAnimation } from '../player/Animation'
import { MovePad } from '../player/MovePad'
import { Movement } from '../player/Movement'
import { Lighting } from './Lighting'
import { TerrainSystem } from './terrain/TerrainSystem'
import { GrassSystem } from './vegetation/GrassSystem'
import { TreeSystem } from './vegetation/TreeSystem'
import { WaterSystem } from './water/WaterSystem'
import { RoadSystem } from './RoadSystem'
import { BuildingSystem } from './buildings/BuildingSystem'
import { EnvironmentProps } from './EnvironmentProps'
import { SkyWeatherSystem } from './SkyWeatherSystem'
import type { GraphicsQuality } from '../core/GameConfig'
import { GraphicsPresets } from '../core/GameConfig'

export class World {
  readonly scene: Scene
  private readonly camera: Camera
  private readonly lighting: Lighting
  private readonly terrain: TerrainSystem
  private readonly grass: GrassSystem
  private readonly trees: TreeSystem
  private readonly water: WaterSystem
  private readonly roads: RoadSystem
  private readonly buildings: BuildingSystem
  private readonly props: EnvironmentProps
  private readonly skyWeather: SkyWeatherSystem

  private readonly character: Character
  private readonly characterAnim: CharacterAnimation
  private readonly movePad: MovePad
  private readonly movement: Movement
  private readonly sharedTextures: Texture[] = []
  private loopObserver: Observer<Scene> | null = null

  constructor(scene: Scene) {
    this.scene = scene
    this.scene.skipPointerMovePicking = true
    this.scene.skipPointerDownPicking = true
    this.scene.skipPointerUpPicking = true
    this.lighting = new Lighting(scene)
    this.terrain = new TerrainSystem(scene)
    this.camera = new Camera(scene)
    this.camera.setHeightQuery((x, z) => this.terrain.getHeightAt(x, z))
    this.grass = new GrassSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.trees = new TreeSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.water = new WaterSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.roads = new RoadSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.buildings = new BuildingSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.props = new EnvironmentProps(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.skyWeather = new SkyWeatherSystem(scene)

    // Spawn player character cleanly on ground
    const spawnX = 0
    const spawnZ = -6
    const spawnY = this.terrain.getHeightAt(spawnX, spawnZ)
    this.character = new Character(scene, new Vector3(spawnX, spawnY, spawnZ))
    // The soldier model loads a moment later: its meshes cast shadows once they exist.
    this.character.onModelReady = (meshes) => {
      for (const m of meshes) {
        if (m instanceof Mesh && m.getTotalVertices() > 0) {
          this.registerShadowCaster(m)
        }
      }
    }
    this.characterAnim = new CharacterAnimation(this.character.rig)
    this.movePad = new MovePad()
    this.movement = new Movement(
      scene,
      this.character,
      this.characterAnim,
      this.movePad,
      this.camera,
      (x, z) => this.terrain.getHeightAt(x, z),
    )

    this.camera.setFollowTarget(
      () => this.character.position,
      () => this.movement.getCameraHeightOffset(),
    )
  }

  build(): void {
    this.enhanceTerrainDetail()
    this.createStructures()
    this.splitBigPickableMeshes()
    this.startPlayerLoop()
  }

  attachCamera(canvas: HTMLCanvasElement): void {
    this.camera.attachControl(canvas)
  }

  setShadowsEnabled(enabled: boolean): void {
    this.lighting.setShadowsEnabled(enabled)
  }

  applyGraphicsQuality(quality: GraphicsQuality): void {
    const preset = GraphicsPresets[quality]
    const aniso = quality === 'low' ? 1 : quality === 'medium' ? 4 : 8
    for (const tex of this.sharedTextures) {
      tex.anisotropicFilteringLevel = aniso
    }
    this.lighting.setShadowsEnabled(preset.shadowsEnabled)
    this.lighting.setQuality(quality)
    this.grass.setQuality(quality)
    this.trees.setQuality(quality)
    this.water.setQuality(quality)
    this.roads.setQuality(quality)
    this.buildings.setQuality(quality)
    this.props.setQuality(quality)
    this.skyWeather.setQuality(quality)
  }

  private startPlayerLoop(): void {
    this.loopObserver = this.scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() * 0.001)
      this.movement.update(dt)
      this.camera.update(dt)

      // Camera squeezed against a wall: hide the body instead of filling the screen with it
      const cam = this.scene.activeCamera
      if (cam instanceof ArcRotateCamera) {
        if (cam.radius < 0.85) this.character.setVisible(false)
        else if (cam.radius > 1.0) this.character.setVisible(true)
      }
    })
  }

  /**
   * Big merged meshes (rocks, roads, house parts, tree colliders) are split into index
   * chunks. Every chunk gets its own bounding box, so the movement and camera rays test
   * only the few chunks near the player instead of every triangle of the whole island,
   * and the GPU skips chunks that are off screen. Nothing is added or removed from the
   * world: same objects, same positions, on every graphics preset.
   */
  private splitBigPickableMeshes(): void {
    for (const m of this.scene.meshes) {
      if (!(m instanceof Mesh)) continue
      if (!m.isPickable) continue
      if (!m.isVisible && m.name !== 'treeTrunkColliders') continue
      if (m.thinInstanceCount > 0 || m.skeleton) continue
      if (!m.subMeshes || m.subMeshes.length !== 1) continue
      const tris = m.getTotalIndices() / 3
      if (tris < 1500) continue
      m.subdivide(Math.min(16, Math.ceil(tris / 500)))
    }
  }

  private enhanceTerrainDetail(): void {
    // Use natural soil texture on terrain so earthy ground is clearly visible
    const soilTex = new Texture('/assets/textures/soil.jpg', this.scene)
    soilTex.uScale = 95
    soilTex.vScale = 95
    this.sharedTextures.push(soilTex)

    for (const mesh of this.scene.meshes) {
      if (
        mesh.isVerticesDataPresent(VertexBuffer.ColorKind) &&
        mesh.getTotalVertices() > 1000 &&
        mesh.material instanceof StandardMaterial &&
        !mesh.material.diffuseTexture
      ) {
        mesh.material.diffuseTexture = soilTex
        mesh.material.diffuseColor = new Color3(1.18, 1.08, 0.94)
        mesh.material.emissiveColor = new Color3(0.08, 0.065, 0.045)
      }
    }
  }

  private createStructures(): void {
    this.createBunker(new Vector3(-26, 0, -22))
    this.createBunker(new Vector3(28, 0, 24))
    this.createWatchtower(new Vector3(-28, 0, 26))
    this.createCoverBarriers()
    this.createCrates()
  }

  private createBunker(origin: Vector3): void {
    const mat = this.sharedTexturedMaterial(
      'concreteMat',
      '/assets/textures/wall.jpg',
      1,
      new Color3(0.84, 0.82, 0.78),
    )
    const trimMat = this.sharedFlatMaterial('bunkerTrimMat', new Color3(0.28, 0.27, 0.25))
    const w = 12
    const d = 9
    const h = 4.5
    const wallT = 0.4
    const groundY = this.terrain.getHeightAt(origin.x, origin.z)

    const floor = this.worldUvBox('bunkerFloor', w, 0.3, d, mat)
    floor.position.set(origin.x, groundY + 0.05, origin.z)
    floor.receiveShadows = true

    const roof = this.worldUvBox('bunkerRoof', w + 0.16, 0.3, d + 0.16, mat)
    roof.position.set(origin.x, groundY + h + 0.15, origin.z)
    this.registerShadowCaster(roof)

    // Keep walls strictly between floor top (0.20) and roof bottom (h) and inset side walls
    // from front/back walls so corner/seam faces never overlap or Z-fight.
    const doorHalf = 1.3
    const frontSegW = (w - doorHalf * 2) / 2
    const frontZ = -d / 2
    const wallH = h - 0.22
    const wallCenterY = groundY + 0.21 + wallH * 0.5
    const wallSpecs = [
      { x: -(doorHalf + frontSegW / 2), z: frontZ, width: frontSegW, depth: wallT },
      { x: doorHalf + frontSegW / 2, z: frontZ, width: frontSegW, depth: wallT },
      { x: 0, z: d / 2, width: w, depth: wallT },
      { x: -w / 2, z: 0, width: wallT, depth: d - wallT - 0.02 },
      { x: w / 2, z: 0, width: wallT, depth: d - wallT - 0.02 },
    ]
    for (const s of wallSpecs) {
      const wall = this.worldUvBox('bunkerWall', s.width, wallH, s.depth, mat)
      wall.position.set(origin.x + s.x, wallCenterY, origin.z + s.z)
      this.registerShadowCaster(wall)
    }

    // Lintel cleanly recessed from roof/jambs (no overlap) + distinct doorway frame
    const lintelH = 0.88
    const lintel = this.worldUvBox('bunkerLintel', doorHalf * 2 - 0.02, lintelH, wallT, mat)
    lintel.position.set(origin.x, groundY + h - 0.01 - lintelH * 0.5, origin.z + frontZ)
    this.registerShadowCaster(lintel)

    const doorH = h - lintelH - 0.24
    const leftJamb = this.box('bunkerDoorFrameL', 0.1, doorH, wallT + 0.05, trimMat)
    leftJamb.position.set(origin.x - doorHalf + 0.05, groundY + 0.21 + doorH * 0.5, origin.z + frontZ)
    const rightJamb = this.box('bunkerDoorFrameR', 0.1, doorH, wallT + 0.05, trimMat)
    rightJamb.position.set(origin.x + doorHalf - 0.05, groundY + 0.21 + doorH * 0.5, origin.z + frontZ)
    const topFrame = this.box('bunkerDoorFrameTop', doorHalf * 2 + 0.16, 0.1, wallT + 0.05, trimMat)
    topFrame.position.set(origin.x, groundY + 0.21 + doorH + 0.04, origin.z + frontZ)
  }

  private createWatchtower(origin: Vector3): void {
    const mat = this.sharedTexturedMaterial(
      'towerMat',
      '/assets/textures/wood.jpg',
      1,
      new Color3(0.88, 0.83, 0.76),
    )
    const railMat = this.sharedFlatMaterial('towerSteelRailMat', new Color3(0.24, 0.26, 0.29))
    const footprint = 6
    const platformHeight = 7
    const pillarSize = 0.5
    const groundY = this.terrain.getHeightAt(origin.x, origin.z)

    const offsets = [
      { x: -footprint / 2, z: -footprint / 2 },
      { x: footprint / 2, z: -footprint / 2 },
      { x: -footprint / 2, z: footprint / 2 },
      { x: footprint / 2, z: footprint / 2 },
    ]
    for (const o of offsets) {
      const pillar = this.worldUvBox('towerPillar', pillarSize, platformHeight + 0.4, pillarSize, mat)
      pillar.position.set(origin.x + o.x, groundY + (platformHeight - 0.4) * 0.5, origin.z + o.z)
      this.registerShadowCaster(pillar)
    }

    const platform = this.worldUvBox(
      'towerPlatform',
      footprint + pillarSize,
      0.4,
      footprint + pillarSize,
      mat,
    )
    platform.position.set(origin.x, groundY + platformHeight, origin.z)
    this.registerShadowCaster(platform)

    // Leave a 1.8m stair entry opening on the -Z courtyard side (x = -0.9..+0.9) so stairs
    // stay clear of the HQ south compound wall at z = 38, and guard all other sides.
    const railH = 1.02
    const sideSegW = (footprint - 1.8) * 0.5
    const railSpecs = [
      { x: 0, z: footprint / 2, width: footprint - 0.52, depth: 0.14 },
      { x: -(0.9 + sideSegW * 0.5), z: -footprint / 2, width: sideSegW, depth: 0.14 },
      { x: 0.9 + sideSegW * 0.5, z: -footprint / 2, width: sideSegW, depth: 0.14 },
      { x: -footprint / 2, z: 0, width: 0.14, depth: footprint - 0.52 },
      { x: footprint / 2, z: 0, width: 0.14, depth: footprint - 0.52 },
    ]
    const railParts: Mesh[] = []
    for (const r of railSpecs) {
      const rail = this.worldUvBox('towerRail', r.width, railH, r.depth, mat)
      rail.position.set(
        origin.x + r.x,
        groundY + platformHeight + 0.21 + railH / 2,
        origin.z + r.z,
      )
      this.registerShadowCaster(rail)
      railParts.push(rail)
    }

    // Climbable wooden stairs + top landing + iron handrails leading up to the -Z opening
    const topLanding = this.worldUvBox('towerStairLanding', 2.0, 0.34, 1.3, mat)
    topLanding.position.set(origin.x, groundY + platformHeight + 0.03, origin.z - footprint * 0.5 - 0.98)
    this.registerShadowCaster(topLanding)

    const stepCount = 22
    const zStart = origin.z - footprint * 0.5 - 8.6
    const zEnd = origin.z - footprint * 0.5 - 1.64
    for (let i = 0; i < stepCount; i++) {
      const t = (i + 1) / stepCount
      const stepY = groundY + (platformHeight + 0.2) * t
      const stepZ = zStart + (zEnd - zStart) * t
      const step = this.worldUvBox(`towerStep_${i}`, 1.72, 0.22, 0.38, mat)
      step.position.set(origin.x, stepY - 0.11, stepZ)
      this.registerShadowCaster(step)
    }

    const slopeDz = zEnd - zStart
    const slopeDy = platformHeight + 0.2
    const slopeLen = Math.hypot(slopeDz, slopeDy)
    const slopeAngle = Math.atan2(slopeDy, slopeDz)
    const midY = groundY + slopeDy * 0.5 + 0.95
    const midZ = (zStart + zEnd) * 0.5
    for (const side of [-0.9, 0.9]) {
      const handrail = MeshBuilder.CreateBox('towerHandrail', { width: 0.08, height: 0.08, depth: slopeLen + 0.3 }, this.scene)
      handrail.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(-slopeAngle, 0, 0),
          new Vector3(origin.x + side, midY, midZ),
        ),
      )
      handrail.material = railMat
      // End landing side guards so player can't walk off the sides of the top landing
      const topGuard = this.box('towerTopGuard', 0.08, 1.0, 1.3, railMat)
      topGuard.position.set(origin.x + side, groundY + platformHeight + 0.72, origin.z - footprint * 0.5 - 0.98)
    }
    void railParts
  }

  private createCoverBarriers(): void {
    const mat = this.sharedTexturedMaterial(
      'barrierMat',
      '/assets/textures/wall.jpg',
      1,
      new Color3(0.78, 0.76, 0.71),
    )
    const placements: Array<{ x: number; z: number; rot: number }> = [
      { x: -8, z: 4, rot: 0.2 },
      { x: 6, z: -5, rot: -0.3 },
      { x: 10, z: 8, rot: 1.1 },
      { x: -12, z: -8, rot: 0.8 },
      { x: 0, z: 12, rot: 0 },
      { x: 14, z: -12, rot: 1.6 },
    ]
    for (const p of placements) {
      const groundY = this.terrain.getHeightAt(p.x, p.z)
      const barrier = this.worldUvBox('barrier', 4, 1.2, 0.8, mat)
      barrier.position.set(p.x, groundY + 0.6, p.z)
      barrier.rotation.y = p.rot
      this.registerShadowCaster(barrier)
    }
  }

  private createCrates(): void {
    const crateMat = this.sharedTexturedMaterial(
      'crateMat',
      '/assets/textures/wood.jpg',
      1,
      new Color3(0.92, 0.86, 0.76),
    )
    const battenMat = this.sharedFlatMaterial('crateBattenMat', new Color3(0.24, 0.19, 0.13))
    const placements: Array<{ x: number; z: number; size: number }> = [
      { x: -5, z: -3, size: 1.4 },
      { x: -3.6, z: -2.2, size: 1.0 },
      { x: 8, z: 3, size: 1.6 },
      { x: 9.8, z: 3.8, size: 1.2 },
      { x: -16, z: 10, size: 1.5 },
      { x: 18, z: -7, size: 1.3 },
    ]
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]
      if (!p) continue
      const s = p.size
      const groundY = this.terrain.getHeightAt(p.x, p.z)
      const rot = (i * 0.17) % 0.5
      const cy = groundY + s * 0.5
      const parts: Mesh[] = []

      const core = MeshBuilder.CreateBox(`crateCore_${i}`, { width: s - 0.06, height: s - 0.06, depth: s - 0.06 }, this.scene)
      this.applyBoxWorldUvs(core, s - 0.06, s - 0.06, s - 0.06, 0.85)
      core.material = crateMat
      core.position.set(p.x, cy, p.z)
      core.rotation.y = rot
      this.registerShadowCaster(core)

      // Outer wooden/steel reinforcement ribs (separated cleanly from core so zero Z-fighting)
      const frameParts: Mesh[] = []
      const strip = Math.max(0.08, s * 0.09)
      const hs = s * 0.5
      const addPart = (w: number, h: number, d: number, lx: number, ly: number, lz: number): void => {
        const b = MeshBuilder.CreateBox('crateTrim', { width: w, height: h, depth: d }, this.scene)
        b.bakeTransformIntoVertices(Matrix.Translation(lx, ly, lz))
        frameParts.push(b)
      }
      for (const sx of [-hs + strip * 0.5, hs - strip * 0.5]) {
        for (const sz of [-hs + strip * 0.5, hs - strip * 0.5]) {
          addPart(strip, s, strip, sx, 0, sz)
        }
      }
      for (const sy of [-hs + strip * 0.5, hs - strip * 0.5]) {
        addPart(s - strip * 2 - 0.01, strip, strip, 0, sy, -hs + strip * 0.5)
        addPart(s - strip * 2 - 0.01, strip, strip, 0, sy, hs - strip * 0.5)
        addPart(strip, strip, s - strip * 2 - 0.01, -hs + strip * 0.5, sy, 0)
        addPart(strip, strip, s - strip * 2 - 0.01, hs - strip * 0.5, sy, 0)
      }
      const mergedTrim = Mesh.MergeMeshes(frameParts, true, true)
      if (mergedTrim) {
        mergedTrim.name = `crateFrame_${i}`
        mergedTrim.material = battenMat
        mergedTrim.position.set(p.x, cy, p.z)
        mergedTrim.rotation.y = rot
        mergedTrim.isPickable = false
      }
      void parts
    }
  }

  private worldUvBox(
    name: string,
    w: number,
    h: number,
    d: number,
    mat: StandardMaterial,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene)
    this.applyBoxWorldUvs(mesh, w, h, d, 0.5)
    mesh.material = mat
    return mesh
  }

  private applyBoxWorldUvs(mesh: Mesh, w: number, h: number, d: number, tilePerMetre: number): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind)
    if (!positions || !normals || !uvs) return
    for (let i = 0; i < uvs.length; i += 2) {
      const v = (i / 2) * 3
      const nx = Math.abs(normals[v] ?? 0)
      const ny = Math.abs(normals[v + 1] ?? 0)
      const nz = Math.abs(normals[v + 2] ?? 0)
      const px = (positions[v] ?? 0) + w * 0.5
      const py = (positions[v + 1] ?? 0) + h * 0.5
      const pz = (positions[v + 2] ?? 0) + d * 0.5
      if (ny >= nx && ny >= nz) {
        uvs[i] = px * tilePerMetre
        uvs[i + 1] = pz * tilePerMetre
      } else if (nx >= nz) {
        uvs[i] = pz * tilePerMetre
        uvs[i + 1] = py * tilePerMetre
      } else {
        uvs[i] = px * tilePerMetre
        uvs[i + 1] = py * tilePerMetre
      }
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uvs)
  }

  private box(
    name: string,
    w: number,
    h: number,
    d: number,
    mat: StandardMaterial,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene)
    mesh.material = mat
    return mesh
  }

  private registerShadowCaster(mesh: Mesh): void {
    this.lighting.addShadowCaster(mesh)
  }

  private sharedFlatMaterial(name: string, color: Color3): StandardMaterial {
    const existing = this.scene.getMaterialByName(name) as StandardMaterial | null
    if (existing) return existing
    const mat = new StandardMaterial(name, this.scene)
    mat.diffuseColor = color
    mat.emissiveColor = color.scale(0.14)
    mat.specularColor = new Color3(0.06, 0.06, 0.06)
    return mat
  }

  private sharedTexturedMaterial(
    name: string,
    texUrl: string,
    uvRepeat: number,
    tint: Color3,
  ): StandardMaterial {
    const existing = this.scene.getMaterialByName(name) as StandardMaterial | null
    if (existing) return existing
    const mat = new StandardMaterial(name, this.scene)
    const tex = new Texture(texUrl, this.scene)
    tex.uScale = uvRepeat
    tex.vScale = uvRepeat
    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    this.sharedTextures.push(tex)
    mat.diffuseTexture = tex
    mat.diffuseColor = tint
    mat.emissiveColor = new Color3(0.09, 0.08, 0.075)
    mat.specularColor = new Color3(0.06, 0.06, 0.06)
    return mat
  }

  dispose(): void {
    if (this.loopObserver) {
      this.scene.onBeforeRenderObservable.remove(this.loopObserver)
      this.loopObserver = null
    }
    this.characterAnim.dispose()
    this.movement.dispose()
    this.camera.dispose()
    this.movePad.dispose()
    this.character.dispose()
    this.skyWeather.dispose()
    this.water.dispose()
  }
        }
    
