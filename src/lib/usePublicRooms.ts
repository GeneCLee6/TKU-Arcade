import { useEffect, useState } from 'react'
import { LOBBY_POLL_MS, type RoomListing } from '../../shared/protocol.ts'
import type { FeedState } from './lobbyFeed.ts'
import { fetchPublicRooms } from './rooms.ts'

export type PublicRooms = {
  /** Null until the first answer */
  rooms: RoomListing[] | null
  /** The last attempt failed; `rooms` is what we had */
  failed: boolean
  /** 2026-12-04: the LobbyDO pushes changes now (no polling) */
  live: boolean
}

/**
 * 2026-12-04 (docs/NETWORK.md §7): the home page's feed lets go after this long without a touch, so
 * that a tab left open on a desk does not hold a LobbyDO connection all day
 */
export const HOME_FEED_IDLE_MS = 5 * 60_000

/** The same rooms, shown the same (so a poll that changed nothing renders nothing) */
const sameRooms = (a: readonly RoomListing[] | null, b: readonly RoomListing[]): boolean =>
  a !== null &&
  a.length === b.length &&
  a.every((room, i) => room === b[i] || JSON.stringify(room) === JSON.stringify(b[i]))

/**
 * The public room list, kept fresh while the page is visible (a hidden tab costs nothing).
 * 2026-12-04: asked once (GET /api/lobby, the first paint shows that), then pushed by the LobbyDO
 * (src/lib/lobbyFeed.ts, loaded after that first answer so it stays out of the first screen). Polled
 * every LOBBY_POLL_MS as before while the feed is down between sockets, or for good where pushing
 * does not work; asked at once when the tab comes back
 */
export function usePublicRooms(): PublicRooms {
  const [state, setState] = useState<PublicRooms>({ rooms: null, failed: false, live: false })

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let latest = 0
    /** poll: on a timer; live: the feed brings changes; resting: the feed let go, nobody looks */
    let mode: 'poll' | 'live' | 'resting' = 'poll'
    let stopFeed: (() => void) | null = null
    let feedAsked = false

    const show = (rooms: RoomListing[]) =>
      setState((previous) =>
        sameRooms(previous.rooms, rooms) && !previous.failed
          ? previous
          : { rooms, failed: false, live: previous.live },
      )
    const setLive = (live: boolean) =>
      setState((previous) => (previous.live === live ? previous : { ...previous, live }))

    const schedule = () => {
      clearTimeout(timer)
      if (mode === 'poll' && !document.hidden) timer = setTimeout(() => void poll(), LOBBY_POLL_MS)
    }

    const poll = async () => {
      const mine = ++latest
      clearTimeout(timer)
      const rooms = await fetchPublicRooms(controller.signal)
      // Coming back to the tab starts a new one: only the newest goes on, or there would be two loops
      if (controller.signal.aborted || mine !== latest) return
      // The feed's list is newer than any answer that was on its way when it came
      if (mode !== 'live') {
        if (rooms) show(rooms)
        else setState((previous) => ({ ...previous, failed: true }))
      }
      schedule()
      if (!feedAsked) {
        feedAsked = true
        void startFeed()
      }
    }

    const startFeed = async () => {
      let watchLobby: typeof import('./lobbyFeed.ts').watchLobby
      try {
        ;({ watchLobby } = await import('./lobbyFeed.ts'))
      } catch {
        // The chunk did not load (offline, a deploy in between): polling as before
        return
      }
      if (controller.signal.aborted) return
      stopFeed = watchLobby(
        null,
        {
          onRooms: show,
          onState: (next: FeedState) => {
            setLive(next === 'live')
            if (next === 'live') {
              mode = 'live'
              clearTimeout(timer)
            } else if (next === 'resting') {
              mode = 'resting'
              clearTimeout(timer)
            } else {
              // Between sockets: polled as before, so a long reconnect does not freeze the list
              const was = mode
              mode = 'poll'
              if (was !== 'poll') schedule()
            }
          },
          onFallback: () => {
            setLive(false)
            // Polling as before; already on a timer unless the feed had been live or resting
            if (mode === 'poll') return
            mode = 'poll'
            schedule()
          },
        },
        { idleMs: HOME_FEED_IDLE_MS },
      )
    }

    const handleVisibility = () => {
      clearTimeout(timer)
      if (document.hidden) return
      // Back: asked at once, while the feed (if any) opens a new socket and its whole list follows
      if (mode !== 'live') {
        if (mode === 'resting') mode = 'poll'
        void poll()
      }
    }

    void poll()
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      controller.abort()
      clearTimeout(timer)
      stopFeed?.()
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [])

  return state
}
