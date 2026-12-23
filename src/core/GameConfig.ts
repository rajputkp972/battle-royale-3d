/** Quality preset names for the graphics settings system. */
export type GraphicsQuality = 'low' | 'medium' | 'high'

/** Per-preset rendering targets tuned for browser/mobile GPUs. */
export interface GraphicsPreset {
  /** Cap applied to `window.devicePixelRatio` before computing scaling. */
  maxDevicePixelRatio: number
  /** Multiplier applied on top of the capped DPR (higher = cheaper to render). */
  hardwareScalingMultiplier: number
  /** Whether dynamic shadows are enabled for this preset. */
  shadowsEnabled: boolean
  /** Target frame rate the preset aims to sustain. */
  targetFps: number
}

/**
 * Graphics presets. `low` favors Android Chrome / weak mobile GPUs,
 * `medium` is the desktop baseline, `high` enables full-resolution rendering.
 *
 * Render resolution = screen size x maxDevicePixelRatio / multiplier.
 * Example on a phone with pixel ratio 2:
 *   low    -> 1.25x  (about 62% of native, soft but not blurry)
 *   medium -> 1.5x   (about 75% of native)
 *   high   -> 2.0x   (full native sharpness)
 * To make LOW sharper, raise low.maxDevicePixelRatio (max 2.0).
 * To make LOW faster, lower it (min 1.0).
 */
export const GraphicsPresets: Record<GraphicsQuality, GraphicsPreset> = {
  low: {
    maxDevicePixelRatio: 1.25,
    hardwareScalingMultiplier: 1.0,
    shadowsEnabled: false,
    targetFps: 30,
  },
  medium: {
    maxDevicePixelRatio: 1.5,
    hardwareScalingMultiplier: 1.0,
    shadowsEnabled: true,
    targetFps: 60,
  },
  high: {
    maxDevicePixelRatio: 2.0,
    hardwareScalingMultiplier: 1.0,
    shadowsEnabled: true,
    targetFps: 60,
  },
}

/** Shared, tweakable configuration for the game engine and starting scene. */
export const GameConfig = {
  canvasId: 'renderCanvas',
  engine: {
    antialias: true,
    preserveDrawingBuffer: false,
    stencil: false,
    powerPreference: 'high-performance' as const,
  },
  scene: {
    clearColor: { r: 0.12, g: 0.2, b: 0.3, a: 1 },
  },
} as const

export default GameConfig
