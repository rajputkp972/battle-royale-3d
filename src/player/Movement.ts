import { AbstractMesh, Node, Ray, Scene, Vector3 } from '@babylonjs/core'
import { Character } from './Character'
import { CharacterAnimation, CharacterAnimState } from './Animation'
import { MovePad } from './MovePad'
import { Camera } from './Camera'
import { Health } from './Health'
import { RIVER_WATER_Y } from '../world/water/WaterSystem'

export type PlayerStance = 'stand' | 'crouch' | 'prone'

/**
 * Heights (metres above the feet) at which wall-check rays are fired, per stance.
 * The first (lowest) ray is the "step ray": if it hits a low step, kerb or stair riser the
 * player may walk onto it (see isLowStep / findStepUpHeight). Upper rays block walls and
 * iron railings/pipes (0.70m-1.14m). There is deliberately NO head-height wall ray so a
 * window lintel never traps a player who vaulted onto the sill.
 */
const PROBE_HEIGHTS: Record<PlayerStance, readonly number[]> = {
  stand: [0.35, 0.74, 1.06],
  crouch: [0.3, 0.68, 1.02],
  prone: [0.25, 0.5],
}

/** Height of the top of the head above the feet per stance (metres). */
const STANCE_HEAD_HEIGHT: Record<PlayerStance, number> = {
  stand: 1.82,
  crouch: 1.22,
  prone: 0.68,
}

/** Safe height above feet where upward headroom checks start, per stance (metres). */
const STANCE_HEAD_START: Record<PlayerStance, number> = {
  stand: 0.92,
  crouch: 0.58,
  prone: 0.25,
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
  private currentSpeed = 0
  private lastDirX = 0
  private lastDirZ = 1
  private airborneTime = 0
  private landTimer = 0
  private groundPitch = 0
  private isGrounded = true
  private readonly health = new Health()
  /** Highest y reached during the current airborne phase (fall damage). */
  private fallPeakY: number | null = null

  private readonly gravity = -20
  private readonly jumpSpeed = 7.4
  private readonly mapLimit = 600
  /** Keeps players within the walkable island and coastal shallows (stops falling off the ocean cliff). */
  private readonly maxIslandRadius = 528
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

  // Last horizontal blocking wall normal (used for smooth tangent sliding on rotated walls/rocks)
  private lastWallNormalX = 0
  private lastWallNormalZ = 0
  private hasWallNormal = false

  // Stuck protection: last position that was free, and how long the player has been blocked
  private readonly lastSafe = new Vector3()
  private hasSafe = false
  private safeTimer = 0
  private stuckTime = 0

  // Cached per-mesh collision classification flags (invalidated automatically if name/material changes)
  private readonly meshFlags = new WeakMap<
    AbstractMesh,
    {
      name: string
      mat: unknown
      isNonSolidVeg: boolean
      isRock: boolean
      isWaterSky: boolean
      isTerrain: boolean
      isTreeCol: boolean
    }
  >()

  private readonly groundPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, true, false)
  private readonly wallPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, false, true)
  private readonly ceilingPredicate = (mesh: AbstractMesh): boolean =>
    this.isSolidMesh(mesh, false, false)
  private readonly rockPredicate = (mesh: AbstractMesh): boolean =>
    mesh.isPickable && this.getMeshFlags(mesh).isRock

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
    this.lastSafe.copyFrom(this.character.position)
    this.hasSafe = true
  }

  getStance(): PlayerStance {
    return this.stance
  }

  getCameraHeightOffset(): number {
    if (this.stance === 'prone') return 0.56
    if (this.stance === 'crouch') return 1.08
    return 1.56
  }

  update(frameDt: number): void {
    // Keep real frame delta for animation sync; clamp simulation dt so lag spikes never tunnel through walls
    const realDt = Math.max(0.001, Math.min(frameDt, 0.5))
    const dt = Math.min(realDt, 0.05)
    const input = this.movePad.pollInput()

    // Handle stance toggles (Crouch / Prone) with upward headroom guard
    if (input.crouchToggled) {
      if (this.stance === 'crouch') {
        if (this.canAdoptStance('stand')) {
          this.stance = 'stand'
          this.movePad.setStanceHighlight(this.stance)
        }
      } else if (this.canAdoptStance('crouch')) {
        this.stance = 'crouch'
        this.movePad.setStanceHighlight(this.stance)
        this.movePad.setSprint(false)
      }
    }
    if (input.proneToggled) {
      if (this.stance === 'prone') {
        if (this.canAdoptStance('stand')) {
          this.stance = 'stand'
          this.movePad.setStanceHighlight(this.stance)
        }
      } else if (this.isGrounded) {
        this.stance = 'prone'
        this.movePad.setStanceHighlight(this.stance)
        this.movePad.setSprint(false)
      }
    }

    // Pressing RUN while crouched/prone stands the player up only if headroom is clear
    if (input.sprintJustEnabled && this.stance !== 'stand') {
      if (this.canAdoptStance('stand')) {
        this.stance = 'stand'
        this.movePad.setStanceHighlight(this.stance)
      } else {
        this.movePad.setSprint(false)
      }
    }

    // Jump: prone stands up first; standing or crouched jumps immediately with zero delay
    if (input.jumpPressed && this.isGrounded) {
      this.landTimer = 0
      if (this.stance === 'prone') {
        if (this.canAdoptStance('stand')) {
          this.stance = 'stand'
          this.movePad.setStanceHighlight(this.stance)
        }
      } else if (this.canAdoptStance('stand')) {
        if (this.stance === 'crouch') {
          this.stance = 'stand'
          this.movePad.setStanceHighlight(this.stance)
        }
        this.velocityY = this.jumpSpeed
        this.isGrounded = false
        this.airborneTime = 0
      }
    }

    // Calculate world-space movement direction relative to camera
    const basis = this.camera.getHorizontalBasis()
    const moveX = basis.forwardX * input.z + basis.rightX * input.x
    const moveZ = basis.forwardZ * input.z + basis.rightZ * input.x
    const moveLen = Math.hypot(moveX, moveZ)
    const hasInput = moveLen > 0.05
    const analogMag = hasInput ? Math.min(1, Math.max(0.15, input.magnitude)) : 0

    // Analog target speed & animation state (walk -> run -> sprint)
    let targetSpeed = 0
    let targetState: CharacterAnimState = this.stance === 'stand' ? 'idle' : this.stance

    if (hasInput) {
      if (this.stance === 'prone') {
        targetSpeed = 0.85 + analogMag * 0.65 // 0.95..1.5 m/s crawl
        targetState = 'prone'
      } else if (this.stance === 'crouch') {
        targetSpeed = 1.3 + analogMag * 1.5 // 1.5..2.8 m/s crouch walk
        targetState = 'crouch'
      } else if (input.sprint) {
        targetSpeed = 8.0
        targetState = 'sprint'
      } else if (analogMag >= 0.62) {
        targetSpeed = 3.2 + ((analogMag - 0.62) / 0.38) * 2.2 // 3.2..5.4 m/s run
        targetState = 'run'
      } else {
        targetSpeed = 1.4 + (analogMag / 0.62) * 1.8 // 1.4..3.2 m/s walk
        targetState = 'walk'
      }

      // Subtle wading drag when standing/running inside the waist-deep river (bridges remain 100% speed)
      if (this.isGrounded && this.character.position.y < RIVER_WATER_Y - 0.35) {
        targetSpeed *= 0.84
      }

      this.lastDirX = moveX / moveLen
      this.lastDirZ = moveZ / moveLen

      const targetYaw = Math.atan2(this.lastDirX, this.lastDirZ)
      const turnRate = this.stance === 'prone' ? 5.5 : this.stance === 'crouch' ? 9.5 : 12.5
      this.character.rotationY = this.lerpAngle(
        this.character.rotationY,
        targetYaw,
        1 - Math.exp(-turnRate * dt),
      )
    }

    // Smooth acceleration & deceleration for natural PUBG/Free Fire inertia
    const accelRate = targetSpeed > this.currentSpeed ? (this.stance === 'prone' ? 8 : 14) : 18
    const speedBlend = 1 - Math.exp(-accelRate * dt)
    this.currentSpeed += (targetSpeed - this.currentSpeed) * speedBlend
    if (!hasInput && this.currentSpeed < 0.06) {
      this.currentSpeed = 0
    }

    const isMoving = this.currentSpeed > 0.12
    let animState: CharacterAnimState = isMoving
      ? targetState
      : this.stance === 'stand'
        ? 'idle'
        : this.stance

    if (isMoving) {
      const stepDist = this.currentSpeed * dt
      const moved = this.tryMove(this.lastDirX, this.lastDirZ, stepDist)
      this.updateStuckState(dt, moved)
      if (!moved && !hasInput) {
        this.currentSpeed = 0
      }
    } else {
      this.stuckTime = 0
    }

    // Vertical gravity & surface/terrain grounding
    const supportY = this.getSupportHeight(
      this.character.position.x,
      this.character.position.z,
      this.character.position.y,
    )

    if (!this.isGrounded) {
      this.airborneTime += dt
      animState = 'jump'
      this.velocityY += this.gravity * dt
      // Track the highest point of the jump/fall for fall damage on landing
      if (this.fallPeakY === null || this.character.position.y > this.fallPeakY) {
        this.fallPeakY = this.character.position.y
      }
      // Head bump: clamp upward rise so the head never pokes through ceilings/roofs
      let deltaY = this.velocityY * dt
      if (deltaY > 0) {
        const ceilingY = this.getCeilingHitY(deltaY)
        if (ceilingY !== null) {
          const maxFeetY = ceilingY - STANCE_HEAD_HEIGHT[this.stance] - 0.02
          deltaY = Math.max(0, Math.min(deltaY, maxFeetY - this.character.position.y))
          this.velocityY = 0
        }
      }
      this.character.position.y += deltaY
      if (this.character.position.y <= supportY && this.velocityY <= 0) {
        this.character.position.y = supportY
        this.velocityY = 0
        this.isGrounded = true
        if (this.airborneTime > 0.16 && this.stance === 'stand') {
          this.landTimer = hasInput ? 0.2 : 0.42
        }
        this.airborneTime = 0
        if (this.fallPeakY !== null) {
          const waterDepth = Math.max(0, RIVER_WATER_Y - supportY)
          const fallDistance = Math.max(0, this.fallPeakY - supportY - waterDepth * 0.65)
          if (fallDistance > 0.5) this.health.applyFallDamage(fallDistance)
          this.fallPeakY = null
        }
      }
    } else {
      const dropDist = this.character.position.y - supportY
      if (dropDist > this.maxSnapDown) {
        this.isGrounded = false
        this.airborneTime = 0
        this.velocityY = 0
        this.fallPeakY = this.character.position.y
      } else {
        if (this.fallPeakY !== null) {
          const fallDistance = this.fallPeakY - this.character.position.y
          if (fallDistance > 0.5) this.health.applyFallDamage(fallDistance)
          this.fallPeakY = null
        }
        const blend = Math.min(1, dt * (supportY > this.character.position.y ? 32 : 22))
        this.character.position.y += (supportY - this.character.position.y) * blend
      }
    }

    // Play brief landing recovery right after touchdown
    if (this.isGrounded && this.landTimer > 0) {
      this.landTimer = Math.max(0, this.landTimer - dt)
      if (this.stance === 'stand') {
        animState = 'land'
      }
    }

    // Sample terrain slope pitch when prone on terrain; level smoothly on elevated floors/bridges
    let targetGroundPitch = 0
    if (this.stance === 'prone' && this.isGrounded) {
      const p = this.character.position
      const groundHere = this.getHeightAt(p.x, p.z)
      if (Math.abs(p.y - groundHere) < 0.6) {
        const yaw = this.character.rotationY
        const fx = Math.sin(yaw)
        const fz = Math.cos(yaw)
        const sampleDist = 0.65
        const frontY = this.getHeightAt(p.x + fx * sampleDist, p.z + fz * sampleDist)
        const backY = this.getHeightAt(p.x - fx * sampleDist, p.z - fz * sampleDist)
        // Positive rotation.x tilts head downward (+Z -> -Y), so uphill (+frontY) needs negative pitch
        targetGroundPitch = Math.atan2(backY - frontY, sampleDist * 2)
        targetGroundPitch = Math.max(-0.42, Math.min(0.42, targetGroundPitch))
      }
    }
    this.groundPitch += (targetGroundPitch - this.groundPitch) * (1 - Math.exp(-10 * dt))

    this.animation.update(dt, animState, isMoving, {
      speed: this.currentSpeed,
      groundPitch: this.groundPitch,
      realDt,
    })
  }

  /** Moves forward if free; otherwise slides along the wall. Sub-steps large frames to prevent tunneling. */
  private tryMove(dirX: number, dirZ: number, stepDist: number): boolean {
    const subSteps = Math.max(1, Math.ceil(stepDist / 0.32))
    const subDist = stepDist / subSteps
    const subReach = subDist + this.reachPadding
    let anyMoved = false

    for (let s = 0; s < subSteps; s++) {
      let stepMoved = false
      this.hasWallNormal = false
      if (!this.isBlockedAhead(dirX, dirZ, subDist, subReach)) {
        this.applyStep(dirX, dirZ, subDist)
        stepMoved = true
      } else {
        // 1. Slide smoothly along the blocking wall's true tangent (crucial for rotated towers/rocks/trunks)
        if (this.hasWallNormal) {
          const nx = this.lastWallNormalX
          const nz = this.lastWallNormalZ
          const dot = dirX * nx + dirZ * nz
          if (dot < 0) {
            const tx = dirX - dot * nx
            const tz = dirZ - dot * nz
            const tLen = Math.hypot(tx, tz)
            if (tLen > 0.18) {
              const utx = tx / tLen
              const utz = tz / tLen
              const slideDist = subDist * Math.min(1, tLen)
              if (!this.isBlockedAhead(utx, utz, slideDist, slideDist + this.reachPadding)) {
                this.applyStep(utx, utz, slideDist)
                stepMoved = true
              }
            }
          }
        }
        // 2. Axis-aligned slide fallback for sharp corners
        if (!stepMoved) {
          const xFirst = Math.abs(dirX) >= Math.abs(dirZ)
          for (let pass = 0; pass < 2; pass++) {
            const useX = xFirst ? pass === 0 : pass === 1
            const comp = useX ? dirX : dirZ
            if (Math.abs(comp) < 0.25) continue
            const sx = useX ? Math.sign(comp) : 0
            const sz = useX ? 0 : Math.sign(comp)
            const axisDist = subDist * Math.abs(comp)
            if (!this.isBlockedAhead(sx, sz, axisDist, axisDist + this.reachPadding)) {
              this.applyStep(sx, sz, axisDist)
              stepMoved = true
              break
            }
          }
        }
      }
      if (!stepMoved) break
      anyMoved = true

      // Keep feet synced with stairs between sub-steps when sprinting on steep flights
      if (subSteps > 1 && this.isGrounded && s + 1 < subSteps) {
        const p = this.character.position
        const nextSupport = this.getSupportHeight(p.x, p.z, p.y)
        if (nextSupport > p.y && nextSupport - p.y <= this.maxGroundStepUp + 0.02) {
          p.y = nextSupport
        }
      }
    }
    return anyMoved
  }

  private applyStep(dirX: number, dirZ: number, stepDist: number): void {
    const p = this.character.position
    let nx = Math.max(-this.mapLimit, Math.min(this.mapLimit, p.x + dirX * stepDist))
    let nz = Math.max(-this.mapLimit, Math.min(this.mapLimit, p.z + dirZ * stepDist))
    const distSq = nx * nx + nz * nz
    if (distSq > this.maxIslandRadius * this.maxIslandRadius) {
      const scale = this.maxIslandRadius / Math.sqrt(distSq)
      nx *= scale
      nz *= scale
    }
    p.x = nx
    p.z = nz
  }

  private getSupportHeight(x: number, z: number, currentY: number): number {
    const terrainY = this.getHeightAt(x, z)
    // On the ground only small steps are climbable; mid-jump keeps the longer reach
    const reach = this.isGrounded ? this.maxGroundStepUp : this.maxStepUp
    const headNeeded = STANCE_HEAD_HEIGHT[this.stance]
    let startY = Math.max(currentY, terrainY) + reach
    const minY = Math.max(terrainY - 0.5, currentY - 4.5)

    // Skip steep edges (e.g., parapet side faces) or surfaces without standing room and look below them
    for (let attempt = 0; attempt < 5; attempt++) {
      const rayLen = startY - minY
      if (rayLen <= 0.05) break
      this.supportRay.origin.set(x, startY, z)
      this.supportRay.length = rayLen
      const hit = this.scene.pickWithRay(this.supportRay, this.groundPredicate)
      if (!hit || !hit.hit || !hit.pickedPoint) break

      const y = hit.pickedPoint.y
      if (y <= terrainY) break
      const mesh = hit.pickedMesh
      const isRock = mesh ? this.getMeshFlags(mesh).isRock : false
      const normal = hit.getNormal(true)
      if (
        normal &&
        mesh?.material?.backFaceCulling === false &&
        Vector3.Dot(this.supportRay.direction, normal) > 0
      ) {
        normal.scaleInPlace(-1)
      }
      if (!isRock && normal && normal.y <= 0.45) {
        startY = y - 0.05
        continue
      }
      if (!isRock && y > currentY + 0.05 && !this.hasHeadroom(x, y, z, headNeeded)) {
        startY = y - 0.05
        continue
      }
      return y
    }

    return terrainY
  }

  private canAdoptStance(target: PlayerStance): boolean {
    if (STANCE_HEAD_HEIGHT[target] <= STANCE_HEAD_HEIGHT[this.stance]) return true
    const p = this.character.position
    return this.hasHeadroom(
      p.x,
      p.y,
      p.z,
      STANCE_HEAD_HEIGHT[target],
      STANCE_HEAD_START[this.stance],
    )
  }

  private hasHeadroom(
    x: number,
    floorY: number,
    z: number,
    height: number,
    startOffset?: number,
  ): boolean {
    const start =
      startOffset ?? (height >= 1.5 ? STANCE_HEAD_START.stand : height >= 1.0 ? STANCE_HEAD_START.crouch : STANCE_HEAD_START.prone)
    this.ceilingRay.origin.set(x, floorY + start, z)
    this.ceilingRay.length = Math.max(0.1, height - start)
    const hit = this.scene.pickWithRay(this.ceilingRay, this.ceilingPredicate)
    return !(hit && hit.hit)
  }

  /** Height of a boulder surface above the player's knees, or null. */
  private rockTopAbove(): number | null {
    const p = this.character.position
    this.supportRay.origin.set(p.x, p.y + 8, p.z)
    this.supportRay.length = 7.2
    const hit = this.scene.pickWithRay(this.supportRay, this.rockPredicate)
    return hit && hit.hit && hit.pickedPoint ? hit.pickedPoint.y : null
  }

  private getMeshFlags(mesh: AbstractMesh): {
    name: string
    mat: unknown
    isNonSolidVeg: boolean
    isRock: boolean
    isWaterSky: boolean
    isTerrain: boolean
    isTreeCol: boolean
  } {
    const cached = this.meshFlags.get(mesh)
    if (cached && cached.name === mesh.name && cached.mat === mesh.material) {
      return cached
    }
    const lowerName = mesh.name.toLowerCase()
    const flags = {
      name: mesh.name,
      mat: mesh.material,
      isNonSolidVeg: this.computeIsNonSolidVegetation(mesh),
      isRock: lowerName.includes('rock'),
      isWaterSky:
        lowerName.includes('water') ||
        lowerName.includes('cloud') ||
        lowerName.includes('sky'),
      isTerrain: lowerName === 'terrain',
      isTreeCol: mesh.name === TREE_COLLIDER_NAME,
    }
    this.meshFlags.set(mesh, flags)
    return flags
  }

  /** True for bush, plant, flower, grass, or foliage meshes (including GLB child meshes). */
  private computeIsNonSolidVegetation(mesh: AbstractMesh): boolean {
    let node: Node | null = mesh
    while (node) {
      const n = node.name.toLowerCase()
      if (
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
        return true
      }
      node = node.parent
    }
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
      return true
    }
    return false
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
    const flags = this.getMeshFlags(mesh)
    if (!mesh.isVisible) {
      return includeTreeColliders && flags.isTreeCol
    }
    if (flags.isTerrain) return includeTerrain
    if (flags.isWaterSky) return false
    if (flags.isNonSolidVeg) return false
    return true
  }

  /**
   * Wall, railing, stairs, and headroom check.
   * - Dense horizontal rays + upward-angled railing sweeps stop thin iron railings/pipes.
   * - When grounded and blocked by stairs/steps up to 0.6m, re-tests upper walls/railings
   *   from the step-up height so house, factory, and watchtower stairs climb smoothly.
   * - Checks upward headroom ahead so the player's head never clips through ceilings/roofs.
   */
  private isBlockedAhead(dirX: number, dirZ: number, stepDist: number, reach: number): boolean {
    const pos = this.character.position
    const feetY = pos.y

    if (this.isTooSteep(dirX, dirZ)) return true

    // Mid-jump the player is above most window sills; the sill face should not count
    // as a wall then, or vaulting through a window gets stuck inside the frame.
    const allowVault = !this.isGrounded
    let targetFloorY = feetY

    if (this.hasWallOrRailingAt(feetY, dirX, dirZ, reach, allowVault, true)) {
      if (!this.isGrounded) return true
      const stepY = this.findStepUpHeight(dirX, dirZ)
      if (stepY === null) return true
      // Re-test solid upper rays & railings from the step top so walls/railings still block
      if (this.hasWallOrRailingAt(stepY, dirX, dirZ, reach, false, false)) {
        return true
      }
      targetFloorY = stepY
    }

    // Prevent walking/climbing into spaces where the head would poke through a ceiling/roof
    if (this.isGrounded) {
      const headProbeDist = Math.min(reach, stepDist + this.bodyRadius)
      if (
        !this.hasHeadroom(
          pos.x + dirX * headProbeDist,
          targetFloorY,
          pos.z + dirZ * headProbeDist,
          STANCE_HEAD_HEIGHT[this.stance],
        )
      ) {
        return true
      }
    }

    return false
  }

  private hasWallOrRailingAt(
    baseY: number,
    dirX: number,
    dirZ: number,
    reach: number,
    allowVault: boolean,
    includeStepRay: boolean,
  ): boolean {
    const pos = this.character.position
    const sideX = -dirZ * this.bodyRadius
    const sideZ = dirX * this.bodyRadius
    const heights = PROBE_HEIGHTS[this.stance]

    for (let index = 0; index < heights.length; index++) {
      if (!includeStepRay && index === 0) continue
      const y = baseY + heights[index]!
      const allowStep = (index === 0 && includeStepRay) || allowVault
      if (this.rayBlocked(pos.x, y, pos.z, dirX, dirZ, reach, allowStep)) {
        return true
      }
      if (index >= 1) {
        if (this.rayBlocked(pos.x + sideX, y, pos.z + sideZ, dirX, dirZ, reach, allowVault)) {
          return true
        }
        if (this.rayBlocked(pos.x - sideX, y, pos.z - sideZ, dirX, dirZ, reach, allowVault)) {
          return true
        }
      }
    }

    // Upward-angled sweep across the railing band catches thin iron pipes at any height
    if (!allowVault) {
      const lowH = this.stance === 'prone' ? 0.25 : 0.65
      const highH = this.stance === 'prone' ? 0.62 : 1.18
      if (this.railingSweepBlocked(pos.x, baseY, pos.z, dirX, dirZ, reach, lowH, highH)) {
        return true
      }
      if (
        this.railingSweepBlocked(
          pos.x + sideX,
          baseY,
          pos.z + sideZ,
          dirX,
          dirZ,
          reach,
          lowH,
          highH,
        )
      ) {
        return true
      }
      if (
        this.railingSweepBlocked(
          pos.x - sideX,
          baseY,
          pos.z - sideZ,
          dirX,
          dirZ,
          reach,
          lowH,
          highH,
        )
      ) {
        return true
      }
    }

    return false
  }

  /**
   * Sweeps an upward-angled ray from baseY + lowH to baseY + highH across `reach` metres.
   * Any thin horizontal iron railing/pipe in that band is hit on its side or underside.
   */
  private railingSweepBlocked(
    ox: number,
    baseY: number,
    oz: number,
    dx: number,
    dz: number,
    reach: number,
    lowH: number,
    highH: number,
  ): boolean {
    const dy = highH - lowH
    const len = Math.hypot(reach, dy)
    if (len <= 0.001) return false
    const invLen = 1 / len
    this.wallRay.origin.set(ox, baseY + lowH, oz)
    this.wallRay.direction.set((dx * reach) * invLen, dy * invLen, (dz * reach) * invLen)
    this.wallRay.length = len
    const hit = this.scene.pickWithRay(this.wallRay, this.wallPredicate)
    if (!hit || !hit.hit || !hit.pickedPoint) return false

    const normal = hit.getNormal(true)
    if (normal) {
      // Ensure normal faces against the ray (handles double-sided GLB undersides)
      if (Vector3.Dot(this.wallRay.direction, normal) > 0) {
        normal.scaleInPlace(-1)
      }
      if (normal.y >= this.walkableNormalY) return false
      this.recordWallNormal(normal)
    }
    return true
  }

  private recordWallNormal(normal: Vector3): void {
    const len = Math.hypot(normal.x, normal.z)
    if (len > 0.15) {
      this.lastWallNormalX = normal.x / len
      this.lastWallNormalZ = normal.z / len
      this.hasWallNormal = true
    }
  }

  /**
   * Probes ahead for a valid walkable stair/step tread up to maxGroundStepUp (0.6m) above feetY.
   * Rejects boulders (keeps rock collision solid) and thin railing pipes (verifies tread depth).
   */
  private findStepUpHeight(dx: number, dz: number): number | null {
    const pos = this.character.position
    const feetY = pos.y
    const probeTop = feetY + this.maxGroundStepUp + 0.04
    const probeLen = this.maxGroundStepUp + 0.08
    const offsets = [0.14, 0.26, 0.38]
    let bestY: number | null = null

    for (const off of offsets) {
      const px = pos.x + dx * off
      const pz = pos.z + dz * off
      this.stepRay.origin.set(px, probeTop, pz)
      this.stepRay.length = probeLen
      const hit = this.scene.pickWithRay(this.stepRay, this.groundPredicate)
      if (!hit || !hit.hit || !hit.pickedPoint) continue

      const isRock = hit.pickedMesh ? this.getMeshFlags(hit.pickedMesh).isRock : false
      if (isRock) continue
      const normal = hit.getNormal(true)
      if (normal && normal.y < 0.65) continue

      const y = hit.pickedPoint.y
      if (y <= feetY + 0.03 || y > feetY + this.maxGroundStepUp + 0.02) continue

      // Confirm solid tread depth (rejects thin horizontal railing pipes over open air)
      this.stepRay.origin.set(px + dx * 0.08, Math.min(probeTop + 0.35, y + 0.35), pz + dz * 0.08)
      this.stepRay.length = 0.45
      const back = this.scene.pickWithRay(this.stepRay, this.groundPredicate)
      if (!back || !back.hit || !back.pickedPoint) continue
      if (back.pickedPoint.y < y - 0.08) continue

      if (bestY === null || y > bestY) {
        bestY = y
      }
    }

    return bestY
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
    if (normal) {
      if (
        hit.pickedMesh?.material?.backFaceCulling === false &&
        Vector3.Dot(this.wallRay.direction, normal) > 0
      ) {
        normal.scaleInPlace(-1)
      }
      if (normal.y >= this.walkableNormalY) return false
    }

    // Never bypass steep boulder sides with step-up logic (keeps boulder collision solid)
    const isRock = hit.pickedMesh ? this.getMeshFlags(hit.pickedMesh).isRock : false
    if (allowLowStep && !isRock && this.isLowStep(hit.pickedPoint, dx, dz)) {
      return false
    }
    if (normal) this.recordWallNormal(normal)
    return true
  }

  /**
   * Decides whether the surface hit by the low ray is a small step (a stair riser, kerb or
   * low ledge) rather than a wall or railing. A step is at most 0.6 m above the ground right
   * in front of it and has a real walkable tread behind the face.
   */
  private isLowStep(point: Vector3, dx: number, dz: number): boolean {
    const hitY = point.y

    // Ground right in front of the face (terrain or a floor / previous stair step)
    let frontGround = this.getHeightAt(point.x - dx * 0.1, point.z - dz * 0.1)
    this.stepRay.origin.set(point.x - dx * 0.1, hitY + 0.05, point.z - dz * 0.1)
    this.stepRay.length = 1.4
    const front = this.scene.pickWithRay(this.stepRay, this.ceilingPredicate)
    if (front && front.hit && front.pickedPoint) {
      const n = front.getNormal(true)
      if (!n || n.y > 0.45) frontGround = Math.max(frontGround, front.pickedPoint.y)
    }

    if (hitY - frontGround > this.maxGroundStepUp + 0.02) return false

    // Probe down from frontGround + 0.63m (above a <=0.6m step top, but still inside tall walls)
    const probeStartY = frontGround + this.maxGroundStepUp + 0.03
    const scanOffsets = [0.06, 0.14, 0.24]
    let topY: number | null = null
    let hitOff = 0
    for (const off of scanOffsets) {
      this.stepRay.origin.set(point.x + dx * off, probeStartY, point.z + dz * off)
      this.stepRay.length = this.maxGroundStepUp + 0.12
      const top = this.scene.pickWithRay(this.stepRay, this.ceilingPredicate)
      if (!top || !top.hit || !top.pickedPoint) continue
      const tn = top.getNormal(true)
      if (tn && tn.y <= 0.65) continue
      topY = top.pickedPoint.y
      hitOff = off
      break
    }

    if (topY === null) return false
    // A down-ray starting inside a tall wall lands below the hit face — treat as blocked
    if (topY < hitY - 0.03) return false
    if (topY - frontGround > this.maxGroundStepUp + 0.02) return false

    // Confirm solid tread depth behind the edge so thin railing pipes are never climbable
    this.stepRay.origin.set(
      point.x + dx * (hitOff + 0.08),
      topY + 0.35,
      point.z + dz * (hitOff + 0.08),
    )
    this.stepRay.length = 0.45
    const back = this.scene.pickWithRay(this.stepRay, this.ceilingPredicate)
    if (!back || !back.hit || !back.pickedPoint || back.pickedPoint.y < topY - 0.08) {
      return false
    }
    return true
  }

  /** Returns the Y height of any solid ceiling/roof directly above the player within `rise` metres. */
  private getCeilingHitY(rise: number): number | null {
    const p = this.character.position
    const startOffset = STANCE_HEAD_START[this.stance]
    const headHeight = STANCE_HEAD_HEIGHT[this.stance]
    this.ceilingRay.origin.set(p.x, p.y + startOffset, p.z)
    this.ceilingRay.length = headHeight - startOffset + rise + 0.08
    const hit = this.scene.pickWithRay(this.ceilingRay, this.ceilingPredicate)
    return hit && hit.hit && hit.pickedPoint ? hit.pickedPoint.y : null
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

  dispose(): void {
    this.health.dispose()
  }
}
