import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'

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

export class BuildingSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly wallsMesh: Mesh
  private readonly floorsMesh: Mesh
  private readonly roofsMesh: Mesh
  private readonly woodMesh: Mesh
  private readonly containersMesh: Mesh
  private readonly runwayMesh: Mesh

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const wallTex = new Texture('/assets/textures/wall.jpg', scene)
    wallTex.uScale = 2
    wallTex.vScale = 2
    const wallMat = new StandardMaterial('buildingPlasterMat', scene)
    wallMat.diffuseTexture = wallTex
    wallMat.diffuseColor = new Color3(1.0, 0.98, 0.94)
    wallMat.emissiveColor = new Color3(0.18, 0.16, 0.14)
    wallMat.specularColor = new Color3(0.05, 0.05, 0.05)

    const floorTex = new Texture('/assets/textures/soil.jpg', scene)
    floorTex.uScale = 3
    floorTex.vScale = 3
    const floorMat = new StandardMaterial('buildingConcreteFloorMat', scene)
    floorMat.diffuseTexture = floorTex
    floorMat.diffuseColor = new Color3(0.75, 0.74, 0.72)
    floorMat.specularColor = new Color3(0.05, 0.05, 0.05)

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
    woodMat.diffuseColor = new Color3(0.95, 0.9, 0.84)
    woodMat.specularColor = new Color3(0.06, 0.06, 0.06)

    const containerTex = new Texture('/assets/textures/container.jpg', scene)
    containerTex.uScale = 1
    containerTex.vScale = 1
    const containerMat = new StandardMaterial('shippingContainerMat', scene)
    containerMat.diffuseTexture = containerTex
    containerMat.diffuseColor = new Color3(0.95, 0.96, 0.98)
    containerMat.specularColor = new Color3(0.12, 0.12, 0.12)

    const runwayTex = new Texture('/assets/textures/asphalt.jpg', scene)
    runwayTex.uScale = 3
    runwayTex.vScale = 2
    const runwayMat = new StandardMaterial('airfieldRunwayMat', scene)
    runwayMat.diffuseTexture = runwayTex
    runwayMat.diffuseColor = new Color3(0.45, 0.47, 0.5)
    runwayMat.specularColor = new Color3(0.05, 0.05, 0.05)
    runwayMat.zOffset = -2

    const wallParts: Mesh[] = []
    const floorParts: Mesh[] = []
    const roofParts: Mesh[] = []
    const woodParts: Mesh[] = []
    const containerParts: Mesh[] = []
    const runwayParts: Mesh[] = []

    this.buildEastVillage(scene, wallParts, floorParts, roofParts, woodParts)
    this.buildSouthSupplyPort(scene, wallParts, floorParts, roofParts, woodParts, containerParts)
    this.buildNorthWestAirfield(scene, wallParts, floorParts, roofParts, woodParts, runwayParts)
    this.buildCommandHqCompound(scene, wallParts, roofParts, woodParts)

    this.wallsMesh = Mesh.MergeMeshes(wallParts, true, true) ?? (wallParts[0] as Mesh)
    this.wallsMesh.material = wallMat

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
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    this.containersMesh.setEnabled(q !== 'low')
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
    list.push(m)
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
    walls: Mesh[],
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
    // Sample center + 4 corners so hillside houses sit firmly anchored into slopes
    const hCenter = this.getHeightAt(x, z)
    const h1 = this.getHeightAt(x - hw, z - hd)
    const h2 = this.getHeightAt(x + hw, z - hd)
    const h3 = this.getHeightAt(x - hw, z + hd)
    const h4 = this.getHeightAt(x + hw, z + hd)
    const minCornerY = Math.min(hCenter, h1, h2, h3, h4)
    const gy = (hCenter + minCornerY) * 0.5
    const plinthDepth = Math.max(2.5, gy - minCornerY + 1.8)

    const ctx: BuildContext = {
      scene,
      walls,
      floors,
      roofs,
      wood,
      origin: new Vector3(x, gy, z),
      rotY,
    }

    const wt = 0.28
    const f1Top = 3.35

    // Deep concrete plinth foundation so no corner ever floats on hills
    this.addLocalBox(ctx, floors, -hw - 0.15, -plinthDepth, -hd - 0.15, hw + 0.15, 0.16, hd + 0.15)

    // Ground floor exterior walls with doors & windows
    const winX = Math.max(1.6, hw * 0.52)
    this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, 0.16, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.25 },
      { start: -0.85, end: 0.85, bottom: 0.16, top: 2.45 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.25 },
    ])

    this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, 0.16, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.25 },
      { start: -0.8, end: 0.8, bottom: 0.16, top: 2.45 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.25 },
    ])

    const winZ = Math.max(1.4, hd * 0.45)
    this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, 0.16, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.25 },
      { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.25 },
    ])

    this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, 0.16, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.25 },
    ])

    // Indoor room partition wall with doorway
    const partX = -hw * 0.25
    this.addWallX(ctx, partX, 0.2, -hd + wt, hd - wt, 0.16, f1Top, [
      { start: -0.75, end: 0.75, bottom: 0.16, top: 2.4 },
    ])

    // Indoor wooden loot crates
    this.addLocalBox(ctx, wood, -hw + 0.5, 0.16, -hd + 0.5, -hw + 1.5, 1.06, -hd + 1.5)
    this.addLocalBox(ctx, wood, partX - 1.1, 0.16, hd - 1.3, partX - 0.2, 0.96, hd - 0.45)

    let roofBaseY = f1Top

    if (floorCount >= 2) {
      const f2FloorY = 3.6
      const f2Top = 6.65
      const stairX1 = hw - 1.75
      const stairX2 = hw - wt - 0.05
      const stairZ1 = -hd * 0.55
      const stairZ2 = hd * 0.55

      const steps = 14
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps
        const t1 = (i + 1) / steps
        const sz1 = stairZ1 + (stairZ2 - stairZ1) * t0
        const sz2 = stairZ1 + (stairZ2 - stairZ1) * t1 + 0.05
        const sy2 = 0.16 + (f2FloorY - 0.16) * t1
        this.addLocalBox(ctx, wood, stairX1, sy2 - 0.24, sz1, stairX2, sy2, sz2)
      }

      this.addLocalBox(ctx, floors, -hw, f1Top, -hd, stairX1 - 0.08, f2FloorY, hd)
      this.addLocalBox(ctx, floors, stairX1 - 0.08, f1Top, -hd, hw, f2FloorY, stairZ1 - 0.1)

      const balcZ = -hd - 1.35
      this.addLocalBox(ctx, floors, -hw * 0.78, f1Top, balcZ, hw * 0.78, f2FloorY, -hd)
      this.addLocalBox(ctx, walls, -hw * 0.78, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, balcZ + 0.2)
      this.addLocalBox(ctx, walls, -hw * 0.78, f2FloorY, balcZ, -hw * 0.78 + 0.2, f2FloorY + 0.95, -hd)
      this.addLocalBox(ctx, walls, hw * 0.78 - 0.2, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, -hd)

      this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, f2FloorY, f2Top, [
        { start: -winX - 0.6, end: -winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
        { start: -0.8, end: 0.8, bottom: f2FloorY, top: f2FloorY + 2.3 },
        { start: winX - 0.6, end: winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
      ])

      this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, f2FloorY, f2Top, [
        { start: -winX - 0.6, end: -winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
        { start: winX - 0.6, end: winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
      ])

      this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -winZ - 0.55, end: -winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
        { start: winZ - 0.55, end: winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
      ])

      this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -winZ - 0.55, end: -winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
        { start: winZ - 0.55, end: winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.1 },
      ])

      this.addWallX(ctx, -0.4, 0.2, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -0.7, end: 0.7, bottom: f2FloorY, top: f2FloorY + 2.25 },
      ])
      this.addLocalBox(ctx, wood, -hw + 0.5, f2FloorY, hd - 1.4, -hw + 1.45, f2FloorY + 0.9, hd - 0.45)

      roofBaseY = f2Top
    }

    this.addLocalBox(ctx, roofs, -hw - 0.35, roofBaseY, -hd - 0.35, hw + 0.35, roofBaseY + 0.22, hd + 0.35)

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
    this.addLocalBox(ctx, containers, -1.3, -0.5, -3.2, 1.3, t, 3.2)
    this.addLocalBox(ctx, containers, -1.3, 2.6 - t, -3.2, 1.3, 2.6, 3.2)
    this.addLocalBox(ctx, containers, -1.3, t, -3.2, -1.3 + t, 2.6 - t, 3.2)
    this.addLocalBox(ctx, containers, 1.3 - t, t, -3.2, 1.3, 2.6 - t, 3.2)
    this.addLocalBox(ctx, containers, -1.3 + t, t, 3.2 - t, 1.3 - t, 2.6 - t, 3.2)
  }

  private buildEastVillage(
    scene: Scene,
    walls: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
  ): void {
    const houses: Array<{ x: number; z: number; w: number; d: number; floors: number; rot: number }> =
      [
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
      this.addEnterableHouse(scene, walls, floors, roofs, wood, h.x, h.z, h.w, h.d, h.floors, h.rot)
    }

    const gy = this.getHeightAt(405, 0)
    this.addWorldBox(scene, walls, 'villageWallN', 76, 2.6, 0.5, new Vector3(406, gy + 0.5, -46))
    this.addWorldBox(scene, walls, 'villageWallS', 76, 2.6, 0.5, new Vector3(406, gy + 0.5, 52))
    this.addWorldBox(scene, wood, 'villageCrate1', 1.4, 1.4, 1.4, new Vector3(392, gy + 0.7, -14), 0.3)
    this.addWorldBox(scene, wood, 'villageCrate2', 1.2, 1.2, 1.2, new Vector3(418, gy + 0.6, 16), -0.2)
  }

  private buildSouthSupplyPort(
    scene: Scene,
    walls: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    containers: Mesh[],
  ): void {
    this.addEnterableHouse(scene, walls, floors, roofs, wood, -42, 385, 18, 12, 2, 0)
    this.addEnterableHouse(scene, walls, floors, roofs, wood, 44, 385, 18, 12, 2, 0)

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
    walls: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    runway: Mesh[],
  ): void {
    // Ground-hugging multi-segment runway so it never floats off the coastal slope
    const startX = -325
    const startZ = -328
    const endX = -205
    const endZ = -298
    const segs = 16
    const angle = Math.atan2(endZ - startZ, endX - startX)

    for (let i = 0; i < segs; i++) {
      const t = (i + 0.5) / segs
      const sx = startX + (endX - startX) * t
      const sz = startZ + (endZ - startZ) * t
      const sy = Math.max(0.85, this.getHeightAt(sx, sz) + 0.22)
      this.addWorldBox(
        scene,
        runway,
        `runwaySeg_${i}`,
        8.2,
        0.55,
        17,
        new Vector3(sx, sy, sz),
        -angle,
      )
    }

    this.addEnterableHouse(scene, walls, floors, roofs, wood, -285, -284, 15, 11, 2, -angle)
    this.addEnterableHouse(scene, walls, floors, roofs, wood, -245, -274, 15, 11, 2, -angle)

    const atcY = this.getHeightAt(-215, -275)
    this.addWorldBox(scene, walls, 'atcTower', 7, 14, 7, new Vector3(-215, atcY + 6.0, -275))
    this.addWorldBox(scene, roofs, 'atcRoof', 9.5, 1.2, 9.5, new Vector3(-215, atcY + 13.5, -275))
  }

  private buildCommandHqCompound(
    scene: Scene,
    walls: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
  ): void {
    const gy = this.getHeightAt(0, 0)
    this.addWorldBox(scene, walls, 'hqWallNW', 28, 3.0, 0.6, new Vector3(-24, gy + 0.9, -38))
    this.addWorldBox(scene, walls, 'hqWallNE', 28, 3.0, 0.6, new Vector3(24, gy + 0.9, -38))
    this.addWorldBox(scene, walls, 'hqWallSW', 28, 3.0, 0.6, new Vector3(-24, gy + 0.9, 38))
    this.addWorldBox(scene, walls, 'hqWallSE', 28, 3.0, 0.6, new Vector3(24, gy + 0.9, 38))

    // Gate Roofs WITH 4 solid support pillars so they never float in mid-air
    this.addWorldBox(scene, roofs, 'hqNorthGateRoof', 14, 0.5, 4.5, new Vector3(0, gy + 4.8, -38))
    this.addWorldBox(scene, walls, 'hqNGateP1', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, -39.6))
    this.addWorldBox(scene, walls, 'hqNGateP2', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, -39.6))
    this.addWorldBox(scene, walls, 'hqNGateP3', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, -36.4))
    this.addWorldBox(scene, walls, 'hqNGateP4', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, -36.4))

    this.addWorldBox(scene, roofs, 'hqSouthGateRoof', 14, 0.5, 4.5, new Vector3(0, gy + 4.8, 38))
    this.addWorldBox(scene, walls, 'hqSGateP1', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, 39.6))
    this.addWorldBox(scene, walls, 'hqSGateP2', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, 39.6))
    this.addWorldBox(scene, walls, 'hqSGateP3', 0.7, 5.2, 0.7, new Vector3(-6.4, gy + 2.2, 36.4))
    this.addWorldBox(scene, walls, 'hqSGateP4', 0.7, 5.2, 0.7, new Vector3(6.4, gy + 2.2, 36.4))

    this.addWorldBox(scene, wood, 'hqGateCrate1', 1.4, 1.4, 1.4, new Vector3(-5.2, gy + 0.7, -36), 0.15)
    
