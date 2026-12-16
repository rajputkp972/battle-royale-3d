import {
  Color3,
  Mesh,
  MeshBuilder,
  Observer,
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
    for (const m of this.character.getMeshes()) {
      if (m instanceof Mesh) {
        this.registerShadowCaster(m)
      }
    }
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
    })
  }

  private enhanceTerrainDetail(): void {
    // Use natural soil texture on terrain so earthy ground is clearly visible
    const soilTex = new Texture('/assets/textures/soil.jpg', this.scene)
    soilTex.uScale = 95
    soilTex.vScale = 95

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
      2,
      new Color3(0.92, 0.9, 0.86),
    )
    const w = 12
    const d = 9
    const h = 4.5
    const wallT = 0.4
    const groundY = this.terrain.getHeightAt(origin.x, origin.z)

    const floor = this.box('bunkerFloor', w, 0.2, d, mat)
    floor.position.set(origin.x, groundY + 0.1, origin.z)
    floor.receiveShadows = true

    const roof = this.box('bunkerRoof', w, 0.3, d, mat)
    roof.position.set(origin.x, groundY + h, origin.z)
    this.registerShadowCaster(roof)

    // Front wall split into two segments, leaving an open doorway in the middle.
    const doorHalf = 1.3
    const frontSegW = (w - doorHalf * 2) / 2
    const frontZ = -d / 2
    const wallSpecs = [
      { x: -(doorHalf + frontSegW / 2), z: frontZ, width: frontSegW, depth: wallT },
      { x: doorHalf + frontSegW / 2, z: frontZ, width: frontSegW, depth: wallT },
      { x: 0, z: d / 2, width: w, depth: wallT },
      { x: -w / 2, z: 0, width: wallT, depth: d },
      { x: w / 2, z: 0, width: wallT, depth: d },
    ]
    for (const s of wallSpecs) {
      const wall = this.box('bunkerWall', s.width, h, s.depth, mat)
      wall.position.set(origin.x + s.x, groundY + h / 2, origin.z + s.z)
      this.registerShadowCaster(wall)
    }

    // Lintel above the doorway keeps the roof line solid.
    const lintel = this.box('bunkerLintel', doorHalf * 2, 0.9, wallT, mat)
    lintel.position.set(origin.x, groundY + h - 0.45, origin.z + frontZ)
    this.registerShadowCaster(lintel)
  }

  private createWatchtower(origin: Vector3): void {
    const mat = this.sharedTexturedMaterial(
      'towerMat',
      '/assets/textures/wood.jpg',
      2,
      new Color3(0.92, 0.88, 0.82),
    )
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
      const pillar = this.box('towerPillar', pillarSize, platformHeight, pillarSize, mat)
      pillar.position.set(origin.x + o.x, groundY + platformHeight / 2, origin.z + o.z)
      this.registerShadowCaster(pillar)
    }

    const platform = this.box(
      'towerPlatform',
      footprint + pillarSize,
      0.4,
      footprint + pillarSize,
      mat,
    )
    platform.position.set(origin.x, groundY + platformHeight, origin.z)
    this.registerShadowCaster(platform)

    const railH = 1.0
    const railSpecs = [
      { x: 0, z: -footprint / 2, width: footprint, depth: 0.15 },
      { x: 0, z: footprint / 2, width: footprint, depth: 0.15 },
      { x: -footprint / 2, z: 0, width: 0.15, depth: footprint },
      { x: footprint / 2, z: 0, width: 0.15, depth: footprint },
    ]
    for (const r of railSpecs) {
      const rail = this.box('towerRail', r.width, railH, r.depth, mat)
      rail.position.set(
        origin.x + r.x,
        groundY + platformHeight + railH / 2,
        origin.z + r.z,
      )
      this.registerShadowCaster(rail)
    }
  }

  private createCoverBarriers(): void {
    const mat = this.sharedTexturedMaterial(
      'barrierMat',
      '/assets/textures/wall.jpg',
      1,
      new Color3(0.88, 0.86, 0.82),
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
      const barrier = this.box('barrier', 4, 1.2, 0.8, mat)
      barrier.position.set(p.x, groundY + 0.6, p.z)
      barrier.rotation.y = p.rot
      this.registerShadowCaster(barrier)
    }
  }

  private createCrates(): void {
    const mat = this.sharedTexturedMaterial(
      'crateMat',
      '/assets/textures/wood.jpg',
      1,
      new Color3(0.95, 0.92, 0.88),
    )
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
      const groundY = this.terrain.getHeightAt(p.x, p.z)
      const crate = this.box('crate', p.size, p.size, p.size, mat)
      crate.position.set(p.x, groundY + p.size / 2, p.z)
      crate.rotation.y = (i * 0.17) % 0.5
      this.registerShadowCaster(crate)
    }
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
    mat.diffuseTexture = tex
    mat.diffuseColor = tint
    mat.emissiveColor = new Color3(0.12, 0.11, 0.1)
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
