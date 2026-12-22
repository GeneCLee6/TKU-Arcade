// 2026-11-22 (docs/ARCHITECTURE.md §4.73): the podium after a race, in 3D. A dark stage with three
// steps (gold, silver, bronze), each winner's own kart and driver on theirs, facing the camera; a
// warm spot comes up on each as it is revealed (podium.ts's timings), coloured lights sweep the
// stage, and the winner holds a cup overhead. The same kart model as the race (art/kartModel.ts),
// the drivers' gestures from driverGestures.ts. One small renderer of its own, made after the race's
// is gone; no shadows, no post-processing.
//
// 2026-12-01 (docs/KART-PERF.md §22): opened without a long frame. The paint's environment is made a
// piece a frame, the stage built and compiled for in the background (stageWarm.ts) before its first
// picture (until then the canvas is hidden and the page's own sky colour shows), and each kart built
// a frame apart and compiled for before it is put on its step. The show's clock still starts when the
// stage is made, in step with the name plates over it.
import {
  AmbientLight,
  BoxGeometry,
  Color,
  CylinderGeometry,
  Fog,
  Group,
  HemisphereLight,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
  SpotLight,
  Vector2,
  Vector3,
  WebGLRenderer,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three'
import { kartPodium } from '../../styles/kartTokens.ts'
import { loadBodies } from '../art/bodyLoad.ts'
import { releaseSharedTextures } from '../art/sharedTextures.ts'
import { environmentLater, frameChores, readyToDraw } from '../art/stageWarm.ts'
import { nextFrame } from '../art/warm.ts'
import { buildKartModel, type KartModel } from '../art/kartModel.ts'
import {
  podiumCamera,
  podiumGesture,
  revealed,
  STEP_HEIGHT,
  STEP_X,
  type PodiumEntry,
  type PodiumPlace,
} from './podium.ts'

export interface PodiumStage {
  dispose(): void
}

/**
 * 2026-11-23 (docs/ARCHITECTURE.md §4.97): where the winner's kart and driver are on the screen now,
 * CSS pixels from the page's top left, for the test that checks the name plate stays off them in the
 * close-up (e2e/kart-podium.spec.ts)
 */
export interface PodiumDebug {
  winnerBox(): { left: number; top: number; right: number; bottom: number } | null
}

declare global {
  interface Window {
    __kartPodium?: PodiumDebug
  }
}

const MAX_PIXEL_RATIO = 1.5
/** Where the cup is held, above the kart's middle (the driver's hands overhead), metres */
const TROPHY_UP = 1.32

/** A cup: a turned profile (bowl, stem, foot) and two handles */
function trophyMesh(material: Material, geometries: BufferGeometry[]): Group {
  const profile = [
    [0.0, 0],
    [0.16, 0],
    [0.16, 0.04],
    [0.06, 0.07],
    [0.04, 0.2],
    [0.08, 0.24],
    [0.17, 0.32],
    [0.2, 0.46],
    [0.19, 0.48],
    [0.0, 0.36],
  ].map(([x, y]) => new Vector2(x, y))
  const cup = new LatheGeometry(profile, 24)
  geometries.push(cup)
  const group = new Group()
  group.add(new Mesh(cup, material))
  const handle = new CylinderGeometry(0.015, 0.015, 0.16, 6)
  geometries.push(handle)
  for (const side of [-1, 1]) {
    const one = new Mesh(handle, material)
    one.position.set(side * 0.21, 0.38, 0)
    one.rotation.z = side * 0.5
    group.add(one)
  }
  return group
}

/**
 * The stage in `container`, on a canvas of its own, or null where there is no WebGL. `entries`: up to
 * three, one a place. `still`: no camera glide or sway, every place lit at once (reduced motion)
 */
export function createPodiumStage(
  container: HTMLElement,
  entries: readonly PodiumEntry[],
  still: boolean,
  label: string,
): PodiumStage | null {
  const canvas = document.createElement('canvas')
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ canvas, antialias: true })
  } catch {
    return null
  }
  // §56: asked now, while the context has nothing queued: three.js asks it the first time a texture
  // is filtered, and getParameter waits for everything queued before it (the stage's first pictures
  // and uploads): 40-50 ms in the frame half a second into the podium
  renderer.capabilities.getMaxAnisotropy()
  canvas.setAttribute('role', 'img')
  canvas.setAttribute('aria-label', label)
  // §22: hidden until its first picture (the page's sky colour shows meanwhile)
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', visibility: 'hidden' })
  container.append(canvas)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO))
  const scene = new Scene()
  scene.background = new Color(kartPodium.sky)
  scene.fog = new Fog(kartPodium.sky, 14, 34)
  scene.add(new HemisphereLight(kartPodium.spot, kartPodium.floor, 0.35))
  scene.add(new AmbientLight(kartPodium.spot, 0.12))

  const geometries: BufferGeometry[] = []
  const materials: Material[] = []
  let environment: Texture | null = null
  /** The floor and the steps: put in the scene once compiled for */
  const stand = new Group()
  const models: { model: KartModel; place: PodiumPlace }[] = []
  let disposed = false
  /** Nothing drawn before the stage is compiled for */
  let drawing = false
  const chores = frameChores()

  // The warm spots over the steps. The lights are all in the scene from the start: their number is
  // part of every program's key, so what is compiled for before is what is drawn
  const spots = new Map<PodiumPlace, SpotLight>()
  for (const place of [1, 2, 3] as const) {
    const spot = new SpotLight(kartPodium.spot, 0, 0, 0.32, 0.55, 0)
    spot.position.set(STEP_X[place], 9, 3)
    spot.target.position.set(STEP_X[place], STEP_HEIGHT[place], 0)
    scene.add(spot, spot.target)
    spots.set(place, spot)
  }

  // Coloured lights sweeping the stage
  const sweepers = kartPodium.lights.map((tint, index) => {
    const light = new SpotLight(tint, 2.2, 0, 0.22, 0.6, 0)
    light.position.set((index - 1) * 6, 7, -4)
    const target = new Object3D()
    scene.add(light, target)
    light.target = target
    return { light, target, phase: index * 2.1 }
  })

  /** The floor and the steps into `stand`, with the environment made; the cup's metal back */
  const buildStand = (made: Texture): Material => {
    const floorMaterial = new MeshStandardMaterial({
      color: new Color(kartPodium.floor),
      roughness: 0.35,
      metalness: 0.4,
      envMap: made,
    })
    materials.push(floorMaterial)
    const floorGeometry = new CylinderGeometry(9, 9, 0.1, 48)
    geometries.push(floorGeometry)
    const floor = new Mesh(floorGeometry, floorMaterial)
    floor.position.y = -0.05
    stand.add(floor)

    const sideMaterial = new MeshStandardMaterial({ color: new Color(kartPodium.stepSide), roughness: 0.5 })
    materials.push(sideMaterial)
    const trophyMaterial = new MeshStandardMaterial({
      color: new Color(kartPodium.trophy),
      roughness: 0.18,
      metalness: 1,
      envMap: made,
    })
    materials.push(trophyMaterial)

    for (const place of [1, 2, 3] as const) {
      const height = STEP_HEIGHT[place]
      const geometry = new BoxGeometry(2.6, height, 2.4)
      geometries.push(geometry)
      const top = new MeshStandardMaterial({
        color: new Color(kartPodium.steps[place - 1]),
        roughness: 0.3,
        metalness: 0.65,
        envMap: made,
      })
      materials.push(top)
      // Top and front in the place's metal, the other faces dark
      const step = new Mesh(geometry, [sideMaterial, sideMaterial, top, sideMaterial, top, sideMaterial])
      step.position.set(STEP_X[place], height / 2, 0)
      stand.add(step)
    }
    return trophyMaterial
  }

  /** A winner's kart and driver on their step, facing the camera (the winner's with the cup) */
  const buildWinner = (entry: PodiumEntry, made: Texture, trophyMaterial: Material): KartModel => {
    const model = buildKartModel(false, false, entry.kart, entry.driver, { environment: made }, {
      ...(entry.outfit ? { outfit: entry.outfit } : {}),
    })
    model.group.position.set(STEP_X[entry.place], STEP_HEIGHT[entry.place], 0)
    // Facing the camera (a kart faces -z)
    model.group.rotation.y = Math.PI + (STEP_X[entry.place] === 0 ? 0 : -Math.sign(STEP_X[entry.place]) * 0.25)
    if (entry.place === 1) {
      const cup = trophyMesh(trophyMaterial, geometries)
      cup.position.set(0, TROPHY_UP, 0.05)
      cup.visible = false
      model.group.add(cup)
      cup.name = 'trophy'
    }
    return model
  }

  const camera = new PerspectiveCamera(34, 1, 0.1, 80)

  // §22: the environment a piece a frame, then the stage (compiled for, then shown), then the karts
  // (their families fetched meanwhile), a frame apart, each compiled for before it is put up
  const bodies = loadBodies(entries.map((entry) => entry.kart))
  void (async () => {
    const made = await environmentLater(renderer, () => disposed)
    if (!made) return
    if (disposed) {
      made.dispose()
      return
    }
    environment = made
    const trophyMaterial = buildStand(made)
    await readyToDraw(renderer, scene, camera, stand, chores.inFrame)
    if (disposed) return
    scene.add(stand)
    drawing = true
    try {
      await bodies
    } catch {
      return
    }
    for (const entry of entries) {
      await nextFrame()
      if (disposed) return
      const model = buildWinner(entry, made, trophyMaterial)
      await readyToDraw(renderer, scene, camera, model.group, chores.inFrame)
      if (disposed) {
        model.dispose()
        return
      }
      scene.add(model.group)
      models.push({ model, place: entry.place })
    }
  })()

  const resize = () => {
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    if (width === 0 || height === 0) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    // A narrow screen sees all three steps too
    camera.fov = camera.aspect < 1 ? 58 : camera.aspect < 1.5 ? 44 : 34
    camera.updateProjectionMatrix()
  }
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(resize)
  observer?.observe(canvas)
  resize()

  const began = performance.now()
  let last = began
  let frame = 0
  const draw = (now: number) => {
    if (disposed) return
    frame = requestAnimationFrame(draw)
    const seconds = (now - began) / 1000
    const step = Math.min(0.1, (now - last) / 1000)
    last = now
    const shot = podiumCamera(seconds, still)
    camera.position.set(shot.eye.x, shot.eye.y, shot.eye.z)
    camera.lookAt(shot.target.x, shot.target.y, shot.target.z)
    for (const [place, spot] of spots) {
      const target = revealed(place, seconds, still) ? (place === 1 ? 5.5 : 4) : 0
      spot.intensity += (target - spot.intensity) * Math.min(1, step * 6)
    }
    for (const sweeper of sweepers) {
      const angle = seconds * 0.9 + sweeper.phase
      sweeper.target.position.set(Math.sin(angle) * 4, 0, Math.cos(angle * 0.7) * 2)
      sweeper.light.intensity = still ? 1.2 : 2.2
    }
    for (const { model, place } of models) {
      const up = revealed(place, seconds, still)
      const gesture = up ? podiumGesture(place, seconds) : 'idle'
      model.update({ speed: 0, steer: 0, drift: 0, boosting: false, gesture }, step)
      // The cup while it is held up; then (§3.3) put down for the winner's own win
      const cup = model.group.getObjectByName('trophy')
      if (cup) cup.visible = gesture === 'trophy'
    }
    chores.run()
    if (!drawing) return
    renderer.render(scene, camera)
    if (canvas.style.visibility) canvas.style.visibility = ''
  }
  frame = requestAnimationFrame(draw)

  window.__kartPodium = {
    winnerBox() {
      const winner = models.find((one) => one.place === 1)
      if (!winner) return null
      // Every vertex of what is solid and shown (not the glows or the flames; the cup put down and
      // the props at rest are hidden or at no size), posed as drawn, on the screen
      const rect = canvas.getBoundingClientRect()
      let left = Infinity
      let top = Infinity
      let right = -Infinity
      let bottom = -Infinity
      const point = new Vector3()
      winner.model.group.updateMatrixWorld(true)
      winner.model.group.traverseVisible((object) => {
        if (!(object instanceof Mesh)) return
        const material = object.material as Material | Material[]
        if ((Array.isArray(material) ? material : [material]).some((one) => one.transparent || one.blending !== 1))
          return
        const position = object.geometry.getAttribute('position')
        if (!position) return
        for (let i = 0; i < position.count; i += 1) {
          object.getVertexPosition(i, point).applyMatrix4(object.matrixWorld).project(camera)
          if (point.z > 1) continue
          const x = rect.left + ((point.x + 1) / 2) * rect.width
          const y = rect.top + ((1 - point.y) / 2) * rect.height
          left = Math.min(left, x)
          right = Math.max(right, x)
          top = Math.min(top, y)
          bottom = Math.max(bottom, y)
        }
      })
      return left === Infinity ? null : { left, top, right, bottom }
    },
  }

  return {
    dispose() {
      disposed = true
      delete window.__kartPodium
      releaseSharedTextures(renderer, scene)
      cancelAnimationFrame(frame)
      observer?.disconnect()
      for (const { model } of models) {
        scene.remove(model.group)
        model.dispose()
      }
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials) material.dispose()
      environment?.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
