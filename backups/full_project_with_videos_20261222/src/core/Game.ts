import { Engine, Scene } from '@babylonjs/core'
import GameConfig from './GameConfig'
import { SceneManager } from './SceneManager'
import { AssetManager } from './AssetManager'
import { World } from '../world/World'
import { GraphicsSettings } from '../optimization/GraphicsSettings'
import { PerformanceMonitor } from '../optimization/PerformanceMonitor'

/**
 * Top-level game bootstrap. Owns the Babylon.js engine, the
 * active scene, and the high-level systems that operate on it.
 */
export class Game {
  readonly engine: Engine
  readonly sceneManager: SceneManager
  readonly assetManager: AssetManager
  readonly graphics: GraphicsSettings
  private readonly world: World
  private readonly performanceMonitor: PerformanceMonitor

  constructor(canvas: HTMLCanvasElement) {
    // 4th arg `true` lets the engine start with the device pixel ratio.
    // GraphicsSettings then takes over and sets the real resolution
    // for the active quality preset (LOW / MEDIUM / HIGH).
    this.engine = new Engine(canvas, true, { ...GameConfig.engine }, true)

    const scene = new Scene(this.engine)
    scene.clearColor.set(
      GameConfig.scene.clearColor.r,
      GameConfig.scene.clearColor.g,
      GameConfig.scene.clearColor.b,
      GameConfig.scene.clearColor.a,
    )

    // GraphicsSettings is the ONLY place that controls render resolution.
    this.graphics = new GraphicsSettings(this.engine)

    this.sceneManager = new SceneManager(scene)
    // Share the same asset cache that BuildingSystem / TreeSystem use
    // (previously a second, unused AssetManager was created here).
    this.assetManager = AssetManager.forScene(scene)
    this.world = new World(scene)

    this.world.build()
    this.world.attachCamera(canvas)

    // Apply the active preset (shadows + visual settings) on startup,
    // then keep everything in sync whenever the user cycles quality.
    this.world.applyGraphicsQuality(this.graphics.getQuality())

    this.graphics.onQualityChange(() => {
      this.world.applyGraphicsQuality(this.graphics.getQuality())
    })

    this.performanceMonitor = new PerformanceMonitor(
      this.engine,
      scene,
      this.graphics,
    )

    this.startRenderLoop()
    this.attachResizeHandler()
  }

  private startRenderLoop(): void {
    this.engine.runRenderLoop(() => {
      this.sceneManager.scene.render()
      this.performanceMonitor.update(this.engine.getDeltaTime() / 1000)
    })
  }

  private attachResizeHandler(): void {
    window.addEventListener('resize', () => {
      this.engine.resize()
      this.graphics.onResize()
    })
  }
}
