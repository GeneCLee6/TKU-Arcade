import { preload } from '../../lib/preload.ts'

// 2026-12-23 (docs/BOARD-PERF.md §33): what the screen shows only later in a round, out of its first
// chunk: the reveal (its number line the biggest drawing of the game) and the guesser's ordering.
// Fetched ahead from the waiting room with the screen (screenAhead.ts), and at idle once the screen is
// up; lazyFrom shows a chunk already here without a loading moment
export const revealChunk = preload(() => import('./RoundReveal.tsx'))
export const orderChunk = preload(() => import('./OrderList.tsx'))

export function fetchLaterParts(): void {
  void revealChunk.load().catch(() => {})
  void orderChunk.load().catch(() => {})
}
