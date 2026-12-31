// 2026-12-30 [prototype]: whether the screen is wide and tall enough for a table game's waiting room
// as a console's screen (ConsoleWaiting.tsx, through WaitingRoom.tsx). Anything smaller, a phone above
// all, keeps it as it was. False where there is no matchMedia (jsdom). The lobby (src/pages/HomePage.tsx)
// keeps its own copy of the same query: shared with this chunk, it would make the entry chunk bigger
import { useSyncExternalStore } from 'react'

export const CONSOLE_QUERY = '(min-width: 1200px) and (min-height: 760px)'

const query = typeof matchMedia === 'function' ? matchMedia(CONSOLE_QUERY) : null
const subscribe = (changed: () => void) => {
  query?.addEventListener('change', changed)
  return () => query?.removeEventListener('change', changed)
}

export const useConsoleScreen = () =>
  useSyncExternalStore(subscribe, () => query?.matches === true, () => false)

/** The same, now, outside React (a chunk to fetch ahead) */
export const isConsoleScreen = () => query?.matches === true
