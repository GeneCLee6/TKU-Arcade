// 2026-12-28 (docs/BOARD-PERF.md §36): a quiet waiting room draws its 3D at 15 frames a second
import { describe, expect, it } from 'vitest'
import { FRAME_MS, IDLE_AFTER_MS, IDLE_FRAME_MS, frameMs } from '../../src/kart/lobby/lobbyPacing.ts'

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
