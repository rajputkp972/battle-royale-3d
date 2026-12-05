import {
  AbstractMesh,
  Color3,
  MeshBuilder,
  Scene,
  StandardMaterial,
  TransformNode,
  Vector3,
} from '@babylonjs/core'

export interface CharacterRig {
  root: TransformNode
  pelvis: TransformNode
  torso: TransformNode
  head: TransformNode
  leftArmPivot: TransformNode
  rightArmPivot: TransformNode
  leftLegPivot: TransformNode
  rightLegPivot: TransformNode
}

/**
 * Procedural articulated military character (~1.8m tall).
 * Uses a modular rig hierarchy so a downloaded .glb soldier can replace
 * these meshes later without changing Movement, Camera, or Controls.
 */
export class Character {
  readonly rig: CharacterRig
  private readonly meshes: AbstractMesh[] = []
  private readonly materials: StandardMaterial[] = []

  constructor(scene: Scene, startPosition: Vector3 = Vector3.Zero()) {
    const root = new TransformNode('playerRoot', scene)
    root.position.copyFrom(startPosition)

    // Matte military materials (lightweight and visible under all weather lighting)
    const matUniform = this.createMat(scene, 'charUniform', new Color3(0.24, 0.29, 0.21))
    const matVest = this.createMat(scene, 'charVest', new Color3(0.14, 0.16, 0.14))
    const matPants = this.createMat(scene, 'charPants', new Color3(0.20, 0.22, 0.18))
    const matBoots = this.createMat(scene, 'charBoots', new Color3(0.10, 0.09, 0.08))
    const matSkin = this.createMat(scene, 'charSkin', new Color3(0.76, 0.58, 0.45))
    const matHelmet = this.createMat(scene, 'charHelmet', new Color3(0.17, 0.20, 0.15))
    const matVisor = this.createMat(scene, 'charVisor', new Color3(0.06, 0.08, 0.10))
    const matPack = this.createMat(scene, 'charPack', new Color3(0.28, 0.25, 0.18))

    // Pelvis (center of body, ~0.95m above ground)
    const pelvis = new TransformNode('playerPelvis', scene)
    pelvis.parent = root
    pelvis.position.set(0, 0.95, 0)

    const hipMesh = MeshBuilder.CreateBox('charHips', { width: 0.36, height: 0.16, depth: 0.22 }, scene)
    hipMesh.material = matPants
    hipMesh.parent = pelvis
    this.registerMesh(hipMesh)

    // Torso
    const torso = new TransformNode('playerTorso', scene)
    torso.parent = pelvis
    torso.position.set(0, 0.08, 0)

    const chest = MeshBuilder.CreateBox('charChest', { width: 0.42, height: 0.48, depth: 0.24 }, scene)
    chest.material = matUniform
    chest.position.set(0, 0.24, 0)
    chest.parent = torso
    this.registerMesh(chest)

    const vest = MeshBuilder.CreateBox('charVestMesh', { width: 0.45, height: 0.40, depth: 0.28 }, scene)
    vest.material = matVest
    vest.position.set(0, 0.25, 0)
    vest.parent = torso
    this.registerMesh(vest)

    const backpack = MeshBuilder.CreateBox('charBackpack', { width: 0.30, height: 0.38, depth: 0.16 }, scene)
    backpack.material = matPack
    backpack.position.set(0, 0.27, -0.20)
    backpack.parent = torso
    this.registerMesh(backpack)

    // Head + Helmet
    const head = new TransformNode('playerHead', scene)
    head.parent = torso
    head.position.set(0, 0.50, 0)

    const neck = MeshBuilder.CreateCylinder('charNeck', { diameter: 0.11, height: 0.09, tessellation: 10 }, scene)
    neck.material = matSkin
    neck.position.set(0, 0.04, 0)
    neck.parent = head
    this.registerMesh(neck)

    const headMesh = MeshBuilder.CreateSphere('charHeadMesh', { diameter: 0.23, segments: 10 }, scene)
    headMesh.material = matSkin
    headMesh.position.set(0, 0.16, 0)
    headMesh.parent = head
    this.registerMesh(headMesh)

    const helmet = MeshBuilder.CreateSphere(
      'charHelmetMesh',
      { diameterX: 0.27, diameterY: 0.22, diameterZ: 0.28, segments: 10 },
      scene,
    )
    helmet.material = matHelmet
    helmet.position.set(0, 0.21, -0.01)
    helmet.parent = head
    this.registerMesh(helmet)

    const visor = MeshBuilder.CreateBox('charVisorMesh', { width: 0.19, height: 0.06, depth: 0.05 }, scene)
    visor.material = matVisor
    visor.position.set(0, 0.18, 0.11)
    visor.parent = head
    this.registerMesh(visor)

    // Arms
    const leftArmPivot = this.buildArm(scene, 'Left', -0.28, torso, matUniform, matSkin, matBoots)
    const rightArmPivot = this.buildArm(scene, 'Right', 0.28, torso, matUniform, matSkin, matBoots)

    // Legs
    const leftLegPivot = this.buildLeg(scene, 'Left', -0.11, pelvis, matPants, matBoots)
    const rightLegPivot = this.buildLeg(scene, 'Right', 0.11, pelvis, matPants, matBoots)

    this.rig = {
      root,
      pelvis,
      torso,
      head,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
    }
  }

  private buildArm(
    scene: Scene,
    side: string,
    xOffset: number,
    parent: TransformNode,
    matUniform: StandardMaterial,
    matSkin: StandardMaterial,
    matGlove: StandardMaterial,
  ): TransformNode {
    const pivot = new TransformNode(`player${side}ArmPivot`, scene)
    pivot.parent = parent
    pivot.position.set(xOffset, 0.43, 0)

    const upper = MeshBuilder.CreateBox(`char${side}UpperArm`, { width: 0.12, height: 0.30, depth: 0.12 }, scene)
    upper.material = matUniform
    upper.position.set(0, -0.15, 0)
    upper.parent = pivot
    this.registerMesh(upper)

    const forearm = MeshBuilder.CreateBox(`char${side}Forearm`, { width: 0.10, height: 0.26, depth: 0.10 }, scene)
    forearm.material = matSkin
    forearm.position.set(0, -0.41, 0.02)
    forearm.parent = pivot
    this.registerMesh(forearm)

    const glove = MeshBuilder.CreateBox(`char${side}Glove`, { width: 0.10, height: 0.10, depth: 0.10 }, scene)
    glove.material = matGlove
    glove.position.set(0, -0.57, 0.03)
    glove.parent = pivot
    this.registerMesh(glove)

    return pivot
  }

  private buildLeg(
    scene: Scene,
    side: string,
    xOffset: number,
    parent: TransformNode,
    matPants: StandardMaterial,
    matBoots: StandardMaterial,
  ): TransformNode {
    const pivot = new TransformNode(`player${side}LegPivot`, scene)
    pivot.parent = parent
    pivot.position.set(xOffset, -0.05, 0)

    const thigh = MeshBuilder.CreateBox(`char${side}Thigh`, { width: 0.15, height: 0.44, depth: 0.16 }, scene)
    thigh.material = matPants
    thigh.position.set(0, -0.22, 0)
    thigh.parent = pivot
    this.registerMesh(thigh)

    const shin = MeshBuilder.CreateBox(`char${side}Shin`, { width: 0.13, height: 0.36, depth: 0.14 }, scene)
    shin.material = matPants
    shin.position.set(0, -0.60, 0)
    shin.parent = pivot
    this.registerMesh(shin)

    const boot = MeshBuilder.CreateBox(`char${side}Boot`, { width: 0.14, height: 0.14, depth: 0.24 }, scene)
    boot.material = matBoots
    boot.position.set(0, -0.83, 0.04)
    boot.parent = pivot
    this.registerMesh(boot)

    return pivot
  }

  private createMat(scene: Scene, name: string, color: Color3): StandardMaterial {
    const mat = new StandardMaterial(name, scene)
    mat.diffuseColor = color
    mat.specularColor = new Color3(0.08, 0.08, 0.08)
    this.materials.push(mat)
    return mat
  }

  private registerMesh(mesh: AbstractMesh): void {
    mesh.isPickable = false
    mesh.checkCollisions = false
    this.meshes.push(mesh)
  }

  get position(): Vector3 {
    return this.rig.root.position
  }

  get rotationY(): number {
    return this.rig.root.rotation.y
  }

  set rotationY(angle: number) {
    this.rig.root.rotation.y = angle
  }

  getMeshes(): AbstractMesh[] {
    return this.meshes
  }

  dispose(): void {
    for (const m of this.meshes) m.dispose()
    for (const mat of this.materials) mat.dispose()
    this.rig.root.dispose()
  }
                                                                 }
      
