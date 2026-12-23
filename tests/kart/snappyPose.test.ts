// 2026-12-23 (docs/KART-PERF.md §68): the owner's trial `?feel=snappy`, the own kart drawn where it
// is now rather than up to a step behind. Off, the pose is poseBetween's to the bit.
import { afterEach, describe, expect, it } from 'vitest'
import { INITIAL_KART, poseBetween, STEP_SECONDS, type KartState } from '../../shared/kart/physics.ts'
import { drawnPose, snappyFeel } from '../../src/kart/snappyPose.ts'

const kart = (patch: Partial<KartState>): KartState => ({ ...INITIAL_KART, ...patch })

// One step of a kart at 30 m/s along -z, turning, on a slope
const from = kart({ x: 1, z: 10, heading: 0.2, vx: 3, vz: -30, y: 2 })
const to = kart({ x: 1.05, z: 9.5, heading: 0.25, vx: 3.2, vz: -30, y: 2.1 })

describe('drawnPose', () => {
  it('off, is poseBetween to the bit, at any alpha', () => {
    for (const alpha of [0, 0.1, 0.37, 0.5, 0.8, 0.999, 1]) {
      expect(drawnPose(from, to, alpha, false)).toStrictEqual(poseBetween(from, to, alpha))
    }
    const flat = (state: KartState) => ({ ...state, y: undefined })
    expect(drawnPose(flat(from), flat(to), 0.4, false)).toStrictEqual(poseBetween(flat(from), flat(to), 0.4))
    // Across the turn of the angle too
    const a = kart({ heading: Math.PI - 0.01 })
    const b = kart({ heading: -Math.PI + 0.02 })
    expect(drawnPose(a, b, 0.6, false)).toStrictEqual(poseBetween(a, b, 0.6))
  })

  it('snappy, carries the newest step on by its velocity for alpha of a step', () => {
    const pose = drawnPose(from, to, 0.6, true)
    expect(pose.x).toBeCloseTo(1.05 + 3.2 * 0.6 * STEP_SECONDS, 12)
    expect(pose.z).toBeCloseTo(9.5 - 30 * 0.6 * STEP_SECONDS, 12)
    expect(pose.heading).toBeCloseTo(0.25 + 0.05 * 0.6, 12)
    expect(pose.y).toBeCloseTo(2.1 + 0.1 * 0.6, 12)
  })

  it('snappy at alpha 0 is the newest step itself, where off it is the one before', () => {
    expect(drawnPose(from, to, 0, true)).toStrictEqual({ x: to.x, z: to.z, heading: to.heading, y: to.y })
    expect(drawnPose(from, to, 0, false)).toMatchObject({ x: from.x, z: from.z })
  })

  it('snappy is a step ahead of off, and never more', () => {
    for (const alpha of [0, 0.25, 0.5, 0.75, 1]) {
      const snappy = drawnPose(from, to, alpha, true)
      const off = drawnPose(from, to, alpha, false)
      // Off lags the newest step by (1 - alpha) of it; snappy leads it by alpha: one step in all
      expect(off.z - snappy.z).toBeCloseTo(30 * STEP_SECONDS, 1)
    }
    // An alpha out of range is held to one step
    expect(drawnPose(from, to, 3, true).z).toBeCloseTo(drawnPose(from, to, 1, true).z, 12)
  })

  it('snappy moves on smoothly through a step: no jump where the next step comes in', () => {
    // Before the next step (alpha near 1) and just after it (alpha 0, the next pair): a steady kart
    const next = kart({ ...to, x: to.x + to.vx * STEP_SECONDS, z: to.z + to.vz * STEP_SECONDS, heading: 0.3, y: 2.2 })
    const before = drawnPose(from, to, 1, true)
    const after = drawnPose(to, next, 0, true)
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(1e-9)
    expect(after.heading - before.heading).toBeCloseTo(0, 12)
  })

  it('snappy keeps the newest height in the air and on landing, so the kart never sinks into the road', () => {
    const falling = kart({ ...to, y: 1, air: 0.3 })
    const fell = kart({ ...to, y: 0.8, air: 0.35 })
    expect(drawnPose(falling, fell, 0.9, true).y).toBe(0.8)
    const landed = kart({ ...to, y: 0.5, air: 0 })
    expect(drawnPose(fell, landed, 0.9, true).y).toBe(0.5)
  })

  it('snappy after a reset (the same state twice) stands still but for its speed', () => {
    const still = kart({ x: 4, z: 5, heading: 1, vx: 0, vz: 0 })
    expect(drawnPose(still, still, 0.7, true)).toMatchObject({ x: 4, z: 5, heading: 1 })
  })
})

describe('snappyFeel', () => {
  afterEach(() => window.sessionStorage.clear())

  it('is off unless asked for', () => {
    expect(snappyFeel('')).toBe(false)
    expect(snappyFeel('?fps')).toBe(false)
  })

  it('is kept for the session once asked for, and turned off by any other value', () => {
    expect(snappyFeel('?feel=snappy')).toBe(true)
    // The next page has no parameter: still on
    expect(snappyFeel('')).toBe(true)
    expect(snappyFeel('?feel=off')).toBe(false)
    expect(snappyFeel('')).toBe(false)
  })
})
