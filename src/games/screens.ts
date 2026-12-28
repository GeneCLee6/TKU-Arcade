// Each game's screen, loaded only when a room gets that far (docs/ARCHITECTURE.md). A game with no
// entry here plays in the room's general layout, with nothing to show but the members.
import type { ComponentType, LazyExoticComponent } from 'react'
import type { GameProjection } from '../../shared/games/types.ts'
import type { RoomParts } from '../components/GameLayout.tsx'
import { lazyFrom, preload, type Preload } from '../lib/preload.ts'
import { fetchAhead, fetchUnderWay } from './screenAhead.ts'
import { loadDetailStrings } from './promotion/detailStrings.ts'
import { loadFullStrings } from './promotion/full/fullStrings.ts'
import { loadScreenStrings } from './screenStrings.ts'
import { loadKartRoomStrings } from './kart/roomStrings.ts'

export interface GameScreenProps {
  /** The room around the game: a screen puts its board inside `GameLayout` and hands this on */
  room: RoomParts
  game: GameProjection
}

type GameScreen = LazyExoticComponent<ComponentType<GameScreenProps>>

type ScreenModule = Promise<{ default: ComponentType<GameScreenProps> }>

// A screen and its words in the page's language, fetched side by side (screenStrings.ts): the screen
// shows with them, never before. The kart and promotion load their own the same way
const withStrings = (gameId: string, load: () => ScreenModule) =>
  preload(() => {
    const strings = loadScreenStrings(gameId)
    return load().then((module) => strings.then(() => module))
  })

type ScreenChunk = Preload<Awaited<ScreenModule>>

// 2026-12-23 (docs/BOARD-PERF.md §20): each screen's chunk, which its lazy component and
// prefetchScreen share: fetched once, whoever asks first, and once here shown without a loading moment
const CHUNKS: Record<string, ScreenChunk> = {
  // The simple board's words, one language at a time too (2026-11-23)
  promotion: preload(() => {
    const strings = loadDetailStrings()
    return import('./promotion/PromotionScreen.tsx').then((module) => strings.then(() => module))
  }),
  'silent-table': withStrings('silent-table', () => import('./silent-table/SilentTableScreen.tsx')),
  spectrum: withStrings('spectrum', () => import('./spectrum/SpectrumScreen.tsx')),
  bluff: withStrings('bluff', () => import('./bluff/BluffScreen.tsx')),
  'odd-word': withStrings('odd-word', () => import('./odd-word/OddWordScreen.tsx')),
  lantern: withStrings('lantern', () => import('./lantern/LanternScreen.tsx')),
  tiles: withStrings('tiles', () => import('./tiles/TilesScreen.tsx')),
  'word-bridge': withStrings('word-bridge', () => import('./word-bridge/WordBridgeScreen.tsx')),
  'clue-clash': withStrings('clue-clash', () => import('./clue-clash/ClueClashScreen.tsx')),
  kite: withStrings('kite', () => import('./kite/KiteScreen.tsx')),
  traders: withStrings('traders', () => import('./traders/TradersScreen.tsx')),
  'secret-scroll': withStrings('secret-scroll', () => import('./secret-scroll/SecretScrollScreen.tsx')),
  wasabi: withStrings('wasabi', () => import('./wasabi/WasabiScreen.tsx')),
  palace: withStrings('palace', () => import('./palace/PalaceScreen.tsx')),
  holdem: withStrings('holdem', () => import('./holdem/HoldemScreen.tsx')),
  misery: withStrings('misery', () => import('./misery/MiseryScreen.tsx')),
  // 2026-12-23 (docs/BOARD-PERF.md §33): the race room's own words, one language at a time too
  kart: preload(() => {
    const strings = loadKartRoomStrings()
    return import('./kart/KartScreen.tsx').then((module) => strings.then(() => module))
  }),
}

const screenOf = (chunk: ScreenChunk): GameScreen => lazyFrom(chunk, (module) => module.default)

const SCREENS: Partial<Record<string, GameScreen>> = Object.fromEntries(
  Object.entries(CHUNKS).map(([gameId, chunk]) => [gameId, screenOf(chunk)]),
)

// The full edition of promotion (C7) is a screen of its own: a simple game never loads its board.
// Its words, in the page's language, load alongside it (fullStrings.ts)
const promotionFull: ScreenChunk = preload(() => {
  const strings = loadFullStrings()
  return import('./promotion/full/FullScreen.tsx').then((module) => strings.then(() => module))
})
const PROMOTION_FULL: GameScreen = screenOf(promotionFull)

/**
 * 2026-12-23 (docs/BOARD-PERF.md §20): a game's screen fetched ahead, from the waiting room once the
 * game is picked, so that starting it does not wait for its code; then what the screen asks for
 * besides (screenAhead.ts: the kart's race view, three.js and all). A failure is left for the
 * screen's own loading, which tries again
 */
export function prefetchScreen(gameId: string, edition?: string, ahead: () => boolean = () => true): void {
  const chunk = gameId === 'promotion' && edition === 'full' ? promotionFull : CHUNKS[gameId]
  void chunk
    ?.load()
    // 2026-12-23 (docs/BOARD-PERF.md §26): only if still wanted once the screen is here (the waiting
    // room still up; never for a game already under way, whose screen fetches what it shows).
    // 2026-12-23 (§35): by edition, where a game has two screens (promotion's brush faces).
    // 2026-12-28 (§34): for one under way, what its screen shows at once there (fetchAlsoUnderWay)
    .then(() =>
      ahead() ? fetchAhead(chunk === promotionFull ? 'promotion:full' : gameId) : fetchUnderWay(gameId),
    )
    .catch(() => {})
}

/** The screen for a game, by its view where a game has more than one (promotion's `edition`) */
export const gameScreen = (gameId: string, view?: unknown): GameScreen | null =>
  gameId === 'promotion' && (view as { edition?: unknown } | undefined)?.edition === 'full'
    ? PROMOTION_FULL
    : (SCREENS[gameId] ?? null)
