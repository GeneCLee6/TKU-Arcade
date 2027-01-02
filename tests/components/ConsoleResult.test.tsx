import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameResult } from '../../shared/games/types.ts'
import type { RoomMember, RoomView } from '../../shared/protocol.ts'
import ConsoleResult from '../../src/components/console/ConsoleResult.tsx'
import { setLanguage } from '../../src/i18n/t.ts'
import { MemoryRouter } from '../../src/lib/router.tsx'
import { stubDialog } from '../lib/stubDialog.ts'

// 2027-01-01: the console result's way back to the lobby (src/components/console/ConsoleResult.tsx)
// leaves the room only on a plain click, as the narrow screen's BackButton does

const member = (id: string, seat: number, host = false): RoomMember => ({
  id,
  name: id,
  seat,
  ready: false,
  host,
  online: true,
  absent: false,
})

const view: RoomView = {
  room: { id: 'room', gameId: 'promotion', status: 'ended', options: {}, minPlayers: 2, maxSeats: 6 },
  members: { Al: member('Al', 0, true), Bo: member('Bo', 1) },
  game: null,
  coverable: [],
}

const result: GameResult = {
  summary: { key: 'games.promotion.result.turnLimit', params: { rounds: 10 } },
  standings: [
    { seat: 1, rank: 1, score: 12, note: { key: 'games.promotion.note.official', params: { rolls: 9 } } },
    { seat: 0, rank: 2, score: 3, note: { key: 'games.promotion.note.student', params: { rolls: 9 } } },
  ],
}

beforeAll(() => stubDialog())
beforeEach(() => setLanguage('en'))
afterEach(cleanup)

function renderResult(shown: GameResult = result) {
  const onLeave = vi.fn()
  render(
    <MemoryRouter initialEntries={['/r/room']}>
      <ConsoleResult
        view={view}
        you="Bo"
        result={shown}
        onRematch={() => {}}
        onReopen={() => {}}
        onDissolve={() => {}}
        onLeave={onLeave}
      />
    </MemoryRouter>,
  )
  return { onLeave, back: screen.getByRole('link', { name: 'Back to the lobby' }) }
}

describe('the console result', () => {
  it.each([{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { button: 1 }])(
    'a click with %o opens the lobby elsewhere and stays in the room',
    (modifier) => {
      const { onLeave, back } = renderResult()
      fireEvent.click(back, modifier)
      expect(onLeave).not.toHaveBeenCalled()
    },
  )

  it('a plain click leaves the room', () => {
    const { onLeave, back } = renderResult()
    fireEvent.click(back)
    expect(onLeave).toHaveBeenCalledTimes(1)
  })

  // 2027-01-02: equal places share the first (the games' standings rank 1, 1, 3): each is a winner
  it('a tie for first: both rows stand out as winners, both #1', () => {
    renderResult({
      ...result,
      standings: [
        { seat: 0, rank: 1, score: 5, note: { key: 'games.promotion.note.student', params: { rolls: 9 } } },
        { seat: 1, rank: 1, score: 5, note: { key: 'games.promotion.note.student', params: { rolls: 9 } } },
      ],
    })
    const rows = screen.getAllByRole('listitem')
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row).toHaveAttribute('data-top')
      expect(within(row).getByText('Winner')).toBeInTheDocument()
      expect(within(row).getByText('#1')).toBeInTheDocument()
    }
  })

  it('one winner: only the first row stands out', () => {
    renderResult()
    const [first, second] = screen.getAllByRole('listitem')
    expect(first).toHaveAttribute('data-top')
    expect(within(first).getByText('Winner')).toBeInTheDocument()
    expect(second).not.toHaveAttribute('data-top')
    expect(within(second).queryByText('Winner')).toBeNull()
    expect(within(second).getByText('#2')).toBeInTheDocument()
  })
})
