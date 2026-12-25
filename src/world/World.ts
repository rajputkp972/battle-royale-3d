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
  private readonly sharedTextures: Texture[] = []
  private readonly sharedTextureMap = new Map<string, Texture>()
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
    const aniso = quality === 'low' ? 1 : quality === 'medium' ? 4 : 8
    for (const tex of this.sharedTextures) {
      tex.anisotropicFilteringLevel = aniso
    }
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
      new Color3(0.88, 0.83, 0.76),
    )
    const railMat = this.sharedFlatMaterial('towerSteelRailMat', new Color3(0.24, 0.26, 0.29))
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
    this.createWatchtower(new Vector3(-28, 0, 26), towerWoodParts, towerSteelParts)
    this.createCoverBarriers(barrierParts)
    this.createCrates(crateWoodParts, crateTrimParts)

    this.finalizeMergedMesh('bunkersConcrete', concreteParts, concreteMat, true, true, true)
    this.finalizeMergedMesh('bunkersTrim', trimParts, trimMat, true, false, false)
    this.finalizeMergedMesh('watchtowerWood', towerWoodParts, towerMat, true, true, true)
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
    merged.receiveShadows = receiveShadows
    merged.freezeWorldMatrix()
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

  private createWatchtower(origin: Vector3, woodParts: Mesh[], steelParts: Mesh[]): void {
    const footprint = 6
    const platformHeight = 7
    const pillarSize = 0.5
    const groundY = this.terrain.getHeightAt(origin.x, origin.z)

    const offsets = [
      { x: -footprint / 2, z: -footprint / 2 },
      { x: footprint / 2, z: -footprint / 2 },
      { x: -footprint / 2, z: footprint / 2 },
      { x: footprint / 2, z: footprint / 2 },
    ]
    for (const o of offsets) {
      woodParts.push(
        this.bakedWorldUvBox(
          'towerPillar',
          pillarSize,
          platformHeight + 0.4,
          pillarSize,
          origin.x + o.x,
          groundY + (platformHeight - 0.4) * 0.5,
          origin.z + o.z,
        ),
      )
    }

    woodParts.push(
      this.bakedWorldUvBox(
        'towerPlatform',
        footprint + pillarSize,
        0.4,
        footprint + pillarSize,
        origin.x,
        groundY + platformHeight,
        origin.z,
      ),
    )

    // Leave a 1.8m stair entry opening on the -Z courtyard side (x = -0.9..+0.9) so stairs
    // stay clear of the HQ south compound wall at z = 38, and guard all other sides.
    const railH = 1.02
    const sideSegW = (footprint - 1.8) * 0.5
    const railSpecs = [
      { x: 0, z: footprint / 2, width: footprint - 0.52, depth: 0.14 },
      { x: -(0.9 + sideSegW * 0.5), z: -footprint / 2, width: sideSegW, depth: 0.14 },
      { x: 0.9 + sideSegW * 0.5, z: -footprint / 2, width: sideSegW, depth: 0.14 },
      { x: -footprint / 2, z: 0, width: 0.14, depth: footprint - 0.52 },
      { x: footprint / 2, z: 0, width: 0.14, depth: footprint - 0.52 },
    ]
    for (const r of railSpecs) {
      woodParts.push(
        this.bakedWorldUvBox(
          'towerRail',
          r.width,
          railH,
          r.depth,
          origin.x + r.x,
          groundY + platformHeight + 0.21 + railH / 2,
          origin.z + r.z,
        ),
      )
    }

    // Climbable wooden stairs + top landing + iron handrails leading up to the -Z opening
    woodParts.push(
      this.bakedWorldUvBox(
        'towerStairLanding',
        2.0,
        0.34,
        1.3,
        origin.x,
        groundY + platformHeight + 0.03,
        origin.z - footprint * 0.5 - 0.98,
      ),
    )

    const stepCount = 22
    const zStart = origin.z - footprint * 0.5 - 8.6
    const zEnd = origin.z - footprint * 0.5 - 1.64
    for (let i = 0; i < stepCount; i++) {
      const t = (i + 1) / stepCount
      const stepY = groundY + (platformHeight + 0.2) * t
      const stepZ = zStart + (zEnd - zStart) * t
      woodParts.push(
        this.bakedWorldUvBox(`towerStep_${i}`, 1.72, 0.22, 0.38, origin.x, stepY - 0.11, stepZ),
      )
    }

    const slopeDz = zEnd - zStart
    const slopeDy = platformHeight + 0.2
    const slopeLen = Math.hypot(slopeDz, slopeDy)
    const slopeAngle = Math.atan2(slopeDy, slopeDz)
    const midY = groundY + slopeDy * 0.5 + 0.95
    const midZ = (zStart + zEnd) * 0.5
    for (const side of [-0.9, 0.9]) {
      const handrail = MeshBuilder.CreateBox('towerHandrail', { width: 0.08, height: 0.08, depth: slopeLen + 0.3 }, this.scene)
      handrail.bakeTransformIntoVertices(
        Matrix.Compose(
          Vector3.One(),
          Quaternion.FromEulerAngles(-slopeAngle, 0, 0),
          new Vector3(origin.x + side, midY, midZ),
        ),
      )
      steelParts.push(handrail)

      // End landing side guards so player can't walk off the sides of the top landing
      steelParts.push(
        this.bakedBox(
          'towerTopGuard',
          0.08,
          1.0,
          1.3,
          origin.x + side,
          groundY + platformHeight + 0.72,
          origin.z - footprint * 0.5 - 0.98,
        ),
      )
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
    const key = `${texUrl}|${uvRepeat}`
    const cached = this.sharedTextureMap.get(key)
    if (cached) return cached
    const tex = new Texture(texUrl, this.scene)
    tex.uScale = uvRepeat
    tex.vScale = uvRepeat
    tex.wrapU = Texture.WRAP_ADDRESSMODE
    tex.wrapV = Texture.WRAP_ADDRESSMODE
    this.sharedTextureMap.set(key, tex)
    this.sharedTextures.push(tex)
    return tex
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
    for (const tex of this.sharedTextures) {
      tex.dispose()
    }
    this.sharedTextures.length = 0
    this.sharedTextureMap.clear()
  }
}
