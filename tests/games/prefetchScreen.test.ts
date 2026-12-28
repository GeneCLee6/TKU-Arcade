// 2026-12-23 (docs/BOARD-PERF.md §20): the waiting room fetches the picked game's screen ahead, so
// that starting does not wait for it. The screens themselves stand in here: only which are asked for
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { asked, screen } = vi.hoisted(() => {
  const asked = new Set<string>()
  const screen = (name: string) => () => {
    asked.add(name)
    return { default: () => null }
  }
  return { asked, screen }
})

vi.mock('../../src/games/screenStrings.ts', () => ({
  loadScreenStrings: (gameId: string) => {
    asked.add(`strings:${gameId}`)
    return Promise.resolve()
  },
}))
vi.mock('../../src/games/promotion/detailStrings.ts', () => ({ loadDetailStrings: () => Promise.resolve() }))
vi.mock('../../src/games/promotion/full/fullStrings.ts', () => ({ loadFullStrings: () => Promise.resolve() }))
vi.mock('../../src/games/palace/PalaceScreen.tsx', screen('palace'))
vi.mock('../../src/games/promotion/PromotionScreen.tsx', screen('promotion'))
vi.mock('../../src/games/promotion/full/FullScreen.tsx', screen('promotion-full'))
// The kart's screen asks for its race view to come along, as KartScreen.tsx does
vi.mock('../../src/games/kart/KartScreen.tsx', async () => {
  const { fetchAlsoAhead } = await import('../../src/games/screenAhead.ts')
  fetchAlsoAhead('kart', () => asked.add('race-view'))
  return screen('kart')()
})

// Spectrum's asks for its reveal and ordering, ahead and under way, as SpectrumScreen.tsx does
vi.mock('../../src/games/spectrum/SpectrumScreen.tsx', async () => {
  const { fetchAlsoAhead, fetchAlsoUnderWay } = await import('../../src/games/screenAhead.ts')
  fetchAlsoAhead('spectrum', () => asked.add('later-parts'))
  fetchAlsoUnderWay('spectrum', () => asked.add('later-parts'))
  return screen('spectrum')()
})

const { prefetchScreen } = await import('../../src/games/screens.ts')

beforeEach(() => asked.clear())

describe('prefetchScreen', () => {
  it('fetches a game’s screen with its words', async () => {
    prefetchScreen('palace')
    await vi.waitFor(() => expect(asked).toEqual(new Set(['strings:palace', 'palace'])))
  })

  it('fetches promotion’s board by its edition', async () => {
    prefetchScreen('promotion', 'full')
    await vi.waitFor(() => expect(asked.has('promotion-full')).toBe(true))
    expect(asked.has('promotion')).toBe(false)
    prefetchScreen('promotion', 'simple')
    await vi.waitFor(() => expect(asked.has('promotion')).toBe(true))
  })

  it('fetches the kart’s race view too, once its screen is here', async () => {
    prefetchScreen('kart')
    await vi.waitFor(() => expect(asked).toEqual(new Set(['kart', 'race-view'])))
  })

  // 2026-12-23 (docs/BOARD-PERF.md §26): a room that started meanwhile, or one under way, fetches the
  // screen alone
  it('fetches nothing ahead once it is no longer wanted', async () => {
    prefetchScreen('kart', undefined, () => false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(asked.has('race-view')).toBe(false)
    prefetchScreen('kart', undefined, () => true)
    await vi.waitFor(() => expect(asked.has('race-view')).toBe(true))
  })

  // 2026-12-28 (docs/BOARD-PERF.md §34): a spectrum game joined under way may be at its reveal
  it('fetches what a screen shows at once under way, and still not the kart’s race view', async () => {
    prefetchScreen('spectrum', undefined, () => false)
    await vi.waitFor(() => expect(asked.has('later-parts')).toBe(true))
    prefetchScreen('kart', undefined, () => false)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(asked.has('race-view')).toBe(false)
  })

  it('does nothing for a game without a screen of its own', async () => {
    prefetchScreen('tic-tac-toe')
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(asked.size).toBe(0)
  })
})
