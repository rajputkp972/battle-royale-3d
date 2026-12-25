import {
  Color3,
  DynamicTexture,
  Material,
  Matrix,
  Mesh,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { BUILDING_PADS } from '../terrain/BuildingPads'
import { TERRAIN_SIZE } from '../terrain/TerrainSystem'

/**
 * Fixed instance counts — identical on LOW/MEDIUM/HIGH so cover and world detail never
 * change with the graphics preset (render cost is reduced elsewhere, not by thinning).
 */
const GRASS_COUNT = 4000
const BUSH_COUNT = 520

/** Maximum precomputed candidates. */
const MAX_GRASS = GRASS_COUNT
const MAX_BUSH = BUSH_COUNT

/** Elevation bounds for vegetation placement. */
const MIN_ELEVATION = 2.2
const MAX_ELEVATION = 20
const MAX_SLOPE = 0.38

/** Exclusion zone radii / bounds. */
const HQ_RADIUS = 78
const AIRFIELD_RADIUS = 120
const COAST_RADIUS = 510

/** Open-field cover huts (same list as BuildingSystem.buildFieldHuts / BuildingPads). */
const HUT_ZONES: ReadonlyArray<{ x: number; z: number }> = [
  { x: 150, z: 150 },
  { x: -160, z: 145 },
  { x: 145, z: -160 },
  { x: -150, z: -165 },
]

/** A single precomputed vegetation transform + subtle natural colour tint. */
interface VegetationTransform {
  x: number
  y: number
  z: number
  rotY: number
  scale: number
  tintR: number
  tintG: number
  tintB: number
}

/**
 * Deterministic seeded PRNG (mulberry32) so vegetation placement and textures
 * are identical across reloads and devices.
 */
function mulberry32(seed: number): () => number {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Grass and vegetation system using Babylon.js Thin Instances with procedural
 * alpha-cutout foliage textures (0 extra network requests, 2 draw calls total).
 *
 * - Grass tufts use 3 crossed tapered cards textured with individual curved blades,
 *   natural olive/dry-straw tones, and shaded soil-anchored roots.
 * - Bushes use 7 angled + domed foliage cards textured with branching woody twigs
 *   and layered multi-tone broadleaf clusters with soft hemisphere lighting normals
 *   (no dark faceted sphere blobs).
 */
export class GrassSystem {
  private readonly scene: Scene
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly grassTexture: DynamicTexture
  private readonly bushTexture: DynamicTexture
  private readonly grassMaterial: StandardMaterial
  private readonly bushMaterial: StandardMaterial
  private readonly grassMesh: Mesh
  private readonly bushMesh: Mesh

  private readonly grassTransforms: VegetationTransform[] = []
  private readonly bushTransforms: VegetationTransform[] = []

  constructor(
    scene: Scene,
    getHeightAt: (x: number, z: number) => number,
  ) {
    this.scene = scene
    this.getHeightAt = getHeightAt

    this.grassTexture = this.createGrassTexture()
    this.bushTexture = this.createBushTexture()

    this.grassMaterial = this.createFoliageMaterial(
      'grassMat',
      this.grassTexture,
      0.38,
      new Color3(0.94, 0.92, 0.85),
      new Color3(0.05, 0.055, 0.025),
    )
    this.bushMaterial = this.createFoliageMaterial(
      'bushMat',
      this.bushTexture,
      0.42,
      new Color3(0.95, 0.94, 0.88),
      new Color3(0.055, 0.065, 0.03),
    )

    this.grassMesh = this.createGrassTuftMesh(this.grassMaterial)
    this.bushMesh = this.createBushMesh(this.bushMaterial)

    this.precomputeTransforms()
    this.applyTransforms(this.grassMesh, this.grassTransforms)
    this.applyTransforms(this.bushMesh, this.bushTransforms)

    // Freeze materials AFTER thin-instance buffers (matrix + color) are attached
    // so shader defines (VERTEXCOLOR / THIN_INSTANCES) compile accurately.
    this.grassMaterial.freeze()
    this.bushMaterial.freeze()
  }

  /**
   * Bush and grass counts are identical on every quality preset, so cover never
   * changes — only texture filtering scales with graphics quality.
   */
  setQuality(quality: GraphicsQuality): void {
    const aniso = quality === 'low' ? 1 : quality === 'medium' ? 4 : 8
    this.grassTexture.anisotropicFilteringLevel = aniso
    this.bushTexture.anisotropicFilteringLevel = aniso
  }

  /** Releases GPU resources. */
  dispose(): void {
    this.grassMaterial.dispose(false, false)
    this.bushMaterial.dispose(false, false)
    this.grassTexture.dispose()
    this.bushTexture.dispose()
    this.grassMesh.dispose()
    this.bushMesh.dispose()
  }

  // --- Shared foliage material -----------------------------------

  private createFoliageMaterial(
    name: string,
    texture: DynamicTexture,
    alphaCutOff: number,
    diffuse: Color3,
    emissive: Color3,
  ): StandardMaterial {
    const material = new StandardMaterial(name, this.scene)
    material.diffuseTexture = texture
    material.useAlphaFromDiffuseTexture = true
    material.transparencyMode = Material.MATERIAL_ALPHATEST
    material.alphaCutOff = alphaCutOff
    material.diffuseColor = diffuse
    material.emissiveColor = emissive
    material.specularColor = Color3.Black()
    material.backFaceCulling = false
    material.twoSidedLighting = false
    return material
  }

  // --- Procedural foliage textures -------------------------------

  /**
   * Paints a realistic wild grass clump on a transparent 256×256 canvas:
   * multi-tone olive blades, dry golden meadow straw, darker soil-shaded bases,
   * and tapered curved tips so tufts blend naturally into brown earth terrain.
   */
  private createGrassTexture(): DynamicTexture {
    const size = 256
    const tex = new DynamicTexture('grassCardTex', { width: size, height: size }, this.scene, true)
    tex.hasAlpha = true
    tex.wrapU = DynamicTexture.CLAMP_ADDRESSMODE
    tex.wrapV = DynamicTexture.CLAMP_ADDRESSMODE

    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D
    ctx.clearRect(0, 0, size, size)

    const rng = mulberry32(4242)

    interface BladeSpec {
      x0: number
      width: number
      height: number
      lean: number
      curve: number
      baseColor: string
      tipColor: string
    }

    const blades: BladeSpec[] = []
    const bladeCount = 24
    for (let i = 0; i < bladeCount; i++) {
      const spread = (i / (bladeCount - 1)) * 2 - 1 // -1..1
      const jitter = (rng() - 0.5) * 14
      const x0 = size * 0.5 + spread * 66 + jitter
      const isDry = rng() < 0.3
      const height = 115 + rng() * 112 - Math.abs(spread) * 28
      const width = 9 + rng() * 8
      const lean = spread * (28 + rng() * 44) + (rng() - 0.5) * 18
      const curve = lean * (0.3 + rng() * 0.35)

      let baseColor: string
      let tipColor: string
      if (isDry) {
        // Dry meadow straw accents match earthy brown ground naturally
        baseColor = '#463f1e'
        tipColor = rng() < 0.5 ? '#8e8042' : '#9c8c4a'
      } else {
        const shade = rng()
        if (shade < 0.35) {
          baseColor = '#283316'
          tipColor = '#58692c'
        } else if (shade < 0.72) {
          baseColor = '#323f1b'
          tipColor = '#667632'
        } else {
          baseColor = '#3b4820'
          tipColor = '#74823a'
        }
      }
      blades.push({ x0, width, height, lean, curve, baseColor, tipColor })
    }

    // Draw taller back blades first, shorter sunlit front blades on top
    blades.sort((a, b) => b.height - a.height)

    for (const b of blades) {
      const y0 = size + 2
      const tipX = b.x0 + b.lean
      const tipY = Math.max(8, size - b.height)
      const ctrlX = b.x0 + b.curve
      const ctrlY = size - b.height * 0.58

      const grad = ctx.createLinearGradient(b.x0, y0, tipX, tipY)
      grad.addColorStop(0, b.baseColor)
      grad.addColorStop(0.55, b.tipColor)
      grad.addColorStop(1, b.tipColor)

      ctx.fillStyle = grad
      ctx.beginPath()
      ctx.moveTo(b.x0 - b.width * 0.5, y0)
      ctx.quadraticCurveTo(ctrlX - b.width * 0.28, ctrlY, tipX, tipY)
      ctx.quadraticCurveTo(ctrlX + b.width * 0.28, ctrlY, b.x0 + b.width * 0.5, y0)
      ctx.closePath()
      ctx.fill()
    }

    // Subtle dark soil-contact vignette along the bottom roots
    const rootGrad = ctx.createLinearGradient(0, size - 34, 0, size)
    rootGrad.addColorStop(0, 'rgba(38, 34, 18, 0)')
    rootGrad.addColorStop(1, 'rgba(38, 34, 18, 0.55)')
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = rootGrad
    ctx.fillRect(0, size - 34, size, 34)
    ctx.globalCompositeOperation = 'source-over'

    tex.update(true)
    return tex
  }

  /**
   * Paints a realistic broadleaf shrub branch cluster on a transparent 256×256 canvas:
   * radiating woody stems beneath layered deep-shadow, mid-olive, and sunlit outer leaves
   * with faint mid-veins for rich close-up texture.
   */
  private createBushTexture(): DynamicTexture {
    const size = 256
    const tex = new DynamicTexture('bushCardTex', { width: size, height: size }, this.scene, true)
    tex.hasAlpha = true
    tex.wrapU = DynamicTexture.CLAMP_ADDRESSMODE
    tex.wrapV = DynamicTexture.CLAMP_ADDRESSMODE

    const ctx = tex.getContext() as unknown as CanvasRenderingContext2D
    ctx.clearRect(0, 0, size, size)

    const rng = mulberry32(9001)
    const cx = size * 0.5
    const rootY = size - 6

    // 1. Subtle dark woody stems tucked low inside the shrub core
    ctx.lineCap = 'round'
    for (let i = 0; i < 9; i++) {
      const angle = -Math.PI * 0.78 + (i / 8) * Math.PI * 0.56 + (rng() - 0.5) * 0.12
      const len = 58 + rng() * 54
      const ex = cx + Math.cos(angle) * len
      const ey = rootY + Math.sin(angle) * len
      const midX = cx + Math.cos(angle) * len * 0.5 + (rng() - 0.5) * 14
      const midY = rootY + Math.sin(angle) * len * 0.5

      ctx.strokeStyle = i % 2 === 0 ? '#32271a' : '#403121'
      ctx.lineWidth = 2.0 + rng() * 1.4
      ctx.beginPath()
      ctx.moveTo(cx + (rng() - 0.5) * 20, rootY)
      ctx.quadraticCurveTo(midX, midY, ex, ey)
      ctx.stroke()
    }

    const drawLeaf = (
      lx: number,
      ly: number,
      rx: number,
      ry: number,
      rot: number,
      fill: string,
      vein: string,
    ): void => {
      ctx.save()
      ctx.translate(lx, ly)
      ctx.rotate(rot)
      ctx.fillStyle = fill
      ctx.beginPath()
      ctx.moveTo(0, -ry)
      ctx.quadraticCurveTo(rx * 1.15, -ry * 0.15, 0, ry)
      ctx.quadraticCurveTo(-rx * 1.15, -ry * 0.15, 0, -ry)
      ctx.closePath()
      ctx.fill()

      ctx.strokeStyle = vein
      ctx.lineWidth = 0.9
      ctx.beginPath()
      ctx.moveTo(0, -ry * 0.65)
      ctx.lineTo(0, ry * 0.7)
      ctx.stroke()
      ctx.restore()
    }

    // 2. Deep interior shadow leaves forming an organic irregular shrub core
    const deepPalette = ['#223316', '#293c19', '#2e421d', '#344721']
    for (let i = 0; i < 62; i++) {
      const a = rng() * Math.PI * 2
      const dist = Math.sqrt(rng()) * 78
      const lx = cx + Math.cos(a) * dist * 1.15
      const ly = size * 0.58 + Math.sin(a) * dist * 0.72
      if (ly > size - 8 || ly < 26) continue
      const fill = deepPalette[Math.floor(rng() * deepPalette.length)] ?? '#293c19'
      drawLeaf(lx, ly, 10 + rng() * 8, 16 + rng() * 12, rng() * Math.PI * 2, fill, 'rgba(20,30,12,0.45)')
    }

    // 3. Mid-tone leafy body with occasional muted olive-brown dry leaf
    const midPalette = ['#384d22', '#425826', '#4b632b', '#526a2e', '#595c2b']
    for (let i = 0; i < 72; i++) {
      const a = rng() * Math.PI * 2
      const dist = 16 + Math.sqrt(rng()) * 86
      const lx = cx + Math.cos(a) * dist * 1.12
      const ly = size * 0.53 + Math.sin(a) * dist * 0.74
      if (ly > size - 10 || ly < 16 || lx < 14 || lx > size - 14) continue
      const fill = midPalette[Math.floor(rng() * midPalette.length)] ?? '#425826'
      drawLeaf(lx, ly, 8 + rng() * 7, 13 + rng() * 10, rng() * Math.PI * 2, fill, 'rgba(28,40,16,0.4)')
    }

    // 4. Sunlit outer crown leaf tips (breaking up the silhouette against sky/soil)
    const tipPalette = ['#566d30', '#637a36', '#6d843b', '#768c42']
    for (let i = 0; i < 48; i++) {
      const a = -Math.PI * 0.96 + rng() * Math.PI * 0.92 // mostly upper/side crown
      const dist = 42 + rng() * 68
      const lx = cx + Math.cos(a) * dist * 1.05
      const ly = size * 0.55 + Math.sin(a) * dist * 0.78
      if (ly < 10 || ly > size - 24 || lx < 10 || lx > size - 10) continue
      const fill = tipPalette[Math.floor(rng() * tipPalette.length)] ?? '#637a36'
      drawLeaf(lx, ly, 7 + rng() * 5, 11 + rng() * 8, a + Math.PI * 0.5 + (rng() - 0.5) * 0.8, fill, 'rgba(42,56,22,0.3)')
    }

    // Ground contact darkening along bottom edge of shrub card
    const rootGrad = ctx.createLinearGradient(0, size - 48, 0, size)
    rootGrad.addColorStop(0, 'rgba(24, 28, 12, 0)')
    rootGrad.addColorStop(1, 'rgba(24, 28, 12, 0.52)')
    ctx.globalCompositeOperation = 'source-atop'
    ctx.fillStyle = rootGrad
    ctx.fillRect(0, size - 48, size, 48)
    ctx.globalCompositeOperation = 'source-over'

    tex.update(true)
    return tex
  }

  // --- Base mesh creation ----------------------------------------

  /**
   * Appends a single UV-mapped double-sided quad (4 verts, 2 tris) transformed by
   * position, yaw, pitch tilt, width, and height.
   */
  private appendCard(
    positions: number[],
    uvs: number[],
    indices: number[],
    cx: number,
    cy: number,
    cz: number,
    halfW: number,
    height: number,
    yaw: number,
    pitch: number,
    baseOffsetY = 0,
  ): void {
    const cosY = Math.cos(yaw)
    const sinY = Math.sin(yaw)
    const cosP = Math.cos(pitch)
    const sinP = Math.sin(pitch)

    const baseIdx = positions.length / 3
    // Local card corners: bottom-left, bottom-right, top-right, top-left
    const corners: ReadonlyArray<[number, number, number, number]> = [
      [-halfW, baseOffsetY, 0, 0],
      [halfW, baseOffsetY, 1, 0],
      [halfW, baseOffsetY + height, 1, 1],
      [-halfW, baseOffsetY + height, 0, 1],
    ]

    for (const [lx, ly, u, v] of corners) {
      // Tilt around local X axis (pitch)
      const py = ly * cosP
      const pz = ly * sinP
      // Rotate around Y axis (yaw)
      const wx = lx * cosY + pz * sinY + cx
      const wy = py + cy
      const wz = -lx * sinY + pz * cosY + cz
      positions.push(wx, wy, wz)
      uvs.push(u, v)
    }

    indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3)
  }

  /**
   * Grass tuft: 3 intersecting crossed foliage cards (6 tris total per tuft)
   * with upward normals for uniform, sunlit blending without harsh seams.
   */
  private createGrassTuftMesh(material: StandardMaterial): Mesh {
    const mesh = new Mesh('grassTuft', this.scene)

    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    const halfW = 0.5
    const cardH = 0.68
    for (let b = 0; b < 3; b++) {
      const yaw = (b * Math.PI) / 3
      const pitch = b === 1 ? -0.1 : 0.1
      this.appendCard(positions, uvs, indices, 0, -0.04, 0, halfW, cardH, yaw, pitch, 0)
    }

    const normals: number[] = []
    for (let i = 0; i < positions.length; i += 3) {
      normals.push(0, 1, 0)
    }

    mesh.setVerticesData('position', positions, false)
    mesh.setVerticesData('normal', normals, false)
    mesh.setVerticesData('uv', uvs, false)
    mesh.setIndices(indices)

    mesh.material = material
    mesh.hasVertexAlpha = false
    mesh.isPickable = false
    mesh.receiveShadows = false
    mesh.alwaysSelectAsActiveMesh = false
    return mesh
  }

  /**
   * Realistic leafy bush: 7 layered angled + skirt + crown foliage cards
   * (14 tris total vs 100 tris for old faceted icospheres) with soft outward
   * hemisphere normals so crossed cards catch sunlight like a full volume.
   */
  private createBushMesh(material: StandardMaterial): Mesh {
    const mesh = new Mesh('bush', this.scene)

    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    // 4 upright radial core cards creating a dense leafy silhouette from all ground angles
    for (let i = 0; i < 4; i++) {
      const yaw = (i * Math.PI) / 4
      const pitch = (i % 2 === 0 ? 1 : -1) * 0.14
      this.appendCard(positions, uvs, indices, 0, -0.08, 0, 0.92, 1.38, yaw, pitch, 0)
    }

    // 2 wide outer skirt cards filling lower flanks & hiding ground seam
    this.appendCard(positions, uvs, indices, 0.18, -0.06, 0.1, 0.98, 1.08, 0.35, 0.42, 0)
    this.appendCard(positions, uvs, indices, -0.18, -0.06, -0.1, 0.98, 1.08, 2.2, -0.4, 0)

    // 1 angled overhead crown cap card so looking down from camera/watchtower stays lush
    this.appendCard(positions, uvs, indices, 0, 0.56, 0, 0.88, 1.32, 0.95, 1.24, -0.66)

    // Soft hemisphere normals pointing outward and upward from shrub center
    const normals: number[] = []
    const centerY = 0.25
    for (let i = 0; i < positions.length; i += 3) {
      const nx = (positions[i] ?? 0) * 0.75
      const ny = Math.max(0.25, (positions[i + 1] ?? 0) - centerY) + 0.95
      const nz = (positions[i + 2] ?? 0) * 0.75
      const len = Math.hypot(nx, ny, nz) || 1
      normals.push(nx / len, ny / len, nz / len)
    }

    mesh.setVerticesData('position', positions, false)
    mesh.setVerticesData('normal', normals, false)
    mesh.setVerticesData('uv', uvs, false)
    mesh.setIndices(indices)

    mesh.material = material
    mesh.hasVertexAlpha = false
    mesh.isPickable = false
    mesh.receiveShadows = false
    mesh.alwaysSelectAsActiveMesh = false
    return mesh
  }

  // --- Transform precomputation ----------------------------------

  /** Pre-generates all candidate transforms once at startup. */
  private precomputeTransforms(): void {
    const rng = mulberry32(1337)
    const half = TERRAIN_SIZE / 2

    // Generate grass tuft candidates.
    let grassAttempts = 0
    while (this.grassTransforms.length < MAX_GRASS && grassAttempts < MAX_GRASS * 4) {
      grassAttempts++
      const x = (rng() * 2 - 1) * half
      const z = (rng() * 2 - 1) * half
      const t = this.tryTransform(x, z, rng, 0.78, 1.18, true)
      if (t) this.grassTransforms.push(t)
    }

    // Generate bush candidates.
    let bushAttempts = 0
    while (this.bushTransforms.length < MAX_BUSH && bushAttempts < MAX_BUSH * 6) {
      bushAttempts++
      const x = (rng() * 2 - 1) * half
      const z = (rng() * 2 - 1) * half
      const t = this.tryTransform(x, z, rng, 0.92, 1.35, false)
      if (t) this.bushTransforms.push(t)
    }
  }

  /**
   * Checks whether (x, z) is a valid vegetation spot and, if so,
   * returns a transform seated on the terrain surface with subtle organic tint.
   */
  private tryTransform(
    x: number,
    z: number,
    rng: () => number,
    minScale: number,
    maxScale: number,
    isGrass: boolean,
  ): VegetationTransform | null {
    const y = this.getHeightAt(x, z)

    // Elevation filter: only on grassy ground.
    if (y < MIN_ELEVATION || y > MAX_ELEVATION) return null

    // Slope filter: skip steep rocky terrain.
    const s = 4
    const grad =
      (Math.abs(this.getHeightAt(x + s, z) - this.getHeightAt(x - s, z)) +
        Math.abs(this.getHeightAt(x, z + s) - this.getHeightAt(x, z - s))) /
      (2 * s)
    if (grad > MAX_SLOPE) return null

    // Exclusion: Command HQ courtyard, East Village plaza, South Port, NW Airfield.
    if (Math.sqrt(x * x + z * z) < HQ_RADIUS) return null
    if (x > 362 && x < 450 && z > -54 && z < 58) return null
    if (Math.abs(x) < 62 && z > 356 && z < 418) return null

    const afDx = x + 265
    const afDz = z + 300
    if (Math.sqrt(afDx * afDx + afDz * afDz) < AIRFIELD_RADIUS) return null

    // Exclusion: main cross-island roads so bushes never block asphalt.
    if (Math.abs(z) < 7.5 && x > -435 && x < 460) return null
    if (Math.abs(x) < 7.5 && z > -425 && z < 430) return null
    if (Math.abs(z - 260) < 6.8 && x > -345 && x < 450) return null

    // Exclusion: ALL code-built & GLB building pads (interiors + yards/steps).
    for (let i = 0; i < BUILDING_PADS.length; i++) {
      const p = BUILDING_PADS[i]
      if (!p) continue
      const dx = x - p.x
      const dz = z - p.z
      const padMargin = 2.0
      const maxR = p.hx + p.hz + padMargin
      if (Math.abs(dx) > maxR || Math.abs(dz) > maxR) continue
      const cos = Math.cos(p.rot)
      const sin = Math.sin(p.rot)
      const lx = Math.abs(dx * cos - dz * sin)
      const lz = Math.abs(dx * sin + dz * cos)
      if (lx < p.hx + padMargin && lz < p.hz + padMargin) return null
    }

    // Exclusion: open-field cover huts.
    for (const hut of HUT_ZONES) {
      const hx = x - hut.x
      const hz = z - hut.z
      if (hx * hx + hz * hz < 144) return null
    }

    // Exclusion: Eastern River Valley floor (x 250..350 where y < 3.5).
    if (x > 250 && x < 350 && y < 3.5) return null

    // Exclusion: outer coastal beach / waterline.
    if (Math.sqrt(x * x + z * z) > COAST_RADIUS) return null

    const scale = minScale + rng() * (maxScale - minScale)
    const dryShift = rng()
    // Subtle natural variation: sunlit dry olive <-> fresh deep meadow green
    const tintR = isGrass ? 0.86 + dryShift * 0.24 : 0.84 + dryShift * 0.22
    const tintG = isGrass ? 0.88 + dryShift * 0.14 : 0.86 + dryShift * 0.14
    const tintB = isGrass ? 0.78 + dryShift * 0.14 : 0.78 + dryShift * 0.16

    return {
      x,
      y,
      z,
      rotY: rng() * Math.PI * 2,
      scale,
      tintR,
      tintG,
      tintB,
    }
  }

  // --- Thin instance application ---------------------------------

  /** Writes all precomputed transforms and natural per-instance colour tints. */
  private applyTransforms(mesh: Mesh, transforms: VegetationTransform[]): void {
    const n = transforms.length
    if (n <= 0) {
      mesh.thinInstanceCount = 0
      return
    }

    const matrices = new Float32Array(n * 16)
    const colors = new Float32Array(n * 4)
    const scratch = new Matrix()
    const rotQuat = new Quaternion()
    const scratchScale = new Vector3()
    const scratchPos = new Vector3()

    for (let i = 0; i < n; i++) {
      const t = transforms[i]
      if (!t) continue
      Quaternion.FromEulerAnglesToRef(0, t.rotY, 0, rotQuat)
      scratchScale.set(t.scale, t.scale, t.scale)
      scratchPos.set(t.x, t.y, t.z)
      Matrix.ComposeToRef(scratchScale, rotQuat, scratchPos, scratch)
      scratch.copyToArray(matrices, i * 16)

      const ci = i * 4
      colors[ci] = t.tintR
      colors[ci + 1] = t.tintG
      colors[ci + 2] = t.tintB
      colors[ci + 3] = 1
    }

    mesh.thinInstanceSetBuffer('matrix', matrices, 16, true)
    mesh.thinInstanceSetBuffer('color', colors, 4, true)
    mesh.thinInstanceCount = n
    mesh.thinInstanceRefreshBoundingInfo(true)
    mesh.freezeWorldMatrix()
  }
}
