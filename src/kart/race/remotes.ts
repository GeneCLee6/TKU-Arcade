// e9-t03: the other karts, drawn from their frames (docs/KART-NETCODE.md). Each kart's frames carry
// its own race tick; they arrive about every 50 ms, unevenly. Each is drawn a little behind its
// newest frame's place on this browser's clock, between the two frames around that moment, so that
// the uneven arrivals do not show; when frames stop coming it goes on along its last speed for up to
// EXTRAPOLATE_MAX and then waits there, marked stale. A reset is a jump: never drawn in between.
//
// Which moment of a kart's own clock is "now" on ours is learnt per kart from the arrivals (the
// smallest gap seen between the two clocks, which jitter only ever makes bigger), so a kart whose
// tab ran slow, or a clock sync that is a little off, does not leave it extrapolating for ever.
//
// 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): how far behind is learnt too, and changes
// gently. Until then every kart was drawn a fixed 100 ms behind the quickest gap, which was taken at
// once when a quicker frame came (the kart jumped ahead) and dropped every three seconds for whatever
// gap the next frame had (the kart jumped back): a kart moved a metre or so in one frame about once
// a second. Now the gap is the smallest of the last WINDOW seconds, the time held back is the frame
// spacing plus how late most frames came in that window (LATE_SHARE of them), and the moment drawn
// eases toward that at a few per cent of the clock's speed, so neither change shows. A kart drawn
// past its newest frame and then put back on its path (the frames came after all) has the error
// eased out over about a tenth of a second instead of shown in one frame.
import { SEND_EVERY_STEPS, type KartFrame } from '../../../shared/kart/net.ts'
import { JUMP_M, jankItemNear, jankKeep, jankNet, type JankNet } from '../jank.ts'

/** How far behind its newest frame a kart is drawn at first, seconds (then learnt) */
export const INTERP_DELAY = 0.1
/** The frames' spacing, seconds */
const SPACING = SEND_EVERY_STEPS / 60
/** Room left over the spacing and the lateness, seconds */
const MARGIN = 0.01
/** The least and the most a kart is held back by, seconds */
export const MIN_DELAY = SPACING + MARGIN
export const MAX_DELAY = 0.2
/** How far past its newest frame a kart is carried on along its speed, seconds */
export const EXTRAPOLATE_MAX = 0.2
/** After that, how long it takes to slow to a stop, seconds */
export const COAST_SECONDS = 0.15
/** Frames kept per kart */
const KEEP = 24
/** The clock gap and the lateness are learnt from the arrivals of this many seconds */
const WINDOW = 3
/** Arrivals kept for that (20 a second) */
const GAPS = 64
/** The share of the window's frames that are to come in time */
const LATE_SHARE = 0.75
/** Arrivals before the learnt hold-back is trusted more than the first one */
const FIRST_ARRIVALS = 4
/**
 * How fast the moment drawn eases to a new hold-back, seconds a second: back (the kart slows down
 * for a moment by up to this share) and forward (speeds up by up to this share)
 */
const EASE_BACK = 0.15
const EASE_ON = 0.05
/** A hold-back this far off is taken at once (another network, a tab that slept), seconds */
const SNAP_HOLD = 0.5
/** A kart put back on its path is eased there over about this, seconds */
const BLEND_SECONDS = 0.1
/** Farther off than this, metres, it is put there at once */
const BLEND_MAX_M = 8
/**
 * 2026-12-23 (docs/KART-PERF.md §63): and farther by the way it coasted on past its frames, when it
 * did (the last drawn frame's speed × the seconds coasting carried it, at most COAST_SECONDS/2): a
 * kart whose frames stalled and that had stopped against something meanwhile was put back at once
 * from about 29 m/s, not 40. Carried on without coasting, 8 m as before (a shortcut's jump of some
 * 13 m is still taken at once, not slid through the wall)
 */
const blendMax = (coast: number) => BLEND_MAX_M + coast

export interface RemotePose {
  readonly seat: number
  readonly x: number
  readonly z: number
  readonly heading: number
  readonly vx: number
  readonly vz: number
  readonly frame: KartFrame
  /** Nothing new for longer than the extrapolation covers */
  readonly stale: boolean
  /** The moment drawn, by the kart's own race clock (seconds); absent on the grid */
  readonly time?: number
}

interface Arrival {
  readonly frame: KartFrame
  /** This browser's clock when it came, seconds */
  readonly at: number
}

export type Drawn = 'between' | 'ahead' | 'stale'

interface Remote {
  arrivals: Arrival[]
  /** The last arrivals' gaps (our clock minus the kart's) and when they came, a ring */
  readonly gaps: Float64Array
  readonly gapsAt: Float64Array
  count: number
  /** What the hold-back (our clock minus the moment drawn) is to be, and what it is */
  target: number
  hold: number
  /** The smallest gap in the window */
  quickest: number
  /** When it was drawn last (our clock, seconds; -1 never), how, from which newest frame */
  drawnAt: number
  drawn: Drawn
  base: KartFrame | null
  /** Where it was drawn last, and the error being eased out */
  x: number
  z: number
  heading: number
  vx: number
  vz: number
  ex: number
  ez: number
  eh: number
  /** Measuring only: the smallest gap ever */
  quickestEver: number
  /** Measuring only (§61): the last drawn step, m, and its length, s (-1 none) */
  stepX: number
  stepZ: number
  stepDt: number
  /** §63: how far the coasting carried it past its frames when it was drawn last, m */
  coast: number
}

const wrapAngle = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

/** Scratch for the window's lateness */
const lates = new Float64Array(GAPS)

/**
 * How far behind the smallest of these gaps to draw, seconds: the frames' spacing and how late
 * LATE_SHARE of them came, within MIN_DELAY..MAX_DELAY
 */
export function delayFor(gaps: ArrayLike<number>, count: number): number {
  if (count === 0) return INTERP_DELAY
  let quickest = Infinity
  for (let i = 0; i < count; i++) quickest = Math.min(quickest, gaps[i]!)
  for (let i = 0; i < count; i++) lates[i] = gaps[i]! - quickest
  const sorted = lates.subarray(0, count).sort()
  const late = sorted[Math.min(count - 1, Math.floor(LATE_SHARE * count))]!
  return Math.max(MIN_DELAY, Math.min(MAX_DELAY, SPACING + late + MARGIN))
}

/** Scratch for the window's gaps */
const inWindow = new Float64Array(GAPS)

/** Takes in an arrival's gap and sets what the hold-back is to be */
function learn(remote: Remote, gap: number, at: number): void {
  const slot = remote.count % GAPS
  remote.gaps[slot] = gap
  remote.gapsAt[slot] = at
  remote.count++
  let n = 0
  let quickest = Infinity
  for (let i = 0; i < Math.min(remote.count, GAPS); i++) {
    if (at - remote.gapsAt[i]! > WINDOW) continue
    inWindow[n++] = remote.gaps[i]!
    quickest = Math.min(quickest, remote.gaps[i]!)
  }
  remote.quickest = quickest
  remote.target = quickest + delayFor(inWindow, n)
  // The first few teach little: the start's hold-back stands until there are some
  if (remote.count < FIRST_ARRIVALS)
    remote.target = Math.max(remote.target, quickest + INTERP_DELAY)
}

export interface Remotes {
  /** A frame from `seat`, received at `at` (seconds, this browser's clock) */
  add(seat: number, frame: KartFrame, at: number): void
  /** Where each kart is to be drawn at `at` */
  poses(at: number): RemotePose[]
  /** The newest frame of each kart, as it came */
  latest(): ReadonlyMap<number, KartFrame>
  /** Forget a kart (it left) */
  drop(seat: number): void
}

/** Measuring only (§61): what the drawing went through this frame, for a jump's cause */
export interface DrawnWay {
  readonly how: Drawn
  readonly before: Drawn
  readonly snapped: boolean
  readonly segment: Segment | null
  /** The error being eased out when this frame began, m */
  readonly easing: number
  /** Since the last drawing, s */
  readonly dt: number
}

/** Two frames drawn between: how far the second is off where the first's speed takes it, m; their span, s */
export interface Segment {
  readonly apart: number
  readonly span: number
  readonly airborne: boolean
  /** Where in the segment the moment drawn fell, 0 to 1 before clamping (below 0: before the oldest frame kept) */
  readonly share: number
}

/** A segment whose frames are this far apart broke the kart's own path, m */
const SEGMENT_BROKEN_M = 0.5
/** An error still being eased out over this, m: a jump then is the easing's */
const EASING_M = 0.05
/** This browser's own frame was longer than this, s */
const LONG_FRAME_S = 0.025
/** A segment this many frames' spacing long had frames lost or late between */
const SEGMENT_GAP_SPACINGS = 3

export function jumpCause(seat: number, at: number, way: DrawnWay): string {
  const item = jankItemNear(seat, at)
  if (item) return `item:${item}`
  if (way.snapped) return 'snap'
  if (way.how === 'between' && way.before !== 'between') return 'rejoin'
  if (way.how === 'stale') return 'stale'
  if (way.segment && way.segment.apart > SEGMENT_BROKEN_M)
    return way.segment.airborne ? 'frames-air' : 'frames'
  if (way.segment && way.segment.span > SEGMENT_GAP_SPACINGS * SPACING + 1e-3) return 'gap'
  if (way.segment && way.segment.share < 0) return 'before-first'
  if (way.easing > EASING_M) return 'blend'
  if (way.dt > LONG_FRAME_S) return 'long-frame'
  // (What is left, with how far apart its frames were, by the tenth of a metre)
  return `other:${way.before}>${way.how}@${Math.round(way.dt * 1000)}ms`
}

/** While measuring: how this kart was drawn, and whether it jumped off its path since the last frame */
function measured(
  measure: JankNet,
  remote: Remote,
  pose: RemotePose,
  at: number,
  way: DrawnWay,
): void {
  const how = way.how
  measure[how]++
  const dt = at - remote.drawnAt
  if (remote.drawnAt >= 0 && dt > 0 && dt < 0.25 && !pose.frame.reset) {
    const jump = Math.hypot(pose.x - (remote.x + pose.vx * dt), pose.z - (remote.z + pose.vz * dt))
    const scale = remote.stepDt > 0 ? dt / remote.stepDt : 0
    const drawn =
      remote.stepDt > 0
        ? Math.hypot(
            pose.x - remote.x - remote.stepX * scale,
            pose.z - remote.z - remote.stepZ * scale,
          )
        : 0
    if (jump > JUMP_M || drawn > JUMP_M) {
      const cause = jumpCause(pose.seat, at, way)
      if (jump > JUMP_M) {
        jankKeep(measure.jumps, jump)
        if (measure.jumpCauses.length < 40_000) measure.jumpCauses.push([cause, jump])
      }
      if (drawn > JUMP_M && measure.drawnJumps.length < 40_000)
        measure.drawnJumps.push([cause, drawn])
    }
    remote.stepX = pose.x - remote.x
    remote.stepZ = pose.z - remote.z
    remote.stepDt = dt
  } else remote.stepDt = -1
  jankKeep(measure.buffer, (remote.hold - remote.quickest) * 1000)
}

/** The pose the frames give for `time` (the kart's clock), before any easing */
function framesAt(
  seat: number,
  arrivals: readonly Arrival[],
  time: number,
  measuring = false,
): { pose: RemotePose; how: Drawn; base: KartFrame | null; segment: Segment | null; coasted?: number } {
  let after = -1
  for (let i = 0; i < arrivals.length; i++) {
    if (arrivals[i]!.frame.tick / 60 >= time) {
      after = i
      break
    }
  }
  if (after === 0) after = 1
  if (after > 0 && after < arrivals.length) {
    const a = arrivals[after - 1]!.frame
    const b = arrivals[after]!.frame
    const span = (b.tick - a.tick) / 60
    const share = span > 0 ? Math.max(0, Math.min(1, (time - a.tick / 60) / span)) : 1
    return {
      pose: {
        seat,
        x: a.x + (b.x - a.x) * share,
        z: a.z + (b.z - a.z) * share,
        heading: a.heading + wrapAngle(b.heading - a.heading) * share,
        vx: a.vx + (b.vx - a.vx) * share,
        vz: a.vz + (b.vz - a.vz) * share,
        frame: share < 0.5 ? a : b,
        stale: false,
        time,
      },
      how: 'between',
      base: null,
      // (Measuring only, §61)
      segment: !measuring
        ? null
        : {
            apart: Math.hypot(
              b.x - (a.x + ((a.vx + b.vx) / 2) * span),
              b.z - (a.z + ((a.vz + b.vz) / 2) * span),
            ),
            span,
            airborne: (a.airborne ?? false) || (b.airborne ?? false),
            share: span > 0 ? (time - a.tick / 60) / span : 1,
          },
    }
  }
  // Past the newest frame: on along its speed, for a while
  const frame = arrivals[arrivals.length - 1]!.frame
  const ahead = Math.max(0, time - frame.tick / 60)
  // 2026-12-23 (docs/KART-PERF.md §61): past EXTRAPOLATE_MAX it slows to a stop over COAST_SECONDS
  // instead of stopping dead (a step of up to a metre in one drawn frame); stale all the same, so
  // nothing bumps into it or tows to it
  const over = Math.min(Math.max(0, ahead - EXTRAPOLATE_MAX), COAST_SECONDS)
  const carried = Math.min(ahead, EXTRAPOLATE_MAX) + over - (over * over) / (2 * COAST_SECONDS)
  const speed = 1 - over / COAST_SECONDS
  return {
    pose: {
      seat,
      x: frame.x + frame.vx * carried,
      z: frame.z + frame.vz * carried,
      heading: frame.heading,
      vx: frame.vx * speed,
      vz: frame.vz * speed,
      frame,
      stale: ahead > EXTRAPOLATE_MAX,
      time: frame.tick / 60 + carried,
    },
    how: ahead > EXTRAPOLATE_MAX ? 'stale' : 'ahead',
    // (The seconds' worth coasting carried it on: 0 to COAST_SECONDS/2)
    coasted: over - (over * over) / (2 * COAST_SECONDS),
    base: frame,
    segment: null,
  }
}

export function createRemotes(): Remotes {
  const karts = new Map<number, Remote>()
  return {
    add(seat, frame, at) {
      const time = frame.tick / 60
      const gap = at - time
      let remote = karts.get(seat)
      if (!remote) {
        remote = {
          arrivals: [],
          gaps: new Float64Array(GAPS),
          gapsAt: new Float64Array(GAPS),
          count: 0,
          target: gap + INTERP_DELAY,
          hold: gap + INTERP_DELAY,
          quickest: gap,
          drawnAt: -1,
          drawn: 'between',
          base: null,
          x: 0,
          z: 0,
          heading: 0,
          vx: 0,
          vz: 0,
          ex: 0,
          ez: 0,
          eh: 0,
          quickestEver: gap,
          stepX: 0,
          stepZ: 0,
          stepDt: -1,
          coast: 0,
        }
        karts.set(seat, remote)
      }
      const newest = remote.arrivals[remote.arrivals.length - 1]
      // Out of order: older than what is drawn already
      if (newest && frame.tick < newest.frame.tick) return
      // A reset is a jump: what came before it is not on the way, nor is any easing
      if (frame.reset) {
        remote.arrivals = []
        remote.ex = remote.ez = remote.eh = 0
        remote.drawnAt = -1
      }
      remote.arrivals.push({ frame, at })
      if (remote.arrivals.length > KEEP) remote.arrivals.shift()
      learn(remote, gap, at)
      remote.quickestEver = Math.min(remote.quickestEver, gap)
      const measure = frame.finished ? null : jankNet()
      if (measure) {
        measure.arrivals++
        if (newest && !frame.reset) jankKeep(measure.spacing, (at - newest.at) * 1000)
        jankKeep(measure.late, (gap - remote.quickestEver) * 1000)
      }
    },
    poses(at) {
      const out: RemotePose[] = []
      const measure = jankNet()
      for (const [seat, remote] of karts) {
        if (remote.arrivals.length === 0) continue
        // The hold-back eases to what the arrivals call for, or is taken at once when far off
        const first = remote.drawnAt < 0
        const dt = first ? 0 : Math.max(0, at - remote.drawnAt)
        const off = remote.target - remote.hold
        const snapped = !first && Math.abs(off) > SNAP_HOLD
        if (first || snapped) remote.hold = remote.target
        else remote.hold += Math.max(-EASE_ON * dt, Math.min(EASE_BACK * dt, off))
        const { pose, how, base, segment, coasted = 0 } = framesAt(
          seat,
          remote.arrivals,
          at - remote.hold,
          measure !== null,
        )
        const easingBefore = measure ? Math.hypot(remote.ex, remote.ez) : 0
        // Put back on its path after being carried on (or the hold-back taken at once): from where
        // it would have gone on to, eased to where it is
        if (dt > 0 && (snapped || (remote.drawn !== 'between' && base !== remote.base))) {
          const ex = remote.x + remote.vx * dt - pose.x
          const ez = remote.z + remote.vz * dt - pose.z
          if (Math.hypot(ex, ez) <= blendMax(remote.coast)) {
            remote.ex = ex
            remote.ez = ez
            remote.eh = wrapAngle(remote.heading - pose.heading)
          } else remote.ex = remote.ez = remote.eh = 0
        } else if (dt > 0) {
          const keep = Math.exp(-dt / BLEND_SECONDS)
          remote.ex *= keep
          remote.ez *= keep
          remote.eh *= keep
          if (Math.abs(remote.ex) + Math.abs(remote.ez) < 1e-3 && Math.abs(remote.eh) < 1e-4) {
            remote.ex = remote.ez = remote.eh = 0
          }
        }
        const eased =
          remote.ex === 0 && remote.ez === 0 && remote.eh === 0
            ? pose
            : {
                ...pose,
                x: pose.x + remote.ex,
                z: pose.z + remote.ez,
                heading: pose.heading + remote.eh,
              }
        out.push(eased)
        // (a kart over the line stands, its frames' clock stopped: not measured)
        if (measure && !eased.frame.finished)
          measured(measure, remote, eased, at, {
            how,
            before: remote.drawn,
            snapped,
            segment,
            easing: easingBefore,
            dt,
          })
        remote.drawnAt = at
        remote.drawn = how
        remote.base = base
        remote.coast = base ? coasted * Math.hypot(base.vx, base.vz) : 0
        remote.x = eased.x
        remote.z = eased.z
        remote.heading = eased.heading
        remote.vx = eased.vx
        remote.vz = eased.vz
      }
      return out
    },
    latest() {
      const latest = new Map<number, KartFrame>()
      for (const [seat, remote] of karts) {
        const newest = remote.arrivals[remote.arrivals.length - 1]
        if (newest) latest.set(seat, newest.frame)
      }
      return latest
    },
    drop(seat) {
      karts.delete(seat)
    },
  }
}
