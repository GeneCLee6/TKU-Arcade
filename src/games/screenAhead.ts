// 2026-12-23 (docs/BOARD-PERF.md §20): what a game's screen fetches ahead besides itself, once its own
// chunk is here (prefetchScreen): the kart's race view, whose import stays in the kart's chunk, so
// that its list of chunks is not in the room's first load
const ahead = new Map<string, () => void>()

export const fetchAlsoAhead = (gameId: string, fetch: () => void): void => void ahead.set(gameId, fetch)

export const fetchAhead = (gameId: string): void => ahead.get(gameId)?.()
