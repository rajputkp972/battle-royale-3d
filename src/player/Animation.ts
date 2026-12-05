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
 * Procedural animation controller for all 7 locomotion states:
 * Idle, Walk, Run, Sprint, Jump, Crouch, and Prone.
 */
export class CharacterAnimation {
  private readonly rig: CharacterRig
  private cycle = 0
  private currentState: CharacterAnimState = 'idle'

  constructor(rig: CharacterRig) {
    this.rig = rig
  }

  getState(): CharacterAnimState {
    return this.currentState
  }

  update(dt: number, state: CharacterAnimState, isMoving: boolean): void {
    this.currentState = state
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
