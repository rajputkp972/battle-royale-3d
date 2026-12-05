import { ArcRotateCamera, Ray, Scalar, Scene, Vector3 } from '@babylonjs/core'

/**
 * Over-the-shoulder Third-Person Camera with smooth player follow
 * and automatic wall + terrain collision prevention.
 */
export class Camera {
  readonly camera: ArcRotateCamera
  private readonly scene: Scene
  private getHeightAt: ((x: number, z: number) => number) | null = null
  private followPos: (() => Vector3) | null = null
  private followHeightOffset: (() => number) | null = null

  private readonly desiredRadius = 5.4
  private readonly minCollisionRadius = 1.35
  private readonly smoothTarget = new Vector3(0, 2, 0)
  private hasInitializedTarget = false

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
    this.camera.minZ = 0.35
    this.camera.maxZ = 1800
    this.camera.lowerRadiusLimit = this.minCollisionRadius
    this.camera.upperRadiusLimit = 7.5
    this.camera.lowerBetaLimit = 0.38
    this.camera.upperBetaLimit = Math.PI / 2 + 0.25
    this.camera.panningSensibility = 0
    this.camera.wheelPrecision = 9999 // keep stable TPS distance
    this.camera.pinchPrecision = 9999 // avoid accidental mobile pinch zoom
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
  }

  /** Horizontal forward and right unit vectors based on current camera yaw. */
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

  /** Call once per frame after player movement updates. */
  update(dt: number): void {
    if (!this.followPos) return

    const pos = this.followPos()
    const heightOffset = this.followHeightOffset ? this.followHeightOffset() : 1.55
    const basis = this.getHorizontalBasis()

    // Slight right-shoulder offset for PUBG / Free Fire framing
    const goalX = pos.x + basis.rightX * 0.42
    const goalY = pos.y + heightOffset
    const goalZ = pos.z + basis.rightZ * 0.42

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

    // Camera wall & terrain collision raycast
    const sinB = Math.sin(this.camera.beta)
    const cosB = Math.cos(this.camera.beta)
    const dir = new Vector3(
      sinB * Math.cos(this.camera.alpha),
      cosB,
      sinB * Math.sin(this.camera.alpha),
    ).normalize()

    let targetRadius = this.desiredRadius

    const ray = new Ray(this.smoothTarget, dir, this.desiredRadius)
    const hit = this.scene.pickWithRay(
      ray,
      (mesh) => mesh.isPickable && mesh.isEnabled() && mesh.isVisible,
    )
    if (hit && hit.hit && hit.distance > 0.1) {
      targetRadius = Math.max(this.minCollisionRadius, hit.distance - 0.35)
    }

    // Prevent camera from dipping under terrain slopes
    if (this.getHeightAt) {
      const camX = this.smoothTarget.x + dir.x * targetRadius
      const camZ = this.smoothTarget.z + dir.z * targetRadius
      const camY = this.smoothTarget.y + dir.y * targetRadius
      const groundY = this.getHeightAt(camX, camZ)
      if (camY < groundY + 0.55) {
        const safeRatio = Math.max(0.28, (this.smoothTarget.y - (groundY + 0.55)) / Math.max(0.2, -dir.y * targetRadius))
        targetRadius = Math.max(this.minCollisionRadius, Math.min(targetRadius, targetRadius * safeRatio))
      }
    }

    const zoomSpeed = targetRadius < this.camera.radius ? 20 : 8
    this.camera.radius = Scalar.Lerp(this.camera.radius, targetRadius, Math.min(1, dt * zoomSpeed))
  }

  dispose(): void {
    this.camera.dispose()
  }
      }
