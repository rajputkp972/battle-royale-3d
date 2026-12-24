const MAX_HEALTH = 100
/** Falls deeper than this (metres) start hurting. */
const SAFE_FALL_METRES = 4
/** Health removed per metre of fall beyond the safe height. */
const DAMAGE_PER_METRE = 15
/** Milliseconds before automatically recovering after hitting 0 HP. */
const RESPAWN_DELAY_MS = 2000

/**
 * Simple health with fall damage, a small bar (top-left, under the FPS panel),
 * automatic recovery after 0 HP, and a short red flash when hurt.
 */
export class Health {
  private current = MAX_HEALTH
  private readonly wrap: HTMLDivElement
  private readonly fill: HTMLDivElement
  private readonly label: HTMLSpanElement
  private readonly flash: HTMLDivElement
  private flashTimer = 0
  private respawnTimer = 0

  constructor() {
    this.wrap = document.createElement('div')
    this.wrap.style.cssText =
      'position:fixed;top:66px;left:12px;width:132px;height:14px;' +
      'border-radius:8px;border:1.5px solid rgba(255,255,255,0.45);background:rgba(10,14,18,0.6);' +
      'z-index:45;pointer-events:none;overflow:hidden;'
    this.fill = document.createElement('div')
    this.fill.style.cssText =
      'width:100%;height:100%;border-radius:7px;background:#5fd068;transition:width 0.25s,background 0.25s;'
    this.label = document.createElement('span')
    this.label.style.cssText =
      'position:absolute;left:0;right:0;top:0;text-align:center;font:700 10px/14px monospace;' +
      'color:#fff;text-shadow:0 0 3px #000;'
    this.wrap.append(this.fill, this.label)
    document.body.appendChild(this.wrap)

    this.flash = document.createElement('div')
    this.flash.style.cssText =
      'position:fixed;inset:0;z-index:44;pointer-events:none;opacity:0;' +
      'background:radial-gradient(circle at 50% 50%,rgba(200,0,0,0),rgba(200,0,0,0.55));' +
      'transition:opacity 0.5s ease-out;'
    document.body.appendChild(this.flash)

    this.refresh()
  }

  get value(): number {
    return this.current
  }

  get isDead(): boolean {
    return this.current <= 0
  }

  /** Damage for a fall of `fallDistance` metres (only beyond the safe height). */
  applyFallDamage(fallDistance: number): void {
    if (this.current <= 0) return
    const damage = Math.round((fallDistance - SAFE_FALL_METRES) * DAMAGE_PER_METRE)
    if (damage <= 0) return
    this.current = Math.max(0, this.current - damage)
    this.refresh()
    this.flash.style.transition = 'none'
    this.flash.style.opacity = '1'
    window.clearTimeout(this.flashTimer)
    this.flashTimer = window.setTimeout(() => {
      this.flash.style.transition = 'opacity 0.5s ease-out'
      this.flash.style.opacity = '0'
    }, 60)

    if (this.current === 0 && this.respawnTimer === 0) {
      this.respawnTimer = window.setTimeout(() => {
        this.respawnTimer = 0
        this.reset()
      }, RESPAWN_DELAY_MS)
    }
  }

  /** Full health again (used after respawn). */
  reset(): void {
    if (this.respawnTimer !== 0) {
      window.clearTimeout(this.respawnTimer)
      this.respawnTimer = 0
    }
    this.current = MAX_HEALTH
    this.refresh()
  }

  private refresh(): void {
    const ratio = this.current / MAX_HEALTH
    this.fill.style.width = `${Math.round(ratio * 100)}%`
    this.fill.style.background =
      ratio > 0.55 ? '#5fd068' : ratio > 0.25 ? '#e8b23a' : '#d64545'
    this.label.textContent = this.current > 0 ? `${this.current}` : '0 - RECOVERING'
  }

  dispose(): void {
    window.clearTimeout(this.flashTimer)
    window.clearTimeout(this.respawnTimer)
    this.respawnTimer = 0
    this.wrap.remove()
    this.flash.remove()
  }
}
