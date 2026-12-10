import { AbstractMesh, ArcRotateCamera, Ray, Scalar, Scene, Vector3 } from '@babylonjs/core'

/**
 * Over-the-shoulder Third-Person Camera with wall/terrain collision
 * plus a built-in SKY (Drone / Full-Map) toggle for aerial screenshots.
 */
export class Camera {
  readonly camera: ArcRotateCamera
  private readonly scene: Scene
  private getHeightAt: ((x: number, z: number) => number) | null = null
  private followPos: (() => Vector3) | null = null
  private followHeightOffset: (() => number) | null = null

  private readonly desiredRadius = 5.4
  private readonly minCollisionRadius = 0.55
  private readonly shoulderOffset = 0.42
  private readonly smoothTarget = new Vector3(0, 2, 0)
  private hasInitializedTarget = false

  private skyMode = false
  private savedFogMode = Scene.FOGMODE_EXP2
  private skyUi: HTMLDivElement | null = null

  constructor(scene: Scene) {
    this.scene = scene
    this.camera = new ArcRotateCamera(
      'thirdPersonCamera',
      -Math.PI / 2,
      1.22,
      this.desiredRadius,
      new Vector3(0, 2, 0),
      scene,
    )
    this.applyNormalCameraSettings()
  }

  private applyNormalCameraSettings(): void {
    this.camera.minZ = 0.15
    this.camera.maxZ = 1800
    this.camera.lowerRadiusLimit = this.minCollisionRadius
    this.camera.upperRadiusLimit = 7.5
    this.camera.lowerBetaLimit = 0.38
    this.camera.upperBetaLimit = Math.PI / 2 + 0.12
    this.camera.panningSensibility = 0
    this.camera.wheelPrecision = 9999
    this.camera.pinchPrecision = 9999
    this.camera.angularSensibilityX = 520
    this.camera.angularSensibilityY = 560
    this.camera.inertia = 0.72
  }

  setHeightQuery(fn: (x: number, z: number) => number): void {
    this.getHeightAt = fn
  }

  setFollowTarget(getPos: () => Vector3, getHeightOffset: () => number): void {
    this.followPos = getPos
    this.followHeightOffset = getHeightOffset
  }

  attachControl(canvas: HTMLCanvasElement): void {
    this.camera.attachControl(canvas, true)
    this.createSkyButton()
  }

  private createSkyButton(): void {
    if (this.skyUi) return

    const wrap = document.createElement('div')
    wrap.style.cssText =
      'position:fixed;top:56px;right:12px;z-index:45;display:flex;flex-direction:column;align-items:flex-end;gap:6px;user-select:none;-webkit-user-select:none;'

    const makeBtn = (label: string, bg: string): HTMLButtonElement => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.style.cssText =
        `padding:7px 11px;border-radius:10px;border:1px solid rgba(255,255,255,0.32);background:${bg};color:#fff;font-size:12px;font-weight:700;cursor:pointer;touch-action:manipulation;`
      return b
    }

    const skyBtn = makeBtn('SKY VIEW', 'rgba(15,24,34,0.68)')
    const subRow = document.createElement('div')
    subRow.style.cssText = 'display:none;gap:5px;'

    const mapBtn = makeBtn('FULL MAP', 'rgba(30,130,210,0.78)')
    const zoomInBtn = makeBtn('+', 'rgba(15,24,34,0.72)')
    const zoomOutBtn = makeBtn('-', 'rgba(15,24,34,0.72)')

    mapBtn.addEventListener('click', () => {
      if (!this.skyMode) return
      this.camera.target.set(0, 10, 0)
      this.camera.alpha = -Math.PI / 2
      this.camera.beta = 0.04
      this.camera.radius = 780
    })

    zoomInBtn.addEventListener('click', () => {
      if (!this.skyMode) return
      this.camera.radius = Math.max(30, this.camera.radius * 0.72)
    })

    zoomOutBtn.addEventListener('click', () => {
      if (!this.skyMode) return
      this.camera.radius = Math.min(1100, this.camera.radius * 1.35)
    })

    skyBtn.addEventListener('click', () => {
      this.skyMode = !this.skyMode
      if (this.skyMode) {
        this.savedFogMode = this.scene.fogMode
        this.scene.fogMode = Scene.FOGMODE_NONE
        this.camera.minZ = 1.0
        this.camera.maxZ = 3200
        this.camera.lowerRadiusLimit = 25
        this.camera.upperRadiusLimit = 1150
        this.camera.lowerBetaLimit = 0.03
        this.camera.upperBetaLimit = Math.PI / 2 - 0.05
        this.camera.panningSensibility = 45
        this.camera.wheelPrecision = 2
        this.camera.pinchPrecision = 16
        this.camera.target.set(0, 10, 0)
        this.camera.alpha = -Math.PI / 2
        this.camera.beta = 0.45
        this.camera.radius = 520
        skyBtn.textContent = 'EXIT SKY'
        skyBtn.style.background = 'rgba(215,65,55,0.85)'
        subRow.style.display = 'flex'
      } else {
        this.scene.fogMode = this.savedFogMode
        this.applyNormalCameraSettings()
        this.camera.beta = 1.22
        this.camera.radius = this.desiredRadius
        this.hasInitializedTarget = false
        skyBtn.textContent = 'SKY VIEW'
        skyBtn.style.background = 'rgba(15,24,34,0.68)'
        subRow.style.display = 'none'
      }
    })

    subRow.appendChild(mapBtn)
    subRow.appendChild(zoomInBtn)
    subRow.appendChild(zoomOutBtn)
    wrap.appendChild(skyBtn)
    wrap.appendChild(subRow)
    document.body.appendChild(wrap)
    this.skyUi = wrap
  }

  getHorizontalBasis(): {
    forwardX: number
    forwardZ: number
    rightX: number
    rightZ: number
  } {
    const forwardX = -Math.cos(this.camera.alpha)
    const forwardZ = -Math.sin(this.camera.alpha)
    const rightX = forwardZ
    const rightZ = -forwardX
    return { forwardX, forwardZ, rightX, rightZ }
  }

  update(dt: number): void {
    if (this.skyMode || !this.followPos) return

    const pos = this.followPos()
    const heightOffset = this.followHeightOffset ? this.followHeightOffset() : 1.55
    const basis = this.getHorizontalBasis()

    const centerOrigin = new Vector3(pos.x, pos.y + heightOffset, pos.z)
    let safeShoulder = this.shoulderOffset
    const shoulderRay = new Ray(
      centerOrigin,
      new Vector3(basis.rightX, 0, basis.rightZ),
      this.shoulderOffset + 0.2,
    )
    const shoulderHit = this.scene.pickWithRay(shoulderRay, (mesh) => this.isCameraBlocker(mesh))
    if (shoulderHit && shoulderHit.hit && shoulderHit.distance > 0.05) {
      safeShoulder = Math.max(0, shoulderHit.distance - 0.2)
    }

    const goalX = pos.x + basis.rightX * safeShoulder
    const goalY = pos.y + heightOffset
    const goalZ = pos.z + basis.rightZ * safeShoulder

    if (!this.hasInitializedTarget) {
      this.smoothTarget.set(goalX, goalY, goalZ)
      this.hasInitializedTarget = true
    } else {
      const followBlend = Math.min(1, dt * 16)
      this.smoothTarget.x = Scalar.Lerp(this.smoothTarget.x, goalX, followBlend)
      this.smoothTarget.y = Scalar.Lerp(this.smoothTarget.y, goalY, followBlend)
      this.smoothTarget.z = Scalar.Lerp(this.smoothTarget.z, goalZ, followBlend)
    }

    this.camera.target.copyFrom(this.smoothTarget)

    const sinB = Math.sin(this.camera.beta)
    const cosB = Math.cos(this.camera.beta)
    const dir = new Vector3(
      sinB * Math.cos(this.camera.alpha),
      cosB,
      sinB * Math.sin(this.camera.alpha),
    ).normalize()

    let targetRadius = this.desiredRadius

    const ray = new Ray(this.smoothTarget, dir, this.desiredRadius + 0.25)
    const hit = this.scene.pickWithRay(ray, (mesh) => this.isCameraBlocker(mesh))
    if (hit && hit.hit && hit.distance > 0.05) {
      targetRadius = Math.max(this.minCollisionRadius, hit.distance - 0.32)
    }

    if (this.getHeightAt) {
      const minClearance = 0.52
      const steps = 4
      for (let i = 1; i <= steps; i++) {
        const testDist = (targetRadius * i) / steps
        const camX = this.smoothTarget.x + dir.x * testDist
        const camZ = this.smoothTarget.z + dir.z * testDist
        const camY = this.smoothTarget.y + dir.y * testDist
        const groundY = this.getHeightAt(camX, camZ)

        if (camY < groundY + minClearance) {
          targetRadius = Math.max(this.minCollisionRadius, testDist - 0.45)
          break
        }
      }
    }

    if (targetRadius < this.camera.radius) {
      this.camera.radius = Scalar.Lerp(this.camera.radius, targetRadius, Math.min(1, dt * 35))
      if (this.camera.radius - targetRadius < 0.08) {
        this.camera.radius = targetRadius
      }
    } else {
      this.camera.radius = Scalar.Lerp(this.camera.radius, targetRadius, Math.min(1, dt * 7))
    }
  }

  private isCameraBlocker(mesh: AbstractMesh): boolean {
    if (!mesh.isPickable || !mesh.isEnabled() || !mesh.isVisible) return false
    const name = mesh.name.toLowerCase()
    if (
      name.includes('water') ||
      name.includes('cloud') ||
      name.includes('sky') ||
      name.includes('leaf') ||
      name.includes('leaves') ||
      name.includes('foliage')
    ) {
      return false
    }
    return true
  }

  dispose(): void {
    if (this.skyUi) {
      this.skyUi.remove()
      this.skyUi = null
    }
    this.camera.dispose()
  }
      }
    
