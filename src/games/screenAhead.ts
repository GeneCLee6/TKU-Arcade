// 2026-12-23 (docs/BOARD-PERF.md §20): what a game's screen fetches ahead besides itself, once its own
// chunk is here (prefetchScreen): the kart's race view, whose import stays in the kart's chunk, so
// that its list of chunks is not in the room's first load
const ahead = new Map<string, () => void>()

export const fetchAlsoAhead = (gameId: string, fetch: () => void): void => void ahead.set(gameId, fetch)

export const fetchAhead = (gameId: string): void => ahead.get(gameId)?.()

// 2026-12-28 (docs/BOARD-PERF.md §34): what a game's screen shows at once in a game joined under way
// (spectrum's reveal and ordering), fetched as its chunk comes for such a room, rather than once the
// screen is up. Not the kart's race view: a screen under way fetches that itself, if it shows it
const underWay = new Map<string, () => void>()

export const fetchAlsoUnderWay = (gameId: string, fetch: () => void): void => void underWay.set(gameId, fetch)

export const fetchUnderWay = (gameId: string): void => underWay.get(gameId)?.()
