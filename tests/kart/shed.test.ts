import { describe, expect, it } from 'vitest'
import {
  BLOCK_SECONDS,
  COOL_SECONDS,
  createShed,
  RESTORE_AFTER,
  SHED_AFTER,
  SHED_LEVELS,
  SHEDDING,
  STEADY_LEVEL,
  STEADY_RESTORE_AFTER,
  steadyThirty,
  type FrameRate,
  type Shed,
} from '../../src/kart/shed.ts'

/** `seconds` of frames `gapMs` apart, each with `workMs` of JS; the levels it changed to */
function run(
  shed: Shed,
  seconds: number,
  gapMs: number,
  workMs: number,
  allowed = true,
  rate: FrameRate = 'auto',
): number[] {
  const changes: number[] = []
  const frames = Math.round((seconds * 1000) / gapMs)
  for (let i = 0; i < frames; i++) {
    const level = shed.frame(gapMs, workMs, allowed, rate)
    if (level !== null) changes.push(level)
  }
  return changes
}

const slow = (shed: Shed, seconds: number) => run(shed, seconds, 33.3, 25)
const fine = (shed: Shed, seconds: number) => run(shed, seconds, 16.7, 9)

describe('shedding the picture when the processor cannot keep up', () => {
  it('never leaves the quality’s own picture on a machine that keeps up', () => {
    const shed = createShed()
    expect(fine(shed, 600)).toEqual([])
    // A hitch now and then (a collection, a first shader) is not a slow second
    for (let second = 0; second < 60; second++) {
      shed.frame(120, 100)
      run(shed, 1, 16.7, 12)
    }
    expect(shed.level).toBe(0)
  })

  it('does not shed when the frames are slow but the JS is not what takes the time (the GPU)', () => {
    const shed = createShed()
    expect(run(shed, 60, 33.3, 8)).toEqual([])
    expect(shed.level).toBe(0)
  })

  it('takes a level down after a few slow seconds in a row, and waits between levels', () => {
    const shed = createShed()
    expect(slow(shed, SHED_AFTER - 1.2)).toEqual([])
    expect(slow(shed, 1.5)).toEqual([1])
    // The new level's frames measured first: no second step during the cooling
    expect(slow(shed, COOL_SECONDS + SHED_AFTER - 1.2)).toEqual([])
    expect(slow(shed, 1.5)).toEqual([2])
  })

  it('goes no lower than the last level, however long it is slow', () => {
    const shed = createShed()
    run(shed, 600, 33.3, 25, true, '60')
    expect(shed.level).toBe(SHED_LEVELS)
  })

  it('a slow run broken by a second on time starts again', () => {
    const shed = createShed()
    slow(shed, SHED_AFTER - 1.2)
    fine(shed, 1.2)
    expect(slow(shed, SHED_AFTER - 1.2)).toEqual([])
    expect(shed.level).toBe(0)
  })

  it('comes back up only after a long run on time, and not past the level it fled while blocked', () => {
    const shed = createShed()
    slow(shed, SHED_AFTER + 0.5)
    expect(shed.level).toBe(1)
    // Keeping up at level 1: but level 0 was too slow a moment ago
    expect(fine(shed, BLOCK_SECONDS - 5)).toEqual([])
    expect(shed.level).toBe(1)
    // Once the block runs out, a full run on time brings it back
    expect(fine(shed, RESTORE_AFTER + 10)).toEqual([0])
  })

  it('does not seesaw: fled again right after coming back, the level stays out of reach twice as long', () => {
    const shed = createShed()
    slow(shed, SHED_AFTER + 0.5)
    fine(shed, BLOCK_SECONDS + RESTORE_AFTER + 5)
    expect(shed.level).toBe(0)
    slow(shed, COOL_SECONDS + SHED_AFTER + 0.5)
    expect(shed.level).toBe(1)
    // The first block's length plus a restore run is no longer enough
    expect(fine(shed, BLOCK_SECONDS + RESTORE_AFTER)).toEqual([])
    expect(fine(shed, BLOCK_SECONDS + 5)).toEqual([0])
  })

  it('counts no frame of a stall or a hidden tab', () => {
    const shed = createShed()
    for (let i = 0; i < 100; i++) expect(shed.frame(2000, 1900)).toBeNull()
    expect(shed.frame(0, 0)).toBeNull()
    expect(shed.level).toBe(0)
  })

  it('with the setting off, never sheds and goes straight back to the full picture', () => {
    const shed = createShed()
    expect(run(shed, 60, 33.3, 25, false)).toEqual([])
    expect(shed.level).toBe(0)
    slow(shed, SHED_AFTER + 0.5)
    expect(shed.level).toBe(1)
    expect(shed.frame(33.3, 25, false)).toBe(0)
    expect(shed.level).toBe(0)
  })

  it('each level takes away at least as much as the one before, and level 0 nothing', () => {
    expect(SHEDDING).toHaveLength(SHED_LEVELS + 1)
    expect(SHEDDING[0]).toEqual({ shadowEvery: 1, particles: 1, farKart: 1, bloom: true })
    for (let level = 1; level <= SHED_LEVELS; level++) {
      const now = SHEDDING[level]!
      const before = SHEDDING[level - 1]!
      expect(now.shadowEvery).toBeGreaterThanOrEqual(before.shadowEvery)
      expect(now.particles).toBeLessThanOrEqual(before.particles)
      expect(now.farKart).toBeLessThanOrEqual(before.farKart)
      expect(Number(now.bloom)).toBeLessThanOrEqual(Number(before.bloom))
      expect(now).not.toEqual(before)
    }
  })
})

describe('a steady 30 past the last level (§24)', () => {
  /** Paced at 30: frames 33 ms apart, the JS of each as given */
  const paced = (shed: Shed, seconds: number, workMs: number, rate: FrameRate = 'auto') =>
    run(shed, seconds, 33.3, workMs, true, rate)

  it('still too slow at the last level, the frames go to a steady 30, and no further', () => {
    const shed = createShed()
    expect(slow(shed, 600)).toEqual([1, 2, 3, 4, 5, STEADY_LEVEL])
    expect(shed.level).toBe(STEADY_LEVEL)
    expect(steadyThirty(shed.level, 'auto')).toBe(true)
    expect(steadyThirty(SHED_LEVELS, 'auto')).toBe(false)
  })

  it('a machine that keeps up never paces', () => {
    const shed = createShed()
    fine(shed, 600)
    expect(steadyThirty(shed.level, 'auto')).toBe(false)
  })

  it('stays at 30 while a frame takes most of 33 ms, however long', () => {
    const shed = createShed()
    slow(shed, 600)
    expect(paced(shed, 600, 20)).toEqual([])
    expect(shed.level).toBe(STEADY_LEVEL)
  })

  it('back to 60 only after a long run whose frames would fit a 60 Hz frame with room to spare', () => {
    const shed = createShed()
    slow(shed, 600)
    // The cooling after the last change has long passed; light frames from now on
    expect(paced(shed, STEADY_RESTORE_AFTER - 2, 6)).toEqual([])
    expect(paced(shed, 5, 6)).toEqual([SHED_LEVELS])
    expect(steadyThirty(shed.level, 'auto')).toBe(false)
  })

  it('back to 60 not before the steady 30 has been kept a good while (the block)', () => {
    const shed = createShed()
    while (shed.level < STEADY_LEVEL) slow(shed, 1)
    // Just after: light frames at once do not bring 60 back before the block runs out
    expect(paced(shed, BLOCK_SECONDS - 5, 6)).toEqual([])
    expect(shed.level).toBe(STEADY_LEVEL)
  })

  it('back at 60 and slow again at once: 30 again, and 60 out of reach twice as long', () => {
    const shed = createShed()
    slow(shed, 600)
    paced(shed, STEADY_RESTORE_AFTER + 5, 6)
    expect(shed.level).toBe(SHED_LEVELS)
    expect(slow(shed, COOL_SECONDS + SHED_AFTER + 0.5)).toEqual([STEADY_LEVEL])
    expect(paced(shed, BLOCK_SECONDS + 5, 6)).toEqual([])
    expect(shed.level).toBe(STEADY_LEVEL)
    expect(paced(shed, BLOCK_SECONDS + STEADY_RESTORE_AFTER, 6)).toEqual([SHED_LEVELS])
  })

  it("the setting's 60 never paces, and leaves a steady 30 at once", () => {
    const shed = createShed()
    run(shed, 600, 33.3, 25, true, '60')
    expect(shed.level).toBe(SHED_LEVELS)
    expect(steadyThirty(shed.level, '60')).toBe(false)
    const other = createShed()
    slow(other, 600)
    expect(other.frame(33.3, 25, true, '60')).toBe(SHED_LEVELS)
  })

  it("the setting's 30 paces whatever the level, and judges a second by 30's measure", () => {
    const shed = createShed()
    expect(steadyThirty(0, '30')).toBe(true)
    // On time at 30 (33 ms apart, light JS): nothing shed
    expect(paced(shed, 120, 8, '30')).toEqual([])
    // Falling behind 30 with the JS most of it sheds the picture, but never past its last level
    run(shed, 600, 50, 40, true, '30')
    expect(shed.level).toBe(SHED_LEVELS)
  })

  it('with the automatic picture off, no steady 30 either (unless the setting asks for it)', () => {
    const shed = createShed()
    slow(shed, 600)
    expect(shed.frame(33.3, 25, false)).toBe(0)
    expect(run(shed, 600, 33.3, 25, false)).toEqual([])
    expect(steadyThirty(shed.level, 'auto')).toBe(false)
  })
})
