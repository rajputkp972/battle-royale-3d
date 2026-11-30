import { ArcRotateCamera, Scene, Vector3 } from '@babylonjs/core'
import { MovePad } from './MovePad'

const MOVE_SPEED = 60 // meters per second
const MAP_BOUND = 600 // ±600m clamping
const GROUND_OFFSET = 2 // camera target floats 2m above terrain

/**
 * Orbit inspection camera for the 1300m island, with terrain-aware
 * ground-clip prevention and a lightweight Move Pad for panning
 * across the map on mobile (touch) and desktop (WASD).
 *
 * The camera target is smoothly anchored to the terrain surface
 * each frame, and the camera position is clamped so it never drops
 * below the terrain — preventing ground clipping while orbiting
 * mountains and hills.
 */
export class Camera {
  readonly camera: ArcRotateCamera
  private readonly movePad: MovePad
  private getHeightAt: (x: number, z: number) => number = () => 0

  constructor(scene: Scene) {
    this.camera = new ArcRotateCamera(
      'camera',
      Math.PI / 3,
      Math.PI / 3.2,
      45,
      new Vector3(0, 6, 0),
      scene,
    )
    this.camera.lowerRadiusLimit = 8
    this.camera.upperRadiusLimit = 450
    this.camera.upperBetaLimit = Math.PI / 2 - 0.05
    this.camera.maxZ = 2000
    this.camera.checkCollisions = false
    this.camera.minZ = 0.1

    this.movePad = new MovePad()

    // Per-frame terrain anchoring + movement + ground-clip clamp.
    scene.onBeforeRenderObservable.add(() => {
      this.updateMovement(scene)
      this.anchorToTerrain()
    })
  }

  /**
   * Provides the terrain height query so the camera can stay above
   * the ground. Must be called before the first render.
   */
  setHeightQuery(fn: (x: number, z: number) => number): void {
    this.getHeightAt = fn
  }

  attachControl(canvas: HTMLCanvasElement): void {
    this.camera.attachControl(canvas, true)
  }

  /** Moves the camera target across the island relative to facing. */
  private updateMovement(scene: Scene): void {
    const dir = this.movePad.getDirection()
    if (dir.x === 0 && dir.z === 0) return

    const dt = scene.getEngine().getDeltaTime() / 1000
    const dist = MOVE_SPEED * dt

    // Move relative to the camera's current facing direction.
    // The camera orbits around target; use its alpha (yaw) to derive
    // the forward/right basis in the XZ plane.
    const alpha = this.camera.alpha
    const sinA = Math.sin(alpha)
    const cosA = Math.cos(alpha)

    // Forward (into the screen) in world XZ; right perpendicular.
    const forwardX = -sinA
    const forwardZ = -cosA
    const rightX = cosA
    const rightZ = -sinA

    const dx = forwardX * dir.z * dist + rightX * dir.x * dist
    const dz = forwardZ * dir.z * dist + rightZ * dir.x * dist

    const target = this.camera.target
    let nx = target.x + dx
    let nz = target.z + dz

    // Clamp within island bounds.
    nx = Math.max(-MAP_BOUND, Math.min(MAP_BOUND, nx))
    nz = Math.max(-MAP_BOUND, Math.min(MAP_BOUND, nz))

    this.camera.target.x = nx
    this.camera.target.z = nz
  }

  /** Anchors the target to terrain + clamps the camera above ground. */
  private anchorToTerrain(): void {
    const target = this.camera.target
    const targetGroundY = this.getHeightAt(target.x, target.z)
    const desiredTargetY = targetGroundY + GROUND_OFFSET

    // Smoothly interpolate target Y toward the terrain surface.
    target.y += (desiredTargetY - target.y) * 0.15

    // Clamp the camera's own position so it never dips below terrain.
    const pos = this.camera.position
    const camGroundY = this.getHeightAt(pos.x, pos.z)
    const minCamY = camGroundY + GROUND_OFFSET
    if (pos.y < minCamY) {
      pos.y = minCamY
    }
  }
}
