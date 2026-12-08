import { describe, expect, it } from 'vitest'
import { formatRunning } from '../../src/kart/ui/runningTime.ts'

describe('formatRunning (docs/KART-PERF.md §34)', () => {
  it('shows a running time to the tenth, cut down rather than rounded', () => {
    expect(formatRunning(0)).toBe('0:00.0')
    expect(formatRunning(-1)).toBe('0:00.0')
    expect(formatRunning(1.29)).toBe('0:01.2')
    expect(formatRunning(59.99)).toBe('0:59.9')
    expect(formatRunning(60)).toBe('1:00.0')
    expect(formatRunning(83.45)).toBe('1:23.4')
    expect(formatRunning(0.3)).toBe('0:00.3')
    expect(formatRunning(605.06)).toBe('10:05.0')
  })
})
