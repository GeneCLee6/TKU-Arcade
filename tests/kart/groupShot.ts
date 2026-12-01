// 2026-12-01: the group shot's sight lines on whole tracks, for groupShotSight.test.ts (the tracks as
// drawn) and groupShotSightReversed.test.ts (reversed): one file was the last of a full run, alone
// for minutes; two run side by side
import { afterAll, describe, expect, it } from 'vitest'
import type { Spot } from '../../shared/kart/course.ts'
import { gridSpot } from '../../shared/kart/race.ts'
import { groundAt, terrainOf } from '../../shared/kart/terrain.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import type { Track } from '../../shared/kart/track.ts'
import { buildTrackArt } from '../../src/kart/art/trackArt.ts'
import { loadTrackFeatures } from '../../src/kart/art/trackFeatures.ts'
import { loadTrackScenery } from '../../src/kart/art/trackScenery.ts'
import { createSightTest } from '../../src/kart/art/sightLine.ts'
import { groupHalfAngle, groupShotHidden, pickGroupAngle, type GroupAngle } from '../../src/kart/director.ts'

const SCREENS = [16 / 9, 844 / 390, 390 / 844]
const FULL_GRID = 8

/** The grid of `count` and its road's height at the pole, as the race has them */
function gridOf(track: Track, count: number): { spots: Spot[]; y: number } {
  const spots = Array.from({ length: count }, (_, slot) => gridSpot(track, slot))
  const terrain = terrainOf(track)
  const y = terrain ? groundAt(terrain, spots[0]!.x, spots[0]!.z).y : 0
  return { spots, y }
}

/** Every driver seen in the group shot on each of `ids` (jsdom's canvas stubbed by the caller) */
export function groupShotOnTracks(ids: readonly string[]): void {
  describe('the group shot on every track', () => {
    const chosen = new Map<string, GroupAngle[]>()
    afterAll(() => {
      // For the record (docs/ARCHITECTURE.md §4.97): where the opening stands on each track
      const moved = [...chosen].filter(([, angles]) => angles.some((angle) => angle !== 'front'))
      console.info(`group shot: ${moved.length} of ${chosen.size} tracks moved`, Object.fromEntries(moved))
    })

    for (const id of ids) {
      it(`sees every driver on ${id}`, async () => {
        const track = raceTrack(id) as Track
        const [scenery, features] = await Promise.all([loadTrackScenery(track), loadTrackFeatures(track)])
        const art = buildTrackArt(track, { density: 1, shadows: false, anisotropy: 1 }, scenery, features)
        try {
          const blocked = createSightTest(art.group)
          const angles: GroupAngle[] = []
          for (const count of [2, FULL_GRID]) {
            const { spots, y } = gridOf(track, count)
            for (const aspect of SCREENS) {
              const half = groupHalfAngle(aspect)
              const angle = pickGroupAngle(spots, blocked, y, half)
              angles.push(angle)
              expect({ id, count, aspect, angle, hidden: groupShotHidden(spots, angle, blocked, y, half) }).toEqual({
                id,
                count,
                aspect,
                angle,
                hidden: 0,
              })
              // Less motion asked for: one still shot, also clear
              const still = pickGroupAngle(spots, blocked, y, half, true)
              expect(groupShotHidden(spots, still, blocked, y, half, true)).toBe(0)
            }
          }
          chosen.set(id, angles)
        } finally {
          art.dispose()
        }
      }, 120_000)
    }
  })
}
