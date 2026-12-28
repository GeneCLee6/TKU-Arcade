// Running a turn-based game for a room, with a module that may have a bug. Everything goes through
// shared/games/match.ts, never `reduce` directly, and whatever a module throws stops here: the
// action is refused, the game stays as it was and the room goes on.
import {
  applyAction,
  projectGame,
  startMatch,
  type Match,
  type ReplayStep,
} from '../shared/games/match.ts'
import {
  isGameError,
  type Actor,
  type AnyGameModule,
  type GameError,
  type GameProjection,
  type OptionValues,
  type Seat,
  type SeatId,
  type Viewer,
} from '../shared/games/types.ts'
import type { JsonValue } from '../shared/patch.ts'
import type { CoverableSeat, TimerInfo } from '../shared/protocol.ts'

/**
 * A countdown the game's state asked for, with the time the room gave it. `spent` once it has fired:
 * it stays while the state still lists its id, so that it does not start over (`TimerSpec`).
 */
export type RunningTimer = {
  id: string
  ms: number
  action: JsonValue
  endsAt: number
  spent: boolean
}

/**
 * A running or finished game as storage holds it. Never sent to a browser. With its steps
 * (`saveStep` in worker/room-host.ts, one storage key each) this is everything a replay needs:
 * `replayMatch(module, seats, options, seed, steps)` gives `match` again (e2-t09).
 */
export type StoredGame = {
  gameId: string
  seats: Seat[]
  options: OptionValues
  seed: number
  match: Match<JsonValue>
  /** How many steps have been stored */
  steps: number
  timers: RunningTimer[]
  /**
   * The member who held each seat when the game began (2026-11-22), by seat id: someone who sits in
   * a seat a member left after the game sees it as a spectator, not as that seat. Absent in a game
   * from before, where the seat alone decides as it did
   */
  holders?: Record<string, string>
  /**
   * When the game last changed (2026-11-23): the start, or the last accepted step. A computer seat of
   * a game that times its own moves (`GameModule.botTime`) counts from here, so that waking from
   * hibernation does not start its wait over. Absent in a game from before: the wait counts from
   * when the room looks
   */
  steppedAt?: number
}

export type ActionOutcome =
  | { kind: 'accepted'; game: StoredGame; step: ReplayStep<JsonValue>; over: boolean }
  | { kind: 'refused'; error: GameError }
  | { kind: 'failed' }

function logFailure(module: AnyGameModule, what: string, error: unknown): void {
  // The server's log only; states and actions stay out of it
  console.error(`game ${module.id}: ${what} threw`, error)
}

/**
 * 2026-12-28 (docs/BOARD-PERF.md): the projections made of a state, by viewer, for the room's views
 * (`viewProjection`). A state is never changed once made (`playAction` gives the module a copy), so
 * what it projected to holds for as long as the state lives; the map forgets it with the state.
 */
const projected = new WeakMap<object, { module: AnyGameModule; byViewer: Map<Viewer, GameProjection | null> }>()

function projectionsOf(module: AnyGameModule, state: JsonValue): Map<Viewer, GameProjection | null> | null {
  if (typeof state !== 'object' || state === null) return null
  const known = projected.get(state)
  if (known?.module === module) return known.byViewer
  const byViewer = new Map<Viewer, GameProjection | null>()
  projected.set(state, { module, byViewer })
  return byViewer
}

/**
 * Every viewer of this game once, so a position no one can be shown is never stored. Kept for the
 * room's views of the state (`viewProjection`), which then need not project it again
 */
function projectAll(module: AnyGameModule, game: StoredGame): void {
  const state = game.match.state
  const made = new Map<Viewer, GameProjection>()
  for (const seat of game.seats) made.set(seat.id, projectGame(module, state, seat.id))
  made.set('spectator', projectGame(module, state, 'spectator'))
  // Only once all of them are made: a module that throws for one leaves nothing behind
  const byViewer = projectionsOf(module, state)
  if (byViewer) for (const [viewer, projection] of made) byViewer.set(viewer, projection)
}

/**
 * What `state` asks for: an id already running keeps its time, a new one starts now, any other stops.
 * At least 1 ms, so that a timer started while timers fire is never due in the same round.
 */
function nextTimers(
  module: AnyGameModule,
  state: JsonValue,
  running: readonly RunningTimer[],
  now: number,
): RunningTimer[] {
  if (module.isOver(state)) return []
  return (module.timers?.(state) ?? []).map(({ id, ms, action }) => {
    const known = running.find((timer) => timer.id === id)
    return known
      ? { ...known, action }
      : { id, ms, action, endsAt: now + Math.max(ms, 1), spent: false }
  })
}

/** The timer that should fire first at `now`, if any */
export function dueTimer(game: StoredGame, now: number): RunningTimer | null {
  return (
    game.timers
      .filter((timer) => !timer.spent && timer.endsAt <= now)
      .sort((a, b) => a.endsAt - b.endsAt)[0] ?? null
  )
}

/** `game` with this timer spent, whatever its action then does */
export function spendTimer(game: StoredGame, id: string): StoredGame {
  return {
    ...game,
    timers: game.timers.map((timer) => (timer.id === id ? { ...timer, spent: true } : timer)),
  }
}

/** When the next timer of this game runs out; null when none is running */
export function nextTimerAt(game: StoredGame): number | null {
  const times = game.timers.filter((timer) => !timer.spent).map((timer) => timer.endsAt)
  return times.length > 0 ? Math.min(...times) : null
}

/** The countdowns as browsers get them: durations, since their clocks disagree */
export function timerInfos(game: StoredGame | null, now: number): TimerInfo[] {
  return (game?.timers ?? [])
    .filter((timer) => !timer.spent)
    .map((timer) => ({
      id: timer.id,
      remainingMs: Math.max(timer.endsAt - now, 0),
      totalMs: timer.ms,
    }))
}

/** The new game, or null when the module could not start one or could not show the result */
export function beginGame(
  module: AnyGameModule,
  seats: Seat[],
  options: OptionValues,
  seed: number,
  now: number,
): StoredGame | null {
  try {
    const match = startMatch(module, seats, options, seed)
    const game: StoredGame = {
      gameId: module.id,
      seats,
      options,
      seed,
      match,
      steps: 0,
      timers: nextTimers(module, match.state, [], now),
      steppedAt: now,
    }
    projectAll(module, game)
    return game
  } catch (error) {
    logFailure(module, 'start', error)
    return null
  }
}

/**
 * What `actor`'s action does to `game`, which is untouched in every case: the module works on a
 * copy, so even a module that changes its state and then throws leaves nothing behind.
 */
export function playAction(
  module: AnyGameModule,
  game: StoredGame,
  action: JsonValue,
  actor: Actor,
  now: number,
): ActionOutcome {
  try {
    const match = applyAction(module, structuredClone(game.match), action, actor)
    if (isGameError(match)) return { kind: 'refused', error: match }
    const next: StoredGame = {
      ...game,
      match,
      steps: game.steps + 1,
      timers: nextTimers(module, match.state, game.timers, now),
      steppedAt: now,
    }
    projectAll(module, next)
    return {
      kind: 'accepted',
      game: next,
      step: { actor, action },
      over: module.isOver(match.state),
    }
  } catch (error) {
    logFailure(module, 'action', error)
    return { kind: 'failed' }
  }
}

/**
 * What the room can do for `seat` if the game is waiting for it; null when it is not, or when the
 * module cannot say. `proxy` holds the actions a random one can be picked from.
 */
export function coverOptions(
  module: AnyGameModule,
  game: StoredGame,
  seat: SeatId,
): { skip: JsonValue | null; proxy: JsonValue[] } | null {
  try {
    const legal = module.legalActions(game.match.state, seat)
    if (legal.length === 0) return null
    return {
      skip: module.skipAction?.(game.match.state, seat) ?? null,
      proxy: module.meta.proxyTurns ? (module.proxyActions?.(game.match.state, seat) ?? legal) : [],
    }
  } catch (error) {
    logFailure(module, 'cover', error)
    return null
  }
}

/**
 * The seats the game is waiting for whose player is absent or gone (`vacated`), and what the host
 * can do for each. 2026-12-22: a seat with legal actions but neither a skip nor a proxy is the game
 * standing still only when nothing else moves it on: no countdown running (the end of a round in
 * tiles, wasabi, secret-scroll moves on by itself) and no other seat present with a move of its own
 * (word-bridge's setup: anyone there may begin). Otherwise listing it would tell the host the game
 * cannot go on (`room.cover.cannotContinue`) when it is only between rounds
 */
export function coverableSeats(
  module: AnyGameModule,
  game: StoredGame,
  vacated: (seat: SeatId) => boolean,
): CoverableSeat[] {
  const coverable: CoverableSeat[] = []
  let othersMove: boolean | null = null
  for (const { id: seat } of game.seats) {
    if (!vacated(seat)) continue
    const options = coverOptions(module, game, seat)
    if (!options) continue
    const skip = options.skip !== null
    const proxy = options.proxy.length > 0
    if (!skip && !proxy) {
      if (game.timers.some((timer) => !timer.spent)) continue
      othersMove ??= game.seats.some(
        (other) => !vacated(other.id) && hasMoves(module, game, other.id),
      )
      if (othersMove) continue
    }
    coverable.push({ seat, skip, proxy })
  }
  return coverable
}

function hasMoves(module: AnyGameModule, game: StoredGame, seat: SeatId): boolean {
  try {
    return module.legalActions(game.match.state, seat).length > 0
  } catch (error) {
    logFailure(module, 'cover', error)
    return false
  }
}

/**
 * `projectFor`, for the views the room sends (RoomHost.viewBuilder) and nothing else: the same object
 * comes back for the same state and viewer, so whoever reads it must leave it as it is. Not for a
 * computer policy, which is handed its view and might change it
 */
export function viewProjection(
  module: AnyGameModule | null,
  game: StoredGame,
  viewer: Viewer,
): GameProjection | null {
  if (!module) return null
  const byViewer = projectionsOf(module, game.match.state)
  if (byViewer?.has(viewer)) return byViewer.get(viewer) as GameProjection | null
  const projection = projectFor(module, game, viewer)
  byViewer?.set(viewer, projection)
  return projection
}

/** All `viewer` gets to know of the game; null if the module cannot say (never the raw state) */
export function projectFor(
  module: AnyGameModule | null,
  game: StoredGame,
  viewer: Viewer,
): GameProjection | null {
  if (!module) return null
  try {
    return projectGame(module, game.match.state, viewer)
  } catch (error) {
    logFailure(module, 'view', error)
    return null
  }
}
