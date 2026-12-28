// e8-t05b: a track's art, built in code from its JSON: the road and its kerbs, crash barriers on the
// physics walls, grass, a sky, the finish gantry, and scenery placed where the track leaves room
// (shared/kart/scenery.ts). Riverside gets its river, bridge, town and hills; the harbour (N1) its
// sea, breakwaters, boats and hillside town at sunset (harbourArt.ts). All of it original: a
// low-poly look of our own (the PRD's Q4), no model or image files.
import { themeNameOf } from './themeName.ts'
import { DRAW_GROUND, DRAW_PLAIN, DRAW_SKY } from './drawOrder.ts'
import {
  BackSide,
  DoubleSide,
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshDepthMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
  type Texture,
  type Sphere,
} from 'three'
import { roadClearance, roadDistances, scatter } from '../../../shared/kart/scenery.ts'
import { cantOf } from '../../../shared/kart/levels.ts'
import { roadDirection, trackBounds, type Track } from '../../../shared/kart/track.ts'
import { kartScene, kartThemes, waterScene, type KartTheme } from '../../styles/kartTokens.ts'
import { buildCornerDressing, buildCornerSigns } from './cornerArt.ts'
import { festivalSteps } from './festival.ts'
import { buildJumpRamps, hillGround, hillGroundSteps } from './hillArt.ts'
import { drain, type Steps } from './steps.ts'
import { trackGuide } from '../../../shared/kart/tracks/guides.ts'
import { buildWater, type Water, type WaterLevel } from './seaWater.ts'
import { loadedScenery, type TrackScenery } from './trackScenery.ts'
import { loadedFeatures, type TrackFeatures } from './trackFeatures.ts'
import { loadTrackCuesOn, onTrackCuesChange } from '../trackCues.ts'
import {
  ASPHALT_LENGTH,
  BARRIER_LENGTH,
  KERB_LENGTH,
  painted,
  trackTextureSteps,
  type TrackTextures,
} from './textures.ts'
import { forwardId } from '../../../shared/kart/tracks/reverseId.ts'
import { raceTrack } from '../../../shared/kart/tracks/registry.ts'
import { freezeStill } from './still.ts'

/** How much the art does: set by the quality option (quality.ts) */
export interface ArtLevel {
  /** 0 to 1: how much scenery */
  readonly density: number
  readonly shadows: boolean
  readonly anisotropy: number
  /** The water (2026-11-22, seaWater.ts): 0 the flat picture (and when left out), 1 lit, 2 lifting too */
  readonly water?: WaterLevel
}

export interface TrackArt {
  readonly group: Group
  /** Every frame: the water flows */
  update(seconds: number): void
  /**
   * Every frame (2026-11-22, obstacleArt.ts): the race clock, steps since GO (a fraction between
   * two), that puts the moving obstacles where the physics has them
   */
  clock(tick: number): void
  dispose(): void
}

/** A track's sky and light: the harbour's sunset, or the sunny afternoon of every other track (themeName.ts) */
export const themeOf = (track: Pick<Track, 'id' | 'theme'>): KartTheme => kartThemes[themeNameOf(track)]

/** A track raced at night (2026-11-20, §4.47): headlights on, street lights pooled on the road */
export const isNightTrack = (track: Pick<Track, 'id' | 'theme'>): boolean =>
  themeOf(track) === kartThemes.night

/** What a track's own scenery (harbourArt.ts) builds with: shared, and freed with the rest */
export interface ArtKit {
  readonly track: Track
  readonly level: ArtLevel
  readonly group: Group
  readonly textures: TrackTextures
  keep<T extends BufferGeometry>(geometry: T): T
  own<T extends Material>(material: T): T
  /** A texture freed with the art */
  ownTexture<T extends Texture>(texture: T): T
  standard(color: string, map?: Texture): MeshStandardMaterial
  shadowed<T extends Mesh | InstancedMesh>(object: T, cast?: boolean): T
  place(
    instances: InstancedMesh,
    index: number,
    x: number,
    y: number,
    z: number,
    scale: [number, number, number],
    turn?: number,
  ): void
}

const BARRIER_HEIGHT = 0.95
const BARRIER_THICKNESS = 0.45
/** A wall with a top is drawn no higher than this, and as a fence up to `FENCE_MOST`, metres */
const TALL_WALL_HEIGHT = 7
const TALL_WALL_THICKNESS = 1.4
const FENCE_MOST = 4
const KERB_WIDTH = 0.9
const LIFT = { road: 0.05, kerb: 0.07, line: 0.09 }

/** A mesh made of plain arrays, normals worked out */
function mesh(positions: number[], uvs: number[], indices: number[]): BufferGeometry {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** Each road point's left and right edge, `inset` metres in from the kerb line */
function edges(track: Pick<Track, 'road'>, inset = 0) {
  return track.road.map((point, index) => {
    const { dx, dz } = roadDirection(track.road, index)
    const half = point.width / 2 - inset
    return {
      left: { x: point.x + dz * half, z: point.z - dx * half },
      right: { x: point.x - dz * half, z: point.z + dx * half },
      // Outwards from the road on each side
      leftOut: { x: dz, z: -dx },
      rightOut: { x: -dz, z: dx },
    }
  })
}

/** A strip between two lines of points round the loop, u across it, v along it every `every` m */
function strip(
  inner: { x: number; z: number }[],
  outer: { x: number; z: number }[],
  /**
   * The height: one for the whole loop, or (a track with terrain, 2026-11-17) one per point, or (a
   * banked road, 2026-11-22) one per point for each of the two lines
   */
  y: number | readonly number[] | { readonly inner: readonly number[]; readonly outer: readonly number[] },
  along: number[],
  length: number,
  every: number,
): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const count = inner.length
  // One more column than points, so the texture's last repeat closes the loop without a seam
  for (let index = 0; index <= count; index++) {
    const at = index % count
    const v = (index === count ? length : along[at]!) / every
    const height = typeof y === 'number' ? y : 'inner' in y ? y.inner[at]! : y[at]!
    const outerHeight = typeof y === 'object' && 'outer' in y ? y.outer[at]! : height
    positions.push(inner[at]!.x, height, inner[at]!.z, outer[at]!.x, outerHeight, outer[at]!.z)
    uvs.push(0, v, 1, v)
    if (index < count) {
      const a = index * 2
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  return mesh(positions, uvs, indices)
}

/** A low wall standing on a line of points round the loop, its face towards the road */
function barrier(
  line: { x: number; z: number }[],
  out: { x: number; z: number }[],
  along: number[],
  length: number,
  /** A track with terrain (2026-11-17): the road's height at each point; the back reaches the ground below */
  heights?: readonly number[],
): BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []
  const count = line.length
  for (let index = 0; index <= count; index++) {
    const at = index % count
    const p = line[at]!
    const o = out[at]!
    const u = (index === count ? length : along[at]!) / BARRIER_LENGTH
    const backX = p.x + o.x * BARRIER_THICKNESS
    const backZ = p.z + o.z * BARRIER_THICKNESS
    const base = heights ? heights[at]! : 0
    // Face (bottom, top), top's back edge, back face bottom
    positions.push(
      p.x,
      base,
      p.z,
      p.x,
      base + BARRIER_HEIGHT,
      p.z,
      backX,
      base + BARRIER_HEIGHT,
      backZ,
      backX,
      heights ? base - 4 : 0,
      backZ,
    )
    uvs.push(u, 0, u, 0.82, u, 1, u, 0)
    if (index < count) {
      const a = index * 4
      const b = a + 4
      indices.push(a, b, a + 1, a + 1, b, b + 1) // face
      indices.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2) // top
      indices.push(a + 2, b + 2, a + 3, a + 3, b + 2, b + 3) // back
    }
  }
  return mesh(positions, uvs, indices)
}

/** A dome from the horizon's haze to the deep colour overhead */
function sky(theme: KartTheme): Mesh {
  const geometry = new SphereGeometry(1400, 24, 12)
  const top = new Color(theme.skyTop)
  const middle = new Color(theme.skyMiddle)
  const horizon = new Color(theme.skyHorizon)
  const day = theme === kartThemes.day
  const colours: number[] = []
  const position = geometry.getAttribute('position')
  for (let index = 0; index < position.count; index++) {
    const height = Math.max(0, position.getY(index) / 1400)
    // The day sky is K1's two-colour blend, as it was; others go through the middle colour
    const t = Math.pow(height, 0.6)
    const colour = day
      ? horizon.clone().lerp(top, t)
      : t < 0.45
        ? horizon.clone().lerp(middle, t / 0.45)
        : middle.clone().lerp(top, (t - 0.45) / 0.55)
    colours.push(colour.r, colour.g, colour.b)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colours, 3))
  const material = new MeshBasicMaterial({
    vertexColors: true,
    side: BackSide,
    fog: false,
    depthWrite: false,
  })
  // 2026-12-10 (docs/KART-PERF.md): at the very back of the depth buffer, so that drawn late
  // (drawOrder.ts) what already covers it keeps it from being shaded, wherever that stands (some of
  // it is past the dome's own radius)
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n\tgl_Position.z = gl_Position.w;',
    )
  }
  const dome = new Mesh(geometry, material)
  dome.renderOrder = DRAW_SKY
  return dome
}

/** The sun low on the sky: a bright disc in a soft glow, one plane facing the middle of the dome */
function sunDisc(
  theme: KartTheme,
  keep: <T extends BufferGeometry>(geometry: T) => T,
  own: <T extends Material>(material: T) => T,
  ownTexture: <T extends Texture>(texture: T) => T,
): Mesh {
  const disc = theme.sunDisc ?? '#ffffff'
  const glowColour = theme.sunGlow ?? disc
  const glow = ownTexture(
    painted(
      256,
      31,
      (context, size) => {
        const middle = size / 2
        const gradient = context.createRadialGradient(middle, middle, 0, middle, middle, middle)
        gradient.addColorStop(0, disc)
        gradient.addColorStop(0.15, disc)
        gradient.addColorStop(0.19, glowColour)
        gradient.addColorStop(0.45, `${glowColour}55`)
        gradient.addColorStop(1, `${glowColour}00`)
        context.fillStyle = gradient
        context.fillRect(0, 0, size, size)
      },
      1,
    ),
  )
  const mesh = new Mesh(
    keep(new PlaneGeometry(520, 520)),
    own(new MeshBasicMaterial({ map: glow, transparent: true, fog: false, depthWrite: false })),
  )
  const [x, y, z] = theme.sunDirection
  const length = Math.hypot(x, y, z)
  mesh.position.set((x / length) * 1300, (y / length) * 1300, (z / length) * 1300)
  mesh.lookAt(0, 0, 0)
  return mesh
}

/**
 * Builds `track`'s art. Its own quarter (trackScenery.ts) and the parts of what it has
 * (trackFeatures.ts) must have been fetched first (`loadTrackScenery`, `loadTrackFeatures`); without
 * them the track is drawn as a plain one, and says so in the console
 */
export function buildTrackArt(
  track: Track,
  level: ArtLevel,
  scenery: TrackScenery | null = loadedScenery(track),
  features: TrackFeatures | null = loadedFeatures(track),
): TrackArt {
  return drain(trackArtSteps(track, level, scenery, features))
}

/**
 * `buildTrackArt` a piece at a time (2026-11-30, docs/KART-PERF.md §19): yields between its parts
 * (the ground, the road, the scenery, each quarter), for the loading screen to keep drawing
 */
export function* trackArtSteps(
  track: Track,
  level: ArtLevel,
  scenery: TrackScenery | null = loadedScenery(track),
  features: TrackFeatures | null = loadedFeatures(track),
): Steps<TrackArt> {
  const group = new Group()
  const textures = yield* trackTextureSteps(level.anisotropy)
  yield
  const theme = themeOf(track)
  if (!scenery) console.error(`kart: ${track.id}'s scenery was not loaded before its scene`)
  if (!features) console.error(`kart: ${track.id}'s parts were not loaded before its scene`)
  const parts: TrackFeatures = features ?? {}
  const quarter: TrackScenery = scenery ?? {}
  // A reversed track (2026-11-23) stands on its original's ground, dressed the same: the quarters
  // laid out along the road (a town, a campus, a market street) are laid along the original's,
  // whose road runs the way they were placed by (`groundTrack`)
  const look = forwardId(track.id)
  const groundTrack: Track = look !== track.id ? (raceTrack(look) ?? track) : track
  const harbourArt = look === 'harbour' ? (quarter.harbour ?? null) : null
  const harbour = harbourArt !== null
  // The campus on its hilltop (2026-11-14): its own ground, falling away beyond the campus
  const tamkangArt = look === 'tamkang' ? (quarter.tamkang ?? null) : null
  const tamkang = tamkangArt !== null
  // N2's item track: a night market by the river (oldStreetArt.ts)
  const oldStreetArt = look === 'oldstreet' ? (quarter.oldStreet ?? null) : null
  const oldStreet = oldStreetArt !== null
  const geometries: BufferGeometry[] = []
  const materials: Material[] = []
  const extraTextures: Texture[] = []
  const keep = <T extends BufferGeometry>(geometry: T) => (geometries.push(geometry), geometry)
  const own = <T extends Material>(material: T) => (materials.push(material), material)
  const ownTexture = <T extends Texture>(texture: T) => (extraTextures.push(texture), texture)
  // 2026-11-17: a track with slopes and jumps (hillArt.ts): its ground follows the road
  const hillAt = hillGround(track, tamkang ? { near: 22, fade: 46 } : undefined)
  yield
  /** How high the ground is: flat but for the harbour's hillside, the campus and a hill track */
  // (2026-11-18: the campus track climbs a hill of its own, an embankment standing on the campus)
  const groundAt = harbour
    ? harbourArt.harbourGround
    : tamkang
      ? (x: number, z: number) => tamkangArt.tamkangGround(x, z) + Math.max(0, hillAt?.(x, z) ?? 0)
      : (hillAt ?? (() => 0))
  /** The road's height at each point: none on a flat track */
  const roadHeights = hillAt ? track.road.map((point) => point.y ?? 0) : null
  const lifted = (lift: number) => (roadHeights ? roadHeights.map((height) => height + lift) : lift)
  // A banked road (2026-11-22, shared/kart/levels.ts): each line across it at its own height, the
  // left kerb higher where the road leans to the right
  const banked = track.road.some((point) => point.bank !== undefined)
  const sideHeights = (side: 'left' | 'right', inset: number, lift: number) =>
    track.road.map((point) => {
      const across = (side === 'left' ? -1 : 1) * (point.width / 2 - inset)
      return (point.y ?? 0) + lift - across * cantOf(point)
    })
  const standard = (color: string, map?: Texture) =>
    own(
      new MeshStandardMaterial({
        color,
        map: map ?? null,
        roughness: 0.9,
        metalness: 0,
        flatShading: true,
      }),
    )
  const shadowed = <T extends Mesh | InstancedMesh>(object: T, cast = true) => {
    object.castShadow = cast && level.shadows
    object.receiveShadow = level.shadows
    return object
  }

  // 2026-11-18: the four technical tracks' own scenery (localArt.ts); null for any other track
  const local = quarter.local ? yield* quarter.local.plan.localPlanSteps(groundTrack, level.density) : null
  yield
  // 2026-11-22: Guanyin Hill Road's own (guanyinArt.ts); its river keeps the far hills out of it
  const guanyinPlan =
    look === 'guanyin' && quarter.guanyin ? quarter.guanyin.guanyinPlan(groundTrack) : null
  // 2026-11-20: the three tracks to learn by heart, dressed (skillWalls.ts, wharfArt.ts, lanesArt.ts,
  // worksArt.ts) and their technical places shown (skillCues.ts)
  const skillArt = quarter.skill ?? null
  const skillStyle = skillArt ? skillArt.walls.skillStyleOf(look) : null
  // 2026-11-22: the harbour's and the old street's step and alley are shown too (cues only)
  const skillRuns = skillArt ? skillArt.walls.wallRuns(track.walls, groundAt) : []
  const skillSlots = skillArt ? skillArt.walls.findSlots(skillRuns) : []
  yield
  const wharfLayout =
    skillStyle === 'wharf' && quarter.wharf ? quarter.wharf.wharfPlan(track, level.density) : null
  const lanesLayout =
    skillStyle === 'lanes' && quarter.lanes ? quarter.lanes.lanesPlan(track, level.density, skillRuns) : null
  const skillFits = (x: number, z: number) =>
    (!wharfLayout || wharfLayout.fits(x, z)) && (!lanesLayout || lanesLayout.fits(x, z))

  const { along, length } = roadDistances(track.road)
  const sides = edges(track)
  const kerbInner = edges(track, KERB_WIDTH)

  yield
  // ── The ground ──
  const box = trackBounds(track)
  const centreX = (box.minX + box.maxX) / 2
  const centreZ = (box.minZ + box.maxZ) / 2
  const groundSize = 2400
  // At the harbour the land ends at the quay and the beach; the sea lies lower, beyond them
  const groundNorth = harbour ? harbourArt.HARBOUR_COAST : centreZ - groundSize / 2
  const groundDepth = centreZ + groundSize / 2 - groundNorth
  const groundWest = harbour ? harbourArt.HARBOUR_SHORE : centreX - groundSize / 2
  const groundWidth = centreX + groundSize / 2 - groundWest
  const ground = new Mesh(
    keep(new PlaneGeometry(groundWidth, groundDepth)),
    own(
      new MeshLambertMaterial({
        map: textures.grass,
        // Pushed back in the depth buffer: the road lying just above must always win, at any distance
        polygonOffset: true,
        polygonOffsetFactor: 4,
        polygonOffsetUnits: 8,
      }),
    ),
  )
  textures.grass.repeat.set(groundWidth / 10, groundDepth / 10)
  ground.rotation.x = -Math.PI / 2
  ground.position.set(groundWest + groundWidth / 2, 0, groundNorth + groundDepth / 2)
  // The campus brings its own ground, with the hillside in it; a hill track its height field, over
  // a plain a little lower
  if (roadHeights && !tamkang) ground.position.y = Math.min(0, ...roadHeights) - 0.6
  ground.renderOrder = roadHeights ? DRAW_PLAIN : DRAW_GROUND
  if (!tamkang) group.add(shadowed(ground, false))
  const dome = sky(theme)
  keep(dome.geometry)
  own(dome.material as Material)
  group.add(dome)
  if (theme.sunDisc && theme.sunGlow) group.add(sunDisc(theme, keep, own, ownTexture))

  yield
  // ── The road, kerbs and barriers ──
  const roadGeometry = keep(
    strip(
      sides.map((side) => side.left),
      sides.map((side) => side.right),
      banked
        ? { inner: sideHeights('left', 0, LIFT.road), outer: sideHeights('right', 0, LIFT.road) }
        : lifted(LIFT.road),
      along,
      length,
      ASPHALT_LENGTH,
    ),
  )
  // The asphalt's u runs kerb to kerb: v alone repeats
  const road = new Mesh(
    roadGeometry,
    own(new MeshLambertMaterial({ map: textures.asphalt, side: DoubleSide })),
  )
  group.add(shadowed(road, false))
  // Both sides: a strip's winding depends on which way the road bends, and must never hide it
  const kerbMaterial = own(new MeshLambertMaterial({ map: textures.kerb, side: DoubleSide }))
  for (const side of ['left', 'right'] as const) {
    const kerb = new Mesh(
      keep(
        strip(
          sides.map((edge) => edge[side]),
          kerbInner.map((edge) => edge[side]),
          banked
            ? {
                inner: sideHeights(side, 0, LIFT.kerb),
                outer: sideHeights(side, KERB_WIDTH, LIFT.kerb),
              }
            : lifted(LIFT.kerb),
          along,
          length,
          KERB_LENGTH,
        ),
      ),
      kerbMaterial,
    )
    group.add(shadowed(kerb, false))
    // A track with branches (2026-11-20): its barriers follow the kerbs the physics has, open at
    // each branch's mouth (forkArt.ts)
    if (track.forks) continue
    const wall = new Mesh(
      keep(
        barrier(
          sides.map((edge) => edge[side]),
          sides.map((edge) => edge[`${side}Out`]),
          along,
          length,
          banked ? sideHeights(side, 0, 0) : (roadHeights ?? undefined),
        ),
      ),
      own(new MeshLambertMaterial({ map: textures.barrier, side: DoubleSide })),
    )
    group.add(shadowed(wall))
  }
  // One material for them all: the old street's stall island alone is a hundred of them
  const extraMaterial =
    track.walls.length > 0 ? standard(kartScene.barrier, textures.barrier) : null
  // 2026-11-19: a wall with a top (shared/kart/walls.ts) stands as high as it says: a fence a
  // flying kart clears is low and striped, a shed or a yard wall is high enough to hide the road
  // behind it (containers on the wharf, brick elsewhere)
  const fenceMaterial = track.walls.some((wall) => wall.top !== undefined)
    ? standard(kartScene.fence)
    : null
  const shedMaterial = fenceMaterial
    ? look === 'wharf'
      ? standard(kartScene.container)
      : standard(kartScene.yardWall, textures.brick)
    : null
  for (const extra of track.walls) {
    // A track to learn by heart draws its fences and tall walls as what they are (below)
    if (skillStyle && extra.top !== undefined) continue
    const span = Math.hypot(extra.bx - extra.ax, extra.bz - extra.az)
    const midX = (extra.ax + extra.bx) / 2
    const midZ = (extra.az + extra.bz) / 2
    const base = extra.top === undefined ? 0 : groundAt(midX, midZ)
    const height =
      extra.top === undefined
        ? BARRIER_HEIGHT
        : Math.max(BARRIER_HEIGHT, Math.min(TALL_WALL_HEIGHT, extra.top - base))
    const tall = height > FENCE_MOST
    const block = new Mesh(
      keep(
        new BoxGeometry(
          span + (tall ? TALL_WALL_THICKNESS : 0),
          height,
          tall ? TALL_WALL_THICKNESS : BARRIER_THICKNESS,
        ),
      ),
      extra.top === undefined ? extraMaterial! : tall ? shedMaterial! : fenceMaterial!,
    )
    block.position.set(midX, base + height / 2, midZ)
    block.rotation.y = -Math.atan2(extra.bz - extra.az, extra.bx - extra.ax)
    group.add(shadowed(block))
  }

  yield
  // ── The finish: a checkered band and a gantry over it ──
  const finish = track.gates[0]
  if (finish) {
    const span = Math.hypot(finish.bx - finish.ax, finish.bz - finish.az)
    const angle = -Math.atan2(finish.bz - finish.az, finish.bx - finish.ax)
    const midX = (finish.ax + finish.bx) / 2
    const midZ = (finish.az + finish.bz) / 2
    const band = new Mesh(
      keep(new PlaneGeometry(span, 2.4)),
      own(new MeshLambertMaterial({ map: textures.checker })),
    )
    textures.checker.repeat.set(span / 2.4, 1)
    band.rotation.set(-Math.PI / 2, 0, angle)
    band.position.set(midX, LIFT.line + (roadHeights?.[0] ?? 0), midZ)
    group.add(shadowed(band, false))
    const gantry = new Group()
    const steel = standard(kartScene.metal)
    for (const end of [-1, 1]) {
      const pillar = new Mesh(keep(new BoxGeometry(0.7, 6.5, 0.7)), steel)
      pillar.position.set(end * (span / 2 + 1.2), 3.25, 0)
      gantry.add(shadowed(pillar))
    }
    const beam = new Mesh(
      keep(new BoxGeometry(span + 3.4, 1.6, 0.8)),
      standard('#ffffff', textures.checker),
    )
    beam.position.set(0, 6.3, 0)
    gantry.add(shadowed(beam))
    gantry.position.set(midX, roadHeights?.[0] ?? 0, midZ)
    gantry.rotation.y = angle
    group.add(gantry)
  }

  yield
  // ── Scenery ──
  const river = look === 'riverside' ? { minX: box.minX - 120, maxX: box.minX - 42 } : null
  const inRiver = (x: number) => river !== null && x > river.minX - 6 && x < river.maxX + 6
  const reach = {
    minX: box.minX - 160,
    maxX: box.maxX + 160,
    minZ: box.minZ - 160,
    maxZ: box.maxZ + 160,
  }
  const dummy = new Object3D()
  const place = (
    instances: InstancedMesh,
    index: number,
    x: number,
    y: number,
    z: number,
    scale: [number, number, number],
    turn = 0,
  ) => {
    dummy.position.set(x, y, z)
    dummy.rotation.set(0, turn, 0)
    dummy.scale.set(...scale)
    dummy.updateMatrix()
    instances.setMatrixAt(index, dummy.matrix)
  }

  // Trees: round broadleaves and pointed pines, in two greens
  const trees = scatter(track.road, {
    seed: 7,
    count: Math.round(420 * level.density),
    box: reach,
    clearance: 7,
    spacing: 4.5,
    fits: (x, z) =>
      !inRiver(x) &&
      (!harbour || harbourArt.harbourTreeFits(x, z)) &&
      (!tamkang || tamkangArt.tamkangTreeFits(x, z)) &&
      (!oldStreet || oldStreetArt.oldStreetTreeFits(x, z)) &&
      (!local || local.fits(x, z)) &&
      skillFits(x, z) &&
      (!guanyinPlan || quarter.guanyin!.guanyinFits(guanyinPlan, x, z)),
  })
  const trunks = new InstancedMesh(
    keep(new CylinderGeometry(0.22, 0.32, 2.2, 6)),
    standard(kartScene.trunk),
    trees.length,
  )
  const round = trees.filter((tree) => tree.a < 0.6)
  const pointed = trees.filter((tree) => tree.a >= 0.6)
  const crowns = new InstancedMesh(
    keep(new IcosahedronGeometry(1.8, 0)),
    standard(kartScene.leaf),
    round.length,
  )
  const pines = new InstancedMesh(
    keep(new ConeGeometry(1.6, 4.4, 7)),
    standard(kartScene.leafLight),
    pointed.length,
  )
  trees.forEach((tree, index) => {
    const size = 0.8 + tree.b * 0.9
    place(trunks, index, tree.x, groundAt(tree.x, tree.z) + 1.1 * size, tree.z, [size, size, size])
  })
  round.forEach((tree, index) => {
    const size = 0.8 + tree.b * 0.9
    place(
      crowns,
      index,
      tree.x,
      groundAt(tree.x, tree.z) + 3.2 * size,
      tree.z,
      [size, size * 1.1, size],
      tree.a * 6,
    )
  })
  pointed.forEach((tree, index) => {
    const size = 0.8 + tree.b * 0.9
    place(
      pines,
      index,
      tree.x,
      groundAt(tree.x, tree.z) + 4 * size,
      tree.z,
      [size, size, size],
      tree.a * 6,
    )
  })
  for (const instances of [trunks, crowns, pines]) group.add(shadowed(instances))

  // Hills all round, far off, the fog turning them blue
  const hills = new InstancedMesh(keep(new ConeGeometry(1, 1, 7)), standard(kartScene.hill), 18)
  const hillsFar = new InstancedMesh(
    keep(new ConeGeometry(1, 1, 6)),
    standard(kartScene.hillFar),
    14,
  )
  for (let index = 0; index < 18; index++) {
    const angle = (index / 18) * Math.PI * 2 + 0.3
    const distance = 620 + (index % 3) * 70
    const radius = 140 + ((index * 37) % 90)
    place(
      hills,
      index,
      centreX + Math.cos(angle) * distance,
      0,
      centreZ + Math.sin(angle) * distance,
      [radius, 70 + ((index * 53) % 80), radius],
      index,
    )
  }
  for (let index = 0; index < 14; index++) {
    const angle = (index / 14) * Math.PI * 2
    const distance = 900
    const radius = 220 + ((index * 41) % 120)
    place(
      hillsFar,
      index,
      centreX + Math.cos(angle) * distance,
      0,
      centreZ + Math.sin(angle) * distance,
      [radius, 110 + ((index * 29) % 110), radius],
    )
  }
  // A cone's centre is half its height up: lift each by half of its own height
  for (const instances of [hills, hillsFar]) {
    const matrix = new Matrix4()
    for (let index = 0; index < instances.count; index++) {
      instances.getMatrixAt(index, matrix)
      // At the harbour, the hills out in the sea are low islands, so that the horizon stays open
      if (harbour && harbourArt.inHarbourSea(matrix.elements[12]!, matrix.elements[14]!, 40)) {
        matrix.scale(new Vector3(0.45, 0.22, 0.45))
      }
      // At the campus, none stands in the river: the mountain across it is its own (tamkangArt.ts)
      if (
        (tamkang && tamkangArt.inTamkangRiver(matrix.elements[12]!, matrix.elements[14]!, 160)) ||
        (oldStreet && oldStreetArt.inOldStreetRiver(matrix.elements[12]!, matrix.elements[14]!, 160)) ||
        (guanyinPlan !== null && matrix.elements[12]! > guanyinPlan.riverX - 120)
      ) {
        matrix.scale(new Vector3(0.001, 0.001, 0.001))
      }
      // The y scale is the cone's height; its centre sits half of that up, on the ground
      const base = tamkang ? tamkangArt.tamkangGround(matrix.elements[12]!, matrix.elements[14]!) : 0
      matrix.elements[13] = matrix.elements[5]! / 2 - 2 + base
      instances.setMatrixAt(index, matrix)
    }
    group.add(instances)
  }

  // Lamp posts along the straights: where the road runs straight for a while
  const lamps: { x: number; z: number; turn: number }[] = []
  const lampEvery = level.density < 0.5 ? 60 : 36
  let lastLamp = -Infinity
  track.road.forEach((point, index) => {
    // The campus has its own palace lamps instead
    if (tamkang || along[index]! - lastLamp < lampEvery) return
    const a = roadDirection(track.road, index)
    const b = roadDirection(track.road, (index + 3) % track.road.length)
    if (a.dx * b.dx + a.dz * b.dz < 0.995) return
    lastLamp = along[index]!
    for (const side of [1, -1]) {
      const offset = point.width / 2 + 2.2
      const x = point.x + side * a.dz * offset
      const z = point.z - side * a.dx * offset
      // 2026-11-22: not on a branch leaving the road there (the old street's lantern alley)
      if (track.forks && roadClearance(track.road, x, z) < 0.5) continue
      lamps.push({ x, z, turn: Math.atan2(a.dx, a.dz) + (side > 0 ? 0 : Math.PI) })
    }
  })
  const poles = new InstancedMesh(
    keep(new CylinderGeometry(0.12, 0.16, 7, 6)),
    standard(kartScene.metal),
    lamps.length,
  )
  const heads = new InstancedMesh(
    keep(new BoxGeometry(1.4, 0.25, 0.5)),
    own(new MeshBasicMaterial({ color: kartScene.lamp })),
    lamps.length,
  )
  lamps.forEach((lamp, index) => {
    const base = hillAt ? hillAt(lamp.x, lamp.z) : 0
    place(poles, index, lamp.x, 3.5 + base, lamp.z, [1, 1, 1])
    dummy.position.set(lamp.x, 6.9 + base, lamp.z)
    dummy.rotation.set(0, lamp.turn + Math.PI / 2, 0)
    dummy.scale.set(1, 1, 1)
    dummy.updateMatrix()
    heads.setMatrixAt(index, dummy.matrix)
  })
  group.add(shadowed(poles), heads)

  // Tyre stacks on the outside of the tightest bends
  const stacks: { x: number; z: number }[] = []
  track.road.forEach((point, index) => {
    const a = roadDirection(track.road, index)
    const b = roadDirection(track.road, (index + 2) % track.road.length)
    const turn = a.dx * b.dz - a.dz * b.dx
    if (Math.abs(turn) < 0.12 || index % 2 !== 0) return
    // Outside is the side the road bends away from
    const side = turn > 0 ? 1 : -1
    const offset = point.width / 2 + 1.4
    const x = point.x + side * a.dz * offset
    const z = point.z - side * a.dx * offset
    if (roadClearance(track.road, x, z) > 0.6) stacks.push({ x, z })
  })
  const tyres = new InstancedMesh(
    keep(new TorusGeometry(0.42, 0.2, 6, 10)),
    standard(kartScene.tyre),
    stacks.length * 3,
  )
  stacks.forEach((stack, index) => {
    for (let level = 0; level < 3; level++) {
      dummy.position.set(
        stack.x,
        0.2 + level * 0.38 + (hillAt ? hillAt(stack.x, stack.z) : 0),
        stack.z,
      )
      dummy.rotation.set(Math.PI / 2, 0, 0)
      dummy.scale.set(1, 1, 1)
      dummy.updateMatrix()
      tyres.setMatrixAt(index * 3 + level, dummy.matrix)
    }
  })
  group.add(shadowed(tyres))

  // A grandstand beside the start, facing the line; the campus has its classrooms there instead
  if (finish && !tamkang) {
    const start = track.road[0]!
    const { dx, dz } = roadDirection(track.road, 0)
    const stand = new Group()
    for (let row = 0; row < 5; row++) {
      const step = new Mesh(
        keep(new BoxGeometry(40, 0.6, 1.4)),
        standard(row % 2 === 0 ? kartScene.seat : kartScene.kerbWhite),
      )
      step.position.set(0, 0.3 + row * 0.6, row * 1.4)
      stand.add(shadowed(step))
    }
    const back = new Mesh(keep(new BoxGeometry(40, 5, 0.4)), standard(kartScene.metal))
    back.position.set(0, 2.5, 7.2)
    const roof = new Mesh(keep(new BoxGeometry(42, 0.3, 8.5)), standard(kartScene.barrier))
    roof.position.set(0, 5.3, 3.4)
    stand.add(shadowed(back), shadowed(roof))
    const side = 1
    const offset = start.width / 2 + 10
    stand.position.set(
      start.x - side * dz * offset - dx * 10,
      0,
      start.z + side * dx * offset - dz * 10,
    )
    if (hillAt) stand.position.y = hillAt(stand.position.x, stand.position.z)
    stand.rotation.y = Math.atan2(dx, dz) - Math.PI / 2
    if (roadClearance(track.road, stand.position.x, stand.position.z) > 4) group.add(stand)
  }

  yield
  // ── A track with branches (2026-11-20): their roads, and barriers open at their mouths ──
  parts.forks?.buildForks({ track, level, group, textures, keep, own, ownTexture, standard, shadowed, place })

  yield
  // ── A hill track (2026-11-17): the ground's height field and the jumps' ramps ──
  if (hillAt) {
    const kit = { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place }
    // 2026-11-22: the harbour and the old street have a step and are flat but for it: their own
    // ground (the quay and the hillside, the street) stays, only the ramp is drawn
    if (!harbour && !oldStreet) group.add(yield* hillGroundSteps(kit, hillAt))
    for (const ramp of buildJumpRamps(kit)) group.add(ramp)
  }
  yield
  // ── High platforms (2026-11-23, ledgeArt.ts): the buildings under them, their faces, their cues ──
  const ledgeArt = parts.ledges?.buildLedges(
    { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place },
    groundAt,
  )
  yield
  // ── A road over a road (2026-11-22, crossingArt.ts): the viaduct's deck, the underpass's walls ──
  parts.crossings?.buildCrossings({ track, level, group, textures, keep, own, ownTexture, standard, shadowed, place })

  yield
  // ── The arrow boards along the outside of every corner (2026-11-17, cornerArt.ts) ──
  buildCornerSigns(
    { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place },
    (index) => roadHeights?.[index] ?? 0,
  )
  // ... and the rest of a corner's dressing (2026-11-18): apex kerbs, countdown boards, gate posts
  buildCornerDressing(
    { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place },
    (index) => roadHeights?.[index] ?? 0,
  )

  yield
  // ── Race-day dressing on every track: arch, flags, grandstands and crowds, flowers, a Ferris
  // wheel, balloons, a skyline (festival.ts) ──
  const festival = yield* festivalSteps(
    { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place },
    {
      groundAt,
      fits: (x, z) =>
        harbour
          ? !harbourArt.inHarbourSea(x, z, 8)
          : tamkang
            ? tamkangArt.tamkangFestivalFits(x, z)
            : oldStreet
              ? oldStreetArt.oldStreetTreeFits(x, z)
              : !inRiver(x) &&
                (!local || local.fits(x, z)) &&
                skillFits(x, z) &&
                // Guanyin Hill Road (2026-11-22): nothing in its river, nor on its landmarks
                (!guanyinPlan || quarter.guanyin!.guanyinFits(guanyinPlan, x, z)),
    },
  )

  yield
  // ── Riverside: the river, its banks, a bridge, and a brick town beyond ──
  let riverWater: Water | null = null
  if (river) {
    const width = river.maxX - river.minX
    const span = box.maxZ - box.minZ + 1400
    // 2026-11-22 (#115, seaWater.ts): real water on the medium and high pictures, the old plane on
    // low; shallow along both banks, small swells
    riverWater = buildWater(
      { keep, own, ownTexture },
      {
        x: (river.minX + river.maxX) / 2,
        z: centreZ,
        width,
        depth: span,
        y: 0.05,
        depthAt: (x) => Math.min(x - river.minX, river.maxX - x) / (width / 3),
        ...waterScene.river,
        sky: theme.skyHorizon,
        flatMap: textures.water,
        swell: 0.25,
        overGround: true,
        near: box,
      },
      level.water ?? 0,
    )
    group.add(shadowed(riverWater.mesh, false))
    for (const bankX of [river.minX - 3, river.maxX + 3]) {
      const bank = new Mesh(
        keep(new PlaneGeometry(6, span)),
        own(new MeshLambertMaterial({ map: textures.sand })),
      )
      textures.sand.repeat.set(1, span / 6)
      bank.rotation.x = -Math.PI / 2
      bank.position.set(bankX, 0.04, centreZ)
      group.add(shadowed(bank, false))
    }
    // An arch footbridge over the river, by the start
    const bridge = new Group()
    const deck = new Mesh(keep(new BoxGeometry(width + 16, 0.6, 4)), standard(kartScene.mortar))
    deck.position.y = 5
    const arch = new Mesh(
      keep(new TorusGeometry(width / 2, 0.5, 6, 24, Math.PI)),
      standard(kartScene.kerbRed),
    )
    arch.position.y = 5
    // A low, wide arch: flattened to a fifth of its span
    arch.scale.y = 0.2
    bridge.add(shadowed(deck), shadowed(arch))
    for (const end of [-1, 1]) {
      const pier = new Mesh(keep(new BoxGeometry(2, 5, 4)), standard(kartScene.mortar))
      pier.position.set((end * (width + 12)) / 2, 2.5, 0)
      bridge.add(shadowed(pier))
    }
    bridge.position.set((river.minX + river.maxX) / 2, 0, track.road[0]!.z - 60)
    group.add(bridge)

    // The old town across the water: brick houses in rows, red roofs, our own simple shapes
    const houses = scatter(track.road, {
      seed: 21,
      count: Math.round(70 * level.density) + 10,
      box: {
        minX: river.minX - 170,
        maxX: river.minX - 12,
        minZ: box.minZ - 200,
        maxZ: box.maxZ + 200,
      },
      clearance: 20,
      spacing: 13,
    })
    const bodies = new InstancedMesh(
      keep(new BoxGeometry(1, 1, 1)),
      standard('#ffffff', textures.brick),
      houses.length,
    )
    const roofs = new InstancedMesh(
      keep(new ConeGeometry(0.72, 1, 4)),
      standard(kartScene.roof),
      houses.length,
    )
    houses.forEach((house, index) => {
      const w = 8 + house.a * 6
      const d = 7 + house.b * 5
      const h = 5 + Math.round(house.a * 2) * 3.2
      const turn = Math.round(house.b * 3) * (Math.PI / 2) + Math.PI / 4
      place(bodies, index, house.x, h / 2, house.z, [w, h, d], turn - Math.PI / 4)
      place(roofs, index, house.x, h + 1.6, house.z, [w * 1.05, 3.2, d * 1.05], turn)
    })
    group.add(shadowed(bodies), shadowed(roofs))
  }

  yield
  // ── The harbour: its sea, quay, breakwaters, lighthouse, boats and hillside town ──
  const harbourScenery = harbour
    ? harbourArt.buildHarbour({
        track: groundTrack,
        level,
        group,
        textures,
        keep,
        own,
        ownTexture,
        standard,
        shadowed,
        place,
      })
    : null

  yield
  // ── The campus: its hillside, landmarks, town, river and mountain ──
  const tamkangScenery = tamkang
    ? tamkangArt.buildTamkang({
        track: groundTrack,
        level,
        group,
        textures,
        keep,
        own,
        ownTexture,
        standard,
        shadowed,
        place,
      })
    : null

  yield
  // ── The old street: its river, stalls, lanterns, shophouses and temple ──
  const oldStreetScenery = oldStreet
    ? oldStreetArt.buildOldStreet({
        track: groundTrack,
        level,
        group,
        textures,
        keep,
        own,
        ownTexture,
        standard,
        shadowed,
        place,
      })
    : null

  yield
  // ── The Viaduct Works (2026-11-20): sheds, chimneys, the elevated line, the deck's piers ──
  const skillKit = { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place }
  const worksScenery = look === 'works' && quarter.works ? quarter.works.buildWorks(skillKit, groundAt) : null
  yield
  // ── The tracks to learn by heart (2026-11-20): their walls, their own quarters, their cues ──
  const wharfScenery = wharfLayout && quarter.wharf ? quarter.wharf.buildWharf(skillKit, wharfLayout) : null
  if (lanesLayout && quarter.lanes) {
    quarter.lanes.buildLanes(skillKit, lanesLayout, {
      slots: skillSlots,
      groundAt,
      roadHeight: (index) => roadHeights?.[index] ?? 0,
    })
  }
  if (skillArt && skillStyle) skillArt.walls.buildSkillWalls(skillKit, skillStyle, skillRuns, skillSlots)
  const skillCues = skillArt
    ? skillArt.cues.buildSkillCues(skillKit, {
        guide: trackGuide(track.id) ?? null,
        runs: skillRuns,
        slots: skillSlots,
        roadHeight: (index) => roadHeights?.[index] ?? 0,
      })
    : null
  // 2026-11-22: the controls panel's switch hides the marks, also in a race already running
  skillCues?.setVisible(loadTrackCuesOn())
  const stopCues = skillCues ? onTrackCuesChange((on) => skillCues.setVisible(on)) : null
  // ... and the high platforms' (2026-11-23)
  ledgeArt?.setVisible(loadTrackCuesOn())
  const stopLedgeCues = ledgeArt ? onTrackCuesChange((on) => ledgeArt.setVisible(on)) : null

  yield
  // ── Guanyin Hill Road's landmarks (2026-11-22, guanyinArt.ts): the ridge, the pavilion, the
  // temple, the river and its ferry pier ──
  const guanyinScenery =
    guanyinPlan && quarter.guanyin
      ? quarter.guanyin.buildGuanyin(
          { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place },
          guanyinPlan,
          groundAt,
          level.water ?? 0,
        )
      : null

  yield
  // ── The four technical tracks: each one's own landmark (2026-11-18) ──
  const localScenery =
    local && quarter.local
    ? quarter.local.art.buildLocal(
        { track, level, group, textures, keep, own, ownTexture, standard, shadowed, place },
        local,
        groundAt,
      )
    : null

  yield
  // ── Moving obstacles (2026-11-22, obstacleArt.ts): booms and sliding containers, by the race clock ──
  const obstacleArt = parts.obstacles?.buildObstacleArt(track, { group, shadows: level.shadows, keep, own, ownTexture })
  obstacleArt?.clock(0)

  for (const instances of group.children) {
    if (instances instanceof InstancedMesh) {
      instances.instanceMatrix.setUsage(DynamicDrawUsage)
      instances.instanceMatrix.needsUpdate = true
      // A moving obstacle's (obstacleArt.ts, 2026-12-03): the sphere of its whole reach, kept
      const fixed = instances.userData.fixedSphere as Sphere | undefined
      if (fixed) instances.boundingSphere = fixed.clone()
      else instances.computeBoundingSphere()
      // 2026-11-30 (docs/KART-PERF.md §17): none to draw at this density (a grandstand that found no
      // room): three.js would still set up its shader and draw zero of it every frame
      if (instances.count === 0) instances.visible = false
    }
  }
  // 2026-11-30 (§17): into the shadow map, the instanced casters with a depth material of their own,
  // the same as three.js's: its one shared depth material, drawn instanced and not by turns, changed
  // its shader back and forth every frame (looked up afresh each time)
  if (level.shadows) {
    // 2026-12-11 (docs/KART-PERF.md §41): and one for each kind of them. three.js looks the shader up again
    // only where the instances' colours come or go, but picks it by the material's texture and sides too: with
    // one material for all, which shaders were built hung on the order they were drawn in, and on the campus
    // one of them was first needed eight seconds into the race
    const depths = new Map<string, MeshDepthMaterial>()
    group.traverse((object) => {
      if (!(object instanceof InstancedMesh) || !object.castShadow) return
      const faces = [object.material].flat() as (Material & { map?: unknown })[]
      const kind = [object.instanceColor !== null, ...faces.map((one) => `${!!one.map}/${one.side}`)].join()
      const depth = depths.get(kind) ?? own(new MeshDepthMaterial())
      depths.set(kind, depth)
      object.customDepthMaterial = depth
    })
  }

  // 2026-12-28 (docs/KART-PERF.md §75): what never moves keeps its matrix from now on (still.ts)
  freezeStill(group)

  return {
    group,
    update(seconds) {
      riverWater?.update(seconds)
      harbourScenery?.update(seconds)
      festival.update(seconds)
      tamkangScenery?.update(seconds)
      oldStreetScenery?.update(seconds)
      localScenery?.update(seconds)
      guanyinScenery?.update(seconds)
      worksScenery?.update(seconds)
      wharfScenery?.update(seconds)
      skillCues?.update(seconds)
      ledgeArt?.update(seconds)
    },
    clock(tick) {
      obstacleArt?.clock(tick)
    },
    dispose() {
      stopCues?.()
      stopLedgeCues?.()
      for (const geometry of geometries) geometry.dispose()
      for (const material of materials) material.dispose()
      for (const texture of extraTextures) texture.dispose()
      textures.dispose()
    },
  }
}
