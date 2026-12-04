import { ArcRotateCamera, Observer, Scene, Vector3 } from '@babylonjs/core'

export class Camera {
  readonly camera: ArcRotateCamera
  private readonly scene: Scene
  private getHeightAt: ((x: number, z: number) => number) | null = null
  private hudContainer: HTMLDivElement | null = null
  private moveObserver: Observer<Scene> | null = null

  private moveForward = 0
  private moveRight = 0
  private moveUp = 0
  private fastMode = false

  constructor(scene: Scene) {
    this.scene = scene
    this.camera = new ArcRotateCamera(
      'camera',
      -Math.PI / 2,
      Math.PI / 3.1,
      26,
      new Vector3(0, 6, 0),
      scene,
    )
    // Tighter depth range eliminates distant water/terrain z-fighting on mobile GPUs
    this.camera.minZ = 0.8
    this.camera.maxZ = 1800
    this.camera.lowerRadiusLimit = 4
    this.camera.upperRadiusLimit = 140
    this.camera.lowerBetaLimit = 0.12
    this.camera.upperBetaLimit = Math.PI / 2 - 0.04
    this.camera.panningSensibility = 0
    this.camera.angularSensibilityX = 900
    this.camera.angularSensibilityY = 900
    this.camera.inertia = 0.82
  }

  setHeightQuery(fn: (x: number, z: number) => number): void {
    this.getHeightAt = fn
  }

  attachControl(canvas: HTMLCanvasElement): void {
    this.camera.attachControl(canvas, true)
    this.createTouchControls()
    this.startMovementLoop()
  }

  private createTouchControls(): void {
    if (this.hudContainer) return

    const wrap = document.createElement('div')
    wrap.style.cssText =
      'position:fixed;left:14px;bottom:16px;z-index:30;display:flex;align-items:flex-end;gap:10px;user-select:none;-webkit-user-select:none;touch-action:none;'

    const pad = document.createElement('div')
    pad.style.cssText =
      'display:grid;grid-template-columns:repeat(3,48px);grid-template-rows:repeat(3,48px);gap:6px;padding:8px;border-radius:16px;background:rgba(15,22,28,0.48);backdrop-filter:blur(4px);'

    const makeBtn = (
      label: string,
      onPress: (active: boolean) => void,
      extraStyle = '',
    ): HTMLButtonElement => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.textContent = label
      btn.style.cssText =
        'width:48px;height:48px;border-radius:12px;border:1px solid rgba(255,255,255,0.28);background:rgba(255,255,255,0.12);color:#fff;font-size:18px;font-weight:700;display:flex;align-items:center;justify-content:center;touch-action:none;cursor:pointer;' +
        extraStyle

      let activePointer: number | null = null
      const release = (e: PointerEvent): void => {
        if (activePointer !== null && e.pointerId !== activePointer) return
        activePointer = null
        btn.style.background = 'rgba(255,255,255,0.12)'
        onPress(false)
      }

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault()
        e.stopPropagation()
        activePointer = e.pointerId
        btn.setPointerCapture(e.pointerId)
        btn.style.background = 'rgba(72,185,255,0.45)'
        onPress(true)
      })
      btn.addEventListener('pointerup', release)
      btn.addEventListener('pointercancel', release)
      return btn
    }

    const emptyCell = (): HTMLDivElement => {
      const d = document.createElement('div')
      return d
    }

    // 3x3 D-Pad: Up, Left, Center(Speed), Right, Down
    pad.appendChild(emptyCell())
    pad.appendChild(
      makeBtn('↑', (on) => {
        this.moveForward = on ? 1 : 0
      }),
    )
    pad.appendChild(emptyCell())

    pad.appendChild(
      makeBtn('←', (on) => {
        this.moveRight = on ? -1 : 0
      }),
    )

    const speedBtn = document.createElement('button')
    speedBtn.type = 'button'
    speedBtn.textContent = '1x'
    speedBtn.style.cssText =
      'width:48px;height:48px;border-radius:12px;border:1px solid rgba(255,220,100,0.45);background:rgba(255,200,60,0.18);color:#ffe484;font-size:13px;font-weight:700;touch-action:none;'
    speedBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      e.stopPropagation()
      this.fastMode = !this.fastMode
      speedBtn.textContent = this.fastMode ? '3x' : '1x'
      speedBtn.style.background = this.fastMode
        ? 'rgba(255,190,40,0.5)'
        : 'rgba(255,200,60,0.18)'
    })
    pad.appendChild(speedBtn)

    pad.appendChild(
      makeBtn('→', (on) => {
        this.moveRight = on ? 1 : 0
      }),
    )

    pad.appendChild(emptyCell())
    pad.appendChild(
      makeBtn('↓', (on) => {
        this.moveForward = on ? -1 : 0
      }),
    )
    pad.appendChild(emptyCell())

    // Right side vertical elevation column (Fly Higher / Lower)
    const elevCol = document.createElement('div')
    elevCol.style.cssText =
      'display:flex;flex-direction:column;gap:6px;padding:8px;border-radius:16px;background:rgba(15,22,28,0.48);backdrop-filter:blur(4px);'
    elevCol.appendChild(
      makeBtn(
        '▲',
        (on) => {
          this.moveUp = on ? 1 : 0
        },
        'font-size:14px;',
      ),
    )
    elevCol.appendChild(
      makeBtn(
        '▼',
        (on) => {
          this.moveUp = on ? -1 : 0
        },
        'font-size:14px;',
      ),
    )

    wrap.appendChild(pad)
    wrap.appendChild(elevCol)
    document.body.appendChild(wrap)
    this.hudContainer = wrap
  }

  private startMovementLoop(): void {
    this.moveObserver = this.scene.onBeforeRenderObservable.add(() => {
      const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() * 0.001)
      if (this.moveForward === 0 && this.moveRight === 0 && this.moveUp === 0) return

      const speed = (this.fastMode ? 115 : 38) * dt

      // Move relative to current horizontal camera look direction
      const forwardX = -Math.cos(this.camera.alpha)
      const forwardZ = -Math.sin(this.camera.alpha)
      const rightX = Math.sin(this.camera.alpha)
      const rightZ = -Math.cos(this.camera.alpha)

      const dx = (forwardX * this.moveForward + rightX * this.moveRight) * speed
      const dz = (forwardZ * this.moveForward + rightZ * this.moveRight) * speed

      const nextX = Math.max(-610, Math.min(610, this.camera.target.x + dx))
      const nextZ = Math.max(-610, Math.min(610, this.camera.target.z + dz))

      this.camera.target.x = nextX
      this.camera.target.z = nextZ

      const groundY = this.getHeightAt ? this.getHeightAt(nextX, nextZ) : 0
      const minTargetY = groundY + 1.8
      const maxTargetY = groundY + 95

      if (this.moveUp !== 0) {
        this.camera.target.y = Math.max(
          minTargetY,
          Math.min(maxTargetY, this.camera.target.y + this.moveUp * speed * 0.75),
        )
      } else if (this.camera.target.y < minTargetY) {
        this.camera.target.y = minTargetY
      }
    })
  }

  dispose(): void {
    if (this.moveObserver) {
      this.scene.onBeforeRenderObservable.remove(this.moveObserver)
      this.moveObserver = null
    }
    if (this.hudContainer) {
      this.hudContainer.remove()
      this.hudContainer = null
    }
    this.camera.dispose()
  }
                                 }
