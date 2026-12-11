// 2026-12-11 (docs/KART-PERF.md §41): the sea fog's blur, drawn by the race instead of by the page.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FOG_BLUR_PX, fogKernel } from '../../src/kart/fogBlur.ts'
import { fogThickness } from '../../src/kart/race/fogTime.ts'

describe('the fog over time', () => {
  it('closes in, thins out and is gone, as the veil does', () => {
    expect(fogThickness(-1, 1600)).toBe(0)
    expect(fogThickness(0, 1600)).toBe(0)
    expect(fogThickness(0.12 * 1600, 1600)).toBeCloseTo(1, 2)
    expect(fogThickness(0.6 * 1600, 1600)).toBeCloseTo(0.75, 2)
    expect(fogThickness(1600, 1600)).toBe(0)
    expect(fogThickness(Infinity, 1600)).toBe(0)
  })

  it('eases out between two of them, like the CSS animation', () => {
    // Half way from 0 to 1 in time: cubic-bezier(0, 0, 0.58, 1) at a half
    expect(fogThickness(0.06 * 1600, 1600)).toBeCloseTo(0.685, 2)
    const falling = Array.from({ length: 50 }, (_, i) => fogThickness(200 + i * 28, 1600))
    for (let i = 1; i < falling.length; i++) expect(falling[i]!).toBeLessThanOrEqual(falling[i - 1]!)
  })
})

describe('the blur', () => {
  it.each([0.51, 0.72, 1, 1.5, 2])('is as wide as the page blur was at %s device pixels a pixel', (ratio) => {
    const { step, weights } = fogKernel(ratio)
    const total = weights.reduce((sum, weight, i) => sum + weight * (i === 0 ? 1 : 2), 0)
    expect(total).toBeCloseTo(1, 6)
    const variance = weights.reduce((sum, weight, i) => sum + 2 * weight * (i * step) ** 2, 0)
    const wanted = (FOG_BLUR_PX * ratio) / 2
    // (And what halving the picture adds)
    expect(Math.sqrt(variance + 0.2)).toBeGreaterThan(wanted * 0.9)
    expect(Math.sqrt(variance + 0.2)).toBeLessThan(wanted * 1.1)
  })

  it('is not left to the browser: no backdrop-filter over the whole race', () => {
    const veil = readFileSync('src/kart/race/HitHud.tsx', 'utf8')
    expect(veil.replace(/\/\*[\s\S]*?\*\//g, '')).not.toContain('backdrop-filter')
  })
})
