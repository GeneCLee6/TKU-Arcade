// 2026-12-29 (docs/KART-PERF.md §81): the online races' "updated N s ago" ticks on its own; the page
// with its list of rooms does not render again each second for it
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RoomListing } from '../../shared/protocol.ts'
import { setLanguage } from '../../src/i18n/t.ts'
import { RouterContext, type RouterValue } from '../../src/lib/useRouter.ts'
import OnlineView from '../../src/kart/online/OnlineView.tsx'

vi.mock('../../src/kart/audio/useMenuMusic.ts', () => ({ useMenuMusic: () => {} }))

// Each room row asks its state once per render: counted, the rows' renders
const rowRenders = vi.hoisted(() => ({ count: 0 }))
vi.mock('../../src/kart/online/roomList.ts', async (original) => {
  const actual = await original<typeof import('../../src/kart/online/roomList.ts')>()
  return {
    ...actual,
    roomState: (room: RoomListing) => {
      rowRenders.count++
      return actual.roomState(room)
    },
  }
})

const room = (id: string): RoomListing => ({
  id,
  gameId: 'kart',
  host: `Host${id}`,
  seated: 2,
  maxSeats: 8,
  createdAt: 1,
  options: { track: 'harbour', mode: 'items', teams: 'solo', laps: 3 },
})

beforeEach(() => {
  setLanguage('en')
  // Only the age's clock: the fetch and the queries' own waits run as ever
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('OnlineView, the age of a polled list', () => {
  it('ticks each second without rendering the rooms again', async () => {
    vi.stubGlobal('WebSocket', undefined)
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ rooms: [room('aaaaaaaaaa'), room('bbbbbbbbbb')] })))
    const router = { location: { pathname: '/kart', search: '?online', hash: '' }, navigate: vi.fn() } as unknown as RouterValue
    render(
      <RouterContext.Provider value={router}>
        <OnlineView onExit={() => {}} />
      </RouterContext.Provider>,
    )
    expect(await screen.findAllByTestId('kart-online-room')).toHaveLength(2)
    const updated = screen.getByTestId('kart-online-updated')
    expect(updated.textContent).toMatch(/\b0\b/)
    const before = rowRenders.count

    act(() => void vi.advanceTimersByTime(3_000))

    expect(updated.textContent).toMatch(/\b3\b/)
    expect(rowRenders.count).toBe(before)
  })
})
