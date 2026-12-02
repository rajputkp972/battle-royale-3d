import {
  Color3,
  Color4,
  DynamicTexture,
  Mesh,
  MeshBuilder,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import { Camera } from '../player/Camera'
import { Lighting } from './Lighting'
import { TerrainSystem } from './terrain/TerrainSystem'
import { GrassSystem } from './vegetation/GrassSystem'
import { TreeSystem } from './vegetation/TreeSystem'
import { WaterSystem } from './water/WaterSystem'
import { RoadSystem } from './roads/RoadSystem'
import { BuildingSystem } from './buildings/BuildingSystem'
import type { GraphicsQuality } from '../core/GameConfig'
import { GraphicsPresets } from '../core/GameConfig'

/**
 * Complete 3D Battle Royale island world on the 1300×1300 terrain.
 */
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

  constructor(scene: Scene) {
    this.scene = scene
    this.lighting = new Lighting(scene)
    this.terrain = new TerrainSystem(scene)
    this.camera = new Camera(scene)
    this.camera.setHeightQuery((x, z) => this.terrain.getHeightAt(x, z))
    this.grass = new GrassSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.trees = new TreeSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.water = new WaterSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.roads = new RoadSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.buildings = new BuildingSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
  }

  build(): void {
    this.applySkyAndFog()
    this.enhanceTerrainDetail()
    this.createStructures()
    this.preventCameraGroundClip()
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
    this.grass.setQuality(quality)
    this.trees.setQuality(quality)
    this.water.setQuality(quality)
    this.roads.setQuality(quality)
    this.buildings.setQuality(quality)
  }

  /** Applies soil/grass grain texture strictly to the high-vertex terrain mesh only. */
  private enhanceTerrainDetail(): void {
    const tex = new DynamicTexture('terrainGrainTex', { width: 256, height: 256 }, this.scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#d8dfd2'
    ctx.fillRect(0, 0, 256, 256)

    let s = 918273
    for (let i = 0; i < 2400; i++) {
      s = (s * 1664525 + 1013904223) >>> 0
      const x = s % 256
      s = (s * 1664525 + 1013904223) >>> 0
      const y = s % 256
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.16)' : 'rgba(45,62,38,0.18)'
      ctx.fillRect(x, y, 2, 3)
    }
    tex.uScale = 110
    tex.vScale = 110
    tex.update()

    for (const mesh of this.scene.meshes) {
      if (
        mesh.useVertexColors &&
        mesh.getTotalVertices() > 1000 &&
        mesh.material instanceof StandardMaterial
      ) {
        mesh.material.diffuseTexture = tex
      }
    }
  }

  private preventCameraGroundClip(): void {
    this.scene.onBeforeRenderObservable.add(() => {
      const cam = this.scene.activeCamera
      if (!cam) return
      const minY = this.terrain.getHeightAt(cam.position.x, cam.position.z) + 2.0
      if (cam.position.y < minY) {
        cam.position.y = minY
      }
    })
  }

  private applySkyAndFog(): void {
    this.scene.clearColor = new Color4(0.46, 0.72, 0.95, 1)
    this.scene.fogMode = Scene.FOGMODE_EXP2
    this.scene.fogColor = new Color3(0.58, 0.78, 0.94)
    this.scene.fogDensity = 0.00045
  }

  private createStructures(): void {
    this.createBunker(new Vector3(-26, 0, -22))
    this.createBunker(new Vector3(28, 0, 24))
    this.createWatchtower(new Vector3(-28, 0, 26))
    this.createCoverBarriers()
    this.createCrates()
    this.createScaleMarker()
  }

  private createBunker(origin: Vector3): void {
    const mat = this.sharedMaterial('concreteMat', new Color3(0.62, 0.62, 0.58))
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

    const wallSpecs = [
      { x: 0, z: -d / 2, width: w, depth: wallT },
      { x: 0, z: d / 2, width: w, depth: wallT },
      { x: -w / 2, z: 0, width: wallT, depth: d },
      { x: w / 2, z: 0, width: wallT, depth: d },
    ]
    for (const s of wallSpecs) {
      const wall = this.box('bunkerWall', s.width, h, s.depth, mat)
      wall.position.set(origin.x + s.x, groundY + h / 2, origin.z + s.z)
      this.registerShadowCaster(wall)
    }
  }

  private createWatchtower(origin: Vector3): void {
    const mat = this.sharedMaterial('towerMat', new Color3(0.5, 0.48, 0.42))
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
    const mat = this.sharedMaterial('barrierMat', new Color3(0.7, 0.7, 0.66))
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
    const mat = this.sharedMaterial('crateMat', new Color3(0.45, 0.35, 0.22))
    const placements: Array<{ x: number; z: number; size: number }> = [
      { x: -5, z: -3, size: 1.4 },
      { x: -3.6, z: -2.2, size: 1.0 },
      { x: 8, z: 3, size: 1.6 },
      { x: 9.8, z: 3.8, size: 1.2 },
      { x: -16, z: 10, size: 1.5 },
      { x: 18, z: -7, size: 1.3 },
    ]
    for (const p of placements) {
      const groundY = this.terrain.getHeightAt(p.x, p.z)
      const crate = this.box('crate', p.size, p.size, p.size, mat)
      crate.position.set(p.x, groundY + p.size / 2, p.z)
      crate.rotation.y = Math.random() * 0.5
      this.registerShadowCaster(crate)
    }
  }

  private createScaleMarker(): void {
    const mat = this.sharedMaterial('markerMat', new Color3(0.9, 0.88, 0.2))
    const groundY = this.terrain.getHeightAt(0, 0)
    const pillar = this.box('scaleMarker', 0.25, 1.8, 0.25, mat)
    pillar.position.set(0, groundY + 0.9, 0)
    this.registerShadowCaster(pillar)
  }

  private box(name: string, w: number, h: number, d: number, mat: StandardMaterial): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene)
    mesh.material = mat
    return mesh
  }

  private registerShadowCaster(mesh: Mesh): void {
    this.lighting.addShadowCaster(mesh)
  }

  private sharedMaterial(name: string, color: Color3): StandardMaterial {
    const existing = this.scene.getMaterialByName(name) as StandardMaterial | null
    if (existing) return existing
    const mat = new StandardMaterial(name, this.scene)
    mat.diffuseColor = color
    mat.specularColor = new Color3(0.08, 0.08, 0.08)
    return mat
  }
      }
                                             
