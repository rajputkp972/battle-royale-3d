import { Scalar, type AnimationGroup } from '@babylonjs/core'
import type { CharacterRig } from './Character'

export type CharacterAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'sprint'
  | 'jump'
  | 'land'
  | 'crouch'
  | 'prone'

export interface AnimUpdateOptions {
  /** Actual horizontal speed moved in simulation space (m/s). */
  speed?: number
  /** Terrain slope angle along character facing direction (radians, + = uphill). */
  groundPitch?: number
  /** Unclamped engine frame delta (s) used to keep clip speed locked to movement on low FPS. */
  realDt?: number
}

/** Natural ground speeds (m/s) that each locomotion clip is authored for (prevents foot sliding). */
const CLIP_REF_SPEED: Record<string, number> = {
  walk: 2.0,
  run: 4.8,
  sprint: 7.4,
  crouch_walk: 2.0,
  prone_crawl: 1.25,
}

type StanceGroup = 'stand' | 'crouch' | 'prone'

function stanceOf(state: CharacterAnimState): StanceGroup {
  if (state === 'crouch') return 'crouch'
  if (state === 'prone') return 'prone'
  return 'stand'
}

/**
 * Full skeletal animation controller driving all 17 clips inside player.glb:
 * - Locomotion loops: idle, walk, run, sprint, crouch_idle, crouch_walk, prone_idle, prone_crawl
 * - Jump sequence: jump_start -> jump_air -> jump_land
 * - Smooth stance transitions: stand_to_crouch, crouch_to_stand, crouch_to_prone,
 *   prone_to_crouch, stand_to_prone, prone_to_stand
 *
 * Prone clips are hip-centered directly over root.position (no feet-pivot displacement),
 * and playback speed scales against clamped simulation dt vs real frame dt so feet stay
 * planted cleanly even at 7–13 FPS on budget Android hardware.
 */
export class CharacterAnimation {
  private readonly rig: CharacterRig
  private cycle = 0
  private currentState: CharacterAnimState = 'idle'
  private currentStance: StanceGroup = 'stand'
  private activeClipKey = ''

  /** Active one-shot clip (stance transition, jump_start, or jump_land). */
  private oneShotKey: string | null = null
  private oneShotElapsed = 0
  private oneShotDuration = 0
  private oneShotSpeed = 1.0

  private readonly clipWeights = new Map<string, number>()

  constructor(rig: CharacterRig) {
    this.rig = rig
  }

  getState(): CharacterAnimState {
    return this.currentState
  }

  update(
    dt: number,
    state: CharacterAnimState,
    isMoving: boolean,
    opts?: AnimUpdateOptions,
  ): void {
    const prevState = this.currentState
    const prevStance = this.currentStance
    const nextStance = stanceOf(state)
    this.currentState = state
    this.currentStance = nextStance

    const rawDt = Math.max(0.001, Math.min(0.5, opts?.realDt ?? dt))
    const speed = opts?.speed ?? 0
    const groundPitch = opts?.groundPitch ?? 0

    const glbAnims = this.rig.glbAnimations
    if (glbAnims && glbAnims.size > 0) {
      this.updateGlbAnimations(dt, rawDt, state, prevState, nextStance, prevStance, isMoving, speed, groundPitch)
      return
    }

    this.updateProceduralFallback(dt, state, isMoving)
  }

  private getClipDuration(group: AnimationGroup): number {
    const fps = group.targetedAnimations[0]?.animation.framePerSecond
    const effFps = fps && fps > 0 ? fps : 1
    const rawSpan = group.to - group.from
    // Babylon glTF loader normally maps time-in-seconds directly to frames (fps = 1).
    const dur = rawSpan / effFps
    return dur > 0.05 ? dur : 0.4
  }

  private playOneShot(
    glbAnims: Map<string, AnimationGroup>,
    key: string,
    speedRatio = 1.0,
    maxDuration?: number,
  ): boolean {
    const group = glbAnims.get(key)
    if (!group) return false
    const naturalDur = this.getClipDuration(group) / Math.max(0.25, speedRatio)
    this.oneShotKey = key
    this.oneShotElapsed = 0
    this.oneShotDuration = maxDuration ? Math.min(naturalDur, maxDuration) : naturalDur
    this.oneShotSpeed = speedRatio
    group.reset()
    group.start(false, speedRatio, group.from, group.to, false)
    return true
  }

  private resolveLoopKey(
    glbAnims: Map<string, AnimationGroup>,
    state: CharacterAnimState,
    isMoving: boolean,
  ): string {
    const pick = (...candidates: string[]): string => {
      for (const k of candidates) {
        if (glbAnims.has(k)) return k
      }
      return glbAnims.keys().next().value ?? ''
    }

    switch (state) {
      case 'idle':
      case 'land':
        return pick('idle')
      case 'walk':
        return pick('walk', 'run', 'idle')
      case 'run':
        return pick('run', 'walk', 'idle')
      case 'sprint':
        return pick('sprint', 'run', 'walk', 'idle')
      case 'jump':
        return pick('jump_air', 'jump', 'idle')
      case 'crouch':
        return isMoving
          ? pick('crouch_walk', 'crouch_idle', 'crouch', 'walk', 'idle')
          : pick('crouch_idle', 'crouch', 'idle')
      case 'prone':
        return isMoving
          ? pick('prone_crawl', 'prone_idle', 'idle')
          : pick('prone_idle', 'idle')
    }
  }

  private updateGlbAnimations(
    simDt: number,
    rawDt: number,
    state: CharacterAnimState,
    prevState: CharacterAnimState,
    nextStance: StanceGroup,
    prevStance: StanceGroup,
    isMoving: boolean,
    speed: number,
    groundPitch: number,
  ): void {
    const glbAnims = this.rig.glbAnimations
    if (!glbAnims) return

    // Lock Babylon's unclamped wall-clock animation advancement to Movement.ts's clamped simDt
    // so feet never outrun ground travel when the device runs below 20 FPS.
    const fpsSync = Scalar.Clamp(simDt / rawDt, 0.2, 1.2)
    const enteringJump = state === 'jump' && prevState !== 'jump'
    const enteringLand = state === 'land' && prevState !== 'land'

    // 1. Trigger appropriate one-shot clips on state/stance transitions
    if (enteringJump) {
      this.oneShotKey = null
      this.playOneShot(glbAnims, 'jump_start', 1.15, 0.36)
    } else if (enteringLand) {
      this.oneShotKey = null
      const landMax = isMoving ? 0.28 : 0.56
      this.playOneShot(glbAnims, 'jump_land', isMoving ? 1.35 : 1.05, landMax)
    } else if (state !== 'jump' && state !== 'land' && nextStance !== prevStance) {
      const transKey = `${prevStance}_to_${nextStance}`
      // Stand->Crouch / Crouch->Stand / Stand->Prone / Prone->Stand / Crouch->Prone / Prone->Crouch
      this.playOneShot(glbAnims, transKey, 1.05)
    }

    // Advance active one-shot timer (in simulation seconds to stay synced with movement)
    if (this.oneShotKey) {
      this.oneShotElapsed += simDt
      const isStanceTrans =
        this.oneShotKey.includes('_to_') && this.oneShotKey !== 'jump_start'
      // Allow moving to blend slightly earlier out of landing recovery for snappy PUBG feel
      if (this.oneShotKey === 'jump_land' && isMoving && this.oneShotElapsed > 0.16) {
        this.oneShotKey = null
      } else if (isStanceTrans && state === 'jump') {
        this.oneShotKey = null
      } else if (this.oneShotElapsed >= this.oneShotDuration) {
        this.oneShotKey = null
      }
    }

    // 2. Determine target clip to drive full weight
    const loopKey = this.resolveLoopKey(glbAnims, state, isMoving)
    const desiredKey = this.oneShotKey ?? loopKey

    // Compute exact speedRatio synced to real horizontal movement speed
    let targetSpeedRatio = 1.0
    if (this.oneShotKey) {
      targetSpeedRatio = this.oneShotSpeed * fpsSync
    } else if (desiredKey in CLIP_REF_SPEED) {
      const ref = CLIP_REF_SPEED[desiredKey] ?? 2.0
      const ratio = speed > 0.05 ? Scalar.Clamp(speed / ref, 0.55, 1.65) : 1.0
      targetSpeedRatio = ratio * fpsSync
    } else if (desiredKey === 'jump_air' || desiredKey === 'idle' || desiredKey === 'crouch_idle' || desiredKey === 'prone_idle') {
      targetSpeedRatio = fpsSync
    }

    const desiredGroup = glbAnims.get(desiredKey)
    if (desiredGroup) {
      desiredGroup.speedRatio = targetSpeedRatio
      if (!desiredGroup.isPlaying) {
        const isLoop = desiredKey !== this.oneShotKey
        desiredGroup.start(isLoop, targetSpeedRatio, desiredGroup.from, desiredGroup.to, false)
      }
      this.activeClipKey = desiredKey
    }

    // 3. Smooth frame-rate-independent exponential cross-fade
    const firstActivation = this.clipWeights.size === 0
    const fadeRate = enteringJump
      ? 26
      : this.oneShotKey === 'jump_land'
        ? 18
        : this.oneShotKey
          ? 14
          : 10
    const blend = firstActivation ? 1 : Math.min(0.85, 1 - Math.exp(-fadeRate * simDt))

    for (const [key, group] of glbAnims.entries()) {
      const targetWeight = key === desiredKey ? 1 : 0
      const fallbackPrev = firstActivation && key === this.activeClipKey ? 1 : 0
      const prevWeight = this.clipWeights.get(key) ?? fallbackPrev
      const nextWeight = Scalar.Lerp(prevWeight, targetWeight, blend)
      const weightChanged =
        firstActivation ||
        Math.abs(nextWeight - prevWeight) > 0.0001 ||
        (targetWeight === 1 && group.weight !== 1)

      if (weightChanged) {
        this.clipWeights.set(key, nextWeight)
        group.weight = nextWeight
        group.setWeightForAllAnimatables(nextWeight)
      }

      if (targetWeight === 0 && nextWeight < 0.015 && group.isPlaying) {
        group.stop()
        if (nextWeight !== 0) {
          this.clipWeights.set(key, 0)
          group.weight = 0
          group.setWeightForAllAnimatables(0)
        }
      }
    }

    // 4. Visual root alignment: strictly keep Y = 0 and Z-roll = 0;
    //    only gently match terrain slope pitch while prone (body is hip-centered in player.glb!).
    const visual = this.rig.visualRoot
    if (visual) {
      const targetPitch = state === 'prone' ? Scalar.Clamp(groundPitch, -0.42, 0.42) : 0
      const alignBlend = 1 - Math.exp(-10 * simDt)
      visual.position.y = Scalar.Lerp(visual.position.y, 0, alignBlend)
      visual.rotation.x = Scalar.Lerp(visual.rotation.x, targetPitch, alignBlend)
      visual.rotation.z = Scalar.Lerp(visual.rotation.z, 0, alignBlend)
    }
  }

  dispose(): void {
    // No persistent observers to detach
  }

  /** Lightweight fallback pose animation used briefly before player.glb finishes loading. */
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
      case 'idle':
      case 'land':
        this.cycle += dt * 2.2
        targetPelvisY = (state === 'land' ? 0.80 : 0.95) + Math.sin(this.cycle) * 0.015
        leftArmX = Math.sin(this.cycle) * 0.04
        rightArmX = -Math.sin(this.cycle) * 0.04
        break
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
      case 'jump':
        targetPelvisY = 1.02
        targetTorsoPitch = 0.10
        leftLegX = -0.35
        rightLegX = 0.25
        leftArmX = -0.55
        rightArmX = -0.45
        break
      case 'crouch':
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
      case 'prone':
        targetPelvisY = 0.20
        targetPelvisPitch = 1.48
        targetTorsoPitch = 0
        targetHeadPitch = -1.15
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
