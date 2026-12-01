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
    // 4th arg `true` enables native devicePixelRatio for sharp mobile rendering
    this.engine = new Engine(canvas, true, { ...GameConfig.engine }, true)

    const scene = new Scene(this.engine)
    scene.clearColor.set(
      GameConfig.scene.clearColor.r,
      GameConfig.scene.clearColor.g,
      GameConfig.scene.clearColor.b,
      GameConfig.scene.clearColor.a,
    )

    this.graphics = new GraphicsSettings(this.engine)

    this.sceneManager = new SceneManager(scene)
    this.assetManager = new AssetManager(scene)
    this.world = new World(scene)

    this.world.build()
    this.world.attachCamera(canvas)

    // Apply the active preset (shadows + vegetation density) on startup,
    // then keep everything in sync whenever the user cycles quality.
    this.world.applyGraphicsQuality(this.graphics.getQuality())
    this.applySharpResolution()

    this.graphics.onQualityChange(() => {
      this.world.applyGraphicsQuality(this.graphics.getQuality())
      this.applySharpResolution()
    })

    this.performanceMonitor = new PerformanceMonitor(
      this.engine,
      scene,
      this.graphics,
    )

    this.startRenderLoop()
    this.attachResizeHandler()
  }

  /** Forces crisp HD pixel density (up to 2x DPR) on mobile screens. */
  private applySharpResolution(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    this.engine.setHardwareScalingLevel(1 / dpr)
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
      this.applySharpResolution()
    })
  }
}
