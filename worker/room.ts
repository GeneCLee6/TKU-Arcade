import { DurableObject } from 'cloudflare:workers'
import { disabledGames } from './flags.ts'
import { countMetric } from './metrics.ts'
import type { ChatMessage } from '../shared/chat.ts'
import { getGame } from '../shared/games/index.ts'
import type { ReplayStep } from '../shared/games/match.ts'
import { buildReplay, type ReplayResponse } from '../shared/games/replay.ts'
import type { OptionValues } from '../shared/games/types.ts'
import type { JsonValue } from '../shared/patch.ts'
import {
  BATCH_PARAM,
  HEARTBEAT_PING,
  HEARTBEAT_PONG,
  newSeatToken,
  type QuickBots,
  type SeatBots,
  type RoomSummary,
  type ServerMessage,
} from '../shared/protocol.ts'
import { parseAccount } from '../shared/account.ts'
import type { Env } from './app.ts'
import { ADDRESS_HEADER } from './address.ts'
import { ACCOUNT_HEADER, decodeAccountHeader } from './auth.ts'
import { LOBBY_NAME, lobbyReportDue, nextLobbySeq, type LobbyReport } from './lobby-board.ts'
import {
  RoomHost,
  type MemberRecord,
  type OpenSocket,
  type RoomRecord,
  type SeqAck,
  type StoredRoom,
} from './room-host.ts'
import type { StoredGame } from './room-turn.ts'
import { hashRoomPassword } from './room-password.ts'
import { RelayBatcher } from './relay-batch.ts'

const ROOM_KEY = 'room'
const MEMBERS_KEY = 'members'
const REV_KEY = 'rev'
/** The running game: the whole Match, its seed, seats and options (`StoredGame`) */
const GAME_KEY = 'game'
/** The action log, one key per step, zero-padded so that `list({ prefix })` gives them in order */
const STEP_PREFIX = 'step:'
const stepKey = (index: number) => STEP_PREFIX + String(index).padStart(12, '0')
/** Chat messages, one key each: a message is up to 2 kB and the room keeps 200 */
const CHAT_PREFIX = 'chat:'
const chatKey = (id: number) => CHAT_PREFIX + String(id).padStart(12, '0')
/** What each member's page has had handled (shared/protocol.ts 20.), one key per member */
const ACK_PREFIX = 'ack:'
/** Wrong room passwords by hashed address (RoomHost PASSWORD_FAILS), one key for all of them */
const PASSWORD_FAILS_KEY = 'pwfails'
/** The most keys one `storage.delete` takes */
const DELETE_BATCH = 128
/** How long the paused games (e12-t11) read from D1 are trusted before a game may start on them */
const FLAGS_TTL_MS = 30_000

/**
 * Whether this message may start a game (shared/protocol.ts): parsed, so no spelling slips past.
 * `onJoin`: the room starts its game when its first person joins (a room opened with computer
 * players, RoomHost.startsOnJoin), so a join may too
 */
function startsAGame(data: string, onJoin: boolean): boolean {
  try {
    const t = (JSON.parse(data) as { t?: unknown } | null)?.t
    return t === 'start' || t === 'rematch' || t === 'set_game' || (onJoin && t === 'join')
  } catch {
    return false
  }
}

/** What the lobby was last told (`LobbyReport`); only a public room ever has this key */
const LOBBY_KEY = 'lobby'
/** 2026-12-22: the number of the last report sent to the lobby (`nextLobbySeq`), kept across restarts */
const LOBBY_SEQ_KEY = 'lobbySeq'

/**
 * One room in its own Durable Object (`idFromName(<room id>)`, ARCHITECTURE.md §3). Only the glue
 * to Cloudflare: storage, the alarm and the WebSockets (hibernation API, one per connection, tagged
 * with its connection id). What the room does is `RoomHost` (room-host.ts).
 *
 * `ping` is answered with `pong` by the runtime without waking the object; the alarm's sweep reads
 * when each socket last pinged.
 */
export class RoomDO extends DurableObject<Env> {
  private readonly host: RoomHost
  /** The alarm as last set (or found), so it is only written when it moves */
  private alarmAt: number | null = null
  /** What the lobby was last told; stored, since a sweep every 15 s may find a new instance */
  private reported: LobbyReport | null = null
  /** The last report's number: reports go out without waiting, and the lobby drops a late, older one */
  private lobbySeq = 0
  /** The paused games (e12-t11) as last read from D1, and when; re-read before a game may start */
  private paused: { games: Set<string>; at: number } | null = null
  /** 2026-12-04: the sockets that take merged relays (`OpenSocket.batch`), and what is held for them */
  private readonly batching = new Set<string>()
  private readonly batcher: RelayBatcher
  /** 2026-12-28: the last replay built (`replay`), and what it was built from; in memory only */
  private builtReplay: { key: string; body: string } | null = null

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    const storage = ctx.storage
    const sendBinary = (conn: string, data: Uint8Array) => {
      for (const ws of ctx.getWebSockets(conn)) {
        try {
          ws.send(data)
        } catch {
          // The socket is closing; webSocketClose cleans up
        }
      }
    }
    this.batcher = new RelayBatcher({
      send: sendBinary,
      later: (flush, ms) => void setTimeout(flush, ms),
    })
    for (const ws of ctx.getWebSockets()) {
      const open = ws.deserializeAttachment() as OpenSocket | null
      if (open?.batch) this.batching.add(open.conn)
    }
    this.host = new RoomHost({
      sockets: {
        send: (conn, message) => this.send(conn, message),
        sendBinary,
        relayBinary: (conn, data) => {
          if (this.batching.has(conn)) this.batcher.add(conn, data)
          else sendBinary(conn, data)
        },
        close: (conn, code, reason) => {
          for (const ws of ctx.getWebSockets(conn)) {
            try {
              ws.close(code, reason)
            } catch {
              // Already closed
            }
          }
        },
      },
      storage: {
        saveRoom: (room) => void storage.put(ROOM_KEY, room),
        saveMembers: (members) => void storage.put(MEMBERS_KEY, members),
        saveRev: (rev) => void storage.put(REV_KEY, rev),
        saveGame: (game) => void storage.put(GAME_KEY, game),
        saveStep: (index, step) => void storage.put(stepKey(index), step),
        dropSteps: (count) => {
          for (let from = 0; from < count; from += DELETE_BATCH) {
            const end = Math.min(from + DELETE_BATCH, count)
            const keys = Array.from({ length: end - from }, (_, i) => stepKey(from + i))
            void storage.delete(keys)
          }
        },
        saveChat: (message) => void storage.put(chatKey(message.id), message),
        dropChat: (id) => void storage.delete(chatKey(id)),
        saveAck: (member, ack) =>
          void (ack ? storage.put(ACK_PREFIX + member, ack) : storage.delete(ACK_PREFIX + member)),
        clearAll: () => void storage.deleteAll(),
        savePasswordFails: (fails) =>
          void (fails ? storage.put(PASSWORD_FAILS_KEY, fails) : storage.delete(PASSWORD_FAILS_KEY)),
      },
      games: getGame,
      now: Date.now,
      newMemberId: () => crypto.randomUUID(),
      newToken: newSeatToken,
      newSeed: () => crypto.getRandomValues(new Uint32Array(1))[0],
      // e12-t07: counted after the change, never holding it up
      metric: (name, gameId) => ctx.waitUntil(countMetric(env.DB, name, gameId, Date.now())),
      // Read just before (`webSocketMessage`), so the host can ask without waiting
      gameEnabled: (gameId) => !this.paused?.games.has(gameId),
    })
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(HEARTBEAT_PING, HEARTBEAT_PONG))
    void ctx.blockConcurrencyWhile(async () => {
      const [stored, chat, acks, alarm] = await Promise.all([
        storage.get<unknown>([
          ROOM_KEY,
          MEMBERS_KEY,
          REV_KEY,
          GAME_KEY,
          LOBBY_KEY,
          LOBBY_SEQ_KEY,
          PASSWORD_FAILS_KEY,
        ]),
        storage.list<ChatMessage>({ prefix: CHAT_PREFIX }),
        storage.list<SeqAck>({ prefix: ACK_PREFIX }),
        storage.getAlarm(),
      ])
      this.alarmAt = alarm
      this.reported = (stored.get(LOBBY_KEY) as LobbyReport | undefined) ?? null
      this.lobbySeq = (stored.get(LOBBY_SEQ_KEY) as number | undefined) ?? 0
      this.host.restore(
        {
          room: (stored.get(ROOM_KEY) as RoomRecord | undefined) ?? null,
          members: (stored.get(MEMBERS_KEY) as MemberRecord[] | undefined) ?? [],
          rev: (stored.get(REV_KEY) as number | undefined) ?? 0,
          game: (stored.get(GAME_KEY) as StoredGame | null | undefined) ?? null,
          chat: [...chat.values()],
          acks: Object.fromEntries(
            [...acks].map(([key, ack]) => [key.slice(ACK_PREFIX.length), ack]),
          ),
          passwordFails:
            (stored.get(PASSWORD_FAILS_KEY) as StoredRoom['passwordFails'] | undefined) ?? {},
        },
        ctx.getWebSockets().map((ws) => ws.deserializeAttachment() as OpenSocket),
        alarm,
      )
      // A room from before 2026-11-23 kept its password as typed: hashed now, before any message,
      // and the text is gone from storage with the same write (worker/room-password.ts)
      const legacy = this.host.legacyPassword()
      if (legacy !== null) this.host.migratePassword(await hashRoomPassword(legacy))
    })
  }

  /** RPC from POST /api/rooms: false when a room with this id exists already */
  async create(
    id: string,
    gameId: string,
    options: OptionValues | undefined,
    isPublic: boolean,
    code: string | null = null,
    password: string | null = null,
    bots: QuickBots | null = null,
    name: string | null = null,
    seatBots: SeatBots | null = null,
  ): Promise<boolean> {
    // Hashed here, before the room keeps anything: the text is never stored (worker/room-password.ts)
    const hash = password === null ? null : await hashRoomPassword(password)
    const created = this.host.create(id, gameId, options, isPublic, code, hash, bots, name, seatBots)
    // A room nobody ever joins is cleaned up too
    await this.settle()
    return created
  }

  /** RPC from GET /api/rooms/<id>: null when there is no such room */
  async summary(): Promise<RoomSummary | null> {
    // A room from before clean-up has no alarm: being looked at is what starts its clock
    await this.settle()
    return this.host.summary()
  }

  /**
   * RPC from GET /api/rooms/<id>/replay (e2-t09): the last game played back, once it is over; null
   * when there is none. Built here, from the stored seed and steps, with the module the room ran.
   * As JSON text: a projection's type is too deep for the RPC's own typing, and the Worker only
   * passes it on
   */
  async replay(): Promise<string | null> {
    const source = this.host.replaySource()
    if (!source) return null
    const { game, names } = source
    // 2026-12-28 (docs/BOARD-PERF.md): the same game, as far as the same step, with the same names,
    // is the same text; a table asking for it together builds it once
    const key = JSON.stringify([game.gameId, game.seed, game.steps, game.options, names])
    if (this.builtReplay?.key === key) return this.builtReplay.body
    const module = getGame(game.gameId)
    if (!module) return null
    const stored = await this.ctx.storage.list<ReplayStep<JsonValue>>({ prefix: STEP_PREFIX })
    const steps = [...stored.values()].slice(0, game.steps)
    try {
      const { start, frames } = buildReplay(module, game.seats, game.options, game.seed, steps)
      const body: ReplayResponse = {
        gameId: game.gameId,
        options: game.options,
        names,
        start,
        frames,
      }
      const text = JSON.stringify(body)
      this.builtReplay = { key, body: text }
      return text
    } catch (error) {
      // The log no longer gives the game: a module changed under a finished game
      console.error('replay failed', error)
      return null
    }
  }

  /** Only the WebSocket upgrade, forwarded by the Worker from /ws/<id> */
  override async fetch(request: Request): Promise<Response> {
    // 2026-12-23: the browser tests only (worker/testHooks.ts; gone from the built Worker): start over
    // as after a deploy. Aborting drops what this object holds in memory and every socket; the next
    // request builds it again from storage, as the constructor does. The Worker forwards sockets with
    // their own /ws/ address, never this one
    if (import.meta.env?.DEV === true && new URL(request.url).pathname === '/test-hooks/restart') {
      this.ctx.abort('restarted for a test')
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('Expected WebSocket', { status: 426 })
    }
    const { 0: client, 1: server } = new WebSocketPair()
    // The Worker hashed the address and put it here (worker/rooms.ts); a browser's own is dropped there
    const address = request.headers.get(ADDRESS_HEADER)
    const query = new URL(request.url).searchParams
    const admission = this.host.admit(query.get('v'), address)
    if (!admission.ok) {
      // A hibernatable socket closed before the 101 goes out stays open in workerd, so a refused
      // one is a plain socket, closed once the upgrade is done
      server.accept()
      server.close(admission.code, admission.reason)
      return new Response(null, { status: 101, webSocket: client })
    }
    // Signed in (e1-t13): the Worker put the session's account here, and the socket keeps it
    // through hibernation
    const account = parseAccount(decodeAccountHeader(request.headers.get(ACCOUNT_HEADER)))
    const attachment: OpenSocket = {
      conn: crypto.randomUUID(),
      openedAt: Date.now(),
      ...(account ? { account } : {}),
      ...(address ? { address } : {}),
      ...(query.get(BATCH_PARAM) === '1' ? { batch: true as const } : {}),
    }
    if (attachment.batch) this.batching.add(attachment.conn)
    this.ctx.acceptWebSocket(server, [attachment.conn])
    server.serializeAttachment(attachment)
    this.host.opened(attachment.conn, attachment.openedAt, account, address)
    await this.settle()
    return new Response(null, { status: 101, webSocket: client })
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const { conn } = ws.deserializeAttachment() as OpenSocket
    // Normally answered by the auto-response without waking the object (and read back at the
    // sweep); one that reaches here counts as a heartbeat all the same
    if (data === HEARTBEAT_PING) {
      ws.send(HEARTBEAT_PONG)
      this.host.heartbeat(conn, Date.now())
    } else if (typeof data === 'string') {
      if (startsAGame(data, this.host.startsOnJoin())) await this.readFlags()
      // A newcomer's password checked, or the host's new one hashed (2026-11-23): asynchronous, so
      // nothing else runs meanwhile and the room's messages keep their order
      const work = this.host.passwordWork(conn, data)
      const prep = work ? await this.ctx.blockConcurrencyWhile(() => work) : undefined
      this.host.message(conn, data, prep)
    }
    // 2026-12-28: a real-time frame only passed on changes nothing the lobby or the alarm reads (a
    // race sends 20 a second per kart); the sweep settles every SWEEP_INTERVAL_MS all the same
    else if (!this.host.binary(conn, data)) return
    await this.settle()
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    const { conn } = ws.deserializeAttachment() as OpenSocket
    this.batcher.drop(conn)
    this.batching.delete(conn)
    try {
      ws.close()
    } catch {
      // Already closed
    }
    this.host.closed(conn)
    await this.settle()
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws)
  }

  override async alarm(): Promise<void> {
    // The alarm that fired is spent
    this.alarmAt = null
    for (const ws of this.ctx.getWebSockets()) {
      const at = this.ctx.getWebSocketAutoResponseTimestamp(ws)
      if (at) this.host.heartbeat((ws.deserializeAttachment() as OpenSocket).conn, at.getTime())
    }
    this.host.sweep()
    await this.settle()
  }

  /**
   * The paused games, from D1 unless read in the last FLAGS_TTL_MS. Nothing else runs meanwhile
   * (`blockConcurrencyWhile`), so the room's messages keep their order
   */
  private async readFlags(): Promise<void> {
    const now = Date.now()
    if (this.paused && now - this.paused.at < FLAGS_TTL_MS) return
    await this.ctx.blockConcurrencyWhile(async () => {
      this.paused = { games: await disabledGames(this.env.DB), at: now }
    })
  }

  /** After anything that may have changed the room: what the outside world is told of it */
  private async settle(): Promise<void> {
    this.syncLobby()
    await this.syncAlarm()
  }

  /**
   * Tells the lobby, without waiting: a room never holds anything up for the home page's sake. If
   * the call fails the next event or sweep tries again; if the room is gone by then, the lobby's
   * LOBBY_TTL_MS deals with it. Each report carries a rising number (stored, so it keeps rising
   * after a restart): calls through separate stubs are not ordered, and the lobby drops one that
   * arrives after a newer one (docs/NETWORK.md §8).
   */
  private syncLobby(): void {
    const listing = this.host.listing()
    const previous = this.reported
    const now = Date.now()
    if (!lobbyReportDue(previous, listing, now)) return
    const id = listing?.id ?? previous?.id
    if (id === undefined) return
    const report: LobbyReport | null = listing && { id, key: JSON.stringify(listing), at: now }
    this.reported = report
    const storage = this.ctx.storage
    if (report) void storage.put(LOBBY_KEY, report)
    else void storage.delete(LOBBY_KEY)
    const seq = nextLobbySeq(this.lobbySeq, now)
    this.lobbySeq = seq
    // Not after a removal: a closed room has just emptied its storage. A room that restarts unlisted
    // counts on from the clock instead, which is past the removal's number
    if (report) void storage.put(LOBBY_SEQ_KEY, seq)
    const lobby = this.env.LOBBY.get(this.env.LOBBY.idFromName(LOBBY_NAME))
    this.ctx.waitUntil(
      lobby.report(id, listing, seq).catch((error: unknown) => {
        console.error('lobby report failed', error)
        if (report === null || this.reported !== report) return
        this.reported = null
        return storage.delete(LOBBY_KEY)
      }),
    )
  }

  private async syncAlarm(): Promise<void> {
    const next = this.host.nextAlarm()
    if (next === this.alarmAt) return
    this.alarmAt = next
    if (next === null) await this.ctx.storage.deleteAlarm()
    else await this.ctx.storage.setAlarm(next)
  }

  private send(conn: string, message: ServerMessage): void {
    // The frames held for this socket go first: it gets everything in the order the room sent it
    this.batcher.flush(conn)
    const payload = JSON.stringify(message)
    for (const ws of this.ctx.getWebSockets(conn)) {
      try {
        ws.send(payload)
      } catch {
        // The socket is closing; webSocketClose cleans up
      }
    }
  }
}
