// 2026-12-10 (docs/KART-PERF.md §37): the pixel ratio a race settled at (resolution.ts), kept in this
// browser, so that the next race like it starts there instead of at the quality's own, stepping down
// a second of slow frames at a time. Kept by what decides it: the quality and how its picture is
// developed, the frame rate asked for, the ratio at the top (the quality's and the screen's
// devicePixelRatio together), the canvas's size and whether the kart drives alone. Anything else, a
// record that is not what this file wrote, or an old one: the race starts at the top, as before.
//
// Nobody is kept at a low ratio: the race still tries the step above (BLOCK_SECONDS in, on trial,
// §36), one that holds is what is remembered next, and a record no race has confirmed since (by a
// step above it found too slow) is dropped after MAX_AGE_MS.
import { readStored, writeStored } from '../lib/storage.ts'
import type { PostLevel } from './post.ts'
import type { Quality } from './quality.ts'
import { floorRatio, settledRatio, type Resolution } from './resolution.ts'
import type { FrameRate } from './shed.ts'

export const RESOLUTION_KEY = 'tku-arcade.kart.resolution'
/** A record this long without a race finding the step above too slow is not started from */
export const MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000
/** The most records kept, the latest (screens and settings come and go) */
export const MOST_RECORDS = 12
/** Canvas sizes within about a tenth of each other in area count as the same */
const AREA_STEP = 1.2

/** Alone (the free run, a time trial, a lesson), or among the other karts (the computer's, a room's) */
export type RaceKind = 'solo' | 'race'

export interface ResolutionConditions {
  readonly kind: RaceKind
  readonly quality: Quality
  readonly post: PostLevel
  readonly frameRate: FrameRate
  /** The most device pixels per CSS pixel: the quality's cap or the screen's own */
  readonly top: number
  /** The canvas, CSS pixels */
  readonly width: number
  readonly height: number
}

interface Kept {
  readonly ratio: number
  /** When the step above was last found too slow, ms since the epoch */
  readonly at: number
}

/** The conditions as a key; null when the canvas has no size yet */
export function resolutionKey(conditions: ResolutionConditions): string | null {
  const { kind, quality, post, frameRate, top, width, height } = conditions
  const area = width * height
  if (!(area > 0) || !(top > 0)) return null
  const size = Math.round(Math.log(area) / Math.log(AREA_STEP))
  return [kind, quality, post, frameRate, top.toFixed(2), size].join('|')
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The records as stored; anything that is not right is left out, and so is an old one */
function load(now: number): Map<string, Kept> {
  const records = new Map<string, Kept>()
  let value: unknown
  try {
    value = JSON.parse(readStored(RESOLUTION_KEY) ?? 'null')
  } catch {
    return records
  }
  if (!isRecord(value)) return records
  for (const [key, one] of Object.entries(value)) {
    if (!isRecord(one)) continue
    const { ratio, at } = one
    if (typeof ratio !== 'number' || !Number.isFinite(ratio) || ratio <= 0) continue
    // (A time to come: the clock was set back)
    if (typeof at !== 'number' || !(at <= now) || now - at > MAX_AGE_MS) continue
    records.set(key, { ratio, at })
  }
  return records
}

/** The ratio to start at, or null for the top */
export function recallResolution(key: string, top: number, now = Date.now()): number | null {
  const ratio = load(now).get(key)?.ratio
  return ratio !== undefined && ratio >= floorRatio(top) && ratio < top ? ratio : null
}

/** The race over or left: what it settled at, for the next one (nothing when it was too short to say) */
export function rememberResolution(key: string, state: Resolution, now = Date.now()): void {
  const ratio = settledRatio(state)
  if (ratio === null) return
  const records = load(now)
  const before = records.get(key)
  if (ratio >= state.top) {
    // Back at the top, or never off it: nothing to remember
    if (!before) return
    records.delete(key)
  } else {
    // Confirmed only by a ratio above it found too slow in this race
    const at = state.left > ratio || !before ? now : before.at
    if (before?.ratio === ratio && before.at === at) return
    records.set(key, { ratio, at })
  }
  const latest = [...records].sort((a, b) => b[1].at - a[1].at).slice(0, MOST_RECORDS)
  writeStored(RESOLUTION_KEY, JSON.stringify(Object.fromEntries(latest)))
}
