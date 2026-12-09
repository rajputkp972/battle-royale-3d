import { Scalar } from '@babylonjs/core'
import type { CharacterRig } from './Character'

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
 * with smooth weight cross-fading, and falls back to procedural motion while loading.
 */
export class CharacterAnimation {
  private readonly rig: CharacterRig
  private cycle = 0
  private currentState: CharacterAnimState = 'idle'
  private activeClipKey = ''

  constructor(rig: CharacterRig) {
    this.rig = rig
  }

  getState(): CharacterAnimState {
    return this.currentState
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

    // Map all 7 game states to the 5 merged Mixamo clips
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
        speedRatio = 1.15
        break
      case 'crouch':
        clipKey = 'crouch'
        loop = true
        speedRatio = isMoving ? 1.25 : 0.75
        break
      case 'prone':
        clipKey = 'crouch'
        loop = true
        speedRatio = isMoving ? 1.1 : 0.0
        break
    }

    // Fallback to 'idle' if a clip name is missing
    if (!glbAnims.has(clipKey)) {
      clipKey = glbAnims.keys().next().value ?? ''
    }

    const targetGroup = glbAnims.get(clipKey)
    if (targetGroup) {
      targetGroup.speedRatio = speedRatio
      const enteringJump = state === 'jump' && prevState !== 'jump'
      if (!targetGroup.isPlaying || enteringJump) {
        if (enteringJump) {
          targetGroup.reset()
        }
        targetGroup.start(loop, speedRatio, targetGroup.from, targetGroup.to, false)
      }
      this.activeClipKey = clipKey
    }

    // Smooth cross-fade between active and inactive animation groups
    const weightBlend = Math.min(1, dt * 10)
    for (const [key, group] of glbAnims.entries()) {
      const targetWeight = key === this.activeClipKey ? 1 : 0
      const nextWeight = Scalar.Lerp(group.weight, targetWeight, weightBlend)
      group.setWeightForAllAnimatables(nextWeight)
      if (targetWeight === 0 && nextWeight < 0.02 && group.isPlaying) {
        group.stop()
      }
    }

    // Subtle visual adjustments for crouch-walk & prone stance on the GLB root
    const visual = this.rig.visualRoot
    if (visual) {
      const posBlend = Math.min(1, dt * 12)
      let targetY = 0
      let targetPitch = 0
      let targetRoll = 0

      if (state === 'prone') {
        targetY = 0.22
        targetPitch = 1.44
        if (isMoving) {
          this.cycle += dt * 6.5
          targetRoll = Math.sin(this.cycle) * 0.12
        }
      } else if (state === 'crouch' && isMoving) {
        this.cycle += dt * 7.5
        targetY = Math.abs(Math.sin(this.cycle)) * 0.045
        targetRoll = Math.cos(this.cycle) * 0.04
      }

      visual.position.y = Scalar.Lerp(visual.position.y, targetY, posBlend)
      visual.rotation.x = Scalar.Lerp(visual.rotation.x, targetPitch, posBlend)
      visual.rotation.z = Scalar.Lerp(visual.rotation.z, targetRoll, posBlend)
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
        if (isMoving) {
          this.cycle += dt * 5.0
          const crawl = Math.sin(this.cycle)
          leftArmX = -2.3 + crawl * 0.45
          rightArmX = -2.3 - crawl * 0.45
          leftLegX = crawl * 0.25
          rightLegX = -crawl * 0.25
        } else {
          leftArmX = -2.4
          rightArmX = -2.4
          leftLegX = 0
          rightLegX = 0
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
            
