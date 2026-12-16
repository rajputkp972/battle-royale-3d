import { Engine, Scene } from '@babylonjs/core'
import type { GraphicsQuality } from '../core/GameConfig'
import { GraphicsSettings } from './GraphicsSettings'

const QUALITY_LABEL: Record<GraphicsQuality, string> = {
  low: 'LOW',
  medium: 'MED',
  high: 'HIGH',
}

const PRESET_ORDER: GraphicsQuality[] = ['low', 'medium', 'high']

/**
 * Tracks live rendering stats and renders a small, non-intrusive
 * debug HUD in the top-left corner. The HUD shows FPS, frame time,
 * active mesh count, and current quality, plus a button to cycle
 * graphics presets so scaling can be tested on Android Chrome.
 *
 * The overlay is plain DOM (not a Babylon GUI) so it costs nothing
 * to render and never participates in scene picking.
 */
export class PerformanceMonitor {
  private readonly engine: Engine
  private readonly scene: Scene
  private readonly graphics: GraphicsSettings
  private readonly host: HTMLDivElement
  private readonly statsLabel: HTMLSpanElement
  private readonly cycleButton: HTMLButtonElement
  private updateAccumulator = 0

  constructor(engine: Engine, scene: Scene, graphics: GraphicsSettings) {
    this.engine = engine
    this.scene = scene
    this.graphics = graphics

    this.host = this.createHost()
    this.statsLabel = this.createStatsLabel()
    this.cycleButton = this.createCycleButton()
    this.host.append(this.statsLabel, this.cycleButton)
    document.body.append(this.host)
  }

  /** Drives the HUD text refresh. Call once per frame from the render loop. */
  update(deltaSeconds: number): void {
    this.updateAccumulator += deltaSeconds
    if (this.updateAccumulator < 0.25) return
    this.updateAccumulator = 0

    const fps = Math.round(this.engine.getFps())
    const frameTime = fps > 0 ? Math.round(1000 / fps) : 0
    const meshes = this.scene.meshes
    let activeMeshes = 0
    for (let i = 0; i < meshes.length; i++) {
      if (meshes[i]?.isVisible) activeMeshes++
    }
    const quality = this.graphics.getQuality()

    this.statsLabel.textContent =
      `FPS ${fps} | ${frameTime}ms | Meshes ${activeMeshes} | Quality: ${QUALITY_LABEL[quality]}`
  }

  /** Removes the overlay from the DOM. */
  dispose(): void {
    this.host.remove()
  }

  private createHost(): HTMLDivElement {
    const div = document.createElement('div')
    div.setAttribute('data-debug-hud', 'true')
    Object.assign(div.style, {
      position: 'fixed',
      top: '8px',
      left: '8px',
      maxWidth: 'calc(100vw - 16px)',
      zIndex: '9999',
      display: 'flex',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: '6px',
      padding: '5px 8px',
      borderRadius: '999px',
      backgroundColor: 'rgba(10, 12, 18, 0.6)',
      color: '#e8edf5',
      fontFamily:
        "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
      fontSize: '11px',
      lineHeight: '1.1',
      userSelect: 'none',
      pointerEvents: 'auto',
      backdropFilter: 'blur(4px)',
    } satisfies Partial<CSSStyleDeclaration>)
    return div
  }

  private createStatsLabel(): HTMLSpanElement {
    const span = document.createElement('span')
    span.textContent = 'FPS -- | Quality: --'
    span.style.whiteSpace = 'pre'
    span.style.overflow = 'hidden'
    span.style.textOverflow = 'ellipsis'
    return span
  }

  private createCycleButton(): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = 'Quality'
    Object.assign(btn.style, {
      margin: '0',
      padding: '3px 8px',
      border: '1px solid rgba(255,255,255,0.25)',
      borderRadius: '999px',
      backgroundColor: 'rgba(255,255,255,0.1)',
      color: 'inherit',
      fontFamily: 'inherit',
      fontSize: '11px',
      lineHeight: '1',
      cursor: 'pointer',
    } satisfies Partial<CSSStyleDeclaration>)
    btn.addEventListener('click', () => {
      const current = this.graphics.getQuality()
      const idx = PRESET_ORDER.indexOf(current)
      const next = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length]
      this.graphics.setQuality(next)
    })
    return btn
  }
}
