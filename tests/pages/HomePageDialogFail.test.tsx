// 2026-12-23 (docs/BOARD-PERF.md §27): the nickname dialog's code that cannot load leaves the lobby up,
// says so in a toast, and the next "New room" tries again
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../../src/components/Toast.tsx'
import { initLanguage } from '../../src/i18n/t.ts'
import { MemoryRouter, Route, Routes } from '../../src/lib/router.tsx'
import { HomePage } from '../../src/pages/HomePage.tsx'

vi.mock('../../src/lib/roomChunk.ts', () => ({ prefetchRoom: vi.fn(), roomChunk: vi.fn() }))

// The dialog's chunk does not come: every import of it fails (offline, or gone after a deploy)
let dialogImports = 0
vi.mock('../../src/components/NicknameDialog.tsx', () => {
  dialogImports += 1
  throw new Error('Failed to fetch dynamically imported module: /assets/NicknameDialog.js')
})

const FAILED = "Couldn't open the nickname box. Check your connection and try again."

beforeAll(
  () => Promise.all([import('../../src/components/PublicRooms.tsx'), import('../../src/components/QuickPlay.tsx')]),
  60_000,
)

beforeEach(() => {
  localStorage.clear()
  initLanguage()
  vi.stubGlobal('WebSocket', undefined)
  vi.stubGlobal('fetch', (url: string) =>
    Promise.resolve(url === '/api/flags' ? Response.json({ disabled: [] }) : Response.json({ rooms: [] })),
  )
  // A lazy that fails is logged by React: not this test's concern
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const newRoom = () =>
  within(screen.getByRole('heading', { level: 3, name: 'Promotion' }).closest('li')!).getByRole('button', {
    name: 'New room',
  })

describe('the nickname dialog that cannot load', () => {
  it('leaves the lobby up and says so; the next New room tries again', async () => {
    render(
      <ToastProvider>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route path="/" element={<HomePage />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>,
    )
    fireEvent.click(newRoom())
    expect(await screen.findByText(FAILED)).toBeInTheDocument()
    // Still the lobby, no dialog, its buttons in use
    expect(screen.getByRole('heading', { level: 3, name: 'Promotion' })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(newRoom()).toBeEnabled()

    const before = dialogImports
    fireEvent.click(newRoom())
    await waitFor(() => expect(screen.getAllByText(FAILED).length).toBeGreaterThanOrEqual(1))
    await waitFor(() => expect(dialogImports).toBeGreaterThan(before))
    expect(screen.getByRole('heading', { level: 3, name: 'Promotion' })).toBeInTheDocument()
  })
})
