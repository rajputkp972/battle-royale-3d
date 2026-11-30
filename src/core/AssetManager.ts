import { AssetsManager, Scene } from '@babylonjs/core'

/**
 * Central place to load and cache Babylon.js assets (textures,
 * meshes, audio). Currently a thin wrapper around the built-in
 * AssetsManager; real loading logic will be added when art is
 * introduced.
 */
export class AssetManager {
  readonly assets: AssetsManager

  constructor(scene: Scene) {
    this.assets = new AssetsManager(scene)
  }
}
