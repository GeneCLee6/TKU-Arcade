// 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): the race room's computer karts in a worker of
// their own (roomBots.ts `startRoomBots`). The same bots as on the page (`driveRoomBots`), their
// frames, actions and clock pings handed to the page to send, the room's frames and its word (the
// view) handed in. Their 60 Hz steps no longer share the thread that draws the host's race: on a mid
// phone some 100 ms a second, which pushed the host's frames back. A timer calls them, as the page's
// did while hidden; a worker's timer keeps going while the page is hidden.
import type { KartView } from '../../../shared/games/kart/types.ts'
import type { RoomRealtime } from '../../lib/useRoom.ts'
import { createServerClock } from '../watch/serverClock.ts'
import { driveRoomBots, type FromRoomBot, type FromRoomBots, type ToRoomBots } from './roomBots.ts'

/** How often the bots are run up to the clock, ms */
const EVERY_MS = 16

const scope = self as unknown as {
  postMessage(message: FromRoomBots): void
  onmessage: ((event: MessageEvent<ToRoomBots>) => void) | null
}

/**
 * 2026-12-02 (docs/KART-PERF.md §25): what this worker says in one task (a run of the bots: each
 * kart's frame, an action) goes to the page as one message, in order, when the task is done: one
 * task on the page's main thread rather than one a kart
 */
let outbox: FromRoomBot[] = []
const flush = () => {
  const messages = outbox
  outbox = []
  if (messages.length === 1) scope.postMessage(messages[0]!)
  else if (messages.length > 1) scope.postMessage({ t: 'batch', messages })
}
const say = (message: FromRoomBot) => {
  if (outbox.length === 0) queueMicrotask(flush)
  outbox.push(message)
}

let view: KartView | null = null
const listeners = new Set<(data: Uint8Array) => void>()
const resumers = new Set<() => void>()
let started = false

scope.onmessage = (event) => {
  const message = event.data
  switch (message.t) {
    case 'start': {
      if (started) return
      started = true
      view = message.view
      // The page's performance.now(), from this worker's own
      const shift = performance.timeOrigin - message.origin
      const now = () => performance.now() + shift
      const realtime: RoomRealtime = {
        send(data) {
          say({ t: 'send', data })
          return true
        },
        listen(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        onResume(listener) {
          resumers.add(listener)
          return () => resumers.delete(listener)
        },
      }
      driveRoomBots(
        {
          realtime,
          actFor(seat, action) {
            say({ t: 'act', seat, action })
            return true
          },
          view: () => view as KartView,
          bots: message.bots,
        },
        {
          clock: createServerClock(realtime, now),
          each(run) {
            const timer = setInterval(run, EVERY_MS)
            return () => clearInterval(timer)
          },
          // Nothing drawn here: every step due, each run. A worker starved for a while (a busy
          // device) catches up at once instead of falling further behind the room
          busy: () => false,
        },
      )
      say({ t: 'ready' })
      return
    }
    case 'view':
      view = message.view
      return
    case 'data':
      for (const listener of listeners) listener(message.data)
      return
    case 'resume':
      for (const listener of resumers) listener()
  }
}
