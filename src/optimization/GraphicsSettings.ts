import { Engine } from '@babylonjs/core'
import {
  GraphicsPresets,
  type GraphicsQuality,
} from '../core/GameConfig'

/**
 * Detects whether the current device is likely a mobile/touch device.
 * Uses a combination of touch support, user-agent hints, and screen width.
 */
export function isMobileDevice(): boolean {
  const hasTouch =
    'ontouchstart' in window ||
    (navigator.maxTouchPoints ?? 0) > 0
  const ua = navigator.userAgent || ''
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile|Silk/i.test(ua)
  const narrowScreen = Math.min(window.innerWidth, window.innerHeight) <= 820
  return hasTouch && (uaMobile || narrowScreen)
}

export type QualityChangeListener = (quality: GraphicsQuality) => void

/**
 * Manages the active graphics quality preset and applies it to the
 * Babylon.js engine via hardware scaling level. Designed to be cheap
 * to switch at runtime so presets can be cycled while testing on
 * Android Chrome.
 */
export class GraphicsSettings {
  private readonly engine: Engine
  private quality: GraphicsQuality
  private readonly listeners = new Set<QualityChangeListener>()

  constructor(engine: Engine, initial?: GraphicsQuality) {
    this.engine = engine
    this.quality = initial ?? this.detectDefaultQuality()
    this.applyScaling()
  }

  /** Returns the currently active quality preset name. */
  getQuality(): GraphicsQuality {
    return this.quality
  }

  /** Returns the preset descriptor for the active quality. */
  getPreset() {
    return GraphicsPresets[this.quality]
  }

  /** Registers a callback fired whenever the active preset changes. */
  onQualityChange(listener: QualityChangeListener): void {
    this.listeners.add(listener)
  }

  /** Switches to a new preset and re-applies scaling immediately. */
  setQuality(preset: GraphicsQuality): void {
    if (preset === this.quality) return
    this.quality = preset
    this.applyScaling()
    this.listeners.forEach((l) => l(this.quality))
  }

  /** Re-applies the scaling level. Call after window resize. */
  onResize(): void {
    this.applyScaling()
  }

  /** Detects a sensible default preset for the current device. */
  private detectDefaultQuality(): GraphicsQuality {
    return isMobileDevice() ? 'low' : 'medium'
  }

  /**
   * Computes and applies the hardware scaling level.
   *
   * Babylon's `setHardwareScalingLevel` takes a value where higher =
   * lower resolution (cheaper). We derive it from the capped device
   * pixel ratio multiplied by the preset's multiplier.
   */
  private applyScaling(): void {
    const preset = GraphicsPresets[this.quality]
    const dpr = window.devicePixelRatio || 1
    const cappedDpr = Math.min(dpr, preset.maxDevicePixelRatio)
    const scaling = cappedDpr * preset.hardwareScalingMultiplier
    this.engine.setHardwareScalingLevel(scaling)
  }
}
