// 2026-11-30 (docs/KART-PERF.md §18, ROADMAP Q2): the warm draws (src/kart/art/warm.ts) show what is
// hidden and draw what is culled, once, and must leave the scene exactly as it was; they never show or
// hide a light (the number of lights is part of every shader program's key)
import { describe, expect, it } from 'vitest'
import {
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector4,
  WebGLRenderTarget,
  type Material,
} from 'three'
import { compileRoots, drawRoots, lightPaths, SLICE_MESHES, slicesOf, takeUniforms } from '../../src/kart/art/warm.ts'
import { frameChores, readyToDraw } from '../../src/kart/art/stageWarm.ts'
import { gpuCaughtUp } from '../../src/kart/art/kartParts.ts'

const geometry = new BoxGeometry()
const material = new MeshBasicMaterial()
const mesh = () => new Mesh(geometry, material)

/** A scene of a lit group, a kart with hidden parts, and a hidden effect */
function build() {
  const scene = new Scene()
  const sun = new DirectionalLight()
  scene.add(sun)
  const lamp = new Group()
  const bulb = new PointLight()
  bulb.visible = false
  const shade = mesh()
  shade.visible = false
  lamp.add(bulb, shade)
  scene.add(lamp)
  const kart = new Group()
  const body = mesh()
  const flame = mesh()
  flame.visible = false
  const far = new Group()
  far.visible = false
  far.add(mesh())
  kart.add(body, flame, far)
  scene.add(kart)
  const fx = mesh()
  fx.visible = false
  fx.frustumCulled = false
  scene.add(fx)
  return { scene, sun, lamp, bulb, shade, kart, body, flame, far, fx }
}

/** Every object's visible and frustumCulled, in tree order */
const flags = (scene: Object3D) => {
  const out: string[] = []
  scene.traverse((object) => out.push(`${object.id}:${object.visible}:${object.frustumCulled}`))
  return out
}

function fakeRenderer() {
  const seen: { visible: Object3D[]; culled: Object3D[]; scissor: boolean; target: unknown }[] = []
  let target: WebGLRenderTarget | null = null
  let scissorTest = false
  const scissor = new Vector4(0, 0, 100, 50)
  const compiled: Object3D[] = []
  const renderer = {
    compile: (root: Object3D) => {
      compiled.push(root)
      return new Set<Material>()
    },
    compileAsync: (root: Object3D): Promise<Object3D> => {
      compiled.push(root)
      return Promise.resolve(root)
    },
    render: (scene: Scene) => {
      const visible: Object3D[] = []
      const culled: Object3D[] = []
      scene.traverseVisible((object) => {
        visible.push(object)
        if (object.frustumCulled) culled.push(object)
      })
      seen.push({ visible, culled, scissor: target ? target.scissorTest : scissorTest, target })
    },
    setRenderTarget: (to: WebGLRenderTarget | null) => {
      target = to
    },
    getRenderTarget: () => target,
    getScissor: (into: Vector4) => into.copy(scissor),
    setScissor: (x: number | Vector4, y?: number, width?: number, height?: number) => {
      if (x instanceof Vector4) scissor.copy(x)
      else scissor.set(x, y ?? 0, width ?? 0, height ?? 0)
    },
    setScissorTest: (on: boolean) => {
      scissorTest = on
    },
    getScissorTest: () => scissorTest,
  }
  return { renderer, seen, compiled, state: () => ({ target, scissorTest, scissor: scissor.clone() }) }
}

describe('warming the scene (KART-PERF §18)', () => {
  it('finds the lights and what holds them', () => {
    const { scene, sun, lamp, bulb, kart } = build()
    const lit = lightPaths(scene)
    expect(lit.has(sun)).toBe(true)
    expect(lit.has(bulb)).toBe(true)
    expect(lit.has(lamp)).toBe(true)
    expect(lit.has(scene)).toBe(true)
    expect(lit.has(kart)).toBe(false)
  })

  it('cuts the scene into slices, leaving out what holds a light', () => {
    const { scene, lamp, kart, fx } = build()
    const slices = slicesOf(scene, lightPaths(scene))
    expect(slices.flat()).toEqual([kart, fx])
    const crowd = new Scene()
    for (let i = 0; i < 3; i++) {
      const group = new Group()
      for (let j = 0; j < SLICE_MESHES / 2 + 1; j++) group.add(mesh())
      crowd.add(group)
    }
    expect(slicesOf(crowd, new Set()).map((slice) => slice.length)).toEqual([1, 1, 1])
    expect(lamp.parent).toBe(scene)
  })

  it('draws a slice with everything in it shown and unculled, the rest of the scene hidden, then puts it all back', () => {
    const { scene, sun, lamp, bulb, shade, kart, flame, far, fx } = build()
    const before = flags(scene)
    const { renderer, seen, state } = fakeRenderer()
    const was = state()
    drawRoots(renderer, scene, new PerspectiveCamera(), [kart], null)
    expect(seen).toHaveLength(1)
    const drawn = seen[0]!
    // The slice whole, nothing in it culled
    expect(drawn.visible).toContain(flame)
    expect(drawn.visible).toContain(far.children[0])
    expect(drawn.culled.filter((object) => object instanceof Mesh)).toEqual([])
    // The rest hidden, except what holds a light, whose lights stay as they were
    expect(drawn.visible).not.toContain(fx)
    expect(drawn.visible).toContain(sun)
    expect(drawn.visible).toContain(lamp)
    expect(drawn.visible).not.toContain(bulb)
    expect(drawn.visible).not.toContain(shade)
    // One pixel of the canvas
    expect(drawn.scissor).toBe(true)
    expect(flags(scene)).toEqual(before)
    expect(state()).toEqual(was)
  })

  it('into a render target, its scissor is used and given back', () => {
    const { scene, kart } = build()
    const target = new WebGLRenderTarget(8, 8)
    const { renderer, seen, state } = fakeRenderer()
    drawRoots(renderer, scene, new PerspectiveCamera(), [kart], target)
    expect(seen[0]!.target).toBe(target)
    expect(seen[0]!.scissor).toBe(true)
    expect(target.scissorTest).toBe(false)
    expect(target.scissor.toArray()).toEqual([0, 0, 8, 8])
    expect(state().target).toBe(null)
  })

  it('compiles each root against the scene, into the target the race draws into', async () => {
    const { scene, kart, fx } = build()
    const target = new WebGLRenderTarget(8, 8)
    const { renderer, compiled, state } = fakeRenderer()
    let during: unknown = undefined
    const compileAsync = renderer.compileAsync
    renderer.compileAsync = (root: Object3D) => {
      during = state().target
      return compileAsync(root)
    }
    await compileRoots(renderer, scene, new PerspectiveCamera(), [kart, fx], target)
    expect(compiled).toEqual([kart, fx])
    expect(during).toBe(target)
    expect(state().target).toBe(null)
  })

  // 2026-12-01 (KART-PERF §21): every program's first look at its uniforms before any draw
  it('takes every program uniforms once compiled', async () => {
    const { scene, kart } = build()
    const { renderer } = fakeRenderer()
    let looks = 0
    const program = { getUniforms: () => looks++ }
    const withInfo = { ...renderer, info: { programs: [program, program] } }
    await compileRoots(withInfo, scene, new PerspectiveCamera(), [kart], null)
    expect(looks).toBe(2)
    takeUniforms({})
  })
})

describe('a small stage made ready (KART-PERF §21)', () => {
  it('compiles for a kart, draws it once in the stage frame, and leaves it out of the scene', async () => {
    const { scene, sun } = build()
    const kart = new Group()
    const flame = mesh()
    flame.visible = false
    kart.add(mesh(), flame)
    const { renderer, seen, compiled } = fakeRenderer()
    const chores = frameChores()
    let done = false
    const ready = readyToDraw(
      { ...renderer, getContext: () => ({}) } as unknown as Parameters<typeof readyToDraw>[0],
      scene,
      new PerspectiveCamera(),
      kart,
      chores.inFrame,
    ).then(() => {
      done = true
    })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(compiled).toEqual([kart])
    // Not drawn before the stage's frame comes
    expect(seen).toHaveLength(0)
    chores.run()
    expect(seen).toHaveLength(1)
    expect(seen[0]!.visible).toContain(flame)
    expect(seen[0]!.visible).toContain(sun)
    expect(seen[0]!.scissor).toBe(true)
    await ready
    expect(done).toBe(true)
    expect(kart.parent).toBe(null)
    expect(flame.visible).toBe(false)
    chores.run()
    expect(seen).toHaveLength(1)
  })

  it('does not wait for a GPU it cannot ask (no fence, a lost context)', async () => {
    await gpuCaughtUp({ getContext: () => ({ isContextLost: () => false }) } as never, 1000)
    await gpuCaughtUp({ getContext: () => ({ fenceSync: () => null, isContextLost: () => true }) } as never, 1000)
  })
})
