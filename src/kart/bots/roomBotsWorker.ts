// 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): the race room's computer karts in a worker of
// their own (roomBots.ts `startRoomBots`). The same bots as on the page (`driveRoomBots`), their
// frames, actions and clock pings handed to the page to send, the room's frames and its word (the
// view) handed in. Their 60 Hz steps no longer share the thread that draws the host's race: on a mid
// phone some 100 ms a second, which pushed the host's frames back. A timer calls them, as the page's
// did while hidden; a worker's timer keeps going while the page is hidden.
import type { KartView } from '../../../shared/games/kart/types.ts'
import type { RoomRealtime } from '../../lib/useRoom.ts'
import { createServerClock } from '../watch/serverClock.ts'
import { driveRoomBots, type FromRoomBots, type ToRoomBots } from './roomBots.ts'

/** How often the bots are run up to the clock, ms */
const EVERY_MS = 16

const scope = self as unknown as {
  postMessage(message: FromRoomBots): void
  onmessage: ((event: MessageEvent<ToRoomBots>) => void) | null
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
          scope.postMessage({ t: 'send', data })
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
            scope.postMessage({ t: 'act', seat, action })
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
      scope.postMessage({ t: 'ready' })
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
