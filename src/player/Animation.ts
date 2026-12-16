import {
  Quaternion,
  Scalar,
  type AnimationGroup,
  type Observer,
  type Scene,
  type TransformNode,
} from '@babylonjs/core'
import type { CharacterRig } from './Character'

/** How far the prone body is lifted above the ground (metres). */
const PRONE_GROUND_LIFT = 0.17
/** Forward pitch (radians) that lays the standing model flat for prone. */
const PRONE_PITCH = 1.49
/** Vertical visualRoot offset during crouch-walk so feet stay planted when blending walk. */
const CROUCH_WALK_Y_OFFSET = -0.18
/** Total airtime of a jump in seconds: 2 * jumpSpeed / gravity (7.4 and 20 in Movement.ts). */
const JUMP_AIR_TIME = 0.74
/** Seconds of the Mixamo jump clip skipped at takeoff (its ground wind-up crouch). */
const JUMP_SKIP_SECONDS = 0.3

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'crouch'
  | 'prone'

/**
 * Animation controller for all 7 locomotion states.
 * Drives the merged Mixamo GLB AnimationGroups (idle, walk, run, jump, crouch)
 * with crouch-walk leg blending, flat prone crawling, and instant jump takeoff.
 */
export class CharacterAnimation {
  private readonly rig: CharacterRig
  private readonly scene: Scene
  private cycle = 0
  private crawlCycle = 0
  private proneBlend = 0
  private currentState: CharacterAnimState = 'idle'
  private isCurrentlyMoving = false
  private activeClipKey = ''
  private readonly clipWeights = new Map<string, number>()
  private readonly targetWeights = new Map<string, number>()
  private jumpRatio = 1.25
  private afterAnimObserver: Observer<Scene> | null = null

  // Pre-allocated scratch quaternions for zero-GC prone bone posing
  private readonly qTarget = new Quaternion()

  constructor(rig: CharacterRig) {
    this.rig = rig
    this.scene = rig.root.getScene()
    this.afterAnimObserver = this.scene.onAfterAnimationsObservable.add(() => {
      this.applyPronePoseOverlay()
    })
  }

  getState(): CharacterAnimState {
    return this.currentState
  }

  update(dt: number, state: CharacterAnimState, isMoving: boolean): void {
    const prevState = this.currentState
    this.currentState = state
    this.isCurrentlyMoving = isMoving

    if (state === 'prone') {
      this.proneBlend = Math.min(1, this.proneBlend + dt * 10)
      if (isMoving) {
        this.crawlCycle += dt * 6.0
      }
    } else {
      this.proneBlend = Math.max(0, this.proneBlend - dt * 12)
    }

    const glbAnims = this.rig.glbAnimations
    if (glbAnims && glbAnims.size > 0) {
      this.updateGlbAnimations(dt, state, prevState, isMoving)
      return
    }

    this.updateProceduralFallback(dt, state, isMoving)
  }

  private updateGlbAnimations(
    dt: number,
    state: CharacterAnimState,
    prevState: CharacterAnimState,
    isMoving: boolean,
  ): void {
    const glbAnims = this.rig.glbAnimations
    if (!glbAnims) return

    let clipKey = 'idle'
    let loop = true
    let speedRatio = 1.0

    switch (state) {
      case 'idle':
        clipKey = 'idle'
        loop = true
        speedRatio = 1.0
        break
      case 'walk':
        clipKey = 'walk'
        loop = true
        speedRatio = 1.0
        break
      case 'run':
        clipKey = 'run'
        loop = true
        speedRatio = 1.0
        break
      case 'sprint':
        clipKey = 'run'
        loop = true
        speedRatio = 1.32
        break
      case 'jump':
        clipKey = 'jump'
        loop = false
        speedRatio = this.jumpRatio
        break
      case 'crouch':
        clipKey = 'crouch'
        loop = true
        speedRatio = isMoving ? 1.0 : 0.85
        break
      case 'prone':
        clipKey = 'idle'
        loop = true
        speedRatio = isMoving ? 0.5 : 0.35
        break
    }

    if (!glbAnims.has(clipKey)) {
      clipKey = glbAnims.keys().next().value ?? ''
    }

    const firstActivation = this.clipWeights.size === 0
    const enteringJump = state === 'jump' && prevState !== 'jump'
    const crouchWalkBlend = state === 'crouch' && isMoving && glbAnims.has('walk')

    // Build target weights map (supports crouch + walk blend for genuine crouched leg movement)
    this.targetWeights.clear()
    if (crouchWalkBlend) {
      this.targetWeights.set('crouch', 0.48)
      this.targetWeights.set('walk', 0.52)
    } else if (clipKey) {
      this.targetWeights.set(clipKey, 1)
    }

    const targetGroup = glbAnims.get(clipKey)
    if (targetGroup) {
      let startFrame = targetGroup.from

      if (enteringJump) {
        const fps = this.getClipFps(targetGroup)
        const clipSeconds = (targetGroup.to - targetGroup.from) / fps
        const skipSeconds =
          clipSeconds > 0.9 ? Math.min(JUMP_SKIP_SECONDS, clipSeconds * 0.3) : 0
        startFrame = targetGroup.from + skipSeconds * fps
        const usableSeconds = (targetGroup.to - startFrame) / fps
        this.jumpRatio = Scalar.Clamp(usableSeconds / JUMP_AIR_TIME, 0.8, 2.2)
        speedRatio = this.jumpRatio
      }

      targetGroup.speedRatio = speedRatio
      if (!targetGroup.isPlaying || enteringJump) {
        if (enteringJump) {
          targetGroup.reset()
        }
        targetGroup.start(loop, speedRatio, startFrame, targetGroup.to, false)
      }
      this.activeClipKey = clipKey
    }

    // Ensure secondary blended walk clip stays playing during crouch-walk
    if (crouchWalkBlend) {
      const walkGroup = glbAnims.get('walk')
      if (walkGroup) {
        walkGroup.speedRatio = 1.15
        if (!walkGroup.isPlaying) {
          walkGroup.start(true, 1.15, walkGroup.from, walkGroup.to, false)
        }
      }
    }

    // Snap immediately on jump takeoff; smooth cross-fade on ground transitions
    const weightBlend = firstActivation || enteringJump ? 1 : Math.min(1, dt * 15)
    for (const [key, group] of glbAnims.entries()) {
      const targetWeight = this.targetWeights.get(key) ?? 0
      const fallbackPrev =
        firstActivation && (key === this.activeClipKey || targetWeight > 0) ? targetWeight : 0
      const prevWeight = this.clipWeights.get(key) ?? fallbackPrev
      const nextWeight = Scalar.Lerp(prevWeight, targetWeight, weightBlend)
      this.clipWeights.set(key, nextWeight)

      group.weight = nextWeight
      group.setWeightForAllAnimatables(nextWeight)

      if (targetWeight === 0 && nextWeight < 0.01 && group.isPlaying) {
        group.stop()
      }
    }

    // Visual stance alignment for flat prone & crouch-walk
    const visual = this.rig.visualRoot
    if (visual) {
      const posBlend = Math.min(1, dt * 14)
      let targetY = 0
      let targetPitch = 0
      let targetRoll = 0

      if (state === 'prone') {
        targetY = PRONE_GROUND_LIFT
        targetPitch = PRONE_PITCH
      } else if (state === 'crouch' && isMoving) {
        this.cycle += dt * 7.2
        targetY = (crouchWalkBlend ? CROUCH_WALK_Y_OFFSET : 0) + Math.abs(Math.sin(this.cycle)) * 0.025
        targetPitch = 0.1
        targetRoll = Math.cos(this.cycle) * 0.025
      }

      visual.position.y = Scalar.Lerp(visual.position.y, targetY, posBlend)
      visual.rotation.x = Scalar.Lerp(visual.rotation.x, targetPitch, posBlend)
      visual.rotation.z = Scalar.Lerp(visual.rotation.z, targetRoll, posBlend)
    }
  }

  /**
   * Keeps Mixamo legs flat & straight on the ground (never bent into the dirt or lifted
   * in the air), extends toes backward, lifts the head to look forward, and drives flat
   * army-crawl arm motion while prone.
   */
  private applyPronePoseOverlay(): void {
    if (this.proneBlend <= 0.01) return
    const bones = this.rig.glbBones
    if (!bones) return

    const w = this.proneBlend
    const crawl = this.isCurrentlyMoving ? Math.sin(this.crawlCycle) : 0
    const crawlAlt = this.isCurrentlyMoving ? Math.cos(this.crawlCycle) : 0

    // Align hips cleanly forward with a subtle horizontal crawl sway (no vertical bounce)
    this.blendBoneEuler(bones.hips, -Math.PI * 0.5, crawl * 0.06, 0, w)

    // Keep thighs straight and slightly splayed on the ground (180 deg Z flips leg downward in Mixamo)
    this.blendBoneEuler(bones.leftUpLeg, 0.02, 0, Math.PI - 0.07 + crawl * 0.05, w)
    this.blendBoneEuler(bones.rightUpLeg, 0.02, 0, Math.PI + 0.07 - crawl * 0.05, w)

    // Straight knees so neither shin/knee lifts into the air nor pushes below ground
    this.blendBoneEuler(bones.leftLeg, -0.05, 0, 0, w)
    this.blendBoneEuler(bones.rightLeg, -0.05, 0, 0, w)

    // Extend ankles backward so boots/toes trail flat along the ground (never digging into dirt)
    this.blendBoneEuler(bones.leftFoot, -0.15, 0, 0, w)
    this.blendBoneEuler(bones.rightFoot, -0.15, 0, 0, w)

    // Tilt chest/neck/head up so soldier looks forward while lying flat
    this.blendBoneEuler(bones.spine2, -0.18, 0, 0, w)
    this.blendBoneEuler(bones.neck, -0.45, 0, 0, w)
    this.blendBoneEuler(bones.head, -0.35, 0, 0, w)

    // Alternating flat army-crawl arms reaching forward beside the head
    this.blendBoneEuler(bones.leftArm, -1.0 + crawl * 0.28, crawlAlt * 0.14, 0, w)
    this.blendBoneEuler(bones.rightArm, -1.0 - crawl * 0.28, -crawlAlt * 0.14, 0, w)
    this.blendBoneEuler(bones.leftForeArm, -0.8 + crawlAlt * 0.18, 0, -0.4, w)
    this.blendBoneEuler(bones.rightForeArm, -0.8 - crawlAlt * 0.18, 0, 0.4, w)
  }

  private blendBoneEuler(
    node: TransformNode | undefined,
    rx: number,
    ry: number,
    rz: number,
    weight: number,
  ): void {
    if (!node) return
    Quaternion.RotationYawPitchRollToRef(ry, rx, rz, this.qTarget)
    if (!node.rotationQuaternion) {
      node.rotationQuaternion = this.qTarget.clone()
      return
    }
    Quaternion.SlerpToRef(node.rotationQuaternion, this.qTarget, weight, node.rotationQuaternion)
  }

  /** Frames-per-second of an animation group (glTF clips are usually 60). */
  private getClipFps(group: AnimationGroup): number {
    const fps = group.targetedAnimations[0]?.animation.framePerSecond
    return fps && fps > 0 ? fps : 60
  }

  dispose(): void {
    if (this.afterAnimObserver) {
      this.scene.onAfterAnimationsObservable.remove(this.afterAnimObserver)
      this.afterAnimObserver = null
    }
  }

  private updateProceduralFallback(
    dt: number,
    state: CharacterAnimState,
    isMoving: boolean,
  ): void {
    const blend = Math.min(1, dt * 12)

    let targetPelvisY = 0.95
    let targetPelvisPitch = 0
    let targetTorsoPitch = 0
    let targetHeadPitch = 0
    let leftLegX = 0
    let rightLegX = 0
    let leftArmX = 0
    let rightArmX = 0

    switch (state) {
      case 'idle': {
        this.cycle += dt * 2.2
        targetPelvisY = 0.95 + Math.sin(this.cycle) * 0.015
        leftArmX = Math.sin(this.cycle) * 0.04
        rightArmX = -Math.sin(this.cycle) * 0.04
        break
      }

      case 'walk': {
        this.cycle += dt * 7.0
        const swing = Math.sin(this.cycle)
        targetPelvisY = 0.95 + Math.abs(Math.cos(this.cycle)) * 0.03
        targetTorsoPitch = 0.06
        leftLegX = swing * 0.55
        rightLegX = -swing * 0.55
        leftArmX = -swing * 0.42
        rightArmX = swing * 0.42
        break
      }

      case 'run': {
        this.cycle += dt * 10.5
        const swing = Math.sin(this.cycle)
        targetPelvisY = 0.93 + Math.abs(Math.cos(this.cycle)) * 0.055
        targetTorsoPitch = 0.14
        leftLegX = swing * 0.85
        rightLegX = -swing * 0.85
        leftArmX = -swing * 0.72
        rightArmX = swing * 0.72
        break
      }

      case 'sprint': {
        this.cycle += dt * 14.0
        const swing = Math.sin(this.cycle)
        targetPelvisY = 0.90 + Math.abs(Math.cos(this.cycle)) * 0.075
        targetTorsoPitch = 0.24
        leftLegX = swing * 1.1
        rightLegX = -swing * 1.1
        leftArmX = -swing * 0.95
        rightArmX = swing * 0.95
        break
      }

      case 'jump': {
        targetPelvisY = 1.02
        targetTorsoPitch = 0.10
        leftLegX = -0.35
        rightLegX = 0.25
        leftArmX = -0.55
        rightArmX = -0.45
        break
      }

      case 'crouch': {
        targetPelvisY = 0.64
        targetTorsoPitch = 0.28
        targetHeadPitch = -0.20
        if (isMoving) {
          this.cycle += dt * 6.5
          const swing = Math.sin(this.cycle)
          leftLegX = -0.35 + swing * 0.42
          rightLegX = -0.35 - swing * 0.42
          leftArmX = -0.25 - swing * 0.30
          rightArmX = -0.25 + swing * 0.30
        } else {
          leftLegX = -0.35
          rightLegX = -0.35
          leftArmX = -0.20
          rightArmX = -0.20
        }
        break
      }

      case 'prone': {
        targetPelvisY = 0.20
        targetPelvisPitch = 1.48
        targetTorsoPitch = 0
        targetHeadPitch = -1.15
        // Straight legs always: crawling drags them, never kicks one up
        leftLegX = 0
        rightLegX = 0
        if (isMoving) {
          this.cycle += dt * 5.0
          const crawl = Math.sin(this.cycle)
          leftArmX = -2.3 + crawl * 0.45
          rightArmX = -2.3 - crawl * 0.45
        } else {
          leftArmX = -2.4
          rightArmX = -2.4
        }
        break
      }
    }

    this.rig.pelvis.position.y = Scalar.Lerp(this.rig.pelvis.position.y, targetPelvisY, blend)
    this.rig.pelvis.rotation.x = Scalar.Lerp(this.rig.pelvis.rotation.x, targetPelvisPitch, blend)
    this.rig.torso.rotation.x = Scalar.Lerp(this.rig.torso.rotation.x, targetTorsoPitch, blend)
    this.rig.head.rotation.x = Scalar.Lerp(this.rig.head.rotation.x, targetHeadPitch, blend)

    this.rig.leftLegPivot.rotation.x = Scalar.Lerp(this.rig.leftLegPivot.rotation.x, leftLegX, blend)
    this.rig.rightLegPivot.rotation.x = Scalar.Lerp(this.rig.rightLegPivot.rotation.x, rightLegX, blend)
    this.rig.leftArmPivot.rotation.x = Scalar.Lerp(this.rig.leftArmPivot.rotation.x, leftArmX, blend)
    this.rig.rightArmPivot.rotation.x = Scalar.Lerp(this.rig.rightArmPivot.rotation.x, rightArmX, blend)
  }
}
