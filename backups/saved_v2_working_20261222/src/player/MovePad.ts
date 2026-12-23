export interface MoveInput {
  x: number
  z: number
  magnitude: number
  sprint: boolean
  sprintJustEnabled: boolean
  jumpPressed: boolean
  crouchToggled: boolean
  proneToggled: boolean
}

/**
 * Android multi-touch virtual joystick (bottom-left) +
 * Jump / Crouch / Prone / Sprint buttons (bottom-right) +
 * PC keyboard controls (WASD, Shift, Space, C, Z).
 */
export class MovePad {
  private readonly joyBase: HTMLDivElement
  private readonly joyKnob: HTMLDivElement
  private readonly actionWrap: HTMLDivElement
  private readonly crouchBtn: HTMLButtonElement
  private readonly proneBtn: HTMLButtonElement
  private readonly sprintBtn: HTMLButtonElement

  private joyPointerId: number | null = null
  private joyX = 0
  private joyZ = 0
  private joyMag = 0
  private readonly maxRadius = 46

  private readonly keys = new Set<string>()
  private sprintToggle = false
  private sprintJustEnabled = false
  private jumpQueued = false
  private crouchQueued = false
  private proneQueued = false

  constructor() {
    // Bottom-left virtual joystick
    this.joyBase = document.createElement('div')
    this.joyBase.style.cssText =
      'position:fixed;left:22px;bottom:22px;width:124px;height:124px;border-radius:50%;' +
      'border:2px solid rgba(255,255,255,0.28);background:rgba(12,18,24,0.42);' +
      'backdrop-filter:blur(4px);z-index:40;touch-action:none;user-select:none;-webkit-user-select:none;'

    this.joyKnob = document.createElement('div')
    this.joyKnob.style.cssText =
      'position:absolute;left:50%;top:50%;width:50px;height:50px;margin:-25px 0 0 -25px;' +
      'border-radius:50%;background:rgba(255,255,255,0.82);box-shadow:0 2px 10px rgba(0,0,0,0.45);' +
      'pointer-events:none;'
    this.joyBase.appendChild(this.joyKnob)
    document.body.appendChild(this.joyBase)

    this.joyBase.addEventListener('pointerdown', this.onJoyDown)
    this.joyBase.addEventListener('pointermove', this.onJoyMove)
    this.joyBase.addEventListener('pointerup', this.onJoyUp)
    this.joyBase.addEventListener('pointercancel', this.onJoyUp)

    // Bottom-right movement action buttons
    this.actionWrap = document.createElement('div')
    this.actionWrap.style.cssText =
      'position:fixed;right:18px;bottom:22px;z-index:40;display:grid;' +
      'grid-template-columns:repeat(2,58px);gap:10px;touch-action:none;' +
      'user-select:none;-webkit-user-select:none;'

    const jumpBtn = this.makeActionButton('JMP', () => {
      this.jumpQueued = true
    })
    this.sprintBtn = this.makeActionButton('RUN', () => {
      this.setSprint(!this.sprintToggle)
      if (this.sprintToggle) {
        this.sprintJustEnabled = true
      }
    })
    this.crouchBtn = this.makeActionButton('CRH', () => {
      this.crouchQueued = true
    })
    this.proneBtn = this.makeActionButton('PRN', () => {
      this.proneQueued = true
    })

    this.actionWrap.append(this.sprintBtn, jumpBtn, this.crouchBtn, this.proneBtn)
    document.body.appendChild(this.actionWrap)

    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
  }

  /** Highlights Crouch/Prone buttons to match the active stance. */
  setStanceHighlight(stance: 'stand' | 'crouch' | 'prone'): void {
    this.updateToggleHighlight(this.crouchBtn, stance === 'crouch')
    this.updateToggleHighlight(this.proneBtn, stance === 'prone')
  }

  /** Enables or disables Auto-Run sprint toggle and updates button highlight. */
  setSprint(active: boolean): void {
    this.sprintToggle = active
    this.updateToggleHighlight(this.sprintBtn, active)
  }

  /** Reads movement + one-shot action flags for the current frame. */
  pollInput(): MoveInput {
    let x = this.joyX
    let z = this.joyZ
    let mag = this.joyMag

    // Keyboard fallback / override when keys are pressed
    let kx = 0
    let kz = 0
    if (this.keys.has('w') || this.keys.has('arrowup')) kz += 1
    if (this.keys.has('s') || this.keys.has('arrowdown')) kz -= 1
    if (this.keys.has('a') || this.keys.has('arrowleft')) kx -= 1
    if (this.keys.has('d') || this.keys.has('arrowright')) kx += 1

    const hasKeyInput = kx !== 0 || kz !== 0
    if (hasKeyInput) {
      const len = Math.hypot(kx, kz)
      x = kx / len
      z = kz / len
      mag = 1
    }

    // Cancel Auto-Run if player pulls backward
    if (this.sprintToggle && (this.joyZ < -0.25 || kz < 0)) {
      this.setSprint(false)
    }

    // Auto-Run forward when RUN toggle is active and no manual input is given
    if (this.sprintToggle && mag < 0.08 && !hasKeyInput) {
      x = 0
      z = 1
      mag = 1
    }

     const sprint = this.sprintToggle || this.keys.has('shift')
    

    const input: MoveInput = {
      x,
      z,
      magnitude: mag,
      sprint,
      sprintJustEnabled: this.sprintJustEnabled,
      jumpPressed: this.jumpQueued,
      crouchToggled: this.crouchQueued,
      proneToggled: this.proneQueued,
    }

    this.sprintJustEnabled = false
    this.jumpQueued = false
    this.crouchQueued = false
    this.proneQueued = false
    return input
  }

  dispose(): void {
    this.joyBase.remove()
    this.actionWrap.remove()
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
  }

  private makeActionButton(label: string, onTap: () => void): HTMLButtonElement {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = label
    btn.style.cssText =
      'width:58px;height:58px;border-radius:50%;border:1.5px solid rgba(255,255,255,0.32);' +
      'background:rgba(12,18,24,0.52);backdrop-filter:blur(4px);color:#fff;' +
      'font-size:13px;font-weight:700;letter-spacing:0.5px;touch-action:none;cursor:pointer;'

    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      btn.style.transform = 'scale(0.92)'
      onTap()
    })
    const resetScale = (): void => {
      btn.style.transform = 'scale(1)'
    }
    btn.addEventListener('pointerup', resetScale)
    btn.addEventListener('pointercancel', resetScale)
    return btn
  }

  private updateToggleHighlight(btn: HTMLButtonElement, active: boolean): void {
    btn.style.background = active ? 'rgba(245,166,35,0.72)' : 'rgba(12,18,24,0.52)'
    btn.style.borderColor = active ? '#ffd166' : 'rgba(255,255,255,0.32)'
  }

  private readonly onJoyDown = (e: PointerEvent): void => {
    e.preventDefault()
    e.stopPropagation()
    if (this.joyPointerId !== null) return
    this.joyPointerId = e.pointerId
    this.joyBase.setPointerCapture(e.pointerId)
    this.updateJoystickFromEvent(e)
  }

  private readonly onJoyMove = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return
    e.preventDefault()
    e.stopPropagation()
    this.updateJoystickFromEvent(e)
  }

  private readonly onJoyUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.joyPointerId) return
    e.preventDefault()
    e.stopPropagation()
    this.joyPointerId = null
    this.joyX = 0
    this.joyZ = 0
    this.joyMag = 0
    this.joyKnob.style.transform = 'translate(0px, 0px)'
  }

  private updateJoystickFromEvent(e: PointerEvent): void {
    const rect = this.joyBase.getBoundingClientRect()
    const cx = rect.left + rect.width * 0.5
    const cy = rect.top + rect.height * 0.5
    let dx = e.clientX - cx
    let dy = e.clientY - cy

    const dist = Math.hypot(dx, dy)
    if (dist > this.maxRadius) {
      dx = (dx / dist) * this.maxRadius
      dy = (dy / dist) * this.maxRadius
    }

    this.joyKnob.style.transform = `translate(${dx}px, ${dy}px)`
    this.joyMag = Math.min(1, dist / this.maxRadius)
    if (this.joyMag < 0.08) {
      this.joyX = 0
      this.joyZ = 0
      this.joyMag = 0
    } else {
      this.joyX = dx / this.maxRadius
      this.joyZ = -dy / this.maxRadius
      if (this.sprintToggle && this.joyZ < -0.25) {
        this.setSprint(false)
      }
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const key = e.key.toLowerCase()
    if (key === ' ') {
      e.preventDefault()
      if (!e.repeat) this.jumpQueued = true
      return
    }
    if (key === 'c' && !e.repeat) {
      this.crouchQueued = true
      return
    }
    if (key === 'z' && !e.repeat) {
      this.proneQueued = true
      return
    }
    if ((key === 's' || key === 'arrowdown') && this.sprintToggle) {
      this.setSprint(false)
    }
    this.keys.add(key)
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase())
  }
      }
