import {
  Color3,
  DirectionalLight,
  HemisphericLight,
  Mesh,
  Scene,
  ShadowGenerator,
  Vector3,
} from '@babylonjs/core'

const SHADOW_MAP_SIZE = 1024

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

    this.shadowGenerator = new ShadowGenerator(SHADOW_MAP_SIZE, this.sun)
    this.shadowGenerator.usePoissonSampling = false
    this.shadowGenerator.useExponentialShadowMap = true
    this.shadowGenerator.useBlurExponentialShadowMap = true
    this.shadowGenerator.blurKernel = 16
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

  private applyShadowsEnabled(enabled: boolean): void {
    this.sun.shadowEnabled = enabled
    this.shadowGenerator.getShadowMap()?.renderList
  }
}
