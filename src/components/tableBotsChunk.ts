import { preload } from '../lib/preload.ts'

/**
 * 2026-12-23 (docs/BOARD-PERF.md §23): computer players for a game the room plays them in
 * (TableBots.tsx), its own chunk, fetched as soon as the room is known to be waiting (RoomEntry)
 */
export const tableBotsChunk = preload(() => import('./TableBots.tsx'))
