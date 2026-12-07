import { AbstractMesh, Ray, Scene, Vector3 } from '@babylonjs/core'
import { Character } from './Character'
import { CharacterAnimation, CharacterAnimState } from './Animation'
import { MovePad } from './MovePad'
import { Camera } from './Camera'

export type PlayerStance = 'stand' | 'crouch' | 'prone'

/**
 * Handles player locomotion, stance transitions, gravity/jumping,
 * smooth character rotation, anti-sink grounding, and multi-ray solid collisions
 * for trees, rocks, fences, buildings, and bridges.
 */
export class Movement {
  private readonly scene: Scene
  private readonly character: Character
  private readonly animation: CharacterAnimation
  private readonly movePad: MovePad
  private readonly camera: Camera
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly playerMeshes: Set<AbstractMesh>

  private stance: PlayerStance = 'stand'
  private velocityY = 0
  private isGrounded = true

  private readonly gravity = -20
  private readonly jumpSpeed = 7.4
  private readonly mapLimit = 600
  private readonly maxStepUp = 0.85
  private readonly maxSnapDown = 0.55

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
    this.playerMeshes = new Set(character.getMeshes())
  }

  getCameraHeightOffset(): number {
    if (this.stance === 'prone') return 0.58
    if (this.stance === 'crouch') return 1.12
    return 1.58
  }

  update(dt: number): void {
    const input = this.movePad.pollInput()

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

    if (input.sprintJustEnabled && this.stance !== 'stand') {
      this.stance = 'stand'
      this.movePad.setStanceHighlight(this.stance)
    }

    if (input.jumpPressed && this.isGrounded) {
      if (this.stance !== 'stand') {
        this.stance = 'stand'
        this.movePad.setStanceHighlight(this.stance)
      } else {
        this.velocityY = this.jumpSpeed
        this.isGrounded = false
      }
    }

    const basis = this.camera.getHorizontalBasis()
    const moveX = basis.forwardX * input.z + basis.rightX * input.x
    const moveZ = basis.forwardZ * input.z + basis.rightZ * input.x
    const moveLen = Math.hypot(moveX, moveZ)
    const isMoving = moveLen > 0.05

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
      const checkDist = stepDist + 0.52
      if (!this.isBlockedAhead(dirX, dirZ, checkDist)) {
        const nextX = Math.max(
          -this.mapLimit,
          Math.min(this.mapLimit, this.character.position.x + dirX * stepDist),
        )
        const nextZ = Math.max(
          -this.mapLimit,
          Math.min(this.mapLimit, this.character.position.z + dirZ * stepDist),
        )
        this.character.position.x = nextX
        this.character.position.z = nextZ
      }
    } else {
      animState = this.stance === 'stand' ? 'idle' : this.stance
    }

    const supportY = this.getSupportHeight(
      this.character.position.x,
      this.character.position.z,
      this.character.position.y,
    )

    if (!this.isGrounded) {
      this.velocityY += this.gravity * dt
      this.character.position.y += this.velocityY * dt
      if (this.character.position.y <= supportY) {
        this.character.position.y = supportY
        this.velocityY = 0
        this.isGrounded = true
      } else {
        animState = 'jump'
      }
    } else {
      const dropDist = this.character.position.y - supportY
      if (dropDist > this.maxSnapDown) {
        this.isGrounded = false
        this.velocityY = 0
      } else if (this.character.position.y < supportY) {
        // Instant upward clamp so feet/knees NEVER sink into soil on slopes
        this.character.position.y = supportY
      } else {
        const blend = Math.min(1, dt * 24)
        this.character.position.y += (supportY - this.character.position.y) * blend
      }
    }

    this.animation.update(dt, animState, isMoving)
  }

  private getSupportHeight(x: number, z: number, currentY: number): number {
    const terrainY = this.getHeightAt(x, z)
    const probeOriginY = Math.max(currentY, terrainY) + this.maxStepUp
    const rayLength = this.maxStepUp + 4.5

    const ray = new Ray(new Vector3(x, probeOriginY, z), new Vector3(0, -1, 0), rayLength)
    const hit = this.scene.pickWithRay(ray, (mesh) => this.isWalkableSurface(mesh))

    if (hit && hit.hit && hit.pickedPoint) {
      const normal = hit.getNormal(true)
      if (!normal || normal.y > 0.5) {
        return Math.max(terrainY, hit.pickedPoint.y)
      }
    }

    return terrainY
  }

  /** Surfaces the player can stand/walk on (excludes rocks, trees, fences, water, player). */
  private isWalkableSurface(mesh: AbstractMesh): boolean {
    if (this.playerMeshes.has(mesh)) return false
    if (!mesh.isPickable || !mesh.isEnabled() || !mesh.isVisible) return false
    const name = mesh.name.toLowerCase()
    if (
      name.includes('water') ||
      name.includes('cloud') ||
      name.includes('sky') ||
      name.includes('leaf') ||
      name.includes('leaves') ||
      name.includes('foliage') ||
      name.includes('treetrunk') ||
      name.includes('rock') ||
      name.includes('boulder') ||
      name.includes('ironchain') ||
      name.includes('ironfence') ||
      name.includes('bush') ||
      name.includes('plant')
    ) {
      return false
    }
    return true
  }

  /** Solid obstacles that block horizontal movement (includes invisible tree trunk colliders). */
  private isBlockingObstacle(mesh: AbstractMesh): boolean {
    if (this.playerMeshes.has(mesh)) return false
    if (!mesh.isPickable || !mesh.isEnabled()) return false
    const name = mesh.name.toLowerCase()
    if (name.includes('treetrunk')) return true
    if (!mesh.isVisible) return false
    if (
      name === 'terrain' ||
      name.includes('road') ||
      name.includes('runway') ||
      name.includes('water') ||
      name.includes('cloud') ||
      name.includes('sky') ||
      name.includes('leaf') ||
      name.includes('leaves') ||
      name.includes('foliage') ||
      name.includes('bush') ||
      name.includes('plant')
    ) {
      return false
    }
    return true
  }

  /** Multi-ray shoulder + knee/chest fan so player cannot clip into rocks, trees, or fences. */
  private isBlockedAhead(dirX: number, dirZ: number, checkDist: number): boolean {
    const rightX = -dirZ
    const rightZ = dirX
    const lateralOffsets = [0, -0.32, 0.32]
    const heights =
      this.stance === 'prone'
        ? [0.35]
        : this.stance === 'crouch'
          ? [0.45, 0.85]
          : [0.48, 1.1]

    for (const hOff of heights) {
      for (const lat of lateralOffsets) {
        const ox = this.character.position.x + rightX * lat
        const oy = this.character.position.y + hOff
        const oz = this.character.position.z + rightZ * lat
        const ray = new Ray(new Vector3(ox, oy, oz), new Vector3(dirX, 0, dirZ), checkDist)
        const hit = this.scene.pickWithRay(ray, (mesh) => this.isBlockingObstacle(mesh))

        if (hit && hit.hit && hit.pickedMesh) {
          const name = hit.pickedMesh.name.toLowerCase()
          // Always block rocks, tree trunks, and chain-link fences even on angled faces
          if (
            name.includes('rock') ||
            name.includes('boulder') ||
            name.includes('treetrunk') ||
            name.includes('iron') ||
            name.includes('fence') ||
            name.includes('chain')
          ) {
            return true
          }
          const normal = hit.getNormal(true)
          if (!normal || Math.abs(normal.y) <= 0.65) {
            return true
          }
        }
      }
    }

    return false
  }

  private lerpAngle(current: number, target: number, t: number): number {
    let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI
    if (diff < -Math.PI) diff += Math.PI * 2
    return current + diff * t
  }
                   }
        
