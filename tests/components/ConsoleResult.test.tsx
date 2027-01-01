import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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

function renderResult() {
  const onLeave = vi.fn()
  render(
    <MemoryRouter initialEntries={['/r/room']}>
      <ConsoleResult
        view={view}
        you="Bo"
        result={result}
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
})
