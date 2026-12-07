import {
  Color3,
  DynamicTexture,
  Matrix,
  Mesh,
  MeshBuilder,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  TransformNode,
  Vector3,
  VertexData,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../../core/GameConfig'
import { AssetManager } from '../../core/AssetManager'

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
  private readonly wallsMesh: Mesh
  private readonly floorsMesh: Mesh
  private readonly roofsMesh: Mesh
  private readonly woodMesh: Mesh
  private readonly ironFenceMesh: Mesh
  private readonly ironChainMesh: Mesh
  private readonly containersMesh: Mesh
  private readonly runwayMesh: Mesh

  private readonly watchtowerSpots: WatchtowerSpot[] = [
    { x: 32, z: 32, rotY: -0.78, targetHeight: 16.5 },
    { x: -32, z: -32, rotY: 2.35, targetHeight: 16.5 },
    { x: 362, z: -42, rotY: 0.4, targetHeight: 16.5 },
    { x: -228, z: -286, rotY: 1.2, targetHeight: 16.5 },
  ]

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const wallTex = new Texture('/assets/textures/wall.jpg', scene)
    wallTex.uScale = 2
    wallTex.vScale = 2
    const wallMat = new StandardMaterial('buildingPlasterMat', scene)
    wallMat.diffuseTexture = wallTex
    wallMat.diffuseColor = new Color3(1.0, 0.98, 0.94)
    wallMat.emissiveColor = new Color3(0.2, 0.18, 0.16)
    wallMat.specularColor = new Color3(0.05, 0.05, 0.05)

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

    // Railway / Free Fire style heavy steel fence posts & pipes
    const ironFenceMat = new StandardMaterial('ironFenceMat', scene)
    ironFenceMat.diffuseColor = new Color3(0.24, 0.27, 0.3)
    ironFenceMat.emissiveColor = new Color3(0.06, 0.065, 0.075)
    ironFenceMat.specularColor = new Color3(0.45, 0.48, 0.54)
    ironFenceMat.specularPower = 36

    // See-through diamond chain-link wire mesh (enemy visible, player & bullets blocked)
    const chainTex = this.createChainLinkTexture(scene)
    const ironChainMat = new StandardMaterial('ironChainLinkMat', scene)
    ironChainMat.diffuseTexture = chainTex
    ironChainMat.useAlphaFromDiffuseTexture = true
    ironChainMat.alphaCutOff = 0.35
    ironChainMat.diffuseColor = new Color3(0.75, 0.78, 0.82)
    ironChainMat.emissiveColor = new Color3(0.12, 0.13, 0.15)
    ironChainMat.specularColor = new Color3(0.35, 0.38, 0.42)
    ironChainMat.backFaceCulling = false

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

    const wallParts: Mesh[] = []
    const floorParts: Mesh[] = []
    const roofParts: Mesh[] = []
    const woodParts: Mesh[] = []
    const ironFenceParts: Mesh[] = []
    const ironChainParts: Mesh[] = []
    const containerParts: Mesh[] = []
    const runwayParts: Mesh[] = []

    this.buildEastVillage(scene, wallParts, floorParts, roofParts, woodParts, ironFenceParts, ironChainParts)
    this.buildSouthSupplyPort(scene, wallParts, floorParts, roofParts, woodParts, containerParts)
    this.buildNorthWestAirfield(scene, wallParts, floorParts, roofParts, woodParts, runwayParts)
    this.buildCommandHqCompound(scene, wallParts, roofParts, woodParts, ironFenceParts, ironChainParts)

    for (const wt of this.watchtowerSpots) {
      this.addWatchtowerStairs(scene, woodParts, wt)
    }

    this.wallsMesh = Mesh.MergeMeshes(wallParts, true, true) ?? (wallParts[0] as Mesh)
    this.wallsMesh.material = wallMat
    this.wallsMesh.checkCollisions = true

    this.floorsMesh = Mesh.MergeMeshes(floorParts, true, true) ?? (floorParts[0] as Mesh)
    this.floorsMesh.material = floorMat
    this.floorsMesh.checkCollisions = true

    this.roofsMesh = Mesh.MergeMeshes(roofParts, true, true) ?? (roofParts[0] as Mesh)
    this.roofsMesh.material = roofMat

    this.woodMesh = Mesh.MergeMeshes(woodParts, true, true) ?? (woodParts[0] as Mesh)
    this.woodMesh.material = woodMat
    this.woodMesh.checkCollisions = true

    this.ironFenceMesh =
      Mesh.MergeMeshes(ironFenceParts, true, true) ?? (ironFenceParts[0] as Mesh)
    this.ironFenceMesh.material = ironFenceMat
    this.ironFenceMesh.isPickable = true
    this.ironFenceMesh.checkCollisions = true

    this.ironChainMesh =
      Mesh.MergeMeshes(ironChainParts, true, true) ?? (ironChainParts[0] as Mesh)
    this.ironChainMesh.material = ironChainMat
    this.ironChainMesh.isPickable = true
    this.ironChainMesh.checkCollisions = true

    this.containersMesh =
      Mesh.MergeMeshes(containerParts, true, true) ?? (containerParts[0] as Mesh)
    this.containersMesh.material = containerMat
    this.containersMesh.checkCollisions = true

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
      ...this.watchtowerSpots.map((wt) => ({
        file: 'watchtower.glb',
        x: wt.x,
        z: wt.z,
        rotY: wt.rotY,
        targetHeight: wt.targetHeight,
      })),

      { file: 'house_1.glb', x: 52, z: -18, rotY: -1.57, targetHeight: 8.5 },
      { file: 'house_1.glb', x: 356, z: 16, rotY: 1.57, targetHeight: 8.5 },
      { file: 'house_1.glb', x: 454, z: -16, rotY: -1.57, targetHeight: 8.5 },

      { file: 'house_2.glb', x: -52, z: 18, rotY: 1.57, targetHeight: 5.5 },
      { file: 'house_2.glb', x: 358, z: -16, rotY: 1.57, targetHeight: 5.5 },
      { file: 'house_2.glb', x: 452, z: 20, rotY: -1.57, targetHeight: 5.5 },

      { file: 'building_1.glb', x: 52, z: 22, rotY: -1.57, targetHeight: 13.5 },
      { file: 'building_1.glb', x: 24, z: 352, rotY: -1.57, targetHeight: 13.5 },
      { file: 'building_1.glb', x: -265, z: -286, rotY: 0.25, targetHeight: 13.5 },
    ]

    await Promise.all(
      placements.map(async (p) => {
        const gy = this.getHeightAt(p.x, p.z) - 0.15
        const wrapper = await assets.placeModel(
          folder,
          p.file,
          new Vector3(p.x, gy, p.z),
          p.rotY,
          { targetHeight: p.targetHeight, fixPbrMaterials: true },
        )
        if (wrapper) {
          this.prepareGlbBuilding(wrapper, p.file !== 'watchtower.glb')
        }
      }),
    )
  }

  /** Makes GLB walls double-sided & solid so walls never vanish from inside. */
  private prepareGlbBuilding(wrapper: TransformNode, openDoors: boolean): void {
    const meshes = wrapper.getChildMeshes(false)
    for (const m of meshes) {
      const name = m.name.toLowerCase()
      const matName = m.material?.name?.toLowerCase() ?? ''
      if (
        openDoors &&
        meshes.length > 1 &&
        (name.includes('door') || name.includes('gate') || matName.includes('door'))
      ) {
        m.isVisible = false
        m.isPickable = false
        m.checkCollisions = false
        m.setEnabled(false)
        continue
      }
      m.isPickable = true
      m.checkCollisions = true
      if (m.material) {
        m.material.backFaceCulling = false
      }
    }
  }

  /** Procedural diamond chain-link wire mesh (railway / Free Fire jaali). */
  private createChainLinkTexture(scene: Scene): DynamicTexture {
    const tex = new DynamicTexture('chainLinkWireTex', { width: 256, height: 256 }, scene, true)
    const ctx = tex.getContext()
    ctx.clearRect(0, 0, 256, 256)

    const step = 32
    // Dark steel shadow wire
    ctx.strokeStyle = 'rgba(34, 38, 44, 0.98)'
    ctx.lineWidth = 4.5
    for (let i = -256; i <= 512; i += step) {
      ctx.beginPath()
      ctx.moveTo(i, 0)
      ctx.lineTo(i + 256, 256)
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(i, 256)
      ctx.lineTo(i + 256, 0)
      ctx.stroke()
    }

    // Metallic silver highlight along wire strands
    ctx.strokeStyle = 'rgba(170, 178, 188, 0.92)'
    ctx.lineWidth = 1.6
    for (let i = -256; i <= 512; i += step) {
      ctx.beginPath()
      ctx.moveTo(i - 1, 0)
      ctx.lineTo(i + 255, 256)
      ctx.stroke()

      ctx.beginPath()
      ctx.moveTo(i - 1, 256)
      ctx.lineTo(i + 255, 0)
      ctx.stroke()
    }

    tex.hasAlpha = true
    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    tex.uScale = 4
    tex.vScale = 3
    tex.update()
    return tex
  }

  /**
   * Builds a Free Fire / Railway Station chain-link boundary fence:
   * solid steel posts + bottom curb + top/mid rails + angled top arm +
   * continuous solid-collider diamond wire mesh (enemy visible, player & bullets blocked).
   */
  private addIronFence(
    scene: Scene,
    frameParts: Mesh[],
    chainParts: Mesh[],
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    height = 2.45,
  ): void {
    const dx = x2 - x1
    const dz = z2 - z1
    const totalLen = Math.hypot(dx, dz)
    if (totalLen < 0.5) return

    const bayLen = 3.2
    const bays = Math.max(1, Math.round(totalLen / bayLen))
    const rotY = Math.atan2(-dz, dx)

    const addPost = (px: number, pz: number): void => {
      const gy = this.getHeightAt(px, pz)
      const bury = 0.75
      // Main vertical steel post
      this.addWorldBox(
        scene,
        frameParts,
        'ironPost',
        0.15,
        height + bury,
        0.15,
        new Vector3(px, gy + (height - bury) * 0.5, pz),
        rotY,
      )
      // Angled top security bracket (railway / military style)
      this.addWorldBox(
        scene,
        frameParts,
        'ironBracket',
        0.09,
        0.46,
        0.09,
        new Vector3(px, gy + height + 0.16, pz),
        rotY,
        0.55,
      )
    }

    for (let i = 0; i < bays; i++) {
      const t0 = i / bays
      const t1 = (i + 1) / bays
      const ax = x1 + dx * t0
      const az = z1 + dz * t0
      const bx = x1 + dx * t1
      const bz = z1 + dz * t1
      const mx = (ax + bx) * 0.5
      const mz = (az + bz) * 0.5
      const segLen = Math.hypot(bx - ax, bz - az)
      const midY = this.getHeightAt(mx, mz)

      addPost(ax, az)

      // Bottom solid curb (stops ground gaps on slopes)
      this.addWorldBox(
        scene,
        frameParts,
        'ironCurb',
        segLen + 0.08,
        0.48,
        0.2,
        new Vector3(mx, midY + 0.04, mz),
        rotY,
      )

      // Mid & top horizontal steel pipes
      this.addWorldBox(
        scene,
        frameParts,
        'ironMidPipe',
        segLen + 0.08,
        0.07,
        0.08,
        new Vector3(mx, midY + height * 0.52, mz),
        rotY,
      )
      this.addWorldBox(
        scene,
        frameParts,
        'ironTopPipe',
        segLen + 0.08,
        0.1,
        0.1,
        new Vector3(mx, midY + height - 0.06, mz),
        rotY,
      )

      // Continuous chain-link jaali panel (blocks movement & bullets, keeps enemy visible)
      const panelH = height - 0.18
      this.addWorldBox(
        scene,
        chainParts,
        'ironChainPanel',
        segLen + 0.06,
        panelH,
        0.08,
        new Vector3(mx, midY + panelH * 0.5 + 0.12, mz),
        rotY,
      )
    }

    addPost(x2, z2)
  }
    private addWatchtowerStairs(scene: Scene, wood: Mesh[], wt: WatchtowerSpot): void {
    const gy = this.getHeightAt(wt.x, wt.z)
    const empty: Mesh[] = []
    const ctx: BuildContext = {
      scene,
      walls: empty,
      floors: empty,
      roofs: empty,
      wood,
      origin: new Vector3(wt.x, gy, wt.z),
      rotY: wt.rotY,
    }

    const platformY = wt.targetHeight * 0.59
    const halfTower = wt.targetHeight * 0.18
    const sx1 = -halfTower - 1.85
    const sx2 = -halfTower - 0.1
    const zStart = -6.8
    const zEnd = 1.6
    const steps = 24

    const cos = Math.cos(wt.rotY)
    const sin = Math.sin(wt.rotY)
    const stairMidX = (sx1 + sx2) * 0.5
    const startWorldX = wt.x + stairMidX * cos + zStart * sin
    const startWorldZ = wt.z - stairMidX * sin + zStart * cos
    const startLocalGroundY = Math.min(0, this.getHeightAt(startWorldX, startWorldZ) - gy)

    for (let i = 0; i < steps; i++) {
      const t0 = i / steps
      const t1 = (i + 1) / steps
      const za = zStart + (zEnd - zStart) * t0
      const zb = zStart + (zEnd - zStart) * t1
      const z1 = Math.min(za, zb) - 0.04
      const z2 = Math.max(za, zb) + 0.04
      const sy2 = startLocalGroundY + (platformY - startLocalGroundY) * t1
      const sy1 = i === 0 ? startLocalGroundY - 0.8 : Math.max(startLocalGroundY - 0.5, sy2 - 0.36)
      this.addLocalBox(ctx, wood, sx1, sy1, z1, sx2, sy2, z2)

      if (i % 4 === 0 || i === steps - 1) {
        this.addLocalBox(ctx, wood, sx1, sy2, z1, sx1 + 0.14, sy2 + 1.05, z1 + 0.14)
      }
    }

    this.addLocalBox(
      ctx,
      wood,
      sx1 - 0.05,
      platformY - 0.35,
      zEnd - 0.1,
      -halfTower + 0.85,
      platformY,
      zEnd + 1.8,
    )
    this.addLocalBox(ctx, wood, sx1 - 0.05, platformY, zEnd + 1.66, sx1 + 0.1, platformY + 1.05, zEnd + 1.8)
    this.addLocalBox(
      ctx,
      wood,
      sx1 - 0.05,
      platformY + 0.9,
      zEnd + 1.66,
      -halfTower + 0.5,
      platformY + 1.05,
      zEnd + 1.8,
    )
    this.addLocalBox(ctx, wood, sx1 - 0.05, platformY + 0.9, zEnd - 0.1, sx1 + 0.1, platformY + 1.05, zEnd + 1.8)

    const postBottomY = startLocalGroundY - 2.2
    this.addLocalBox(ctx, wood, sx1 - 0.05, postBottomY, zEnd + 1.45, sx1 + 0.25, platformY, zEnd + 1.75)
    this.addLocalBox(ctx, wood, sx1 - 0.05, postBottomY, zEnd - 0.05, sx1 + 0.25, platformY, zEnd + 0.25)
    const midZ = (zStart + zEnd) * 0.5
    this.addLocalBox(ctx, wood, sx1 - 0.05, postBottomY, midZ - 0.15, sx1 + 0.25, platformY * 0.5, midZ + 0.15)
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
    const hCenter = this.getHeightAt(x, z)
    const h1 = this.getHeightAt(x - hw, z - hd)
    const h2 = this.getHeightAt(x + hw, z - hd)
    const h3 = this.getHeightAt(x - hw, z + hd)
    const h4 = this.getHeightAt(x + hw, z + hd)
    const minCornerY = Math.min(hCenter, h1, h2, h3, h4)
    const maxCornerY = Math.max(hCenter, h1, h2, h3, h4)

    const gy = maxCornerY
    const plinthDepth = Math.max(3.0, gy - minCornerY + 2.4)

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

    this.addLocalBox(ctx, floors, -hw - 0.15, -plinthDepth, -hd - 0.15, hw + 0.15, 0.2, hd + 0.15)

    this.addLocalBox(ctx, floors, -1.2, -plinthDepth, -hd - 0.65, 1.2, 0.0, -hd - 0.15)
    this.addLocalBox(ctx, floors, -1.2, -plinthDepth, -hd - 1.15, 1.2, -0.25, -hd - 0.65)
    this.addLocalBox(ctx, floors, -1.1, -plinthDepth, hd + 0.15, 1.1, 0.0, hd + 0.65)
    this.addLocalBox(ctx, floors, -1.1, -plinthDepth, hd + 0.65, 1.1, -0.25, hd + 1.15)

    const winX = Math.max(1.8, hw * 0.54)
    this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, 0.2, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.3 },
      { start: -1.0, end: 1.0, bottom: 0.2, top: 2.55 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.3 },
    ])

    this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, 0.2, f1Top, [
      { start: -winX - 0.65, end: -winX + 0.65, bottom: 1.05, top: 2.3 },
      { start: -0.9, end: 0.9, bottom: 0.2, top: 2.55 },
      { start: winX - 0.65, end: winX + 0.65, bottom: 1.05, top: 2.3 },
    ])

    const winZ = Math.max(1.4, hd * 0.45)
    this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, 0.2, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.3 },
      { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.3 },
    ])

    this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, 0.2, f1Top, [
      { start: -winZ - 0.6, end: -winZ + 0.6, bottom: 1.05, top: 2.3 },
      { start: winZ - 0.6, end: winZ + 0.6, bottom: 1.05, top: 2.3 },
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
      const stairZ1 = -hd * 0.44
      const stairZ2 = hd * 0.44

      const steps = 16
      for (let i = 0; i < steps; i++) {
        const t0 = i / steps
        const t1 = (i + 1) / steps
        const sz1 = stairZ1 + (stairZ2 - stairZ1) * t0 - 0.03
        const sz2 = stairZ1 + (stairZ2 - stairZ1) * t1 + 0.08
        const sy2 = 0.2 + (f2FloorY - 0.2) * t1
        const sy1 = Math.max(0.2, sy2 - 0.34)
        this.addLocalBox(ctx, wood, stairX1 - 0.06, sy1, sz1, stairX2 + 0.06, sy2, sz2)
      }
      this.addLocalBox(ctx, wood, stairX1 - 0.14, 0.2, stairZ1, stairX1 - 0.02, 1.1, stairZ1 + 0.22)
      this.addLocalBox(ctx, wood, stairX2 + 0.02, 0.2, stairZ1, stairX2 + 0.14, 1.1, stairZ1 + 0.22)

      this.addLocalBox(ctx, floors, -hw, f1Top, -hd, stairX1 - 0.04, f2FloorY, hd)
      this.addLocalBox(ctx, floors, stairX2 + 0.04, f1Top, -hd, hw, f2FloorY, hd)
      this.addLocalBox(ctx, floors, stairX1 - 0.04, f1Top, -hd, stairX2 + 0.04, f2FloorY, stairZ1 - 0.06)
      this.addLocalBox(ctx, floors, stairX1 - 0.04, f1Top, stairZ2 - 0.06, stairX2 + 0.04, f2FloorY, hd)

      this.addLocalBox(ctx, wood, stairX1 - 0.14, f2FloorY, stairZ1 - 0.06, stairX1 - 0.02, f2FloorY + 0.9, stairZ2)
      this.addLocalBox(ctx, wood, stairX2 + 0.02, f2FloorY, stairZ1 - 0.06, stairX2 + 0.14, f2FloorY + 0.9, stairZ2)
      this.addLocalBox(ctx, wood, stairX1 - 0.14, f2FloorY, stairZ1 - 0.14, stairX2 + 0.14, f2FloorY + 0.9, stairZ1 - 0.02)

      const balcZ = -hd - 1.4
      this.addLocalBox(ctx, floors, -hw * 0.78, f1Top, balcZ, hw * 0.78, f2FloorY, -hd)
      this.addLocalBox(ctx, walls, -hw * 0.78, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, balcZ + 0.2)
      this.addLocalBox(ctx, walls, -hw * 0.78, f2FloorY, balcZ, -hw * 0.78 + 0.2, f2FloorY + 0.95, -hd)
      this.addLocalBox(ctx, walls, hw * 0.78 - 0.2, f2FloorY, balcZ, hw * 0.78, f2FloorY + 0.95, -hd)

      this.addWallZ(ctx, -hd + wt * 0.5, wt, -hw, hw, f2FloorY, f2Top, [
        { start: -winX - 0.6, end: -winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
        { start: -0.9, end: 0.9, bottom: f2FloorY, top: f2FloorY + 2.35 },
        { start: winX - 0.6, end: winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
      ])

      this.addWallZ(ctx, hd - wt * 0.5, wt, -hw, hw, f2FloorY, f2Top, [
        { start: -winX - 0.6, end: -winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
        { start: winX - 0.6, end: winX + 0.6, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
      ])

      this.addWallX(ctx, -hw + wt * 0.5, wt, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -winZ - 0.55, end: -winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
        { start: winZ - 0.55, end: winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
      ])

      this.addWallX(ctx, hw - wt * 0.5, wt, -hd + wt, hd - wt, f2FloorY, f2Top, [
        { start: -winZ - 0.55, end: -winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
        { start: winZ - 0.55, end: winZ + 0.55, bottom: f2FloorY + 0.9, top: f2FloorY + 2.15 },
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
    walls: Mesh[],
    floors: Mesh[],
    roofs: Mesh[],
    wood: Mesh[],
    ironFences: Mesh[],
    ironChains: Mesh[],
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

    // Free Fire / Railway chain-link boundary fences around East Village
    this.addIronFence(scene, ironFences, ironChains, 368, -46, 398, -46, 2.4)
    this.addIronFence(scene, ironFences, ironChains, 412, -46, 444, -46, 2.4)
    this.addIronFence(scene, ironFences, ironChains, 368, 52, 398, 52, 2.4)
    this.addIronFence(scene, ironFences, ironChains, 412, 52, 444, 52, 2.4)

    const gy = this.getHeightAt(405, 0)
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
    ironFences: Mesh[],
    ironChains: Mesh[],
  ): void {
    const gy = this.getHeightAt(0, 0)

    // Free Fire / Railway chain-link boundary fences around Command HQ
    this.addIronFence(scene, ironFences, ironChains, -38, -38, -9, -38, 2.55)
    this.addIronFence(scene, ironFences, ironChains, 9, -38, 38, -38, 2.55)
    this.addIronFence(scene, ironFences, ironChains, -38, 38, -9, 38, 2.55)
    this.addIronFence(scene, ironFences, ironChains, 9, 38, 38, 38, 2.55)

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

    this.addWorldBox(scene, wood, 'hqCrate1', 1.4, 1.4, 1.4, new Vector3(-14, gy + 0.7, -12), 0.25)
    this.addWorldBox(scene, wood, 'hqCrate2', 1.2, 1.2, 1.2, new Vector3(16, gy + 0.6, 14), -0.3)
  }
    }
      
