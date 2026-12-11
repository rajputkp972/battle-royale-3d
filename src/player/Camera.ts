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
  /** Extra gap kept between the camera and a wall (metres). */
  private readonly wallGap = 0.45
  /** Sideways spacing of the extra boom rays so the camera cannot clip wall corners. */
  private readonly boomSpread = 0.34
  private readonly smoothTarget = new Vector3(0, 2, 0)
  private hasInitializedTarget = false

  // Re-used objects: nothing is allocated per frame
  private readonly shoulderRay = new Ray(new Vector3(), new Vector3(), 1)
  private readonly boomRay = new Ray(new Vector3(), new Vector3(), 1)
  private readonly centerOrigin = new Vector3()
  private readonly dir = new Vector3()
  private readonly blockerPredicate = (mesh: AbstractMesh): boolean =>
    this.isCameraBlocker(mesh)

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

  /** Distance to the nearest blocker along the boom, or Infinity if clear. */
  private boomDistance(ox: number, oy: number, oz: number, length: number): number {
    this.boomRay.origin.set(ox, oy, oz)
    this.boomRay.direction.copyFrom(this.dir)
    this.boomRay.length = length
    const hit = this.scene.pickWithRay(this.boomRay, this.blockerPredicate)
    if (hit && hit.hit && hit.distance > 0.05) return hit.distance
    return Number.POSITIVE_INFINITY
  }

  /** Call once per frame after player movement updates. */
  update(dt: number): void {
    if (!this.followPos) return

    const pos = this.followPos()
    const heightOffset = this.followHeightOffset ? this.followHeightOffset() : 1.55
    const basis = this.getHorizontalBasis()

    // Check right-shoulder clearance from player center so target never enters a wall
    this.centerOrigin.set(pos.x, pos.y + heightOffset, pos.z)
    let safeShoulder = this.shoulderOffset
    this.shoulderRay.origin.copyFrom(this.centerOrigin)
    this.shoulderRay.direction.set(basis.rightX, 0, basis.rightZ)
    this.shoulderRay.length = this.shoulderOffset + 0.2
    const shoulderHit = this.scene.pickWithRay(this.shoulderRay, this.blockerPredicate)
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
    this.dir
      .set(sinB * Math.cos(this.camera.alpha), cosB, sinB * Math.sin(this.camera.alpha))
      .normalize()

    let targetRadius = this.desiredRadius

    // Wall, bridge, and structure collision: centre ray, two inner side rays and two
    // outer side rays — five rays total, so a thick wall or boulder can never slip
    // between the rays and let the camera clip inside.
    const t = this.smoothTarget
    const len = this.desiredRadius + 0.25
    const inner = this.boomSpread
    const outer = this.boomSpread * 2.2
    const nearest = Math.min(
      this.boomDistance(t.x, t.y, t.z, len),
      this.boomDistance(t.x + basis.rightX * inner, t.y, t.z + basis.rightZ * inner, len),
      this.boomDistance(t.x - basis.rightX * inner, t.y, t.z - basis.rightZ * inner, len),
      this.boomDistance(t.x + basis.rightX * outer, t.y, t.z + basis.rightZ * outer, len),
      this.boomDistance(t.x - basis.rightX * outer, t.y, t.z - basis.rightZ * outer, len),
    )
    if (nearest !== Number.POSITIVE_INFINITY) {
      targetRadius = Math.max(this.minCollisionRadius, nearest - this.wallGap)
    } else {
      // Target itself is inside thick geometry (player hugging a wall from the other
      // side of it): a short probe confirms it and collapses the boom to minimum.
      if (this.boomDistance(t.x, t.y, t.z, 0.3) !== Number.POSITIVE_INFINITY) {
        targetRadius = this.minCollisionRadius
      }
    }

    // Prevent camera from dipping under hills or terrain slopes (works even when looking slightly down/up)
    if (this.getHeightAt) {
      const minClearance = 0.52
      const steps = 4
      for (let i = 1; i <= steps; i++) {
        const testDist = (targetRadius * i) / steps
        const camX = t.x + this.dir.x * testDist
        const camZ = t.z + this.dir.z * testDist
        const camY = t.y + this.dir.y * testDist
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

  /** Walls, buildings and props block the camera. Terrain is handled by the height check above. */
  private isCameraBlocker(mesh: AbstractMesh): boolean {
    if (!mesh.isPickable || !mesh.isEnabled() || !mesh.isVisible) return false
    const name = mesh.name.toLowerCase()
    if (
      name === 'terrain' ||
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
