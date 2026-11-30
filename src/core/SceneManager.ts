import { Scene } from '@babylonjs/core'

/**
 * Owns the active Babylon.js Scene and is responsible for
 * constructing the world that lives inside it.
 *
 * For now it delegates world construction to `World`. Future
 * systems (streaming, multiplayer replication, match state) will
 * hook in here.
 */
export class SceneManager {
  readonly scene: Scene

  constructor(scene: Scene) {
    this.scene = scene
  }
}
