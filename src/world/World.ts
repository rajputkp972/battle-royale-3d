import {
  Color3,
  Color4,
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
import type { GraphicsQuality } from '../core/GameConfig'
import { GraphicsPresets } from '../core/GameConfig'

/**
 * First 3D test world built on the procedural 1300×1300 island
 * terrain. The central Command HQ area keeps the existing military
 * blockout structures (bunkers, watchtower, cover barriers, crates,
 * 1.8m yellow scale marker), with every structure seated on the
 * terrain via `TerrainSystem.getHeightAt` so nothing floats or sinks.
 *
 * Everything is procedural (Babylon primitives + DynamicTexture) so
 * it runs 100% offline with no external assets.
 */
export class World {
  readonly scene: Scene
  private readonly camera: Camera
  private readonly lighting: Lighting
  private readonly terrain: TerrainSystem
  private readonly grass: GrassSystem
  private readonly trees: TreeSystem

  constructor(scene: Scene) {
    this.scene = scene
    this.lighting = new Lighting(scene)
    this.terrain = new TerrainSystem(scene)
    this.camera = new Camera(scene)
    this.camera.setHeightQuery((x, z) => this.terrain.getHeightAt(x, z))
    this.grass = new GrassSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.trees = new TreeSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
  }

  build(): void {
    this.applySkyAndFog()
    this.createStructures()
  }

  attachCamera(canvas: HTMLCanvasElement): void {
    this.camera.attachControl(canvas)
  }

  /** Toggles shadows based on the active graphics preset. */
  setShadowsEnabled(enabled: boolean): void {
    this.lighting.setShadowsEnabled(enabled)
  }

  /**
   * Applies the full graphics quality preset: shadows + vegetation
   * density. Called on startup and whenever the user cycles quality.
   */
  applyGraphicsQuality(quality: GraphicsQuality): void {
    const preset = GraphicsPresets[quality]
    this.lighting.setShadowsEnabled(preset.shadowsEnabled)
    this.grass.setQuality(quality)
    this.trees.setQuality(quality)
  }

  private applySkyAndFog(): void {
    this.scene.clearColor = new Color4(0.55, 0.68, 0.78, 1)
    this.scene.fogMode = Scene.FOGMODE_EXP2
    this.scene.fogColor = new Color3(0.55, 0.68, 0.78)
    // Light fog suited to a 1300m island: distant terrain stays visible.
    this.scene.fogDensity = 0.0012
  }

  private createStructures(): void {
    // Central Command HQ cluster. Terrain at (0,0) is ~4m plateau.
    this.createBunker(new Vector3(-26, 0, -22))
    this.createBunker(new Vector3(28, 0, 24))
    this.createWatchtower(new Vector3(-28, 0, 26))
    this.createCoverBarriers()
    this.createCrates()
    this.createScaleMarker()
  }

  // --- Structures -------------------------------------------------

  /** Simple bunker/warehouse blockout: walls + flat roof. */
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

  /** Watchtower: 4 pillars + elevated platform. */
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
      pillar.position.set(
        origin.x + o.x,
        groundY + platformHeight / 2,
        origin.z + o.z,
      )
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

  /** Concrete cover barriers scattered around the courtyard. */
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

  /** Military crates scattered around the courtyard. */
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

  /** Slim 1.8m marker pillar as a human-height scale reference. */
  private createScaleMarker(): void {
    const mat = this.sharedMaterial('markerMat', new Color3(0.9, 0.88, 0.2))
    const groundY = this.terrain.getHeightAt(0, 0)
    const pillar = this.box('scaleMarker', 0.25, 1.8, 0.25, mat)
    pillar.position.set(0, groundY + 0.9, 0)
    this.registerShadowCaster(pillar)
  }

  // --- Helpers ----------------------------------------------------

  private box(name: string, w: number, h: number, d: number, mat: StandardMaterial): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene)
    mesh.material = mat
    return mesh
  }

  private registerShadowCaster(mesh: Mesh): void {
    this.lighting.addShadowCaster(mesh)
  }

  /** Caches shared materials by name to keep draw calls low. */
  private sharedMaterial(name: string, color: Color3): StandardMaterial {
    const existing = this.scene.getMaterialByName(name) as StandardMaterial | null
    if (existing) return existing
    const mat = new StandardMaterial(name, this.scene)
    mat.diffuseColor = color
    mat.specularColor = new Color3(0.08, 0.08, 0.08)
    return mat
  }
      }
      
