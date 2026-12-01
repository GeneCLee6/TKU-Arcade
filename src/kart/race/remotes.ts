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
import { JUMP_M, jankKeep, jankNet, type JankNet } from '../jank.ts'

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

type Drawn = 'between' | 'ahead' | 'stale'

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
  if (remote.count < FIRST_ARRIVALS) remote.target = Math.max(remote.target, quickest + INTERP_DELAY)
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

/** While measuring: how this kart was drawn, and whether it jumped off its path since the last frame */
function measured(measure: JankNet, remote: Remote, pose: RemotePose, at: number, how: Drawn): void {
  measure[how]++
  const dt = at - remote.drawnAt
  if (remote.drawnAt >= 0 && dt > 0 && dt < 0.25 && !pose.frame.reset) {
    const jump = Math.hypot(pose.x - (remote.x + pose.vx * dt), pose.z - (remote.z + pose.vz * dt))
    if (jump > JUMP_M) jankKeep(measure.jumps, jump)
  }
  jankKeep(measure.buffer, (remote.hold - remote.quickest) * 1000)
}

/** The pose the frames give for `time` (the kart's clock), before any easing */
function framesAt(
  seat: number,
  arrivals: readonly Arrival[],
  time: number,
): { pose: RemotePose; how: Drawn; base: KartFrame | null } {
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
    }
  }
  // Past the newest frame: on along its speed, for a while
  const frame = arrivals[arrivals.length - 1]!.frame
  const ahead = Math.max(0, time - frame.tick / 60)
  const carried = Math.min(ahead, EXTRAPOLATE_MAX)
  return {
    pose: {
      seat,
      x: frame.x + frame.vx * carried,
      z: frame.z + frame.vz * carried,
      heading: frame.heading,
      vx: frame.vx,
      vz: frame.vz,
      frame,
      stale: ahead > EXTRAPOLATE_MAX,
      time: frame.tick / 60 + carried,
    },
    how: ahead > EXTRAPOLATE_MAX ? 'stale' : 'ahead',
    base: frame,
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
        const { pose, how, base } = framesAt(seat, remote.arrivals, at - remote.hold)
        // Put back on its path after being carried on (or the hold-back taken at once): from where
        // it would have gone on to, eased to where it is
        if (dt > 0 && (snapped || (remote.drawn !== 'between' && base !== remote.base))) {
          const ex = remote.x + remote.vx * dt - pose.x
          const ez = remote.z + remote.vz * dt - pose.z
          if (Math.hypot(ex, ez) <= BLEND_MAX_M) {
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
        if (measure && !eased.frame.finished) measured(measure, remote, eased, at, how)
        remote.drawnAt = at
        remote.drawn = how
        remote.base = base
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
