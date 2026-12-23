// What the browser's WebGL can do, asked without three.js (2026-11-21: apart from Scene.ts, so that a
// page can ask before the engine's chunk is here, docs/ARCHITECTURE.md §4.52)
import { whenIdle } from '../lib/idle.ts'

/** What one throwaway context said: whether there is WebGL 2, and whether the processor draws it */
type Probe = { readonly webgl2: boolean; readonly software: boolean }

/**
 * 2026-12-23 (docs/KART-PERF.md §67): asked once a page. Each scene built asked again, a context
 * made and thrown away (3–17 ms) in the very task that put the race's loading screen up; the
 * graphics card does not change while the page is open. 2026-12-23 (§70): only a graphics card that
 * draws WebGL 2 is kept. No WebGL 2, or the processor drawing it, is asked again next time: after a
 * graphics reset the browser may block WebGL or fall back to drawing it on the processor, and then
 * come back, which a kept answer would never hear of
 */
let probed: Probe | null = null

function probe(): Probe {
  if (probed) return probed
  const context = document.createElement('canvas').getContext('webgl2')
  if (!context) return { webgl2: false, software: false }
  const info = context.getExtension('WEBGL_debug_renderer_info')
  const name = info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''
  context.getExtension('WEBGL_lose_context')?.loseContext()
  const answer = { webgl2: true, software: /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) }
  if (!answer.software) probed = answer
  return answer
}

/** Asks for a throwaway context, so that a browser without WebGL 2 never reaches three.js */
export function supportsWebGL2(): boolean {
  return probe().webgl2
}

/**
 * Whether WebGL here is drawn by the processor rather than a graphics card (a browser with its
 * hardware acceleration off, a virtual machine, the browser tests): the picture is then drawn
 * straight to the screen whatever the quality and the karts' paint reflects nothing, since
 * developing the picture (post.ts) and making the environment map cost such a renderer dearly
 */
export function softwareRenderer(): boolean {
  return probe().software
}

/**
 * 2026-12-23 (§67): asked while the page has nothing else to do (the kart lobby), so that the race's
 * start finds it answered. Returns a way to call it off
 */
export function probeWebGLWhenIdle(): () => void {
  if (probed) return () => {}
  return whenIdle(() => void probe())
}
