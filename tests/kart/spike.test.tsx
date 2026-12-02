import { render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { KART_MESSAGES } from '../../shared/kart/i18n.ts'
import { App } from '../../src/App.tsx'
import { setLanguage, translate } from '../../src/i18n/t.ts'

// 2026-12-01: the spike's chunk (the race's engine) loaded once here, where loading may take as
// long as a busy machine needs: the route's test then waits on the page, not on the module (its 4 s
// ran out in full runs, and it took 0.8 s alone)
beforeAll(() => import('../../src/kart/SpikePage.tsx'), 60_000)

beforeEach(() => {
  localStorage.clear()
  setLanguage('en')
})

afterEach(() => {
  vi.restoreAllMocks()
  window.history.pushState({}, '', '/')
})

describe('the spike route', () => {
  it('says so in words when there is no WebGL, in either language', async () => {
    // jsdom has no WebGL, like a browser with it turned off
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    window.history.pushState({}, '', '/kart/spike')
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      KART_MESSAGES.en['kart.spike.noWebgl'],
    )

    expect(screen.getByRole('link', { name: 'Back to the lobby' })).toHaveAttribute('href', '/')

    setLanguage('zh-TW')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      KART_MESSAGES['zh-TW']['kart.spike.noWebgl'],
    )
  })

  it('leaves no way to it from the lobby', () => {
    window.history.pushState({}, '', '/')
    render(<App />)
    const addresses = screen.queryAllByRole('link').map((link) => link.getAttribute('href'))
    // The kart card links to the time trial (/kart), never to the spike
    expect(addresses.filter((address) => address?.includes('kart/spike'))).toEqual([])
  })

  // e8-t14: /kart is the time trial now; only an address under it that is not a page is unknown
  it('leaves an unknown address under /kart unknown', async () => {
    window.history.pushState({}, '', '/kart/nothing-here')
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument()
  })

  it('has its strings once the chunk has loaded', async () => {
    await import('../../src/kart/SpikePage.tsx')
    expect(translate('zh-TW', 'kart.spike.title')).toBe(KART_MESSAGES['zh-TW']['kart.spike.title'])
  })
})
