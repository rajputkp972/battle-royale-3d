import { Scalar, type AnimationGroup } from '@babylonjs/core'
import type { CharacterRig } from './Character'

/** Old-model fallback only (used when player.glb has no crawl clip). */
const PRONE_GROUND_LIFT = 0.06
const PRONE_PITCH = 1.44
/** Small lift so the flat crawl pose never sinks into the ground. */
const FLAT_PRONE_LIFT = 0.02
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
 * Drives the merged Mixamo GLB AnimationGroups (idle, walk, run, jump, crouch,
 * crouchwalk, crawl, proneidle). The last three are real leg/arm animations:
 * crouched walking, belly crawling and a still prone pose.
 */
export class CharacterAnimation {
  private readonly rig: CharacterRig
  private cycle = 0
  private currentState: CharacterAnimState = 'idle'
  private activeClipKey = ''
  private readonly clipWeights = new Map<string, number>()
  private jumpRatio = 1.25
  /** True once the jump clip was started for the current airborne phase. */
  private jumpStarted = false
  /** Seconds left of the slower fade used right after landing. */
  private landFade = 0

  constructor(rig: CharacterRig) {
    this.rig = rig
  }

  getState(): CharacterAnimState {
    return this.currentState
  }

  /** Called when the world is torn down. */
  dispose(): void {
    this.clipWeights.clear()
  }

  update(dt: number, state: CharacterAnimState, isMoving: boolean): void {
    const prevState = this.currentState
    this.currentState = state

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
        break
      case 'walk':
        clipKey = 'walk'
        break
      case 'run':
        clipKey = 'run'
        break
      case 'sprint':
        clipKey = 'run'
        speedRatio = 1.32
        break
      case 'jump':
        // Clean airborne clip (no ground wind-up, arms tucked); old clip if missing
        clipKey = glbAnims.has('jumpair') ? 'jumpair' : 'jump'
        loop = false
        speedRatio = this.jumpRatio
        break
      case 'crouch':
        if (isMoving && glbAnims.has('crouchwalk')) {
          // Real crouched walking: legs step, feet lift. 1.4 matches 2.6 m/s ground speed.
          clipKey = 'crouchwalk'
          speedRatio = 1.4
        } else if (!isMoving && glbAnims.has('crouchidle')) {
          // Still crouch with the arms tucked close to the chest
          clipKey = 'crouchidle'
          speedRatio = 1.0
        } else {
          clipKey = 'crouch'
          speedRatio = isMoving ? 1.25 : 0.8
        }
        break
      case 'prone':
        if (glbAnims.has('crawl')) {
          clipKey = isMoving || !glbAnims.has('proneidle') ? 'crawl' : 'proneidle'
          speedRatio = 1.0
        } else {
          // Old model without crawl clip: straight-legged idle base, pitched flat
          clipKey = 'idle'
          speedRatio = isMoving ? 0.55 : 0.35
        }
        break
    }

    if (!glbAnims.has(clipKey)) {
      clipKey = glbAnims.keys().next().value ?? ''
    }

    const firstActivation = this.clipWeights.size === 0
    const enteringJump = state === 'jump' && prevState !== 'jump'
    if (state !== 'jump') this.jumpStarted = false
    if (prevState === 'jump' && state !== 'jump') this.landFade = 0.3
    else if (this.landFade > 0) this.landFade -= dt
    const targetGroup = glbAnims.get(clipKey)

    if (targetGroup) {
      let startFrame = targetGroup.from

      if (enteringJump) {
        // Skip the ground wind-up of the clip and stretch the rest to fit the real airtime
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
      // A finished jump clip holds its last pose until landing (no restart loop)
      const holdJumpEnd = state === 'jump' && this.jumpStarted && !enteringJump
      if ((!targetGroup.isPlaying && !holdJumpEnd) || enteringJump) {
        if (enteringJump) {
          targetGroup.reset()
        }
        targetGroup.start(loop, speedRatio, startFrame, targetGroup.to, false)
        if (state === 'jump') this.jumpStarted = true
      }
      this.activeClipKey = clipKey
    }

    // Snap immediately on jump takeoff; smooth cross-fade on ground transitions
    // Snap at takeoff, soft fade (not a snap) when landing
    const weightBlend =
      firstActivation || enteringJump ? 1 : Math.min(1, dt * (this.landFade > 0 ? 8 : 15))
    for (const [key, group] of glbAnims.entries()) {
      const targetWeight = key === this.activeClipKey ? 1 : 0
      const prevWeight = this.clipWeights.get(key) ?? (firstActivation && targetWeight === 1 ? 1 : 0)
      const nextWeight = Scalar.Lerp(prevWeight, targetWeight, weightBlend)
      this.clipWeights.set(key, nextWeight)

      group.weight = nextWeight
      group.setWeightForAllAnimatables(nextWeight)

      if (targetWeight === 0 && nextWeight < 0.01 && group.isPlaying) {
        group.stop()
      }
    }

    // Visual stance alignment
    const visual = this.rig.visualRoot
    if (visual) {
      const posBlend = Math.min(1, dt * 14)
      const flatClip = clipKey === 'crawl' || clipKey === 'proneidle'
      const walkClip = clipKey === 'crouchwalk'
      let targetY = 0
      let targetPitch = 0
      let targetRoll = 0

      if (state === 'prone') {
        if (flatClip) {
          // The clip already lies flat on the ground: no pitch, only a tiny safety lift.
          targetY = FLAT_PRONE_LIFT
        } else {
          targetY = PRONE_GROUND_LIFT
          targetPitch = PRONE_PITCH
        }
      } else if (state === 'crouch' && isMoving && !walkClip) {
        this.cycle += dt * 7.5
        targetY = Math.abs(Math.sin(this.cycle)) * 0.04
        targetRoll = Math.cos(this.cycle) * 0.035
      }

      visual.position.y = Scalar.Lerp(visual.position.y, targetY, posBlend)
      visual.rotation.x = Scalar.Lerp(visual.rotation.x, targetPitch, posBlend)
      visual.rotation.z = Scalar.Lerp(visual.rotation.z, targetRoll, posBlend)
    }
  }

  /** Frames-per-second of an animation group (glTF clips are usually 60). */
  private getClipFps(group: AnimationGroup): number {
    const fps = group.targetedAnimations[0]?.animation.framePerSecond
    return fps && fps > 0 ? fps : 60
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
        targetPelvisY = 0.9 + Math.abs(Math.cos(this.cycle)) * 0.075
        targetTorsoPitch = 0.24
        leftLegX = swing * 1.1
        rightLegX = -swing * 1.1
        leftArmX = -swing * 0.95
        rightArmX = swing * 0.95
        break
      }

      case 'jump': {
        targetPelvisY = 1.02
        targetTorsoPitch = 0.1
        leftLegX = -0.35
        rightLegX = 0.25
        leftArmX = -0.55
        rightArmX = -0.45
        break
      }

      case 'crouch': {
        targetPelvisY = 0.64
        targetTorsoPitch = 0.28
        targetHeadPitch = -0.2
        if (isMoving) {
          this.cycle += dt * 6.5
          const swing = Math.sin(this.cycle)
          leftLegX = -0.35 + swing * 0.42
          rightLegX = -0.35 - swing * 0.42
          leftArmX = -0.25 - swing * 0.3
          rightArmX = -0.25 + swing * 0.3
        } else {
          leftLegX = -0.35
          rightLegX = -0.35
          leftArmX = -0.2
          rightArmX = -0.2
        }
        break
      }

      case 'prone': {
        targetPelvisY = 0.2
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
