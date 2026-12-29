// 2026-12-01 (docs/KART-PERF.md §22, ROADMAP Q2): the small 3D scenes off the race (the garage's
// preview, the race room's pictures, the podium) made ready the way the race is (§18, §20), so that
// opening one does not freeze the page: the paint's environment made in pieces, its programs compiled
// in the background first (art/kartParts.ts's `kartEnvironmentSteps`), and every program a kart or a
// stage draws with handed to the driver (`compileAsync`) and drawn once, a pixel, before its first
// picture. Until then the page shows what it showed without WebGL (a flat drawing, the panel's own
// background).
import type { Camera, Object3D, Scene, Texture, WebGLRenderer } from 'three'
import { gpuCaughtUp, kartEnvironmentSteps } from './kartParts.ts'
import { BUILD_SLICE_MS, runSteps } from './steps.ts'
import { compileRoots, drawRoots, nextFrame } from './warm.ts'

/** A GPU not caught up after this long is left to the first picture (a lost context, a hung driver) */
const GPU_WAIT_MS = 3000

/**
 * The paint's environment for `renderer`, made a piece a frame (its programs compiled in the
 * background before the map is drawn); null if `stopped` turns true first (the stage is gone)
 */
export async function environmentLater(renderer: WebGLRenderer, stopped: () => boolean): Promise<Texture | null> {
  const made = await runSteps(kartEnvironmentSteps(renderer), BUILD_SLICE_MS, nextFrame, stopped)
  return made?.value ?? null
}

/** Runs a piece of work in the stage's own next frame, before its picture */
export type InFrame = (work: () => void) => void

/**
 * `root` made ready to be drawn in `scene` (its lights) on the canvas: every program it draws with
 * compiled in the background, then, in the stage's own next frame (`inFrame`: drawn outside a frame, a
 * see-through canvas would show that one pixel alone), drawn once into a pixel, everything in it
 * shown (art/warm.ts's `drawRoots`: its geometry and textures go up, and Direct3D builds its own
 * shaders, kartParts.ts's `rehearse`), and the GPU waited for. `root` may be in the scene or not; it
 * is left as it was
 */
export async function readyToDraw(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  root: Object3D,
  inFrame: InFrame,
): Promise<void> {
  await compileRoots(renderer, scene, camera, [root], null)
  await new Promise<void>((resolve) =>
    inFrame(() => {
      const outside = root.parent === null
      if (outside) scene.add(root)
      try {
        drawRoots(renderer, scene, camera, [root], null)
      } finally {
        if (outside) scene.remove(root)
        resolve()
      }
    }),
  )
  await gpuCaughtUp(renderer, GPU_WAIT_MS)
}

/** Work for the stage's next frame (`InFrame`), and the frame's running of it */
export function frameChores(): { readonly inFrame: InFrame; run(): void; pending(): boolean } {
  let chores: (() => void)[] = []
  return {
    inFrame(work) {
      chores.push(work)
    },
    pending: () => chores.length > 0,
    run() {
      if (chores.length === 0) return
      const now = chores
      chores = []
      for (const work of now) work()
    },
  }
}
