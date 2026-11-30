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
 */
export const GraphicsPresets: Record<GraphicsQuality, GraphicsPreset> = {
  low: {
    maxDevicePixelRatio: 1.0,
    hardwareScalingMultiplier: 1.25,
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
    stencil: true,
    powerPreference: 'high-performance' as const,
  },
  scene: {
    clearColor: { r: 0.12, g: 0.2, b: 0.3, a: 1 },
  },
} as const

export default GameConfig
