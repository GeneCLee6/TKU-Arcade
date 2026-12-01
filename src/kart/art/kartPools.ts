// 2026-12-01 (docs/KART-PERF.md §21, ROADMAP Q3 fourth round): every kart's soft pools of light on
// the road (the glow beneath it and its head lamps' pool ahead) drawn as one instanced mesh, one
// draw for the whole field where they were two a kart. The same flat additive quads as before, the
// same texture, the same material but for the colour and the opacity, which each pool carries with
// it (white times its tint and 1 times its opacity: the numbers the material had). Added light is
// the same in any order, so drawing them together changes nothing on the road.
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Sphere,
  Vector3,
  type Scene,
} from 'three'

/** A soft round glow, white in the middle: tinted by its material */
export function glowTexture(): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 64
  const context = canvas.getContext('2d')
  if (context) {
    const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 32)
    gradient.addColorStop(0, 'rgba(255,255,255,0.95)')
    gradient.addColorStop(0.45, 'rgba(255,255,255,0.45)')
    gradient.addColorStop(1, 'rgba(255,255,255,0)')
    context.fillStyle = gradient
    context.fillRect(0, 0, 64, 64)
  }
  return new CanvasTexture(canvas)
}

/** One pool on the road, riding on its kart */
export interface KartPool {
  /** Spread it this much along the kart's width and length (1: as made) */
  spread(across: number, along: number): void
  /** Its colour and opacity, as its own material's would be */
  tint(colour: Color, opacity: number): void
  /** Taken off the road for good (the kart is gone) */
  remove(): void
}

export interface KartPools {
  /**
   * A pool `width` by `length` lying flat at (x, y, z) in `owner`'s frame (the kart's top group,
   * which turns and tilts with it), shown while the owner is in the scene and shown
   */
  add(owner: Object3D, width: number, length: number, x: number, y: number, z: number, colour: string, opacity: number): KartPool
  /** Before each picture: every pool placed where its kart now is */
  place(): void
  /** How many pools there are (the tests) */
  readonly size: number
  readonly mesh: InstancedMesh
  dispose(): void
}

interface Slot {
  owner: Object3D
  width: number
  length: number
  across: number
  along: number
  readonly at: Vector3
  readonly colour: Color
  opacity: number
}

const FLAT = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 2)
const ZERO = new Matrix4().makeScale(0, 0, 0)
/** Room for this many pools before the mesh is made again larger: four karts' worth more than a full grid */
const START = 24

const shown = (object: Object3D, top: Object3D): boolean => {
  let at: Object3D | null = object
  while (at && at !== top) {
    if (!at.visible) return false
    at = at.parent
  }
  return at === top
}

/** The pools of every kart in `scene`, one draw */
export function createKartPools(scene: Scene): KartPools {
  const texture = glowTexture()
  const material = new MeshBasicMaterial({
    map: texture,
    color: 0xffffff,
    transparent: true,
    opacity: 1,
    blending: AdditiveBlending,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  })
  // Each pool's colour and opacity, in place of the material's (white and 1)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 poolTint;\nvarying vec4 vPoolTint;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPoolTint = poolTint;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vPoolTint;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor *= vPoolTint;')
  }
  material.customProgramCacheKey = () => 'kart-pools'
  const slots: Slot[] = []
  let tints = new Float32Array(START * 4)
  const build = (capacity: number): InstancedMesh => {
    const geometry = new PlaneGeometry(1, 1)
    const made = new InstancedMesh(geometry, material, capacity)
    geometry.setAttribute('poolTint', new InstancedBufferAttribute(tints, 4))
    made.count = 0
    // They move every frame: no box kept for culling; sorted among the see-through things by the
    // middle of the field (place)
    made.frustumCulled = false
    made.boundingSphere = new Sphere()
    made.castShadow = false
    made.receiveShadow = false
    made.name = 'kart-pools'
    return made
  }
  let mesh = build(START)
  scene.add(mesh)
  const matrix = new Matrix4()
  const local = new Matrix4()
  const size = new Vector3()

  const pools: KartPools = {
    get mesh() {
      return mesh
    },
    get size() {
      return slots.length
    },
    add(owner, width, length, x, y, z, colour, opacity) {
      if (slots.length >= mesh.instanceMatrix.count) {
        const capacity = mesh.instanceMatrix.count * 2
        const grown = new Float32Array(capacity * 4)
        grown.set(tints)
        tints = grown
        const old = mesh
        mesh = build(capacity)
        old.parent?.add(mesh)
        old.removeFromParent()
        old.geometry.dispose()
        old.dispose()
      }
      const slot: Slot = {
        owner,
        width,
        length,
        across: 1,
        along: 1,
        at: new Vector3(x, y, z),
        colour: new Color(colour),
        opacity,
      }
      slots.push(slot)
      return {
        spread(across, along) {
          slot.across = across
          slot.along = along
        },
        tint(colour, opacity) {
          slot.colour.copy(colour)
          slot.opacity = opacity
        },
        remove() {
          const index = slots.indexOf(slot)
          if (index >= 0) slots.splice(index, 1)
        },
      }
    },
    place() {
      const centre = mesh.boundingSphere!.center.set(0, 0, 0)
      let counted = 0
      for (let index = 0; index < slots.length; index++) {
        const slot = slots[index]!
        if (shown(slot.owner, scene)) {
          // Where it lies in its kart's frame, then where the kart is: the kart's own matrix, its
          // parents' (the scene's, none) before it, as three.js would work it out for a child
          slot.owner.updateWorldMatrix(true, false)
          local.compose(slot.at, FLAT, size.set(slot.width * slot.across, slot.length * slot.along, 1))
          matrix.multiplyMatrices(slot.owner.matrixWorld, local)
          centre.x += matrix.elements[12]!
          centre.y += matrix.elements[13]!
          centre.z += matrix.elements[14]!
          counted++
        } else matrix.copy(ZERO)
        mesh.setMatrixAt(index, matrix)
        tints[index * 4] = slot.colour.r
        tints[index * 4 + 1] = slot.colour.g
        tints[index * 4 + 2] = slot.colour.b
        tints[index * 4 + 3] = slot.opacity
      }
      if (counted > 0) centre.multiplyScalar(1 / counted)
      mesh.count = slots.length
      // None on the road: not even the draw (the warm draws show it anyway, art/warm.ts)
      mesh.visible = counted > 0
      mesh.instanceMatrix.needsUpdate = true
      ;(mesh.geometry.getAttribute('poolTint') as InstancedBufferAttribute).needsUpdate = true
    },
    dispose() {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.dispose()
      material.dispose()
      texture.dispose()
      slots.length = 0
    },
  }
  return pools
}
