// 2026-12-28 (docs/BOARD-PERF.md §7): how long the room takes over one action, from the message in
// to the last patch out (its JSON text made, as RoomDO sends it), in whole games played by random legal
// moves: 6 seats and 2 spectators. Run the same script in two checkouts by turns to compare them.
//
//   node --experimental-strip-types scripts/room-cpu.ts --games palace,holdem --rounds 30
import { getGame } from '../shared/games/index.ts'
import { createRng } from '../shared/games/rng.ts'
import type { AnyGameModule, GameProjection } from '../shared/games/types.ts'
import { applyPatch, type JsonValue } from '../shared/patch.ts'
import { PROTOCOL_VERSION, type RoomView, type ServerMessage } from '../shared/protocol.ts'
import { RoomHost } from '../worker/room-host.ts'

const arg = (name: string, fallback: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at >= 0 ? (process.argv[at + 1] ?? fallback) : fallback
}
const GAMES = arg('games', 'palace,holdem').split(',')
const ROUNDS = Number(arg('rounds', '30'))
const SEATS = Number(arg('seats', '6'))
const SPECTATORS = Number(arg('spectators', '2'))

type Person = { conn: string; view: RoomView | null }

/** One whole game; the time each accepted action took, ms */
function oneGame(gameId: string, seed: number): number[] {
  const module = getGame(gameId) as AnyGameModule
  let clock = 50_000
  let nextId = 0
  const people = new Map<string, Person>()
  const sent: [string, string][] = []
  const deliver = () => {
    for (const [conn, text] of sent.splice(0)) {
      const person = people.get(conn)
      if (!person) continue
      const parsed = JSON.parse(text) as ServerMessage
      if (parsed.t === 'welcome' || parsed.t === 'snapshot') person.view = parsed.state
      else if (parsed.t === 'patch') person.view = applyPatch(person.view as JsonValue, parsed.ops) as RoomView
    }
  }
  const host = new RoomHost({
    sockets: {
      // As RoomDO: one JSON text per socket. The pages read them after the clock stops
      send: (conn, message) => sent.push([conn, JSON.stringify(message)]),
      close: () => {},
    },
    storage: {
      saveRoom: () => {},
      saveMembers: () => {},
      saveRev: () => {},
      saveGame: () => {},
      saveStep: () => {},
      dropSteps: () => {},
      saveChat: () => {},
      dropChat: () => {},
      clearAll: () => {},
      savePasswordFails: () => {},
    },
    games: (id) => getGame(id),
    now: () => clock,
    newMemberId: () => `member-${++nextId}`,
    newToken: () => `token-${nextId}`.padEnd(43, '_'),
    newSeed: () => seed,
    gameEnabled: () => true,
  })
  host.create('abcdefghij', gameId, undefined)
  const join = (name: string): Person => {
    host.admit(String(PROTOCOL_VERSION))
    const person: Person = { conn: `conn-${people.size + 1}`, view: null }
    people.set(person.conn, person)
    host.opened(person.conn, clock, null, null)
    host.message(person.conn, JSON.stringify({ t: 'join', name, token: null }))
    deliver()
    return person
  }
  const seats = Math.min(module.meta.maxPlayers, SEATS)
  const seated = Array.from({ length: seats }, (_, i) => join(`P${i}`))
  for (const person of seated) host.message(person.conn, JSON.stringify({ t: 'ready', ready: true }))
  host.message(seated[0].conn, JSON.stringify({ t: 'start' }))
  deliver()
  for (let i = 0; i < SPECTATORS; i++) join(`S${i}`)
  const rng = createRng(seed)
  const times: number[] = []
  for (let turn = 0; turn < 2_000; turn++) {
    const game = seated[0].view?.game as GameProjection | null | undefined
    if (!game || game.over) break
    const movers = seated.filter((person) => ((person.view?.game as GameProjection | null)?.legal.length ?? 0) > 0)
    if (movers.length === 0) {
      clock += 5_000
      host.sweep()
      deliver()
      continue
    }
    const mover = rng.pick(movers)
    const legal = (mover.view?.game as GameProjection | null)?.legal ?? []
    const raw = JSON.stringify({ t: 'action', action: rng.pick(legal) })
    const start = performance.now()
    host.message(mover.conn, raw)
    times.push(performance.now() - start)
    deliver()
    clock += 500
  }
  return times
}

const quantile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]

for (const gameId of GAMES) {
  // Warm the JIT up first, then measure
  for (let i = 0; i < 3; i++) oneGame(gameId, 900 + i)
  const all: number[] = []
  for (let round = 0; round < ROUNDS; round++) all.push(...oneGame(gameId, 1 + round))
  const sorted = [...all].sort((a, b) => a - b)
  const mean = all.reduce((sum, t) => sum + t, 0) / all.length
  console.log(
    JSON.stringify({
      game: gameId,
      actions: all.length,
      meanMs: +mean.toFixed(4),
      p50Ms: +quantile(sorted, 0.5).toFixed(4),
      p90Ms: +quantile(sorted, 0.9).toFixed(4),
      p99Ms: +quantile(sorted, 0.99).toFixed(4),
    }),
  )
}
