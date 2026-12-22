import { act, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { KART_MESSAGES } from '../../shared/kart/i18n.ts'
import type { SpikeTrial } from '../../src/kart/spikeLoop.ts'

// 2026-12-22 (docs/KART-PERF.md §52): the running times' boxes are held at their size (domText.ts
// `holdBox`); on a first visit that was the stand-in face's, and the web fonts swapped in later ran
// past it. They are held again once the fonts are in

const held = vi.fn()
vi.mock('../../src/kart/ui/domText.ts', async (actual) => ({
  ...(await actual<typeof import('../../src/kart/ui/domText.ts')>()),
  holdBox: (element: HTMLElement | null) => held(element),
}))
const { RaceClock } = await import('../../src/kart/RaceOverlay.tsx')

const t = (key: string, params: Record<string, string | number> = {}) =>
  (KART_MESSAGES.en as Record<string, string>)[key]!.replace(/\{(\w+)\}/g, (_, name: string) =>
    String(params[name]),
  )
const trial: SpikeTrial = {
  phase: 'racing',
  countdown: 0,
  lap: 1,
  laps: 3,
  lapTimes: [],
  wrongWay: false,
  total: null,
  bestRun: null,
  bestLap: null,
  newBestRun: false,
  newBestLap: false,
  recordKart: null,
  kartBestRun: null,
  newKartBestRun: false,
  intro: false,
  celebrating: false,
}

afterEach(() => {
  held.mockClear()
  Reflect.deleteProperty(document, 'fonts')
})

describe('the race clock and the web fonts', () => {
  it('holds its two times again when the fonts are ready, and as more come in', async () => {
    let ready!: () => void
    const fonts = Object.assign(new EventTarget(), { ready: new Promise<void>((resolve) => (ready = resolve)) })
    Object.defineProperty(document, 'fonts', { configurable: true, value: fonts })
    const { unmount } = render(<RaceClock t={t} trial={trial} />)
    // At once: the two times
    expect(held).toHaveBeenCalledTimes(2)
    await act(async () => {
      ready()
      await fonts.ready
    })
    expect(held).toHaveBeenCalledTimes(4)
    act(() => {
      fonts.dispatchEvent(new Event('loadingdone'))
    })
    expect(held).toHaveBeenCalledTimes(6)
    unmount()
    fonts.dispatchEvent(new Event('loadingdone'))
    expect(held).toHaveBeenCalledTimes(6)
  })
})
