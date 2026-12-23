import { preload } from '../../lib/preload.ts'

/**
 * 2026-12-23 (docs/BOARD-PERF.md §29): the podium (PodiumCeremony.tsx), its own chunk. KartScreen
 * shows it; RoomPage's RoomEntry fetches it for a kart room whose race is already over, through this
 * small module, so that the podium's list of chunks stays out of the room's first load
 */
export const podiumCeremony = preload(() => import('./PodiumCeremony.tsx'))
