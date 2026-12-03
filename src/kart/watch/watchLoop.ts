// e9-t10: the scene for watching a race, live or replayed. No kart of this browser's own: every kart
// is drawn as one of the "others", and the camera follows the one being watched. Each animation
// frame asks the view for the karts (`frame`), so a live view and a replay differ only in that.
import { gridSpot } from '../../../shared/kart/race.ts'
import type { Track } from '../../../shared/kart/track.ts'
import { padCommands, type WatchCommand } from '../../../shared/kart/watch.ts'
import { readGamepad } from '../devices.ts'
import type { CameraShot } from '../director.ts'
import type { Quality } from '../quality.ts'
import { BUILD_SLICE_MS, drain, runSteps } from '../art/steps.ts'
import { nextFrame } from '../art/warm.ts'
import {
  kartSceneSteps,
  type HitFrame,
  type ItemProps,
  type KartScene,
  type OtherKart,
} from '../Scene.ts'

/** A kart to draw, with what the camera needs to follow it */
export interface WatchedKart extends OtherKart {
  readonly vx: number
  readonly vz: number
  readonly skidding: boolean
}

export interface WatchFrame {
  readonly karts: readonly WatchedKart[]
  /** The kart the camera follows; the grid's first spot while it has none */
  readonly follow: number | null
  readonly overhead: boolean
  /** The item race's boxes and shields; null for none */
  readonly props: ItemProps | null
  /** A hit's spins and bursts (2026-11-17, hitFx.ts); null or absent for none */
  readonly hits?: HitFrame | null
  /** The race clock, steps since GO (2026-11-22): where the moving obstacles are drawn */
  readonly tick?: number
  /**
   * 2026-11-23 (the broadcast, src/kart/broadcastShots.ts): the director's shot over the chase
   * camera, its heights over the followed kart's road; null or absent for the chase camera alone
   */
  readonly shot?: CameraShot | null
}

export interface WatchLoopOptions {
  readonly track: Track
  readonly quality: Quality
  /** What to draw this frame, `seconds` after the last one (the scene: where its camera stood) */
  frame(seconds: number, scene: KartScene): WatchFrame
  /** After drawing: name tags and the minimap */
  drawn?(scene: KartScene, frame: WatchFrame): void
  /** A gamepad button pressed */
  onCommand?(command: WatchCommand): void
  onContextLost(): void
  /**
   * 2026-11-30 (docs/KART-PERF.md §18): given, nothing is drawn while the scene is made ready
   * (KartScene.prewarm, with the karts and the items of the view's first frame), and this hears how
   * far along it is, 1 when done; the page keeps its loading screen up until then
   */
  onWarm?(share: number): void
}

/** Starts drawing into `container`; returns the way to stop. Throws when three.js cannot start */
export function startWatchLoop(container: HTMLElement, options: WatchLoopOptions): () => void {
  // 2026-12-01 (docs/KART-PERF.md §20): the scene built a slice a frame, as a race's (spikeLoop.ts):
  // the renderer in this call (a page without WebGL hears of it here), the rest behind the loading
  // screen, the paint's sky with its shaders compiled in the background
  const steps = kartSceneSteps(container, [], options.track, options.quality)
  const first = steps.next()
  if (first.done) return runWatchLoop(options, first.value)
  let stopped = false
  let stop: (() => void) | null = null
  void runSteps(steps, BUILD_SLICE_MS, nextFrame, () => stopped).then(
    (built) => {
      if (built && !stopped) stop = runWatchLoop(options, built.value)
    },
    (error: unknown) => console.error('kart: could not build the scene', error),
  )
  return () => {
    if (stopped) return
    stopped = true
    if (stop) {
      stop()
      return
    }
    // Left while it was being built: built to the end and let go of
    try {
      drain(steps).dispose()
    } catch {
      // It never could be built: nothing held
    }
  }
}

function runWatchLoop(options: WatchLoopOptions, scene: KartScene): () => void {
  const { track } = options
  const grid = gridSpot(track, 0)
  let handle = 0
  let last = performance.now()
  let followed: number | null | undefined
  let buttons: boolean[] = []

  // 2026-11-30 (§18): made ready first, with what the view shows at its start
  let warming = options.onWarm !== undefined
  let stopped = false
  const first = options.frame(0, scene)
  const warmed = () => {
    if (stopped) return
    warming = false
    last = performance.now()
    options.onWarm?.(1)
  }
  scene
    .prewarm({ karts: first.karts, items: first.props !== null }, (share) => {
      if (warming && !stopped) options.onWarm?.(share)
    })
    .then(warmed, (error: unknown) => {
      console.warn('kart: could not make the scene ready', error)
      warmed()
    })

  const frame = (now: number) => {
    handle = requestAnimationFrame(frame)
    if (warming) return
    const seconds = Math.min(0.1, Math.max(0, (now - last) / 1000))
    last = now
    const pad = readGamepad()
    const pressed = pad?.snapshot.buttons.map((value) => value > 0.5) ?? []
    for (const command of padCommands(buttons, pressed)) options.onCommand?.(command)
    buttons = pressed
    const watched = options.frame(seconds, scene)
    if (watched.hits) scene.hits(watched.hits, seconds)
    if (watched.tick !== undefined) scene.clock(watched.tick)
    scene.others(watched.karts, seconds)
    if (watched.props) scene.items(watched.props, seconds)
    const kart = watched.karts.find((one) => one.id === watched.follow)
    const pose = kart ?? { x: grid.x, z: grid.z, heading: grid.heading }
    // A new kart to follow: the camera starts behind it rather than swinging round from the last
    if (followed !== (kart?.id ?? null)) {
      followed = kart?.id ?? null
      scene.snapCamera(pose.heading)
    }
    scene.shot(watched.shot ?? null)
    scene.watch(
      pose,
      {
        heading: pose.heading,
        vx: kart?.vx ?? 0,
        vz: kart?.vz ?? 0,
        boosting: kart?.look.boosting ?? false,
        skidding: kart?.skidding ?? false,
      },
      seconds,
      watched.overhead,
    )
    options.drawn?.(scene, watched)
  }

  const stop = () => {
    if (stopped) return
    stopped = true
    cancelAnimationFrame(handle)
    scene.canvas.removeEventListener('webglcontextlost', onContextLost)
    scene.dispose()
  }
  const onContextLost = () => {
    stop()
    options.onContextLost()
  }
  scene.canvas.addEventListener('webglcontextlost', onContextLost)
  handle = requestAnimationFrame(frame)
  return stop
}
