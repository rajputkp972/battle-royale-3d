import {
  BaseTexture,
  Color3,
  Material,
  Matrix,
  Mesh,
  MeshBuilder,
  PBRMaterial,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexBuffer,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { AssetManager } from '../../core/AssetManager'
import { TextureCache } from '../../core/TextureCache'

/** Painted-plaster colours cycled across code-built houses. */
const HOUSE_PAINTS: readonly Color3[] = [
  new Color3(0.9, 0.87, 0.81), // warm plaster
  new Color3(0.91, 0.83, 0.62), // cream yellow
  new Color3(0.62, 0.76, 0.82), // sky blue
  new Color3(0.68, 0.76, 0.62), // sage green
  new Color3(0.8, 0.55, 0.43), // terracotta
  new Color3(0.86, 0.72, 0.67), // pale rose
  new Color3(0.7, 0.74, 0.78), // grey blue
  new Color3(0.87, 0.8, 0.65), // warm sand
]

/** Weathered natural stone/plaster tint for compound and village boundary walls. */
const BOUNDARY_WALL_PAINT = new Color3(0.58, 0.54, 0.48)

interface Opening {
  start: number
  end: number
  bottom: number
  top: number
}

interface BuildContext {
  scene: Scene
  walls: Mesh[]
  floors: Mesh[]
  roofs: Mesh[]
  wood: Mesh[]
  trims: Mesh[]
  stairs: Mesh[]
  rails: Mesh[]
  origin: Vector3
  rotY: number
}

interface WatchtowerSpot {
  x: number
  z: number
  rotY: number
  targetHeight: number
}

export class BuildingSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly boundaryWallsMesh: Mesh
  private readonly floorsMesh: Mesh
  private readonly roofsMesh: Mesh
  private readonly woodMesh: Mesh
  private readonly trimMesh: Mesh
  private readonly stairMesh: Mesh
  private readonly railMesh: Mesh
  private readonly containersMesh: Mesh
  private readonly runwayMesh: Mesh
  private readonly allTextures: Texture[] = []
  private readonly glbTextures = new Set<BaseTexture>()
  private readonly glbMatCache = new Map<PBRMaterial, StandardMaterial>()
  private readonly glbWrappers: TransformNode[] = []
  private readonly wallStuccoTex: Texture
  private readonly containerTex: Texture
  private readonly asphaltTex: Texture
  private readonly wtMeshes: Mesh[] = []
  private readonly wtMaterials: StandardMaterial[] = []
  private currentQuality: GraphicsQuality = 'medium'
  private disposed = false

  private readonly watchtowerSpots: WatchtowerSpot[] = [
    { x: 46, z: 48, rotY: -0.78, targetHeight: 16.37 },
    { x: -52, z: -32, rotY: 2.35, targetHeight: 16.37 },
    { x: -24, z: -76, rotY: 0.8, targetHeight: 16.37 },
    { x: 362, z: -42, rotY: 0.4, targetHeight: 16.37 },
    { x: 58, z: 362, rotY: -1.57, targetHeight: 16.37 },
    { x: -228, z: -286, rotY: 1.2, targetHeight: 16.37 },
  ]

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const stuccoTex = TextureCache.get(scene, '/assets/textures/wall.jpg', 1, 1)
    this.wallStuccoTex = stuccoTex
    this.allTextures.push(stuccoTex)

    const floorMat = new StandardMaterial('buildingConcreteFloorMat', scene)
    floorMat.diffuseTexture = stuccoTex
    floorMat.diffuseColor = new Color3(0.5, 0.48, 0.45)
    floorMat.emissiveColor = new Color3(0.05, 0.05, 0.05)
    floorMat.specularColor = new Color3(0.04, 0.04, 0.04)
    floorMat.freeze()

    const stairMat = new StandardMaterial('buildingStairConcreteMat', scene)
    stairMat.diffuseTexture = stuccoTex
    stairMat.diffuseColor = new Color3(0.41, 0.39, 0.36)
    stairMat.emissiveColor = new Color3(0.05, 0.05, 0.05)
    stairMat.specularColor = new Color3(0.04, 0.04, 0.04)
    stairMat.freeze()

    const roofTex = TextureCache.get(scene, '/assets/textures/roof.jpg', 1, 1)
    this.allTextures.push(roofTex)
    const roofMat = new StandardMaterial('buildingRoofTileMat', scene)
    roofMat.diffuseTexture = roofTex
    roofMat.diffuseColor = new Color3(0.9, 0.87, 0.84)
    roofMat.specularColor = new Color3(0.06, 0.06, 0.06)
    roofMat.freeze()

    const woodTex = TextureCache.get(scene, '/assets/textures/wood.jpg', 1, 1)
    this.allTextures.push(woodTex)
    const woodMat = new StandardMaterial('buildingWoodInteriorMat', scene)
    woodMat.diffuseTexture = woodTex
    woodMat.diffuseColor = new Color3(0.95, 0.88, 0.78)
    woodMat.emissiveColor = new Color3(0.11, 0.09, 0.065)
    woodMat.specularColor = new Color3(0.06, 0.06, 0.06)
    woodMat.freeze()

    const trimMat = new StandardMaterial('buildingArchitecturalTrimMat', scene)
    trimMat.diffuseTexture = woodTex
    trimMat.diffuseColor = new Color3(0.32, 0.27, 0.22)
    trimMat.emissiveColor = new Color3(0.04, 0.035, 0.03)
    trimMat.specularColor = new Color3(0.05, 0.05, 0.05)
    trimMat.freeze()

    const railMat = new StandardMaterial('buildingSteelRailMat', scene)
    railMat.diffuseColor = new Color3(0.24, 0.27, 0.3)
    railMat.emissiveColor = new Color3(0.04, 0.045, 0.05)
    railMat.specularColor = new Color3(0.25, 0.27, 0.3)
    railMat.specularPower = 48
    railMat.freeze()

    const containerTex = TextureCache.get(scene, '/assets/textures/container.jpg', 1, 1)
    this.containerTex = containerTex
    this.allTextures.push(containerTex)
    const containerMat = new StandardMaterial('shippingContainerMat', scene)
    containerMat.diffuseTexture = containerTex
    containerMat.diffuseColor = new Color3(0.92, 0.94, 0.96)
    containerMat.specularColor = new Color3(0.12, 0.12, 0.12)
    containerMat.freeze()

    const runwayTex = TextureCache.get(scene, '/assets/textures/asphalt.jpg', 1, 1)
    this.asphaltTex = runwayTex
    this.allTextures.push(runwayTex)
    const runwayMat = new StandardMaterial('airfieldRunwayMat', scene)
    runwayMat.diffuseTexture = runwayTex
    runwayMat.diffuseColor = new Color3(0.55, 0.57, 0.6)
    runwayMat.emissiveColor = new Color3(0.08, 0.08, 0.09)
    runwayMat.specularColor = new Color3(0.05, 0.05, 0.05)
    runwayMat.backFaceCulling = false
    runwayMat.zOffset = -2
    runwayMat.freeze()

    const boundaryParts: Mesh[] = []
    const floorParts: Mesh[] = []
    const roofParts: Mesh[] = []
    const woodParts: Mesh[] = []
    const trimParts: Mesh[] = []
    const stairParts: Mesh[] = []
    const railParts: Mesh[] = []
    const containerParts: Mesh[] = []
    const runwayParts: Mesh[] = []

    let houseIndex = 0
    const paintFor = (): Color3 => HOUSE_PAINTS[houseIndex++ % HOUSE_PAINTS.length]

    this.buildEastVillage(
      scene,
      boundaryParts,
      floorParts,
      roofParts,
      woodParts,
      trimParts,
      stairParts,
      railParts,
      paintFor,
    )
    this.buildSouthSupplyPort(
      scene,
      floorParts,
      roofParts,
      woodParts,
      trimParts,
      stairParts,
      railParts,
      containerParts,
      paintFor,
    )
    this.buildNorthWestAirfield(
      scene,
      boundaryParts,
      floorParts,
      roofParts,
      woodParts,
      trimParts,
      stairParts,
      railParts,
      runwayParts,
      paintFor,
    )
    this.buildCommandHqCompound(scene, boundaryParts, roofParts, woodParts, trimParts)
    this.buildFieldHuts(
      scene,
      floorParts,
      roofParts,
      woodParts,
      trimParts,
      stairParts,
      railParts,
      paintFor,
    )

    this.boundaryWallsMesh =
      Mesh.MergeMeshes(boundaryParts, true, true) ?? (boundaryParts[0] as Mesh)
    this.boundaryWallsMesh.material = this.weatheredWallMaterial(scene)
    this.boundaryWallsMesh.isPickable = true
    this.boundaryWallsMesh.freezeWorldMatrix()

    this.floorsMesh = Mesh.MergeMeshes(floorParts, true, true) ?? (floorParts[0] as Mesh)
    this.floorsMesh.material = floorMat
    this.floorsMesh.freezeWorldMatrix()

    this.roofsMesh = Mesh.MergeMeshes(roofParts, true, true) ?? (roofParts[0] as Mesh)
    this.roofsMesh.material = roofMat
    this.roofsMesh.freezeWorldMatrix()

    this.woodMesh = Mesh.MergeMeshes(woodParts, true, true) ?? (woodParts[0] as Mesh)
    this.woodMesh.material = woodMat
    this.woodMesh.freezeWorldMatrix()

    this.trimMesh = Mesh.MergeMeshes(trimParts, true, true) ?? (trimParts[0] as Mesh)
    this.trimMesh.material = trimMat
    this.trimMesh.freezeWorldMatrix()

    this.stairMesh = Mesh.MergeMeshes(stairParts, true, true) ?? (stairParts[0] as Mesh)
    this.stairMesh.material = stairMat
    this.stairMesh.freezeWorldMatrix()

    this.railMesh = Mesh.MergeMeshes(railParts, true, true) ?? (railParts[0] as Mesh)
    this.railMesh.material = railMat
    this.railMesh.freezeWorldMatrix()

    this.containersMesh =
      Mesh.MergeMeshes(containerParts, true, true) ?? (containerParts[0] as Mesh)
    this.containersMesh.material = containerMat
    this.containersMesh.freezeWorldMatrix()

    this.runwayMesh = Mesh.MergeMeshes(runwayParts, true, true) ?? (runwayParts[0] as Mesh)
    this.runwayMesh.material = runwayMat
    this.runwayMesh.isPickable = false
    this.runwayMesh.freezeWorldMatrix()

    for (const staticMesh of [
      this.boundaryWallsMesh,
      this.floorsMesh,
      this.roofsMesh,
      this.woodMesh,
      this.trimMesh,
      this.stairMesh,
      this.railMesh,
      this.containersMesh,
      this.runwayMesh,
    ]) {
      staticMesh.computeWorldMatrix(true)
      staticMesh.refreshBoundingInfo(true)
      staticMesh.doNotSyncBoundingInfo = true
      staticMesh.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY
    }

    // Tactical Military Watchtowers built directly in code (5 merged draw calls across all 6 towers,
    // ~85% fewer triangles than watchtower-new.glb, solid cover walls, zero sky gaps, zero trapped rails).
    this.buildTacticalWatchtowers(scene)

    void this.loadGlbBuildings(scene, railMat)
  }

  setQuality(quality: GraphicsQuality): void {
    this.currentQuality = quality
    const q = quality.toLowerCase()
    const aniso = q === 'low' ? 1 : q === 'medium' ? 4 : 8
    for (const tex of this.allTextures) {
      tex.anisotropicFilteringLevel = aniso
    }
    for (const tex of this.glbTextures) {
      tex.anisotropicFilteringLevel = aniso
    }
    this.containersMesh.setEnabled(true)
  }

  dispose(): void {
    this.disposed = true
    for (const w of this.glbWrappers) {
      if (!w.isDisposed()) w.dispose()
    }
    this.glbWrappers.length = 0
    for (const std of this.glbMatCache.values()) {
      std.dispose(false, false)
    }
    this.glbMatCache.clear()
    for (const tex of this.glbTextures) {
      if (!this.allTextures.includes(tex as Texture)) {
        tex.dispose()
      }
    }
    this.glbTextures.clear()
    const meshes = [
      this.boundaryWallsMesh,
      this.floorsMesh,
      this.roofsMesh,
      this.woodMesh,
      this.trimMesh,
      this.stairMesh,
      this.railMesh,
      this.containersMesh,
      this.runwayMesh,
    ]
    for (const m of meshes) {
      const mat = m.material
      if (!m.isDisposed()) m.dispose()
      if (mat) mat.dispose(false, false)
    }
    for (const m of this.wtMeshes) {
      if (!m.isDisposed()) m.dispose()
    }
    this.wtMeshes.length = 0
    for (const mat of this.wtMaterials) {
      mat.dispose(false, false)
    }
    this.wtMaterials.length = 0
    this.allTextures.length = 0
  }

  private async loadGlbBuildings(
    scene: Scene,
    railMat: StandardMaterial,
  ): Promise<void> {
    const assets = AssetManager.forScene(scene)
    const folder = '/assets/buildings/'

    const placements: Array<{
      file: string
      x: number
      z: number
      rotY: number
      targetHeight: number
    }> = [
      { file: 'factory.glb', x: 34, z: -72, rotY: 0, targetHeight: 18.3 },
      { file: 'colourfull_house.glb', x: -48, z: -64, rotY: 1.57, targetHeight: 10.58 },
      { file: 'colourfull_house.glb', x: 56, z: 24, rotY: -1.57, targetHeight: 10.58 },
      { file: 'colourfull_house.glb', x: 358, z: -18, rotY: 1.57, targetHeight: 10.58 },
      { file: 'colourfull_house.glb', x: 424, z: -58, rotY: 0, targetHeight: 10.58 },
      { file: 'colourfull_house.glb', x: -54, z: 352, rotY: 1.57, targetHeight: 10.58 },
      { file: 'colourfull_house.glb', x: -265, z: -256, rotY: 0.25, targetHeight: 10.58 },
      { file: '2_manjil_house.glb', x: 74, z: -68, rotY: -1.57, targetHeight: 9.2 },
      { file: '2_manjil_house.glb', x: 56, z: -18, rotY: -1.57, targetHeight: 9.2 },
      { file: '2_manjil_house.glb', x: 454, z: -18, rotY: -1.57, targetHeight: 9.2 },
      { file: '2_manjil_house.glb', x: 396, z: 64, rotY: 3.14, targetHeight: 9.2 },
      { file: '2_manjil_house.glb', x: 32, z: 352, rotY: -1.57, targetHeight: 9.2 },
      { file: '2_manjil_house.glb', x: -302, z: -262, rotY: 0.25, targetHeight: 9.2 },
      { file: 'village_house.glb', x: 352, z: 22, rotY: 1.57, targetHeight: 8.02 },
      { file: 'village_house.glb', x: 456, z: 24, rotY: -1.57, targetHeight: 8.02 },
      { file: 'village_house.glb', x: 438, z: 68, rotY: 3.14, targetHeight: 8.02 },
      { file: 'village_house.glb', x: 185, z: -26, rotY: 0, targetHeight: 8.02 },
      { file: 'village_house.glb', x: -185, z: -26, rotY: 0, targetHeight: 8.02 },
      { file: 'village_house.glb', x: -26, z: 215, rotY: 1.57, targetHeight: 8.02 },
      { file: 'house.glb', x: -56, z: 22, rotY: 1.57, targetHeight: 7.44 },
      { file: 'house.glb', x: 24, z: 58, rotY: 3.14, targetHeight: 7.44 },
      { file: 'house.glb', x: 404, z: 84, rotY: 3.14, targetHeight: 7.44 },
      { file: 'house.glb', x: -22, z: 348, rotY: 0, targetHeight: 7.44 },
      { file: 'house.glb', x: 205, z: 24, rotY: 3.14, targetHeight: 7.44 },
      { file: 'house.glb', x: -195, z: 24, rotY: 3.14, targetHeight: 7.44 },
    ]

    await Promise.all(
      placements.map(async (p) => {
        const gy = this.getHeightAt(p.x, p.z) + 0.05
        const wrapper = await assets.placeModel(
          folder,
          p.file,
          new Vector3(p.x, gy, p.z),
          p.rotY,
          { targetHeight: p.targetHeight, fixPbrMaterials: true, keepOriginY: true },
        )
        if (!wrapper) return
        if (this.disposed) {
          wrapper.dispose()
          return
        }

        if (p.file === 'factory.glb') {
          this.upgradeFactoryGlb(scene, wrapper, railMat)
        } else {
          this.openGlbDoors(wrapper)
          if (p.file === 'village_house.glb') {
            this.removeVillageWindowCrossBars(wrapper)
            this.removeVillageHouseGreenery(wrapper)
          } else if (p.file === 'colourfull_house.glb') {
            this.separateColourfullHouseSeams(wrapper)
          }
        }

        this.convertGlbMaterialsToFastStandard(scene, wrapper)
        this.glbWrappers.push(wrapper)

        wrapper.computeWorldMatrix(true)
        for (const m of wrapper.getChildMeshes(false)) {
          if (!m.isEnabled()) continue
          m.computeWorldMatrix(true)
          m.refreshBoundingInfo({})
          m.freezeWorldMatrix()
          m.doNotSyncBoundingInfo = true
          m.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY
        }
      }),
    )
  }

  /**
   * Converts heavy GLB PBRMaterials to lightweight shared frozen StandardMaterials
   * for much faster mobile shading (Realme C21Y), while preserving exact geometry,
   * textures, culling, alpha modes, and collisions.
   */
  private convertGlbMaterialsToFastStandard(scene: Scene, wrapper: TransformNode): void {
    const aniso =
      this.currentQuality === 'low' ? 1 : this.currentQuality === 'medium' ? 4 : 8
    const keptTextures = new Set<BaseTexture>(this.allTextures)
    for (const std of this.glbMatCache.values()) {
      if (std.diffuseTexture) keptTextures.add(std.diffuseTexture)
    }

    const oldPbrMats = new Set<PBRMaterial>()
    for (const m of wrapper.getChildMeshes(false)) {
      if (!(m.material instanceof PBRMaterial)) continue
      const pbr = m.material
      oldPbrMats.add(pbr)

      let std = this.glbMatCache.get(pbr)
      if (!std) {
        std = new StandardMaterial(`${pbr.name}_fast`, scene)
        const base = pbr.albedoColor ? pbr.albedoColor.clone() : Color3.White()
        std.diffuseColor = base
        // Subtle bounce fill keeps shadowed building sides readable without pitch-black walls
        std.emissiveColor = new Color3(base.r * 0.14, base.g * 0.14, base.b * 0.14)
        std.specularColor = new Color3(0.05, 0.05, 0.05)
        std.backFaceCulling = pbr.backFaceCulling

        if (pbr.albedoTexture) {
          std.diffuseTexture = pbr.albedoTexture
          std.diffuseTexture.anisotropicFilteringLevel = aniso
          this.glbTextures.add(pbr.albedoTexture)
          keptTextures.add(pbr.albedoTexture)
        }

        if (pbr.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHATEST) {
          std.transparencyMode = Material.MATERIAL_ALPHATEST
          std.alphaCutOff = pbr.alphaCutOff
          if (std.diffuseTexture) {
            std.diffuseTexture.hasAlpha = true
            std.useAlphaFromDiffuseTexture = true
          }
        } else if (pbr.transparencyMode === PBRMaterial.PBRMATERIAL_ALPHABLEND) {
          std.transparencyMode = Material.MATERIAL_ALPHABLEND
          std.alpha = pbr.alpha
        } else if (pbr.alpha < 0.99) {
          std.alpha = pbr.alpha
        }

        std.freeze()
        this.glbMatCache.set(pbr, std)
      }
      m.material = std
    }

    // Free unused extra PBR textures (normal/metallic/roughness maps) from GPU VRAM
    for (const pbr of oldPbrMats) {
      for (const tex of pbr.getActiveTextures()) {
        if (!keptTextures.has(tex)) {
          tex.dispose()
        }
      }
    }
  }

  /** Removes the low-poly green shrub/plant mesh baked inside village_house.glb courtyards. */
  private removeVillageHouseGreenery(wrapper: TransformNode): void {
    for (const m of [...wrapper.getChildMeshes(false)]) {
      const lower = m.name.toLowerCase()
      if (lower.includes('green') || lower.includes('bush') || lower.includes('plant')) {
        m.dispose(false, false)
      }
    }
  }

  /** Removes the iron window cross-bar triangles (z > 4.0) in village_house.glb so windows are open. */
  private removeVillageWindowCrossBars(wrapper: TransformNode): void {
    for (const m of wrapper.getChildMeshes(false)) {
      if (!(m instanceof Mesh)) continue
      if (!m.name.toLowerCase().includes('metal')) continue
      const positions = m.getVerticesData(VertexBuffer.PositionKind)
      const indices = m.getIndices()
      if (!positions || !indices) continue

      const kept: number[] = []
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const a = indices[i] ?? 0
        const b = indices[i + 1] ?? 0
        const c = indices[i + 2] ?? 0
        const za = positions[a * 3 + 2] ?? 0
        const zb = positions[b * 3 + 2] ?? 0
        const zc = positions[c * 3 + 2] ?? 0
        // Boxes 0..8 sit at z = 5.36..5.40 (window bars); keep porch hardware (z < 0).
        if (za > 4.0 || zb > 4.0 || zc > 4.0) continue
        kept.push(a, b, c)
      }
      if (kept.length !== indices.length) {
        m.setIndices(kept)
      }
    }
  }

  /** Prevents coplanar red/blue Z-fighting at x = 0 inside colourfull_house.glb. */
  private separateColourfullHouseSeams(wrapper: TransformNode): void {
    for (const m of wrapper.getChildMeshes(false)) {
      const n = m.name.toLowerCase()
      if (n.includes('redwalls')) {
        m.position.x -= 0.008
      } else if (n.includes('bluewalls')) {
        m.position.x += 0.008
      }
    }
  }

  /**
   * Fixes stretched/low-res factory.glb textures with crisp 1024px world-UV tiling
   * and attaches solid iron stair railings on both sides of both interior factory stairs.
   */
  private upgradeFactoryGlb(
    scene: Scene,
    wrapper: TransformNode,
    railMat: StandardMaterial,
  ): void {
    const wallTex = this.wallStuccoTex
    const asphaltTex = this.asphaltTex
    const containerTex = this.containerTex

    for (const m of wrapper.getChildMeshes(false)) {
      if (!(m instanceof Mesh)) continue
      this.scaleBoxUVsToWorld(m, 0.38)

      if (m.material instanceof PBRMaterial) {
        const mn = m.name.toLowerCase()
        if (mn.includes('concrete')) {
          m.material.albedoTexture = wallTex
          m.material.albedoColor = new Color3(0.76, 0.74, 0.7)
          m.material.metallic = 0
          m.material.roughness = 0.88
        } else if (mn.includes('asphalt')) {
          m.material.albedoTexture = asphaltTex
          m.material.albedoColor = new Color3(0.62, 0.63, 0.65)
          m.material.metallic = 0
          m.material.roughness = 0.9
        } else if (mn.includes('redcontainer')) {
          m.material.albedoTexture = containerTex
          m.material.albedoColor = new Color3(0.86, 0.28, 0.24)
          m.material.metallic = 0.15
          m.material.roughness = 0.78
        }
      }
    }

    const offsetNode = wrapper.getChildren()[0]
    if (!(offsetNode instanceof TransformNode)) return

    // Both factory stair flights run from (z = 1.76, y = 0.15) up to (z = -4.00, y = 4.60).
    // Stair X bounds: left flight [-17.50..-15.30], right flight [15.30..17.50].
    const railParts: Mesh[] = []
    const addSlopedRail = (rx: number): void => {
      const z0 = 1.76
      const y0 = 0.15
      const z1 = -4.0
      const y1 = 4.6
      const dz = z1 - z0
      const dy = y1 - y0
      const len = Math.hypot(dz, dy)
      const pitch = Math.atan2(dy, Math.abs(dz))
      const cz = (z0 + z1) * 0.5
      const cy = (y0 + y1) * 0.5

      for (const hOff of [0.55, 1.02]) {
        const bar = MeshBuilder.CreateBox(
          'factoryStairBar',
          { width: 0.08, height: 0.08, depth: len + 0.15 },
          scene,
        )
        bar.bakeTransformIntoVertices(
          Matrix.Compose(
            Vector3.One(),
            Quaternion.FromEulerAngles(pitch, 0, 0),
            new Vector3(rx, cy + hOff, cz),
          ),
        )
        railParts.push(bar)
      }

      const posts = 5
      for (let i = 0; i < posts; i++) {
        const t = i / (posts - 1)
        const pz = z0 + dz * t
        const py = y0 + dy * t
        const post = MeshBuilder.CreateBox(
          'factoryStairPost',
          { width: 0.09, height: 1.08, depth: 0.09 },
          scene,
        )
        post.bakeTransformIntoVertices(Matrix.Translation(rx, py + 0.52, pz))
        railParts.push(post)
      }
    }

    addSlopedRail(-17.46)
    addSlopedRail(-15.34)
    addSlopedRail(15.34)
    addSlopedRail(17.46)

    const merged = Mesh.MergeMeshes(railParts, true, true)
    if (merged) {
      merged.name = 'factoryStairRailings'
      merged.material = railMat
      merged.parent = offsetNode
      merged.isPickable = true
      merged.checkCollisions = true
    }
  }

  /**
   * Builds all 6 Tactical Military Watchtowers procedurally and merges them into
   * 5 shared frozen meshes (concrete, treads, steel frame/rails, armor cover walls, roof).
   * Designed from scratch for real Battle Royale gameplay:
   *  - Open ground shelter underneath (no low X-bracing trap!) with deep footings on slopes.
   *  - Gentle switchback staircase (slope 0.85 << maxSlope 1.20) with smooth ramp collisions.
   *  - Wide 1.80m clear doorway straight onto the upper deck (ZERO rails blocking entry).
   *  - 360° solid chest-high sniper parapet (1.06m) for real crouch-and-peek cover.
   *  - Solid armored guard cabin with wide open window slots (zero iron cage bars/"sariye").
   *  - Thick pitched gable roof with ridge cap & closed gable walls (zero sky gaps/stripes).
   */
  private buildTacticalWatchtowers(scene: Scene): void {
    // Reuse shared cached textures (0 extra downloads, 0 extra VRAM) with crisp military-base contrast
    // so the blue SWAT character stands out sharply against every surface.
    const roofTex = TextureCache.get(scene, '/assets/textures/roof.jpg', 1, 1)

    const concreteMat = new StandardMaterial('wtConcreteMat', scene)
    concreteMat.diffuseTexture = this.wallStuccoTex
    concreteMat.diffuseColor = new Color3(0.84, 0.81, 0.74)
    concreteMat.emissiveColor = new Color3(0.08, 0.076, 0.07)
    concreteMat.specularColor = new Color3(0.04, 0.04, 0.04)
    concreteMat.freeze()

    const stepMat = new StandardMaterial('wtStepMat', scene)
    stepMat.diffuseTexture = this.wallStuccoTex
    stepMat.diffuseColor = new Color3(0.64, 0.62, 0.56)
    stepMat.emissiveColor = new Color3(0.06, 0.058, 0.052)
    stepMat.specularColor = new Color3(0.05, 0.05, 0.05)
    stepMat.freeze()

    const steelMat = new StandardMaterial('wtSteelFrameMat', scene)
    steelMat.diffuseColor = new Color3(0.24, 0.27, 0.26)
    steelMat.emissiveColor = new Color3(0.036, 0.04, 0.038)
    steelMat.specularColor = new Color3(0.26, 0.28, 0.26)
    steelMat.specularPower = 36
    steelMat.freeze()

    const armorMat = new StandardMaterial('wtArmorWallMat', scene)
    armorMat.diffuseTexture = this.wallStuccoTex
    armorMat.diffuseColor = new Color3(0.72, 0.74, 0.58) // warm military khaki-olive (high contrast vs blue SWAT)
    armorMat.emissiveColor = new Color3(0.072, 0.074, 0.058)
    armorMat.specularColor = new Color3(0.05, 0.05, 0.05)
    armorMat.freeze()

    const roofMat = new StandardMaterial('wtRoofMetalMat', scene)
    roofMat.diffuseTexture = roofTex
    roofMat.diffuseColor = new Color3(0.72, 0.56, 0.46) // weathered military rust-slate
    roofMat.emissiveColor = new Color3(0.065, 0.05, 0.042)
    roofMat.specularColor = new Color3(0.12, 0.11, 0.1)
    roofMat.specularPower = 24
    roofMat.freeze()

    this.wtMaterials.push(concreteMat, stepMat, steelMat, armorMat, roofMat)

    const concreteParts: Mesh[] = []
    const stepParts: Mesh[] = []
    const steelParts: Mesh[] = []
    const armorParts: Mesh[] = []
    const roofParts: Mesh[] = []

    const midY = 4.4
    const deckY = 8.8
    const eaveY = 11.75
    const ridgeY = 13.45

    const createGablePrism = (
      name: string,
      halfW: number,
      baseY: number,
      peakY: number,
      zCenter: number,
      thick: number,
      worldMat: Matrix,
    ): Mesh => {
      const z0 = zCenter - thick * 0.5
      const z1 = zCenter + thick * 0.5
      const positions = [
        // Front face (z0)
        -halfW, baseY, z0, halfW, baseY, z0, 0, peakY, z0,
        // Back face (z1)
        halfW, baseY, z1, -halfW, baseY, z1, 0, peakY, z1,
        // Left slope
        -halfW, baseY, z1, -halfW, baseY, z0, 0, peakY, z0, 0, peakY, z1,
        // Right slope
        halfW, baseY, z0, halfW, baseY, z1, 0, peakY, z1, 0, peakY, z0,
        // Bottom face
        -halfW, baseY, z0, -halfW, baseY, z1, halfW, baseY, z1, halfW, baseY, z0,
      ]
      const indices = [
        0, 1, 2,
        3, 4, 5,
        6, 7, 8, 6, 8, 9,
        10, 11, 12, 10, 12, 13,
        14, 15, 16, 14, 16, 17,
      ]
      const uvs: number[] = []
      for (let i = 0; i < positions.length; i += 3) {
        uvs.push((positions[i] ?? 0) * 0.45, (positions[i + 1] ?? 0) * 0.45)
      }
      const normals: number[] = []
      VertexData.ComputeNormals(positions, indices, normals)
      const vd = new VertexData()
      vd.positions = positions
      vd.indices = indices
      vd.normals = normals
      vd.uvs = uvs
      const m = new Mesh(name, scene)
      vd.applyToMesh(m)
      m.bakeTransformIntoVertices(worldMat)
      return m
    }

    for (let tIdx = 0; tIdx < this.watchtowerSpots.length; tIdx++) {
      const wt = this.watchtowerSpots[tIdx]
      if (!wt) continue
      const gy = this.getHeightAt(wt.x, wt.z) + 0.04
      const worldMat = Matrix.Compose(
        Vector3.One(),
        Quaternion.FromEulerAngles(0, wt.rotY, 0),
        new Vector3(wt.x, gy, wt.z),
      )

      const addBox = (
        list: Mesh[],
        w: number,
        h: number,
        d: number,
        x: number,
        y: number,
        z: number,
        rotX = 0,
        rotZ = 0,
      ): void => {
        const b = MeshBuilder.CreateBox('wtPart', { width: w, height: h, depth: d }, scene)
        const local =
          rotX === 0 && rotZ === 0
            ? Matrix.Translation(x, y, z)
            : Matrix.Compose(
                Vector3.One(),
                Quaternion.FromEulerAngles(rotX, 0, rotZ),
                new Vector3(x, y, z),
              )
        b.bakeTransformIntoVertices(local.multiply(worldMat))
        this.scaleBoxUVsToWorld(b, 0.45)
        list.push(b)
      }

      const addDiagBeam = (
        x1: number,
        y1: number,
        z1: number,
        x2: number,
        y2: number,
        z2: number,
        thick: number,
      ): void => {
        const p1 = new Vector3(x1, y1, z1)
        const p2 = new Vector3(x2, y2, z2)
        const dir = p2.subtract(p1)
        const len = dir.length()
        if (len < 0.05) return
        const mid = p1.add(p2).scale(0.5)
        const b = MeshBuilder.CreateBox('wtBrace', { width: thick, height: thick, depth: len }, scene)
        const nd = dir.scale(1 / len)
        const yaw = Math.atan2(nd.x, nd.z)
        const pitch = -Math.asin(Math.max(-1, Math.min(1, nd.y)))
        const q = Quaternion.RotationYawPitchRoll(yaw, pitch, 0)
        b.bakeTransformIntoVertices(Matrix.Compose(Vector3.One(), q, mid).multiply(worldMat))
        steelParts.push(b)
      }

      // 1. Deep concrete foundation footings & walkable ground floor pad (no low cross-beams!)
      for (const fx of [-2.65, 2.65]) {
        for (const fz of [-2.65, 2.65]) {
          addBox(concreteParts, 1.02, 3.35, 1.02, fx, -1.525, fz)
        }
      }
      addBox(concreteParts, 4.9, 3.05, 4.9, 0, -1.505, 0)

      // 2. Heavy steel corner columns & upper-tier structural girders/X-bracing
      const colH = deckY - 0.16 - 0.15
      const colCY = 0.15 + colH * 0.5
      for (const fx of [-2.65, 2.65]) {
        for (const fz of [-2.65, 2.65]) {
          addBox(steelParts, 0.36, colH, 0.36, fx, colCY, fz)
        }
      }
      // Mid-level girders (Y = 4.30 -> wide 4.16m clear walking headroom underneath!)
      for (const gyLevel of [4.3, 8.34]) {
        addBox(steelParts, 4.92, 0.28, 0.22, 0, gyLevel, -2.65)
        addBox(steelParts, 4.92, 0.28, 0.22, 0, gyLevel, 2.65)
        addBox(steelParts, 0.22, 0.28, 4.92, -2.65, gyLevel, 0)
        addBox(steelParts, 0.22, 0.28, 4.92, 2.65, gyLevel, 0)
      }
      // Upper-tier X-bracing strictly above head height (Y = 4.44 .. 8.20)
      for (const sideZ of [-2.65, 2.65]) {
        addDiagBeam(-2.5, 4.44, sideZ, 2.5, 8.2, sideZ, 0.14)
        addDiagBeam(2.5, 4.44, sideZ, -2.5, 8.2, sideZ, 0.14)
      }
      for (const sideX of [-2.65, 2.65]) {
        addDiagBeam(sideX, 4.44, -2.5, sideX, 8.2, 2.5, 0.14)
        addDiagBeam(sideX, 4.44, 2.5, sideX, 8.2, -2.5, 0.14)
      }

      // 3. Upper Sniper Deck slab (6.4m x 6.4m, top surface flush at Y = 8.80)
      addBox(concreteParts, 6.4, 0.32, 6.4, 0, deckY - 0.16, 0)

      // 4. Solid 360° Chest-High Sniper Cover Parapet (1.06m tall + top cap; open 1.80m East doorway!)
      const addParapet = (w: number, d: number, x: number, z: number): void => {
        addBox(armorParts, w, 1.06, d, x, deckY + 0.53, z)
        // Coping cap along top edge for crisp military silhouette
        const cw = w > d ? w : w + 0.08
        const cd = d >= w ? d : d + 0.08
        addBox(steelParts, cw, 0.08, cd, x, deckY + 1.1, z)
      }
      // West (-X) full cover wall
      addParapet(0.24, 6.36, -3.06, 0)
      // North (-Z) full cover wall
      addParapet(5.88, 0.24, 0, -3.06)
      // South (+Z) full cover wall
      addParapet(5.88, 0.24, 0, 3.06)
      // East (+X) split around OPEN 1.80m stair doorway (Z = -0.20 .. +1.60)
      addParapet(0.24, 2.98, 3.06, -1.69) // Z = -3.18 .. -0.20
      addParapet(0.24, 1.58, 3.06, 2.39) // Z = +1.60 .. +3.18

      // Corner structural roof columns (standing on parapet caps -> huge 360° clear firing gaps!)
      const roofColH = eaveY + 0.26 - (deckY + 1.14)
      const roofColCY = deckY + 1.14 + roofColH * 0.5
      for (const px of [-3.04, 3.04]) {
        for (const pz of [-3.04, 3.04]) {
          addBox(steelParts, 0.22, roofColH, 0.22, px, roofColCY, pz)
        }
      }

      // 5. Solid Armored Inner Guard Cabin (3.10m x 3.10m -> wide 1.39m catwalk all around!)
      //    NO iron cage bars ("sariye"): solid lower cover + wide open sniper windows + East doorway.
      const cabHalf = 1.55
      const cabT = 0.2
      const cabH = eaveY - deckY // 2.95m (8.80 .. 11.75)
      const winBot = deckY + 1.12 // 9.92 (crouch cover inside cabin!)
      const winTop = deckY + 2.38 // 11.18 (clear 1.26m tall horizontal shooting slit!)
      const headerH = eaveY - winTop // 0.57m
      const headerCY = winTop + headerH * 0.5
      const sillH = winBot - deckY // 1.12m
      const sillCY = deckY + sillH * 0.5
      const winH = winTop - winBot
      const winCY = (winBot + winTop) * 0.5

      // Helper: solid wall along X (fixed Z) with centered 1.60m open window
      const addCabinWallZ = (zPos: number): void => {
        addBox(armorParts, cabHalf * 2, sillH, cabT, 0, sillCY, zPos)
        addBox(armorParts, cabHalf * 2, headerH, cabT, 0, headerCY, zPos)
        addBox(armorParts, 0.75, winH, cabT, -1.175, winCY, zPos)
        addBox(armorParts, 0.75, winH, cabT, 1.175, winCY, zPos)
        // Window sill steel trim
        addBox(steelParts, 1.6, 0.06, cabT + 0.08, 0, winBot + 0.03, zPos)
      }
      addCabinWallZ(-cabHalf + cabT * 0.5)
      addCabinWallZ(cabHalf - cabT * 0.5)

      // West (-X) cabin wall with centered 1.60m open window
      const westX = -cabHalf + cabT * 0.5
      addBox(armorParts, cabT, sillH, cabHalf * 2 - cabT * 2, westX, sillCY, 0)
      addBox(armorParts, cabT, headerH, cabHalf * 2 - cabT * 2, westX, headerCY, 0)
      addBox(armorParts, cabT, winH, 0.55, westX, winCY, -1.075)
      addBox(armorParts, cabT, winH, 0.55, westX, winCY, 1.075)
      addBox(steelParts, cabT + 0.08, 0.06, 1.6, westX, winBot + 0.03, 0)

      // East (+X) cabin wall with wide 1.40m OPEN doorway (Z = -0.20 .. +1.20)
      // aligned directly with stair top landing entry!
      const eastX = cabHalf - cabT * 0.5
      addBox(armorParts, cabT, cabH, 1.15, eastX, deckY + cabH * 0.5, -0.775) // Z = -1.35 .. -0.20
      addBox(armorParts, cabT, cabH, 0.15, eastX, deckY + cabH * 0.5, 1.275) // Z = +1.20 .. +1.35
      addBox(armorParts, cabT, headerH, 1.4, eastX, headerCY, 0.5) // lintel over doorway

      // Subtle structural tie-beams supporting pitched roof at eave level
      addBox(steelParts, 6.28, 0.22, 0.24, 0, eaveY + 0.05, -3.04)
      addBox(steelParts, 6.28, 0.22, 0.24, 0, eaveY + 0.05, 3.04)
      addBox(steelParts, 0.22, 0.22, 5.84, -3.04, eaveY + 0.05, 0)
      addBox(steelParts, 0.22, 0.22, 5.84, 3.04, eaveY + 0.05, 0)

      // 6. Solid Pitched Gable Roof (ZERO sky-blue peak gap, ZERO z-fighting stripes!)
      const halfSpan = 3.72
      const roofDepth = 7.46
      const rise = ridgeY - eaveY // 1.70m
      const ang = Math.atan2(rise, halfSpan)
      const slopeLen = Math.hypot(halfSpan, rise) + 0.14
      const roofT = 0.18
      const sinA = Math.sin(ang)
      const cosA = Math.cos(ang)
      const midRoofY = (eaveY + ridgeY) * 0.5
      // Right (+X) slope tilts down toward +X (Babylon RotZ = -ang)
      addBox(
        roofParts,
        slopeLen,
        roofT,
        roofDepth,
        halfSpan * 0.5 - sinA * roofT * 0.5,
        midRoofY - cosA * roofT * 0.5,
        0,
        0,
        -ang,
      )
      // Left (-X) slope tilts down toward -X (Babylon RotZ = +ang)
      addBox(
        roofParts,
        slopeLen,
        roofT,
        roofDepth,
        -halfSpan * 0.5 + sinA * roofT * 0.5,
        midRoofY - cosA * roofT * 0.5,
        0,
        0,
        ang,
      )
      // Solid peak ridge cap beam sealing the two slopes seamlessly
      addBox(steelParts, 0.44, 0.2, roofDepth + 0.08, 0, ridgeY - 0.03, 0)
      // Solid closed triangular gable end walls at Z = ±3.04 (zero skylight leak!)
      armorParts.push(createGablePrism('wtGableN', 3.12, eaveY + 0.08, ridgeY - 0.08, -3.04, 0.2, worldMat))
      armorParts.push(createGablePrism('wtGableS', 3.12, eaveY + 0.08, ridgeY - 0.08, 3.04, 0.2, worldMat))

      // 7. Gentle Wide Switchback Staircase (slope = 4.40 / 5.20 = 0.85 << maxSlope 1.20)
      //    Walk smoothly up without jumping straight through the open 1.80m East doorway!
      const buildFlight = (
        centerX: number,
        width: number,
        zStart: number,
        yStart: number,
        zEnd: number,
        yEnd: number,
        steps: number,
      ): void => {
        const dz = zEnd - zStart
        const dy = yEnd - yStart
        const sLen = Math.hypot(dz, dy)
        const dirSign = dz >= 0 ? 1 : -1
        const absAng = Math.atan2(dy, Math.abs(dz))
        const pitch = -dirSign * absAng
        const plateT = 0.18
        const midZ = (zStart + zEnd) * 0.5
        const midFlightY = (yStart + yEnd) * 0.5
        const cosP = Math.cos(absAng)
        const sinP = Math.sin(absAng)

        // Solid walkable carriage ramp (aligned flush at top surface)
        addBox(
          concreteParts,
          width,
          plateT,
          sLen + 0.16,
          centerX,
          midFlightY - plateT * 0.5 * cosP,
          midZ + dirSign * plateT * 0.5 * sinP,
          pitch,
        )

        // Non-pickable crisp horizontal visual step treads
        const treadD = Math.abs(dz) / steps + 0.04
        for (let i = 1; i <= steps; i++) {
          const t = i / steps
          const sy = yStart + dy * t
          const sz = zStart + dz * t - dirSign * (Math.abs(dz) / steps) * 0.5
          addBox(stepParts, width - 0.12, 0.08, treadD, centerX, sy - 0.04, sz)
        }

        // Steel side stringers, SOLID armored guard panels (stops sprinting pass-through 100%)
        // and sturdy top coping handrails on both sides of the flight.
        for (const sx of [centerX - width * 0.5 + 0.06, centerX + width * 0.5 - 0.06]) {
          addBox(steelParts, 0.1, 0.24, sLen + 0.2, sx, midFlightY - 0.06, midZ, pitch)
          addBox(armorParts, 0.12, 0.94, sLen + 0.16, sx, midFlightY + 0.51, midZ, pitch)
          addBox(steelParts, 0.15, 0.08, sLen + 0.22, sx, midFlightY + 1.01, midZ, pitch)
          for (let p = 0; p <= 4; p++) {
            const pt = p / 4
            addBox(steelParts, 0.14, 1.08, 0.14, sx, yStart + dy * pt + 0.5, zStart + dz * pt)
          }
        }
      }

      // Ground entry concrete pad (buried deep to Y = -3.0 + gentle apron on front)
      addBox(concreteParts, 2.2, 3.04, 1.9, 5.85, -1.52, 0.65)
      addBox(concreteParts, 2.2, 0.26, 1.6, 5.85, -0.34, 2.25, 0.36)

      // Lower flight: X = 5.00..6.70, Z = -0.25 (Y=0) -> Z = -5.45 (Y=4.40)
      buildFlight(5.85, 1.7, -0.25, 0, -5.45, midY, 18)

      // Wide mid-landing: X = 3.15..6.75, Z = -7.25..-5.45 (Y=4.40)
      addBox(concreteParts, 3.6, 0.26, 1.8, 4.95, midY - 0.13, -6.35)
      // Mid-landing deep support pillars
      for (const px of [3.3, 6.6]) {
        for (const pz of [-7.1, -5.6]) {
          addBox(steelParts, 0.2, midY + 3.0, 0.2, px, (midY - 3.0) * 0.5, pz)
        }
      }
      // Mid-landing SOLID outer guard panels (-Z, +X, -X; +Z opens cleanly onto both flights!)
      addBox(armorParts, 3.6, 0.96, 0.14, 4.95, midY + 0.48, -7.19)
      addBox(steelParts, 3.68, 0.08, 0.18, 4.95, midY + 1.0, -7.19)
      addBox(armorParts, 0.14, 0.96, 1.8, 6.69, midY + 0.48, -6.35)
      addBox(steelParts, 0.18, 0.08, 1.88, 6.69, midY + 1.0, -6.35)
      addBox(armorParts, 0.14, 0.96, 1.8, 3.21, midY + 0.48, -6.35)
      addBox(steelParts, 0.18, 0.08, 1.88, 3.21, midY + 1.0, -6.35)
      for (const px of [3.21, 4.95, 6.69]) {
        addBox(steelParts, 0.16, 1.08, 0.16, px, midY + 0.52, -7.19)
      }

      // Upper flight: X = 3.20..4.90, Z = -5.45 (Y=4.40) -> Z = -0.25 (Y=8.80)
      buildFlight(4.05, 1.7, -5.45, midY, -0.25, deckY, 18)

      // Top entry landing: flush with East parapet open doorway (Z = -0.20..+1.60, Y = 8.80)
      addBox(concreteParts, 1.82, 0.28, 1.9, 4.02, deckY - 0.14, 0.69)
      // Outer deep support pillar under top landing
      addBox(steelParts, 0.2, deckY + 3.0, 0.2, 4.78, (deckY - 3.0) * 0.5, 1.48)
      // SOLID outer guard panels ONLY on +X and +Z edges (-Z stair exit & -X cabin entry stay 100% OPEN!)
      addBox(armorParts, 0.14, 0.96, 1.88, 4.87, deckY + 0.48, 0.69)
      addBox(steelParts, 0.18, 0.08, 1.92, 4.87, deckY + 1.0, 0.69)
      addBox(armorParts, 1.76, 0.96, 0.14, 4.02, deckY + 0.48, 1.58)
      addBox(steelParts, 1.82, 0.08, 0.18, 4.02, deckY + 1.0, 1.58)
      addBox(steelParts, 0.16, 1.08, 0.16, 4.87, deckY + 0.52, -0.22)
      addBox(steelParts, 0.16, 1.08, 0.16, 4.87, deckY + 0.52, 1.58)
    }

    const finalize = (
      name: string,
      parts: Mesh[],
      mat: StandardMaterial,
      pickable: boolean,
    ): void => {
      if (parts.length === 0) return
      const merged = Mesh.MergeMeshes(parts, true, true)
      if (!merged) return
      merged.name = name
      merged.material = mat
      merged.isPickable = pickable
      merged.checkCollisions = pickable
      merged.receiveShadows = true
      merged.computeWorldMatrix(true)
      merged.refreshBoundingInfo(true)
      merged.freezeWorldMatrix()
      merged.doNotSyncBoundingInfo = true
      merged.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY
      this.wtMeshes.push(merged)
    }

    finalize('watchtowersConcrete', concreteParts, concreteMat, true)
    finalize('watchtowersSteps', stepParts, stepMat, false)
    finalize('watchtowersSteel', steelParts, steelMat, true)
    finalize('watchtowersArmor', armorParts, armorMat, true)
    finalize('watchtowersRoof', roofParts, roofMat, true)
  }

  private openGlbDoors(wrapper: TransformNode): void {
    const meshes = wrapper.getChildMeshes(false)
    if (meshes.length <= 1) return
    for (const m of meshes) {
      const name = m.name.toLowerCase()
      const matName = m.material?.name?.toLowerCase() ?? ''
      if (name.includes('door') || name.includes('gate') || matName.includes('door')) {
        m.isVisible = false
        m.isPickable = false
        m.checkCollisions = false
        m.setEnabled(false)
      }
    }
  }

  private plasterMaterial(scene: Scene, color: Color3, name: string): StandardMaterial {
    const mat = new StandardMaterial(name, scene)
    mat.diffuseTexture = this.wallStuccoTex
    mat.diffuseColor = color
    mat.emissiveColor = new Color3(color.r * 0.1, color.g * 0.1, color.b * 0.1)
    mat.specularColor = new Color3(0.04, 0.04, 0.04)
    mat.freeze()
    return mat
  }

  private weatheredWallMaterial(scene: Scene): StandardMaterial {
    const mat = new StandardMaterial('boundaryPlasterMat', scene)
    mat.diffuseTexture = this.wallStuccoTex
    mat.diffuseColor = BOUNDARY_WALL_PAINT
    mat.emissiveColor = new Color3(0.05, 0.045, 0.04)
    mat.specularColor = new Color3(0.04, 0.04, 0.04)
    mat.freeze()
    return mat
  }

  /**
   * Small enterable field huts scattered across open mid-island fields.
   * All structural parts merge cleanly into shared floor/roof/wood/trim/stair/rail batches.
   */
  private buildFieldHuts(
    scene: Scene,
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    trims: Mesh[],
    stairs: Mesh[],
    rails: Mesh[],
    paintFor: () => Color3,
  ): void {
    const huts: Array<{ x: number; z: number; rot: number }> = [
      { x: 150, z: 150, rot: 0.3 },
      { x: -160, z: 145, rot: -0.5 },
      { x: 145, z: -160, rot: 1.1 },
      { x: -150, z: -165, rot: 2.2 },
    ]
    for (const h of huts) {
      this.addEnterableHouse(
        scene,
        paintFor(),
        floors,
        roofs,
        wood,
        trims,
        stairs,
        rails,
        h.x,
        h.z,
        6.5,
        5.5,
        1,
        h.rot,
      )
    }
  }

  private addWorldBox(
    scene: Scene,
    list: Mesh[],
    name: string,
    w: number,
    h: number,
    d: number,
    pos: Vector3,
    rotY = 0,
    rotX = 0,
  ): void {
    if (w <= 0.015 || h <= 0.015 || d <= 0.015) return
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene)
    m.bakeTransformIntoVertices(
      Matrix.Compose(Vector3.One(), Quaternion.FromEulerAngles(rotX, rotY, 0), pos),
    )
    this.scaleBoxUVsToWorld(m, 0.5)
    list.push(m)
  }

  /** Rebuilds UVs from vertex positions for crisp world-scale tiling without texture stretching. */
  private scaleBoxUVsToWorld(mesh: Mesh, tile = 0.5): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind)
    if (!positions || !normals || !uvs) return
    for (let i = 0; i < uvs.length; i += 2) {
      const v = (i / 2) * 3
      const nx = Math.abs(normals[v] ?? 0)
      const ny = Math.abs(normals[v + 1] ?? 0)
      const nz = Math.abs(normals[v + 2] ?? 0)
      const px = positions[v] ?? 0
      const py = positions[v + 1] ?? 0
      const pz = positions[v + 2] ?? 0
      if (ny >= nx && ny >= nz) {
        uvs[i] = px * tile
        uvs[i + 1] = pz * tile
      } else if (nx >= nz) {
        uvs[i] = pz * tile
        uvs[i + 1] = py * tile
      } else {
        uvs[i] = px * tile
        uvs[i + 1] = py * tile
      }
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uvs)
  }

  private addLocalBox(
    ctx: BuildContext,
    list: Mesh[],
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
  ): void {
    const w = x2 - x1
    const h = y2 - y1
    const d = z2 - z1
    if (w <= 0.015 || h <= 0.015 || d <= 0.015) return

    const cx = (x1 + x2) * 0.5
    const cy = (y1 + y2) * 0.5
    const cz = (z1 + z2) * 0.5

    const cos = Math.cos(ctx.rotY)
    const sin = Math.sin(ctx.rotY)
    const wx = ctx.origin.x + cx * cos + cz * sin
    const wz = ctx.origin.z - cx * sin + cz * cos

    this.addWorldBox(
      ctx.scene,
      list,
      'bldgPart',
      w,
      h,
      d,
      new Vector3(wx, ctx.origin.y + cy, wz),
      ctx.rotY,
    )
  }

  /**
   * Builds a Z-aligned wall with openings and crisp contrasting trim frames + window sills
   * offset slightly proud of the wall (±0.025m) and strictly outside the opening so doors/windows
   * stand out clearly with ZERO Z-fighting and 100% open vaultable windows.
   */
  private addWallZ(
    ctx: BuildContext,
    zCenter: number,
    thick: number,
    xStart: number,
    xEnd: number,
    yStart: number,
    yEnd: number,
    openings: Opening[],
  ): void {
    const z1 = zCenter - thick * 0.5
    const z2 = zCenter + thick * 0.5
    const sorted = [...openings].sort((a, b) => a.start - b.start)
    let curX = xStart

    const fz1 = z1 - 0.025
    const fz2 = z2 + 0.025
    const frameW = 0.075

    for (const op of sorted) {
      this.addLocalBox(ctx, ctx.walls, curX, yStart, z1, op.start, yEnd, z2)
      this.addLocalBox(ctx, ctx.walls, op.start, yStart, z1, op.end, op.bottom, z2)
      this.addLocalBox(ctx, ctx.walls, op.start, op.top, z1, op.end, yEnd, z2)

      // Outer door/window casing (never encroaches into [op.start..op.end, op.bottom..op.top])
      const sideH = op.top - op.bottom
      if (op.start - frameW >= xStart + 0.02) {
        this.addLocalBox(ctx, ctx.trims, op.start - frameW, op.bottom, fz1, op.start - 0.005, op.top, fz2)
      }
      if (op.end + frameW <= xEnd - 0.02) {
        this.addLocalBox(ctx, ctx.trims, op.end + 0.005, op.bottom, fz1, op.end + frameW, op.top, fz2)
      }
      if (op.top + frameW <= yEnd - 0.01 && sideH > 0.5) {
        this.addLocalBox(ctx, ctx.trims, op.start - frameW, op.top + 0.005, fz1, op.end + frameW, op.top + frameW, fz2)
      }
      if (op.bottom > yStart + 0.15) {
        // Window sill ledge slightly wider & proud
        this.addLocalBox(
          ctx,
          ctx.trims,
          op.start - frameW,
          op.bottom - 0.07,
          fz1 - 0.015,
          op.end + frameW,
          op.bottom - 0.005,
          fz2 + 0.015,
        )
      }
      curX = op.end
    }
    this.addLocalBox(ctx, ctx.walls, curX, yStart, z1, xEnd, yEnd, z2)
  }

  private addWallX(
    ctx: BuildContext,
    xCenter: number,
    thick: number,
    zStart: number,
    zEnd: number,
    yStart: number,
    yEnd: number,
    openings: Opening[],
  ): void {
    const x1 = xCenter - thick * 0.5
    const x2 = xCenter + thick * 0.5
    const sorted = [...openings].sort((a, b) => a.start - b.start)
    let curZ = zStart

    const fx1 = x1 - 0.025
    const fx2 = x2 + 0.025
    const frameW = 0.075

    for (const op of sorted) {
      this.addLocalBox(ctx, ctx.walls, x1, yStart, curZ, x2, yEnd, op.start)
      this.addLocalBox(ctx, ctx.walls, x1, yStart, op.start, x2, op.bottom, op.end)
      this.addLocalBox(ctx, ctx.walls, x1, op.top, op.start, x2, yEnd, op.end)

      if (op.start - frameW >= zStart + 0.02) {
        this.addLocalBox(ctx, ctx.trims, fx1, op.bottom, op.start - frameW, fx2, op.top, op.start - 0.005)
      }
      if (op.end + frameW <= zEnd - 0.02) {
        this.addLocalBox(ctx, ctx.trims, fx1, op.bottom, op.end + 0.005, fx2, op.top, op.end + frameW)
      }
      if (op.top + frameW <= yEnd - 0.01) {
        this.addLocalBox(ctx, ctx.trims, fx1, op.top + 0.005, op.start - frameW, fx2, op.top + frameW, op.end + frameW)
      }
      if (op.bottom > yStart + 0.15) {
        this.addLocalBox(
          ctx,
          ctx.trims,
          fx1 - 0.015,
          op.bottom - 0.07,
          op.start - frameW,
          fx2 + 0.015,
          op.bottom - 0.005,
          op.end + frameW,
        )
      }
      curZ = op.end
    }
    this.addLocalBox(ctx, ctx.walls, x1, yStart, curZ, x2, yEnd, zEnd)
  }

  /** Builds a framed tactical wooden crate in house-local space (zero Z-fighting). */
  private addLocalCrate(
    ctx: BuildContext,
    cx: number,
    baseY: number,
    cz: number,
    size: number,
  ): void {
    const hs = size * 0.5
    const inset = 0.025
    this.addLocalBox(
      ctx,
      ctx.wood,
      cx - hs + inset,
      baseY + 0.01,
      cz - hs + inset,
      cx + hs - inset,
      baseY + size - 0.01,
      cz + hs - inset,
    )
    const rim = Math.max(0.06, size * 0.085)
    for (const sx of [-hs + rim * 0.5, hs - rim * 0.5]) {
      for (const sz of [-hs + rim * 0.5, hs - rim * 0.5]) {
        this.addLocalBox(
          ctx,
          ctx.trims,
          cx + sx - rim * 0.5,
          baseY + 0.01,
          cz + sz - rim * 0.5,
          cx + sx + rim * 0.5,
          baseY + size - 0.01,
          cz + sz + rim * 0.5,
        )
      }
    }
    // Top & bottom border rails
    for (const sy of [baseY + 0.01, baseY + size - rim - 0.01]) {
      this.addLocalBox(ctx, ctx.trims, cx - hs + rim, sy, cz - hs, cx + hs - rim, sy + rim, cz - hs + rim)
      this.addLocalBox(ctx, ctx.trims, cx - hs + rim, sy, cz + hs - rim, cx + hs - rim, sy + rim, cz + hs)
    }
  }

  /** Builds a world-space framed tactical wooden crate (zero Z-fighting). */
  private addDetailedWorldCrate(
    scene: Scene,
    wood: Mesh[],
    trims: Mesh[],
    name: string,
    cx: number,
    groundY: number,
    cz: number,
    size: number,
    rotY: number,
  ): void {
    const hs = size * 0.5
    const inset = 0.03
    this.addWorldBox(
      scene,
      wood,
      name,
      size - inset * 2,
      size - inset,
      size - inset * 2,
      new Vector3(cx, groundY + size * 0.5, cz),
      rotY,
    )

    const cos = Math.cos(rotY)
    const sin = Math.sin(rotY)
    const placeLocal = (lx: number, ly: number, lz: number, w: number, h: number, d: number): void => {
      const wx = cx + lx * cos + lz * sin
      const wz = cz - lx * sin + lz * cos
      this.addWorldBox(scene, trims, `${name}_trim`, w, h, d, new Vector3(wx, groundY + ly, wz), rotY)
    }

    const rim = Math.max(0.07, size * 0.09)
    for (const sx of [-hs + rim * 0.5, hs - rim * 0.5]) {
      for (const sz of [-hs + rim * 0.5, hs - rim * 0.5]) {
        placeLocal(sx, hs, sz, rim, size, rim)
      }
    }
    for (const sy of [rim * 0.5, size - rim * 0.5]) {
      placeLocal(0, sy, -hs + rim * 0.5, size - rim * 2 - 0.01, rim, rim)
      placeLocal(0, sy, hs - rim * 0.5, size - rim * 2 - 0.01, rim, rim)
      placeLocal(-hs + rim * 0.5, sy, 0, rim, rim, size - rim * 2 - 0.01)
      placeLocal(hs - rim * 0.5, sy, 0, rim, rim, size - rim * 2 - 0.01)
    }
  }

  private addEnterableHouse(
    scene: Scene,
    paint: Color3,
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    trims: Mesh[],
    stairs: Mesh[],
    rails: Mesh[],
    x: number,
    z: number,
    w: number,
    d: number,
    floorCount: number,
    rotY: number,
  ): void {
    const hw = w * 0.5
    const hd = d * 0.5
    const hCenter = this.getHeightAt(x, z)
    const h1 = this.getHeightAt(x - hw, z - hd)
    const h2 = this.getHeightAt(x + hw, z - hd)
    const h3 = this.getHeightAt(x - hw, z + hd)
    const h4 = this.getHeightAt(x + hw, z + hd)
    const minCornerY = Math.min(hCenter, h1, h2, h3, h4)
    const maxCornerY = Math.max(hCenter, h1, h2, h3, h4)
    const gy = maxCornerY
    const plinthDepth = Math.max(3.0, gy - minCornerY + 2.4)

    const houseWalls: Mesh[] = []
    const ctx: BuildContext = {
      scene,
      walls: houseWalls,
      floors,
      roofs,
      wood,
      trims,
      stairs,
      rails,
      origin: new Vector3(x, gy, z),
      rotY,
    }

    const wt = 0.28
    const f1Top = 3.35

    // Ground plinth & porch steps (cleanly separated in Y/Z so no coplanar overlap)
    this.addLocalBox(ctx, floors, -hw - 0.15, -plinthDepth, -hd - 0.15, hw + 0.15, 0.2, hd + 0.15)
    this.addLocalBox(ctx, floors, -1.2, -plinthDepth, -hd - 0.65, 1.2, 0.0, -hd - 0.17)
    this.addLocalBox(ctx, floors, -1.2, -plinthDepth, -hd - 1.15, 1.2, -0.24, -hd - 0.67)
    this.addLocalBox(ctx, floors, -1.1, -plinthDepth, hd + 0.17, 1.1, 0.0, hd + 0.65)
    this.addLocalBox(ctx, floors, -1.1, -plinthDepth, hd + 0.67, 1.1, -0.24, hd + 1.15)

    // Floor 1 exterior & interior walls
    const winX = Math.max(1.8, hw * 0.54)
    this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, 0.21, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.65 },
      { start: -1.0, end: 1.0, bottom: 0.21, top: 2.55 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.65 },
    ])
    this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, 0.21, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.65 },
      { start: -0.9, end: 0.9, bottom: 0.21, top: 2.55 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.65 },
    ])

    const winZ = Math.max(1.4, hd * 0.45)
    this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, 0.21, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.65 },
      { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.65 },
    ])
    // Right exterior wall: for 2-floor houses, keep Floor 1 right wall solid so stairs have full side-wall support
    const rightF1Openings: Opening[] =
      floorCount >= 2
        ? []
        : [
            { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.65 },
            { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.65 },
          ]
    this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, 0.21, f1Top, rightF1Openings)

    const partX = -hw * 0.32
    this.addWallX(ctx, partX, 0.2, -hd + wt, hd - wt, 0.21, f1Top, [
      { start: -0.8, end: 0.8, bottom: 0.21, top: 2.45 },
    ])
    this.addLocalCrate(ctx, -hw + 0.95, 0.2, -hd + 0.95, 0.92)
    this.addLocalCrate(ctx, partX - 0.65, 0.2, hd - 0.88, 0.8)

    let roofBaseY = f1Top
    if (floorCount >= 2) {
      const f2FloorY = 3.65
      const f2Top = 6.75

      // Stairs aligned snugly against the right side wall (hw - wt) with wide top landing at z > stairZ2
      const stairX2 = hw - wt - 0.02
      const stairX1 = stairX2 - 1.55
      const stairZ1 = -hd * 0.42
      const stairZ2 = hd * 0.42
      const steps = 14
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps
        const t1 = (i + 1) / steps
        const sz1 = stairZ1 + (stairZ2 - stairZ1) * t0 + (i === 0 ? 0 : 0.005)
        const sz2 = stairZ1 + (stairZ2 - stairZ1) * t1
        const sy2 = 0.2 + (f2FloorY - 0.2) * t1
        const sy1 = Math.max(0.2, sy2 - 0.26)
        this.addLocalBox(ctx, stairs, stairX1, sy1, sz1, stairX2, sy2, sz2)
        // Contrasting step-edge nosing strip slightly proud in Z & Y so steps read crisply
        this.addLocalBox(ctx, trims, stairX1 + 0.01, sy2 - 0.045, sz1 - 0.025, stairX2 - 0.01, sy2 + 0.004, sz1 + 0.04)
      }

      // Solid Floor 2 slabs separated cleanly in X/Z/Y from walls (zero Z-fighting)
      const slabBot = f1Top + 0.01
      const slabTop = f2FloorY - 0.01
      this.addLocalBox(ctx, floors, -hw + 0.01, slabBot, -hd + 0.01, stairX1 - 0.02, slabTop, hd - 0.01)
      this.addLocalBox(ctx, floors, stairX1 - 0.02, slabBot, -hd + 0.01, hw - 0.01, slabTop, stairZ1 - 0.02)
      // Top landing spans stairZ2..hd so stepping off the top step lands on a solid floor
      this.addLocalBox(ctx, floors, stairX1 - 0.02, slabBot, stairZ2 + 0.015, hw - 0.01, slabTop, hd - 0.01)

      // Stairwell guardrails on Floor 2 + sloped stair inner handrail (prevents falling off at top/sides)
      const railTop = f2FloorY + 0.96
      this.addLocalBox(ctx, rails, stairX1 - 0.08, f2FloorY, stairZ1 - 0.08, stairX1 - 0.02, railTop, stairZ2 + 0.02)
      this.addLocalBox(ctx, rails, stairX1 - 0.08, f2FloorY, stairZ1 - 0.08, stairX2, railTop, stairZ1 - 0.02)

      const slopeLen = Math.hypot(stairZ2 - stairZ1, f2FloorY - 0.2)
      const slopeAngle = Math.atan2(f2FloorY - 0.2, stairZ2 - stairZ1)
      const hrCx = stairX1 - 0.04
      const hrCy = (0.2 + f2FloorY) * 0.5 + 0.88
      const hrCz = (stairZ1 + stairZ2) * 0.5
      const cos = Math.cos(rotY)
      const sin = Math.sin(rotY)
      this.addWorldBox(
        scene,
        rails,
        'houseStairHandrail',
        0.07,
        0.07,
        slopeLen,
        new Vector3(x + hrCx * cos + hrCz * sin, gy + hrCy, z - hrCx * sin + hrCz * cos),
        rotY,
        -slopeAngle,
      )

      // Balcony floor & non-overlapping balustrade corners (zero corner Z-fighting)
      const balcZ = -hd - 1.4
      this.addLocalBox(ctx, floors, -hw * 0.78, slabBot, balcZ, hw * 0.78, slabTop, -hd - 0.015)
      this.addLocalBox(ctx, ctx.walls, -hw * 0.78, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, balcZ + 0.2)
      this.addLocalBox(ctx, ctx.walls, -hw * 0.78, f2FloorY, balcZ + 0.215, -hw * 0.78 + 0.2, f2FloorY + 0.95, -hd - 0.015)
      this.addLocalBox(ctx, ctx.walls, hw * 0.78 - 0.2, f2FloorY, balcZ + 0.215, hw * 0.78, f2FloorY + 0.95, -hd - 0.015)

      this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, f2FloorY, f2Top, [
        { start: -winX - 0.6, end: -winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
        { start: -0.9, end: 0.9, bottom: f2FloorY, top: f2FloorY + 2.35 },
        { start: winX - 0.6, end: winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
      ])
      this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, f2FloorY, f2Top, [
        { start: -winX - 0.6, end: -winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
        { start: winX - 0.6, end: winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
      ])
      this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -winZ - 0.55, end: -winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
        { start: winZ - 0.55, end: winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
      ])
      this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -winZ - 0.55, end: -winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
        { start: winZ - 0.55, end: winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.5 },
      ])
      this.addWallX(ctx, partX, 0.2, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -0.75, end: 0.75, bottom: f2FloorY, top: f2FloorY + 2.3 },
      ])
      this.addLocalCrate(ctx, -hw + 0.95, f2FloorY, hd - 0.95, 0.9)
      roofBaseY = f2Top
    }

    // Roof ceiling slab + pitched slopes + ridge beam (separated in Y to eliminate ridge Z-fighting & gaps)
    this.addLocalBox(ctx, roofs, -hw - 0.35, roofBaseY + 0.01, -hd - 0.35, hw + 0.35, roofBaseY + 0.22, hd + 0.35)
    const roofOverhangW = w + 0.9
    const roofOverhangD = d * 0.58
    const slope = 0.34
    const offset = d * 0.24
    const cos = Math.cos(rotY)
    const sin = Math.sin(rotY)

    this.addWorldBox(
      scene,
      roofs,
      'roofSlope1',
      roofOverhangW,
      0.28,
      roofOverhangD,
      new Vector3(x + sin * offset, gy + roofBaseY + 0.68, z + cos * offset),
      rotY,
      slope,
    )
    this.addWorldBox(
      scene,
      roofs,
      'roofSlope2',
      roofOverhangW,
      0.28,
      roofOverhangD,
      new Vector3(x - sin * offset, gy + roofBaseY + 0.695, z - cos * offset),
      rotY,
      -slope,
    )
    this.addWorldBox(
      scene,
      trims,
      'roofRidgeCap',
      roofOverhangW + 0.06,
      0.14,
      0.26,
      new Vector3(x, gy + roofBaseY + 1.07, z),
      rotY,
      0,
    )

    const mergedWalls = Mesh.MergeMeshes(houseWalls, true, true)
    if (mergedWalls) {
      mergedWalls.name = `houseWalls_${x}_${z}`
      mergedWalls.material = this.plasterMaterial(scene, paint, `housePaint_${x}_${z}`)
      mergedWalls.isPickable = true
      mergedWalls.freezeWorldMatrix()
    }
  }

  private addWalkInContainer(
    scene: Scene,
    containers: Mesh[],
    x: number,
    z: number,
    rotY: number,
    openFront: boolean,
    yOffset = 0,
  ): void {
    const gy = this.getHeightAt(x, z) + yOffset
    if (!openFront) {
      this.addWorldBox(
        scene,
        containers,
        'closedContainer',
        2.6,
        2.6,
        6.4,
        new Vector3(x, gy + 1.3, z),
        rotY,
      )
      return
    }

    const dummyList: Mesh[] = []
    const ctx: BuildContext = {
      scene,
      walls: containers,
      floors: dummyList,
      roofs: dummyList,
      wood: dummyList,
      trims: dummyList,
      stairs: dummyList,
      rails: dummyList,
      origin: new Vector3(x, gy, z),
      rotY,
    }
    const t = 0.14
    this.addLocalBox(ctx, containers, -1.3, -0.6, -3.2, 1.3, t, 3.2)
    this.addLocalBox(ctx, containers, -1.3, 2.6 - t, -3.2, 1.3, 2.6, 3.2)
    this.addLocalBox(ctx, containers, -1.3, t + 0.01, -3.2, -1.3 + t, 2.6 - t - 0.01, 3.2)
    this.addLocalBox(ctx, containers, 1.3 - t, t + 0.01, -3.2, 1.3, 2.6 - t - 0.01, 3.2)
    this.addLocalBox(ctx, containers, -1.3 + t + 0.01, t + 0.01, 3.2 - t, 1.3 - t - 0.01, 2.6 - t - 0.01, 3.2)
  }

  private buildEastVillage(
    scene: Scene,
    boundary: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    trims: Mesh[],
    stairs: Mesh[],
    rails: Mesh[],
    paintFor: () => Color3,
  ): void {
    const houses: Array<{ x: number; z: number; w: number; d: number; floors: number; rot: number }> = [
      { x: 375, z: -28, w: 11, d: 8.5, floors: 2, rot: 0.05 },
      { x: 405, z: -24, w: 9.5, d: 8, floors: 1, rot: -0.1 },
      { x: 432, z: -30, w: 12, d: 9, floors: 2, rot: 0.0 },
      { x: 378, z: 34, w: 10, d: 8, floors: 1, rot: 0.08 },
      { x: 408, z: 38, w: 12, d: 9, floors: 2, rot: -0.05 },
      { x: 438, z: 32, w: 9.5, d: 7.5, floors: 1, rot: 0.12 },
      { x: 422, z: 65, w: 11, d: 8.5, floors: 2, rot: 1.55 },
      { x: 386, z: -62, w: 10, d: 8, floors: 1, rot: 1.5 },
    ]
    for (const h of houses) {
      this.addEnterableHouse(
        scene,
        paintFor(),
        floors,
        roofs,
        wood,
        trims,
        stairs,
        rails,
        h.x,
        h.z,
        h.w,
        h.d,
        h.floors,
        h.rot,
      )
    }

    const buildGroundWall = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      height: number,
      thick: number,
    ): void => {
      const dx = x1 - x0
      const dz = z1 - z0
      const len = Math.hypot(dx, dz) || 1
      const angle = Math.atan2(dz, dx)
      const segLen = 4.0
      const segs = Math.max(1, Math.round(len / segLen))
      const stepX = dx / segs
      const stepZ = dz / segs
      for (let i = 0; i < segs; i++) {
        const mx = x0 + stepX * (i + 0.5)
        const mz = z0 + stepZ * (i + 0.5)
        const gy = this.getHeightAt(mx, mz)
        const segW = Math.hypot(stepX, stepZ) - 0.015
        this.addWorldBox(
          scene,
          boundary,
          'villageWallSeg',
          segW,
          height + 1.0,
          thick,
          new Vector3(mx, gy + (height + 1.0) * 0.5 - 0.55, mz),
          angle,
        )
        // Weathered coping cap along top edge
        this.addWorldBox(
          scene,
          trims,
          'villageWallCap',
          segW + 0.01,
          0.1,
          thick + 0.06,
          new Vector3(mx, gy + height, mz),
          angle,
        )
      }
    }

    // Lower, natural-toned perimeter compound walls (2.15m above terrain)
    buildGroundWall(368, -46, 444, -46, 2.15, 0.5)
    buildGroundWall(368, 52, 444, 52, 2.15, 0.5)

    const crateGy1 = this.getHeightAt(392, -14)
    this.addDetailedWorldCrate(scene, wood, trims, 'villageCrate1', 392, crateGy1, -14, 1.4, 0.3)
    const crateGy2 = this.getHeightAt(418, 16)
    this.addDetailedWorldCrate(scene, wood, trims, 'villageCrate2', 418, crateGy2, 16, 1.2, -0.2)
  }

  private buildSouthSupplyPort(
    scene: Scene,
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    trims: Mesh[],
    stairs: Mesh[],
    rails: Mesh[],
    containers: Mesh[],
    paintFor: () => Color3,
  ): void {
    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, trims, stairs, rails, -42, 385, 18, 12, 2, 0)
    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, trims, stairs, rails, 44, 385, 18, 12, 2, 0)

    const stacks: Array<{ x: number; z: number; rot: number; doubleStack: boolean }> = [
      { x: -18, z: 372, rot: 0, doubleStack: true },
      { x: -14.5, z: 372, rot: 3.14, doubleStack: false },
      { x: -18, z: 382, rot: 0.05, doubleStack: true },
      { x: -14.5, z: 382, rot: 0, doubleStack: true },
      { x: 16, z: 372, rot: 0, doubleStack: true },
      { x: 19.5, z: 372, rot: 3.14, doubleStack: false },
      { x: 16, z: 384, rot: -0.04, doubleStack: true },
      { x: -24, z: 404, rot: 1.57, doubleStack: true },
      { x: -12, z: 404, rot: -1.57, doubleStack: false },
      { x: 14, z: 404, rot: 1.57, doubleStack: true },
      { x: 26, z: 404, rot: -1.57, doubleStack: false },
    ]
    for (const s of stacks) {
      this.addWalkInContainer(scene, containers, s.x, s.z, s.rot, true, 0)
      if (s.doubleStack) {
        this.addWalkInContainer(scene, containers, s.x, s.z, s.rot + 0.03, false, 2.62)
      }
    }
  }

  private buildNorthWestAirfield(
    scene: Scene,
    boundary: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    trims: Mesh[],
    stairs: Mesh[],
    rails: Mesh[],
    runway: Mesh[],
    paintFor: () => Color3,
  ): void {
    const startX = -325
    const startZ = -328
    const endX = -205
    const endZ = -298
    const segs = 20
    const halfW = 8.5
    const dx = endX - startX
    const dz = endZ - startZ
    const len = Math.hypot(dx, dz) || 1
    const angle = Math.atan2(dz, dx)
    const rx = -dz / len
    const rz = dx / len

    const positions: number[] = []
    const uvs: number[] = []
    const indices: number[] = []

    for (let i = 0; i <= segs; i++) {
      const t = i / segs
      const cx = startX + dx * t
      const cz = startZ + dz * t
      const lx = cx - rx * halfW
      const lz = cz - rz * halfW
      const rxPos = cx + rx * halfW
      const rzPos = cz + rz * halfW

      const centerY = Math.max(0.85, this.getHeightAt(cx, cz) + 0.25)
      const leftY = Math.max(centerY, this.getHeightAt(lx, lz) + 0.25)
      const rightY = Math.max(centerY, this.getHeightAt(rxPos, rzPos) + 0.25)

      positions.push(lx, leftY, lz)
      positions.push(rxPos, rightY, rzPos)
      uvs.push(0, t * 8)
      uvs.push(1, t * 8)

      if (i < segs) {
        const r0 = i * 2
        const r1 = (i + 1) * 2
        indices.push(r0, r1, r0 + 1)
        indices.push(r0 + 1, r1, r1 + 1)
      }
    }

    const normals: number[] = []
    VertexData.ComputeNormals(positions, indices, normals)
    for (let n = 0; n < normals.length; n += 3) {
      if ((normals[n + 1] ?? 0) < 0) {
        normals[n] = -(normals[n] ?? 0)
        normals[n + 1] = -(normals[n + 1] ?? 0)
        normals[n + 2] = -(normals[n + 2] ?? 0)
      }
    }

    const vd = new VertexData()
    vd.positions = positions
    vd.indices = indices
    vd.normals = normals
    vd.uvs = uvs
    const runwayStrip = new Mesh('airfieldRunwayStrip', scene)
    vd.applyToMesh(runwayStrip)
    runway.push(runwayStrip)

    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, trims, stairs, rails, -285, -284, 15, 11, 2, -angle)
    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, trims, stairs, rails, -245, -274, 15, 11, 2, -angle)

    const atcY = this.getHeightAt(-215, -275)
    this.addWorldBox(scene, boundary, 'atcTower', 7, 13.8, 7, new Vector3(-215, atcY + 5.9, -275))
    this.addWorldBox(scene, roofs, 'atcRoof', 9.5, 1.15, 9.5, new Vector3(-215, atcY + 13.45, -275))
  }

  private buildCommandHqCompound(
    scene: Scene,
    boundary: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    trims: Mesh[],
  ): void {
    const gy = this.getHeightAt(0, 0)
    // Lower weathered HQ compound walls (2.35m height -> ~1.85m above ground)
    const wallSpecs = [
      { name: 'hqWallNW', x: -24, z: -38 },
      { name: 'hqWallNE', x: 24, z: -38 },
      { name: 'hqWallSW', x: -24, z: 38 },
      { name: 'hqWallSE', x: 24, z: 38 },
    ]
    for (const ws of wallSpecs) {
      this.addWorldBox(scene, boundary, ws.name, 28, 2.35, 0.6, new Vector3(ws.x, gy + 0.65, ws.z))
      this.addWorldBox(scene, trims, `${ws.name}_cap`, 28.08, 0.1, 0.68, new Vector3(ws.x, gy + 1.88, ws.z))
    }

    this.addWorldBox(scene, roofs, 'hqNorthGateRoof', 14, 0.48, 4.5, new Vector3(0, gy + 4.82, -38))
    this.addWorldBox(scene, boundary, 'hqNGateP1', 0.7, 5.0, 0.7, new Vector3(-6.4, gy + 2.05, -39.6))
    this.addWorldBox(scene, boundary, 'hqNGateP2', 0.7, 5.0, 0.7, new Vector3(6.4, gy + 2.05, -39.6))
    this.addWorldBox(scene, boundary, 'hqNGateP3', 0.7, 5.0, 0.7, new Vector3(-6.4, gy + 2.05, -36.4))
    this.addWorldBox(scene, boundary, 'hqNGateP4', 0.7, 5.0, 0.7, new Vector3(6.4, gy + 2.05, -36.4))

    this.addWorldBox(scene, roofs, 'hqSouthGateRoof', 14, 0.48, 4.5, new Vector3(0, gy + 4.82, 38))
    this.addWorldBox(scene, boundary, 'hqSGateP1', 0.7, 5.0, 0.7, new Vector3(-6.4, gy + 2.05, 39.6))
    this.addWorldBox(scene, boundary, 'hqSGateP2', 0.7, 5.0, 0.7, new Vector3(6.4, gy + 2.05, 39.6))
    this.addWorldBox(scene, boundary, 'hqSGateP3', 0.7, 5.0, 0.7, new Vector3(-6.4, gy + 2.05, 36.4))
    this.addWorldBox(scene, boundary, 'hqSGateP4', 0.7, 5.0, 0.7, new Vector3(6.4, gy + 2.05, 36.4))

    const crate1Y = this.getHeightAt(-14, -12)
    this.addDetailedWorldCrate(scene, wood, trims, 'hqCrate1', -14, crate1Y, -12, 1.4, 0.25)
    const crate2Y = this.getHeightAt(16, 14)
    this.addDetailedWorldCrate(scene, wood, trims, 'hqCrate2', 16, crate2Y, 14, 1.2, -0.3)
  }
}
