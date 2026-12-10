import { AbstractMesh, Ray, Scene, Vector3 } from '@babylonjs/core'
import { Character } from './Character'
import { CharacterAnimation, CharacterAnimState } from './Animation'
import { MovePad } from './MovePad'
import { Camera } from './Camera'

export type PlayerStance = 'stand' | 'crouch' | 'prone'

/** Heights (metres above the feet) at which wall-check rays are fired, per stance. */
const PROBE_HEIGHTS: Record<PlayerStance, readonly number[]> = {
  stand: [0.35, 0.95, 1.55],
  crouch: [0.3, 0.7, 1.05],
  prone: [0.2, 0.35],
}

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

  private readonly gravity = -20
  private readonly jumpSpeed = 7.4
  private readonly mapLimit = 600
  private readonly maxStepUp = 0.85
  private readonly maxSnapDown = 0.55

  /** Highest ledge / stair riser the player can simply walk up onto (metres). */
  private readonly climbLimit = 0.75
  /** Height above the feet from which the ledge probe looks downward (metres). */
  private readonly probeRise = 1.05
  /** Half-width of the body used for the left/right wall-check rays (metres). */
  private readonly bodyRadius = 0.3
  /** Steepest hill (rise / run) the player can walk up. */
  private readonly maxSlope = 1.2

  // Re-used rays: no new objects are created per frame
  private readonly supportRay = new Ray(new Vector3(), new Vector3(0, -1, 0), 1)
  private readonly wallRay = new Ray(new Vector3(), new Vector3(0, 0, 1), 1)
  private readonly ledgeRay = new Ray(new Vector3(), new Vector3(0, -1, 0), 1)

  private readonly groundPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, true, false)
  private readonly wallPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, false, true)
  private readonly ledgePredicate = (mesh: AbstractMesh): boolean =>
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

  update(dt: number): void {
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
      this.tryMove(dirX, dirZ, stepDist, stepDist + 0.4)
    } else {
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
        const blend = Math.min(1, dt * 22)
        this.character.position.y += (supportY - this.character.position.y) * blend
      }
    }

    this.animation.update(dt, animState, isMoving)
  }

  /** Moves forward if free; otherwise slides along the wall instead of stopping dead. */
  private tryMove(dirX: number, dirZ: number, stepDist: number, reach: number): void {
    if (!this.isBlockedAhead(dirX, dirZ, reach)) {
      this.applyStep(dirX, dirZ, stepDist)
      return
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
        return
      }
    }
  }

  private applyStep(dirX: number, dirZ: number, stepDist: number): void {
    const p = this.character.position
    p.x = Math.max(-this.mapLimit, Math.min(this.mapLimit, p.x + dirX * stepDist))
    p.z = Math.max(-this.mapLimit, Math.min(this.mapLimit, p.z + dirZ * stepDist))
    }
    private getSupportHeight(x: number, z: number, currentY: number): number {
    const terrainY = this.getHeightAt(x, z)

    this.supportRay.origin.set(x, Math.max(currentY, terrainY) + this.maxStepUp, z)
    this.supportRay.length = this.maxStepUp + 4.5
    const hit = this.scene.pickWithRay(this.supportRay, this.groundPredicate)

    if (hit && hit.hit && hit.pickedPoint) {
      const normal = hit.getNormal(true)
      if (!normal || normal.y > 0.45) {
        return Math.max(terrainY, hit.pickedPoint.y)
      }
    }

    return terrainY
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
   * Wall check. Fires rays at several heights (plus left/right at waist height) so that
   * windows, balcony rails and low walls can no longer be walked through.
   * Stair risers and low ledges are allowed (see isClimbableLedge).
   */
  private isBlockedAhead(dirX: number, dirZ: number, reach: number): boolean {
    const pos = this.character.position
    const feetY = pos.y

    if (this.isTooSteep(dirX, dirZ)) return true

    const sideX = -dirZ * this.bodyRadius
    const sideZ = dirX * this.bodyRadius
    let index = 0
    for (const h of PROBE_HEIGHTS[this.stance]) {
      const y = feetY + h
      if (this.rayBlocked(pos.x, y, pos.z, dirX, dirZ, reach, feetY)) return true
      if (index === 1) {
        if (this.rayBlocked(pos.x + sideX, y, pos.z + sideZ, dirX, dirZ, reach, feetY)) return true
        if (this.rayBlocked(pos.x - sideX, y, pos.z - sideZ, dirX, dirZ, reach, feetY)) return true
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
    feetY: number,
  ): boolean {
    this.wallRay.origin.set(ox, oy, oz)
    this.wallRay.direction.set(dx, 0, dz)
    this.wallRay.length = length
    const hit = this.scene.pickWithRay(this.wallRay, this.wallPredicate)
    if (!hit || !hit.hit || !hit.pickedPoint) return false

    // Floors and ceilings are not walls
    const normal = hit.getNormal(true)
    if (normal && Math.abs(normal.y) > 0.65) return false

    return !this.isClimbableLedge(hit.pickedPoint, dx, dz, feetY)
  }

  /**
   * Looks straight down just behind the obstacle face. If the top of the obstacle is at most
   * `climbLimit` above the feet (stair riser, kerb, low step) the player may walk onto it.
   * Tall walls, window sills and railings (probe starts inside them) stay solid.
   */
  private isClimbableLedge(point: Vector3, dx: number, dz: number, feetY: number): boolean {
    this.ledgeRay.origin.set(point.x + dx * 0.05, feetY + this.probeRise, point.z + dz * 0.05)
    this.ledgeRay.length = this.probeRise + 0.6
    const hit = this.scene.pickWithRay(this.ledgeRay, this.ledgePredicate)
    if (!hit || !hit.hit || !hit.pickedPoint) return false

    const normal = hit.getNormal(true)
    if (normal && normal.y <= 0.45) return false

    return hit.pickedPoint.y - feetY <= this.climbLimit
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
