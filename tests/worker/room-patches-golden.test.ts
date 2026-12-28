// 2026-12-28 (docs/BOARD-PERF.md §38): every message the room sends, byte for byte, over whole games
// of every board game, with spectators, chat, an emote, a computer player, a drop and a return, and
// the clock running timers out. The fingerprints were taken from main before the room stopped
// projecting and diffing the same view more than once (`viewProjection`, the shared diffs in
// `RoomHost.change`): a change to what goes on the wire changes them.
import { describe, expect, it } from 'vitest'
import { GAME_IDS, getGame } from '../../shared/games/index.ts'
import { createRng } from '../../shared/games/rng.ts'
import type { AnyGameModule, GameProjection } from '../../shared/games/types.ts'
import { applyPatch, type JsonValue } from '../../shared/patch.ts'
import { PROTOCOL_VERSION, type RoomView, type ServerMessage } from '../../shared/protocol.ts'
import { RoomHost } from '../../worker/room-host.ts'

const ROOM_ID = 'abcdefghij'

/** FNV-1a over every message, in the order sent, with its socket */
class Fingerprint {
  private hash = 0x811c9dc5
  count = 0
  bytes = 0

  add(text: string) {
    this.count++
    this.bytes += text.length
    for (let i = 0; i < text.length; i++) {
      this.hash ^= text.charCodeAt(i)
      this.hash = Math.imul(this.hash, 0x01000193) >>> 0
    }
  }

  get value() {
    return `${this.hash.toString(16).padStart(8, '0')}:${this.count}:${this.bytes}`
  }
}

type Person = { conn: string; token: string; view: RoomView | null; you: string }

function playGame(gameId: string, players: number, withBot: boolean): string {
  let clock = 50_000
  let nextId = 0
  let nextConn = 0
  const print = new Fingerprint()
  const people = new Map<string, Person>()
  const host: RoomHost = new RoomHost({
    sockets: {
      send: (conn, message) => {
        const text = JSON.stringify(message)
        print.add(`${conn} ${text}`)
        const person = people.get(conn)
        if (!person) return
        const parsed = JSON.parse(text) as ServerMessage
        if (parsed.t === 'welcome') {
          person.token = parsed.token
          person.you = parsed.you
        }
        if (parsed.t === 'welcome' || parsed.t === 'snapshot') person.view = parsed.state
        else if (parsed.t === 'patch') {
          person.view = applyPatch(person.view as JsonValue, parsed.ops) as RoomView
        }
      },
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
    newSeed: () => 4242,
    gameEnabled: () => true,
  })
  expect(host.create(ROOM_ID, gameId, undefined)).toBe(true)
  const join = (name: string, token: string | null = null): Person => {
    expect(host.admit(String(PROTOCOL_VERSION))).toEqual({ ok: true })
    const conn = `conn-${++nextConn}`
    const person: Person = { conn, token: '', view: null, you: '' }
    people.set(conn, person)
    host.opened(conn, clock, null, null)
    host.message(conn, JSON.stringify({ t: 'join', name, token }))
    return person
  }
  const send = (person: Person, message: unknown) => host.message(person.conn, JSON.stringify(message))

  const seated: Person[] = []
  for (let i = 0; i < players; i++) seated.push(join(`P${i}`))
  if (withBot) send(seated[0], { t: 'add_bot', level: 'normal' })
  for (const person of seated) send(person, { t: 'ready', ready: true })
  send(seated[0], { t: 'start' })
  const watcher = join('Watcher')

  const rng = createRng(7)
  let away: Person | null = null
  for (let turn = 0; turn < 400; turn++) {
    const game = seated[0].view?.game as GameProjection | null | undefined
    if (!game || game.over) break
    if (turn === 5) send(seated[1], { t: 'chat', text: `hello ${turn}` })
    if (turn === 7) send(watcher, { t: 'react', reaction: 1 })
    if (turn === 9) join('Late')
    if (turn === 11) {
      away = seated[1]
      host.closed(away.conn)
      people.delete(away.conn)
    }
    if (turn === 14 && away) {
      const back = join('P1', away.token)
      seated[1] = back
      away = null
    }
    const movers = seated.filter((person) => {
      const projection = person.view?.game as GameProjection | null | undefined
      return person !== away && people.has(person.conn) && (projection?.legal.length ?? 0) > 0
    })
    if (movers.length === 0) {
      // Nobody can move: the clock (a timer, a computer player's think) moves the game on
      clock += 5_000
      host.sweep()
      continue
    }
    const mover = rng.pick(movers)
    const legal = (mover.view?.game as GameProjection | null)?.legal ?? []
    send(mover, { t: 'action', action: rng.pick(legal) })
    clock += 700
    if (turn % 6 === 0) host.sweep()
  }
  return print.value
}

const BOARD_GAMES = GAME_IDS.filter((id) => !getGame(id)?.realtime)

/** Taken from main `94158db1`, before the change */
const EXPECTED: Record<string, string> = {
  'bluff': '66f6022d:404:100941',
  'clue-clash': 'a8884d20:1009:239579',
  'holdem': '79779975:1286:630056',
  'kite': 'e46d7a46:100:69549',
  'lantern': '7792968a:220:67036',
  'misery': '21399f70:829:259604',
  'odd-word': 'b23d18f4:65:20686',
  'palace': 'd19b918e:436:142383',
  'promotion': 'a1d89985:623:356948',
  'secret-scroll': 'dd0faee8:330:185726',
  'silent-table': 'e88661e1:1913:532774',
  'spectrum': 'f87bf0a5:316:100886',
  'tictactoe': '2142c292:51:11572',
  'tiles': '5ef20e52:1143:212411',
  'traders': '5fad6046:1122:700737',
  'wasabi': '178a228f:1196:374297',
  'word-bridge': 'd4b38fb4:186:77007',
}

describe('what the room sends', () => {
  it.each(BOARD_GAMES)('stays the same, message for message: %s', (gameId) => {
    const module = getGame(gameId) as AnyGameModule
    const players = Math.min(module.meta.maxPlayers, Math.max(module.meta.minPlayers, 4))
    const withBot = module.bot !== undefined && players < module.meta.maxPlayers
    const value = playGame(gameId, players, withBot)
    if (process.env.PRINT_GOLDEN) console.log(`GOLDEN ${gameId} ${value}`)
    expect(value).toBe(EXPECTED[gameId])
  })
})
