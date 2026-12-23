// 2026-12-23 (docs/KART-PERF.md §65): the kart's pages warm the browser's audio service when they are
// up (lib/audio.ts `warmAudio`): /kart's single-player modes have no room's social layer to do it
import { render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const warmAudio = vi.hoisted(() => vi.fn())
vi.mock('../../src/lib/audio.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/audio.ts')>()),
  warmAudio,
}))

import { useKartAudioUnlock } from '../../src/kart/audio/unlock.ts'

function Page() {
  useKartAudioUnlock()
  return null
}

afterEach(() => {
  vi.unstubAllGlobals()
  warmAudio.mockClear()
})

describe("the kart's pages", () => {
  it('warm the audio service when they are up, and make no context', () => {
    const made = vi.fn()
    vi.stubGlobal('AudioContext', class { constructor() { made() } })
    render(<Page />)
    expect(warmAudio).toHaveBeenCalledTimes(1)
    expect(warmAudio).toHaveBeenCalledWith(true)
    expect(made).not.toHaveBeenCalled()
  })
})
