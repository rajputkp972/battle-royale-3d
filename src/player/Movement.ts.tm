import { AbstractMesh, Ray, Scene, Vector3 } from '@babylonjs/core'
import { Character } from './Character'
import { CharacterAnimation, CharacterAnimState } from './Animation'
import { MovePad } from './MovePad'
import { Camera } from './Camera'
import { Health } from './Health'

export type PlayerStance = 'stand' | 'crouch' | 'prone'

/**
 * Heights (metres above the feet) at which wall-check rays are fired, per stance.
 * The first (lowest) ray is the "step ray": if it hits a low step, kerb or stair riser the
 * player may walk onto it (see isLowStep). Everything the second ray hits is a real wall.
 * There is deliberately NO head-height ray: a window lintel must not trap a player who
 * vaulted onto the sill.
 */
const PROBE_HEIGHTS: Record<PlayerStance, readonly number[]> = {
  stand: [0.6, 1.05],
  crouch: [0.5, 0.85],
  prone: [0.3, 0.5],
}

/** Height of the top of the head above the feet while standing (metres). */
const HEAD_HEIGHT = 1.75

/** Name of the merged invisible tree-trunk collision mesh created in TreeSystem.ts. */
const TREE_COLLIDER_NAME = 'treeTrunkColliders'

/**
 * Handles player locomotion, stance transitions, instant jumping,
 * smooth character rotation, terrain/surface grounding, and obstacle collisions.
 */
export class Movement {
  private readonly scene: Scene
  private readonly character: Character
  private readonly animation: CharacterAnimation
  private readonly movePad: MovePad
  private readonly camera: Camera
  private readonly getHeightAt: (x: number, z: number) => number

  private stance: PlayerStance = 'stand'
  private velocityY = 0
  private isGrounded = true
  private readonly health = new Health()
  /** Highest y reached during the current airborne phase (fall damage). */
  private fallPeakY: number | null = null

  private readonly gravity = -20
  private readonly jumpSpeed = 7.4
  private readonly mapLimit = 600
  private readonly maxStepUp = 0.85
  private readonly maxGroundStepUp = 0.6
  private readonly maxSnapDown = 0.55

  /** Half-width of the body used for the left/right wall-check rays (metres). */
  private readonly bodyRadius = 0.28
  /** How far in front of the body the wall rays look, on top of this frame's step (metres). */
  private readonly reachPadding = 0.38
  /** Steepest hill (rise / run) the player can walk up. */
  private readonly maxSlope = 1.2
  /** Surface normal.y above which a face is walkable ground rather than a wall. */
  private readonly walkableNormalY = 1 / Math.sqrt(1 + this.maxSlope * this.maxSlope)

  // Re-used rays: no new objects are created per frame
  private readonly supportRay = new Ray(new Vector3(), new Vector3(0, -1, 0), 1)
  private readonly wallRay = new Ray(new Vector3(), new Vector3(0, 0, 1), 1)
  private readonly ceilingRay = new Ray(new Vector3(), new Vector3(0, 1, 0), 1)
  private readonly stepRay = new Ray(new Vector3(), new Vector3(0, -1, 0), 1)

  // Stuck protection: last position that was free, and how long the player has been blocked
  private readonly lastSafe = new Vector3()
  private hasSafe = false
  private safeTimer = 0
  private stuckTime = 0

  private readonly groundPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, true, false)
  private readonly wallPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, false, true)
  private readonly ceilingPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, false, false)

  constructor(
    scene: Scene,
    character: Character,
    animation: CharacterAnimation,
    movePad: MovePad,
    camera: Camera,
    getHeightAt: (x: number, z: number) => number,
  ) {
    this.scene = scene
    this.character = character
    this.animation = animation
    this.movePad = movePad
    this.camera = camera
    this.getHeightAt = getHeightAt
  }

  getCameraHeightOffset(): number {
    if (this.stance === 'prone') return 0.58
    if (this.stance === 'crouch') return 1.12
    return 1.58
  }

  update(frameDt: number): void {
    // A long frame (lag spike) must never make the player skip through a wall
    const dt = Math.min(frameDt, 0.05)
    const input = this.movePad.pollInput()

    // Handle stance toggles (Crouch / Prone)
    if (input.crouchToggled) {
      this.stance = this.stance === 'crouch' ? 'stand' : 'crouch'
      this.movePad.setStanceHighlight(this.stance)
      if (this.stance === 'crouch') this.movePad.setSprint(false)
    }
    if (input.proneToggled) {
      this.stance = this.stance === 'prone' ? 'stand' : 'prone'
      this.movePad.setStanceHighlight(this.stance)
      if (this.stance === 'prone') this.movePad.setSprint(false)
    }

    // Pressing RUN while crouched/prone automatically stands the player up
    if (input.sprintJustEnabled && this.stance !== 'stand') {
      this.stance = 'stand'
      this.movePad.setStanceHighlight(this.stance)
    }

    // Jump: prone stands up first; standing or crouched jumps immediately with zero delay
    if (input.jumpPressed && this.isGrounded) {
      if (this.stance === 'prone') {
        this.stance = 'stand'
        this.movePad.setStanceHighlight(this.stance)
      } else {
        if (this.stance === 'crouch') {
          this.stance = 'stand'
          this.movePad.setStanceHighlight(this.stance)
        }
        this.velocityY = this.jumpSpeed
        this.isGrounded = false
      }
    }

    // Calculate world-space movement direction relative to camera
    const basis = this.camera.getHorizontalBasis()
    const moveX = basis.forwardX * input.z + basis.rightX * input.x
    const moveZ = basis.forwardZ * input.z + basis.rightZ * input.x
    const moveLen = Math.hypot(moveX, moveZ)
    const isMoving = moveLen > 0.05

    // Determine movement speed & animation state (joystick = walk/turn; RUN = sprint)
    let speed = 0
    let animState: CharacterAnimState = 'idle'

    if (isMoving) {
      if (this.stance === 'prone') {
        speed = 1.4
        animState = 'prone'
      } else if (this.stance === 'crouch') {
        speed = 2.6
        animState = 'crouch'
      } else if (input.sprint) {
        speed = 8.4
        animState = 'sprint'
      } else {
        speed = 2.8
        animState = 'walk'
      }

      const dirX = moveX / moveLen
      const dirZ = moveZ / moveLen

      const targetYaw = Math.atan2(dirX, dirZ)
      this.character.rotationY = this.lerpAngle(
        this.character.rotationY,
        targetYaw,
        Math.min(1, dt * 12),
      )

      const stepDist = speed * dt
      const moved = this.tryMove(dirX, dirZ, stepDist, stepDist + this.reachPadding)
      this.updateStuckState(dt, moved)
    } else {
      this.stuckTime = 0
      animState = this.stance === 'stand' ? 'idle' : this.stance
    }

    // Vertical gravity & surface/terrain grounding
    const supportY = this.getSupportHeight(
      this.character.position.x,
      this.character.position.z,
      this.character.position.y,
    )

    if (!this.isGrounded) {
      animState = 'jump'
      this.velocityY += this.gravity * dt
      // Track the highest point of the jump/fall for fall damage on landing
      if (this.fallPeakY === null || this.character.position.y > this.fallPeakY) {
        this.fallPeakY = this.character.position.y
      }
      // Head bump: a jump can no longer pass up through a ceiling, floor slab or roof
      if (this.velocityY > 0 && this.hitsCeiling(this.velocityY * dt)) {
        this.velocityY = 0
      }
      this.character.position.y += this.velocityY * dt
      if (this.character.position.y <= supportY && this.velocityY <= 0) {
        this.character.position.y = supportY
        this.velocityY = 0
        this.isGrounded = true
      }
    } else {
      const dropDist = this.character.position.y - supportY
      if (dropDist > this.maxSnapDown) {
        this.isGrounded = false
        this.velocityY = 0
      } else {
        // Landing: convert the fall into damage once the player touches down.
        if (this.fallPeakY !== null) {
          const fallDistance = this.fallPeakY - this.character.position.y
          if (fallDistance > 0.5) this.health.applyFallDamage(fallDistance)
          this.fallPeakY = null
        }
        const blend = Math.min(1, dt * 22)
        this.character.position.y += (supportY - this.character.position.y) * blend
      }
    }

    this.animation.update(dt, animState, isMoving)
  }

  /** Moves forward if free; otherwise slides along the wall. Returns true if the player moved. */
  private tryMove(dirX: number, dirZ: number, stepDist: number, reach: number): boolean {
    if (!this.isBlockedAhead(dirX, dirZ, reach)) {
      this.applyStep(dirX, dirZ, stepDist)
      return true
    }

    const xFirst = Math.abs(dirX) >= Math.abs(dirZ)
    for (let pass = 0; pass < 2; pass++) {
      const useX = xFirst ? pass === 0 : pass === 1
      const comp = useX ? dirX : dirZ
      if (Math.abs(comp) < 0.25) continue
      const sx = useX ? Math.sign(comp) : 0
      const sz = useX ? 0 : Math.sign(comp)
      if (!this.isBlockedAhead(sx, sz, reach)) {
        this.applyStep(useX ? dirX : 0, useX ? 0 : dirZ, stepDist)
        return true
      }
    }
    return false
  }

  private applyStep(dirX: number, dirZ: number, stepDist: number): void {
    const p = this.character.position
    p.x = Math.max(-this.mapLimit, Math.min(this.mapLimit, p.x + dirX * stepDist))
    p.z = Math.max(-this.mapLimit, Math.min(this.mapLimit, p.z + dirZ * stepDist))
  }

  private getSupportHeight(x: number, z: number, currentY: number): number {
    const terrainY = this.getHeightAt(x, z)
    // On the ground only small steps are climbable; mid-jump keeps the longer reach
    const reach = this.isGrounded ? this.maxGroundStepUp : this.maxStepUp
    const headNeeded = this.stance === 'prone' ? 0.6 : this.stance === 'crouch' ? 1.1 : 1.5
    let startY = Math.max(currentY, terrainY) + reach

    // A surface without standing room is skipped and we look below it
    for (let attempt = 0; attempt < 3; attempt++) {
      this.supportRay.origin.set(x, startY, z)
      this.supportRay.length = this.maxStepUp + 4.5
      const hit = this.scene.pickWithRay(this.supportRay, this.groundPredicate)
      if (!hit || !hit.hit || !hit.pickedPoint) break

      const y = hit.pickedPoint.y
      if (y <= terrainY) break
      const isRock = hit.pickedMesh?.name.toLowerCase().includes('rock') ?? false
      const normal = hit.getNormal(true)
      if (!isRock && normal && normal.y <= 0.45) break
      if (!isRock && y - currentY > 0.3 && !this.hasHeadroom(x, y, z, headNeeded)) {
        startY = y - 0.05
        continue
      }
      return y
    }

    return terrainY
  }

  private hasHeadroom(x: number, floorY: number, z: number, height: number): boolean {
    this.ceilingRay.origin.set(x, floorY + 0.1, z)
    this.ceilingRay.length = height - 0.1
    const hit = this.scene.pickWithRay(this.ceilingRay, this.ceilingPredicate)
    return !(hit && hit.hit)
  }

  /** Height of a boulder surface above the player's knees, or null. */
  private rockTopAbove(): number | null {
    const p = this.character.position
    this.supportRay.origin.set(p.x, p.y + 8, p.z)
    this.supportRay.length = 7.2
    const hit = this.scene.pickWithRay(
      this.supportRay,
      (m) => m.isPickable && m.name.toLowerCase().includes('rock'),
    )
    return hit && hit.hit && hit.pickedPoint ? hit.pickedPoint.y : null
  }

  /**
   * Decides which meshes the player collides with.
   * - includeTerrain: the ground mesh (only needed for standing height, not for walls)
   * - includeTreeColliders: the invisible tree-trunk colliders (walls only)
   */
  private isSolidMesh(
    mesh: AbstractMesh,
    includeTerrain: boolean,
    includeTreeColliders: boolean,
  ): boolean {
    if (!mesh.isPickable || !mesh.isEnabled()) return false
    if (!mesh.isVisible) {
      return includeTreeColliders && mesh.name === TREE_COLLIDER_NAME
    }
    const name = mesh.name.toLowerCase()
    if (name === 'terrain') return includeTerrain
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

  /**
   * Wall check. A low "step ray" and a waist-height ray (plus left/right at waist height)
   * stop the player at walls, window sills, balcony rails and crates. Low steps, kerbs and
   * stair risers are allowed (see isLowStep).
   */
  private isBlockedAhead(dirX: number, dirZ: number, reach: number): boolean {
    const pos = this.character.position
    const feetY = pos.y

    if (this.isTooSteep(dirX, dirZ)) return true

    // Mid-jump the player is above most window sills; the sill face should not count
    // as a wall then, or vaulting through a window gets stuck inside the frame.
    const allowVault = !this.isGrounded

    const sideX = -dirZ * this.bodyRadius
    const sideZ = dirX * this.bodyRadius
    let index = 0
    for (const h of PROBE_HEIGHTS[this.stance]) {
      const y = feetY + h
      if (this.rayBlocked(pos.x, y, pos.z, dirX, dirZ, reach, index === 0 || allowVault)) {
        return true
      }
      if (index === 1) {
        const sideAllow = allowVault
        if (this.rayBlocked(pos.x + sideX, y, pos.z + sideZ, dirX, dirZ, reach, sideAllow)) {
          return true
        }
        if (this.rayBlocked(pos.x - sideX, y, pos.z - sideZ, dirX, dirZ, reach, sideAllow)) {
          return true
        }
      }
      index++
    }
    return false
  }

  private rayBlocked(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dz: number,
    length: number,
    allowLowStep: boolean,
  ): boolean {
    this.wallRay.origin.set(ox, oy, oz)
    this.wallRay.direction.set(dx, 0, dz)
    this.wallRay.length = length
    const hit = this.scene.pickWithRay(this.wallRay, this.wallPredicate)
    if (!hit || !hit.hit || !hit.pickedPoint) return false

    // Floors and ceilings are not walls. Steep sloped faces (boulder sides, ramps
    // steeper than maxSlope) must still count as walls, so only a face whose normal
    // truly points up past maxSlope can be dismissed here.
    const normal = hit.getNormal(true)
    if (normal && normal.y >= this.walkableNormalY) return false

    // The mid-jump vault is for window sills, not boulders (player sank into them)
    const isRock = hit.pickedMesh?.name.toLowerCase().includes('rock') ?? false
    if (allowLowStep && !(isRock && !this.isGrounded) && this.isLowStep(hit.pickedPoint, dx, dz)) {
      return false
    }
    return true
  }

  /**
   * Decides whether the surface hit by the low ray is a small step (a stair riser, kerb or
   * low ledge) rather than a wall. A step is low: from the ground right in front of it up to
   * its top is at most 0.6 m. A wall or window sill is taller than that, and when the
   * down-probe lands below the face height the ray started inside a tall obstacle.
   */
  private isLowStep(point: Vector3, dx: number, dz: number): boolean {
    const hitY = point.y

    // Ground right in front of the face (terrain or a floor / previous stair step)
    let frontGround = this.getHeightAt(point.x - dx * 0.1, point.z - dz * 0.1)
    this.stepRay.origin.set(point.x - dx * 0.1, hitY + 0.02, point.z - dz * 0.1)
    this.stepRay.length = 1.4
    const front = this.scene.pickWithRay(this.stepRay, this.ceilingPredicate)
    if (front && front.hit && front.pickedPoint) {
      const n = front.getNormal(true)
      if (!n || n.y > 0.45) frontGround = Math.max(frontGround, front.pickedPoint.y)
    }

    // Top of the obstacle: cast straight down from just above the face itself and scan
    // small offsets back over it. Starting from hitY + 0.02 (not from above the head)
    // means a ceiling or the underside of an upper stair flight can never be mistaken
    // for the step's top — a down-ray from that low cannot reach a ceiling at all.
    const scanOffsets = [0.06, 0.14, 0.24]
    let topY: number | null = null
    for (const off of scanOffsets) {
      this.stepRay.origin.set(point.x + dx * off, hitY + 0.02, point.z + dz * off)
      this.stepRay.length = 1.2
      const top = this.scene.pickWithRay(this.stepRay, this.ceilingPredicate)
      if (!top || !top.hit || !top.pickedPoint) continue
      const tn = top.getNormal(true)
      if (tn && tn.y <= 0.45) continue
      topY = top.pickedPoint.y
      break
    }

    if (topY === null) return false
    // A down-ray from just above the face cannot legitimately land below it; if it does,
    // the probe started inside a tall obstacle — treat it as blocked.
    if (topY < hitY - 0.03) return false
    return topY - frontGround <= 0.6
  }

  /** True if something solid is directly above the head within `rise` metres. */
  private hitsCeiling(rise: number): boolean {
    const p = this.character.position
    this.ceilingRay.origin.set(p.x, p.y + HEAD_HEIGHT, p.z)
    this.ceilingRay.length = rise + 0.12
    const hit = this.scene.pickWithRay(this.ceilingRay, this.ceilingPredicate)
    return !!(hit && hit.hit)
  }

  /** True when walls are right next to the player in (almost) every direction: stuck inside. */
  private isEnclosed(): { count: number; total: number } {
    const p = this.character.position
    const y = p.y + 0.9
    let blocked = 0
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      if (this.rayBlocked(p.x, y, p.z, Math.cos(a), Math.sin(a), 0.45, false)) blocked++
    }
    return { count: blocked, total: 8 }
  }

  /**
   * Remembers the last free position. If the player keeps pushing but cannot move and is
   * enclosed by walls (stuck inside a wall / window frame), puts them back there.
   */
  private updateStuckState(dt: number, moved: boolean): void {
    if (moved) {
      this.stuckTime = 0
      this.safeTimer += dt
      if (this.safeTimer > 0.25 && this.isGrounded) {
        this.safeTimer = 0
        if (this.isEnclosed().count < 6) {
          this.lastSafe.copyFrom(this.character.position)
          this.hasSafe = true
        }
      }
      return
    }

    this.stuckTime += dt
    // Stuck inside a boulder: lift the player onto its top
    if (this.stuckTime > 0.6) {
      const rockTop = this.rockTopAbove()
      if (rockTop !== null) {
        this.stuckTime = 0
        this.character.position.y = rockTop + 0.05
        this.velocityY = 0
        this.isGrounded = false
        return
      }
    }
    const enclosed = this.hasSafe ? this.isEnclosed() : null
    // Fully boxed in (window frame, gap between crates): rescue quickly. Partially
    // surrounded (inside a wide boulder, against a curved wall): rescue only after
    // pushing much longer, so hugging a wall never triggers a false teleport.
    const shouldRescue =
      enclosed !== null &&
      (enclosed.count >= 6 || (enclosed.count >= 4 && this.stuckTime > 2))
    if (this.stuckTime > 0.6 && shouldRescue) {
      this.stuckTime = 0.3
      this.character.position.copyFrom(this.lastSafe)
      this.character.position.y += 0.1
      this.velocityY = 0
      this.isGrounded = false
    }
  }

  /** Blocks walking up hillsides steeper than maxSlope (terrain is no longer ray-tested). */
  private isTooSteep(dirX: number, dirZ: number): boolean {
    const p = this.character.position
    const here = this.getHeightAt(p.x, p.z)
    if (p.y - here > 0.5) return false // standing on a floor above the ground
    const look = 0.8
    const ahead = this.getHeightAt(p.x + dirX * look, p.z + dirZ * look)
    return ahead - here > look * this.maxSlope
  }

  private lerpAngle(current: number, target: number, t: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI
    if (diff < -Math.PI) diff += Math.PI * 2
    return current + diff * t
  }
}
