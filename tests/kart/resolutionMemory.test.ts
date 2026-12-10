// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  BLOCK_SECONDS,
  floorRatio,
  HOLD_SECONDS,
  nextResolution,
  settledRatio,
  startResolution,
  type Resolution,
} from '../../src/kart/resolution.ts'
import {
  MAX_AGE_MS,
  MOST_RECORDS,
  recallResolution,
  rememberResolution,
  RESOLUTION_KEY,
  resolutionKey,
  type ResolutionConditions,
} from '../../src/kart/resolutionMemory.ts'

const FHD: ResolutionConditions = {
  kind: 'race', quality: 'high', post: 'full', frameRate: 'auto', top: 1, width: 1920, height: 1080,
}
const KEY = resolutionKey(FHD)!
const NOW = Date.UTC(2026, 11, 10)

/** `seconds` of frames whose rate the ratio decides */
function race(state: Resolution, fpsAt: (ratio: number, time: number) => number, seconds: number): Resolution {
  let next = state
  for (let time = 0; time < seconds; ) {
    const fps = fpsAt(next.ratio, time)
    next = nextResolution(next, 1 / fps)
    time += 1 / fps
  }
  return next
}
/** An integrated GPU at full HD on high: 45 a second at the top, 60 a step below */
const integrated = (ratio: number) => (ratio > 0.85 ? 45 : 60)
/** A race as the page has it: started from what is kept, left with what it settled at */
function play(fpsAt: (ratio: number, time: number) => number, seconds: number, now = NOW): { from: number; state: Resolution } {
  const start = startResolution(FHD.top, recallResolution(KEY, FHD.top, now))
  const state = race(start, fpsAt, seconds)
  rememberResolution(KEY, state, now)
  return { from: start.ratio, state }
}

beforeEach(() => {
  window.localStorage.clear()
  vi.restoreAllMocks()
})

describe('the resolution a race settled at, remembered (docs/KART-PERF.md §37)', () => {
  it('starts at the top with nothing kept, then where the last race settled', () => {
    expect(recallResolution(KEY, 1, NOW)).toBeNull()
    expect(play(integrated, 90).from).toBe(1)
    const second = play(integrated, 20)
    expect(second.from).toBe(0.85)
    // No step down at the start: it was there already
    expect(second.state.left).toBe(0)
  })

  it('keeps nothing on a machine that keeps up', () => {
    play(() => 60, 90)
    expect(window.localStorage.getItem(RESOLUTION_KEY)).toBeNull()
  })

  it('says nothing about a race too short to settle', () => {
    expect(settledRatio(race(startResolution(1), integrated, HOLD_SECONDS / 2))).toBeNull()
    play(integrated, HOLD_SECONDS / 2)
    expect(window.localStorage.getItem(RESOLUTION_KEY)).toBeNull()
  })

  it('is for the same conditions only, a canvas about the same size counting as one', () => {
    play(integrated, 90)
    const at = (change: Partial<ResolutionConditions>) => recallResolution(resolutionKey({ ...FHD, ...change })!, change.top ?? 1, NOW)
    expect(at({})).toBe(0.85)
    expect(at({ height: 1060 })).toBe(0.85)
    expect(at({ width: 1280, height: 720 })).toBeNull()
    expect(at({ width: 2560, height: 1440 })).toBeNull()
    expect(at({ quality: 'medium' })).toBeNull()
    expect(at({ post: 'off' })).toBeNull()
    expect(at({ frameRate: '30' })).toBeNull()
    expect(at({ top: 1.25 })).toBeNull()
    expect(at({ kind: 'solo' })).toBeNull()
    // A canvas with no size yet has no key
    expect(resolutionKey({ ...FHD, width: 0 })).toBeNull()
  })

  it('reads a broken or impossible record as none', () => {
    const stored = [
      'not json', 'null', '[]', '7',
      JSON.stringify({ [KEY]: 0.85 }),
      JSON.stringify({ [KEY]: { ratio: '0.85', at: NOW } }),
      JSON.stringify({ [KEY]: { ratio: null, at: NOW } }),
      JSON.stringify({ [KEY]: { ratio: 0.85 } }),
      // Below the floor, at the top, above it
      JSON.stringify({ [KEY]: { ratio: 0.1, at: NOW } }),
      JSON.stringify({ [KEY]: { ratio: 1, at: NOW } }),
      JSON.stringify({ [KEY]: { ratio: 3, at: NOW } }),
      // From a time to come
      JSON.stringify({ [KEY]: { ratio: 0.85, at: NOW + 1000 } }),
    ]
    for (const value of stored) {
      window.localStorage.setItem(RESOLUTION_KEY, value)
      expect(recallResolution(KEY, 1, NOW), value).toBeNull()
    }
    // And is written over by the next race
    play(integrated, 90)
    expect(recallResolution(KEY, 1, NOW)).toBe(0.85)
  })

  it('races on when the browser keeps nothing', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    expect(play(integrated, 90).from).toBe(1)
    expect(play(integrated, 90).from).toBe(1)
  })

  it('keeps the latest few', () => {
    const slow = race(startResolution(1), integrated, 90)
    for (let i = 0; i < MOST_RECORDS + 5; i++) rememberResolution(`key ${i}`, slow, NOW + i)
    const later = NOW + 100
    expect(recallResolution('key 4', 1, later)).toBeNull()
    expect(recallResolution('key 5', 1, later)).toBe(0.85)
    expect(recallResolution(`key ${MOST_RECORDS + 4}`, 1, later)).toBe(0.85)
  })

  describe('nobody is kept at a low ratio', () => {
    it('remembers the ratio that held, not a slow spell at the end of the race', () => {
      // Something else busy from 40 s on: down to the floor, where the race ends
      const state = race(startResolution(1), (ratio, time) => (time > 40 ? 30 : integrated(ratio)), 60)
      expect(state.ratio).toBe(floorRatio(1))
      expect(settledRatio(state)).toBe(0.85)
    })

    it('climbs back in the next race when the whole of one was slow', () => {
      play(() => 30, 60)
      const next = play(() => 60, 90)
      expect(next.from).toBe(floorRatio(1))
      expect(next.state.ratio).toBe(1)
      // Back at the top: nothing kept, the race after starts there
      expect(window.localStorage.getItem(RESOLUTION_KEY)).toBe('{}')
      expect(play(() => 60, 10).from).toBe(1)
    })

    it('climbs over races too short to climb back in one', () => {
      play(() => 30, 60)
      // Three quarters of a minute each: the first reaches a step or two up, the next starts there
      const starts = [1, 2, 3, 4].map(() => play(() => 60, 45).from)
      for (let i = 1; i < starts.length; i++) expect(starts[i]!).toBeGreaterThanOrEqual(starts[i - 1]!)
      expect(starts.at(-1)).toBe(1)
    })

    it('tries the step above a while into the race, on trial, not at its start', () => {
      let raisedAt = 0
      let state = startResolution(1, 0.85)
      for (let time = 0; time < 60 && raisedAt === 0; time += 1 / 60) {
        state = nextResolution(state, 1 / 60)
        if (state.ratio > 0.85) raisedAt = time
      }
      expect(raisedAt).toBeGreaterThan(BLOCK_SECONDS - 2)
      expect(raisedAt).toBeLessThan(BLOCK_SECONDS + 6)
      expect(state.trial).toBeGreaterThan(0)
    })

    it('drops a record races too short to try the step above have only repeated', () => {
      play(integrated, 90)
      // Twenty seconds each: never tried, so never confirmed
      for (let day = 1; day <= 3; day++) expect(play(() => 60, 20, NOW + (day / 3) * MAX_AGE_MS).from).toBe(0.85)
      expect(play(() => 60, 20, NOW + MAX_AGE_MS + 1).from).toBe(1)
    })

    it('keeps one a race has confirmed', () => {
      play(integrated, 90)
      // Long enough to try the top, and find it too slow again
      play(integrated, 90, NOW + MAX_AGE_MS - 1)
      expect(recallResolution(KEY, 1, NOW + MAX_AGE_MS + 1)).toBe(0.85)
    })
  })
})
