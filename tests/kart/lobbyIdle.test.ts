// 2026-12-28 (docs/BOARD-PERF.md §36): a quiet waiting room draws its 3D at 15 frames a second
import { describe, expect, it } from 'vitest'
import {
  FRAME_MS,
  IDLE_AFTER_MS,
  IDLE_FRAME_MS,
  frameMs,
  padsStirred,
  type PadState,
} from '../../src/kart/lobby/lobbyPacing.ts'

describe('frameMs', () => {
  it('keeps the own rate for the first 30 s without input', () => {
    expect(frameMs(false, 0)).toBe(FRAME_MS.fast)
    expect(frameMs(false, IDLE_AFTER_MS - 1)).toBe(FRAME_MS.fast)
    expect(frameMs(true, IDLE_AFTER_MS - 1)).toBe(FRAME_MS.slow)
  })

  it('draws 15 a second once quiet, on a computer and on a phone', () => {
    expect(IDLE_FRAME_MS).toBeCloseTo(1000 / 15)
    expect(frameMs(false, IDLE_AFTER_MS)).toBe(IDLE_FRAME_MS)
    expect(frameMs(true, IDLE_AFTER_MS * 10)).toBe(IDLE_FRAME_MS)
  })
})

const pad = (axes: number[], pressed = false): PadState => ({
  connected: true,
  buttons: [{ pressed, value: pressed ? 1 : 0 }],
  axes,
})

describe('padsStirred', () => {
  it('a button held is input', () => {
    expect(padsStirred([pad([0, 0], true)], new Map())).toBe(true)
  })

  it('an axis resting away from the middle is not (a trigger at -1 on a non-standard pad)', () => {
    const last = new Map<number, readonly number[]>()
    expect(padsStirred([pad([0, -1])], last)).toBe(false)
    expect(padsStirred([pad([0.02, -1])], last)).toBe(false)
    expect(padsStirred([pad([0, -0.98])], last)).toBe(false)
  })

  it('an axis that moves is, from wherever it rested', () => {
    const last = new Map<number, readonly number[]>()
    padsStirred([null, pad([0, -1])], last)
    expect(padsStirred([null, pad([0, 0.2])], last)).toBe(true)
    expect(padsStirred([null, pad([0, 0.2])], last)).toBe(false)
    expect(padsStirred([null, pad([-0.5, 0.2])], last)).toBe(true)
  })

  it('forgets a pad that goes, and nothing connected is quiet', () => {
    const last = new Map<number, readonly number[]>([[0, [0.9]]])
    expect(padsStirred([{ connected: false, buttons: [], axes: [0] }], last)).toBe(false)
    expect(last.size).toBe(0)
    expect(padsStirred([], last)).toBe(false)
  })
})
