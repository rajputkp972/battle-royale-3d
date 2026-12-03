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
  VertexBuffer,
} from '@babylonjs/core'
import type { GraphicsQuality } from '../core/GameConfig'

export class EnvironmentProps {
  private readonly getHeightAt: (x: number, z: number) => number
  private readonly rocksMesh: Mesh
  private readonly sandbagsMesh: Mesh
  private readonly barrelsMesh: Mesh

  constructor(scene: Scene, getHeightAt: (x: number, z: number) => number) {
    this.getHeightAt = getHeightAt

    const rockTex = new Texture('/assets/textures/soil.jpg', scene)
    rockTex.uScale = 2
    rockTex.vScale = 2
    const rockMat = new StandardMaterial('islandRockMat', scene)
    rockMat.diffuseTexture = rockTex
    rockMat.diffuseColor = new Color3(0.68, 0.67, 0.65)
    rockMat.specularColor = new Color3(0.06, 0.06, 0.06)

    const sandbagTex = new Texture('/assets/textures/sand.jpg', scene)
    sandbagTex.uScale = 2
    sandbagTex.vScale = 1
    const sandbagMat = new StandardMaterial('militarySandbagMat', scene)
    sandbagMat.diffuseTexture = sandbagTex
    sandbagMat.diffuseColor = new Color3(0.88, 0.82, 0.68)
    sandbagMat.specularColor = new Color3(0.05, 0.05, 0.05)

    const barrelTex = new Texture('/assets/textures/container.jpg', scene)
    const barrelMat = new StandardMaterial('steelBarrelMat', scene)
    barrelMat.diffuseTexture = barrelTex
    barrelMat.diffuseColor = new Color3(0.85, 0.36, 0.28)
    barrelMat.specularColor = new Color3(0.18, 0.18, 0.18)

    this.rocksMesh = this.buildIslandRocks(scene)
    this.rocksMesh.material = rockMat

    const props = this.buildSmallTacticalObjects(scene)
    this.sandbagsMesh = props.sandbags
    this.sandbagsMesh.material = sandbagMat

    this.barrelsMesh = props.barrels
    this.barrelsMesh.material = barrelMat
  }

  setQuality(quality: GraphicsQuality): void {
    const q = quality.toLowerCase()
    this.barrelsMesh.setEnabled(q !== 'low')
  }

  private getRiverCenterX(z: number): number {
    return 290 + Math.sin(z * 0.0085) * 34 + Math.cos(z * 0.019) * 14
  }

  private createOrganicBoulder(scene: Scene, seed: number): Mesh {
    const rock = MeshBuilder.CreatePolyhedron(
      `rockTemplate_${seed}`,
      { type: 2, size: 1.0 },
      scene,
    )
    const positions = rock.getVerticesData(VertexBuffer.PositionKind)
    if (positions) {
      let s = (seed * 9301 + 49297) >>> 0
      for (let i = 0; i < positions.length; i += 3) {
        const vx = positions[i] ?? 0
        const vy = positions[i + 1] ?? 0
        const vz = positions[i + 2] ?? 0
        s = (s * 1664525 + 1013904223) >>> 0
        const jitter = 0.78 + ((s % 1000) / 1000) * 0.44
        const flattenY = vy < 0 ? 0.65 : 0.88
        positions[i] = vx * jitter
        positions[i + 1] = vy * jitter * flattenY
        positions[i + 2] = vz * jitter
      }
      rock.setVerticesData(VertexBuffer.PositionKind, positions)
      rock.createNormals(false)
    }
    return rock
  }

  private buildIslandRocks(scene: Scene): Mesh {
    const templates = [
      this.createOrganicBoulder(scene, 11),
      this.createOrganicBoulder(scene, 29),
      this.createOrganicBoulder(scene, 47),
    ]

    const rockParts: Mesh[] = []
    let s = 771239
    const rand = (): number => {
      s = (s * 1664525 + 1013904223) >>> 0
      return (s % 10000) / 10000
    }

    let placed = 0
    let attempts = 0
    while (placed < 165 && attempts < 900) {
      attempts++
      const x = (rand() - 0.5) * 1120
      const z = (rand() - 0.5) * 1120

      // Keep Command HQ center & main road corridors clear
      if (Math.hypot(x, z) < 42) continue
      if (Math.abs(z) < 14 || Math.abs(x) < 14 || Math.abs(z - 260) < 14) continue

      const riverX = this.getRiverCenterX(z)
      const distToRiver = Math.abs(x - riverX)
      // Skip river water center, allow boulders along riverbanks
      if (distToRiver < 19) continue

      const y = this.getHeightAt(x, z)
      // Only place on dry land (hills, mountains, and shorelines)
      if (y < 0.75) continue

      const isHillOrShore = y > 9.5 || distToRiver < 34
      if (!isHillOrShore && rand() > 0.25) continue

      const tmplIdx = placed % templates.length
      const tmpl = templates[tmplIdx]
      if (!tmpl) continue

      const baseScale = y > 16 ? 1.8 + rand() * 2.6 : 0.85 + rand() * 1.65
      const sx = baseScale * (0.9 + rand() * 0.45)
      const sy = baseScale * (0.65 + rand() * 0.4)
      const sz = baseScale * (0.9 + rand() * 0.45)

      const clone = tmpl.clone(`islandRock_${placed}`)
      clone.bakeTransformIntoVertices(
        Matrix.Compose(
          new Vector3(sx, sy, sz),
          Quaternion.FromEulerAngles(rand() * 0.35, rand() * Math.PI * 2, rand() * 0.35),
          new Vector3(x, y + sy * 0.22, z),
        ),
      )
      rockParts.push(clone)
      placed++
    }

    for (const t of templates) {
      t.dispose()
    }

    const merged = Mesh.MergeMeshes(rockParts, true, true)
    return merged ?? (rockParts[0] as Mesh)
  }

  private buildSmallTacticalObjects(scene: Scene): { sandbags: Mesh; barrels: Mesh } {
    const sandbagParts: Mesh[] = []
    const barrelParts: Mesh[] = []

    const addSandbagWall = (cx: number, cz: number, rotY: number): void => {
      const gy = this.getHeightAt(cx, cz)
      const cos = Math.cos(rotY)
      const sin = Math.sin(rotY)

      // 2-row stacked sandbag cover wall
      for (let row = 0; row < 2; row++) {
        const count = row === 0 ? 3 : 2
        for (let i = 0; i < count; i++) {
          const lx = (i - (count - 1) * 0.5) * 1.15
          const ly = 0.22 + row * 0.4
          const wx = cx + lx * cos
          const wz = cz - lx * sin

          const bag = MeshBuilder.CreateBox(
            'sandbag',
            { width: 1.1, height: 0.42, depth: 0.58 },
            scene,
          )
          bag.bakeTransformIntoVertices(
            Matrix.Compose(
              Vector3.One(),
              Quaternion.FromEulerAngles(0, rotY, 0),
              new Vector3(wx, gy + ly, wz),
            ),
          )
          sandbagParts.push(bag)
        }
      }
    }

    const addBarrelCluster = (cx: number, cz: number): void => {
      const offsets = [
        { dx: 0, dz: 0 },
        { dx: 0.85, dz: 0.25 },
        { dx: 0.35, dz: -0.82 },
      ]
      for (let i = 0; i < offsets.length; i++) {
        const o = offsets[i]
        if (!o) continue
        const x = cx + o.dx
        const z = cz + o.dz
        const gy = this.getHeightAt(x, z)
        const barrel = MeshBuilder.CreateCylinder(
          `oilBarrel_${i}`,
          { diameter: 0.72, height: 1.15, tessellation: 10 },
          scene,
        )
        barrel.bakeTransformIntoVertices(Matrix.Translation(x, gy + 0.575, z))
        barrelParts.push(barrel)
      }
    }

    // Tactical cover positions across HQ, Bridges, Village, Port, and Airfield
    const coverSpots: Array<{ x: number; z: number; rot: number }> = [
      { x: -16, z: -34, rot: 0.1 },
      { x: 16, z: 34, rot: -0.1 },
      { x: 255, z: -7, rot: 1.57 },
      { x: 255, z: 7, rot: 1.57 },
      { x: 325, z: -7, rot: 1.57 },
      { x: 388, z: -2, rot: 0.2 },
      { x: 416, z: 12, rot: -0.3 },
      { x: -8, z: 365, rot: 0.0 },
      { x: 10, z: 365, rot: 0.15 },
      { x: -265, z: -295, rot: 0.25 },
    ]

    for (const spot of coverSpots) {
      addSandbagWall(spot.x, spot.z, spot.rot)
    }

    const barrelSpots: Array<{ x: number; z: number }> = [
      { x: -20, z: -18 },
      { x: 22, z: 18 },
      { x: 382, z: -18 },
      { x: 414, z: 26 },
      { x: -28, z: 376 },
      { x: 28, z: 376 },
      { x: -285, z: -286 },
      { x: -242, z: -278 },
    ]

    for (const b of barrelSpots) {
      addBarrelCluster(b.x, b.z)
    }

    const mergedSandbags =
      Mesh.MergeMeshes(sandbagParts, true, true) ?? (sandbagParts[0] as Mesh)
    const mergedBarrels = Mesh.MergeMeshes(barrelParts, true, true) ?? (barrelParts[0] as Mesh)

    return { sandbags: mergedSandbags, barrels: mergedBarrels }
  }
      }
        
