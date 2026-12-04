// 2026-11-17: the computer karts of a race room, run by the host's browser (docs/ARCHITECTURE.md
// §4.21, docs/KART-NETCODE.md §14). The very bots of the race against the computer (botRace.ts),
// pointed at the real room instead of one in this browser: their `loaded` goes as an action for
// their seat, their frames wrapped for their seat (shared/protocol.ts PROXY_FRAME), and the room
// judges them like anyone's and passes them on, to this browser too, whose race draws them from
// those. Their clock is the room's (the same pings as a racer's), so they count down to the same GO.
// Nothing here is trusted by the room: it only takes these from the host, for a computer seat.
import type { KartView } from '../../../shared/games/kart/types.ts'
import { isBotName, type BotName } from '../../../shared/games/kart/bots.ts'
import { DRIVER_IDS, KART_IDS, parseLook } from '../../../shared/kart/karts.ts'
import { raceTrack } from '../../../shared/kart/tracks/registry.ts'
import type { JsonValue } from '../../../shared/patch.ts'
import { proxyFrame } from '../../../shared/protocol.ts'
import type { RoomRealtime } from '../../lib/useRoom.ts'
import { createServerClock, type ServerClock } from '../watch/serverClock.ts'
import { createBotRace, type BotRace, type BotSeat } from './botRace.ts'
import { isDifficulty } from './skill.ts'
import { BOT_STEPS_PER_FRAME, runEachFrame } from './eachFrame.ts'

/** A hidden tab's timers slow to once a second or worse: the bots catch up rather than lag */
const MAX_BEHIND_MS = 2_000
/** Steps a run at most while the page shows (botRace.ts `maxStepsPerRun`): 133 ms of race */
const MAX_STEPS_PER_RUN = BOT_STEPS_PER_FRAME

/** One computer seat as the room shows it: RoomMember.bot, its seat and its look */
export interface RoomBot {
  readonly seat: number
  readonly level: string
  readonly name: string
  readonly look?: string
}

export interface RoomBotsOptions {
  readonly realtime: RoomRealtime
  /** An action for a computer seat (useRoom's `actFor`) */
  actFor(seat: number, action: JsonValue): boolean
  /** The room's race now */
  view(): KartView
  readonly bots: readonly RoomBot[]
}

/** A bot as botRace.ts drives it: its kart and driver are its look, else drawn by its seat */
export function botSeatOf(bot: RoomBot): BotSeat {
  const pick = parseLook(bot.look)
  const name: BotName = isBotName(bot.name) ? bot.name : 'pepper'
  return {
    seat: bot.seat,
    entry: {
      name,
      kart: pick?.kart ?? KART_IDS[bot.seat % KART_IDS.length]!,
      driver: pick?.driver ?? DRIVER_IDS[bot.seat % DRIVER_IDS.length]!,
    },
    difficulty: isDifficulty(bot.level) ? bot.level : 'normal',
  }
}

/** Where the bots run: their clock, what calls them, and whether a run is to be kept short */
export interface RoomBotsDriver {
  readonly clock: ServerClock
  /** Calls `run` again and again; returns the way to stop */
  each(run: () => void): () => void
  busy(): boolean
}

/**
 * 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): starts driving, in a worker of their own when
 * the browser has workers (their 60 Hz steps, some 100 ms a second of a mid phone, then no longer
 * share the thread that draws the race), else here as before; returns the way to stop
 */
export function startRoomBots(options: RoomBotsOptions): () => void {
  if (typeof Worker === 'undefined') return startHere(options)
  let worker: Worker
  try {
    worker = new Worker(new URL('./roomBotsWorker.ts', import.meta.url), { type: 'module' })
  } catch {
    return startHere(options)
  }
  const { realtime } = options
  let stopped = false
  let ready = false
  let here: (() => void) | null = null
  const post = (message: ToRoomBots) => worker.postMessage(message)
  let posted = options.view()
  post({ t: 'start', bots: options.bots, view: posted, origin: performance.timeOrigin })
  const take = (message: FromRoomBot) => {
    if (message.t === 'ready') ready = true
    else if (message.t === 'send') realtime.send(message.data)
    else options.actFor(message.seat, message.action)
  }
  worker.onmessage = (event: MessageEvent<FromRoomBots>) => {
    const message = event.data
    if (message.t === 'batch') for (const one of message.messages) take(one)
    else take(message)
  }
  // A worker that cannot load (an old browser, a blocked script): the bots run here instead
  worker.onerror = (event) => {
    if (ready || stopped || here) return
    event.preventDefault()
    worker.terminate()
    here = startHere(options)
  }
  const stopListening = realtime.listen((data) => post({ t: 'data', data }))
  const stopResume = realtime.onResume?.(() => post({ t: 'resume' }))
  // The room's word as it changes (a few times a second at most)
  const stopWatching = runEachFrame(() => {
    const view = options.view()
    if (view === posted) return
    posted = view
    post({ t: 'view', view })
  })
  return () => {
    stopped = true
    stopListening()
    stopResume?.()
    stopWatching()
    worker.terminate()
    here?.()
  }
}

/** To the worker (roomBotsWorker.ts) */
export type ToRoomBots =
  | {
      t: 'start'
      bots: readonly RoomBot[]
      view: KartView
      /** This page's performance.timeOrigin: the worker's clock is put on the page's */
      origin: number
    }
  | { t: 'view'; view: KartView }
  | { t: 'data'; data: Uint8Array }
  | { t: 'resume' }

/** One word from the worker */
export type FromRoomBot =
  | { t: 'ready' }
  | { t: 'send'; data: Uint8Array }
  | { t: 'act'; seat: number; action: JsonValue }

/**
 * From the worker: a word, or (2026-12-02, docs/KART-PERF.md §25) all those of one of its tasks in
 * order. Seven karts' frames a run were seven messages, each a task of its own on the page's main
 * thread (some 140 a second, a mid phone's 100 ms and more a second between its frames)
 */
export type FromRoomBots = FromRoomBot | { t: 'batch'; messages: readonly FromRoomBot[] }

/** Drives the bots on this page's own thread */
function startHere(options: RoomBotsOptions): () => void {
  return driveRoomBots(options, {
    clock: createServerClock(options.realtime),
    each: runEachFrame,
    busy: () => !document.hidden,
  })
}

/** Drives the bots with `driver`; returns the way to stop */
export function driveRoomBots(options: RoomBotsOptions, driver: RoomBotsDriver): () => void {
  const { realtime } = options
  const { clock } = driver
  const seats = new Set(options.bots.map((bot) => bot.seat))
  let race: BotRace | null = null
  // Only from the grid: a page that comes in later (a reload) cannot pick up where the last one was,
  // and the room has already dropped those karts out (their host's socket closed)
  const fromGrid = options.view().phase === 'loading'
  // 2026-11-30 (docs/KART-PERF.md §16): once a frame, not on a timer between two frames; on a timer
  // in a hidden tab
  const stopRunning = driver.each(() => {
    const view = options.view()
    if (view.phase === 'finished' || !fromGrid) return
    if (!race) {
      // Not before the room's clock is known: the bots count down to GO by it
      const track = raceTrack(view.track)
      if (!clock.synced() || !track) return
      race = createBotRace({
        room: {
          state: options.view,
          act: (action, seat) => void options.actFor(seat, action),
          frame: (seat, data) => void realtime.send(proxyFrame(seat, data)),
          // The room keeps its own timers
          tick: () => {},
          listen: realtime.listen,
        },
        track,
        laps: view.laps,
        bots: options.bots.map(botSeatOf),
        players: view.racers.map((racer) => racer.seat).filter((seat) => !seats.has(seat)),
        seed: view.seed,
        now: clock.now(),
        maxBehindMs: MAX_BEHIND_MS,
        // 2026-11-30 (docs/KART-PERF.md §15): a slow host phone behind the clock caught up a little
        // a run, not up to two seconds of seven karts in one go between two frames (a frame of
        // 200 ms and more on a mid phone, the race on the host's screen stuttering on and off);
        // all at once in a hidden tab, where nothing is drawn and the bots must keep up
        maxStepsPerRun: MAX_STEPS_PER_RUN,
        busy: driver.busy,
      })
    }
    race.advance(clock.now())
  })
  return () => {
    stopRunning()
    race?.stop()
    clock.stop()
  }
}
