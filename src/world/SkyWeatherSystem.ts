import {
  Color3,
  Color4,
  DirectionalLight,
  DynamicTexture,
  HemisphericLight,
  Matrix,
  Mesh,
  MeshBuilder,
  Observer,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../core/GameConfig'

export type WeatherMode = 'clear' | 'sunset' | 'foggy' | 'overcast'

interface WeatherPreset {
  label: string
  zenith: string
  midSky: string
  horizon: string
  clearColor: Color4
  fogColor: Color3
  fogDensity: number
  sunColor: Color3
  sunElevation: number
  sunVisible: boolean
  cloudColor: Color3
  cloudAlpha: number
  cloudSpeed: number
  hemiIntensity: number
  dirIntensity: number
}

interface CloudInstance {
  x: number
  y: number
  z: number
  sx: number
  sy: number
  sz: number
  rotY: number
  speedMul: number
}

const WEATHER_ORDER: WeatherMode[] = ['clear', 'sunset', 'foggy', 'overcast']

const WEATHER_PRESETS: Record<WeatherMode, WeatherPreset> = {
  clear: {
    label: 'Clear',
    zenith: '#1e64b8',
    midSky: '#5ca4e6',
    horizon: '#c2e2fa',
    clearColor: new Color4(0.46, 0.72, 0.95, 1),
    fogColor: new Color3(0.68, 0.83, 0.95),
    fogDensity: 0.00042,
    sunColor: new Color3(1.0, 0.96, 0.82),
    sunElevation: 0.62,
    sunVisible: true,
    cloudColor: new Color3(0.98, 0.99, 1.0),
    cloudAlpha: 0.88,
    cloudSpeed: 2.2,
    hemiIntensity: 0.92,
    dirIntensity: 1.15,
  },
  sunset: {
    label: 'Sunset',
    zenith: '#2b3166',
    midSky: '#b85a4a',
    horizon: '#f7a663',
    clearColor: new Color4(0.86, 0.52, 0.36, 1),
    fogColor: new Color3(0.88, 0.58, 0.42),
    fogDensity: 0.00065,
    sunColor: new Color3(1.0, 0.56, 0.22),
    sunElevation: 0.19,
    sunVisible: true,
    cloudColor: new Color3(1.0, 0.74, 0.58),
    cloudAlpha: 0.86,
    cloudSpeed: 1.8,
    hemiIntensity: 0.68,
    dirIntensity: 0.95,
  },
  foggy: {
    label: 'Foggy',
    zenith: '#6d7f8f',
    midSky: '#98a8b5',
    horizon: '#c4cfd6',
    clearColor: new Color4(0.72, 0.78, 0.82, 1),
    fogColor: new Color3(0.74, 0.8, 0.84),
    fogDensity: 0.0022,
    sunColor: new Color3(0.95, 0.95, 0.9),
    sunElevation: 0.48,
    sunVisible: true,
    cloudColor: new Color3(0.84, 0.88, 0.9),
    cloudAlpha: 0.72,
    cloudSpeed: 1.2,
    hemiIntensity: 0.78,
    dirIntensity: 0.55,
  },
  overcast: {
    label: 'Overcast',
    zenith: '#465466',
    midSky: '#6b7b8c',
    horizon: '#99a7b3',
    clearColor: new Color4(0.54, 0.61, 0.68, 1),
    fogColor: new Color3(0.58, 0.65, 0.72),
    fogDensity: 0.00095,
    sunColor: new Color3(0.85, 0.88, 0.92),
    sunElevation: 0.55,
    sunVisible: false,
    cloudColor: new Color3(0.68, 0.73, 0.79),
    cloudAlpha: 0.92,
    cloudSpeed: 3.6,
    hemiIntensity: 0.72,
    dirIntensity: 0.45,
  },
}

/**
 * Lightweight Sky Dome, Sun, GPU-instanced drifting clouds, and Weather Presets
 * designed to keep mobile FPS steady at 35+.
 */
export class SkyWeatherSystem {
  private readonly scene: Scene
  private readonly skyDome: Mesh
  private readonly skyTex: DynamicTexture
  private readonly sunDisc: Mesh
  private readonly sunMat: StandardMaterial
  private readonly cloudMesh: Mesh
  private readonly cloudMat: StandardMaterial
  private readonly clouds: CloudInstance[] = []
  private readonly cloudMatrices: Float32Array
  private weatherBtn: HTMLButtonElement | null = null
  private animObserver: Observer<Scene> | null = null
  private currentWeather: WeatherMode = 'clear'
  private animateClouds = true
  private cloudUpdateAccum = 0
  private readonly scratchScale = new Vector3()
  private readonly scratchRot = new Quaternion()
  private readonly scratchPos = new Vector3()
  private readonly scratchMat = new Matrix()

  constructor(scene: Scene) {
    this.scene = scene

    // 1. Gradient Sky Dome
    this.skyTex = new DynamicTexture('skyGradientTex', { width: 32, height: 256 }, scene, false)
    const skyMat = new StandardMaterial('skyDomeMat', scene)
    skyMat.emissiveTexture = this.skyTex
    skyMat.diffuseColor = Color3.Black()
    skyMat.specularColor = Color3.Black()
    skyMat.disableLighting = true
    skyMat.backFaceCulling = false
    skyMat.fogEnabled = false

    this.skyDome = MeshBuilder.CreateSphere(
      'islandSkyDome',
      { diameter: 2500, segments: 12 },
      scene,
    )
    this.skyDome.material = skyMat
    this.skyDome.infiniteDistance = true
    this.skyDome.isPickable = false
    this.skyDome.applyFog = false

    // 2. Glowing Sun Disc
    const sunTex = this.createSunTexture(scene)
    this.sunMat = new StandardMaterial('sunDiscMat', scene)
    this.sunMat.emissiveTexture = sunTex
    this.sunMat.opacityTexture = sunTex
    this.sunMat.diffuseColor = Color3.Black()
    this.sunMat.specularColor = Color3.Black()
    this.sunMat.disableLighting = true
    this.sunMat.backFaceCulling = false
    this.sunMat.fogEnabled = false

    this.sunDisc = MeshBuilder.CreatePlane('islandSunDisc', { size: 220 }, scene)
    this.sunDisc.material = this.sunMat
    this.sunDisc.billboardMode = Mesh.BILLBOARDMODE_ALL
    this.sunDisc.infiniteDistance = true
    this.sunDisc.isPickable = false
    this.sunDisc.applyFog = false

    // 3. Lightweight GPU Thin-Instanced Fluffy Clouds (1 draw call)
    this.cloudMat = new StandardMaterial('skyCloudMat', scene)
    this.cloudMat.diffuseColor = new Color3(0.98, 0.99, 1.0)
    this.cloudMat.emissiveColor = new Color3(0.68, 0.72, 0.76)
    this.cloudMat.specularColor = Color3.Black()
    this.cloudMat.alpha = 0.88
    this.cloudMat.fogEnabled = true

    this.cloudMesh = this.buildCloudTemplate(scene)
    this.cloudMesh.material = this.cloudMat
    this.cloudMesh.isPickable = false
    this.cloudMesh.alwaysSelectAsActiveMesh = true

    const cloudCount = 26
    this.cloudMatrices = new Float32Array(cloudCount * 16)
    this.initClouds(cloudCount)

    this.setWeather('clear')
    this.createWeatherButton()
    this.startCloudDrift()
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    this.animateClouds = q !== 'low'
    this.cloudMesh.thinInstanceCount = q === 'low' ? 14 : this.clouds.length
  }

  setWeather(mode: WeatherMode): void {
    this.currentWeather = mode
    const preset = WEATHER_PRESETS[mode]

    this.paintSkyGradient(preset.zenith, preset.midSky, preset.horizon)

    this.scene.clearColor = preset.clearColor.clone()
    this.scene.fogMode = Scene.FOGMODE_EXP2
    this.scene.fogColor = preset.fogColor.clone()
    this.scene.fogDensity = preset.fogDensity

    // Position sun in sky dome
    const sunDist = 1050
    const azim = 0.78
    const elev = preset.sunElevation
    this.sunDisc.position.set(
      Math.cos(elev) * Math.cos(azim) * sunDist,
      Math.sin(elev) * sunDist,
      Math.cos(elev) * Math.sin(azim) * sunDist,
    )
    this.sunDisc.setEnabled(preset.sunVisible)
    this.sunMat.emissiveColor = preset.sunColor.clone()

    // Update cloud tint
    this.cloudMat.diffuseColor = preset.cloudColor.clone()
    this.cloudMat.emissiveColor = preset.cloudColor.scale(0.65)
    this.cloudMat.alpha = preset.cloudAlpha

    // Gently adapt existing scene lights to match weather atmosphere
    for (const light of this.scene.lights) {
      if (light instanceof HemisphericLight) {
        light.intensity = preset.hemiIntensity
      } else if (light instanceof DirectionalLight) {
        light.intensity = preset.dirIntensity
      }
    }

    if (this.weatherBtn) {
      this.weatherBtn.textContent = `Weather: ${preset.label}`
    }
  }

  private paintSkyGradient(zenith: string, midSky: string, horizon: string): void {
    const ctx = this.skyTex.getContext()
    const grad = ctx.createLinearGradient(0, 0, 0, 256)
    grad.addColorStop(0.0, zenith)
    grad.addColorStop(0.32, midSky)
    grad.addColorStop(0.52, horizon)
    grad.addColorStop(1.0, horizon)
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 32, 256)
    this.skyTex.update()
  }

  private createSunTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('sunGlowTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.clearRect(0, 0, 128, 128)
    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 62)
    grad.addColorStop(0.0, 'rgba(255, 255, 240, 1.0)')
    grad.addColorStop(0.24, 'rgba(255, 244, 200, 0.92)')
    grad.addColorStop(0.55, 'rgba(255, 220, 150, 0.28)')
    grad.addColorStop(1.0, 'rgba(255, 210, 130, 0.0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, 128, 128)
    tex.hasAlpha = true
    tex.update()
    return tex
  }

  private buildCloudTemplate(scene: Scene): Mesh {
    const puffs: Mesh[] = []
    const specs: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number }> = [
      { x: 0, y: 1.5, z: 0, sx: 14, sy: 6.5, sz: 10 },
      { x: -10, y: 0.4, z: 1.2, sx: 11, sy: 5.0, sz: 8.5 },
      { x: 10.5, y: 0.6, z: -1.0, sx: 11.5, sy: 5.2, sz: 8.8 },
      { x: 2.5, y: 0.2, z: 5.5, sx: 10, sy: 4.4, sz: 7.5 },
      { x: -3.0, y: 0.3, z: -5.2, sx: 9.5, sy: 4.2, sz: 7.5 },
    ]
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i]
      if (!s) continue
      const puff = MeshBuilder.CreateSphere(`cloudPuff_${i}`, { diameter: 2, segments: 5 }, scene)
      puff.bakeTransformIntoVertices(
        Matrix.Compose(new Vector3(s.sx, s.sy, s.sz), Quaternion.Identity(), new Vector3(s.x, s.y, s.z)),
      )
      puffs.push(puff)
    }
    return Mesh.MergeMeshes(puffs, true, true) ?? (puffs[0] as Mesh)
  }

  private initClouds(count: number): void {
    let s = 9051226
    const rand = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0
      return s / 4294967296
    }

    for (let i = 0; i < count; i++) {
      const c: CloudInstance = {
        x: (rand() - 0.5) * 1700,
        y: 155 + rand() * 55,
        z: (rand() - 0.5) * 1700,
        sx: 1.1 + rand() * 1.4,
        sy: 0.85 + rand() * 0.55,
        sz: 1.0 + rand() * 1.3,
        rotY: rand() * Math.PI * 2,
        speedMul: 0.75 + rand() * 0.5,
      }
      this.clouds.push(c)
    }

    this.updateCloudMatrices()
    this.cloudMesh.thinInstanceSetBuffer('matrix', this.cloudMatrices, 16, false)
  }

  private updateCloudMatrices(): void {
    for (let i = 0; i < this.clouds.length; i++) {
      const c = this.clouds[i]
      if (!c) continue
      this.scratchScale.set(c.sx, c.sy, c.sz)
      Quaternion.FromEulerAnglesToRef(0, c.rotY, 0, this.scratchRot)
      this.scratchPos.set(c.x, c.y, c.z)
      Matrix.ComposeToRef(this.scratchScale, this.scratchRot, this.scratchPos, this.scratchMat)
      this.scratchMat.copyToArray(this.cloudMatrices, i * 16)
    }
  }

  private startCloudDrift(): void {
    this.animObserver = this.scene.onBeforeRenderObservable.add(() => {
      if (!this.animateClouds) return
      const dt = Math.min(0.05, this.scene.getEngine().getDeltaTime() * 0.001)
      this.cloudUpdateAccum += dt
      if (this.cloudUpdateAccum < 0.08) return
      const stepDt = this.cloudUpdateAccum
      this.cloudUpdateAccum = 0
      const baseSpeed = WEATHER_PRESETS[this.currentWeather].cloudSpeed

      for (let i = 0; i < this.clouds.length; i++) {
        const c = this.clouds[i]
        if (!c) continue
        c.x += baseSpeed * c.speedMul * stepDt
        if (c.x > 900) c.x = -900
      }

      this.updateCloudMatrices()
      this.cloudMesh.thinInstanceBufferUpdated('matrix')
    })
  }

  private createWeatherButton(): void {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.textContent = 'Weather: Clear'
    btn.style.cssText =
      'position:fixed;right:8px;top:38px;z-index:35;padding:4px 10px;border-radius:14px;border:1px solid rgba(255,255,255,0.32);background:rgba(15,24,36,0.74);color:#eef6ff;font-family:monospace;font-size:11px;font-weight:600;cursor:pointer;touch-action:manipulation;'
    btn.addEventListener('click', () => {
      const idx = WEATHER_ORDER.indexOf(this.currentWeather)
      const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length] ?? 'clear'
      this.setWeather(next)
    })
    document.body.appendChild(btn)
    this.weatherBtn = btn
  }

  dispose(): void {
    if (this.animObserver) {
      this.scene.onBeforeRenderObservable.remove(this.animObserver)
      this.animObserver = null
    }
    if (this.weatherBtn) {
      this.weatherBtn.remove()
      this.weatherBtn = null
    }
    this.skyDome.dispose()
    this.sunDisc.dispose()
    this.cloudMesh.dispose()
    this.skyTex.dispose()
  }
    }
  
