import { describe, expect, it } from 'vitest'
import { applyKart, kartSpec, seasonFlagship, type KartId } from '../../shared/kart/karts.ts'
import { KART_TUNING } from '../../shared/kart/physics.ts'
import { speedCapFor } from '../../shared/kart/race.ts'
import { FEEL_DRIVERS, feelRace } from '../../scripts/kart/feel.ts'
import { median } from '../../scripts/kart/meta.ts'
import { TRACK_META } from '../../shared/kart/meta.ts'

// The season's flagship, driven (2026-11-21, docs/KART-META.md §3; 2026-12-05 the second season's,
// the blue magpie, §7): in exact hands the quickest there is, and in a novice's not. The whole table
// (every vehicle, all 32 tracks, nine races each) is `npm run kart:meta`; here a few of its cells,
// the same races, so the same numbers.

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((seed) => seed * 7)
const FLAGSHIP = seasonFlagship()!

const races = new Map<string, number>()
const raced = (track: string, who: keyof typeof FEEL_DRIVERS, kart: KartId): number => {
  const key = `${track}/${who}/${kart}`
  const known = races.get(key)
  if (known !== undefined) return known
  const time = median(
    SEEDS.map((seed) => {
      const run = feelRace(track, FEEL_DRIVERS[who], applyKart(KART_TUNING, kart), seed)
      return run.finished ? run.seconds : 400
    }),
  )
  races.set(key, time)
  return time
}

/**
 * The flagship's target (owner 2026-11-22, docs/KART-META.md §3.1): against each track's quickest
 * other vehicle, the master's lead is at most this on any one track (and at most 1% on the mean of
 * all 32: `npm run kart:meta`, too long for a test)
 */
const MOST_LEAD = 0.035

describe('the season flagship', () => {
  it('is the second season’s: over the budget, and faster on a straight than any other', () => {
    expect(FLAGSHIP).toBe('magpie')
    expect(kartSpec(FLAGSHIP).tier).toBe('flagship')
    const own = applyKart(KART_TUNING, FLAGSHIP)
    for (const other of ['heron', 'kite', 'whale', 'hornet'] as const) {
      expect(own.topSpeed).toBeGreaterThan(applyKart(KART_TUNING, other).topSpeed)
      // ... and the room allows for it: its own cap (shared/kart/race.ts)
      expect(speedCapFor(FLAGSHIP)).toBeGreaterThan(speedCapFor(other))
    }
    // ... and harder to drive: twitchier, and a wall costs more
    expect(own.steerResponse).toBeGreaterThan(KART_TUNING.steerResponse * 2)
    expect(own.wallImpactLoss).toBeGreaterThan(KART_TUNING.wallImpactLoss)
    expect(own.wallScrapeDrag).toBeGreaterThan(KART_TUNING.wallScrapeDrag)
  })

  it('season 1’s is an expert again: the egret’s top speed, its own steering', () => {
    const kite = applyKart(KART_TUNING, 'kite')
    expect(kartSpec('kite').tier).toBe('expert')
    expect(kite.topSpeed).toBeCloseTo(applyKart(KART_TUNING, 'heron').topSpeed, 9)
    expect(kite.steerResponse).toBe(KART_TUNING.steerResponse)
  })

  it('the master is quicker in it than in the quickest other vehicle, by no more than 3.5%', () => {
    // Its two biggest leads (3.07% and 2.71%, docs/KART-META.md §7), against the quickest of the
    // rest on each (shared/kart/meta.ts)
    for (const track of ['fort-rev', 'bali']) {
      const other = raced(track, 'master', TRACK_META[track]!.podium[0])
      const lead = (other - raced(track, 'master', FLAGSHIP)) / other
      expect(lead, track).toBeGreaterThan(0)
      expect(lead, track).toBeLessThanOrEqual(MOST_LEAD)
    }
  }, 300_000)

  it('a novice is not: on the hillside lanes the entry bike is quicker in a novice’s hands', () => {
    expect(raced('lanes', 'novice', 'swift')).toBeLessThan(raced('lanes', 'novice', FLAGSHIP))
  }, 180_000)
})
