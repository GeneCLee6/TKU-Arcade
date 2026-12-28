// 2026-12-23 (docs/BOARD-PERF.md §33): spectrum's reveal and ordering, out of the screen's first chunk,
// come ahead with the screen from the waiting room (screenAhead.ts), so that the reveal shows at once
import { describe, expect, it, vi } from 'vitest'

describe('spectrum’s later parts', () => {
  it('are fetched ahead once the screen is here, not with it', async () => {
    vi.resetModules()
    const { orderChunk, revealChunk } = await import('../../../src/games/spectrum/laterParts.ts')
    const { fetchAhead } = await import('../../../src/games/screenAhead.ts')
    await import('../../../src/games/spectrum/SpectrumScreen.tsx')
    expect(revealChunk.peek()).toBeNull()
    expect(orderChunk.peek()).toBeNull()
    fetchAhead('spectrum')
    await vi.waitFor(() => {
      expect(revealChunk.peek()).not.toBeNull()
      expect(orderChunk.peek()).not.toBeNull()
    })
  })
})
