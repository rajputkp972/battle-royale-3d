const MAX_HEALTH = 100
/** Falls deeper than this (metres) start hurting. */
const SAFE_FALL_METRES = 4
/** Health removed per metre of fall beyond the safe height. */
const DAMAGE_PER_METRE = 15
/** Milliseconds before automatically recovering after hitting 0 HP. */
const RESPAWN_DELAY_MS = 2000

/**
 * Simple health system with fall damage and a compact HUD bar (top centre).
 * Shows current HP clearly, flashes on damage, and recovers cleanly after 0 HP.
 */
export class Health {
  private current = MAX_HEALTH
  private readonly wrap: HTMLDivElement
  private readonly fill: HTMLDivElement
  private readonly label: HTMLSpanElement
  private flashTimer: number | null = null
  private respawnTimer: number | null = null

  constructor() {
    this.wrap = document.createElement('div')
    this.wrap.style.cssText =
      'position:fixed;top:44px;left:50%;transform:translateX(-50%);width:180px;height:18px;' +
      'border-radius:9px;border:1.5px solid rgba(255,255,255,0.38);background:rgba(10,14,18,0.68);' +
      'z-index:45;pointer-events:none;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.35);' +
      'transition:border-color 0.2s,transform 0.15s;'

    this.fill = document.createElement('div')
    this.fill.style.cssText =
      'width:100%;height:100%;border-radius:7px;background:#5fd068;transition:width 0.25s,background 0.25s;'

    this.label = document.createElement('span')
    this.label.style.cssText =
      'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;' +
      'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px;' +
      'font-weight:700;color:#ffffff;text-shadow:0 1px 2px rgba(0,0,0,0.85);letter-spacing:0.4px;'
    this.label.textContent = `HP ${MAX_HEALTH}`

    this.wrap.append(this.fill, this.label)
    document.body.appendChild(this.wrap)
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
    this.triggerDamageFlash()
    this.refresh()

    if (this.current === 0 && this.respawnTimer === null) {
      this.respawnTimer = window.setTimeout(() => {
        this.respawnTimer = null
        this.current = MAX_HEALTH
        this.refresh()
      }, RESPAWN_DELAY_MS)
    }
  }

  private triggerDamageFlash(): void {
    this.wrap.style.borderColor = '#ff5a5a'
    this.wrap.style.transform = 'translateX(-50%) scale(1.06)'
    if (this.flashTimer !== null) {
      window.clearTimeout(this.flashTimer)
    }
    this.flashTimer = window.setTimeout(() => {
      this.flashTimer = null
      this.wrap.style.borderColor = 'rgba(255,255,255,0.38)'
      this.wrap.style.transform = 'translateX(-50%) scale(1)'
    }, 220)
  }

  private refresh(): void {
    const ratio = this.current / MAX_HEALTH
    this.fill.style.width = `${Math.round(ratio * 100)}%`
    this.fill.style.background =
      ratio > 0.55 ? '#5fd068' : ratio > 0.25 ? '#e8b23a' : '#d64545'
    this.label.textContent = this.current > 0 ? `HP ${this.current}` : 'DOWNED - RECOVERING'
  }

  dispose(): void {
    if (this.flashTimer !== null) {
      window.clearTimeout(this.flashTimer)
      this.flashTimer = null
    }
    if (this.respawnTimer !== null) {
      window.clearTimeout(this.respawnTimer)
      this.respawnTimer = null
    }
    this.wrap.remove()
  }
}
