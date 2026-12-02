import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Vector3,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'

/**
 * Battle Royale Points of Interest across the 1300m island:
 * 1. East Village (8 houses & compound walls across Bridge 1)
 * 2. South Supply Port (18 stacked shipping containers + 2 warehouses)
 * 3. North-West Airfield (runway + 2 aircraft hangars + ATC tower)
 * 4. Central Command HQ compound gates
 */
export class BuildingSystem {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly wallsMesh: Mesh
  private readonly roofsMesh: Mesh
  private readonly containersMesh: Mesh
  private readonly runwayMesh: Mesh

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const wallTex = this.createBuildingWallTexture(scene)
    const wallMat = new StandardMaterial('buildingPlasterMat', scene)
    wallMat.diffuseTexture = wallTex
    wallMat.diffuseColor = new Color3(0.95, 0.92, 0.86)
    wallMat.specularColor = new Color3(0.05, 0.05, 0.05)

    const roofMat = new StandardMaterial('buildingRoofTileMat', scene)
    roofMat.diffuseColor = new Color3(0.62, 0.28, 0.2)
    roofMat.specularColor = new Color3(0.06, 0.06, 0.06)

    const containerTex = this.createContainerTexture(scene)
    const containerMat = new StandardMaterial('shippingContainerMat', scene)
    containerMat.diffuseTexture = containerTex
    containerMat.diffuseColor = new Color3(0.95, 0.95, 0.95)
    containerMat.specularColor = new Color3(0.12, 0.12, 0.12)

    const runwayMat = new StandardMaterial('airfieldRunwayMat', scene)
    runwayMat.diffuseColor = new Color3(0.24, 0.26, 0.29)
    runwayMat.specularColor = new Color3(0.05, 0.05, 0.05)
    runwayMat.zOffset = -2

    const wallParts: Mesh[] = []
    const roofParts: Mesh[] = []
    const containerParts: Mesh[] = []
    const runwayParts: Mesh[] = []

    this.buildEastVillage(scene, wallParts, roofParts)
    this.buildSouthSupplyPort(scene, wallParts, roofParts, containerParts)
    this.buildNorthWestAirfield(scene, wallParts, roofParts, runwayParts)
    this.buildCommandHqCompound(scene, wallParts, roofParts)

    this.wallsMesh = Mesh.MergeMeshes(wallParts, true, true) ?? (wallParts[0] as Mesh)
    this.wallsMesh.material = wallMat

    this.roofsMesh = Mesh.MergeMeshes(roofParts, true, true) ?? (roofParts[0] as Mesh)
    this.roofsMesh.material = roofMat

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

  private addBox(
    scene: Scene,
    list: Mesh[],
    name: string,
    w: number,
    h: number,
    d: number,
    pos: Vector3,
    rotY = 0,
    rotZ = 0,
  ): void {
    const m = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, scene)
    m.bakeTransformIntoVertices(
      Matrix.Compose(Vector3.One(), Quaternion.FromEulerAngles(0, rotY, rotZ), pos),
    )
    list.push(m)
  }

  private addHouse(
    scene: Scene,
    walls: Mesh[],
    roofs: Mesh[],
    x: number,
    z: number,
    w: number,
    d: number,
    floors: number,
    rotY: number,
  ): void {
    const gy = this.getHeightAt(x, z)
    const wallH = floors * 3.4
    this.addBox(scene, walls, 'houseBody', w, wallH, d, new Vector3(x, gy + wallH * 0.5, z), rotY)

    const roofOverhangW = w + 0.9
    const roofOverhangD = d * 0.62
    const slope = 0.36
    const offset = d * 0.24
    const cos = Math.cos(rotY)
    const sin = Math.sin(rotY)

    const r1 = MeshBuilder.CreateBox(
      'roofSlope1',
      { width: roofOverhangW, height: 0.35, depth: roofOverhangD },
      scene,
    )
    r1.bakeTransformIntoVertices(
      Matrix.Compose(
        Vector3.One(),
        Quaternion.FromEulerAngles(slope, rotY, 0),
        new Vector3(x + sin * offset, gy + wallH + 0.55, z + cos * offset),
      ),
    )
    roofs.push(r1)

    const r2 = MeshBuilder.CreateBox(
      'roofSlope2',
      { width: roofOverhangW, height: 0.35, depth: roofOverhangD },
      scene,
    )
    r2.bakeTransformIntoVertices(
      Matrix.Compose(
        Vector3.One(),
        Quaternion.FromEulerAngles(-slope, rotY, 0),
        new Vector3(x - sin * offset, gy + wallH + 0.55, z - cos * offset),
      ),
    )
    roofs.push(r2)
  }

  private buildEastVillage(scene: Scene, walls: Mesh[], roofs: Mesh[]): void {
    const houses: Array<{ x: number; z: number; w: number; d: number; floors: number; rot: number }> =
      [
        { x: 375, z: -28, w: 11, d: 8, floors: 2, rot: 0.05 },
        { x: 405, z: -24, w: 9, d: 8, floors: 1, rot: -0.1 },
        { x: 432, z: -30, w: 12, d: 9, floors: 2, rot: 0.0 },
        { x: 378, z: 34, w: 10, d: 8, floors: 1, rot: 0.08 },
        { x: 408, z: 38, w: 12, d: 9, floors: 2, rot: -0.05 },
        { x: 438, z: 32, w: 9, d: 7, floors: 1, rot: 0.12 },
        { x: 422, z: 65, w: 11, d: 8, floors: 2, rot: 1.55 },
        { x: 386, z: -62, w: 10, d: 8, floors: 1, rot: 1.5 },
      ]

    for (const h of houses) {
      this.addHouse(scene, walls, roofs, h.x, h.z, h.w, h.d, h.floors, h.rot)
    }

    const gy = this.getHeightAt(405, 0)
    this.addBox(scene, walls, 'villageWallN', 76, 1.8, 0.5, new Vector3(406, gy + 0.9, -46))
    this.addBox(scene, walls, 'villageWallS', 76, 1.8, 0.5, new Vector3(406, gy + 0.9, 52))
  }

  private buildSouthSupplyPort(
    scene: Scene,
    walls: Mesh[],
    roofs: Mesh[],
    containers: Mesh[],
  ): void {
    this.addHouse(scene, walls, roofs, -42, 385, 22, 14, 2, 0)
    this.addHouse(scene, walls, roofs, 44, 385, 22, 14, 2, 0)

    const stacks: Array<{ x: number; z: number; rot: number; doubleStack: boolean }> = [
      { x: -18, z: 372, rot: 0, doubleStack: true },
      { x: -14.5, z: 372, rot: 0, doubleStack: false },
      { x: -18, z: 382, rot: 0.05, doubleStack: true },
      { x: -14.5, z: 382, rot: 0, doubleStack: true },
      { x: 16, z: 372, rot: 0, doubleStack: true },
      { x: 19.5, z: 372, rot: 0, doubleStack: false },
      { x: 16, z: 384, rot: -0.04, doubleStack: true },
      { x: -24, z: 404, rot: 1.57, doubleStack: true },
      { x: -12, z: 404, rot: 1.57, doubleStack: false },
      { x: 14, z: 404, rot: 1.57, doubleStack: true },
      { x: 26, z: 404, rot: 1.57, doubleStack: false },
    ]

    for (const s of stacks) {
      const gy = this.getHeightAt(s.x, s.z)
      this.addBox(
        scene,
        containers,
        'shippingContainer',
        2.6,
        2.6,
        6.4,
        new Vector3(s.x, gy + 1.3, s.z),
        s.rot,
      )
      if (s.doubleStack) {
        this.addBox(
          scene,
          containers,
          'shippingContainerTop',
          2.6,
          2.6,
          6.4,
          new Vector3(s.x, gy + 3.9, s.z),
          s.rot + 0.03,
        )
      }
    }
  }

  private buildNorthWestAirfield(
    scene: Scene,
    walls: Mesh[],
    roofs: Mesh[],
    runway: Mesh[],
  ): void {
    const gy = this.getHeightAt(-270, -315)
    this.addBox(scene, runway, 'airfieldRunway', 150, 0.35, 18, new Vector3(-270, gy + 0.18, -315), 0.25)

    this.addHouse(scene, walls, roofs, -295, -282, 20, 15, 2, 0.25)
    this.addHouse(scene, walls, roofs, -255, -272, 20, 15, 2, 0.25)

    this.addBox(scene, walls, 'atcTower', 7, 13, 7, new Vector3(-225, gy + 6.5, -280))
    this.addBox(scene, roofs, 'atcRoof', 9.5, 1.2, 9.5, new Vector3(-225, gy + 13.5, -280))
  }

  private buildCommandHqCompound(scene: Scene, walls: Mesh[], roofs: Mesh[]): void {
    const gy = this.getHeightAt(0, 0)
    this.addBox(scene, walls, 'hqWallNW', 28, 2.4, 0.6, new Vector3(-24, gy + 1.2, -38))
    this.addBox(scene, walls, 'hqWallNE', 28, 2.4, 0.6, new Vector3(24, gy + 1.2, -38))
    this.addBox(scene, walls, 'hqWallSW', 28, 2.4, 0.6, new Vector3(-24, gy + 1.2, 38))
    this.addBox(scene, walls, 'hqWallSE', 28, 2.4, 0.6, new Vector3(24, gy + 1.2, 38))

    this.addBox(scene, roofs, 'hqNorthGateRoof', 14, 0.5, 4.5, new Vector3(0, gy + 4.8, -38))
    this.addBox(scene, roofs, 'hqSouthGateRoof', 14, 0.5, 4.5, new Vector3(0, gy + 4.8, 38))
  }

  private createBuildingWallTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('buildingWallTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#dcd3c0'
    ctx.fillRect(0, 0, 256, 256)

    ctx.fillStyle = '#9b9588'
    ctx.fillRect(0, 118, 256, 16)
    ctx.fillRect(0, 238, 256, 18)

    for (const rowY of [28, 152]) {
      for (const colX of [26, 104, 182]) {
        ctx.fillStyle = '#4a463f'
        ctx.fillRect(colX - 3, rowY - 3, 46, 56)
        ctx.fillStyle = '#243647'
        ctx.fillRect(colX, rowY, 40, 50)
        ctx.fillStyle = 'rgba(160, 205, 235, 0.25)'
        ctx.fillRect(colX + 4, rowY + 4, 14, 42)
      }
    }

    tex.update()
    return tex
  }

  private createContainerTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('containerWallTex', { width: 128, height: 128 }, scene, true)
    const ctx = tex.getContext()
    ctx.fillStyle = '#b83b2b'
    ctx.fillRect(0, 0, 128, 128)

    for (let x = 0; x < 128; x += 8) {
      ctx.fillStyle = x % 16 === 0 ? 'rgba(255,255,255,0.14)' : 'rgba(0,0,0,0.2)'
      ctx.fillRect(x, 0, 4, 128)
    }
    tex.update()
    return tex
  }
                                            }
                    
