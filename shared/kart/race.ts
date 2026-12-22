// e9-t02, e9-t07, e9-t09: what a race of several karts needs on top of the time trial. The grid
// for up to eight, how far round each kart is (for the places), the server's judgement of each frame
// (plausible or not, which gates it crossed, whether a lap ended) and the push two karts give each
// other. Pure: the Worker and the browser run the same code (docs/KART-NETCODE.md).
import { trackLines } from './branches.ts'
import { linesOf, passGates, respawnNear, type Spot } from './course.ts'
import { throughObstacle } from './obstacles.ts'
import { applyKart, KART_IDS, type KartId } from './karts.ts'
import { ARCADE_TUNING, KART_TUNING, type KartState } from './physics.ts'
import { TEAM_BOOST } from './teamBoost.ts'
import { courseOf, type Track } from './track.ts'
import { KART_BODY_HEIGHT, KART_RADIUS } from './walls.ts'
import type { KartFrame } from './net.ts'
import type { Warp } from './items.ts'

export const MAX_RACERS = 8

// ── The grid ─────────────────────────────────────────────────────────────────────────────────

/**
 * Where seat `slot` starts: the track's own grid, and past its end the same pattern carried on
 * backwards (each place as far behind the one two before it as that one was behind its own), so
 * that a track drawn for six still seats eight
 */
export function gridSpot(track: Pick<Track, 'grid'>, slot: number): Spot {
  const grid = [...track.grid]
  while (grid.length <= slot) {
    const n = grid.length
    const two = grid[n - 2]
    const four = grid[n - 4]
    if (!two) {
      const last = grid[n - 1]!
      // One place only: the next straight behind it
      grid.push({
        x: last.x - Math.sin(last.heading) * 7,
        z: last.z + Math.cos(last.heading) * 7,
        heading: last.heading,
      })
      continue
    }
    const dx = four ? two.x - four.x : -Math.sin(two.heading) * 7
    const dz = four ? two.z - four.z : Math.cos(two.heading) * 7
    grid.push({ x: two.x + dx, z: two.z + dz, heading: two.heading })
  }
  return grid[slot]!
}

// ── How far round ────────────────────────────────────────────────────────────────────────────

/** Gates passed in order since the start, from course.ts's count of finish line crossings and the next gate */
export function gatesPassed(crossings: number, nextGate: number, gateCount: number): number {
  if (crossings <= 0) return 0
  return (crossings - 1) * gateCount + (nextGate === 0 ? gateCount : nextGate)
}

/** Laps finished: the first crossing only starts lap 1 (the grid is behind the line) */
export const lapsDone = (crossings: number): number => Math.max(0, crossings - 1)

/**
 * A number that grows as a kart goes round: whole gates passed, then a fraction for how close it is
 * to the next one. Sorting by it, biggest first, gives the places of those still racing
 */
export function raceProgress(
  track: Pick<Track, 'gates'> & Pick<Partial<Track>, 'respawns' | 'forks'>,
  crossings: number,
  nextGate: number,
  x: number,
  z: number,
): number {
  const count = track.gates.length
  const passed = gatesPassed(crossings, nextGate, count)
  const lines = trackLines(track)
  if (!lines) {
    // 2026-11-30 (docs/KART-PERF.md §19): asked for every kart every frame; the same sums as below
    // (`share` of the two gates' middles) with nothing made on the way
    const a = track.gates[(nextGate - 1 + count) % count]!
    const b = track.gates[nextGate % count]!
    return passed + shareBetween((a.ax + a.bx) / 2, (a.az + a.bz) / 2, (b.ax + b.bx) / 2, (b.az + b.bz) / 2, x, z)
  }
  const mid = (gate: Track['gates'][number]) => ({
    x: (gate.ax + gate.bx) / 2,
    z: (gate.az + gate.bz) / 2,
  })
  const share = (a: { x: number; z: number }, b: { x: number; z: number }) => {
    const span = Math.max(1, Math.hypot(b.x - a.x, b.z - a.z))
    const left = Math.hypot(b.x - x, b.z - z)
    return Math.max(0, Math.min(0.999, 1 - left / span))
  }
  // On a track with branches (2026-11-20): the furthest the kart has come from any line of the
  // gate behind towards any line of the next (it is on the road it has come furthest along), so
  // that the share does not jump back where the roads part and meet
  const behind = lines[(nextGate - 1 + count) % count]!.map((line) => mid(line.gate))
  const ahead = lines[nextGate % count]!.map((line) => mid(line.gate))
  return passed + Math.max(...behind.flatMap((a) => ahead.map((b) => share(a, b))))
}

/** `raceProgress`'s share of the way from a gate's middle (ax, az) to the next's (bx, bz) */
function shareBetween(ax: number, az: number, bx: number, bz: number, x: number, z: number): number {
  const span = Math.max(1, Math.hypot(bx - ax, bz - az))
  const left = Math.hypot(bx - x, bz - z)
  return Math.max(0, Math.min(0.999, 1 - left / span))
}

// ── Judging frames on the server ─────────────────────────────────────────────────────────────

/**
 * The fastest this kart can go, with every boost stacked, times 1.5: anything faster is a bug (or a
 * cheat, which is not what this is for). Read from the physics with the kart's own numbers
 * (karts.ts), so that a faster kart or a faster tuning moves it too (e10-t05a)
 */
export function speedCapFor(kart: KartId): number {
  // 2026-11-30 (docs/KART-PERF.md §19): the same every time for a kart, and asked of every frame a
  // room takes in: worked out once (two whole tunings each time it was worked out)
  let cap = speedCaps.get(kart)
  if (cap === undefined) speedCaps.set(kart, (cap = workSpeedCap(kart)))
  return cap
}

const speedCaps = new Map<KartId, number>()

function workSpeedCap(kart: KartId): number {
  // Either feel (2026-11-17): the classic is the default, and the arcade (old) preset can still be
  // chosen on the tuning panel, which a race room drives with
  return Math.max(
    ...[KART_TUNING, ARCADE_TUNING].map((base) => {
      const tuning = applyKart(base, kart)
      const dash =
        tuning.miniTopSpeedFactor + tuning.chainSpeedStep * Math.max(0, tuning.chainSpeedLinks)
      const most = Math.max(
        tuning.boostTopSpeedFactor,
        tuning.boostStackFactor,
        dash,
        // A team race's team boost (teamBoost.ts)
        TEAM_BOOST.topSpeedFactor,
      )
      return tuning.topSpeed * most * 1.5
    }),
  )
}
/** The cap for the fastest kart: what a frame is held to when its kart is not known */
export const SPEED_CAP = Math.max(...KART_IDS.map(speedCapFor))
/** A tick may run this far ahead of the server's clock since GO, in seconds (clocks are never exact) */
export const TICK_LEAD_SECONDS = 1
/** Slack on top of the furthest a kart can go between two frames, metres */
export const JUMP_SLACK = 12
/** A reset lands this close to a respawn point or a grid place, metres */
export const RESET_REACH = 30
/** After frames have been refused this long in a row, the next is taken as where the kart is now */
export const RESYNC_AFTER_MS = 1000
/** A kart catching up on a gate the server missed must be this close past it, metres */
export const CATCH_UP_REACH = 60
/**
 * 2026-12-22: a kart's own count is not believed from a spot more than this far short of the gate's
 * line (still to cross it), across the gate's width, metres. Only rounding: a kart counts a gate on
 * the frame it is over the line
 */
export const LINE_SLACK = 3
/** At most this many gates are counted from one frame to the next */
const MAX_GATES_PER_FRAME = 3

/** What the server remembers of one kart between frames (in memory only) */
export interface Tracked {
  readonly last: KartFrame | null
  /** Server time of the last frame taken */
  readonly lastAt: number
  /** Server time since when frames have been refused, or null */
  readonly refusedSince: number | null
  readonly nextGate: number
  readonly crossings: number
  readonly safe: Spot
  /**
   * e9-t06a: where a swap has sent this kart and has not yet seen it arrive. Its next reset frame
   * there is taken, and the swap's count of gates with it
   */
  readonly warp?: Warp | null
  /**
   * 2026-12-23: not yet in step with the kart's own count since this was started (the race's start,
   * or the room's memory lost mid-race: a restart of the room's server). Until then the kart's count
   * is taken from any frame (not only the first) that is near the gate it says it last passed, within
   * the laps the game has counted, or one more just over the line
   */
  readonly catchUp?: boolean
}

export const startTracking = (track: Track, slot: number): Tracked => ({
  last: null,
  lastAt: 0,
  refusedSince: null,
  nextGate: 0,
  crossings: 0,
  safe: gridSpot(track, slot),
  catchUp: true,
})

export type Verdict =
  /** Not believable: dropped, not passed on */
  | { readonly kind: 'refused'; readonly why: RefusedWhy; readonly tracked: Tracked }
  /**
   * Taken: `lapAt` is set when this frame finished a lap, with the race time (ms) it did so.
   * `missedLaps` (2026-12-22): after a restart, laps the kart finished before that one while the room
   * was not hearing it, with the race times they are counted at, in order, before `lapAt`
   */
  | {
      readonly kind: 'taken'
      readonly tracked: Tracked
      readonly lapAt: number | null
      readonly missedLaps?: readonly number[]
    }

/** `obstacle` (2026-11-22): through a boom that was down, or into a sliding box (obstacles.ts) */
export type RefusedWhy = 'speed' | 'tick' | 'jump' | 'reset' | 'old' | 'far' | 'obstacle'

export interface JudgeContext {
  readonly track: Track
  readonly slot: number
  /** Server time now, and of GO (null before the start is set) */
  readonly now: number
  readonly goAt: number | null
  /** Laps the game has already counted for this kart */
  readonly laps: number
  /** The kart's own speed cap (speedCapFor); SPEED_CAP, the fastest kart's, when left out */
  readonly speedCap?: number
  /**
   * 2026-12-23: the room's memory of the race was lost after GO (its server restarted): a kart that
   * went over the line meanwhile may say so once (`Tracked.catchUp`)
   */
  readonly restored?: boolean
  /** 2026-12-22: the race time (ms) of the last lap the game has counted (0 or left out: none) */
  readonly lastLapAt?: number
}

const near = (spots: readonly Spot[], x: number, z: number, reach: number) =>
  spots.some((spot) => Math.hypot(spot.x - x, spot.z - z) <= reach)

/** Each track's gates, as the distance from the first grid place to each gate's middle in turn */
const gateChains = new WeakMap<Track, { toLine: number[]; lap: number }>()

function chainOf(track: Track): { toLine: number[]; lap: number } {
  let chain = gateChains.get(track)
  if (chain) return chain
  const gates = courseOf(track).checkpoints!.gates
  const middle = (gate: Track['gates'][number]) => ({ x: (gate.ax + gate.bx) / 2, z: (gate.az + gate.bz) / 2 })
  const toLine = [0]
  for (let i = 1; i < gates.length; i++) {
    const a = middle(gates[i - 1]!)
    const b = middle(gates[i]!)
    toLine.push(toLine[i - 1]! + Math.hypot(b.x - a.x, b.z - a.z))
  }
  const end = middle(gates[gates.length - 1]!)
  const start = middle(gates[0]!)
  chain = { toLine, lap: toLine.at(-1)! + Math.hypot(start.x - end.x, start.z - end.z) }
  gateChains.set(track, chain)
  return chain
}

/**
 * 2026-12-22: no lap of `track` is quicker than this, ms: round the gates' middles (shorter than any
 * road) at `cap` (the kart's speed cap, every boost at once and half again)
 */
const fastestLapMs = (track: Track, cap: number): number => (chainOf(track).lap / cap) * 1000

/**
 * 2026-12-22: how far a kart on grid place `slot` drives, at the least, to have passed `passed`
 * gates (gatesPassed's count; the line is the first): straight from middle to middle, which no road
 * is shorter than
 */
function gateDistance(track: Track, slot: number, passed: number): number {
  const chain = chainOf(track)
  const gates = courseOf(track).checkpoints!.gates
  const grid = gridSpot(track, slot)
  const line = { x: (gates[0]!.ax + gates[0]!.bx) / 2, z: (gates[0]!.az + gates[0]!.bz) / 2 }
  const laps = Math.floor((passed - 1) / gates.length)
  const index = (passed - 1) % gates.length
  // The grid is behind the line; a place far down it can be nearer a gate across the loop, never nearer by road
  return Math.max(0, Math.hypot(line.x - grid.x, line.z - grid.z) - RESET_REACH) + laps * chain.lap + chain.toLine[index]!
}

/**
 * 2026-12-22: whether (x, z) is still short of `gate`'s line, by more than LINE_SLACK, and no further
 * to either side than the gate is wide (a bend leading up to a gate swings a full width out past its
 * end): the way it is driven, the gate is ahead. Further aside (the road back from a hairpin, another
 * road) is never short, so that no honest kart is caught by it
 */
function shortOfLine(gate: Track['gates'][number], x: number, z: number): boolean {
  const dx = gate.bx - gate.ax
  const dz = gate.bz - gate.az
  const length = Math.hypot(dx, dz)
  if (length === 0) return false
  const along = ((x - gate.ax) * dx + (z - gate.az) * dz) / (length * length)
  if (along < -1 || along > 2) return false
  // gateCrossing's side: positive before the line, the side a kart crosses from going forwards
  return (dx * (z - gate.az) - dz * (x - gate.ax)) / length > LINE_SLACK
}

/** Where along the step from `a` to `b` the line of the gate was crossed, 0 to 1 */
function crossingShare(
  gate: Track['gates'][number],
  a: { x: number; z: number },
  b: { x: number; z: number },
): number {
  const side = (x: number, z: number) =>
    (gate.bx - gate.ax) * (z - gate.az) - (gate.bz - gate.az) * (x - gate.ax)
  const from = side(a.x, a.z)
  const to = side(b.x, b.z)
  return from === to ? 1 : Math.max(0, Math.min(1, from / (from - to)))
}

/**
 * One frame from a kart, judged: believable or not (speed, a tick ahead of the clock, a jump that
 * is not a reset, a reset that lands nowhere a reset can), and if so, which gates it passed, in
 * order, on its way from the last frame. The server counts gates itself; the kart's own count is
 * only believed one gate ahead of the server's, and only right past that gate (a frame lost on the
 * way can hide a crossing), or to pick up the count after the server forgot it.
 */
export function judgeFrame(tracked: Tracked, frame: KartFrame, context: JudgeContext): Verdict {
  const { track, now, goAt } = context
  const cap = context.speedCap ?? SPEED_CAP
  const refuse = (why: RefusedWhy): Verdict => ({
    kind: 'refused',
    why,
    tracked: { ...tracked, refusedSince: tracked.refusedSince ?? now },
  })
  if (Math.abs(frame.x) > 20_000 || Math.abs(frame.z) > 20_000) return refuse('far')
  if (Math.hypot(frame.vx, frame.vz) > cap) return refuse('speed')
  const elapsed = goAt === null ? 0 : (now - goAt) / 1000
  if (frame.tick / 60 > Math.max(0, elapsed) + TICK_LEAD_SECONDS) return refuse('tick')
  const last = tracked.last
  if (last && frame.tick < last.tick) return refuse('old')
  const resync =
    last === null ||
    (tracked.refusedSince !== null && now - tracked.refusedSince >= RESYNC_AFTER_MS)
  const checkpoints = courseOf(track).checkpoints!
  const warp = tracked.warp ?? null
  // A swap's jump: taken with the swap's gates, nothing counted on the way
  if (warp && frame.reset && Math.hypot(frame.x - warp.x, frame.z - warp.z) <= RESET_REACH) {
    const count = checkpoints.gates.length
    return {
      kind: 'taken',
      lapAt: null,
      tracked: {
        last: frame,
        lastAt: now,
        refusedSince: null,
        nextGate: warp.nextGate,
        crossings: warp.crossings,
        safe: respawnNear(checkpoints, (warp.nextGate - 1 + count) % count, warp.x, warp.z),
        warp: null,
      },
    }
  }
  if (!resync && last) {
    if (frame.reset) {
      const spots = [
        ...checkpoints.respawns,
        ...(checkpoints.lines ?? []).flatMap((lines) => lines.slice(1).map((line) => line.respawn)),
        gridSpot(track, context.slot),
      ]
      if (!near(spots, frame.x, frame.z, RESET_REACH)) return refuse('reset')
    } else {
      const seconds = Math.max((frame.tick - last.tick) / 60, (now - tracked.lastAt) / 1000) + 0.1
      if (Math.hypot(frame.x - last.x, frame.z - last.z) > cap * seconds + JUMP_SLACK) {
        return refuse('jump')
      }
      // Moving obstacles (2026-11-22): a boom down the whole move is a wall, and so is a sliding
      // box, by the race clock the frame itself carries (obstacles.ts)
      const obstacles = courseOf(track).obstacles
      if (obstacles && throughObstacle(obstacles, last, last.tick, frame, frame.tick, frame.airborne)) {
        return refuse('obstacle')
      }
    }
  }

  let progress = { nextGate: tracked.nextGate, crossings: tracked.crossings, safe: tracked.safe }
  let lapAt: number | null = null
  let missedLaps: number[] = []
  const count = checkpoints.gates.length
  const before = lapsDone(progress.crossings)
  // When this step went over the line by the server's own count (race time, ms), for a kart caught
  // up with on the same frame after a restart
  let lineAt: number | null = null
  // Counted along the step from the last frame, only for a move (a reset or a resync is a jump)
  if (last && !resync && !frame.reset) {
    for (let i = 0; i < MAX_GATES_PER_FRAME; i++) {
      const gate = checkpoints.gates[progress.nextGate]!
      const next = passGates(progress, last, frame, checkpoints, gridSpot(track, context.slot))
      if (next.nextGate === progress.nextGate) break
      const crossedAt = () => {
        const share = crossingShare(gate, last, frame)
        return Math.round(((last.tick + share * (frame.tick - last.tick)) / 60) * 1000)
      }
      if (progress.nextGate === 0 && next.crossings > progress.crossings) lineAt = crossedAt()
      if (lapsDone(next.crossings) > lapsDone(progress.crossings)) lapAt = crossedAt()
      const backwards =
        gatesPassed(next.crossings, next.nextGate, count) <
        gatesPassed(progress.crossings, progress.nextGate, count)
      progress = next
      // Backwards over a gate undoes it; nothing further is counted from that step
      if (backwards) {
        lapAt = null
        break
      }
    }
  }
  // The kart's own count, where the server's may have missed a gate or been forgotten
  const claimed = gatesPassed(frame.crossings, frame.nextGate, count)
  const counted = gatesPassed(progress.crossings, progress.nextGate, count)
  // Not in step yet. At the start, the server's own count of a gate puts it in step. After a restart
  // (2026-12-22) it does not: the server counts again from nothing (waiting for the line), so its
  // count stays a guess until it agrees with the kart's, or the kart's is taken near a gate
  const restored = context.restored === true
  let catchUp =
    (tracked.catchUp ?? false) &&
    (restored || (progress.nextGate === tracked.nextGate && progress.crossings === tracked.crossings))
  // Forgotten (the first frame, or not in step since): the laps the game has, or (2026-12-23) one
  // more for a kart that went over the line while the room was down, once the room knows it forgot.
  // 2026-12-22: near whichever gate it says it passed last, not only the line's: it may be well past
  // the line (or gate 1) by the time it is heard again
  const claimedLaps = lapsDone(frame.crossings)
  // 2026-12-22: or more than one, while the room was down long enough (a short track, a long
  // restart): at most one, plus as many as fit at the fastest a lap can go since the game's last lap
  const ahead = claimedLaps - context.laps
  const lastLapAt = context.lastLapAt ?? 0
  const fastest = fastestLapMs(track, cap)
  const raceNow = goAt === null ? 0 : now - goAt
  const oneMore = restored && ahead >= 1 && ahead <= 1 + Math.floor(Math.max(0, raceNow - lastLapAt) / fastest)
  // 2026-12-22: in a race the server did not forget, a count it has not seen is believed only as far
  // as the kart could have driven since GO (its first frames lost on the way, say): not a lap claimed
  // a second after GO from beside the last gate, which is next to the grid
  const sinceGo = goAt === null ? 0 : Math.max(0, (now - goAt) / 1000)
  const reachable =
    restored ||
    claimed === 0 ||
    gateDistance(track, context.slot, claimed) <= RESET_REACH + cap * (sinceGo + TICK_LEAD_SECONDS)
  const forgotten = reachable && (last === null || catchUp) && (claimedLaps === context.laps || oneMore)
  if (frame.nextGate < count && (claimed === counted + 1 || (forgotten && claimed > counted))) {
    const passedAt = (frame.nextGate - 1 + count) % count
    // Any line of that gate: on a track with branches, the branch's stand-in too (2026-11-20)
    // 2026-12-22: and over its line (not up to CATCH_UP_REACH short of it, a lap's worth of seconds)
    const near = linesOf(checkpoints, passedAt).some(
      ({ gate }) =>
        Math.hypot(frame.x - (gate.ax + gate.bx) / 2, frame.z - (gate.az + gate.bz) / 2) <=
          CATCH_UP_REACH && !shortOfLine(gate, frame.x, frame.z),
    )
    // 2026-12-22: laps from before the room heard it again end no sooner than one fastest lap apart
    // from the game's last: what the kart could not have driven is not taken
    const lapTime = passedAt === 0 && lineAt !== null ? lineAt : Math.round((frame.tick / 60) * 1000)
    const inTime = !(forgotten && oneMore) || lapTime >= lastLapAt + ahead * fastest
    if (near && inTime) {
      progress = {
        nextGate: frame.nextGate,
        crossings: frame.crossings,
        safe: respawnNear(checkpoints, passedAt, frame.x, frame.z),
      }
      if (lapsDone(progress.crossings) > before && (!forgotten || oneMore)) {
        // Over the line on this very step: when it did; otherwise only the frame's own time is known
        lapAt = lapTime
        // Laps before that one, missed while the room was down: spread evenly since the game's last
        if (forgotten && oneMore && ahead > 1) {
          missedLaps = Array.from({ length: ahead - 1 }, (_, k) =>
            Math.round(lastLapAt + ((lapTime - lastLapAt) * (k + 1)) / ahead),
          )
        }
      }
      catchUp = false
    }
  }
  // After a restart, also in step once the server has counted its way to the kart's own count
  if (catchUp && restored && progress.nextGate === frame.nextGate && progress.crossings === frame.crossings) {
    catchUp = false
  }
  // Still a guess: no lap from it
  if (catchUp) lapAt = null
  // A lap the game has not counted yet, and only the next one (after the ones missed, if any)
  if (lapAt === null || lapsDone(progress.crossings) !== context.laps + missedLaps.length + 1) {
    lapAt = null
    missedLaps = []
  }
  return {
    kind: 'taken',
    lapAt,
    ...(missedLaps.length > 0 ? { missedLaps } : {}),
    tracked: {
      last: frame,
      lastAt: now,
      refusedSince: null,
      nextGate: progress.nextGate,
      crossings: progress.crossings,
      safe: progress.safe,
      warp,
      ...(catchUp ? { catchUp: true } : {}),
    },
  }
}

// ── Karts bumping into each other ────────────────────────────────────────────────────────────

/** How much of the speed into the other kart is kept, bounced back (0 stops dead, 1 bounces fully) */
export const BUMP_BOUNCE = 0.3
/** A bump always pushes at least this hard apart, m/s, so that two karts touching come apart */
export const BUMP_MIN_PUSH = 2

/**
 * e9-t09: this kart, pushed out of any other it overlaps. Each browser does it for its own kart
 * against where it draws the others; nothing about it is sent, so two screens can disagree a little
 * about a bump, which a race between friends can live with. The other kart is taken to be standing
 * still (its own browser pushes it the other way). e10-t05a: each kart has a mass (karts.ts's
 * `kartMass`, 1 when not given); the lighter of two takes the larger share of the push, equal karts
 * half each. 2026-11-19: and a circle of its own (`kartRadius`): two bikes pass closer than two karts.
 */
export function bumpKart(
  kart: KartState,
  others: readonly {
    readonly x: number
    readonly z: number
    readonly vx: number
    readonly vz: number
    readonly mass?: number
    /** The other's circle, metres (karts.ts's `kartRadius`): a kart's when not given */
    readonly radius?: number
    /**
     * Its height (2026-11-22): on a track with terrain, a kart more than a body's height above or
     * below this one (on the viaduct over it, in the air) passes by. Left out: no height to go by
     */
    readonly y?: number
  }[],
  mass = 1,
  /** This kart's own circle */
  radius = KART_RADIUS,
): { kart: KartState; hit: number } {
  let { x, z, vx, vz } = kart
  let hit = 0
  for (const other of others) {
    if (
      kart.y !== undefined &&
      other.y !== undefined &&
      Math.abs(kart.y - other.y) > KART_BODY_HEIGHT
    )
      continue
    const reach = radius + (other.radius ?? KART_RADIUS)
    const dx = x - other.x
    const dz = z - other.z
    const distance = Math.hypot(dx, dz)
    if (distance >= reach) continue
    // Exactly on top of each other: apart sideways
    const nx = distance > 1e-6 ? dx / distance : Math.cos(kart.heading)
    const nz = distance > 1e-6 ? dz / distance : Math.sin(kart.heading)
    // Out of the overlap, this kart's share: the other browser moves its kart the rest
    const share = (other.mass ?? 1) / ((other.mass ?? 1) + mass)
    const overlap = reach - distance
    x += nx * overlap * share
    z += nz * overlap * share
    // The closing speed along the line between the two
    const closing = (vx - other.vx) * nx + (vz - other.vz) * nz
    if (closing < 0) {
      const change = -closing * (1 + BUMP_BOUNCE) * share + BUMP_MIN_PUSH
      vx += nx * change
      vz += nz * change
      hit = Math.max(hit, -closing)
    }
  }
  if (hit === 0 && x === kart.x && z === kart.z) return { kart, hit }
  return { kart: { ...kart, x, z, vx, vz }, hit }
}
