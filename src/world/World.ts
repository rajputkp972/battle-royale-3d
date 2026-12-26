import {
  Color3,
  Matrix,
  Mesh,
  MeshBuilder,
  Observer,
  Quaternion,
  Scene,
  StandardMaterial,
  Texture,
  Vector3,
  VertexBuffer,
} from '@babylonjs/core'
import { Camera } from '../player/Camera'
import { Character } from '../player/Character'
import { CharacterAnimation } from '../player/Animation'
import { MovePad } from '../player/MovePad'
import { Movement } from '../player/Movement'
import { Lighting } from './Lighting'
import { TerrainSystem } from './terrain/TerrainSystem'
import { GrassSystem } from './vegetation/GrassSystem'
import { TreeSystem } from './vegetation/TreeSystem'
import { WaterSystem } from './water/WaterSystem'
import { RoadSystem } from './RoadSystem'
import { BuildingSystem } from './buildings/BuildingSystem'
import { EnvironmentProps } from './EnvironmentProps'
import { SkyWeatherSystem } from './SkyWeatherSystem'
import type { GraphicsQuality } from '../core/GameConfig'
import { GraphicsPresets } from '../core/GameConfig'
import { TextureCache } from '../core/TextureCache'

export class World {
  readonly scene: Scene
  private readonly camera: Camera
  private readonly lighting: Lighting
  private readonly terrain: TerrainSystem
  private readonly grass: GrassSystem
  private readonly trees: TreeSystem
  private readonly water: WaterSystem
  private readonly roads: RoadSystem
  private readonly buildings: BuildingSystem
  private readonly props: EnvironmentProps
  private readonly skyWeather: SkyWeatherSystem

  private readonly character: Character
  private readonly characterAnim: CharacterAnimation
  private readonly movePad: MovePad
  private readonly movement: Movement
  private readonly structureMeshes: Mesh[] = []
  private readonly structureMaterials: StandardMaterial[] = []
  private loopObserver: Observer<Scene> | null = null

  constructor(scene: Scene) {
    this.scene = scene
    this.scene.skipPointerMovePicking = true
    this.scene.skipPointerDownPicking = true
    this.scene.skipPointerUpPicking = true
    this.lighting = new Lighting(scene)
    this.terrain = new TerrainSystem(scene)
    this.camera = new Camera(scene)
    this.camera.setHeightQuery((x, z) => this.terrain.getHeightAt(x, z))
    this.grass = new GrassSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.trees = new TreeSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.water = new WaterSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.roads = new RoadSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.buildings = new BuildingSystem(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.props = new EnvironmentProps(scene, (x, z) => this.terrain.getHeightAt(x, z))
    this.skyWeather = new SkyWeatherSystem(scene)

    // Spawn player character cleanly on ground
    const spawnX = 0
    const spawnZ = -6
    const spawnY = this.terrain.getHeightAt(spawnX, spawnZ)
    this.character = new Character(scene, new Vector3(spawnX, spawnY, spawnZ))
    this.characterAnim = new CharacterAnimation(this.character.rig)
    this.movePad = new MovePad()
    this.movement = new Movement(
      scene,
      this.character,
      this.characterAnim,
      this.movePad,
      this.camera,
      (x, z) => this.terrain.getHeightAt(x, z),
    )

    this.camera.setFollowTarget(
      () => this.character.position,
      () => this.movement.getCameraHeightOffset(),
      () => this.movement.getStance(),
    )
  }

  build(): void {
    this.enhanceTerrainDetail()
    this.createStructures()
    for (const m of this.character.getMeshes()) {
      if (m instanceof Mesh) {
        this.registerShadowCaster(m)
      }
    }
    this.startPlayerLoop()
  }

  attachCamera(canvas: HTMLCanvasElement): void {
    this.camera.attachControl(canvas)
  }

  setShadowsEnabled(enabled: boolean): void {
    this.lighting.setShadowsEnabled(enabled)
  }

  applyGraphicsQuality(quality: GraphicsQuality): void {
    const preset = GraphicsPresets[quality]
    TextureCache.setQuality(this.scene, quality)
    this.lighting.setShadowsEnabled(preset.shadowsEnabled)
    this.lighting.setQuality(quality)
    this.grass.setQuality(quality)
    this.trees.setQuality(quality)
    this.water.setQuality(quality)
    this.roads.setQuality(quality)
    this.buildings.setQuality(quality)
    this.props.setQuality(quality)
    this.skyWeather.setQuality(quality)
  }

  private startPlayerLoop(): void {
    this.loopObserver = this.scene.onBeforeRenderObservable.add(() => {
      const rawDt = Math.max(0.001, this.scene.getEngine().getDeltaTime() * 0.001)
      this.movement.update(rawDt)
      this.camera.update(Math.min(0.05, rawDt))
      this.lighting.updateFocus(this.character.position)
    })
  }

  private enhanceTerrainDetail(): void {
    // Use natural soil texture on terrain so earthy ground is clearly visible
    const soilTex = this.getOrCreateTexture('/assets/textures/soil.jpg', 95)

    for (const mesh of this.scene.meshes) {
      if (
        mesh.isVerticesDataPresent(VertexBuffer.ColorKind) &&
        mesh.getTotalVertices() > 1000 &&
        mesh.material instanceof StandardMaterial &&
        !mesh.material.diffuseTexture
      ) {
        mesh.material.diffuseTexture = soilTex
        mesh.material.diffuseColor = new Color3(1.18, 1.08, 0.94)
        mesh.material.emissiveColor = new Color3(0.08, 0.065, 0.045)
        mesh.material.freeze()
      }
    }
  }

  private createStructures(): void {
    const concreteParts: Mesh[] = []
    const trimParts: Mesh[] = []
    const towerWoodParts: Mesh[] = []
    const towerStepParts: Mesh[] = []
    const towerSteelParts: Mesh[] = []
    const barrierParts: Mesh[] = []
    const crateWoodParts: Mesh[] = []
    const crateTrimParts: Mesh[] = []

    const concreteMat = this.sharedTexturedMaterial(
      'concreteMat',
      '/assets/textures/wall.jpg',
      1,
      new Color3(0.84, 0.82, 0.78),
    )
    const trimMat = this.sharedFlatMaterial('bunkerTrimMat', new Color3(0.28, 0.27, 0.25))
    const towerMat = this.sharedTexturedMaterial(
      'towerMat',
      '/assets/textures/wood.jpg',
      1,
      new Color3(0.88, 0.82, 0.74),
    )
    const railMat = this.sharedFlatMaterial('towerSteelRailMat', new Color3(0.24, 0.27, 0.29))
    const barrierMat = this.sharedTexturedMaterial(
      'barrierMat',
      '/assets/textures/wall.jpg',
      1,
      new Color3(0.78, 0.76, 0.71),
    )
    const crateMat = this.sharedTexturedMaterial(
      'crateMat',
      '/assets/textures/wood.jpg',
      1,
      new Color3(0.92, 0.86, 0.76),
    )
    const battenMat = this.sharedFlatMaterial('crateBattenMat', new Color3(0.24, 0.19, 0.13))

    this.createBunker(new Vector3(-26, 0, -22), concreteParts, trimParts, crateWoodParts, crateTrimParts)
    this.createBunker(new Vector3(28, 0, 24), concreteParts, trimParts, crateWoodParts, crateTrimParts)
    this.createWatchtower(new Vector3(-28, 0, 26), towerWoodParts, towerStepParts, towerSteelParts)
    this.createCoverBarriers(barrierParts)
    this.createCrates(crateWoodParts, crateTrimParts)

    this.finalizeMergedMesh('bunkersConcrete', concreteParts, concreteMat, true, true, true)
    this.finalizeMergedMesh('bunkersTrim', trimParts, trimMat, true, false, false)
    this.finalizeMergedMesh('watchtowerWood', towerWoodParts, towerMat, true, true, true)
    this.finalizeMergedMesh('watchtowerWoodSteps', towerStepParts, towerMat, false, true, false)
    this.finalizeMergedMesh('watchtowerSteel', towerSteelParts, railMat, true, false, false)
    this.finalizeMergedMesh('coverBarriers', barrierParts, barrierMat, true, true, true)
    this.finalizeMergedMesh('cratesWood', crateWoodParts, crateMat, true, true, true)
    this.finalizeMergedMesh('cratesTrim', crateTrimParts, battenMat, false, false, false)
  }

  private finalizeMergedMesh(
    name: string,
    parts: Mesh[],
    material: StandardMaterial,
    pickable: boolean,
    receiveShadows: boolean,
    castShadow: boolean,
  ): void {
    if (parts.length === 0) return
    const merged = Mesh.MergeMeshes(parts, true, true)
    if (!merged) return
    merged.name = name
    merged.material = material
    merged.isPickable = pickable
    merged.checkCollisions = pickable
    merged.receiveShadows = receiveShadows
    merged.computeWorldMatrix(true)
    merged.refreshBoundingInfo(true)
    merged.freezeWorldMatrix()
    merged.doNotSyncBoundingInfo = true
    merged.cullingStrategy = Mesh.CULLINGSTRATEGY_BOUNDINGSPHERE_ONLY
    if (castShadow) {
      this.registerShadowCaster(merged)
    }
    this.structureMeshes.push(merged)
  }

  private createBunker(
    origin: Vector3,
    concreteParts: Mesh[],
    trimParts: Mesh[],
    interiorWoodParts: Mesh[],
    interiorTrimParts: Mesh[],
  ): void {
    const w = 12
    const d = 9
    const h = 4.5
    const wallT = 0.4
    const groundY = this.terrain.getHeightAt(origin.x, origin.z)

    const addConcrete = (name: string, bw: number, bh: number, bd: number, x: number, y: number, z: number): void => {
      const m = this.bakedWorldUvBox(name, bw, bh, bd, x, y, z)
      concreteParts.push(m)
    }

    addConcrete('bunkerFloor', w, 0.3, d, origin.x, groundY + 0.05, origin.z)
    addConcrete('bunkerRoof', w + 0.16, 0.3, d + 0.16, origin.x, groundY + h + 0.15, origin.z)

    // Keep walls strictly between floor top (0.20) and roof bottom (h) and inset side walls
    // from front/back walls so corner/seam faces never overlap or Z-fight.
    const doorHalf = 1.3
    const frontSegW = (w - doorHalf * 2) / 2
    const frontZ = -d / 2
    const wallH = h - 0.22
    const wallCenterY = groundY + 0.21 + wallH * 0.5
    const wallSpecs = [
      { x: -(doorHalf + frontSegW / 2), z: frontZ, width: frontSegW, depth: wallT },
      { x: doorHalf + frontSegW / 2, z: frontZ, width: frontSegW, depth: wallT },
      { x: 0, z: d / 2, width: w, depth: wallT },
      { x: -w / 2, z: 0, width: wallT, depth: d - wallT - 0.02 },
      { x: w / 2, z: 0, width: wallT, depth: d - wallT - 0.02 },
    ]
    for (const s of wallSpecs) {
      addConcrete('bunkerWall', s.width, wallH, s.depth, origin.x + s.x, wallCenterY, origin.z + s.z)
    }

    // Lintel cleanly recessed from roof/jambs (no overlap) + distinct doorway frame
    const lintelH = 0.88
    addConcrete('bunkerLintel', doorHalf * 2 - 0.02, lintelH, wallT, origin.x, groundY + h - 0.01 - lintelH * 0.5, origin.z + frontZ)

    const doorH = h - lintelH - 0.24
    trimParts.push(
      this.bakedBox('bunkerDoorFrameL', 0.1, doorH, wallT + 0.05, origin.x - doorHalf + 0.05, groundY + 0.21 + doorH * 0.5, origin.z + frontZ),
      this.bakedBox('bunkerDoorFrameR', 0.1, doorH, wallT + 0.05, origin.x + doorHalf - 0.05, groundY + 0.21 + doorH * 0.5, origin.z + frontZ),
      this.bakedBox('bunkerDoorFrameTop', doorHalf * 2 + 0.16, 0.1, wallT + 0.05, origin.x, groundY + 0.21 + doorH + 0.04, origin.z + frontZ),
    )

    // Grounded interior cover & props (merged into existing crate batches -> 0 extra draw calls)
    const floorTop = groundY + 0.2
    this.appendDetailedCrate(
      interiorWoodParts,
      interiorTrimParts,
      'bunkerCrate',
      origin.x - 4.1,
      floorTop,
      origin.z + 2.8,
      1.1,
      0.12,
    )

    // Tactical wooden table in opposite rear corner (clear of doorway and central lane)
    const tableX = origin.x + 3.8
    const tableZ = origin.z + 2.9
    const tableW = 2.2
    const tableD = 0.9
    const tableTopH = 0.78
    interiorWoodParts.push(
      this.bakedWorldUvBox('bunkerTableTop', tableW, 0.09, tableD, tableX, floorTop + tableTopH, tableZ),
    )
    for (const lx of [-tableW * 0.44, tableW * 0.44]) {
      for (const lz of [-tableD * 0.4, tableD * 0.4]) {
        interiorTrimParts.push(
          this.bakedBox('bunkerTableLeg', 0.09, tableTopH - 0.04, 0.09, tableX + lx, floorTop + (tableTopH - 0.04) * 0.5, tableZ + lz),
        )
      }
    }
  }

  private createWatchtower(
    origin: Vector3,
    woodParts: Mesh[],
    stepParts: Mesh[],
    steelParts: Mesh[],
  ): void {
    const half = 3.0
    const deckY = 6.6
    const groundY = this.terrain.getHeightAt(origin.x, origin.z)

    const addDiag = (
      x1: number,
      y1: number,
      z1: number,
      x2: number,
      y2: number,
      z2: number,
      thick: number,
      target: Mesh[],
    ): void => {
      const p1 = new Vector3(x1, y1, z1)
      const p2 = new Vector3(x2, y2, z2)
      const dir = p2.subtract(p1)
      const len = dir.length()
      if (len < 0.05) return
      const mid = p1.add(p2).scale(0.5)
      const nd = dir.scale(1 / len)
      const yaw = Math.atan2(nd.x, nd.z)
      const pitch = -Math.asin(Math.max(-1, Math.min(1, nd.y)))
      const q = Quaternion.RotationYawPitchRoll(yaw, pitch, 0)
      const b = MeshBuilder.CreateBox('woodTowerBrace', { width: thick, height: thick, depth: len }, this.scene)
      this.applyBoxWorldUvs(b, thick, thick, len, 0.5)
      b.bakeTransformIntoVertices(Matrix.Compose(Vector3.One(), q, mid))
      target.push(b)
    }

    // 1. Deep timber legs (buried 2.4m underground) + sturdy footings
    for (const sx of [-half, half]) {
      for (const sz of [-half, half]) {
        woodParts.push(
          this.bakedWorldUvBox('towerLeg', 0.44, deckY + 2.2, 0.44, origin.x + sx, groundY + (deckY - 2.6) * 0.5, origin.z + sz),
        )
        steelParts.push(
          this.bakedBox('towerFooting', 0.86, 2.2, 0.86, origin.x + sx, groundY - 0.95, origin.z + sz),
        )
      }
    }

    // Horizontal girders at mid (Y=3.2m) & deck bottom (Y=6.24m) + upper-tier X-bracing (open ground underneath)
    for (const gyLevel of [3.2, deckY - 0.36]) {
      woodParts.push(
        this.bakedWorldUvBox('towerGirdN', 5.56, 0.28, 0.26, origin.x, groundY + gyLevel, origin.z - half),
        this.bakedWorldUvBox('towerGirdS', 5.56, 0.28, 0.26, origin.x, groundY + gyLevel, origin.z + half),
        this.bakedWorldUvBox('towerGirdW', 0.26, 0.28, 5.56, origin.x - half, groundY + gyLevel, origin.z),
        this.bakedWorldUvBox('towerGirdE', 0.26, 0.28, 5.56, origin.x + half, groundY + gyLevel, origin.z),
      )
    }
    for (const sz of [-half, half]) {
      addDiag(origin.x - 2.8, groundY + 3.34, origin.z + sz, origin.x + 2.8, groundY + deckY - 0.5, origin.z + sz, 0.16, woodParts)
      addDiag(origin.x + 2.8, groundY + 3.34, origin.z + sz, origin.x - 2.8, groundY + deckY - 0.5, origin.z + sz, 0.16, woodParts)
    }
    for (const sx of [-half, half]) {
      addDiag(origin.x + sx, groundY + 3.34, origin.z - 2.8, origin.x + sx, groundY + deckY - 0.5, origin.z + 2.8, 0.16, woodParts)
      addDiag(origin.x + sx, groundY + 3.34, origin.z + 2.8, origin.x + sx, groundY + deckY - 0.5, origin.z - 2.8, 0.16, woodParts)
    }

    // 2. Main sniper platform (6.5m x 6.5m, top flush at groundY + deckY)
    woodParts.push(
      this.bakedWorldUvBox('towerPlatform', 6.5, 0.36, 6.5, origin.x, groundY + deckY - 0.18, origin.z),
    )

    // 3. Solid chest-high wooden sniper parapet (1.06m tall + steel coping; 1.8m open doorway at -Z)
    const railH = 1.06
    const sideSegW = (6.0 - 1.8) * 0.5 // 2.1m each side of doorway
    const parapetSpecs = [
      { x: 0, z: half, w: 6.46, d: 0.22 },
      { x: -(0.9 + sideSegW * 0.5), z: -half, w: sideSegW, d: 0.22 },
      { x: 0.9 + sideSegW * 0.5, z: -half, w: sideSegW, d: 0.22 },
      { x: -half, z: 0, w: 0.22, d: 5.78 },
      { x: half, z: 0, w: 0.22, d: 5.78 },
    ]
    for (const r of parapetSpecs) {
      woodParts.push(
        this.bakedWorldUvBox('towerParapet', r.w, railH, r.d, origin.x + r.x, groundY + deckY + railH * 0.5, origin.z + r.z),
      )
      steelParts.push(
        this.bakedBox('towerCap', r.w + (r.w > r.d ? 0 : 0.06), 0.08, r.d + (r.d >= r.w ? 0 : 0.06), origin.x + r.x, groundY + deckY + railH + 0.04, origin.z + r.z),
      )
    }

    // 4. Corner roof posts + pitched military canopy roof (protects against sky/rain, clean silhouette)
    const eaveY = deckY + 2.85
    const ridgeY = eaveY + 1.15
    for (const sx of [-half, half]) {
      for (const sz of [-half, half]) {
        woodParts.push(
          this.bakedWorldUvBox('towerRoofPost', 0.24, eaveY - (deckY + railH + 0.08) + 0.14, 0.24, origin.x + sx, groundY + (eaveY + deckY + railH + 0.1) * 0.5, origin.z + sz),
        )
      }
    }
    const halfSpan = 3.55
    const roofRise = ridgeY - eaveY
    const rAng = Math.atan2(roofRise, halfSpan)
    const rSlopeLen = Math.hypot(halfSpan, roofRise) + 0.16
    const midRoofY = groundY + (eaveY + ridgeY) * 0.5
    const roofDepth = 7.0
    const addRoofSlope = (sign: number): void => {
      const m = MeshBuilder.CreateBox('towerRoofSlope', { width: rSlopeLen, height: 0.16, depth: roofDepth }, this.scene)
      this.applyBoxWorldUvs(m, rSlopeLen, 0.16, roofDepth, 0.4)
      m.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(0, 0, -sign * rAng),
          new Vector3(origin.x + sign * (halfSpan * 0.5), midRoofY, origin.z),
        ),
      )
      woodParts.push(m)
    }
    addRoofSlope(1)
    addRoofSlope(-1)
    steelParts.push(
      this.bakedBox('towerRidgeCap', 0.36, 0.18, roofDepth + 0.08, origin.x, groundY + ridgeY + 0.02, origin.z),
    )

    // 5. Real grounded wooden staircase (-Z courtyard side, slope = 6.6 / 8.0 = 0.825 << 1.20)
    //    Solid sloped carriage ramp (walk smoothly WITHOUT jumping) + crisp treads + SOLID side guards!
    const topLandingD = 1.6
    const topLandingZ = origin.z - half - topLandingD * 0.5
    woodParts.push(
      this.bakedWorldUvBox('towerTopLanding', 2.2, 0.32, topLandingD + 0.08, origin.x, groundY + deckY - 0.16, topLandingZ),
    )
    // Two deep timber support legs under top landing
    for (const side of [-0.94, 0.94]) {
      woodParts.push(
        this.bakedWorldUvBox('towerLandPost', 0.24, deckY + 2.0, 0.24, origin.x + side, groundY + (deckY - 2.2) * 0.5, origin.z - half - topLandingD + 0.16),
      )
      // SOLID waist-high side guard panel + top steel cap on top landing
      woodParts.push(
        this.bakedWorldUvBox('towerLandGuard', 0.16, 0.96, topLandingD + 0.04, origin.x + side * 1.06, groundY + deckY + 0.48, topLandingZ),
      )
      steelParts.push(
        this.bakedBox('towerLandRail', 0.2, 0.08, topLandingD + 0.12, origin.x + side * 1.06, groundY + deckY + 1.0, topLandingZ),
      )
    }

    const zStart = origin.z - half - topLandingD - 8.0 // gentle 8.0m horizontal run
    const zEnd = origin.z - half - topLandingD
    const dy = deckY
    const dz = zEnd - zStart
    const slopeLen = Math.hypot(dz, dy)
    const slopeAng = Math.atan2(dy, Math.abs(dz))
    const midZ = (zStart + zEnd) * 0.5
    const midY = groundY + dy * 0.5
    const plateT = 0.2
    const cosP = Math.cos(slopeAng)
    const sinP = Math.sin(slopeAng)

    // Solid walkable ground entry pad (deeply buried so zero floating gap)
    woodParts.push(
      this.bakedWorldUvBox('towerGroundPad', 2.2, 1.8, 1.6, origin.x, groundY - 0.88, zStart - 0.7),
    )

    // Solid sloped carriage ramp underneath steps (pickable -> smooth walking!)
    const ramp = MeshBuilder.CreateBox('towerStairRamp', { width: 2.04, height: plateT, depth: slopeLen + 0.2 }, this.scene)
    this.applyBoxWorldUvs(ramp, 2.04, plateT, slopeLen + 0.2, 0.5)
    ramp.bakeTransformIntoVertices(
      Matrix.Compose(
        Vector3.One(),
        Quaternion.FromEulerAngles(-slopeAng, 0, 0),
        new Vector3(origin.x, midY - plateT * 0.5 * cosP, midZ + plateT * 0.5 * sinP),
      ),
    )
    woodParts.push(ramp)

    // Crisp horizontal wooden step treads (merged into NON-pickable watchtowerWoodSteps!)
    const stepCount = 20
    const treadDepth = Math.abs(dz) / stepCount + 0.05
    for (let i = 1; i <= stepCount; i++) {
      const t = i / stepCount
      const sy = groundY + dy * t
      const sz = zStart + dz * t - (Math.abs(dz) / stepCount) * 0.5
      stepParts.push(
        this.bakedWorldUvBox(`towerStep_${i}`, 1.84, 0.09, treadDepth, origin.x, sy - 0.045, sz),
      )
    }

    // Dual heavy timber stringers, vertical posts, SOLID waist-high side guards & steel top handrails
    for (const side of [-1.0, 1.0]) {
      const stringer = MeshBuilder.CreateBox('towerStringer', { width: 0.14, height: 0.28, depth: slopeLen + 0.26 }, this.scene)
      this.applyBoxWorldUvs(stringer, 0.14, 0.28, slopeLen + 0.26, 0.5)
      stringer.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(-slopeAng, 0, 0),
          new Vector3(origin.x + side, midY - 0.08, midZ),
        ),
      )
      woodParts.push(stringer)

      // Solid waist-high side guard panel (100% stops running pass-through!)
      const guard = MeshBuilder.CreateBox('towerStairGuard', { width: 0.14, height: 0.94, depth: slopeLen + 0.2 }, this.scene)
      this.applyBoxWorldUvs(guard, 0.14, 0.94, slopeLen + 0.2, 0.5)
      guard.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(-slopeAng, 0, 0),
          new Vector3(origin.x + side, midY + 0.51, midZ),
        ),
      )
      woodParts.push(guard)

      // Top steel coping handrail
      const handrail = MeshBuilder.CreateBox('towerHandrail', { width: 0.18, height: 0.08, depth: slopeLen + 0.28 }, this.scene)
      handrail.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(-slopeAng, 0, 0),
          new Vector3(origin.x + side, midY + 1.01, midZ),
        ),
      )
      steelParts.push(handrail)

      // Sturdy vertical posts connecting handrail down to stringer (plus mid support pillars to ground)
      for (let p = 0; p <= 4; p++) {
        const pt = p / 4
        const py = groundY + dy * pt
        const pz = zStart + dz * pt
        woodParts.push(
          this.bakedWorldUvBox('towerStairPost', 0.16, 1.1, 0.16, origin.x + side, py + 0.5, pz),
        )
        if (p === 2) {
          woodParts.push(
            this.bakedWorldUvBox('towerStairSupport', 0.22, py - groundY + 2.0, 0.22, origin.x + side, groundY + (py - groundY - 2.0) * 0.5, pz),
          )
        }
      }
    }
  }

  private createCoverBarriers(barrierParts: Mesh[]): void {
    const placements: Array<{ x: number; z: number; rot: number }> = [
      { x: -8, z: 4, rot: 0.2 },
      { x: 6, z: -5, rot: -0.3 },
      { x: 10, z: 8, rot: 1.1 },
      { x: -12, z: -8, rot: 0.8 },
      { x: 0, z: 12, rot: 0 },
      { x: 14, z: -12, rot: 1.6 },
    ]
    for (const p of placements) {
      const groundY = this.terrain.getHeightAt(p.x, p.z)
      barrierParts.push(
        this.bakedWorldUvBox('barrier', 4, 1.2, 0.8, p.x, groundY + 0.6, p.z, p.rot),
      )
    }
  }

  private createCrates(woodParts: Mesh[], trimParts: Mesh[]): void {
    const placements: Array<{ x: number; z: number; size: number }> = [
      { x: -5, z: -3, size: 1.4 },
      { x: -3.6, z: -2.2, size: 1.0 },
      { x: 8, z: 3, size: 1.6 },
      { x: 9.8, z: 3.8, size: 1.2 },
      { x: -16, z: 10, size: 1.5 },
      { x: 18, z: -7, size: 1.3 },
    ]
    for (let i = 0; i < placements.length; i++) {
      const p = placements[i]
      if (!p) continue
      const groundY = this.terrain.getHeightAt(p.x, p.z)
      this.appendDetailedCrate(
        woodParts,
        trimParts,
        `crateCore_${i}`,
        p.x,
        groundY,
        p.z,
        p.size,
        (i * 0.17) % 0.5,
      )
    }
  }

  private appendDetailedCrate(
    woodParts: Mesh[],
    trimParts: Mesh[],
    name: string,
    x: number,
    floorY: number,
    z: number,
    s: number,
    rotY: number,
  ): void {
    const cy = floorY + s * 0.5
    const xform = Matrix.Compose(
      Vector3.One(),
      Quaternion.FromEulerAngles(0, rotY, 0),
      new Vector3(x, cy, z),
    )

    const core = MeshBuilder.CreateBox(name, { width: s - 0.06, height: s - 0.06, depth: s - 0.06 }, this.scene)
    this.applyBoxWorldUvs(core, s - 0.06, s - 0.06, s - 0.06, 0.85)
    core.bakeTransformIntoVertices(xform)
    woodParts.push(core)

    // Outer wooden/steel reinforcement ribs (separated cleanly from core so zero Z-fighting)
    const strip = Math.max(0.08, s * 0.09)
    const hs = s * 0.5
    const addPart = (w: number, h: number, d: number, lx: number, ly: number, lz: number): void => {
      const b = MeshBuilder.CreateBox('crateTrim', { width: w, height: h, depth: d }, this.scene)
      b.bakeTransformIntoVertices(Matrix.Translation(lx, ly, lz).multiply(xform))
      trimParts.push(b)
    }
    for (const sx of [-hs + strip * 0.5, hs - strip * 0.5]) {
      for (const sz of [-hs + strip * 0.5, hs - strip * 0.5]) {
        addPart(strip, s, strip, sx, 0, sz)
      }
    }
    for (const sy of [-hs + strip * 0.5, hs - strip * 0.5]) {
      addPart(s - strip * 2 - 0.01, strip, strip, 0, sy, -hs + strip * 0.5)
      addPart(s - strip * 2 - 0.01, strip, strip, 0, sy, hs - strip * 0.5)
      addPart(strip, strip, s - strip * 2 - 0.01, -hs + strip * 0.5, sy, 0)
      addPart(strip, strip, s - strip * 2 - 0.01, hs - strip * 0.5, sy, 0)
    }
  }

  private bakedWorldUvBox(
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    rotY = 0,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene)
    this.applyBoxWorldUvs(mesh, w, h, d, 0.5)
    mesh.bakeTransformIntoVertices(
      rotY === 0
        ? Matrix.Translation(x, y, z)
        : Matrix.Compose(Vector3.One(), Quaternion.FromEulerAngles(0, rotY, 0), new Vector3(x, y, z)),
    )
    return mesh
  }

  private applyBoxWorldUvs(mesh: Mesh, w: number, h: number, d: number, tilePerMetre: number): void {
    const positions = mesh.getVerticesData(VertexBuffer.PositionKind)
    const normals = mesh.getVerticesData(VertexBuffer.NormalKind)
    const uvs = mesh.getVerticesData(VertexBuffer.UVKind)
    if (!positions || !normals || !uvs) return
    for (let i = 0; i < uvs.length; i += 2) {
      const v = (i / 2) * 3
      const nx = Math.abs(normals[v] ?? 0)
      const ny = Math.abs(normals[v + 1] ?? 0)
      const nz = Math.abs(normals[v + 2] ?? 0)
      const px = (positions[v] ?? 0) + w * 0.5
      const py = (positions[v + 1] ?? 0) + h * 0.5
      const pz = (positions[v + 2] ?? 0) + d * 0.5
      if (ny >= nx && ny >= nz) {
        uvs[i] = px * tilePerMetre
        uvs[i + 1] = pz * tilePerMetre
      } else if (nx >= nz) {
        uvs[i] = pz * tilePerMetre
        uvs[i + 1] = py * tilePerMetre
      } else {
        uvs[i] = px * tilePerMetre
        uvs[i + 1] = py * tilePerMetre
      }
    }
    mesh.setVerticesData(VertexBuffer.UVKind, uvs)
  }

  private bakedBox(
    name: string,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = MeshBuilder.CreateBox(name, { width: w, height: h, depth: d }, this.scene)
    mesh.bakeTransformIntoVertices(Matrix.Translation(x, y, z))
    return mesh
  }

  private registerShadowCaster(mesh: Mesh): void {
    this.lighting.addShadowCaster(mesh)
  }

  private sharedFlatMaterial(name: string, color: Color3): StandardMaterial {
    const existing = this.scene.getMaterialByName(name) as StandardMaterial | null
    if (existing) return existing
    const mat = new StandardMaterial(name, this.scene)
    mat.diffuseColor = color
    mat.emissiveColor = color.scale(0.14)
    mat.specularColor = new Color3(0.06, 0.06, 0.06)
    mat.freeze()
    this.structureMaterials.push(mat)
    return mat
  }

  private getOrCreateTexture(texUrl: string, uvRepeat: number): Texture {
    return TextureCache.get(this.scene, texUrl, uvRepeat, uvRepeat)
  }

  private sharedTexturedMaterial(
    name: string,
    texUrl: string,
    uvRepeat: number,
    tint: Color3,
  ): StandardMaterial {
    const existing = this.scene.getMaterialByName(name) as StandardMaterial | null
    if (existing) return existing
    const mat = new StandardMaterial(name, this.scene)
    const tex = this.getOrCreateTexture(texUrl, uvRepeat)
    mat.diffuseTexture = tex
    mat.diffuseColor = tint
    mat.emissiveColor = new Color3(0.09, 0.08, 0.075)
    mat.specularColor = new Color3(0.06, 0.06, 0.06)
    mat.freeze()
    this.structureMaterials.push(mat)
    return mat
  }

  dispose(): void {
    if (this.loopObserver) {
      this.scene.onBeforeRenderObservable.remove(this.loopObserver)
      this.loopObserver = null
    }
    this.characterAnim.dispose()
    this.movement.dispose()
    this.camera.dispose()
    this.movePad.dispose()
    this.character.dispose()
    this.skyWeather.dispose()
    this.water.dispose()
    this.roads.dispose()
    this.grass.dispose()
    this.trees.dispose()
    this.buildings.dispose()
    this.props.dispose()
    this.terrain.dispose()
    this.lighting.dispose()
    for (const m of this.structureMeshes) {
      if (!m.isDisposed()) m.dispose()
    }
    this.structureMeshes.length = 0
    for (const mat of this.structureMaterials) {
      mat.dispose(false, false)
    }
    this.structureMaterials.length = 0
    TextureCache.dispose(this.scene)
  }
}
