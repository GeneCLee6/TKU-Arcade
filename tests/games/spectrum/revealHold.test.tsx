// 2026-12-28 (docs/BOARD-PERF.md §34): the last round's reveal is a chunk of its own; the result waits
// for it to be here and for its marks to rise, never coming up over a reveal not yet drawn
import { render, screen } from '@testing-library/react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeSeats } from '../../../shared/games/match.ts'
import { createRng } from '../../../shared/games/rng.ts'
import { spectrum } from '../../../shared/games/spectrum/rules.ts'
import type { SpectrumAction, SpectrumOptions, SpectrumState } from '../../../shared/games/spectrum/types.ts'
import { isGameError, type Actor, type GameProjection } from '../../../shared/games/types.ts'
import type { JsonValue } from '../../../shared/patch.ts'
import type { RoomMember, RoomStatus } from '../../../shared/protocol.ts'
import type { RoomParts } from '../../../src/components/GameLayout.tsx'
import { stubDialog } from '../../lib/stubDialog.ts'

// The reveal's chunk, held back until the test lets it come; the ordering's at once
const { gate } = vi.hoisted(() => {
  let open = () => {}
  const promise = new Promise<void>((resolve) => {
    open = resolve
  })
  return { gate: { promise, open: () => open() } }
})
vi.mock('../../../src/games/spectrum/laterParts.ts', async () => {
  const { preload } = await import('../../../src/lib/preload.ts')
  const revealChunk = preload(() => gate.promise.then(() => import('../../../src/games/spectrum/RoundReveal.tsx')))
  const orderChunk = preload(() => import('../../../src/games/spectrum/OrderList.tsx'))
  return {
    revealChunk,
    orderChunk,
    fetchLaterParts: () => {
      void revealChunk.load().catch(() => {})
      void orderChunk.load().catch(() => {})
    },
  }
})

const { default: SpectrumScreen } = await import('../../../src/games/spectrum/SpectrumScreen.tsx')
const { ToastProvider } = await import('../../../src/components/Toast.tsx')
const { MemoryRouter } = await import('../../../src/lib/router.tsx')
const { setLanguage } = await import('../../../src/i18n/t.ts')

const NAMES = ['Al', 'Bo', 'Cy', 'Di']
const OPTIONS: SpectrumOptions = { mode: 'extremes', duplicates: false, twoRounds: false, clock: true }

function act(state: SpectrumState, action: SpectrumAction, actor: Actor): SpectrumState {
  const next = spectrum.reduce(state, action, actor, createRng(3))
  if (isGameError(next)) throw new Error(next.gameError)
  return next
}
const answered = (state: SpectrumState) =>
  state.answerers.reduce(
    (current, answerer, index) =>
      act(current, { type: 'submitAnswer', text: ['rice', 'soup', 'noodles'][index] }, answerer.seat),
    state,
  )
const projection = (state: SpectrumState, seat: number): GameProjection => ({
  view: spectrum.view(state, seat) as unknown as JsonValue,
  legal: spectrum.legalActions(state, seat) as unknown as JsonValue[],
  over: spectrum.isOver(state),
  result: spectrum.isOver(state) ? spectrum.result(state) : null,
  chatLocked: spectrum.chatLocked?.(state) ?? false,
})
const member = (id: string, seat: number): RoomMember => ({
  id,
  name: id,
  seat,
  ready: false,
  host: seat === 0,
  online: true,
  absent: false,
})
const parts = (status: RoomStatus): RoomParts => ({
  view: {
    room: { id: 'room', gameId: 'spectrum', status, options: {}, minPlayers: 4, maxSeats: 11 },
    members: Object.fromEntries(NAMES.map((name, seat) => [name, member(name, seat)])),
    game: null,
    coverable: [],
  },
  you: 'Al',
  timers: [],
  onSit: vi.fn(),
  onCover: vi.fn(),
  onKick: vi.fn(),
  onTransfer: vi.fn(),
  onDissolve: vi.fn(),
  onReopen: vi.fn(),
  onRematch: vi.fn(),
  act: vi.fn(),
})
const screenOf = (state: SpectrumState) => {
  const room = parts(spectrum.isOver(state) ? 'ended' : 'playing')
  const game = projection(state, 0)
  return (
    <MemoryRouter>
      <ToastProvider>
        <SpectrumScreen room={{ ...room, view: { ...room.view, game } }} game={game} />
      </ToastProvider>
    </MemoryRouter>
  )
}

beforeAll(() => stubDialog())
beforeEach(() => setLanguage('en'))

describe('the last reveal', () => {
  it('holds the result until the reveal is here and its marks have risen', async () => {
    let state = spectrum.init(makeSeats(4), OPTIONS, createRng(7))
    state = act(state, { type: 'chooseTopic', id: (state.card ?? [])[0].id }, state.guesser)
    for (let round = 1; round <= 4; round++) {
      state = answered(state)
      if (round === 4) break
      const [first, second] = state.answerers
      state = act(state, { type: 'guessExtremes', max: first.seat, min: second.seat }, state.guesser)
      state = act(state, { type: 'next' }, state.guesser)
      state = act(state, { type: 'chooseTopic', id: (state.card ?? [])[0].id }, state.guesser)
    }
    // The last guess seen arriving: the reveal rises, the result waits
    const { rerender } = render(screenOf(state))
    const [first, second] = state.answerers
    state = act(state, { type: 'guessExtremes', max: first.seat, min: second.seat }, state.guesser)
    expect(spectrum.isOver(state)).toBe(true)
    rerender(screenOf(state))
    // Longer than the marks take to rise: still held, for the reveal is not here
    await new Promise((resolve) => setTimeout(resolve, 2_000))
    expect(screen.queryByTestId('round-reveal')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Results' })).not.toBeInTheDocument()
    gate.open()
    expect(await screen.findByTestId('round-reveal')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Results' })).not.toBeInTheDocument()
    expect(await screen.findByRole('region', { name: 'Results' }, { timeout: 4_000 })).toBeInTheDocument()
  }, 15_000)
})
