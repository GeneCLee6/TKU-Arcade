import { releaseInParts } from './releaseParts.ts'
import { jankActive, jankFirst, jankMark } from './jank.ts'
import {
  BoxGeometry,
  Group,
  Color,
  DirectionalLight,
  Fog,
  GridHelper,
  HemisphereLight,
  PCFShadowMap,
  Mesh,
  MeshLambertMaterial,
  type Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import { DEFAULT_OUTFIT, type OutfitId } from '../../shared/kart/outfits.ts'
import type { Wall } from '../../shared/kart/walls.ts'
import type { Track } from '../../shared/kart/track.ts'
import {
  createHeightKeeper,
  groundAt,
  pitchOn,
  rollOn,
  terrainOf,
} from '../../shared/kart/terrain.ts'
import { trackArtSteps, isNightTrack, themeOf, type TrackArt } from './art/trackArt.ts'
import type { KartLights } from './art/nightLights.ts'
import { headlightLevel } from './art/headlights.ts'
import { loadedFeatures } from './art/trackFeatures.ts'
import { QUALITY, type Quality } from './quality.ts'
import { BODY_DETAIL } from './art/bodyDetail.ts'
import { DRIVER_DETAIL } from './art/driverModel.ts'
import { releaseSharedTextures } from './art/sharedTextures.ts'
import { createKartPools } from './art/kartPools.ts'
import {
  floorShare,
  GAUGE_FRAMES,
  gauged,
  nextResolution,
  openingGrace,
  openingRatio,
  reachOf,
  rescaled,
  RESIZED,
  RETIME_FRAMES,
  asAtTop,
  floorRatio,
  SHED_SECONDS,
  startResolution,
} from './resolution.ts'
import { createShed, SHED_LEVELS, SHEDDING, steadyThirty } from './shed.ts'
import { createKartEffects, type KartEffects } from './art/effects.ts'
import { kartEnvironmentSteps } from './art/kartParts.ts'
import { createPost, type PostFrame } from './post.ts'
import { createShadowMap } from './shadowMap.ts'
import { createSpeedLines } from './art/speedLines.ts'
import { createNameTags, TAG_HEIGHT, type TagLabel, type TagRect } from './art/nameTags.ts'
import { createFogBlur, type FogBlur } from './fogBlur.ts'
import {
  buildKartModel,
  type KartFinish,
  type KartLook,
  type KartModel,
} from './art/kartModel.ts'
import { DEFAULT_KART, type DriverId } from '../../shared/kart/karts.ts'
import { loadBodies } from './art/bodyLoad.ts'
import { bodyReady } from './art/vehicleBodies.ts'
import type { KartBody } from './bodies.ts'
import { createItemArt, type ItemArt, type ItemBoxLook, type ShotLook } from './art/itemArt.ts'
import { createHitArt, type HitArt, type HitBurst } from './art/hitArt.ts'
import { OWN_KART, type SpinPose } from './hitFx.ts'
import { softwareRenderer } from './webgl.ts'
import { compileRoots, drawRoots, lightPaths, nextFrame, slicesOf } from './art/warm.ts'
import { drain, type Steps } from './art/steps.ts'
import { SHOT_ITEMS } from '../../shared/kart/shots.ts'

const STILL: KartLook = { speed: 0, steer: 0, drift: 0, boosting: false }
/** How far the heat shimmer behind a thruster reaches, as a share of the screen's height */
const HEAT_REACH = 0.17
const NO_HEAT: PostFrame['heat'] = []
const FLAT: Lift = { y: 0, pitch: 0 }
/** How a kart is drawn on a hill track: its height, its nose's pitch and (a banked road) its roll */
type Lift = { readonly y: number; readonly pitch: number; readonly roll?: number }
import { kartNight, kartScene, kartThemes } from '../styles/kartTokens.ts'
import {
  cameraPull,
  cameraShake,
  fieldOfView,
  followCar,
  kickRig,
  REFERENCE_SPEED,
  startRig,
  type Chased,
} from './camera.ts'
import type { CameraShot, Point3, SightBlocked } from './director.ts'
import { createSightTest } from './art/sightLine.ts'
import { cappedPost, loadSettings } from './settings.ts'
import { forwardId } from '../../shared/kart/tracks/reverseId.ts'

const GROUND_SIZE = 400
const GRID_CELL = 5
// 2026-11-17 (docs/KART-FEEL.md §7): nearer and lower than before (7.5 m back, 3.4 m up), looking
// further up the road: the kart is bigger on the screen, the road rushes by closer under the camera
// and more of what is coming is in view
const CAMERA_BACK = 6.2
const CAMERA_UP = 2.6
const CAMERA_LOOK_AHEAD = 6
/** The height of the point the camera looks at, over the road */
const CAMERA_LOOK_UP = 1
/** How much further back the camera sits at full pace, metres (it was 1.2 before 2026-11-17) */
const CAMERA_PULL = 0.4
/** How fast the camera's height follows the kart's on a hill track, per second: it lags a jump a little */
const CAMERA_RISE = 7
/** Watching from above (e9-t10): this high, this far behind the kart */
const OVERHEAD_UP = 55
const OVERHEAD_BACK = 18
const MAX_PIXEL_RATIO = 2
/**
 * 2026-11-20 (docs/KART-PERF.md): beyond this many metres from the camera another kart is drawn as
 * its far version, by the quality: the higher, the further, so that the change is a few pixels
 */
const FAR_KART: Record<Quality, number> = { low: 22, medium: 32, high: 45 }
const FAR_GIVE = 2
/** Walls are drawn this high and this thick; the physics sees only their centre line */
const WALL_HEIGHT = 1.1
const WALL_THICKNESS = 0.5

export interface Pose {
  readonly x: number
  readonly z: number
  readonly heading: number
  /**
   * A hill track (2026-11-17, shared/kart/terrain.ts): the kart's height, where the physics knows it
   * (this browser's own kart); left out, it is worked out from the ground and any jump behind
   */
  readonly y?: number
  /** Its speed, m/s, for that guess (a ghost's, worked out from its samples) */
  readonly speed?: number
  /**
   * Whether it is in the air, where its frame says (FLAG_AIRBORNE): false keeps it on the road.
   * Left out (a replay, a ghost), the guess decides
   */
  readonly airborne?: boolean
}

/** Another racer's kart (e9-t03): where it is drawn this frame, and how it looks */
export interface OtherKart extends Pose {
  readonly id: number
  readonly body: KartBody
  /** e10-t05b: who sits in it */
  readonly driver: DriverId
  /** 2026-11-23 (shared/kart/outfits.ts): what they wear, as the room was told; the race suit left out */
  readonly outfit?: OutfitId
  readonly look: KartLook
}

/**
 * The item race's things to draw this frame (e9-t05, e9-t06b): the boxes, the karts with a shield up,
 * and the shots on the road
 */
export interface ItemProps {
  readonly boxes: readonly ItemBoxLook[]
  readonly shields: readonly { readonly x: number; readonly z: number }[]
  readonly shots: readonly ShotLook[]
  /** 2026-11-20: the karts with a mirror up */
  readonly mirrors?: readonly { readonly x: number; readonly z: number }[]
}

/**
 * A hit's looks this frame (2026-11-17, hitFx.ts): each kart's spin by id (OWN_KART for this
 * browser's), the bursts to start, and the chase camera's shake
 */
export interface HitFrame {
  readonly spins: ReadonlyMap<number, SpinPose>
  readonly bursts: readonly HitBurst[]
  readonly shake?: { readonly x: number; readonly y: number }
}

/** What a frame cost to draw (KartScene.stats) */
export interface RenderStats {
  readonly calls: number
  readonly triangles: number
  readonly geometries: number
  readonly textures: number
  readonly programs: number
  /** Device pixels per CSS pixel drawn now */
  readonly pixelRatio: number
  /** 2026-12-01 (shed.ts): how many levels the processor's side has taken the picture down; 0 none */
  readonly shed: number
  /** 2026-12-01 (§24, pacer.ts): whether the frames are paced at a steady 30, and the setting */
  readonly steady30: boolean
  readonly frameRate: 'auto' | '60' | '30'
  /** Paced, vsyncs to a frame and the screen's vsync as told, ms (the race loop's, pacer.ts) */
  readonly vsyncs?: number
  readonly vsyncMs?: number
}

/** Where a point of the world is on the canvas, in CSS pixels from its top left; null off screen */
export type ScreenPoint = { readonly x: number; readonly y: number } | null

export interface KartScene {
  /** The GPU's name where the browser tells, so that an fps number says what it was measured on */
  readonly rendererName: string
  readonly canvas: HTMLCanvasElement
  /** `chased` is what the chase camera follows: the direction of travel, and whether it boosts */
  draw(pose: Pose, chased: Chased, frameSeconds: number, look?: KartLook): void
  /**
   * Watching (e9-t10): no kart of this browser's own; the camera follows `pose` (a kart drawn by
   * `others`) from behind, or from high above it with `overhead`
   */
  watch(pose: Pose, chased: Chased, frameSeconds: number, overhead: boolean): void
  /**
   * For looking at a kart (2026-11-18, spikeLoop.ts's debug `view`): the chase camera turned `orbit`
   * radians round the kart, `back` metres away and `up` metres high; null puts it back
   */
  view(view: { orbit?: number; back?: number; up?: number } | null): void
  /**
   * 2026-11-20 (director.ts): a camera placed by hand, blended with the chase camera by its `blend`
   * (the grid during the countdown); null for the chase camera alone
   */
  shot(shot: CameraShot | null): void
  /**
   * 2026-11-23 (the broadcast): where the watching camera stands and the point it looks at, as the
   * last `watch` drew it; heights over the followed kart's road, as a shot's are
   */
  cameraPose(): { readonly eye: Point3; readonly target: Point3 }
  /** Puts the camera straight behind the car at once, as after a reset */
  snapCamera(heading: number, y?: number): void
  /**
   * The race clock (2026-11-22): steps since GO, a fraction between two. The moving obstacles
   * (shared/kart/obstacles.ts) are drawn where the physics has them at that step
   */
  clock(tick: number): void
  /** Where the best run's ghost is now (e8-t11), or null to hide it */
  ghost(pose: Pose | null): void
  /** The other racers' karts this frame (e9-t03); one missing from the list is taken away */
  others(karts: readonly OtherKart[], frameSeconds: number): void
  /** The item boxes and shields this frame (e9-t05); made the first time there are any */
  items(props: ItemProps, frameSeconds: number): void
  /** A hit's spins, bursts and shake (2026-11-17); called before `others` and `draw` */
  hits(frame: HitFrame, frameSeconds: number): void
  /** Where each of these points (x, height, z) is on screen, as of the last frame drawn */
  project(points: readonly (readonly [number, number, number])[]): ScreenPoint[]
  /**
   * Where the name tag of each of these other karts goes on screen: `above` metres over the kart as
   * last drawn, its height on a hill and in the air included (2026-11-22: a tag at a fixed height
   * sat off its kart wherever the road is not at 0 m). Null for one not drawn or off screen
   */
  tagPoints(ids: readonly number[], above: number): ScreenPoint[]
  /**
   * 2026-12-05 (docs/KART-PERF.md §34, art/nameTags.ts): the names drawn over the other karts, by
   * WebGL on top of every frame (`TAG_HEIGHT` over each kart, a fixed size on the screen)
   */
  nameTags(labels: readonly TagLabel[]): void
  /** A kart whose name tag is not drawn (the one a watcher follows); null for none */
  hideTag(id: number | null): void
  /** 2026-12-11 (fogBlur.ts): in sea fog, how far the picture blurs from the next frame on, 0 (not) to 1 */
  fogged(amount: number): void
  /** Where the name tags were drawn in the last frame, CSS pixels from the canvas's top left */
  tagRects(): readonly TagRect[]
  /**
   * 2026-11-23 (director.ts's `pickGroupAngle`): whether the track's art stands between two points
   * (always false on the test yard, which has none)
   */
  sightBlocked: SightBlocked
  /** `{width}x{height}` of the drawing buffer */
  drawingBuffer(): string
  /**
   * 2026-11-20 (docs/KART-PERF.md): what the last frame cost the GPU, every pass of it counted
   * (the scene, the shadow map, the picture's development), and what is held on it
   */
  stats(): RenderStats
  /** 2026-11-30 (jank.ts): every object under the scene, visible or not (walks the whole scene) */
  objects(): number
  /** The last frame's draw calls and triangles alone, without allocating */
  drawn(): { readonly calls: number; readonly triangles: number }
  /**
   * 2026-11-23 (docs/KART-PERF.md §11): held (the race paused: nothing moves), `draw` draws one more
   * frame and then none until the canvas changes size or the hold ends; the picture behind the pause
   * menu stays as it was, and the GPU rests
   */
  hold(held: boolean): void
  /**
   * 2026-11-30 (docs/KART-PERF.md §18, ROADMAP Q2, art/warm.ts): before the race is shown, builds
   * what it would otherwise build in its first frames (the other karts, near and far, the item race's
   * things, the ghost), compiles every shader program the scene can need and uploads what it draws,
   * a slice a frame; `progress` hears the share done after each. Resolves when done (or disposed)
   */
  prewarm(plan: WarmPlan, progress?: (share: number) => void): Promise<void>
  /**
   * 2026-12-11 (docs/KART-PERF.md §39): the frame just drawn, still behind the loading screen, drawn a
   * few more times and the GPU waited for: where that says it cannot keep up at the quality's own
   * pixel ratio, the race opens at one it can. Only on a canvas well over full HD (resolution.ts)
   */
  gauge(): void
  /**
   * 2026-12-01 (docs/KART-PERF.md §23, shed.ts): after a frame, its gap since the last one and the
   * JS it took, ms: a processor that cannot keep up has the picture's dearer parts shed, a level at
   * a time, and given back once it keeps up again. Not where the processor draws (the browser
   * tests), nor with the setting off
   */
  pace(gapMs: number, workMs: number): void
  /**
   * 2026-12-01 (docs/KART-PERF.md §24, pacer.ts): whether the race loop is to draw a steady 30 frames
   * a second (the frame-rate setting's 30, or shed.ts's last level); never where the processor draws
   */
  steady(): boolean
  /** Frees everything on the GPU and takes the canvas out of the page */
  dispose(): void
}

/** What a race will show besides the track and this kart (KartScene.prewarm) */
export interface WarmPlan {
  /** The other karts as they stand on the grid: built now, kept for `others` */
  readonly karts?: readonly OtherKart[]
  /** An item race: the boxes, the shields, the mirrors, every shot, and a hit's bursts */
  readonly items?: boolean
  /** A ghost may race along */
  readonly ghost?: boolean
}

// 2026-11-21: in webgl.ts, so that a page can ask before three.js is here
export { softwareRenderer, supportsWebGL2 } from './webgl.ts'

/** Builds the scene inside `container`, with `walls` and, for a track, its art. Throws when three.js cannot start. */
export function createKartScene(...args: Parameters<typeof kartSceneSteps>): KartScene {
  return drain(kartSceneSteps(...args))
}

/**
 * `createKartScene` a piece at a time (2026-11-30, docs/KART-PERF.md §19): the renderer at once
 * (so that a page without WebGL hears of it straight away), then yields between the track's parts,
 * the paint's sky and the kart, for the loading screen to keep drawing (spikeLoop.ts `runSteps`)
 */
export function* kartSceneSteps(
  container: HTMLElement,
  walls: readonly Wall[],
  track?: Track,
  quality: Quality = 'high',
  body: KartBody = 'tide',
  driver: DriverId = 'spade',
  /** 2026-11-23 (shared/kart/outfits.ts): what this kart's driver wears */
  outfit: OutfitId = DEFAULT_OUTFIT,
): Steps<KartScene> {
  const settings = QUALITY[quality]
  let farAt = FAR_KART[quality]
  const software = softwareRenderer()
  // 2026-11-22 (§4.73): the effects level may develop the picture less than the quality would
  const raceSettings = loadSettings()
  const postLevel = software ? 'off' : cappedPost(settings.post, raceSettings.effects)
  const shakeScale = raceSettings.shake ? 1 : 0
  const renderer = new WebGLRenderer({
    // Developed afterwards (post.ts), the scene is smoothed in its own buffer, not on the canvas
    antialias: settings.antialias && postLevel === 'off',
    powerPreference: 'high-performance',
  })
  // 2026-11-23 (docs/KART-PERF.md §11): a shader first needed mid-race (an item's, a hit's) is not
  // waited for to read its log: asking stalls the frame until the GPU has built it (tens of ms on a
  // phone). `npm run dev` (and the browser tests run on it) still checks every shader
  if (import.meta.env.PROD) renderer.debug.checkShaderErrors = false
  const topRatio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO, settings.pixelRatio)
  renderer.setPixelRatio(topRatio)
  // 2026-11-20 (resolution.ts): fewer pixels when the frames cannot keep up; not where the processor
  // draws (the browser tests), which never keeps up and whose pictures should stay as they are
  let resolution = software ? null : startResolution(topRatio)
  // §49: the canvas's area (CSS pixels) when the GPU was timed (0: not yet) and the times, none on a
  // canvas too small to time; a change of more than RESIZED since then times it again at the next frame
  let gaugedArea = 0
  let gaugeTimes: number[] = []
  let regauge = false
  // 2026-12-01 (shed.ts): and less to draw on the processor when it is the processor that is slow
  const shed = software ? null : createShed()
  let shedding = SHEDDING[0]!
  /** Frames presented, for a shadow map drawn every few (shedding.shadowEvery) */
  let presented = 0
  /** Whether the last `draw` or `watch` drew (held, nothing is: those frames say nothing) */
  let drew = false
  // 2026-11-18: bloom, a tone curve and (high) a vignette, heat shimmer and a boost's streak
  const post = createPost(renderer, postLevel, settings.antialias ? 4 : 0)
  // A track's art casts shadows near the car when the quality allows (e8-t06)
  const shadows = track !== undefined && settings.shadowMap > 0
  renderer.shadowMap.enabled = shadows
  renderer.shadowMap.type = PCFShadowMap
  // Counted over every pass of a frame, not just the last one (stats())
  renderer.info.autoReset = false
  renderer.domElement.style.display = 'block'
  container.append(renderer.domElement)

  const scene = new Scene()
  scene.background = new Color(kartScene.sky)
  scene.fog = new Fog(kartScene.sky, 70, 190)

  // A track's own light (N1): the harbour's low sunset sun, or the afternoon everywhere else
  const theme = track ? themeOf(track) : kartThemes.day
  scene.add(
    new HemisphereLight(theme.hemisphereSky, theme.hemisphereGround, theme.hemisphereIntensity),
  )
  const sun = new DirectionalLight(theme.sun, theme.sunIntensity)
  const [sunX, sunY, sunZ] = theme.sunDirection
  sun.position.set(sunX, sunY, sunZ)
  scene.add(sun, sun.target)
  if (shadows) {
    sun.castShadow = true
    sun.shadow.mapSize.set(settings.shadowMap, settings.shadowMap)
    sun.shadow.map = createShadowMap(settings.shadowMap)
    // A box round the car, moved with it: sharp shadows near, none far off where nobody looks
    const reach = 45
    Object.assign(sun.shadow.camera, {
      left: -reach,
      right: reach,
      top: reach,
      bottom: -reach,
      near: 1,
      far: 200,
    })
    // (three.js does this where it makes the map itself)
    sun.shadow.camera.updateProjectionMatrix()
    sun.shadow.bias = -0.0005
    sun.shadow.normalBias = 0.04
  }

  const groundGeometry = new PlaneGeometry(GROUND_SIZE, GROUND_SIZE)
  const groundMaterial = new MeshLambertMaterial({
    color: kartScene.ground,
    // Pushes the ground back in the depth buffer, so that the grid lying on it never flickers away
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  })
  const ground = new Mesh(groundGeometry, groundMaterial)
  ground.rotation.x = -Math.PI / 2
  const grid = new GridHelper(
    GROUND_SIZE,
    GROUND_SIZE / GRID_CELL,
    kartScene.gridLine,
    kartScene.gridLine,
  )
  // A track brings its own ground and sky; the test yard keeps the plain plane and grid
  let art: TrackArt | null = null
  // 2026-11-23: made the first time the group shot asks
  let sight: SightBlocked | null = null
  if (track) {
    yield
    art = yield* trackArtSteps(track, {
      density: settings.density,
      shadows,
      anisotropy: Math.min(settings.anisotropy, renderer.capabilities.getMaxAnisotropy()),
      water: software ? 0 : settings.water,
    })
    scene.add(art.group)
    scene.fog = new Fog(theme.fog, 160, settings.fogFar)
    scene.background = new Color(theme.fog)
  } else {
    scene.add(ground, grid)
  }

  // What every kart's paint reflects (2026-11-18): the track's own sky, with bright panels in it
  // (not where the processor draws: making the map alone takes it seconds, and the paint is plain).
  // 2026-12-01 (docs/KART-PERF.md §20): its shaders compiled in the background first, waited for
  const environment = software
    ? null
    : yield* kartEnvironmentSteps(renderer, theme.skyTop, theme.skyHorizon)
  yield
  // 2026-11-22 (#99): the bodies' fine detail by the quality (art/bodyDetail.ts): none on low
  // 2026-11-23 (§4.86): and the drivers' (art/driverModel.ts): plain and still on low
  const finish: KartFinish = {
    environment,
    glow: post?.glow ?? 1,
    detail: BODY_DETAIL[quality],
    driver: DRIVER_DETAIL[quality],
  }
  // The hover kart and its driver (e8-t07, 2026-11-14), with its sparks, trails and boost flames
  // 2026-12-01 (docs/KART-PERF.md §21): every kart's pools of light on the road, one draw
  const pools = createKartPools(scene)
  const kart = buildKartModel(shadows, false, body, driver, finish, { shadowProxy: true, outfit, pools })
  const car = kart.group
  scene.add(car)
  yield
  const effects = createKartEffects(scene, kart, false, finish.glow)
  // (shedding's share, applied to each kart's as it is made)
  // 2026-11-20 (§4.47): at night the lamps light the road: the headlights (a real light on this
  // kart on high), the tail lamps' glow, the street lamps' pools
  // (2026-11-23: their code is fetched with the track's parts, trackFeatures.ts)
  const night = track && isNightTrack(track) ? (loadedFeatures(track)?.night ?? null) : null
  const nightKit = night?.createNightKit() ?? null
  const lightLevel = headlightLevel(quality, software)
  const ownLights: KartLights | null =
    night && nightKit ? night.addKartLights(kart, lightLevel, nightKit) : null
  const otherLights = new Map<number, KartLights>()
  const streetLights =
    track && night && nightKit
      ? night.buildStreetLights(
          track,
          nightKit,
          forwardId(track.id) !== 'oldstreet',
          forwardId(track.id) === 'oldstreet' ? kartNight.lanternPool : kartNight.lampPool,
        )
      : null
  if (streetLights) scene.add(streetLights.group)
  // Made the first time there is a ghost to show
  let ghostKart: KartModel | null = null
  // The other racers' karts, by id, made when each first appears
  const otherKarts = new Map<number, KartModel>()
  // What each of them leaves behind (2026-11-17): skid marks, smoke, sparks and boost flames
  const otherEffects = new Map<number, KartEffects>()
  let itemArt: ItemArt | null = null
  let hitArt: HitArt | null = null
  let spins: ReadonlyMap<number, SpinPose> = new Map()
  let shake = { x: 0, y: 0 }
  /** A spin is added to the drawn model only: the kart is where the physics has it */
  const spinModel = (
    group: Group,
    heading: number,
    spin: SpinPose | undefined,
    lift: Lift = FLAT,
  ) => {
    group.rotation.set(
      lift.pitch,
      -heading - (spin?.yaw ?? 0),
      (spin?.roll ?? 0) - (lift.roll ?? 0),
      'YXZ',
    )
    group.position.y = lift.y + (spin?.lift ?? 0)
  }
  // A hill track (2026-11-17): every kart drawn at its height, nose along the slope or the flight
  const terrain = track ? terrainOf(track) : null
  const roadHeight = terrain ? (x: number, z: number) => groundAt(terrain, x, z).y : undefined
  // Each kart's height as last drawn (2026-11-22): at a crossing, it stays on its own road
  const keptHeight = createHeightKeeper(terrain)
  // 2026-12-01 (docs/KART-PERF.md §21): worked out again only when the kart has moved (standing on
  // the grid, after the finish, a frame drawn twice the same), the ground under it found once for
  // the pitch and the roll. Only the drawing: the physics finds its own
  const lifts = new Map<number | string, { x: number; z: number; heading: number; speed: number; y?: number; airborne?: boolean; lift: Lift }>()
  const liftOf = (pose: Pose, speed: number, id: number | string): Lift => {
    if (!terrain) return FLAT
    const kept = lifts.get(id)
    if (
      kept &&
      kept.x === pose.x &&
      kept.z === pose.z &&
      kept.heading === pose.heading &&
      kept.speed === speed &&
      kept.y === pose.y &&
      kept.airborne === pose.airborne
    ) {
      return kept.lift
    }
    const y = pose.y ?? keptHeight(id, pose.x, pose.z, speed, pose.airborne)
    const ground = groundAt(terrain, pose.x, pose.z, y)
    const roll = rollOn(terrain, ground, pose.heading, y)
    const lift: Lift = {
      y,
      pitch: pitchOn(terrain, ground, pose.x, pose.z, pose.heading, speed, y),
      ...(roll !== 0 ? { roll } : {}),
    }
    if (kept) {
      kept.x = pose.x
      kept.z = pose.z
      kept.heading = pose.heading
      kept.speed = speed
      kept.y = pose.y
      kept.airborne = pose.airborne
      kept.lift = lift
    } else {
      lifts.set(id, { x: pose.x, z: pose.z, heading: pose.heading, speed, y: pose.y, airborne: pose.airborne, lift })
    }
    return lift
  }
  // 2026-11-30 (docs/KART-PERF.md §19): the other karts' frame, nothing new a frame: the ids seen,
  // and where one stands as its effects read it (read there and then, not kept)
  const seenOthers = new Set<number>()
  const otherPose: { x: number; z: number; heading: number; y?: number } = { x: 0, z: 0, heading: 0 }
  const placeOther = (other: OtherKart, y: number | undefined) => {
    otherPose.x = other.x
    otherPose.z = other.z
    otherPose.heading = other.heading
    otherPose.y = y
    return otherPose
  }
  /** Another racer's kart as `other` has it: made (or made again, its looks changed) as needed */
  const kartOf = (other: OtherKart): KartModel => {
    let model = otherKarts.get(other.id)
    // 2026-11-21 (bodyLoad.ts): a body whose family is not here yet is drawn as the default
    // kart meanwhile, and again as itself once the family has come
    const body = bodyReady(other.body) ? other.body : DEFAULT_KART
    if (body !== other.body) void loadBodies([other.body]).catch(() => {})
    const otherOutfit = other.outfit ?? DEFAULT_OUTFIT
    if (model && (model.body !== body || model.driver !== other.driver || model.outfit !== otherOutfit)) {
      scene.remove(model.group)
      otherEffects.get(other.id)?.dispose()
      otherEffects.delete(other.id)
      otherLights.get(other.id)?.dispose()
      otherLights.delete(other.id)
      model.dispose()
      model = undefined
    }
    if (!model) {
      jankMark(`kart-model:${body}`)
      model = buildKartModel(false, false, body, other.driver, finish, { far: true, outfit: otherOutfit, pools })
      otherKarts.set(other.id, model)
      scene.add(model.group)
      const fx = createKartEffects(scene, model, true, finish.glow)
      fx.thin(shedding.particles)
      otherEffects.set(other.id, fx)
      // Only this kart carries a real light: the others' beams are pools
      if (night && nightKit) {
        otherLights.set(
          other.id,
          night.addKartLights(model, lightLevel === 'spot' ? 'pool' : lightLevel, nightKit),
        )
      }
    }
    return model
  }
  const makeItemArt = () => {
    if (!itemArt) jankMark('item-art')
    return (itemArt ??= createItemArt(scene, roadHeight))
  }
  const makeHitArt = () => {
    if (!hitArt) jankMark('hit-art')
    return (hitArt ??= createHitArt(scene, roadHeight))
  }
  const makeGhost = () => {
    if (!ghostKart) jankMark('ghost-model')
    ghostKart ??= buildKartModel(false, true, body, driver, finish)
    if (!ghostKart.group.parent) scene.add(ghostKart.group)
    return ghostKart
  }
  let disposed = false

  let cameraY = 0
  let looking: { orbit?: number; back?: number; up?: number } | null = null
  let directed: CameraShot | null = null
  /** Where the watching camera looked last (2026-11-23: the broadcast's glides start from it) */
  const watchLook = new Vector3()
  const projected = new Vector3()
  /** Where a point is on screen as of the last frame drawn, in CSS pixels of the container */
  const onScreen = (x: number, y: number, z: number): ScreenPoint => {
    projected.set(x, y, z).project(camera)
    if (projected.z > 1 || Math.abs(projected.x) > 1.1 || Math.abs(projected.y) > 1.1) return null
    const { clientWidth: width, clientHeight: height } = container
    return { x: ((projected.x + 1) / 2) * width, y: ((1 - projected.y) / 2) * height }
  }
  // 2026-12-05 (docs/KART-PERF.md §34): the other karts' names, drawn over the finished picture
  const tags = createNameTags()
  const tagAt = (id: number): ScreenPoint => {
    const at = otherKarts.get(id)?.group.position
    if (!at) return null
    projected.set(at.x, at.y + TAG_HEIGHT, at.z).project(camera)
    if (projected.z > 1 || Math.abs(projected.x) > 1.1 || Math.abs(projected.y) > 1.1) return null
    return { x: ((projected.x + 1) / 2) * viewWidth, y: ((1 - projected.y) / 2) * viewHeight }
  }
  // 2026-12-11 (docs/KART-PERF.md §41): in sea fog, the finished picture blurred, its tags too
  let fogBlur: FogBlur | null = null
  let fogged = 0
  const drawTags = () => {
    tags.draw(renderer, camera, tagAt, viewWidth, viewHeight)
    if (fogged > 0) (fogBlur ??= createFogBlur()).draw(renderer, fogged)
  }
  /** Stunned by a hit (hitFx.ts): the driver sways for as long as the kart spins */
  const dazedBy = (spin: SpinPose | undefined) => (spin && (spin.yaw !== 0 || spin.lift !== 0) ? 1 : 0)
  let time = 0
  /** Draws the frame: developed (post.ts) where the quality has it, else straight to the screen */
  const present = (boost: number, frameSeconds: number, shimmer: boolean) => {
    renderer.info.reset()
    stale = false
    drew = true
    pools.place()
    // A shadow map kept between its draws stays true to the world (its own matrix is kept with it):
    // only what moves has its shadow a frame or so behind
    // (§24: at a steady 30, every half as many frames: as often a second as at 60)
    const every = steady() ? Math.max(1, Math.round(shedding.shadowEvery / 2)) : shedding.shadowEvery
    if (shadows && shedding.shadowEvery > 1 && presented++ % every === 0) {
      renderer.shadowMap.needsUpdate = true
    }
    if (!post) {
      renderer.render(scene, camera)
      drawTags()
      return
    }
    time += frameSeconds
    let heat = NO_HEAT
    const spot = shimmer ? effects.heat() : null
    if (spot) {
      projected.set(spot.x, spot.y, spot.z).project(camera)
      if (projected.z < 1) {
        heat = [
          {
            x: (projected.x + 1) / 2,
            y: (projected.y + 1) / 2,
            reach: HEAT_REACH,
            strength: spot.strength,
          },
        ]
      }
    }
    post.render(scene, camera, { boost, heat, time })
    drawTags()
  }

  // One box per wall, along its centre line: the test yard's. A track's art draws its own barriers
  const wallGeometry = new BoxGeometry(1, WALL_HEIGHT, WALL_THICKNESS)
  const wallMaterial = new MeshLambertMaterial({ color: kartScene.wall })
  for (const wall of track ? [] : walls) {
    const length = Math.hypot(wall.bx - wall.ax, wall.bz - wall.az)
    const mesh = new Mesh(wallGeometry, wallMaterial)
    // Long enough to close the gap at a corner
    mesh.scale.x = length + WALL_THICKNESS
    mesh.position.set((wall.ax + wall.bx) / 2, WALL_HEIGHT / 2, (wall.az + wall.bz) / 2)
    mesh.rotation.y = -Math.atan2(wall.bz - wall.az, wall.bx - wall.ax)
    scene.add(mesh)
  }

  const camera = new PerspectiveCamera(60, 1, 0.5, track ? 2600 : 260)
  // In the scene, so that the speed lines riding on it are drawn
  scene.add(camera)
  const speedLines = createSpeedLines(camera)
  let rig = startRig(0)
  // Boosts seen fired so far (look.bursts): one more kicks the camera
  let burstsSeen = 0
  let baseFov = 60
  // The boost's wider view is motion: not for a viewer who asked for less (read live, it can change)
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')

  // Held (`hold`), and whether the canvas has changed since the last frame drawn
  let held = false
  let stale = true
  // The canvas's size in CSS pixels as of the last resize: read every frame for the name tags,
  // without asking the page (a read after the frame's DOM writes would lay the page out)
  let viewWidth = 1
  let viewHeight = 1
  const resize = () => {
    const { clientWidth: width, clientHeight: height } = container
    if (width === 0 || height === 0) return
    viewWidth = width
    viewHeight = height
    stale = true
    if (gaugedArea > 0 && Math.abs((width * height) / gaugedArea - 1) > RESIZED) regauge = true
    renderer.setSize(width, height)
    post?.resize()
    camera.aspect = width / height
    // Held upright, a fixed vertical angle leaves almost nothing to the sides
    baseFov = camera.aspect < 1 ? 80 : 60
    camera.fov = baseFov
    camera.updateProjectionMatrix()
  }
  resize()
  /** Whether the frames are paced at a steady 30 (KartScene.steady) */
  const steady = () => shed !== null && steadyThirty(shed.level, loadSettings().frameRate)
  const pixel = new Uint8Array(4)
  /** Waits until the GPU has done all it was asked for */
  const finishGpu = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
  /** What the GPU takes for a frame at the top ratio, a few times over, ms (Scene `gauge`) */
  /** (`stay`: left at `at` after, for the caller to set the ratio it decides on) */
  const timeGpu = (at = topRatio, frames = GAUGE_FRAMES, stay = false) => {
    const ratio = renderer.getPixelRatio()
    if (ratio !== at) {
      renderer.setPixelRatio(at)
      resize()
    }
    finishGpu()
    const times: number[] = []
    for (let i = 0; i < frames; i++) {
      present(0, 0, false)
      const asked = performance.now()
      finishGpu()
      times.push(performance.now() - asked)
    }
    if (ratio !== at && !stay) {
      renderer.setPixelRatio(ratio)
      resize()
    }
    return times
  }
  /**
   * §49: the canvas's area changed by more than RESIZED since the gauge. The times taken then, as if
   * at the new size; a canvas too small to time then and big enough now is timed now (a stall, but
   * where the canvas has just changed size, itself a long frame)
   */
  const retime = () => {
    if (!resolution) return
    const area = viewWidth * viewHeight
    const scale = area / gaugedArea
    gaugedArea = area
    const share = floorShare(window.devicePixelRatio, topRatio, viewWidth, viewHeight)
    if (gaugeTimes.length === 0) {
      if (!gauged(topRatio, viewWidth, viewHeight)) return
      // §51: at the floor and for RETIME_FRAMES only, then as if at the top: four frames at the top of
      // a 4K canvas, in the race, held it 317 ms
      const floor = floorRatio(topRatio, share)
      gaugeTimes = asAtTop(timeGpu(floor, RETIME_FRAMES, true), floor, topRatio)
    } else {
      gaugeTimes = gaugeTimes.map((time) => time * scale)
    }
    resolution = rescaled(resolution, gaugeTimes, 1, {
      share,
      grace: openingGrace(topRatio, viewWidth, viewHeight),
    })
    if (resolution.ratio === renderer.getPixelRatio()) return
    renderer.setPixelRatio(resolution.ratio)
    resize()
  }
  /** The frame rate's say on the pixel ratio (resolution.ts) */
  const tune = (frameSeconds: number) => {
    if (!resolution) return
    if (regauge) {
      regauge = false
      retime()
      return
    }
    // §24: paced at 30, a frame on time is 33 ms: measured against 30 rather than 60
    const next = nextResolution(
      resolution,
      steady() ? frameSeconds / 2 : frameSeconds,
      floorShare(window.devicePixelRatio, topRatio, viewWidth, viewHeight),
    )
    const changed = next.ratio !== resolution.ratio
    resolution = next
    // Still too slow with the fewest pixels: the edges' smoothing goes, once (post.ts)
    if (post?.smoothed && next.starved >= SHED_SECONDS) {
      post.shed()
      resolution = { ...next, starved: 0 }
    }
    if (!changed) return
    renderer.setPixelRatio(next.ratio)
    resize()
  }
  /** A level from shed.ts: each a switch or a number, so that the frame it changes costs no more */
  const shedTo = (level: number) => {
    // (STEADY_LEVEL draws as the last level, at a steady 30: pacer.ts)
    shedding = SHEDDING[Math.min(level, SHED_LEVELS)] ?? SHEDDING[0]!
    renderer.shadowMap.autoUpdate = shedding.shadowEvery === 1
    presented = 0
    effects.thin(shedding.particles)
    for (const fx of otherEffects.values()) fx.thin(shedding.particles)
    farAt = FAR_KART[quality] * shedding.farKart
    post?.glowing(shedding.bloom)
  }
  /** Held and drawn already: nothing to draw (and nothing counted) */
  const resting = () => {
    if (!held || stale) return false
    renderer.info.reset()
    return true
  }
  const observer = new ResizeObserver(resize)
  observer.observe(container)

  const gl = renderer.getContext()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const rendererName = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ''

  return {
    rendererName,
    canvas: renderer.domElement,
    draw(pose, chased, frameSeconds, look = STILL) {
      if (resting()) return
      const { x, z, heading } = pose
      const lift = liftOf(pose, Math.abs(look.speed), 'own')
      car.position.set(x, 0, z)
      spinModel(car, heading, spins.get(OWN_KART), lift)
      kart.update(look, frameSeconds, dazedBy(spins.get(OWN_KART)))
      ownLights?.update()
      effects.update(terrain ? { x, z, heading, y: lift.y } : { x, z, heading }, look, frameSeconds)
      if (terrain) cameraY += (lift.y - cameraY) * (1 - Math.exp(-CAMERA_RISE * frameSeconds))

      // The plane has no end: ground and grid follow the car in whole cells, so the lines stay put
      const snappedX = Math.round(x / GRID_CELL) * GRID_CELL
      const snappedZ = Math.round(z / GRID_CELL) * GRID_CELL
      ground.position.set(snappedX, 0, snappedZ)
      grid.position.set(snappedX, 0.01, snappedZ)
      if (shadows) {
        sun.position.set(x + sunX, sunY + cameraY, z + sunZ)
        sun.target.position.set(x, cameraY, z)
      }
      art?.update(performance.now() / 1000)

      // A boost fired: the view lurches (camera.ts's kick)
      const fired = look.bursts ?? 0
      if (fired > burstsSeen) rig = kickRig(rig, look.burstPower ?? 0.6)
      burstsSeen = fired
      rig = followCar(rig, chased, frameSeconds)
      const fov = fieldOfView(baseFov, rig, reducedMotion?.matches ?? false)
      if (fov !== camera.fov) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
      const motion = !(reducedMotion?.matches ?? false)
      speedLines.update(
        rig.pace,
        rig.pace * REFERENCE_SPEED,
        frameSeconds,
        !motion,
        Math.min(1, rig.boost + (rig.kick ?? 0)),
      )
      // Only a touch further back at speed (2026-11-17: less than before, so the road rushes by);
      // a boost leaves the camera behind for a moment, so the kart is seen to leap away
      const back =
        (looking?.back ?? CAMERA_BACK) +
        (motion ? Math.min(1.5, rig.pace) * CAMERA_PULL + cameraPull(rig) : 0)
      const sin = Math.sin(rig.heading + (looking?.orbit ?? 0))
      const cos = Math.cos(rig.heading + (looking?.orbit ?? 0))
      camera.position.set(x - sin * back, (looking?.up ?? CAMERA_UP) + cameraY, z + cos * back)
      if (motion) {
        const jolt = cameraShake(rig) * shakeScale
        camera.position.add(
          projected.set(
            (cos * shake.x + (Math.random() - 0.5) * 2 * jolt) * shakeScale,
            (shake.y + (Math.random() - 0.5) * 2 * jolt) * shakeScale,
            (sin * shake.x + (Math.random() - 0.5) * 2 * jolt) * shakeScale,
          ),
        )
      }
      if (looking) camera.lookAt(x, 0.6 + cameraY, z)
      else if (directed && directed.blend > 0) {
        // The chase camera blended into the director's shot (the grid in the countdown)
        const b = Math.min(1, directed.blend)
        const { eye, target } = directed
        camera.position.set(
          camera.position.x + (eye.x - camera.position.x) * b,
          camera.position.y + (eye.y - camera.position.y) * b,
          camera.position.z + (eye.z - camera.position.z) * b,
        )
        camera.lookAt(
          x + sin * CAMERA_LOOK_AHEAD + (target.x - x - sin * CAMERA_LOOK_AHEAD) * b,
          CAMERA_LOOK_UP + cameraY + (target.y - CAMERA_LOOK_UP - cameraY) * b,
          z - cos * CAMERA_LOOK_AHEAD + (target.z - z + cos * CAMERA_LOOK_AHEAD) * b,
        )
      } else
        camera.lookAt(
          x + sin * CAMERA_LOOK_AHEAD,
          CAMERA_LOOK_UP + cameraY,
          z - cos * CAMERA_LOOK_AHEAD,
        )

      present(motion ? Math.min(1, rig.boost + (rig.kick ?? 0) * 0.6) : 0, frameSeconds, motion)
      tune(frameSeconds)
    },
    watch(pose, chased, frameSeconds, overhead) {
      if (resting()) return
      const { x, z } = pose
      car.visible = false
      if (terrain) {
        const { y } = liftOf(pose, Math.hypot(chased.vx, chased.vz), 'watched')
        cameraY += (y - cameraY) * (1 - Math.exp(-CAMERA_RISE * frameSeconds))
      }
      if (shadows) {
        sun.position.set(x + sunX, sunY + cameraY, z + sunZ)
        sun.target.position.set(x, cameraY, z)
      }
      art?.update(performance.now() / 1000)
      rig = followCar(rig, chased, frameSeconds)
      const motion = !(reducedMotion?.matches ?? false) && !overhead
      const fov = overhead ? baseFov : fieldOfView(baseFov, rig, !motion)
      if (fov !== camera.fov) {
        camera.fov = fov
        camera.updateProjectionMatrix()
      }
      speedLines.update(rig.pace, rig.pace * REFERENCE_SPEED, frameSeconds, !motion)
      const sin = Math.sin(rig.heading)
      const cos = Math.cos(rig.heading)
      if (overhead) {
        // High above and a little behind, still turning with the kart's way so the road reads ahead
        camera.position.set(x - sin * OVERHEAD_BACK, OVERHEAD_UP + cameraY, z + cos * OVERHEAD_BACK)
        watchLook.set(x + sin * CAMERA_LOOK_AHEAD * 4, cameraY, z - cos * CAMERA_LOOK_AHEAD * 4)
      } else {
        const back = CAMERA_BACK + (motion ? Math.min(1.5, rig.pace) * CAMERA_PULL : 0)
        camera.position.set(x - sin * back, CAMERA_UP + cameraY, z + cos * back)
        watchLook.set(x + sin * CAMERA_LOOK_AHEAD, CAMERA_LOOK_UP + cameraY, z - cos * CAMERA_LOOK_AHEAD)
      }
      // 2026-11-23 (the broadcast, broadcastShots.ts): the director's shot over it, its heights
      // over the followed kart's road
      if (directed && directed.blend > 0) {
        const b = Math.min(1, directed.blend)
        const { eye, target } = directed
        camera.position.set(
          camera.position.x + (eye.x - camera.position.x) * b,
          camera.position.y + (eye.y + cameraY - camera.position.y) * b,
          camera.position.z + (eye.z - camera.position.z) * b,
        )
        watchLook.set(
          watchLook.x + (target.x - watchLook.x) * b,
          watchLook.y + (target.y + cameraY - watchLook.y) * b,
          watchLook.z + (target.z - watchLook.z) * b,
        )
        if (b >= 1 && camera.fov !== baseFov) {
          camera.fov = baseFov
          camera.updateProjectionMatrix()
        }
      }
      camera.lookAt(watchLook)
      present(motion ? rig.boost : 0, frameSeconds, false)
      tune(frameSeconds)
    },
    hold(on) {
      if (on === held) return
      held = on
      // The first frame held is drawn, and the first one after
      stale = true
    },
    view(view) {
      looking = view
    },
    shot(shot) {
      directed = shot
    },
    cameraPose() {
      return {
        eye: { x: camera.position.x, y: camera.position.y - cameraY, z: camera.position.z },
        target: { x: watchLook.x, y: watchLook.y - cameraY, z: watchLook.z },
      }
    },
    snapCamera(heading, y) {
      rig = startRig(heading)
      burstsSeen = Number.MAX_SAFE_INTEGER
      if (y !== undefined) cameraY = y
      effects.lift()
    },
    clock(tick) {
      art?.clock(tick)
    },
    ghost(pose) {
      if (!pose) {
        if (ghostKart) ghostKart.group.visible = false
        return
      }
      const shown = makeGhost()
      shown.group.visible = true
      shown.group.position.set(pose.x, 0, pose.z)
      shown.group.rotation.y = -pose.heading
      if (terrain)
        spinModel(shown.group, pose.heading, undefined, liftOf(pose, pose.speed ?? 0, 'ghost'))
    },
    others(karts, frameSeconds) {
      const seen = seenOthers
      seen.clear()
      for (const other of karts) {
        seen.add(other.id)
        const model = kartOf(other)
        model.group.position.set(other.x, 0, other.z)
        // 2026-11-20 (docs/KART-PERF.md): far off, its few-draw version (with a little give, so that
        // a kart at the edge does not flick between the two)
        const away = Math.hypot(other.x - camera.position.x, other.z - camera.position.z)
        if (away > farAt + FAR_GIVE) model.detail(true)
        else if (away < farAt - FAR_GIVE) model.detail(false)
        const lift = liftOf(other, Math.abs(other.look.speed), other.id)
        spinModel(model.group, other.heading, spins.get(other.id), lift)
        model.update(other.look, frameSeconds, dazedBy(spins.get(other.id)))
        otherLights.get(other.id)?.update()
        otherEffects
          .get(other.id)
          ?.update(
            placeOther(other, terrain ? lift.y : undefined),
            other.airborne === true ? { ...other.look, airborne: true } : other.look,
            frameSeconds,
          )
      }
      for (const [id, model] of otherKarts) {
        if (seen.has(id)) continue
        scene.remove(model.group)
        otherEffects.get(id)?.dispose()
        otherEffects.delete(id)
        otherLights.get(id)?.dispose()
        otherLights.delete(id)
        model.dispose()
        otherKarts.delete(id)
        lifts.delete(id)
      }
    },
    items(props, frameSeconds) {
      const things = makeItemArt()
      if (jankActive()) {
        for (const shot of props.shots) jankFirst(`shot:${shot.item}`)
        if (props.shields.length > 0) jankFirst('shield')
        if ((props.mirrors?.length ?? 0) > 0) jankFirst('mirror')
      }
      things.update(props.boxes, props.shields, frameSeconds, props.shots, props.mirrors, camera.position)
    },
    hits(frame, frameSeconds) {
      spins = frame.spins
      shake = frame.shake ?? { x: 0, y: 0 }
      if (!hitArt && frame.bursts.length === 0) return
      const bits = makeHitArt()
      if (jankActive()) for (const burst of frame.bursts) jankFirst(`burst:${burst.kind}`)
      bits.update(frame.bursts, frameSeconds)
    },
    async prewarm(plan, progress) {
      const karts = plan.karts ?? []
      // The bar: the karts built to 0.45, the rest built to 0.5, the slices drawn to 0.95
      const step = async (share: number) => {
        progress?.(Math.min(0.95, share))
        await nextFrame()
        return !disposed
      }
      let built = 0
      for (const other of karts) {
        const model = kartOf(other)
        model.group.position.set(other.x, 0, other.z)
        spinModel(model.group, other.heading, undefined, liftOf(other, 0, other.id))
        if (!(await step((0.45 * ++built) / karts.length))) return
      }
      if (plan.ghost) makeGhost().group.visible = false
      // An item race: one of each thing on the road for the warm draws, taken away again after
      const items = plan.items ? makeItemArt() : null
      if (plan.items) makeHitArt()
      const spot = { x: 0, z: 0 }
      items?.update(
        [{ ...spot, shown: true }],
        [spot],
        0,
        SHOT_ITEMS.map((item, i) => ({ n: -1 - i, item, ...spot })),
        [spot],
      )
      if (!(await step(0.5))) return
      // The scene's own buffer where the picture is developed (post.ts), else the canvas
      const target = post?.target() ?? null
      const lit = lightPaths(scene)
      // Where the processor draws (no GPU: the browser tests), compiling and drawing everything ahead
      // costs more than it saves: the karts and the things are built, the rest left to the race
      const slices = software ? [] : slicesOf(scene, lit)
      // The far versions: the same karts again, each swapped for its few merged meshes
      const models = [...otherKarts.values()]
      const pieces = slices.length + (models.length > 0 ? 1 : 0)
      let drawn = 0
      const warm = async (roots: readonly Object3D[]) => {
        await compileRoots(renderer, scene, camera, roots, target)
        if (disposed) return false
        drawRoots(renderer, scene, camera, roots, target, lit)
        return step(0.5 + (0.45 * ++drawn) / pieces)
      }
      try {
        for (const slice of slices) if (!(await warm(slice))) return
        if (models.length > 0 && !software) {
          for (const model of models) model.detail(true)
          const done = await warm(models.map((model) => model.group))
          for (const model of models) model.detail(false)
          if (!done) return
        }
      } finally {
        if (!disposed) items?.update([], [], 0, [], [])
      }
      // The name tags' program, for the screen itself (drawn over the finished picture)
      await compileRoots(renderer, tags.scene, camera, [tags.mesh], null)
      if (disposed) return
      // An item race may have fog to drive into: its blur's programs and buffers, drawn once unseen
      if (plan.items && !software) {
        const blur = (fogBlur ??= createFogBlur())
        await compileRoots(renderer, blur.scene, camera, blur.passes, blur.target())
        await compileRoots(renderer, blur.scene, camera, [blur.screen], null)
        if (disposed) return
        blur.draw(renderer, 0)
      }
      // The picture's development (post.ts) and the scene as it now is, once
      renderer.info.reset()
      present(0, 0, false)
    },
    gauge() {
      if (!resolution || disposed) return
      const grace = openingGrace(topRatio, viewWidth, viewHeight)
      resolution = startResolution(topRatio, { grace })
      gaugedArea = viewWidth * viewHeight
      gaugeTimes = []
      if (!gauged(topRatio, viewWidth, viewHeight)) return
      gaugeTimes = timeGpu()
      const share = floorShare(window.devicePixelRatio, topRatio, viewWidth, viewHeight)
      resolution = startResolution(topRatio, {
        from: openingRatio(topRatio, gaugeTimes, share),
        grace,
        reach: reachOf(topRatio, gaugeTimes),
      })
      if (resolution.ratio === topRatio) return
      renderer.setPixelRatio(resolution.ratio)
      resize()
      // (The smaller buffers made here too, not in the first frame on screen)
      present(0, 0, false)
      finishGpu()
    },
    project: (points) => points.map(([x, y, z]) => onScreen(x, y, z)),
    tagPoints: (ids, above) =>
      ids.map((id) => {
        const at = otherKarts.get(id)?.group.position
        return at ? onScreen(at.x, at.y + above, at.z) : null
      }),
    nameTags: (labels) => tags.label(labels),
    hideTag: (id) => tags.hide(id),
    fogged(amount) {
      fogged = amount
    },
    tagRects: () => tags.rects(),
    sightBlocked: (from, to) => (sight ??= art ? createSightTest(art.group) : () => false)(from, to),
    drawingBuffer: () => `${gl.drawingBufferWidth}x${gl.drawingBufferHeight}`,
    drawn: () => renderer.info.render,
    objects: () => {
      let count = 0
      scene.traverse(() => {
        count++
      })
      return count
    },
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      pixelRatio: renderer.getPixelRatio(),
      shed: shed?.level ?? 0,
      steady30: steady(),
      frameRate: loadSettings().frameRate,
    }),
    pace(gapMs, workMs) {
      if (!shed || !drew) return
      drew = false
      const { autoQuality, frameRate } = loadSettings()
      const level = shed.frame(gapMs, workMs, autoQuality, frameRate)
      if (level !== null) shedTo(level)
    },
    steady,
    dispose() {
      disposed = true
      observer.disconnect()
      // 2026-12-22 (docs/KART-PERF.md §50): off the page at once, its GPU memory given back a part at
      // a time (releaseParts.ts): all of it in the one frame made a frame of 67-100 ms
      renderer.domElement.remove()
      const gl = renderer.getContext()
      // 2026-12-22 (§54): the page's shared textures (the lighting table, the body's detail) let go of
      // now, not in a part: done later, the next scene (the podium, the next round) had them already,
      // and their dispose() told its renderer too, which sent them to the GPU again
      releaseSharedTextures(renderer, scene)
      releaseInParts([
        () => {
          for (const geometry of [groundGeometry, grid.geometry, wallGeometry]) geometry.dispose()
          for (const material of [groundMaterial, wallMaterial]) material.dispose()
          grid.material.dispose()
        },
        () => effects.dispose(),
        () => ownLights?.dispose(),
        ...[...otherLights.values()].map((lights) => () => lights.dispose()),
        () => streetLights?.dispose(),
        () => nightKit?.dispose(),
        () => speedLines.dispose(),
        () => tags.dispose(),
        () => fogBlur?.dispose(),
        () => kart.dispose(),
        () => ghostKart?.dispose(),
        ...[...otherEffects.values()].map((fx) => () => fx.dispose()),
        ...[...otherKarts.values()].map((model) => () => model.dispose()),
        () => pools.dispose(),
        () => itemArt?.dispose(),
        () => hitArt?.dispose(),
        () => art?.dispose(),
        () => environment?.dispose(),
        () => post?.dispose(),
        () => renderer.dispose(),
        // Browsers allow a handful of live contexts: don't wait for the collector to free this one
        () => renderer.forceContextLoss(),
      ], () => gl.flush())
    },
  }
}
