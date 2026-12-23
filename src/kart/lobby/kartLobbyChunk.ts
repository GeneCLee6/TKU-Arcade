import { preload } from '../../lib/preload.ts'

/**
 * 2026-12-23 (docs/BOARD-PERF.md §20): the race room's waiting room (KartLobby.tsx), its own chunk,
 * fetched as soon as the room is known to be a kart room still waiting (RoomPage's RoomEntry)
 */
export const kartLobbyChunk = preload(() => import('./KartLobby.tsx'))
