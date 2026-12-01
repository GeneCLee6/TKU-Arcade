// 2026-11-30 (docs/KART-PERF.md §19): long work a piece at a time (src/kart/art/steps.ts)
import { describe, expect, it } from 'vitest'
import { drain, runSteps, type Steps } from '../../src/kart/art/steps.ts'

function* counted(pieces: number, log: number[]): Steps<string> {
  for (let piece = 0; piece < pieces; piece++) {
    log.push(piece)
    yield
  }
  return 'built'
}

describe('work cut into pieces', () => {
  it('drains to what a plain call would build', () => {
    const log: number[] = []
    expect(drain(counted(5, log))).toBe('built')
    expect(log).toEqual([0, 1, 2, 3, 4])
  })

  it('waits a frame between slices and builds the same', async () => {
    const log: number[] = []
    let frames = 0
    // A slice of 0 ms: one piece a frame
    const built = await runSteps(counted(4, log), 0, async () => void frames++, () => false)
    expect(built).toEqual({ value: 'built' })
    expect(log).toEqual([0, 1, 2, 3])
    expect(frames).toBe(4)
  })

  it('runs no more once stopped', async () => {
    const log: number[] = []
    let stop = false
    const built = await runSteps(
      counted(10, log),
      0,
      async () => {
        stop = log.length >= 2
      },
      () => stop,
    )
    expect(built).toBeNull()
    expect(log).toEqual([0, 1])
  })
})
