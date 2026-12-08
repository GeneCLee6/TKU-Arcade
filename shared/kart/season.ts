// 2026-11-23 (owner: "think of it as an online game"; docs/KART-WORLD.md §4.5): what each season
// brought, for the menus' NEW marks. A season is a release, not a date (karts.ts's KART_SEASONS):
// raising CURRENT_SEASON there makes the next season's tracks and vehicles the new ones, and the
// last season's ordinary. Pure and small: /kart's menu and the garage read it.
import { CURRENT_SEASON, type KartId } from './karts.ts'

export interface SeasonRelease {
  readonly season: number
  /** The race tracks it added (their reversed tracks are new with them) */
  readonly tracks: readonly string[]
  /** The vehicles it added */
  readonly karts: readonly KartId[]
}

export const SEASON_RELEASES: readonly SeasonRelease[] = [
  { season: 1, tracks: [], karts: ['kite'] },
  // The hot spring climb and the left bank, and the blue magpie
  { season: 2, tracks: ['beitou', 'bali'], karts: ['magpie'] },
]

const release = (now: number): SeasonRelease | undefined =>
  SEASON_RELEASES.find((one) => one.season === now)

/** Whether a race track (or its reversed one) came with season `now` */
export const isNewTrack = (id: string, now: number = CURRENT_SEASON): boolean =>
  release(now)?.tracks.includes(id.endsWith('-rev') ? id.slice(0, -4) : id) ?? false

/** Whether a vehicle came with season `now` */
export const isNewKart = (id: KartId, now: number = CURRENT_SEASON): boolean =>
  release(now)?.karts.includes(id) ?? false
