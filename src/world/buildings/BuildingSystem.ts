import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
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

/** Painted-plaster colours cycled across code-built houses (flat painted look, no texture). */
const HOUSE_PAINTS: readonly Color3[] = [
  new Color3(0.93, 0.9, 0.84), // warm white
  new Color3(0.94, 0.86, 0.64), // cream yellow
  new Color3(0.64, 0.79, 0.85), // sky blue
  new Color3(0.71, 0.79, 0.65), // sage green
  new Color3(0.83, 0.57, 0.44), // terracotta
  new Color3(0.9, 0.75, 0.7), // pale rose
  new Color3(0.73, 0.77, 0.81), // grey blue
  new Color3(0.9, 0.83, 0.67), // sand
]

/** Painted plaster for compound / village boundary walls. */
const BOUNDARY_WALL_PAINT = new Color3(0.82, 0.79, 0.73)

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
  private readonly containersMesh: Mesh
  private readonly runwayMesh: Mesh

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

    const floorMat = new StandardMaterial('buildingConcreteFloorMat', scene)
    floorMat.diffuseColor = new Color3(0.48, 0.47, 0.44)
    floorMat.emissiveColor = new Color3(0.06, 0.06, 0.06)
    floorMat.specularColor = new Color3(0.04, 0.04, 0.04)

    const roofTex = new Texture('/assets/textures/roof.jpg', scene)
    roofTex.uScale = 3
    roofTex.vScale = 3
    const roofMat = new StandardMaterial('buildingRoofTileMat', scene)
    roofMat.diffuseTexture = roofTex
    roofMat.diffuseColor = new Color3(0.95, 0.92, 0.9)
    roofMat.specularColor = new Color3(0.06, 0.06, 0.06)

    const woodTex = new Texture('/assets/textures/wood.jpg', scene)
    woodTex.uScale = 1
    woodTex.vScale = 1
    const woodMat = new StandardMaterial('buildingWoodInteriorMat', scene)
    woodMat.diffuseTexture = woodTex
    woodMat.diffuseColor = new Color3(1.0, 0.94, 0.86)
    woodMat.emissiveColor = new Color3(0.18, 0.14, 0.1)
    woodMat.specularColor = new Color3(0.06, 0.06, 0.06)

    const containerTex = new Texture('/assets/textures/container.jpg', scene)
    containerTex.uScale = 1
    containerTex.vScale = 1
    const containerMat = new StandardMaterial('shippingContainerMat', scene)
    containerMat.diffuseTexture = containerTex
    containerMat.diffuseColor = new Color3(0.95, 0.96, 0.98)
    containerMat.specularColor = new Color3(0.12, 0.12, 0.12)

    const runwayTex = new Texture('/assets/textures/asphalt.jpg', scene)
    runwayTex.wrapU = Texture.WRAP_ADDRESSMODE
    runwayTex.wrapV = Texture.WRAP_ADDRESSMODE
    const runwayMat = new StandardMaterial('airfieldRunwayMat', scene)
    runwayMat.diffuseTexture = runwayTex
    runwayMat.diffuseColor = new Color3(0.55, 0.57, 0.6)
    runwayMat.emissiveColor = new Color3(0.08, 0.08, 0.09)
    runwayMat.specularColor = new Color3(0.05, 0.05, 0.05)
    runwayMat.backFaceCulling = false
    runwayMat.zOffset = -2

    const boundaryParts: Mesh[] = []
    const floorParts: Mesh[] = []
    const roofParts: Mesh[] = []
    const woodParts: Mesh[] = []
    const containerParts: Mesh[] = []
    const runwayParts: Mesh[] = []

    let houseIndex = 0
    const paintFor = (): Color3 => HOUSE_PAINTS[houseIndex++ % HOUSE_PAINTS.length]

    this.buildEastVillage(scene, boundaryParts, floorParts, roofParts, woodParts, paintFor)
    this.buildSouthSupplyPort(scene, floorParts, roofParts, woodParts, containerParts, paintFor)
    this.buildNorthWestAirfield(
      scene,
      boundaryParts,
      floorParts,
      roofParts,
      woodParts,
      runwayParts,
      paintFor,
    )
    this.buildCommandHqCompound(scene, boundaryParts, roofParts, woodParts)
    this.buildFieldHuts(scene, paintFor)

    this.boundaryWallsMesh =
      Mesh.MergeMeshes(boundaryParts, true, true) ?? (boundaryParts[0] as Mesh)
    this.boundaryWallsMesh.material = this.plasterMaterial(
      scene,
      BOUNDARY_WALL_PAINT,
      'boundaryPlasterMat',
    )
    this.boundaryWallsMesh.isPickable = true

    this.floorsMesh = Mesh.MergeMeshes(floorParts, true, true) ?? (floorParts[0] as Mesh)
    this.floorsMesh.material = floorMat

    this.roofsMesh = Mesh.MergeMeshes(roofParts, true, true) ?? (roofParts[0] as Mesh)
    this.roofsMesh.material = roofMat

    this.woodMesh = Mesh.MergeMeshes(woodParts, true, true) ?? (woodParts[0] as Mesh)
    this.woodMesh.material = woodMat

    this.containersMesh =
      Mesh.MergeMeshes(containerParts, true, true) ?? (containerParts[0] as Mesh)
    this.containersMesh.material = containerMat

    this.runwayMesh = Mesh.MergeMeshes(runwayParts, true, true) ?? (runwayParts[0] as Mesh)
    this.runwayMesh.material = runwayMat
    this.runwayMesh.isPickable = false

    void this.loadGlbBuildings(scene)
  }

  setQuality(_quality: GraphicsQuality): void {
    this.containersMesh.setEnabled(true)
  }

  private async loadGlbBuildings(scene: Scene): Promise<void> {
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
        if (wrapper && p.file !== 'watchtower-new.glb') {
          this.openGlbDoors(wrapper)
        }
      }),
    )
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
    mat.diffuseColor = color
    mat.emissiveColor = new Color3(color.r * 0.22, color.g * 0.22, color.b * 0.22)
    mat.specularColor = new Color3(0.05, 0.05, 0.05)
    return mat
  }

  /**
   * Small enterable field huts scattered across open mid-island fields so long rotations
   * have cover and loot spots. Positioned to avoid roads, river, airfield and the HQ.
   * Positions must be mirrored in BuildingPads.ts (HUT_ZONES in GrassSystem too).
   */
  private buildFieldHuts(scene: Scene, paintFor: () => Color3): void {
    const huts: Array<{ x: number; z: number; rot: number }> = [
      { x: 150, z: 150, rot: 0.3 },
      { x: -160, z: 145, rot: -0.5 },
      { x: 145, z: -160, rot: 1.1 },
      { x: -150, z: -165, rot: 2.2 },
    ]
    for (const h of huts) {
      this.addEnterableHouse(scene, paintFor(), [], [], [], h.x, h.z, 6.5, 5.5, 1, h.rot)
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
    if (w <= 0.02 || h <= 0.02 || d <= 0.02) return
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene)
    m.bakeTransformIntoVertices(
      Matrix.Compose(Vector3.One(), Quaternion.FromEulerAngles(rotX, rotY, 0), pos),
    )
    this.scaleBoxUVsToWorld(m)
    list.push(m)
  }

  /**
   * CreateBox gives every face UVs from 0 to 1, so a long wall stretches the texture until
   * it smears. Rebuild UVs from baked world positions instead: one texture tile per 2 metres
   * in every direction, aligned across neighbouring boxes.
   */
  private scaleBoxUVsToWorld(mesh: Mesh): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind)
    if (!positions || !normals || !uvs) return
    const tile = 0.5
    for (let i = 0; i < uvs.length; i += 2) {
      const v = (i / 2) * 3
      const nx = Math.abs(normals[v] ?? 0)
      const ny = Math.abs(normals[v + 1] ?? 0)
      const nz = Math.abs(normals[v + 2] ?? 0)
      const px = positions[v] ?? 0
      const py = positions[v + 1] ?? 0
      const pz = positions[v + 2] ?? 0
      let u: number
      let t: number
      if (ny >= nx && ny >= nz) {
        u = px * tile
        t = pz * tile
      } else if (nx >= nz) {
        u = pz * tile
        t = py * tile
      } else {
        u = px * tile
        t = py * tile
      }
      uvs[i] = u
      uvs[i + 1] = t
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
    if (w <= 0.02 || h <= 0.02 || d <= 0.02) return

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

    for (const op of sorted) {
      this.addLocalBox(ctx, ctx.walls, curX, yStart, z1, op.start, yEnd, z2)
      this.addLocalBox(ctx, ctx.walls, op.start, yStart, z1, op.end, op.bottom, z2)
      this.addLocalBox(ctx, ctx.walls, op.start, op.top, z1, op.end, yEnd, z2)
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

    for (const op of sorted) {
      this.addLocalBox(ctx, ctx.walls, x1, yStart, curZ, x2, yEnd, op.start)
      this.addLocalBox(ctx, ctx.walls, x1, yStart, op.start, x2, op.bottom, op.end)
      this.addLocalBox(ctx, ctx.walls, x1, op.top, op.start, x2, yEnd, op.end)
      curZ = op.end
    }
    this.addLocalBox(ctx, ctx.walls, x1, yStart, curZ, x2, yEnd, zEnd)
  }

  private addEnterableHouse(
    scene: Scene,
    paint: Color3,
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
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

    // Each house gets its own painted wall mesh; interior stairs share the house colour.
    const houseWalls: Mesh[] = []
    const ctx: BuildContext = {
      scene,
      walls: houseWalls,
      floors,
      roofs,
      wood,
      origin: new Vector3(x, gy, z),
      rotY,
    }

    const wt = 0.28
    const f1Top = 3.35

    this.addLocalBox(ctx, floors, -hw - 0.15, -plinthDepth, -hd - 0.15, hw + 0.15, 0.2, hd + 0.15)
    this.addLocalBox(ctx, floors, -1.2, -plinthDepth, -hd - 0.65, 1.2, 0.0, -hd - 0.15)
    this.addLocalBox(ctx, floors, -1.2, -plinthDepth, -hd - 1.15, 1.2, -0.25, -hd - 0.65)
    this.addLocalBox(ctx, floors, -1.1, -plinthDepth, hd + 0.15, 1.1, 0.0, hd + 0.65)
    this.addLocalBox(ctx, floors, -1.1, -plinthDepth, hd + 0.65, 1.1, -0.25, hd + 1.15)

    const winX = Math.max(1.8, hw * 0.54)
    this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, 0.2, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.65 },
      { start: -1.0, end: 1.0, bottom: 0.2, top: 2.55 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.65 },
    ])
    this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, 0.2, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.65 },
      { start: -0.9, end: 0.9, bottom: 0.2, top: 2.55 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.65 },
    ])

    const winZ = Math.max(1.4, hd * 0.45)
    this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, 0.2, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.65 },
      { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.65 },
    ])
    this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, 0.2, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.65 },
      { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.65 },
    ])

    const partX = -hw * 0.32
    this.addWallX(ctx, partX, 0.2, -hd + wt, hd - wt, 0.2, f1Top, [
      { start: -0.8, end: 0.8, bottom: 0.2, top: 2.45 },
    ])
    this.addLocalBox(ctx, wood, -hw + 0.5, 0.2, -hd + 0.5, -hw + 1.45, 1.05, -hd + 1.45)
    this.addLocalBox(ctx, wood, partX - 1.1, 0.2, hd - 1.3, partX - 0.2, 0.95, hd - 0.45)

    let roofBaseY = f1Top
    if (floorCount >= 2) {
      const f2FloorY = 3.65
      const f2Top = 6.75
      const stairX1 = 0.75
      const stairX2 = 2.45
      const stairZ1 = -hd * 0.48
      const stairZ2 = hd * 0.48
      const steps = 14
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps
        const t1 = (i + 1) / steps
        const sz1 = stairZ1 + (stairZ2 - stairZ1) * t0
        const sz2 = stairZ1 + (stairZ2 - stairZ1) * t1 + 0.05
        const sy2 = 0.2 + (f2FloorY - 0.2) * t1
        this.addLocalBox(ctx, ctx.walls, stairX1, sy2 - 0.26, sz1, stairX2, sy2, sz2)
      }
      this.addLocalBox(ctx, ctx.walls, stairX1 - 0.1, 0.2, stairZ1, stairX1, 1.1, stairZ1 + 0.25)
      this.addLocalBox(ctx, ctx.walls, stairX2, 0.2, stairZ1, stairX2 + 0.1, 1.1, stairZ1 + 0.25)
      this.addLocalBox(ctx, floors, -hw, f1Top, -hd, stairX1 - 0.05, f2FloorY, hd)
      this.addLocalBox(ctx, floors, stairX2 + 0.05, f1Top, -hd, hw, f2FloorY, hd)
      this.addLocalBox(ctx, floors, stairX1 - 0.05, f1Top, -hd, stairX2 + 0.05, f2FloorY, stairZ1 - 0.08)
      this.addLocalBox(ctx, floors, stairX1 - 0.05, f1Top, stairZ2 + 0.05, stairX2 + 0.05, f2FloorY, hd)

      const balcZ = -hd - 1.4
      this.addLocalBox(ctx, floors, -hw * 0.78, f1Top, balcZ, hw * 0.78, f2FloorY, -hd)
      this.addLocalBox(ctx, ctx.walls, -hw * 0.78, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, balcZ + 0.2)
      this.addLocalBox(ctx, ctx.walls, -hw * 0.78, f2FloorY, balcZ, -hw * 0.78 + 0.2, f2FloorY + 0.95, -hd)
      this.addLocalBox(ctx, ctx.walls, hw * 0.78 - 0.2, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, -hd)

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
      this.addWallX(ctx, -0.5, 0.2, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -0.75, end: 0.75, bottom: f2FloorY, top: f2FloorY + 2.3 },
      ])
      this.addLocalBox(ctx, wood, -hw + 0.5, f2FloorY, hd - 1.4, -hw + 1.45, f2FloorY + 0.9, hd - 0.45)
      roofBaseY = f2Top
    }

    this.addLocalBox(ctx, roofs, -hw - 0.35, roofBaseY, -hd - 0.35, hw + 0.35, roofBaseY + 0.24, hd + 0.35)
    const roofOverhangW = w + 0.9
    const roofOverhangD = d * 0.62
    const slope = 0.35
    const offset = d * 0.24
    const cos = Math.cos(rotY)
    const sin = Math.sin(rotY)

    this.addWorldBox(
      scene,
      roofs,
      'roofSlope1',
      roofOverhangW,
      0.32,
      roofOverhangD,
      new Vector3(x + sin * offset, gy + roofBaseY + 0.65, z + cos * offset),
      rotY,
      slope,
    )
    this.addWorldBox(
      scene,
      roofs,
      'roofSlope2',
      roofOverhangW,
      0.32,
      roofOverhangD,
      new Vector3(x - sin * offset, gy + roofBaseY + 0.65, z - cos * offset),
      rotY,
      -slope,
    )

    const mergedWalls = Mesh.MergeMeshes(houseWalls, true, true)
    if (mergedWalls) {
      mergedWalls.name = `houseWalls_${x}_${z}`
      mergedWalls.material = this.plasterMaterial(scene, paint, `housePaint_${x}_${z}`)
      mergedWalls.isPickable = true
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
      origin: new Vector3(x, gy, z),
      rotY,
    }
    const t = 0.14
    this.addLocalBox(ctx, containers, -1.3, -0.6, -3.2, 1.3, t, 3.2)
    this.addLocalBox(ctx, containers, -1.3, 2.6 - t, -3.2, 1.3, 2.6, 3.2)
    this.addLocalBox(ctx, containers, -1.3, t, -3.2, -1.3 + t, 2.6 - t, 3.2)
    this.addLocalBox(ctx, containers, 1.3 - t, t, -3.2, 1.3, 2.6 - t, 3.2)
    this.addLocalBox(ctx, containers, -1.3 + t, t, 3.2 - t, 1.3 - t, 2.6 - t, 3.2)
  }

  private buildEastVillage(
    scene: Scene,
    boundary: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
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
      this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, h.x, h.z, h.w, h.d, h.floors, h.rot)
    }

    // Village boundary walls follow the ground: stacked segments each sitting on the
    // terrain height under their own centre, so the wall never floats or buries itself.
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
        this.addWorldBox(
          scene,
          boundary,
          'villageWallSeg',
          Math.hypot(stepX, stepZ) + 0.05,
          height + 1.2,
          thick,
          new Vector3(mx, gy + (height + 1.2) * 0.5 - 0.6, mz),
          angle,
        )
      }
    }

    buildGroundWall(368, -46, 444, -46, 3.0, 0.5)
    buildGroundWall(368, 52, 444, 52, 3.0, 0.5)
    const crateGy = this.getHeightAt(405, 0)
    this.addWorldBox(scene, wood, 'villageCrate1', 1.4, 1.4, 1.4, new Vector3(392, crateGy + 0.7, -14), 0.3)
    this.addWorldBox(scene, wood, 'villageCrate2', 1.2, 1.2, 1.2, new Vector3(418, crateGy + 0.6, 16), -0.2)
  }

  private buildSouthSupplyPort(
    scene: Scene,
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    containers: Mesh[],
    paintFor: () => Color3,
  ): void {
    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, -42, 385, 18, 12, 2, 0)
    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, 44, 385, 18, 12, 2, 0)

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
        this.addWalkInContainer(scene, containers, s.x, s.z, s.rot + 0.03, false, 2.6)
      }
    }
  }

  private buildNorthWestAirfield(
    scene: Scene,
    boundary: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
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

    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, -285, -284, 15, 11, 2, -angle)
    this.addEnterableHouse(scene, paintFor(), floors, roofs, wood, -245, -274, 15, 11, 2, -angle)

    const atcY = this.getHeightAt(-215, -275)
    this.addWorldBox(scene, boundary, 'atcTower', 7, 14, 7, new Vector3(-215, atcY + 6.0, -275))
    this.addWorldBox(scene, roofs, 'atcRoof', 9.5, 1.2, 9.5, new Vector3(-215, atcY + 13.5, -275))
  }

  private buildCommandHqCompound(
    scene: Scene,
    boundary: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
  ): void {
    const gy = this.getHeightAt(0, 0)
    this.addWorldBox(scene, boundary, 'hqWallNW', 28, 3.0, 0.6, new Vector3(-24, gy + 0.9, -38))
    this.addWorldBox(scene, boundary, 'hqWallNE', 28, 3.0, 0.6, new Vector3(24, gy + 0.9, -38))
    this.addWorldBox(scene, boundary, 'hqWallSW', 28, 3.0, 0.6, new Vector3(-24, gy + 0.9, 38))
    this.addWorldBox(scene, boundary, 'hqWallSE', 28, 3.0, 0.6, new Vector3(24, gy + 0.9, 38))

    this.addWorldBox(scene, roofs, 'hqNorthGateRoof', 14, 0.5, 4.5, new Vector3(0, gy + 4.8, -38))
    this.addWorldBox(scene, boundary, 'hqNGateP1', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, -39.6))
    this.addWorldBox(scene, boundary, 'hqNGateP2', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, -39.6))
    this.addWorldBox(scene, boundary, 'hqNGateP3', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, -36.4))
    this.addWorldBox(scene, boundary, 'hqNGateP4', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, -36.4))

    this.addWorldBox(scene, roofs, 'hqSouthGateRoof', 14, 0.5, 4.5, new Vector3(0, gy + 4.8, 38))
    this.addWorldBox(scene, boundary, 'hqSGateP1', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, 39.6))
    this.addWorldBox(scene, boundary, 'hqSGateP2', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, 39.6))
    this.addWorldBox(scene, boundary, 'hqSGateP3', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, 36.4))
    this.addWorldBox(scene, boundary, 'hqSGateP4', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, 36.4))

    this.addWorldBox(scene, wood, 'hqCrate1', 1.4, 1.4, 1.4, new Vector3(-14, gy + 0.7, -12), 0.25)
    this.addWorldBox(scene, wood, 'hqCrate2', 1.2, 1.2, 1.2, new Vector3(16, gy + 0.6, 14), -0.3)
  }
         }
          
