// A real-time game in a room (e2-t11, e9-t02): binary frames passed on with the seat in front, the
// module's judgement turned into actions, the clock's start time, and clock pings. RoomHost on a fake
// clock and fake sockets, as in room-host.test.ts.
import { describe, expect, it } from 'vitest'
import { countdownMs, kart } from '../../shared/games/kart/rules.ts'
import type { KartView } from '../../shared/games/kart/types.ts'
import type { AnyGameModule, GameProjection } from '../../shared/games/types.ts'
import { readRelayed, type KartFrame } from '../../shared/kart/net.ts'
import { encodeSpec } from '../../shared/kart/editor/codec.ts'
import { starterSpec, straight, turn } from '../../shared/kart/editor/spec.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import { applyPatch, type JsonValue } from '../../shared/patch.ts'
import { ticTacToe } from '../../shared/games/tictactoe/rules.ts'
import {
  CLOCK_ANSWER_BYTES,
  CLOCK_FRAME,
  CLOCK_PING_BYTES,
  CloseCode,
  PROTOCOL_VERSION,
  type RoomView,
  type ServerMessage,
} from '../../shared/protocol.ts'
import { ACTIVITY_SAVE_MS, RoomHost } from '../../worker/room-host.ts'
import { RelayBatcher } from '../../worker/relay-batch.ts'
import { eachRelayed, RELAY_BATCH } from '../../shared/relayBatch.ts'
import { bytes, driveFrames } from '../kart/raceDriver.ts'

class Client {
  received: ServerMessage[] = []
  frames: Uint8Array[] = []
  view: RoomView | null = null
  closed: number | null = null
  readonly world: World
  readonly conn: string
  constructor(world: World, conn: string) {
    this.world = world
    this.conn = conn
  }
  receive(message: ServerMessage) {
    this.received.push(message)
    if (message.t === 'welcome' || message.t === 'snapshot') this.view = message.state
    else if (message.t === 'patch')
      this.view = applyPatch(this.view as JsonValue, message.ops) as RoomView
  }
  send(message: unknown) {
    this.world.host.message(this.conn, JSON.stringify(message))
  }
  frame(frame: KartFrame): boolean {
    const data = bytes(frame)
    return this.world.host.binary(
      this.conn,
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer,
    )
  }
  get race(): KartView {
    return (this.view!.game as GameProjection).view as unknown as KartView
  }
}

class World {
  clock = 1_000_000
  clients = new Map<string, Client>()
  host: RoomHost
  /** 2026-12-04: with `merged`, every socket takes merged relays; held until `flush` */
  readonly batcher: RelayBatcher | null
  private next = 0
  constructor(modules: Record<string, AnyGameModule>, merged = false) {
    const sendBinary = (conn: string, data: Uint8Array) => this.clients.get(conn)?.frames.push(data)
    const batcher = merged ? new RelayBatcher({ send: sendBinary, later: () => {} }) : null
    this.batcher = batcher
    this.host = new RoomHost({
      sockets: {
        send: (conn, message) => {
          batcher?.flush(conn)
          this.clients.get(conn)?.receive(JSON.parse(JSON.stringify(message)))
        },
        sendBinary,
        ...(batcher ? { relayBinary: (conn: string, data: Uint8Array) => batcher.add(conn, data) } : {}),
        close: (conn, code) => {
          const client = this.clients.get(conn)
          if (client) client.closed = code
        },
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
      },
      games: (id) => modules[id] ?? null,
      now: () => this.clock,
      newMemberId: () => `member-${++this.next}`,
      newToken: () => `token-${this.next}`.padEnd(43, '_'),
      newSeed: () => 42,
    })
  }
  join(name: string): Client {
    expect(this.host.admit(String(PROTOCOL_VERSION))).toEqual({ ok: true })
    const conn = `conn-${++this.next}`
    const client = new Client(this, conn)
    this.clients.set(conn, client)
    this.host.opened(conn, this.clock)
    client.send({ t: 'join', name, token: null })
    return client
  }
}

function kartRoom(laps = 1, merged = false) {
  const world = new World({ kart: kart as unknown as AnyGameModule }, merged)
  expect(world.host.create('abcdefghij', 'kart', { track: 'riverside', laps }, false)).toBe(true)
  const ann = world.join('Ann')
  const bob = world.join('Bob')
  bob.send({ t: 'ready', ready: true })
  ann.send({ t: 'start' })
  return { world, ann, bob }
}

describe('a real-time game in a room (e2-t11)', () => {
  it('sets GO from the room clock once everyone has loaded', () => {
    const { world, ann, bob } = kartRoom()
    expect(ann.race.phase).toBe('loading')
    ann.send({ t: 'action', action: { t: 'loaded' } })
    bob.send({ t: 'action', action: { t: 'loaded' } })
    expect(ann.race.phase).toBe('countdown')
    expect(ann.race.goAt).toBe(world.clock + countdownMs(ann.race.racers.length))
    expect(bob.race.goAt).toBe(ann.race.goAt)
    // GO fires on the timer, when the alarm comes
    world.clock += countdownMs(ann.race.racers.length)
    world.host.sweep()
    expect(ann.race.phase).toBe('racing')
  })

  it('answers a clock ping with the server time', () => {
    const { world, ann } = kartRoom()
    const ping = new Uint8Array(CLOCK_PING_BYTES)
    ping[0] = CLOCK_FRAME
    new DataView(ping.buffer).setFloat64(1, 123.5, true)
    world.host.binary(ann.conn, ping.buffer)
    const answer = ann.frames.at(-1)!
    expect(answer.byteLength).toBe(CLOCK_ANSWER_BYTES)
    const view = new DataView(answer.buffer)
    expect([answer[0], view.getFloat64(1, true), view.getFloat64(9, true)]).toEqual([
      CLOCK_FRAME,
      123.5,
      world.clock,
    ])
  })

  it('passes each frame on to everyone else with the seat in front, and judges laps', () => {
    const { world, ann, bob } = kartRoom(1)
    ann.send({ t: 'action', action: { t: 'loaded' } })
    bob.send({ t: 'action', action: { t: 'loaded' } })
    const goAt = ann.race.goAt as number
    world.clock = goAt
    world.host.sweep()
    const track = raceTrack('riverside')!
    const annFrames = driveFrames(track, 0)
    const bobFrames = driveFrames(track, 1, 2.4)
    for (let i = 0; i < 3000 && !ann.view?.game?.over; i++) {
      const a = annFrames.next().value as KartFrame
      world.clock = goAt + (a.tick / 60) * 1000
      ann.frame(a)
      bob.frame(bobFrames.next().value as KartFrame)
    }
    expect(bob.frames.length).toBeGreaterThan(100)
    const relayed = readRelayed(bob.frames[0]!)
    expect(relayed?.seat).toBe(0)
    expect(ann.frames.every((data) => readRelayed(data)?.seat === 1)).toBe(true)
    // Ann drives a little faster: she wins
    expect(ann.view?.game?.over).toBe(true)
    const standings = ann.view?.game?.result?.standings ?? []
    expect(standings.map((line) => line.seat)).toEqual([0, 1])
    expect(ann.view?.room.status).toBe('ended')
  })

  it('ignores frames from someone with no seat, and refuses binary in a turn-based room', () => {
    const { world, ann } = kartRoom()
    const watcher = world.join('Cy')
    watcher.send({ t: 'sit', seat: null })
    const frame = driveFrames(raceTrack('riverside')!, 0).next().value as KartFrame
    watcher.frame(frame)
    expect(ann.frames).toEqual([])
    expect(watcher.closed).toBeNull()

    const turnBased = new World({ tictactoe: ticTacToe as unknown as AnyGameModule })
    expect(turnBased.host.create('abcdefghij', 'tictactoe', undefined, false)).toBe(true)
    const xia = turnBased.join('Xia')
    turnBased.join('Ou')
    xia.send({ t: 'start' })
    xia.frame(frame)
    expect(xia.closed).toBe(CloseCode.badMessage)
  })
})

// 2026-12-28 (docs/KART-NETCODE.md §34): RoomDO settles (the lobby, the alarm) only after a frame
// that may have changed the room
describe('what a frame says it did', () => {
  it('changed the room exactly when it moved the game on, stored or dropped something', () => {
    const { world, ann, bob } = kartRoom(1)
    ann.send({ t: 'action', action: { t: 'loaded' } })
    bob.send({ t: 'action', action: { t: 'loaded' } })
    const goAt = ann.race.goAt as number
    world.clock = goAt
    world.host.sweep()
    const track = raceTrack('riverside')!
    const annFrames = driveFrames(track, 0)
    const bobFrames = driveFrames(track, 1, 2.4)
    const patches = () => bob.received.filter((message) => message.t === 'patch').length
    const answers = { changed: 0, quiet: 0 }
    for (let i = 0; i < 3000 && !ann.view?.game?.over; i++) {
      const a = annFrames.next().value as KartFrame
      world.clock = goAt + (a.tick / 60) * 1000
      for (const [who, frame] of [
        [ann, a],
        [bob, bobFrames.next().value as KartFrame],
      ] as const) {
        const before = patches()
        const changed = who.frame(frame)
        expect(changed).toBe(patches() > before)
        answers[changed ? 'changed' : 'quiet']++
      }
    }
    expect(ann.view?.game?.over).toBe(true)
    expect(answers.changed).toBeGreaterThan(0)
    expect(answers.quiet).toBeGreaterThan(answers.changed * 50)

    // A clock ping changes nothing; a frame in a turn-based room drops the socket
    const ping = new Uint8Array(CLOCK_PING_BYTES)
    ping[0] = CLOCK_FRAME
    expect(world.host.binary(ann.conn, ping.buffer)).toBe(false)
    const turnBased = new World({ tictactoe: ticTacToe as unknown as AnyGameModule })
    expect(turnBased.host.create('abcdefghij', 'tictactoe', undefined, false)).toBe(true)
    const xia = turnBased.join('Xia')
    turnBased.join('Ou')
    xia.send({ t: 'start' })
    expect(xia.frame(driveFrames(track, 0).next().value as KartFrame)).toBe(true)
  })

  it('stored the activity time when it was due, which moves the clean-up', () => {
    // While loading, a frame is only passed on
    const { world, ann } = kartRoom(1)
    const frames = driveFrames(raceTrack('riverside')!, 0)
    expect(ann.frame(frames.next().value as KartFrame)).toBe(false)
    world.clock += ACTIVITY_SAVE_MS
    expect(ann.frame(frames.next().value as KartFrame)).toBe(true)
    expect(ann.frame(frames.next().value as KartFrame)).toBe(false)
  })
})

describe('a race on a track made in the editor (e10-t08)', () => {
  const good = encodeSpec(starterSpec())
  // Decodes, but runs into itself: a figure of eight
  const crossing = encodeSpec({
    name: '',
    theme: 'day',
    pieces: [
      straight(150),
      turn(270, 60),
      straight(150),
      straight(150),
      turn(-270, 60),
      straight(150),
    ],
  })

  it('keeps a host’s legal track, drops one that is not, and judges laps on it', () => {
    const world = new World({ kart: kart as unknown as AnyGameModule })
    expect(world.host.create('abcdefghij', 'kart', { track: 'riverside', laps: 1 }, false)).toBe(
      true,
    )
    const ann = world.join('Ann')
    const bob = world.join('Bob')
    bob.send({ t: 'ready', ready: true })
    // Checked when set: an illegal track, junk or an oversized code is not kept
    for (const custom of [crossing, '%%%', 'A'.repeat(5_000), 12]) {
      ann.send({ t: 'set_options', options: { track: 'custom', custom, laps: 1, mode: 'race' } })
      expect(ann.view?.room.options).toMatchObject({ track: 'custom', custom: '' })
    }
    ann.send({
      t: 'set_options',
      options: { track: 'custom', custom: good, laps: 1, mode: 'race' },
    })
    expect(bob.view?.room.options).toMatchObject({ track: 'custom', custom: good })
    // New options: nobody is ready for them yet (shared/protocol.ts 9.)
    bob.send({ t: 'ready', ready: true })
    ann.send({ t: 'start' })
    // Everyone is sent the track as its code, and builds the same one from it
    expect(bob.race.track).toBe(`custom:${good}`)
    ann.send({ t: 'action', action: { t: 'loaded' } })
    bob.send({ t: 'action', action: { t: 'loaded' } })
    const goAt = ann.race.goAt as number
    world.clock = goAt
    world.host.sweep()
    const track = raceTrack(bob.race.track)!
    expect(track.id).toMatch(/^custom-/)
    const annFrames = driveFrames(track, 0)
    const bobFrames = driveFrames(track, 1, 2.4)
    for (let i = 0; i < 3000 && !ann.view?.game?.over; i++) {
      const a = annFrames.next().value as KartFrame
      world.clock = goAt + (a.tick / 60) * 1000
      ann.frame(a)
      bob.frame(bobFrames.next().value as KartFrame)
    }
    expect(ann.view?.game?.over).toBe(true)
    const standings = ann.view?.game?.result?.standings ?? []
    expect(standings.map((line) => line.seat)).toEqual([0, 1])
  })

  it('races the first track when a custom track is chosen with none given', () => {
    const world = new World({ kart: kart as unknown as AnyGameModule })
    const options = { track: 'custom', custom: crossing, laps: 1 }
    expect(world.host.create('abcdefghij', 'kart', options, false)).toBe(true)
    const ann = world.join('Ann')
    expect(ann.view?.room.options).toMatchObject({ track: 'custom', custom: '' })
    ann.send({ t: 'start' })
    expect(ann.race.track).toBe('riverside')
  })
})

describe('merged relays (2026-12-04, shared/protocol.ts 22.)', () => {
  /** Ann and Bob race; `flushEvery` pairs of frames, the merged room lets its held frames go */
  function race(merged: boolean, flushEvery = 3) {
    const { world, ann, bob } = kartRoom(1, merged)
    ann.send({ t: 'action', action: { t: 'loaded' } })
    bob.send({ t: 'action', action: { t: 'loaded' } })
    const goAt = ann.race.goAt as number
    world.clock = goAt
    world.host.sweep()
    const track = raceTrack('riverside')!
    const annFrames = driveFrames(track, 0)
    const bobFrames = driveFrames(track, 1, 2.4)
    for (let i = 0; i < 3000 && !ann.view?.game?.over; i++) {
      const a = annFrames.next().value as KartFrame
      world.clock = goAt + (a.tick / 60) * 1000
      ann.frame(a)
      bob.frame(bobFrames.next().value as KartFrame)
      if (i % flushEvery === flushEvery - 1) world.batcher?.flush()
    }
    world.batcher?.flush()
    const heard = (client: Client) => {
      const out: string[] = []
      for (const data of client.frames) eachRelayed(data, (one) => out.push(JSON.stringify(readRelayed(one))))
      return out
    }
    return {
      bobMessages: bob.frames.length,
      bobBatches: bob.frames.filter((data) => data[0] === RELAY_BATCH).length,
      annHeard: heard(ann),
      bobHeard: heard(bob),
      standings: ann.view?.game?.result?.standings,
      laps: ann.race.racers.map((racer) => racer.lapMs),
    }
  }

  it('gives a page that asks the same frames in fewer messages, and the same race', () => {
    const single = race(false)
    const merged = race(true)
    expect(merged.bobHeard.length).toBeGreaterThan(100)
    expect(merged.bobHeard).toEqual(single.bobHeard)
    expect(merged.annHeard).toEqual(single.annHeard)
    expect(merged.standings).toEqual(single.standings)
    expect(merged.laps).toEqual(single.laps)
    expect(single.bobBatches).toBe(0)
    expect(merged.bobMessages).toBeLessThan(single.bobMessages / 2)
    expect(merged.bobBatches).toBeGreaterThan(0)
  })

  it('never holds back a clock answer', () => {
    const { world, ann } = kartRoom(1, true)
    const ping = new Uint8Array(CLOCK_PING_BYTES)
    ping[0] = CLOCK_FRAME
    world.host.binary(ann.conn, ping.buffer)
    expect(ann.frames.at(-1)?.byteLength).toBe(CLOCK_ANSWER_BYTES)
  })
})
