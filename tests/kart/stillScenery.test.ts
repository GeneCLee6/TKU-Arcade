import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'three'
import { RACE_TRACK_IDS } from '../../shared/kart/tracks/list.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import type { Track } from '../../shared/kart/track.ts'
import { buildTrackArt, type ArtLevel } from '../../src/kart/art/trackArt.ts'
import { loadTrackFeatures } from '../../src/kart/art/trackFeatures.ts'
import { loadTrackScenery } from '../../src/kart/art/trackScenery.ts'

// 2026-12-28 (docs/KART-PERF.md §75, src/kart/art/still.ts): a track's scenery that never moves keeps
// its matrix. On every track, at the highest and the lowest picture, the art runs a minute and a half
// of frames (its water, wheels, beams, the obstacles' clock); after each:
// - nothing frozen has moved (its position, turn and scale as built),
// - every object's world matrix is the one three.js works out with nothing frozen, bit for bit,
// - everything marked as moving is still moved.

beforeAll(() => {
  // jsdom draws no canvas: the textures come out blank, which is all this needs
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterAll(() => vi.restoreAllMocks())

const LEVELS: Record<string, ArtLevel> = {
  high: { density: 1, shadows: true, anisotropy: 1, water: 2 },
  low: { density: 0.35, shadows: false, anisotropy: 1, water: 0 },
}

const placeOf = (object: Object3D): string =>
  [...object.position.toArray(), ...object.quaternion.toArray(), ...object.scale.toArray()].join(',')

const pathOf = (object: Object3D): string => {
  const parts: string[] = []
  for (let at: Object3D | null = object; at; at = at.parent) parts.unshift(at.name || at.type)
  return parts.join('/')
}

describe('the scenery that stands still keeps its matrix', () => {
  const cases = RACE_TRACK_IDS.flatMap((id) => Object.keys(LEVELS).map((level) => [id, level] as const))

  it.each(cases)('%s, %s picture', async (id, levelName) => {
    const track = raceTrack(id) as Track
    const [scenery, features] = await Promise.all([loadTrackScenery(track), loadTrackFeatures(track)])
    const art = buildTrackArt(track, LEVELS[levelName]!, scenery, features)
    try {
      const all: Object3D[] = []
      art.group.traverse((object) => all.push(object))
      const still = all.filter((object) => object.userData.still === true)
      const movers = all.filter((object) => object.userData.moves === true)
      // Most of a track stands still
      expect(still.length).toBeGreaterThan(all.length / 2)
      const built = new Map(still.map((object) => [object, placeOf(object)]))
      const firstMatrix = new Map(movers.map((object) => [object, object.matrix.toArray().join(',')]))
      const moved = new Set<Object3D>()
      for (let frame = 1; frame <= 90; frame++) {
        // A second apart, and the obstacles' clock a second of steps on
        art.update(frame * 1.013)
        art.clock(frame * 61)
        art.group.updateMatrixWorld()
        const frozenWorlds = all.map((object) => object.matrixWorld.toArray())
        for (const object of still) {
          if (placeOf(object) !== built.get(object)) throw new Error(`${pathOf(object)} moved but is frozen`)
        }
        for (const object of movers) {
          if (object.matrix.toArray().join(',') !== firstMatrix.get(object)) moved.add(object)
        }
        // Every few frames: the world matrices with nothing frozen, as three.js would have them
        if (frame % 15 === 0) {
          for (const object of still) object.matrixAutoUpdate = true
          art.group.updateMatrixWorld(true)
          const differ = all.filter((object, index) => object.matrixWorld.toArray().join(',') !== frozenWorlds[index]!.join(','))
          for (const object of still) object.matrixAutoUpdate = false
          expect(differ.map(pathOf)).toEqual([])
        }
      }
      // What is marked as moving is still moved
      expect(movers.filter((object) => !moved.has(object)).map(pathOf)).toEqual([])
    } finally {
      art.dispose()
    }
  }, 60_000)
})
