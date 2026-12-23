import {
  Color3,
  DirectionalLight,
  HemisphericLight,
  Mesh,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../core/GameConfig'

const SHADOW_MAP_SIZE_HIGH = 1024
const SHADOW_MAP_SIZE_MEDIUM = 512
/** Small kernel = cheaper blur pass; ESM blur is soft anyway. */
const BLUR_KERNEL_HIGH = 8

/**
 * Outdoor military daylight rig: a soft hemispheric fill plus an
 * angled directional sun driving a mobile-friendly shadow generator.
 */
export class Lighting {
  readonly scene: Scene
  private readonly hemispheric: HemisphericLight
  private readonly sun: DirectionalLight
  private readonly shadowGenerator: ShadowGenerator
  private shadowsEnabled: boolean
  private currentQuality: GraphicsQuality = 'high'

  constructor(scene: Scene) {
    this.scene = scene

    this.hemispheric = new HemisphericLight(
      'hemisphericLight',
      new Vector3(0, 1, 0),
      scene,
    )
    this.hemispheric.intensity = 0.55
    this.hemispheric.diffuse = new Color3(0.75, 0.82, 0.9)
    this.hemispheric.groundColor = new Color3(0.25, 0.24, 0.2)

    this.sun = new DirectionalLight('sunLight', new Vector3(-0.5, -1, -0.35), scene)
    this.sun.position = new Vector3(40, 80, 30)
    this.sun.intensity = 1.1
    this.sun.diffuse = new Color3(1.0, 0.95, 0.82)

    this.shadowGenerator = new ShadowGenerator(SHADOW_MAP_SIZE_HIGH, this.sun)
    this.shadowGenerator.usePoissonSampling = false
    this.shadowGenerator.useExponentialShadowMap = true
    this.shadowGenerator.useBlurExponentialShadowMap = true
    this.shadowGenerator.blurKernel = BLUR_KERNEL_HIGH
    this.shadowGenerator.darkness = 0.55

    this.shadowsEnabled = true
    this.applyShadowsEnabled(true)
  }

  /** Registers a mesh so it casts shadows from the sun. */
  addShadowCaster(mesh: Mesh): void {
    this.shadowGenerator.addShadowCaster(mesh)
  }

  /** Toggles shadow rendering on/off cleanly for quality presets. */
  setShadowsEnabled(enabled: boolean): void {
    if (enabled === this.shadowsEnabled) return
    this.shadowsEnabled = enabled
    this.applyShadowsEnabled(enabled)
  }

  /** Shadow map resolution and blur cost follow the graphics preset. */
  setQuality(quality: GraphicsQuality): void {
    this.applyQualityMapSize(quality)
  }

  private applyQualityMapSize(quality: GraphicsQuality): void {
    if (quality === this.currentQuality) return
    this.currentQuality = quality
    const isHigh = quality === 'high'
    const size = isHigh ? SHADOW_MAP_SIZE_HIGH : SHADOW_MAP_SIZE_MEDIUM
    const map = this.shadowGenerator.getShadowMap()
    if (map) map.resize(size)
    // Skip expensive 2-pass blur & ESM math on MEDIUM (default preview preset)
    this.shadowGenerator.useExponentialShadowMap = isHigh
    this.shadowGenerator.useBlurExponentialShadowMap = isHigh
    this.shadowGenerator.blurKernel = isHigh ? BLUR_KERNEL_HIGH : 0
    this.shadowGenerator.bias = isHigh ? 0.0005 : 0.0025
  }

  private applyShadowsEnabled(enabled: boolean): void {
    this.sun.shadowEnabled = enabled
    const map = this.shadowGenerator.getShadowMap()
    if (map) {
      map.refreshRate = enabled ? 1 : 0
    }
  }
}
