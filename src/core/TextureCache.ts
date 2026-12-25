import { Scene, Texture } from '@babylonjs/core'
import type { GraphicsQuality } from './GameConfig'

interface SceneTextureEntry {
  textures: Map<string, Texture>
  aniso: number
  disposed: boolean
}

const sceneCaches = new WeakMap<Scene, SceneTextureEntry>()

function getEntry(scene: Scene): SceneTextureEntry {
  let entry = sceneCaches.get(scene)
  if (!entry) {
    entry = { textures: new Map(), aniso: 4, disposed: false }
    sceneCaches.set(scene, entry)
  }
  return entry
}

/**
 * Shared scene-scoped texture registry that:
 *  - Deduplicates textures by (url, uScale, vScale) so the same asset isn't loaded repeatedly.
 *  - Applies uniform per-quality anisotropic filtering across all systems.
 *  - Retries once cleanly on transient mobile/CDN load errors to avoid red-black checkerboards.
 */
export const TextureCache = {
  get(scene: Scene, url: string, uScale = 1, vScale = 1): Texture {
    const entry = getEntry(scene)
    const key = `${url}|${uScale}|${vScale}`
    const cached = entry.textures.get(key)
    if (cached && !entry.disposed) {
      return cached
    }

    let retried = false
    const tex = new Texture(
      url,
      scene,
      false,
      true,
      Texture.TRILINEAR_SAMPLINGMODE,
      undefined,
      (message) => {
        if (!retried && !entry.disposed) {
          retried = true
          // Single retry with cache-bust query handles transient mobile fetch drops
          const sep = url.includes('?') ? '&' : '?'
          tex.updateURL(`${url}${sep}retry=1`)
        } else {
          console.warn(`[TextureCache] Failed to load ${url}:`, message ?? 'unknown error')
        }
      },
    )
    tex.uScale = uScale
    tex.vScale = vScale
    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.anisotropicFilteringLevel = entry.aniso
    entry.textures.set(key, tex)
    return tex
  },

  setQuality(scene: Scene, quality: GraphicsQuality): void {
    const entry = getEntry(scene)
    const aniso = quality === 'low' ? 1 : quality === 'medium' ? 4 : 8
    entry.aniso = aniso
    for (const tex of entry.textures.values()) {
      tex.anisotropicFilteringLevel = aniso
    }
  },

  dispose(scene: Scene): void {
    const entry = sceneCaches.get(scene)
    if (!entry) return
    entry.disposed = true
    for (const tex of entry.textures.values()) {
      tex.dispose()
    }
    entry.textures.clear()
    sceneCaches.delete(scene)
  },
}
