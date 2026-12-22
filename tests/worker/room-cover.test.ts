// 2026-12-22: which seats the host is told the game waits for (RoomView.coverable), on the real
// rules. A seat with legal actions but neither a skip nor a proxy shows "the game cannot go on"
// (CoverSection's room.cover.cannotContinue): that must only be when nothing else moves the game on,
// not between rounds (a countdown) nor while others present can move it on themselves
import { describe, expect, it } from 'vitest'
import { getGame } from '../../shared/games/index.ts'
import { applyAction, makeSeats, startMatch, type Match } from '../../shared/games/match.ts'
import { defaultOptions } from '../../shared/games/options.ts'
import { createRng } from '../../shared/games/rng.ts'
import { isGameError, type AnyGameModule, type SeatId } from '../../shared/games/types.ts'
import type { JsonValue } from '../../shared/patch.ts'
import { coverableSeats, type StoredGame } from '../../worker/room-turn.ts'

type State = JsonValue & { phase?: string }

/** A game played with random legal actions (and its countdowns when nobody can move) until `until` */
function reach(id: string, until: (state: State) => boolean, seed = 1, over: Record<string, unknown> = {}) {
  const module = getGame(id) as AnyGameModule
  const count = Math.min(module.meta.maxPlayers, Math.max(module.meta.minPlayers, 3))
  const seats = makeSeats(count)
  const options = { ...defaultOptions(module.options), ...over } as StoredGame['options']
  let match: Match<JsonValue> = startMatch(module, seats, options, seed)
  const rng = createRng(seed)
  for (let step = 0; !until(match.state as State); step++) {
    if (step > 20_000) throw new Error(`${id}: never got there`)
    const moves = seats.flatMap(({ id: seat }) =>
      module.legalActions(match.state, seat).map((action) => ({ seat: seat as SeatId | 'system', action })),
    )
    const timer = module.timers?.(match.state)[0]
    const move = moves.length > 0 ? rng.pick(moves) : timer ? { seat: 'system' as const, action: timer.action } : null
    if (!move) throw new Error(`${id}: stuck`)
    const next = applyAction(module, match, move.action, move.seat)
    if (!isGameError(next)) match = next
  }
  return { module, game: stored(module, match, count, options) }
}

/** As the room keeps it, with the countdowns the state asks for running */
function stored(
  module: AnyGameModule,
  match: Match<JsonValue>,
  count: number,
  options: StoredGame['options'],
): StoredGame {
  return {
    gameId: module.id,
    seats: makeSeats(count),
    options,
    seed: 1,
    match,
    steps: 0,
    timers: (module.timers?.(match.state) ?? []).map((timer) => ({
      id: timer.id,
      ms: timer.ms,
      action: timer.action,
      endsAt: 60_000,
      spent: false,
    })),
  }
}

const stuck = (list: ReturnType<typeof coverableSeats>) => list.filter((one) => !one.skip && !one.proxy)

describe('coverable seats between rounds', () => {
  it.each([
    ['tiles', 'scored'],
    ['wasabi', 'roundEnd'],
    ['secret-scroll', 'roundEnd'],
  ])('%s at %s: a countdown moves it on, so not "cannot go on"', (id, phase) => {
    // More than one round (tiles plays one by default, and then it is over)
    const { module, game } = reach(id, (state) => state.phase === phase, 1, id === 'tiles' ? { rounds: 3 } : {})
    expect(game.timers.length).toBeGreaterThan(0)
    expect(stuck(coverableSeats(module, game, (seat) => seat === 0))).toEqual([])
    // Nor once the countdown is spent, while the others there can press on themselves
    const spent = { ...game, timers: game.timers.map((timer) => ({ ...timer, spent: true })) }
    expect(stuck(coverableSeats(module, spent, (seat) => seat === 0))).toEqual([])
  })

  // 8b: a giver's `accept` of a wrong guess has no skip, but the guesser there may go on (`next`)
  it('clue-clash at the reveal of a wrong guess: a giver gone is not "cannot go on"', () => {
    const module = getGame('clue-clash') as AnyGameModule
    const accepts = (state: State) =>
      state.phase === 'reveal' &&
      [0, 1, 2].some((seat) =>
        module.legalActions(state, seat).some((action) => (action as { type?: string }).type === 'accept'),
      )
    const { game } = reach('clue-clash', accepts)
    const giver = game.seats.find(({ id }) =>
      module.legalActions(game.match.state, id).some((action) => (action as { type?: string }).type === 'accept'),
    )!.id
    expect(game.timers).toEqual([])
    expect(stuck(coverableSeats(module, game, (seat) => seat === giver))).toEqual([])
  })

  it('word-bridge at setup: anyone present may begin, so not "cannot go on"', () => {
    const { module, game } = reach('word-bridge', (state) => state.phase === 'setup')
    expect(stuck(coverableSeats(module, game, (seat) => seat === 0))).toEqual([])
  })
})

describe('coverable seats where the game does wait', () => {
  it('tic-tac-toe: the absent player to move still cannot be covered, and says so', () => {
    const module = getGame('tictactoe') as AnyGameModule
    const options = defaultOptions(module.options)
    const match = startMatch(module, makeSeats(2), options, 1)
    const game = stored(module, match, 2, options)
    const toMove = [0, 1].find((seat) => module.legalActions(match.state, seat).length > 0)!
    expect(coverableSeats(module, game, (seat) => seat === toMove)).toEqual([
      { seat: toMove, skip: false, proxy: false },
    ])
    // The other one gone instead: it is not waited for
    expect(coverableSeats(module, game, (seat) => seat !== toMove)).toEqual([])
  })

  it('lists a seat the host can skip whatever else runs (tiles at play)', () => {
    const { module, game } = reach('tiles', (state) => state.phase === 'play')
    const toMove = game.seats.find(({ id }) => module.legalActions(game.match.state, id).length > 0)!.id
    expect(coverableSeats(module, game, (seat) => seat === toMove)).toEqual([
      expect.objectContaining({ seat: toMove, skip: true }),
    ])
  })
})
