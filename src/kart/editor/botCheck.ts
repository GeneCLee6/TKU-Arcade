// 2026-11-23: "let the expert drive it". The computer's expert driver (bots/drivers.ts: the brain
// the computer opponents race with, a person's steady hands on it) drives one lap of the track in the
// editor, headless and as fast as the page allows, and says where it got stuck, where it was put
// back on the road and where it found itself going the wrong way, each by the piece it was on. A
// lap it cannot finish in good time is a track that wants a look. Fetched by the editor only when
// asked (it brings the brain with it). Pure apart from the clock the caller slices it by.
import { KART_TUNING, type KartTuning } from '../../../shared/kart/physics.ts'
import {
  nearestRoadPoint,
  seconds,
  startTrial,
  stepTrial,
  type Trial,
  type TrialCourse,
} from '../../../shared/kart/timeTrial.ts'
import { courseOf, type Track } from '../../../shared/kart/track.ts'
import { createDriver, DRIVERS } from '../bots/drivers.ts'

/** Slower than this, m/s, for STUCK_SECONDS of the race is stuck */
const STUCK_SPEED = 2
const STUCK_SECONDS = 2.5
/** Two of the same kind of trouble this near each other, metres, are one */
const SAME_PLACE = 40
/** The lap may take this long at the most: a slow crawl round, and then some */
const MIN_CAP_SECONDS = 60
const CAP_METRES_PER_SECOND = 8

export type BotIssueKind = 'stuck' | 'reset' | 'wrongWay' | 'timeout'

export interface BotIssue {
  readonly kind: BotIssueKind
  readonly x: number
  readonly z: number
  /** The piece the car was on (the editor's index), -1 when not known */
  readonly piece: number
}

export interface BotCheckResult {
  readonly finished: boolean
  /** From GO to the line, seconds; null when the lap was not finished */
  readonly seconds: number | null
  readonly issues: readonly BotIssue[]
}

export interface BotCheck {
  /** Drives up to `steps` more physics steps; the result once the lap is over, else null */
  advance(steps: number): BotCheckResult | null
  /** How far through the run it is, 0 to 1 (by the time cap or the gates passed) */
  progress(): number
}

/**
 * A check of `track` (a parsed custom track), its road points' pieces in `pieceOf` (layout.ts),
 * driven by the expert with `tuning`
 */
export function createBotCheck(
  track: Track,
  pieceOf: readonly number[],
  tuning: KartTuning = KART_TUNING,
  seed = 7,
): BotCheck {
  const plain = courseOf(track)
  const course: TrialCourse = {
    ...plain,
    checkpoints: { ...plain.checkpoints!, laps: 1 },
    road: track.road,
  }
  const drive = createDriver(DRIVERS.expert, track, tuning, seed)
  let trial: Trial = startTrial(course)
  let length = 0
  track.road.forEach((point, index) => {
    const next = track.road[(index + 1) % track.road.length]!
    length += Math.hypot(next.x - point.x, next.z - point.z)
  })
  const capSteps = Math.round(
    Math.max(MIN_CAP_SECONDS, length / CAP_METRES_PER_SECOND + 30) / (1 / 60),
  )
  const gates = Math.max(1, track.gates.length)
  const issues: BotIssue[] = []
  let slowSteps = 0
  let wasWrong = false
  let done: BotCheckResult | null = null

  const note = (kind: BotIssueKind, x: number, z: number, y?: number) => {
    if (issues.some((one) => one.kind === kind && Math.hypot(one.x - x, one.z - z) < SAME_PLACE)) {
      return
    }
    const point = nearestRoadPoint(track.road, x, z, y)
    issues.push({ kind, x, z, piece: pieceOf[point] ?? -1 })
  }

  return {
    advance(steps) {
      if (done) return done
      for (let i = 0; i < steps; i++) {
        const before = trial.run
        trial = stepTrial(trial, drive(trial), course, tuning)
        if (trial.phase === 'finished') {
          done = { finished: true, seconds: seconds(trial.steps), issues }
          return done
        }
        if (trial.phase !== 'racing') continue
        const { kart } = trial.run
        if (trial.run.resets > before.resets) note('reset', before.kart.x, before.kart.z, before.kart.y)
        if (Math.hypot(kart.vx, kart.vz) < STUCK_SPEED) slowSteps++
        else slowSteps = 0
        if (slowSteps === Math.round(STUCK_SECONDS * 60)) note('stuck', kart.x, kart.z, kart.y)
        if (trial.wrongWay && !wasWrong) note('wrongWay', kart.x, kart.z, kart.y)
        wasWrong = trial.wrongWay
        if (trial.steps >= capSteps) {
          note('timeout', kart.x, kart.z, kart.y)
          done = { finished: false, seconds: null, issues }
          return done
        }
      }
      return null
    },
    progress() {
      if (done) return 1
      const byGates =
        (trial.run.crossings >= 1 ? trial.run.nextGate : 0) / gates
      return Math.min(0.99, Math.max(byGates, trial.steps / capSteps))
    },
  }
}

/** The whole lap at once (the tests, and a page that does not mind the wait) */
export function runBotCheck(
  track: Track,
  pieceOf: readonly number[],
  tuning: KartTuning = KART_TUNING,
): BotCheckResult {
  const check = createBotCheck(track, pieceOf, tuning)
  for (;;) {
    const result = check.advance(600)
    if (result) return result
  }
}
