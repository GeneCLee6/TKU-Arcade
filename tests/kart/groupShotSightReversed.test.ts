import { afterAll, beforeAll, vi } from 'vitest'
import { ALL_RACE_TRACK_IDS } from '../../shared/kart/tracks/list.ts'
import { groupShotOnTracks } from './groupShot.ts'

// 2026-11-23 (docs/ARCHITECTURE.md §4.97): the group shot sees every driver on the reversed tracks
// (groupShotSight.test.ts has the tracks as drawn, and what the shot is)

beforeAll(() => {
  // jsdom draws no canvas: the textures come out blank, which is all this needs
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterAll(() => vi.restoreAllMocks())

groupShotOnTracks(ALL_RACE_TRACK_IDS.filter((id) => id.endsWith('-rev')))
