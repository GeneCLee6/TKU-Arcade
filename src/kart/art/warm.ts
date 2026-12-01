// 2026-11-30 (docs/KART-PERF.md §18, ROADMAP Q2): the scene made ready before the race is shown, so
// that nothing is built for the GPU in the middle of it. Two things happen the first time three.js
// draws a material on an object: its shader program is compiled and linked (tens to hundreds of ms on
// a phone), and the object's geometry and the material's textures are uploaded. Both are done here,
// a few objects at a time, while the loading screen is still up:
//
// - `compileAsync` (KHR_parallel_shader_compile: the driver builds them in the background) on the
//   objects themselves, with the scene's own lights and the very render target the race draws the
//   scene into, so that each program's key is the one the race will ask for (`compile` where the
//   renderer has no `compileAsync`);
// - then one draw of those objects with everything in them shown (the hidden flames, the far version
//   of a kart, a pool of particles) and nothing culled, cut down by the scissor to a single pixel:
//   the uploads happen, the picture costs nothing, and whatever is shown again is put back as it was.
//
// Nothing that holds a light is ever hidden or shown here: the number of lights is part of every
// program's key, and changing it would build a second set of programs for nothing.
import { Vector4, type Camera, type Object3D, type Scene, type WebGLRenderer, type WebGLRenderTarget } from 'three'

/** A program not ready after this long is left to the race (a lost context, a driver that hangs) */
const COMPILE_WAIT_MS = 6000
/** How many meshes a slice of the scene may hold: one slice is warmed a frame */
export const SLICE_MESHES = 160

type Renderer = Pick<
  WebGLRenderer,
  | 'compile'
  | 'render'
  | 'setRenderTarget'
  | 'getRenderTarget'
  | 'getScissor'
  | 'setScissor'
  | 'setScissorTest'
  | 'getScissorTest'
> & {
  compileAsync?: WebGLRenderer['compileAsync']
  info?: { readonly programs?: readonly { getUniforms?(): unknown }[] | null }
}

const isLight = (object: Object3D) => (object as Object3D & { isLight?: boolean }).isLight === true
const isDrawn = (object: Object3D) => {
  const one = object as Object3D & { isMesh?: boolean; isPoints?: boolean; isLine?: boolean; isSprite?: boolean }
  return one.isMesh === true || one.isPoints === true || one.isLine === true || one.isSprite === true
}

/** Every light under `scene` and everything above one: never hidden or shown by a warm draw */
export function lightPaths(scene: Object3D): Set<Object3D> {
  const lit = new Set<Object3D>()
  scene.traverse((object) => {
    if (!isLight(object)) return
    for (let at: Object3D | null = object; at && !lit.has(at); at = at.parent) lit.add(at)
  })
  return lit
}

/**
 * The scene's own children cut into slices of about SLICE_MESHES meshes each (a big one is a slice of
 * its own), the ones holding a light left out (they are drawn with every slice)
 */
export function slicesOf(scene: Object3D, lit: ReadonlySet<Object3D>): Object3D[][] {
  const slices: Object3D[][] = []
  let slice: Object3D[] = []
  let meshes = 0
  for (const child of scene.children) {
    if (lit.has(child)) continue
    let count = 0
    child.traverse((object) => {
      if (isDrawn(object)) count++
    })
    if (count === 0) continue
    if (meshes > 0 && meshes + count > SLICE_MESHES) {
      slices.push(slice)
      slice = []
      meshes = 0
    }
    slice.push(child)
    meshes += count
  }
  if (slice.length > 0) slices.push(slice)
  return slices
}

/** Compiles every program `roots` need, waiting for the driver to finish (or COMPILE_WAIT_MS) */
export async function compileRoots(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  roots: readonly Object3D[],
  target: WebGLRenderTarget | null,
): Promise<void> {
  const was = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  const waits: Promise<unknown>[] = []
  try {
    for (const root of roots) {
      if (renderer.compileAsync) waits.push(renderer.compileAsync(root, camera, scene))
      else renderer.compile(root, camera, scene)
    }
  } finally {
    renderer.setRenderTarget(was)
  }
  if (waits.length === 0) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(waits),
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, COMPILE_WAIT_MS)
    }),
  ])
  clearTimeout(timer)
  takeUniforms(renderer)
}

/**
 * 2026-12-01 (docs/KART-PERF.md §22): three's first look at a program's uniforms (the first time it
 * draws with it) asks WebGL questions that wait for the GPU process to finish everything asked of it
 * before, and a first draw there may be slow (ANGLE's Direct3D builds the GPU's own shader then). Drawn
 * one after another, each program's look waited for the draws before it. Taken here for every program
 * held, before any of them draws: each a quick answer (they are linked: compileAsync waited for it)
 */
export function takeUniforms(renderer: Pick<Renderer, 'info'>): void {
  for (const program of renderer.info?.programs ?? []) program.getUniforms?.()
}

/**
 * Draws `roots` once into one pixel of `target` (the canvas when null): everything in them shown and
 * nothing culled, every other child of the scene hidden except what holds a light; then puts every
 * `visible` and `frustumCulled` back as it was
 */
export function drawRoots(
  renderer: Renderer,
  scene: Scene,
  camera: Camera,
  roots: readonly Object3D[],
  target: WebGLRenderTarget | null,
  lit: ReadonlySet<Object3D> = lightPaths(scene),
): void {
  const shown: Object3D[] = []
  const hidden: Object3D[] = []
  const culled: Object3D[] = []
  const wanted = new Set(roots)
  for (const child of scene.children) {
    if (wanted.has(child) || lit.has(child) || !child.visible) continue
    child.visible = false
    hidden.push(child)
  }
  for (const root of roots) {
    root.traverse((object) => {
      if (lit.has(object) || isLight(object)) return
      if (!object.visible) {
        object.visible = true
        shown.push(object)
      }
      if (object.frustumCulled && isDrawn(object)) {
        object.frustumCulled = false
        culled.push(object)
      }
    })
  }
  const was = renderer.getRenderTarget()
  const scissored = renderer.getScissorTest()
  const scissor = renderer.getScissor(new Vector4())
  const targetScissor = target?.scissor.clone()
  const targetScissored = target?.scissorTest ?? false
  try {
    // A target's scissor is taken up when it is set; the canvas's is the renderer's own
    if (target) {
      target.scissor.set(0, 0, 1, 1)
      target.scissorTest = true
      renderer.setRenderTarget(target)
    } else {
      renderer.setRenderTarget(null)
      renderer.setScissor(0, 0, 1, 1)
      renderer.setScissorTest(true)
    }
    renderer.render(scene, camera)
  } finally {
    if (target && targetScissor) {
      target.scissor.copy(targetScissor)
      target.scissorTest = targetScissored
    }
    renderer.setRenderTarget(null)
    renderer.setScissor(scissor)
    renderer.setScissorTest(scissored)
    renderer.setRenderTarget(was)
    for (const object of shown) object.visible = false
    for (const object of hidden) object.visible = true
    for (const object of culled) object.frustumCulled = true
  }
}

/**
 * Lets the page draw a frame (the loading screen's bar moves) before the next piece of work; a tab
 * in the background, where frames do not come, goes on after a moment all the same
 */
export function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, 100)
    if (typeof requestAnimationFrame !== 'function') return
    requestAnimationFrame(() => {
      clearTimeout(timer)
      setTimeout(resolve, 0)
    })
  })
}
