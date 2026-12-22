import { describe, expect, it } from 'vitest'
import { jumpCause, type DrawnWay } from '../../src/kart/race/remotes.ts'

// 2026-12-23 (docs/KART-PERF.md §61): what a drawn kart's jump came with, measuring only

const way = (over: Partial<DrawnWay> = {}): DrawnWay => ({
  how: 'between',
  before: 'between',
  snapped: false,
  segment: { apart: 0.1, span: 0.05, airborne: false, share: 0.5 },
  easing: 0,
  dt: 1 / 60,
  ...over,
})

describe('a jump of a kart drawn from its frames', () => {
  it('is put down to the first thing that applies', () => {
    expect(jumpCause(3, 10, way({ snapped: true }))).toBe('snap')
    expect(jumpCause(3, 10, way({ before: 'ahead' }))).toBe('rejoin')
    expect(jumpCause(3, 10, way({ how: 'stale', before: 'ahead', segment: null }))).toBe('stale')
    expect(jumpCause(3, 10, way({ segment: { apart: 0.9, span: 0.05, airborne: false, share: 0.5 } }))).toBe('frames')
    expect(jumpCause(3, 10, way({ segment: { apart: 0.9, span: 0.05, airborne: true, share: 0.5 } }))).toBe('frames-air')
    expect(jumpCause(3, 10, way({ segment: { apart: 0.1, span: 0.3, airborne: false, share: 0.5 } }))).toBe('gap')
    expect(jumpCause(3, 10, way({ segment: { apart: 0.1, span: 0.05, airborne: false, share: -0.2 } }))).toBe('before-first')
    expect(jumpCause(3, 10, way({ easing: 0.4 }))).toBe('blend')
    expect(jumpCause(3, 10, way({ dt: 0.04 }))).toBe('long-frame')
    expect(jumpCause(3, 10, way())).toBe('other:between>between@17ms')
  })
})
