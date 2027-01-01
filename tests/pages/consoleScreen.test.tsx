import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// 2027-01-01: who gets the console layouts (src/components/console/consoleQuery.ts): a big screen
// with a mouse, never a touch screen; every part asks the same; and the lobby's nickname dialog
// stays as it is when the window crosses that size
const media = vi.hoisted(() => {
  const asked: string[] = []
  const listeners = new Map<string, Set<() => void>>()
  const state = { wide: false }
  const isConsole = (query: string) => query.includes('min-width: 1200px')
  window.matchMedia = ((query: string) => {
    asked.push(query)
    return {
      media: query,
      get matches() {
        return isConsole(query) && state.wide
      },
      addEventListener: (_: string, listener: () => void) => {
        if (!listeners.has(query)) listeners.set(query, new Set())
        listeners.get(query)!.add(listener)
      },
      removeEventListener: (_: string, listener: () => void) => listeners.get(query)?.delete(listener),
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    } as unknown as MediaQueryList
  }) as typeof window.matchMedia
  const setWide = (wide: boolean) => {
    state.wide = wide
    for (const [query, each] of listeners) if (isConsole(query)) for (const listener of each) listener()
  }
  return { asked, setWide }
})

import { CONSOLE_QUERY } from '../../src/components/console/consoleQuery.ts'
import { ToastProvider } from '../../src/components/Toast.tsx'
import { initLanguage } from '../../src/i18n/t.ts'
import { MemoryRouter, Route, Routes } from '../../src/lib/router.tsx'
import { HomePage } from '../../src/pages/HomePage.tsx'
import { stubDialog } from '../lib/stubDialog.ts'

const NICKNAME_KEY = 'tku-arcade.nickname'

beforeAll(
  () =>
    Promise.all([
      import('../../src/pages/ConsoleHome.tsx'),
      import('../../src/components/PublicRooms.tsx'),
      import('../../src/components/QuickPlay.tsx'),
      import('../../src/components/GameArt.tsx'),
      import('../../src/components/NicknameDialog.tsx'),
    ]),
  60_000,
)
beforeAll(() => stubDialog())
beforeEach(() => {
  localStorage.clear()
  initLanguage()
  vi.stubGlobal('WebSocket', undefined)
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(url === '/api/flags' ? Response.json({ disabled: [] }) : Response.json({ rooms: [] })),
  )
})
afterEach(() => {
  act(() => media.setWide(false))
  vi.unstubAllGlobals()
})

describe('the console layouts’ screen', () => {
  it('asks for a mouse that can hover as well as the size: a touch screen keeps the pages', () => {
    expect(CONSOLE_QUERY).toContain('(hover: hover)')
    expect(CONSOLE_QUERY).toContain('(pointer: fine)')
    expect(CONSOLE_QUERY).toContain('(min-width: 1200px)')
  })

  it('keeps the nickname dialog open, with what was typed, as the window crosses the size', async () => {
    localStorage.setItem(NICKNAME_KEY, 'Tpyo')
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    const input = await screen.findByRole('textbox', { name: 'Nickname' })
    fireEvent.change(input, { target: { value: 'Typo' } })

    act(() => media.setWide(true))
    expect(await screen.findByTestId('console-home')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Nickname' })).toBe(input)
    expect(input).toHaveValue('Typo')

    act(() => media.setWide(false))
    expect(screen.queryByTestId('console-home')).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Nickname' })).toBe(input)
    expect(input).toHaveValue('Typo')
  })
})

// Last: it loads each part afresh (vi.resetModules)
describe('every console part', () => {
  it.each([
    ['the lobby', () => import('../../src/pages/HomePage.tsx')],
    ['the waiting room, the rules and /me', () => import('../../src/components/console/useConsoleScreen.ts')],
    ['the result', () => import('../../src/components/ResultPanel.tsx')],
  ] as const)('%s asks that one query', async (_, load) => {
    vi.resetModules()
    const before = media.asked.length
    await load()
    const asked = media.asked.slice(before).filter((query) => query.includes('1200px'))
    expect(asked.length).toBeGreaterThan(0)
    expect(new Set(asked)).toEqual(new Set([CONSOLE_QUERY]))
  })
})
