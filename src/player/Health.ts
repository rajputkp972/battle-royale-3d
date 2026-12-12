const MAX_HEALTH = 100
/** Falls deeper than this (metres) start hurting. */
const SAFE_FALL_METRES = 4
/** Health removed per metre of fall beyond the safe height. */
const DAMAGE_PER_METRE = 15

/**
 * Simple health with fall damage and a small on-screen bar (top centre).
 * The bar only appears once the player is hurt and fades when healed.
 */
export class Health {
  private current = MAX_HEALTH
  private readonly wrap: HTMLDivElement
  private readonly fill: HTMLDivElement

  constructor() {
    this.wrap = document.createElement('div')
    this.wrap.style.cssText =
      'position:fixed;top:14px;left:50%;transform:translateX(-50%);width:190px;height:12px;' +
      'border-radius:8px;border:1.5px solid rgba(255,255,255,0.4);background:rgba(10,14,18,0.6);' +
      'z-index:45;pointer-events:none;opacity:0;transition:opacity 0.35s;overflow:hidden;'
    this.fill = document.createElement('div')
    this.fill.style.cssText =
      'width:100%;height:100%;border-radius:7px;background:#5fd068;transition:width 0.25s,background 0.25s;'
    this.wrap.appendChild(this.fill)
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
    const damage = Math.round((fallDistance - SAFE_FALL_METRES) * DAMAGE_PER_METRE)
    if (damage <= 0) return
    this.current = Math.max(0, this.current - damage)
    this.refresh()
  }

  private refresh(): void {
    const ratio = this.current / MAX_HEALTH
    this.wrap.style.opacity = ratio < 1 ? '1' : '0'
    this.fill.style.width = `${Math.round(ratio * 100)}%`
    this.fill.style.background =
      ratio > 0.55 ? '#5fd068' : ratio > 0.25 ? '#e8b23a' : '#d64545'
  }

  dispose(): void {
    this.wrap.remove()
  }
}
