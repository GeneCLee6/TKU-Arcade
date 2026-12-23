import { loadRoomStrings } from '../i18n/roomStrings.ts'
import { preload } from './preload.ts'

/** The room's chunk with the room's words in the page's language (roomStrings.ts), side by side */
export const roomChunk = preload(() => {
  const strings = loadRoomStrings()
  return import('../pages/RoomPage.tsx').then((module) => strings.then(() => module))
})

/**
 * 2026-12-23 (docs/BOARD-PERF.md §20): the room's code fetched ahead, from the lobby when it is idle
 * and the moment a room is asked for, so that the room does not wait for it. A failure is left for
 * the room's own loading, which tries again
 */
export function prefetchRoom(): void {
  void roomChunk.load().catch(() => {})
}
