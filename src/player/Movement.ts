import { Ray, Scene, Vector3 } from '@babylonjs/core'
import { Character } from './Character'
import { CharacterAnimation, CharacterAnimState } from './Animation'
import { MovePad } from './MovePad'
import { Camera } from './Camera'

export type PlayerStance = 'stand' | 'crouch' | 'prone'

/**
 * Handles player locomotion, stance transitions, gravity/jumping,
 * smooth character rotation, terrain grounding, and obstacle collisions.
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

    // Jump (if crouched/prone, pressing jump stands up first)
    if (input.jumpPressed && this.isGrounded) {
      if (this.stance !== 'stand') {
        this.stance = 'stand'
        this.movePad.setStanceHighlight(this.stance)
      } else {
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

    // Determine movement speed & animation state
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
      } else if (input.magnitude < 0.55) {
        speed = 2.8
        animState = 'walk'
      } else {
        speed = 5.6
        animState = 'run'
      }

      const dirX = moveX / moveLen
      const dirZ = moveZ / moveLen

      // Task 34: Smooth character rotation toward movement direction
      const targetYaw = Math.atan2(dirX, dirZ)
      this.character.rotationY = this.lerpAngle(
        this.character.rotationY,
        targetYaw,
        Math.min(1, dt * 12),
      )

      // Task 37: Horizontal obstacle collision check
      const stepDist = speed * dt
      if (!this.isBlockedAhead(dirX, dirZ, stepDist + 0.45)) {
        const nextX = Math.max(-this.mapLimit, Math.min(this.mapLimit, this.character.position.x + dirX * stepDist))
        const nextZ = Math.max(-this.mapLimit, Math.min(this.mapLimit, this.character.position.z + dirZ * stepDist))
        this.character.position.x = nextX
        this.character.position.z = nextZ
      }
    } else {
      animState = this.stance === 'stand' ? 'idle' : this.stance
    }

    // Vertical gravity & terrain grounding
    const groundY = this.getHeightAt(this.character.position.x, this.character.position.z)
    if (!this.isGrounded) {
      this.velocityY += this.gravity * dt
      this.character.position.y += this.velocityY * dt
      if (this.character.position.y <= groundY) {
        this.character.position.y = groundY
        this.velocityY = 0
        this.isGrounded = true
      } else {
        animState = 'jump'
      }
    } else {
      this.character.position.y = groundY
    }

    this.animation.update(dt, animState, isMoving)
  }

  private isBlockedAhead(dirX: number, dirZ: number, checkDist: number): boolean {
    const rayY = this.stance === 'prone' ? 0.35 : this.stance === 'crouch' ? 0.65 : 0.95
    const origin = new Vector3(
      this.character.position.x,
      this.character.position.y + rayY,
      this.character.position.z,
    )
    const ray = new Ray(origin, new Vector3(dirX, 0, dirZ), checkDist)
    const hit = this.scene.pickWithRay(
      ray,
      (mesh) => mesh.isPickable && mesh.isEnabled() && mesh.isVisible,
    )
    if (!hit || !hit.hit) return false

    // Ignore walkable terrain slopes; block only steep walls/obstacles
    const normal = hit.getNormal(true)
    if (normal && Math.abs(normal.y) > 0.65) return false
    return true
  }

  private lerpAngle(current: number, target: number, t: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI
    if (diff < -Math.PI) diff += Math.PI * 2
    return current + diff * t
  }
}
