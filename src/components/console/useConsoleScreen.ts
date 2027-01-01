// 2026-12-30 [prototype]: whether the screen is wide and tall enough for a table game's waiting room
// as a console's screen (ConsoleWaiting.tsx, through WaitingRoom.tsx). Anything smaller, a phone above
// all, keeps it as it was. False where there is no matchMedia (jsdom). The query is ./consoleQuery.ts's,
// the lobby's and the result's too
import { useSyncExternalStore } from 'react'
import { CONSOLE_QUERY } from './consoleQuery.ts'

const query = typeof matchMedia === 'function' ? matchMedia(CONSOLE_QUERY) : null
const subscribe = (changed: () => void) => {
  query?.addEventListener('change', changed)
  return () => query?.removeEventListener('change', changed)
}

export const useConsoleScreen = () =>
  useSyncExternalStore(subscribe, () => query?.matches === true, () => false)

/** The same, now, outside React (a chunk to fetch ahead) */
export const isConsoleScreen = () => query?.matches === true
