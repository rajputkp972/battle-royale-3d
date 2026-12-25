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
  private wtDeckMat: StandardMaterial | null = null
  private wtRailMat: StandardMaterial | null = null
  private currentQuality: GraphicsQuality = 'medium'
  private disposed = false

  private readonly watchtowerSpots: WatchtowerSpot[] = [
    { x: 32, z: 32, rotY: -0.78, targetHeight: 16.37 },
    { x: -32, z: -32, rotY: 2.35, targetHeight: 16.37 },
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

    // Dedicated military olive-slate materials for rebuilt watchtower stairs (immune to brick/wall glitches)
    const wtDeckMat = new StandardMaterial('watchtowerMilitaryDeckMat', scene)
    wtDeckMat.diffuseColor = new Color3(0.32, 0.34, 0.3)
    wtDeckMat.emissiveColor = new Color3(0.05, 0.055, 0.045)
    wtDeckMat.specularColor = new Color3(0.08, 0.08, 0.08)
    wtDeckMat.freeze()
    this.wtDeckMat = wtDeckMat

    const wtRailMat = new StandardMaterial('watchtowerMilitarySteelMat', scene)
    wtRailMat.diffuseColor = new Color3(0.2, 0.23, 0.2)
    wtRailMat.emissiveColor = new Color3(0.032, 0.038, 0.032)
    wtRailMat.specularColor = new Color3(0.22, 0.24, 0.22)
    wtRailMat.specularPower = 48
    wtRailMat.freeze()
    this.wtRailMat = wtRailMat

    void this.loadGlbBuildings(scene, wtRailMat, wtDeckMat)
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
    if (this.wtDeckMat) {
      this.wtDeckMat.dispose(false, false)
      this.wtDeckMat = null
    }
    if (this.wtRailMat) {
      this.wtRailMat.dispose(false, false)
      this.wtRailMat = null
    }
    this.allTextures.length = 0
  }

  private async loadGlbBuildings(
    scene: Scene,
    railMat: StandardMaterial,
    concreteMat: StandardMaterial,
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
      ...this.watchtowerSpots.map((wt) => ({
        file: 'watchtower-new.glb',
        x: wt.x,
        z: wt.z,
        rotY: wt.rotY,
        targetHeight: wt.targetHeight,
      })),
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
        } else if (p.file === 'watchtower-new.glb') {
          this.upgradeWatchtowerGlb(scene, wrapper, railMat, concreteMat)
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
          m.freezeWorldMatrix()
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
   * Watchtower GLB's top stair ends outside the deck railing at (x=3.22..4.47, z=2.90..3.16, y=9.50)
   * while the deck doorway gap is at (x=3.12, z=-0.85..+0.85). Attach an enclosed walk-out
   * landing bridge + steel safety railings so players never fall off at the top.
   */
  private upgradeWatchtowerGlb(
    scene: Scene,
    wrapper: TransformNode,
    railMat: StandardMaterial,
    concreteMat: StandardMaterial,
  ): void {
    const offsetNode = wrapper.getChildren()[0]
    if (!(offsetNode instanceof TransformNode)) return

    // 1. Strip the broken GLB staircase, floating mid-landing stub, jagged posts, AND the
    //    beige sandbags ("katte", 1,120 tris at Y=9.67..9.97) blocking the narrow sniper catwalk.
    for (const m of wrapper.getChildMeshes(false)) {
      if (!(m instanceof Mesh)) continue
      const positions = m.getVerticesData(VertexBuffer.PositionKind)
      const colors = m.getVerticesData(VertexBuffer.ColorKind)
      const indices = m.getIndices()
      if (!positions || !indices) continue
      const colorStride = colors ? Math.round(colors.length / (positions.length / 3)) : 0

      const kept: number[] = []
      for (let i = 0; i + 2 < indices.length; i += 3) {
        const a = indices[i] ?? 0
        const b = indices[i + 1] ?? 0
        const c = indices[i + 2] ?? 0
        const xa = positions[a * 3] ?? 0
        const xb = positions[b * 3] ?? 0
        const xc = positions[c * 3] ?? 0
        const ya = positions[a * 3 + 1] ?? 0
        const yb = positions[b * 3 + 1] ?? 0
        const yc = positions[c * 3 + 1] ?? 0
        const minX = Math.min(xa, xb, xc)
        const minY = Math.min(ya, yb, yc)
        const maxY = Math.max(ya, yb, yc)
        // Beige sandbags baked along the upper catwalk deck (RGB ~ 0.55, 0.50, 0.40)
        if (colors && colorStride >= 3 && minY > 9.55 && maxY < 10.1) {
          const r = colors[a * colorStride] ?? 0
          const g = colors[a * colorStride + 1] ?? 0
          const bl = colors[a * colorStride + 2] ?? 0
          if (r > 0.45 && g > 0.4 && bl > 0.3) continue
        }
        // Old mid-landing stub protruding past main tower legs (X=2.85) below cabin deck
        if (minX > 2.95 && maxY < 9.1) continue
        // Old stair flight, landing & outer posts (strictly outside cabin rail at X=3.16)
        if (minX > 3.16 && maxY < 10.62) continue
        // Old diagonal upper handrail clipping inside X=3.04..3.16 below deck rail top
        if (minX > 3.04 && minY < 9.5 && maxY < 10.45) continue
        kept.push(a, b, c)
      }
      if (kept.length !== indices.length) {
        m.setIndices(kept)
      }
    }

    // 2. Rebuild a clean, sturdy, gentle switchback staircase (slope = 4.75 / 4.90 = 0.97 < 1.20)
    //    leading straight into the watchtower's open East catwalk gap (X=3.16, Z=-0.83..+0.85, Y=9.50).
    const deckParts: Mesh[] = []
    const stepParts: Mesh[] = []
    const railParts: Mesh[] = []

    const addDeckBox = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
      const b = MeshBuilder.CreateBox('wtDeck', { width: w, height: h, depth: d }, scene)
      b.bakeTransformIntoVertices(Matrix.Translation(x, y, z))
      this.scaleBoxUVsToWorld(b, 0.5)
      deckParts.push(b)
    }

    const addRailBox = (
      w: number,
      h: number,
      d: number,
      x: number,
      y: number,
      z: number,
      rotX = 0,
    ): void => {
      const b = MeshBuilder.CreateBox('wtRail', { width: w, height: h, depth: d }, scene)
      b.bakeTransformIntoVertices(
        rotX === 0
          ? Matrix.Translation(x, y, z)
          : Matrix.Compose(Vector3.One(), Quaternion.FromEulerAngles(rotX, 0, 0), new Vector3(x, y, z)),
      )
      railParts.push(b)
    }

    /**
     * Builds one walkable flight with a solid sloped carriage plate (Movement walks up/down
     * seamlessly with ZERO jumping!) plus crisp visual step treads and continuous handrails.
     */
    const buildFlight = (
      centerX: number,
      width: number,
      zStart: number,
      yStart: number,
      zEnd: number,
      yEnd: number,
      stepCount: number,
    ): void => {
      const dz = zEnd - zStart
      const dy = yEnd - yStart
      const slopeLen = Math.hypot(dz, dy)
      const dirSign = dz >= 0 ? 1 : -1
      // Babylon left-handed RotationX: negative angle lifts +Z up, positive lifts -Z up
      const pitch = -dirSign * Math.atan2(dy, Math.abs(dz))
      const plateThick = 0.16
      const midZ = (zStart + zEnd) * 0.5
      const midY = (yStart + yEnd) * 0.5
      const cosP = Math.cos(Math.atan2(dy, Math.abs(dz)))
      const sinP = Math.sin(Math.atan2(dy, Math.abs(dz)))

      // Solid slanted ramp carriage deck: top surface aligns flush with (zStart,yStart)->(zEnd,yEnd)
      const ramp = MeshBuilder.CreateBox(
        'wtFlightRamp',
        { width, height: plateThick, depth: slopeLen + 0.14 },
        scene,
      )
      const offsetY = -plateThick * 0.5 * cosP
      const offsetZ = dirSign * plateThick * 0.5 * sinP
      ramp.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(pitch, 0, 0),
          new Vector3(centerX, midY + offsetY, midZ + offsetZ),
        ),
      )
      this.scaleBoxUVsToWorld(ramp, 0.5)
      deckParts.push(ramp)

      // Crisp horizontal visual treads (non-pickable so player glides smoothly on the carriage ramp)
      const treadDepth = Math.abs(dz) / stepCount + 0.04
      for (let i = 1; i <= stepCount; i++) {
        const t = i / stepCount
        const sy = yStart + dy * t
        const sz = zStart + dz * t - dirSign * (Math.abs(dz) / stepCount) * 0.5
        const step = MeshBuilder.CreateBox(
          'wtStep',
          { width: width - 0.1, height: 0.08, depth: treadDepth },
          scene,
        )
        step.bakeTransformIntoVertices(Matrix.Translation(centerX, sy - 0.04, sz))
        this.scaleBoxUVsToWorld(step, 0.5)
        stepParts.push(step)
      }

      // Steel stringers & continuous handrails on both sides of the flight
      for (const sx of [centerX - width * 0.5 + 0.05, centerX + width * 0.5 - 0.05]) {
        // Side stringer beam
        addRailBox(0.08, 0.24, slopeLen + 0.18, sx, midY - 0.06, midZ, pitch)
        // Top & mid handrails
        addRailBox(0.07, 0.07, slopeLen + 0.2, sx, midY + 1.0, midZ, pitch)
        addRailBox(0.05, 0.05, slopeLen + 0.16, sx, midY + 0.52, midZ, pitch)
        // Vertical stanchion posts along the flight
        for (let p = 0; p <= 4; p++) {
          const t = p / 4
          addRailBox(0.07, 1.06, 0.07, sx, yStart + dy * t + 0.5, zStart + dz * t)
        }
      }
    }

    const floorY = 0
    const midY = 4.75
    const topY = 9.5

    // Ground entry concrete pad (buried deeply to Y=-1.6 so zero floating gap on slopes)
    addDeckBox(2.0, 1.64, 1.35, 5.8, -0.82, -0.25)

    // Lower flight: X=5.00..6.60, Z=-0.85 (Y=0) -> Z=-5.75 (Y=4.75)
    buildFlight(5.8, 1.6, -0.85, floorY, -5.75, midY, 19)

    // Wide mid-landing: Y=4.75, X=3.20..6.60, Z=-7.40..-5.75 (open doorway at both stair mouths)
    addDeckBox(3.4, 0.24, 1.65, 4.9, midY - 0.12, -6.575)
    // Support pillars under mid-landing extending deep into ground (Y=-2.0)
    for (const px of [3.32, 6.48]) {
      for (const pz of [-7.28, -5.87]) {
        addRailBox(0.18, midY + 2.0, 0.18, px, (midY - 2.0) * 0.5, pz)
      }
    }
    // Mid-landing outer guardrails (-Z, +X, -X edges; +Z side opens onto both flights)
    addRailBox(3.4, 0.07, 0.07, 4.9, midY + 1.0, -7.36)
    addRailBox(3.4, 0.05, 0.05, 4.9, midY + 0.52, -7.36)
    addRailBox(0.07, 0.07, 1.65, 6.56, midY + 1.0, -6.575)
    addRailBox(0.05, 0.05, 1.65, 6.56, midY + 0.52, -6.575)
    addRailBox(0.07, 0.07, 1.65, 3.24, midY + 1.0, -6.575)
    addRailBox(0.05, 0.05, 1.65, 3.24, midY + 0.52, -6.575)
    for (const px of [3.24, 4.9, 6.56]) {
      addRailBox(0.08, 1.06, 0.08, px, midY + 0.52, -7.36)
    }

    // Upper flight: X=3.20..4.80, Z=-5.75 (Y=4.75) -> Z=-0.85 (Y=9.50)
    buildFlight(4.0, 1.6, -5.75, midY, -0.85, topY, 19)

    // Top entry landing flush with watchtower catwalk floor (Y=9.50) & open gap (Z=-0.83..+0.85)
    addDeckBox(1.88, 0.24, 1.74, 3.9, topY - 0.12, 0.0)
    // Support pillar on outer corner of top landing reaching down to ground (Y=-2.0)
    addRailBox(0.18, topY + 2.0, 0.18, 4.72, (topY - 2.0) * 0.5, 0.72)
    // Top landing outer guardrails (+X and +Z only; -Z stair exit & -X cabin entry stay 100% open)
    addRailBox(0.07, 0.07, 1.76, 4.8, topY + 1.0, 0.0)
    addRailBox(0.05, 0.05, 1.76, 4.8, topY + 0.52, 0.0)
    addRailBox(1.74, 0.07, 0.07, 3.94, topY + 1.0, 0.86)
    addRailBox(1.74, 0.05, 0.05, 3.94, topY + 0.52, 0.86)
    addRailBox(0.08, 1.06, 0.08, 4.8, topY + 0.52, -0.84)
    addRailBox(0.08, 1.06, 0.08, 4.8, topY + 0.52, 0.86)
    addRailBox(0.08, 1.06, 0.08, 3.12, topY + 0.52, 0.86)

    const mergedDeck = Mesh.MergeMeshes(deckParts, true, true)
    if (mergedDeck) {
      mergedDeck.name = 'watchtowerStairDeck'
      mergedDeck.material = concreteMat
      mergedDeck.parent = offsetNode
      mergedDeck.isPickable = true
      mergedDeck.checkCollisions = true
    }

    const mergedSteps = Mesh.MergeMeshes(stepParts, true, true)
    if (mergedSteps) {
      mergedSteps.name = 'watchtowerStairSteps'
      mergedSteps.material = concreteMat
      mergedSteps.parent = offsetNode
      mergedSteps.isPickable = false
      mergedSteps.checkCollisions = false
    }

    const mergedRails = Mesh.MergeMeshes(railParts, true, true)
    if (mergedRails) {
      mergedRails.name = 'watchtowerStairRails'
      mergedRails.material = railMat
      mergedRails.parent = offsetNode
      mergedRails.isPickable = true
      mergedRails.checkCollisions = true
    }

    // 3. Invisible collision blocker inside the lower steel leg cross-bracing (Y=0..2.2m)
    //    so the player can never crouch/crawl under the 0.90m beams and get trapped.
    const baseGuard = MeshBuilder.CreateBox(
      'watchtowerBaseBlocker',
      { width: 4.9, height: 2.3, depth: 4.9 },
      scene,
    )
    baseGuard.bakeTransformIntoVertices(Matrix.Translation(0, 1.15, 0))
    baseGuard.parent = offsetNode
    baseGuard.visibility = 0
    baseGuard.isPickable = true
    baseGuard.checkCollisions = true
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
