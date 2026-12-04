// e8-t02b: the car against walls. Pure, like physics.ts: it runs after stepKart in the same fixed
// 1/60 s step, so walls are as frame-rate independent as the rest of the physics.
//
// A wall is a line segment seen from above, with no thickness and no side: the car is a circle of
// KART_RADIUS that may not come closer to it than that. Segments are the simplest thing a track JSON
// (e8-t04, J4) can list; a track's walls turn into these.
import { KART_RADIUS } from './kartRadius.ts'
import { MODEL_CLASSIC, STEP_SECONDS, type KartState, type KartTuning } from './physics.ts'

export interface Wall {
  readonly ax: number
  readonly az: number
  readonly bx: number
  readonly bz: number
  /**
   * The height of its top, metres (2026-11-19): a car in the air (terrain.ts) at least this high
   * flies over it. Left out: nothing flies over it
   */
  readonly top?: number
  /**
   * The height of its foot, metres (2026-11-22, levels.ts): a wall standing only as high as its own
   * road at a crossing. A car whose roof is under it passes beneath, and one at or over its `top`
   * passes above, on the ground or in the air. Left out: it reaches down to the ground everywhere
   */
  readonly base?: number
}

/** A kart's height from the road to its roof, metres: a wall with a `base` over that passes over it */
export const KART_BODY_HEIGHT = 1.5

export { KART_RADIUS }

/**
 * The car moves at most this far between two checks for walls. Under half the radius, the centre can
 * never reach a wall's line between two checks, so it is always pushed back out on the side it came
 * from: no speed, however high, takes the car through a wall.
 */
const MAX_TRAVEL = KART_RADIUS / 2

/** Even a car tuned absurdly fast gets checked often enough (99 m/s at most, beyond any preset) */
const MAX_CHECKS = 200

/** Two passes, so that a car pushed out of one wall into another (in a corner) comes out of both */
const PASSES = 2

/**
 * The wall slide (2026-11-22, docs/KART-FEEL.md §22; the classic feel only): a car that meets a wall
 * at a shallow angle slides along it instead of crashing into it. Up to `slideAngle` between the way
 * it goes and the wall, what the hit takes from the speed along the wall (`wallImpactLoss` times how
 * head-on it was) and how hard it counts as a crash (`hitSpeed`, which breaks the combo past
 * `wallBreakSpeed`) fade with the square of the angle's share of `slideAngle`: a car laid along the
 * wall, its nose a few degrees in, keeps nearly all its speed and its combo. Steeper than that it is
 * a hit as before. Touching the wall still costs `wallScrapeDrag` a second (times `scrapeShare`
 * while it only slides) and still spoils a drift's exit bonus (course.ts): hugging a wall is a way
 * round a corner that can save distance, not a free one. The arcade (old) preset is unchanged
 */
export const WALL_SLIDE = {
  /** The steepest a slide is, radians, unless the tuning says (`wallSlideAngle`) */
  slideAngle: (12 * Math.PI) / 180,
  /** The share of `wallScrapeDrag` a step that only slid along the wall pays */
  scrapeShare: 0.6,
} as const

/**
 * How much of a hit's cost a contact `headOn` (the cosine between the velocity and the wall's
 * normal, so the sine of the angle to the wall) pays: 1 for a hit, less for a slide, 0 grazing
 */
export function slideShare(headOn: number, slideAngle: number = WALL_SLIDE.slideAngle): number {
  if (!(slideAngle > 0)) return 1
  const share = headOn / Math.sin(slideAngle)
  return share >= 1 ? 1 : share * share
}

export interface WallResult {
  readonly state: KartState
  /**
   * How hard the worst hit of the step was, from 0 (no hit, or sliding along) to 1 (head on): the
   * cosine between the velocity and the wall's normal, so the HUD and the sound can scale with it.
   */
  readonly impact: number
  /** How fast the car was going into the wall at that hit, in m/s: how big a crash it was */
  readonly hitSpeed: number
  /** Whether the car touched a wall at all in this step */
  readonly touching: boolean
  /**
   * The classic feel (2026-11-22): every contact of this step was a slide along the wall (WALL_SLIDE),
   * none a hit. Left out otherwise
   */
  readonly sliding?: boolean
}

/**
 * 2026-11-20 (docs/KART-PERF.md): each wall's box (min x, min z, max x, max z), worked out once per
 * list of walls. A car further than its radius (and a millimetre more, for rounding) outside a
 * wall's box is further than its radius from the wall, so that wall is passed over without working
 * out its nearest point: exactly as before, with the same walls pushing in the same order, only
 * without the arithmetic for the walls far away (most of a track's, every step, for every kart)
 */
const boxesOf = new WeakMap<readonly Wall[], Float64Array>()
const BOX_SLACK = 1e-3

function wallBoxes(walls: readonly Wall[]): Float64Array {
  let boxes = boxesOf.get(walls)
  if (boxes && boxes.length === walls.length * 4) return boxes
  boxes = new Float64Array(walls.length * 4)
  walls.forEach((wall, index) => {
    boxes![index * 4] = Math.min(wall.ax, wall.bx)
    boxes![index * 4 + 1] = Math.min(wall.az, wall.bz)
    boxes![index * 4 + 2] = Math.max(wall.ax, wall.bx)
    boxes![index * 4 + 3] = Math.max(wall.az, wall.bz)
  })
  boxesOf.set(walls, boxes)
  return boxes
}

/**
 * The walls near each place (2026-12-03, docs/KART-PERF.md §25): a track with branches and platforms
 * has a thousand wall segments or more, and every kart tested each one's box twice a check. Each
 * WALL_CELL-metre cell lists, in order, the walls whose box comes within WALL_GRID_PAD of it; a pass
 * looks up the cell where the car is as it starts and tests those walls in the same order. A push
 * moves the car by less than its radius, so it stays near where the pass began; should it ever drift
 * WALL_GRID_DRIFT from there, the pass goes on with every wall after the last one tested, as before.
 * A wall left out is farther than WALL_GRID_PAD - WALL_GRID_DRIFT, beyond any reach: the walls that
 * touch, their order, and so every sum, are the full loop's
 */
interface WallGrid {
  readonly size: number
  readonly minX: number
  readonly minZ: number
  readonly cols: number
  readonly rows: number
  readonly cells: readonly Int32Array[]
}
const WALL_CELL = 24
const WALL_GRID_PAD = 10
const WALL_GRID_DRIFT = 6
/** Fewer walls than this: the plain loop is as quick */
const WALL_GRID_MIN = 64
const NO_WALLS = new Int32Array(0)
const gridsOf = new WeakMap<readonly Wall[], WallGrid | null>()

function wallGrid(walls: readonly Wall[], boxes: Float64Array): WallGrid | null {
  const known = gridsOf.get(walls)
  if (known === null || (known && known.size === walls.length)) return known
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (let index = 0; index < walls.length; index++) {
    minX = Math.min(minX, boxes[index * 4]!)
    minZ = Math.min(minZ, boxes[index * 4 + 1]!)
    maxX = Math.max(maxX, boxes[index * 4 + 2]!)
    maxZ = Math.max(maxZ, boxes[index * 4 + 3]!)
  }
  minX -= WALL_GRID_PAD
  minZ -= WALL_GRID_PAD
  const cols = Math.ceil((maxX + WALL_GRID_PAD - minX) / WALL_CELL)
  const rows = Math.ceil((maxZ + WALL_GRID_PAD - minZ) / WALL_CELL)
  if (walls.length < WALL_GRID_MIN || !Number.isFinite(minX) || cols * rows > 1e6) {
    gridsOf.set(walls, null)
    return null
  }
  const lists: number[][] = Array.from({ length: cols * rows }, () => [])
  for (let index = 0; index < walls.length; index++) {
    const fromCol = Math.max(0, Math.floor((boxes[index * 4]! - WALL_GRID_PAD - minX) / WALL_CELL))
    const fromRow = Math.max(0, Math.floor((boxes[index * 4 + 1]! - WALL_GRID_PAD - minZ) / WALL_CELL))
    const toCol = Math.min(cols - 1, Math.floor((boxes[index * 4 + 2]! + WALL_GRID_PAD - minX) / WALL_CELL))
    const toRow = Math.min(rows - 1, Math.floor((boxes[index * 4 + 3]! + WALL_GRID_PAD - minZ) / WALL_CELL))
    for (let row = fromRow; row <= toRow; row++) {
      for (let col = fromCol; col <= toCol; col++) lists[row * cols + col]!.push(index)
    }
  }
  const grid: WallGrid = { size: walls.length, minX, minZ, cols, rows, cells: lists.map((list) => Int32Array.from(list)) }
  gridsOf.set(walls, grid)
  return grid
}

/** The point of the segment nearest to (x, z) */
function nearest(wall: Wall, x: number, z: number): { x: number; z: number } {
  const dx = wall.bx - wall.ax
  const dz = wall.bz - wall.az
  const lengthSquared = dx * dx + dz * dz
  const along =
    lengthSquared === 0
      ? 0
      : Math.min(1, Math.max(0, ((x - wall.ax) * dx + (z - wall.az) * dz) / lengthSquared))
  return { x: wall.ax + dx * along, z: wall.az + dz * along }
}

/** How far (x, z) is from the nearest wall: the course uses it to tell a safe place */
export function wallClearance(walls: readonly Wall[], x: number, z: number): number {
  let clearance = Infinity
  for (const wall of walls) {
    const point = nearest(wall, x, z)
    clearance = Math.min(clearance, Math.hypot(x - point.x, z - point.z))
  }
  return clearance
}

/**
 * Moves the car from `before` to where stepKart put it (`after`) without going into any wall. On a
 * hit the speed into the wall is taken away (and `wallBounce` of it sent back out), the speed along
 * the wall stays but loses `wallImpactLoss` of itself times how head-on the hit was, and touching a
 * wall costs `wallScrapeDrag` per second. The heading is left alone: steering away is the driver's.
 */
export function collideWalls(
  before: KartState,
  after: KartState,
  walls: readonly Wall[],
  tuning: KartTuning,
): WallResult {
  if (walls.length === 0) return { state: after, impact: 0, hitSpeed: 0, touching: false }
  // A bike's circle is smaller (karts.ts); never bigger than a kart's, which MAX_TRAVEL is for
  const radius = Math.min(KART_RADIUS, tuning.bodyRadius ?? KART_RADIUS)
  const dt = STEP_SECONDS
  const travel = Math.hypot(after.x - before.x, after.z - before.z)
  const checks = Math.min(MAX_CHECKS, Math.max(1, Math.ceil(travel / MAX_TRAVEL)))

  // A car in the air is over every wall whose top it has cleared
  const height = (after.air ?? 0) > 0 ? (after.y ?? 0) : -Infinity
  // At a crossing (2026-11-22): a wall with a foot stands only round its own road, whether the car
  // is on the ground or in the air
  const level = after.y ?? 0

  const boxes = wallBoxes(walls)
  const grid = wallGrid(walls, boxes)
  let x = before.x
  let z = before.z
  let vx = after.vx
  let vz = after.vz
  let hit = false
  let touching = false
  let impact = 0
  let hitSpeed = 0
  // The wall slide is the classic feel's; the arcade (old) preset takes every contact as a hit
  const slides = tuning.model === MODEL_CLASSIC
  const slideAngle = tuning.wallSlideAngle ?? WALL_SLIDE.slideAngle
  let hardest = 0

  /** One wall against the car where it is now: pushed out, the velocity turned (the loop's body) */
  const testWall = (index: number): void => {
    const wall = walls[index]!
    if (wall.top !== undefined && height >= wall.top) return
    if (
      wall.base !== undefined &&
      (level + KART_BODY_HEIGHT <= wall.base || level >= (wall.top ?? Infinity))
    )
      return
    const reach = radius + BOX_SLACK
    if (
      x < boxes[index * 4]! - reach ||
      z < boxes[index * 4 + 1]! - reach ||
      x > boxes[index * 4 + 2]! + reach ||
      z > boxes[index * 4 + 3]! + reach
    )
      return
    const point = nearest(wall, x, z)
    const awayX = x - point.x
    const awayZ = z - point.z
    const distance = Math.hypot(awayX, awayZ)
    if (distance >= radius) return
    // A centre exactly on the line cannot happen (see MAX_TRAVEL); push it any way at all
    const nx = distance > 0 ? awayX / distance : 1
    const nz = distance > 0 ? awayZ / distance : 0
    x = point.x + nx * radius
    z = point.z + nz * radius
    hit = true
    touching = true

    const into = vx * nx + vz * nz
    if (into >= 0) return
    const speed = Math.hypot(vx, vz)
    const headOn = -into / speed
    const share = slides ? slideShare(headOn, slideAngle) : 1
    hardest = Math.max(hardest, share)
    impact = Math.max(impact, headOn)
    hitSpeed = Math.max(hitSpeed, -into * share)
    // Along the wall, minus a share for how head-on it was; out of the wall, a small bounce
    const alongX = vx - into * nx
    const alongZ = vz - into * nz
    const kept = 1 - tuning.wallImpactLoss * headOn * share
    vx = alongX * kept - into * tuning.wallBounce * nx
    vz = alongZ * kept - into * tuning.wallBounce * nz
  }

  for (let check = 1; check <= checks; check++) {
    if (!hit) {
      // Until a hit the car follows stepKart's own path, and lands exactly where it said
      x = check === checks ? after.x : before.x + ((after.x - before.x) * check) / checks
      z = check === checks ? after.z : before.z + ((after.z - before.z) * check) / checks
    } else {
      // After one, the rest of the step follows the new velocity
      x += (vx * dt) / checks
      z += (vz * dt) / checks
    }
    for (let pass = 0; pass < PASSES; pass++) {
      if (!grid) {
        for (let index = 0; index < walls.length; index++) testWall(index)
        continue
      }
      // The walls near where the pass begins (wallGrid); none near outside the grid
      const startX = x
      const startZ = z
      const col = Math.floor((x - grid.minX) / WALL_CELL)
      const row = Math.floor((z - grid.minZ) / WALL_CELL)
      const near =
        col >= 0 && row >= 0 && col < grid.cols && row < grid.rows ? grid.cells[row * grid.cols + col]! : NO_WALLS
      let last = -1
      let drifted = false
      for (let k = 0; k < near.length; k++) {
        if (Math.abs(x - startX) > WALL_GRID_DRIFT || Math.abs(z - startZ) > WALL_GRID_DRIFT) {
          drifted = true
          break
        }
        last = near[k]!
        testWall(last)
      }
      if (drifted) for (let index = last + 1; index < walls.length; index++) testWall(index)
    }
  }

  if (!touching) return { state: after, impact: 0, hitSpeed: 0, touching: false }

  const sliding = slides && slideAngle > 0 && hardest < 1
  const speed = Math.hypot(vx, vz)
  if (speed > 0) {
    const drag = tuning.wallScrapeDrag * (sliding ? WALL_SLIDE.scrapeShare : 1)
    const scraped = Math.max(0, speed - drag * dt) / speed
    vx *= scraped
    vz *= scraped
  }
  return {
    state: { ...after, x, z, vx, vz },
    impact,
    hitSpeed,
    touching,
    ...(sliding ? { sliding } : {}),
  }
}
