import { AbstractMesh, ArcRotateCamera, Node, Ray, Scalar, Scene, Vector3 } from '@babylonjs/core'

/**
 * Over-the-shoulder Third-Person Camera with smooth player follow
 * and automatic wall, ceiling, stair, bridge, and terrain-slope collision prevention.
 */
export class Camera {
  readonly camera: ArcRotateCamera
  private readonly scene: Scene
  private getHeightAt: ((x: number, z: number) => number) | null = null
  private followPos: (() => Vector3) | null = null
  private followHeightOffset: (() => number) | null = null
  private followStance: (() => 'stand' | 'crouch' | 'prone') | null = null

  private readonly desiredRadius = 5.4
  private readonly minCollisionRadius = 0.28
  private readonly shoulderOffset = 0.42
  private smoothShoulder = 0.42
  /** Extra gap kept between the camera and a wall/ceiling (metres). */
  private readonly wallGap = 0.42
  /** Minimum clearance preserved even in very tight rooms/stairs (metres). */
  private readonly tightWallGap = 0.2
  private readonly smoothTarget = new Vector3(0, 2, 0)
  private hasInitializedTarget = false

  // Re-used objects: nothing is allocated per frame
  private readonly shoulderRay = new Ray(new Vector3(), new Vector3(), 1)
  private readonly headRay = new Ray(new Vector3(), new Vector3(0, 1, 0), 1)
  private readonly losRay = new Ray(new Vector3(), new Vector3(), 1)
  private readonly probeRay = new Ray(new Vector3(), new Vector3(), 1)
  private readonly boomRay = new Ray(new Vector3(), new Vector3(), 1)
  private readonly centerOrigin = new Vector3()
  private readonly dir = new Vector3()
  private readonly camUp = new Vector3()
  private readonly rayOrigin = new Vector3()
  private readonly rayDir = new Vector3()
  private readonly blockerCache = new WeakMap<
    AbstractMesh,
    { name: string; mat: unknown; blocked: boolean }
  >()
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
    this.camera.minZ = 0.14
    this.camera.maxZ = 1800
    this.camera.lowerRadiusLimit = this.minCollisionRadius
    this.camera.upperRadiusLimit = 7.5
    this.camera.lowerBetaLimit = 0.38
    this.camera.upperBetaLimit = Math.PI / 2 + 0.04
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

  setFollowTarget(
    getPos: () => Vector3,
    getHeightOffset: () => number,
    getStance?: () => 'stand' | 'crouch' | 'prone',
  ): void {
    this.followPos = getPos
    this.followHeightOffset = getHeightOffset
    this.followStance = getStance ?? null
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

  /** Probes a short offset from `t` along `axis * sign` so offset rays never start inside walls. */
  private safeOffsetDist(
    tx: number,
    ty: number,
    tz: number,
    ax: number,
    ay: number,
    az: number,
    sign: number,
    maxDist: number,
  ): number {
    this.probeRay.origin.set(tx, ty, tz)
    this.probeRay.direction.set(ax * sign, ay * sign, az * sign)
    this.probeRay.length = maxDist + 0.08
    const hit = this.scene.pickWithRay(this.probeRay, this.blockerPredicate)
    if (hit && hit.hit && hit.distance > 0.001) {
      return Math.max(0, Math.min(maxDist, hit.distance - 0.08))
    }
    return maxDist
  }

  /**
   * Distance projected along `dir` to the nearest blocker along a ray starting at
   * `t + axis * offset` and fanning outward by `fan` at `len`, or Infinity if clear.
   */
  private boomDistance(
    tx: number,
    ty: number,
    tz: number,
    ax: number,
    ay: number,
    az: number,
    offset: number,
    fan: number,
    len: number,
  ): number {
    this.rayOrigin.set(tx + ax * offset, ty + ay * offset, tz + az * offset)
    const vx = this.dir.x * len + ax * fan
    const vy = this.dir.y * len + ay * fan
    const vz = this.dir.z * len + az * fan
    const rayLen = Math.hypot(vx, vy, vz)
    if (rayLen <= 0.001) return Number.POSITIVE_INFINITY

    const invLen = 1 / rayLen
    this.rayDir.set(vx * invLen, vy * invLen, vz * invLen)
    this.boomRay.origin.copyFrom(this.rayOrigin)
    this.boomRay.direction.copyFrom(this.rayDir)
    this.boomRay.length = rayLen

    const hit = this.scene.pickWithRay(this.boomRay, this.blockerPredicate)
    if (hit && hit.hit && hit.distance > 0.001) {
      return hit.distance * (len / rayLen)
    }
    return Number.POSITIVE_INFINITY
  }

  /** Call once per frame after player movement updates. */
  update(dt: number): void {
    if (!this.followPos) return

    const pos = this.followPos()
    const heightOffset = this.followHeightOffset ? this.followHeightOffset() : 1.55
    const basis = this.getHorizontalBasis()

    // Keep target Y safely below any low ceiling or stair underside
    let goalY = pos.y + heightOffset
    const headStartY = pos.y + Math.max(0.28, heightOffset - 0.42)
    this.headRay.origin.set(pos.x, headStartY, pos.z)
    this.headRay.length = goalY - headStartY + 0.3
    const headHit = this.scene.pickWithRay(this.headRay, this.blockerPredicate)
    if (headHit && headHit.hit && headHit.pickedPoint) {
      goalY = Math.min(goalY, Math.max(headStartY, headHit.pickedPoint.y - 0.26))
    }

    const stance = this.followStance ? this.followStance() : 'stand'
    // Keep camera closer to center when prone so the low body stays clearly framed while rotating
    const targetShoulder = stance === 'prone' ? 0.16 : stance === 'crouch' ? 0.34 : this.shoulderOffset
    this.smoothShoulder = Scalar.Lerp(this.smoothShoulder, targetShoulder, Math.min(1, dt * 8))

    // Prevent orbiting beneath flat ground/roads while prone (eliminates black/clipped frames)
    const targetMaxBeta = stance === 'prone' ? Math.PI / 2 - 0.12 : Math.PI / 2 + 0.04
    this.camera.upperBetaLimit = Scalar.Lerp(
      this.camera.upperBetaLimit ?? targetMaxBeta,
      targetMaxBeta,
      Math.min(1, dt * 10),
    )

    // Check right-shoulder clearance from player center so target never enters a wall
    this.centerOrigin.set(pos.x, goalY, pos.z)
    let safeShoulder = this.smoothShoulder
    this.shoulderRay.origin.copyFrom(this.centerOrigin)
    this.shoulderRay.direction.set(basis.rightX, 0, basis.rightZ)
    this.shoulderRay.length = this.smoothShoulder + 0.28
    const shoulderHit = this.scene.pickWithRay(this.shoulderRay, this.blockerPredicate)
    if (shoulderHit && shoulderHit.hit && shoulderHit.distance > 0.001) {
      safeShoulder = Math.max(0, shoulderHit.distance - 0.28)
    }

    const goalX = pos.x + basis.rightX * safeShoulder
    const goalZ = pos.z + basis.rightZ * safeShoulder

    if (!this.hasInitializedTarget) {
      this.smoothTarget.set(goalX, goalY, goalZ)
      this.hasInitializedTarget = true
    } else {
      const followBlend = Math.min(1, dt * 18)
      this.smoothTarget.x = Scalar.Lerp(this.smoothTarget.x, goalX, followBlend)
      this.smoothTarget.y = Scalar.Lerp(this.smoothTarget.y, goalY, followBlend)
      this.smoothTarget.z = Scalar.Lerp(this.smoothTarget.z, goalZ, followBlend)

      // Never let target lag behind a wall, doorframe, or stair edge
      const dx = this.smoothTarget.x - this.centerOrigin.x
      const dy = this.smoothTarget.y - this.centerOrigin.y
      const dz = this.smoothTarget.z - this.centerOrigin.z
      const dist = Math.hypot(dx, dy, dz)
      if (dist > 0.02) {
        this.losRay.origin.copyFrom(this.centerOrigin)
        this.losRay.direction.set(dx / dist, dy / dist, dz / dist)
        this.losRay.length = dist + 0.08
        const losHit = this.scene.pickWithRay(this.losRay, this.blockerPredicate)
        if (losHit && losHit.hit && losHit.distance > 0.001) {
          this.smoothTarget.set(goalX, goalY, goalZ)
        }
      }
    }

    this.camera.target.copyFrom(this.smoothTarget)

    // Direction from target toward camera position and orthogonal camera up vector
    const sinB = Math.sin(this.camera.beta)
    const cosB = Math.cos(this.camera.beta)
    const cosA = Math.cos(this.camera.alpha)
    const sinA = Math.sin(this.camera.alpha)
    this.dir.set(sinB * cosA, cosB, sinB * sinA).normalize()
    this.camUp.set(-cosB * cosA, sinB, -cosB * sinA).normalize()

    let targetRadius = this.desiredRadius

    // Clear-origin 5-ray pyramid: probes side/up clearances first so no ray starts inside
    // a wall, then checks center + left/right/up/down rays with gentle outward fan.
    const t = this.smoothTarget
    const len = this.desiredRadius + this.wallGap
    const safeR = this.safeOffsetDist(t.x, t.y, t.z, basis.rightX, 0, basis.rightZ, 1, 0.28)
    const safeL = this.safeOffsetDist(t.x, t.y, t.z, basis.rightX, 0, basis.rightZ, -1, 0.28)
    const safeU = this.safeOffsetDist(
      t.x,
      t.y,
      t.z,
      this.camUp.x,
      this.camUp.y,
      this.camUp.z,
      1,
      0.24,
    )
    const safeD = this.safeOffsetDist(
      t.x,
      t.y,
      t.z,
      this.camUp.x,
      this.camUp.y,
      this.camUp.z,
      -1,
      0.22,
    )

    const nearest = Math.min(
      this.boomDistance(t.x, t.y, t.z, 0, 0, 0, 0, 0, len),
      this.boomDistance(t.x, t.y, t.z, basis.rightX, 0, basis.rightZ, safeR, 0.16, len),
      this.boomDistance(t.x, t.y, t.z, basis.rightX, 0, basis.rightZ, -safeL, -0.16, len),
      this.boomDistance(
        t.x,
        t.y,
        t.z,
        this.camUp.x,
        this.camUp.y,
        this.camUp.z,
        safeU,
        0.12,
        len,
      ),
      this.boomDistance(
        t.x,
        t.y,
        t.z,
        this.camUp.x,
        this.camUp.y,
        this.camUp.z,
        -safeD,
        -0.1,
        len,
      ),
    )

    if (nearest !== Number.POSITIVE_INFINITY) {
      const gap = nearest < this.minCollisionRadius + this.wallGap ? this.tightWallGap : this.wallGap
      targetRadius = Math.max(this.minCollisionRadius, nearest - gap)
    }

    // Prevent camera from dipping under hills or terrain slopes
    if (this.getHeightAt) {
      const minClearance = 0.52
      const steps = 5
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

    // Clamp inward immediately when blocked so walls/slabs never flash on screen;
    // ease out smoothly when space opens up.
    if (targetRadius < this.camera.radius) {
      this.camera.radius = targetRadius
    } else {
      this.camera.radius = Scalar.Lerp(this.camera.radius, targetRadius, Math.min(1, dt * 8))
    }
  }

  /**
   * Buildings, walls, floors, roofs, stairs and rocks block the camera.
   * Player, bushes, foliage, water, clouds, sky and terrain are excluded.
   */
  private isCameraBlocker(mesh: AbstractMesh): boolean {
    if (!mesh.isPickable || !mesh.isEnabled() || !mesh.isVisible) return false
    const cached = this.blockerCache.get(mesh)
    if (cached && cached.name === mesh.name && cached.mat === mesh.material) {
      return cached.blocked
    }
    let blocked = true
    let node: Node | null = mesh
    while (node) {
      const n = node.name.toLowerCase()
      if (
        n === 'terrain' ||
        n.includes('water') ||
        n.includes('cloud') ||
        n.includes('sky') ||
        n.includes('player') ||
        n.includes('char') ||
        n.includes('swat') ||
        n.includes('bush') ||
        n.includes('plant') ||
        n.includes('shrub') ||
        n.includes('flower') ||
        n.includes('petal') ||
        n.includes('grass') ||
        n.includes('leaf') ||
        n.includes('leaves') ||
        n.includes('foliage') ||
        n.includes('hedge') ||
        n.includes('fern') ||
        n.includes('vine') ||
        n.includes('weed') ||
        n === 'green' ||
        n.endsWith('_green')
      ) {
        blocked = false
        break
      }
      node = node.parent
    }
    if (blocked) {
      const matName = mesh.material?.name?.toLowerCase()
      if (
        matName &&
        (matName.includes('bush') ||
          matName.includes('plant') ||
          matName.includes('foliage') ||
          matName.includes('leaf') ||
          matName.includes('flower') ||
          matName.includes('grass') ||
          matName === 'green_pbr')
      ) {
        blocked = false
      }
    }
    this.blockerCache.set(mesh, { name: mesh.name, mat: mesh.material, blocked })
    return blocked
  }

  dispose(): void {
    this.camera.dispose()
  }
}
