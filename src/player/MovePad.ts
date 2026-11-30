/**
 * Lightweight world-inspection Move Pad: compact semi-transparent
 * touch buttons (↑ ↓ ← →) in the bottom-left corner plus WASD
 * keyboard support for desktop. Reports a normalized direction
 * vector each frame so the camera can move its target smoothly
 * across the 1300m island.
 *
 * Touch buttons use `touch-action: none` and prevent default so
 * Android Chrome scrolling stays smooth.
 */
export class MovePad {
  private readonly host: HTMLDivElement
  private readonly active = new Set<string>()
  private readonly keyMap: Record<string, string> = {
    w: 'up',
    arrowup: 'up',
    s: 'down',
    arrowdown: 'down',
    a: 'left',
    arrowleft: 'left',
    d: 'right',
    arrowright: 'right',
  }
  private dirX = 0
  private dirZ = 0

  constructor() {
    this.host = this.createHost()
    const buttons = this.createButtons()
    this.host.append(...buttons.values())
    document.body.append(this.host)
    this.attachKeyboard()
  }

  /**
   * Returns the current movement direction as a normalized
   * (x, z) vector in the range [-1, 1]. Call once per frame.
   */
  getDirection(): { x: number; z: number } {
    return { x: this.dirX, z: this.dirZ }
  }

  dispose(): void {
    this.host.remove()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
  }

  private createHost(): HTMLDivElement {
    const div = document.createElement('div')
    div.setAttribute('data-move-pad', 'true')
    Object.assign(div.style, {
      position: 'fixed',
      bottom: '16px',
      left: '16px',
      zIndex: '9998',
      display: 'grid',
      gridTemplateColumns: 'repeat(3, 44px)',
      gridTemplateRows: 'repeat(3, 44px)',
      gap: '4px',
      padding: '6px',
      borderRadius: '12px',
      backgroundColor: 'rgba(10, 12, 18, 0.45)',
      touchAction: 'none',
      userSelect: 'none',
    } satisfies Partial<CSSStyleDeclaration>)
    return div
  }

  private createButtons(): Map<string, HTMLButtonElement> {
    const buttons = new Map<string, HTMLButtonElement>()
    const layout: Array<{ id: string; label: string; col: number; row: number }> = [
      { id: 'up', label: '\u2191', col: 2, row: 1 },
      { id: 'left', label: '\u2190', col: 1, row: 2 },
      { id: 'down', label: '\u2193', col: 2, row: 2 },
      { id: 'right', label: '\u2192', col: 3, row: 2 },
    ]
    for (const item of layout) {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = item.label
      Object.assign(btn.style, {
        gridColumn: `${item.col}`,
        gridRow: `${item.row}`,
        margin: '0',
        border: '1px solid rgba(255,255,255,0.2)',
        borderRadius: '8px',
        backgroundColor: 'rgba(255,255,255,0.12)',
        color: '#e8edf5',
        fontFamily: 'inherit',
        fontSize: '18px',
        lineHeight: '1',
        cursor: 'pointer',
        touchAction: 'none',
      } satisfies Partial<CSSStyleDeclaration>)

      const press = (e: Event): void => {
        e.preventDefault()
        this.active.add(item.id)
        this.updateDirection()
      }
      const release = (e: Event): void => {
        e.preventDefault()
        this.active.delete(item.id)
        this.updateDirection()
      }

      btn.addEventListener('touchstart', press, { passive: false })
      btn.addEventListener('touchend', release, { passive: false })
      btn.addEventListener('touchcancel', release, { passive: false })
      btn.addEventListener('mousedown', press)
      btn.addEventListener('mouseup', release)
      btn.addEventListener('mouseleave', release)

      buttons.set(item.id, btn)
    }
    return buttons
  }

  private attachKeyboard(): void {
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const id = this.keyMap[e.key.toLowerCase()]
    if (!id) return
    e.preventDefault()
    this.active.add(id)
    this.updateDirection()
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const id = this.keyMap[e.key.toLowerCase()]
    if (!id) return
    e.preventDefault()
    this.active.delete(id)
    this.updateDirection()
  }

  private updateDirection(): void {
    let x = 0
    let z = 0
    if (this.active.has('up')) z += 1
    if (this.active.has('down')) z -= 1
    if (this.active.has('left')) x -= 1
    if (this.active.has('right')) x += 1
    // Normalize diagonal so speed is consistent.
    const len = Math.sqrt(x * x + z * z)
    if (len > 0) {
      x /= len
      z /= len
    }
    this.dirX = x
    this.dirZ = z
  }
}
