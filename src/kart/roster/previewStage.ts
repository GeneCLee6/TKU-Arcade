// 2026-11-19: the garage's 3D preview (KartPreview.tsx). One small scene of its own: the picked
// vehicle and driver on a dark disc, under the afternoon's light, turning slowly; drag turns it by
// hand, and a switch opens its N2O shape. The same model the race draws (art/kartModel.ts), so what
// is picked is what is driven. No post-processing and no shadows: it is a few hundred pixels across
// and must cost next to nothing beside the race behind it.
//
// 2026-12-01 (docs/KART-PERF.md §22): opened without a long frame: the paint's environment made a
// piece a frame, and a vehicle compiled for in the background (stageWarm.ts) before it is drawn; the
// canvas is see-through until its first picture (the panel's own glow shows), and a new pick keeps
// the last one on screen until it is ready.
import { DEFAULT_OUTFIT, type OutfitId } from '../../../shared/kart/outfits.ts'
import {
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
  type Texture,
} from 'three'
import type { DriverId, KartId } from '../../../shared/kart/karts.ts'
import { kartParts, kartThemes } from '../../styles/kartTokens.ts'
import { loadBodies } from '../art/bodyLoad.ts'
import { buildKartModel, type KartModel } from '../art/kartModel.ts'
import { BODY_DETAIL } from '../art/bodyDetail.ts'
import { releaseSharedTextures } from '../art/sharedTextures.ts'
import { loadQuality } from '../quality.ts'
import { bodyReady } from '../art/vehicleBodies.ts'
import { environmentLater, frameChores, readyToDraw } from '../art/stageWarm.ts'
import type { DriverGesture } from '../driverGestures.ts'
import type { InFrame } from '../art/stageWarm.ts'
import { createQuietWatch, type QuietWatch } from '../lobby/lobbyPacing.ts'
import { wakeOnInput } from '../lobby/quietInputs.ts'
import { createPreviewLoop } from './previewLoop.ts'

export interface PreviewStage {
  /** Shows this vehicle and driver (again, or another), in `outfit` (2026-11-23: the race suit left out) */
  show(kart: KartId, driver: DriverId, outfit?: OutfitId): void
  /** Opens or closes the N2O shape */
  boost(on: boolean): void
  /**
   * 2026-11-20 (§4.47): the driver does this, the kart standing still (the Grand Prix's podium);
   * undefined, back to the garage's idle drive
   */
  pose(gesture: DriverGesture | undefined): void
  /** What the picture is, for a screen reader */
  label(text: string): void
  dispose(): void
}

const MAX_PIXEL_RATIO = 2
/** Radians a second it turns by itself */
const SPIN = 0.5
/** Radians a pixel dragged */
const DRAG = 0.012

/**
 * The stage in `container`, on a canvas of its own (made and removed here, so that a stage made
 * again in the same place starts from a fresh one), or null where there is no WebGL (a test's DOM,
 * a blocked GPU). `still`: it does not turn by itself (prefers-reduced-motion). `quiet`: the
 * waiting room's judgement of quiet, when it is open there (2026-12-29, docs/KART-PERF.md §78:
 * previewLoop.ts); left out, it listens for input itself
 */
export function createPreviewStage(container: HTMLElement, still: boolean, quiet?: QuietWatch): PreviewStage | null {
  const canvas = document.createElement('canvas')
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  } catch {
    return null
  }
  canvas.setAttribute('role', 'img')
  canvas.tabIndex = 0
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', touchAction: 'pan-y' })
  container.append(canvas)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
  const scene = new Scene()
  const theme = kartThemes.day
  scene.add(new HemisphereLight(theme.hemisphereSky, theme.hemisphereGround, theme.hemisphereIntensity))
  const sun = new DirectionalLight(theme.sun, theme.sunIntensity)
  sun.position.set(-3, 6, -2)
  scene.add(sun)
  // The environment and the floor that reflects it come a few frames later (environmentLater)
  let environment: Texture | null = null
  let floorMaterial: MeshStandardMaterial | null = null
  const floorGeometry = new CircleGeometry(2, 40)

  const camera = new PerspectiveCamera(30, 1, 0.1, 50)
  // Seen from behind and to one side, as the chase camera sees it, a little above
  let yaw = 0.7
  let pitch = 0.36
  let model: KartModel | null = null
  let shown: { kart: KartId; driver: DriverId; outfit: OutfitId } | null = null
  let boosting = false
  let gesture: DriverGesture | undefined
  let dragging = false
  let lastX = 0
  let lastY = 0
  let disposed = false
  let closeIn = 0
  /** Nothing drawn before the first vehicle is ready: the canvas stays see-through */
  let drawing = false
  /** The pick asked for while the environment was still being made, or a vehicle compiled for */
  let asked: { kart: KartId; driver: DriverId; outfit: OutfitId } | null = null
  const chores = frameChores()
  // §78: woken by input (the waiting room's, or its own), and by a new pick, the N2O switch, a pose
  const watch = quiet ?? createQuietWatch()
  const stopInputs = quiet ? () => {} : wakeOnInput(watch)
  // Work for the next frame starts the frames again if they had stopped (filled in below), and so
  // does a picture to draw again (a new vehicle in, the canvas resized and so cleared)
  let kick = () => {}
  let stale = false
  const redraw = () => {
    stale = true
    kick()
  }
  const inFrame: InFrame = (work) => {
    chores.inFrame(work)
    kick()
  }

  const resize = () => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    // A narrow panel sees the whole vehicle too: further back the taller the picture is
    camera.fov = camera.aspect < 1.6 ? 38 : 30
    camera.updateProjectionMatrix()
    redraw()
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
  observer?.observe(canvas)
  resize()

  const onDown = (event: PointerEvent) => {
    dragging = true
    lastX = event.clientX
    lastY = event.clientY
    canvas.setPointerCapture(event.pointerId)
  }
  const onMove = (event: PointerEvent) => {
    if (!dragging) return
    yaw -= (event.clientX - lastX) * DRAG
    pitch = Math.max(0.05, Math.min(1.2, pitch + (event.clientY - lastY) * DRAG * 0.6))
    lastX = event.clientX
    lastY = event.clientY
  }
  const onUp = () => {
    dragging = false
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'ArrowLeft') yaw += 0.3
    else if (event.key === 'ArrowRight') yaw -= 0.3
    else return
    event.preventDefault()
  }
  canvas.addEventListener('pointerdown', onDown)
  canvas.addEventListener('pointermove', onMove)
  canvas.addEventListener('pointerup', onUp)
  canvas.addEventListener('pointercancel', onUp)
  canvas.addEventListener('keydown', onKey)

  const draw = (seconds: number) => {
    stale = false
    // 2026-11-23 (docs/KART-WORLD.md §3.3): a win plays to the camera: it swings round to the
    // driver's front, a little to their side, and closes in on them; otherwise it turns by itself
    const showing = gesture !== undefined && gesture !== 'idle'
    if (showing && !dragging) {
      const front = Math.PI - 0.45
      const gap = Math.atan2(Math.sin(front - yaw), Math.cos(front - yaw))
      yaw += gap * Math.min(1, seconds * 4)
    } else if (!dragging && !still) yaw += SPIN * seconds
    closeIn += ((showing ? 1 : 0) - closeIn) * Math.min(1, seconds * 4)
    const distance = 4.5 - closeIn * 1.3
    camera.position.set(
      Math.sin(yaw) * Math.cos(pitch) * distance,
      0.5 + Math.sin(pitch) * distance + closeIn * 0.2,
      Math.cos(yaw) * Math.cos(pitch) * distance,
    )
    camera.lookAt(0, 0.42 + closeIn * 0.4, 0)
    model?.update(
      {
        speed: boosting ? 60 : gesture ? 0 : 14,
        steer: 0,
        drift: 0,
        boosting,
        ...(boosting ? { boostKind: 'n2o' as const } : {}),
        ...(gesture ? { gesture } : {}),
      },
      seconds,
    )
    if (drawing) renderer.render(scene, camera)
  }
  const loop = createPreviewLoop({
    watch,
    draw,
    chores: () => chores.run(),
    held: () => dragging,
    pending: () => stale || chores.pending(),
  })
  kick = loop.kick

  const show = (kart: KartId, driver: DriverId, outfit: OutfitId = DEFAULT_OUTFIT): void => {
    if (shown && shown.kart === kart && shown.driver === driver && shown.outfit === outfit) return
    watch.wake()
    const pick = { kart, driver, outfit }
    shown = pick
    asked = pick
    if (!environment) return
    // 2026-11-21 (bodyLoad.ts): a family not fetched yet comes first; the last pick wins
    if (!bodyReady(kart)) {
      void loadBodies([kart]).then(
        () => {
          if (disposed || shown !== pick) return
          shown = null
          show(kart, driver, outfit)
        },
        () => {},
      )
      return
    }
    const next = buildKartModel(
      false,
      false,
      kart,
      driver,
      {
        environment,
        // 2026-11-22: the garage shows the body up close: its fine detail, as the race's quality has it
        detail: BODY_DETAIL[loadQuality()],
      },
      { outfit },
    )
    // §22: drawn once its programs are compiled; the one before stays until then
    void readyToDraw(renderer, scene, camera, next.group, inFrame).then(() => {
      if (disposed || asked !== pick) {
        next.dispose()
        return
      }
      if (model) {
        scene.remove(model.group)
        model.dispose()
      }
      model = next
      scene.add(next.group)
      drawing = true
      redraw()
    })
  }

  // §22: the environment a piece a frame, then the floor (compiled for), then the pick asked for
  void environmentLater(renderer, () => disposed).then(async (made) => {
    if (!made) return
    if (disposed) {
      made.dispose()
      return
    }
    environment = made
    floorMaterial = new MeshStandardMaterial({
      color: new Color(kartParts.dark),
      roughness: 0.6,
      metalness: 0.3,
      envMap: made,
    })
    const floor = new Mesh(floorGeometry, floorMaterial)
    floor.rotation.x = -Math.PI / 2
    await readyToDraw(renderer, scene, camera, floor, inFrame)
    if (disposed) return
    scene.add(floor)
    const pick = asked
    shown = null
    if (pick) show(pick.kart, pick.driver, pick.outfit)
  })

  return {
    show,
    boost(on) {
      if (on !== boosting) watch.wake()
      boosting = on
    },
    pose(next) {
      if (next !== gesture) watch.wake()
      gesture = next
    },
    label(text) {
      canvas.setAttribute('aria-label', text)
    },
    dispose() {
      disposed = true
      releaseSharedTextures(renderer, scene)
      loop.dispose()
      stopInputs()
      observer?.disconnect()
      canvas.removeEventListener('pointerdown', onDown)
      canvas.removeEventListener('pointermove', onMove)
      canvas.removeEventListener('pointerup', onUp)
      canvas.removeEventListener('pointercancel', onUp)
      canvas.removeEventListener('keydown', onKey)
      if (model) {
        scene.remove(model.group)
        model.dispose()
      }
      floorGeometry.dispose()
      floorMaterial?.dispose()
      environment?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
