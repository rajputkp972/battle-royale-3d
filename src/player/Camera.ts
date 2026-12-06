import { AbstractMesh, ArcRotateCamera, Ray, Scalar, Scene, Vector3 } from '@babylonjs/core'

/**
 * Over-the-shoulder Third-Person Camera with smooth player follow
 * and automatic wall, bridge, and terrain-slope collision prevention.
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
    this.camera.minZ = 0.15
    this.camera.maxZ = 1800
    this.camera.lowerRadiusLimit = this.minCollisionRadius
    this.camera.upperRadiusLimit = 7.5
    this.camera.lowerBetaLimit = 0.38
    this.camera.upperBetaLimit = Math.PI / 2 + 0.12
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

    // Check right-shoulder clearance from player center so target never enters a wall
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

    // Direction from target toward camera position
    const sinB = Math.sin(this.camera.beta)
    const cosB = Math.cos(this.camera.beta)
    const dir = new Vector3(
      sinB * Math.cos(this.camera.alpha),
      cosB,
      sinB * Math.sin(this.camera.alpha),
    ).normalize()

    let targetRadius = this.desiredRadius

    // Wall, bridge, and structure collision raycast
    const ray = new Ray(this.smoothTarget, dir, this.desiredRadius + 0.25)
    const hit = this.scene.pickWithRay(ray, (mesh) => this.isCameraBlocker(mesh))
    if (hit && hit.hit && hit.distance > 0.05) {
      targetRadius = Math.max(this.minCollisionRadius, hit.distance - 0.32)
    }

    // Prevent camera from dipping under hills or terrain slopes (works even when looking slightly down/up)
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

    // Snap in quickly when blocked to prevent wall/ground flashes; ease out smoothly when clear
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
    this.camera.dispose()
  }
}
