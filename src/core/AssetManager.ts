import {
  AssetContainer,
  AssetsManager,
  PBRMaterial,
  Scene,
  SceneLoader,
  TransformNode,
  Vector3,
} from '@babylonjs/core'
import '@babylonjs/loaders/glTF'

export interface ModelLoadOptions {
  /** Desired height of the model in meters after normalization. */
  targetHeight: number
  /** Fix metallic/roughness bug from FBX2glTF conversions. */
  fixPbrMaterials?: boolean
  /** Switch foliage alpha blending to alpha test for mobile GPU speed. */
  useAlphaTestForFoliage?: boolean
}

interface CachedModel {
  container: AssetContainer
  scale: number
  centerX: number
  centerZ: number
  bottomY: number
}

const sceneManagers = new WeakMap<Scene, AssetManager>()

/**
 * Central place to load, normalize, and instantiate GLB assets once
 * per scene so mobile browsers reuse geometry & textures cleanly.
 */
export class AssetManager {
  readonly assets: AssetsManager
  private readonly scene: Scene
  private readonly cache = new Map<string, Promise<CachedModel>>()
  private instanceCounter = 0

  constructor(scene: Scene) {
    this.scene = scene
    this.assets = new AssetsManager(scene)
  }

  static forScene(scene: Scene): AssetManager {
    let mgr = sceneManagers.get(scene)
    if (!mgr) {
      mgr = new AssetManager(scene)
      sceneManagers.set(scene, mgr)
    }
    return mgr
  }

  private loadModel(
    folderUrl: string,
    fileName: string,
    options: ModelLoadOptions,
  ): Promise<CachedModel> {
    const key = `${folderUrl}${fileName}`
    const existing = this.cache.get(key)
    if (existing) return existing

    const promise = (async (): Promise<CachedModel> => {
      const container = await SceneLoader.LoadAssetContainerAsync(
        folderUrl,
        fileName,
        this.scene,
      )

      if (options.fixPbrMaterials || options.useAlphaTestForFoliage) {
        for (const mat of container.materials) {
          if (mat instanceof PBRMaterial) {
            if (options.fixPbrMaterials) {
              mat.metallic = 0
              if (mat.roughness === null || mat.roughness < 0.75) {
                mat.roughness = 0.85
              }
            }
            if (
              options.useAlphaTestForFoliage &&
              (mat.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND ||
                mat.albedoTexture?.hasAlpha)
            ) {
              mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHATEST
              mat.alphaCutOff = 0.5
              mat.backFaceCulling = false
            }
          }
        }
      }

      for (const root of container.rootNodes) {
        root.computeWorldMatrix(true)
      }

      let minX = Number.POSITIVE_INFINITY
      let minY = Number.POSITIVE_INFINITY
      let minZ = Number.POSITIVE_INFINITY
      let maxX = Number.NEGATIVE_INFINITY
      let maxY = Number.NEGATIVE_INFINITY
      let maxZ = Number.NEGATIVE_INFINITY
      let foundGeometry = false

      for (const mesh of container.meshes) {
        if (mesh.getTotalVertices() === 0) continue
        mesh.computeWorldMatrix(true)
        const bb = mesh.getBoundingInfo().boundingBox
        minX = Math.min(minX, bb.minimumWorld.x)
        minY = Math.min(minY, bb.minimumWorld.y)
        minZ = Math.min(minZ, bb.minimumWorld.z)
        maxX = Math.max(maxX, bb.maximumWorld.x)
        maxY = Math.max(maxY, bb.maximumWorld.y)
        maxZ = Math.max(maxZ, bb.maximumWorld.z)
        foundGeometry = true
      }

      const height = foundGeometry ? Math.max(0.001, maxY - minY) : 1
      const scale = options.targetHeight / height
      const centerX = foundGeometry ? (minX + maxX) * 0.5 : 0
      const centerZ = foundGeometry ? (minZ + maxZ) * 0.5 : 0
      const bottomY = foundGeometry ? minY : 0

      return { container, scale, centerX, centerZ, bottomY }
    })()

    this.cache.set(key, promise)
    return promise
  }

  /**
   * Loads (or reuses cached) GLB model and places an instance at worldPosition
   * with its bottom centered cleanly on the ground.
   */
  async placeModel(
    folderUrl: string,
    fileName: string,
    worldPosition: Vector3,
    rotY: number,
    options: ModelLoadOptions,
    scaleMultiplier = 1,
  ): Promise<TransformNode | null> {
    try {
      const cached = await this.loadModel(folderUrl, fileName, options)
      const id = ++this.instanceCounter
      const baseName = fileName.replace(/\.glb$/i, '')

      const inst = cached.container.instantiateModelsToScene(
        (name) => `${baseName}_${id}_${name}`,
        false,
      )

      const wrapper = new TransformNode(`${baseName}_${id}`, this.scene)
      const offsetNode = new TransformNode(`${baseName}_${id}_offset`, this.scene)
      offsetNode.parent = wrapper

      const finalScale = cached.scale * scaleMultiplier
      offsetNode.scaling.setAll(finalScale)
      offsetNode.position.set(
        -cached.centerX * finalScale,
        -cached.bottomY * finalScale,
        -cached.centerZ * finalScale,
      )

      for (const root of inst.rootNodes) {
        root.parent = offsetNode
      }

      wrapper.position.copyFrom(worldPosition)
      wrapper.rotation.y = rotY
      return wrapper
    } catch (err) {
      console.warn(`[AssetManager] Failed to load ${folderUrl}${fileName}:`, err)
      return null
    }
  }
    }
