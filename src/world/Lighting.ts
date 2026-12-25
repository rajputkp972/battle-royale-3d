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
const SHADOW_HALF_EXTENT_HIGH = 65
const SHADOW_HALF_EXTENT_MEDIUM = 55
const SUN_OFFSET = new Vector3(45, 90, 32)
const FOCUS_UPDATE_DIST_SQ = 9 // refresh sun anchor only after moving > 3m

/**
 * Outdoor military daylight rig: a soft hemispheric fill plus an
 * angled directional sun driving a tight, player-centered shadow map
 * with zero expensive fullscreen blur passes (budget Android friendly).
 */
export class Lighting {
  readonly scene: Scene
  private readonly hemispheric: HemisphericLight
  private readonly sun: DirectionalLight
  private readonly shadowGenerator: ShadowGenerator
  private readonly lastFocus = new Vector3(Number.NaN, Number.NaN, Number.NaN)
  private shadowsEnabled: boolean
  private currentQuality: GraphicsQuality = 'medium'

  constructor(scene: Scene) {
    this.scene = scene

    this.hemispheric = new HemisphericLight(
      'hemisphericLight',
      new Vector3(0, 1, 0),
      scene,
    )
    this.hemispheric.intensity = 0.58
    this.hemispheric.diffuse = new Color3(0.76, 0.83, 0.92)
    this.hemispheric.groundColor = new Color3(0.28, 0.25, 0.2)

    this.sun = new DirectionalLight('sunLight', new Vector3(-0.5, -1, -0.35), scene)
    this.sun.position.copyFrom(SUN_OFFSET)
    this.sun.intensity = 1.08
    this.sun.diffuse = new Color3(1.0, 0.95, 0.82)
    this.sun.autoCalcShadowZBounds = false
    this.sun.shadowMinZ = 10
    this.sun.shadowMaxZ = 190

    this.shadowGenerator = new ShadowGenerator(SHADOW_MAP_SIZE_MEDIUM, this.sun)
    this.shadowGenerator.useExponentialShadowMap = false
    this.shadowGenerator.useBlurExponentialShadowMap = false
    this.shadowGenerator.usePoissonSampling = false
    this.shadowGenerator.darkness = 0.45

    this.shadowsEnabled = true
    this.applyFrustum(SHADOW_HALF_EXTENT_MEDIUM)
    this.applyQualitySettings('medium')
    this.updateFocus(Vector3.Zero())
  }

  /** Registers a mesh so it casts shadows from the sun. */
  addShadowCaster(mesh: Mesh): void {
    this.shadowGenerator.addShadowCaster(mesh)
  }

  /**
   * Keeps the tight orthographic shadow frustum anchored near the player,
   * texel-snapped so shadows stay sharp without shimmering or wasting map area
   * across the whole 1km island.
   */
  updateFocus(target: Vector3): void {
    if (!this.shadowsEnabled) return
    const dx = target.x - this.lastFocus.x
    const dz = target.z - this.lastFocus.z
    if (dx * dx + dz * dz < FOCUS_UPDATE_DIST_SQ) return

    const halfExtent =
      this.currentQuality === 'high' ? SHADOW_HALF_EXTENT_HIGH : SHADOW_HALF_EXTENT_MEDIUM
    const mapSize =
      this.currentQuality === 'high' ? SHADOW_MAP_SIZE_HIGH : SHADOW_MAP_SIZE_MEDIUM
    const texel = (halfExtent * 2) / mapSize
    const snapX = Math.round(target.x / texel) * texel
    const snapZ = Math.round(target.z / texel) * texel

    this.lastFocus.set(snapX, target.y, snapZ)
    this.sun.position.set(
      snapX + SUN_OFFSET.x,
      target.y + SUN_OFFSET.y,
      snapZ + SUN_OFFSET.z,
    )
    this.sun.setDirectionToTarget(this.lastFocus)
  }

  /** Toggles shadow rendering on/off cleanly for quality presets. */
  setShadowsEnabled(enabled: boolean): void {
    if (enabled === this.shadowsEnabled) return
    this.shadowsEnabled = enabled
    this.applyShadowsEnabled(enabled)
  }

  /** Shadow resolution, filtering, and refresh rate follow the graphics preset. */
  setQuality(quality: GraphicsQuality): void {
    if (quality === this.currentQuality) return
    this.currentQuality = quality
    this.applyQualitySettings(quality)
  }

  /** Releases light and shadow generator GPU resources. */
  dispose(): void {
    this.shadowGenerator.dispose()
    this.sun.dispose()
    this.hemispheric.dispose()
  }

  private applyFrustum(halfExtent: number): void {
    this.sun.orthoLeft = -halfExtent
    this.sun.orthoRight = halfExtent
    this.sun.orthoBottom = -halfExtent
    this.sun.orthoTop = halfExtent
  }

  private applyQualitySettings(quality: GraphicsQuality): void {
    if (quality === 'low') {
      this.applyShadowsEnabled(false)
      return
    }

    const isHigh = quality === 'high'
    const size = isHigh ? SHADOW_MAP_SIZE_HIGH : SHADOW_MAP_SIZE_MEDIUM
    const halfExtent = isHigh ? SHADOW_HALF_EXTENT_HIGH : SHADOW_HALF_EXTENT_MEDIUM

    const map = this.shadowGenerator.getShadowMap()
    if (map && map.getSize().width !== size) {
      map.resize(size)
    }

    this.applyFrustum(halfExtent)
    // Skip expensive 2-pass blur ESM; use fast PCF low on HIGH and crisp shadow map on MED
    this.shadowGenerator.useExponentialShadowMap = false
    this.shadowGenerator.useBlurExponentialShadowMap = false
    this.shadowGenerator.usePercentageCloserFiltering = isHigh
    if (isHigh) {
      this.shadowGenerator.filteringQuality = ShadowGenerator.QUALITY_LOW
    }
    this.shadowGenerator.bias = isHigh ? 0.001 : 0.0022
    this.shadowGenerator.normalBias = isHigh ? 0.03 : 0.045

    if (this.shadowsEnabled) {
      this.applyShadowsEnabled(true)
    }
  }

  private applyShadowsEnabled(enabled: boolean): void {
    this.sun.shadowEnabled = enabled
    const map = this.shadowGenerator.getShadowMap()
    if (map) {
      // MED refreshes shadow map every 2nd frame to halve GPU cost on budget phones
      map.refreshRate = enabled ? (this.currentQuality === 'high' ? 1 : 2) : 0
    }
  }
}
