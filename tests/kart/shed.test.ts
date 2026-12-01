import { describe, expect, it } from 'vitest'
import {
  BLOCK_SECONDS,
  COOL_SECONDS,
  createShed,
  RESTORE_AFTER,
  SHED_AFTER,
  SHED_LEVELS,
  SHEDDING,
  type Shed,
} from '../../src/kart/shed.ts'

/** `seconds` of frames `gapMs` apart, each with `workMs` of JS; the levels it changed to */
function run(shed: Shed, seconds: number, gapMs: number, workMs: number, allowed = true): number[] {
  const changes: number[] = []
  const frames = Math.round((seconds * 1000) / gapMs)
  for (let i = 0; i < frames; i++) {
    const level = shed.frame(gapMs, workMs, allowed)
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
    slow(shed, 600)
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
