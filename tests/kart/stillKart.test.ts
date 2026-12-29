import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'three'
import { DRIVER_IDS } from '../../shared/kart/karts.ts'
import { OUTFIT_IDS } from '../../shared/kart/outfits.ts'
import { RACE_TRACK_IDS } from '../../shared/kart/tracks/list.ts'
import { KART_BODIES } from '../../src/kart/bodies.ts'
import type { DriverGesture } from '../../src/kart/driverGestures.ts'
import { buildKartModel, type KartLook, type KartModel } from '../../src/kart/art/kartModel.ts'

// 2026-12-29 (docs/KART-PERF.md §76, src/kart/art/still.ts): the pieces of a kart that nothing moves
// keep their matrix. On every track three karts, between them every body, driver and outfit, the
// player's (with its shadow), another racer's (its far look on and off), the ghost, one on the lobby's
// floor, one at the lowest picture, drive a minute and a half of frames: steering, drifting, boosting
// (the change of shape), in the air and landing, stunned, waving, cheering, on the podium. After each:
// - nothing frozen has moved (its position, turn and scale as built),
// - every object's world matrix is the one three.js works out with nothing frozen, bit for bit,
// - everything marked as moving that is drawn has been moved.
// And every piece but the top is either frozen or marked as moving.

beforeAll(() => {
  // jsdom draws no canvas: the textures come out blank, which is all this needs
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterAll(() => vi.restoreAllMocks())

type Role = 'player' | 'other' | 'ghost' | 'standing' | 'low'
const ROLES: readonly Role[] = ['player', 'other', 'ghost', 'standing', 'low']

const build = (role: Role, index: number): KartModel => {
  const body = KART_BODIES[index % KART_BODIES.length]!
  const driver = DRIVER_IDS[index % DRIVER_IDS.length]!
  const outfit = OUTFIT_IDS[Math.floor(index / 2) % OUTFIT_IDS.length]!
  switch (role) {
    case 'player':
      return buildKartModel(true, false, body, driver, { glow: 1.2, detail: 'high', driver: 'high' }, { shadowProxy: true, outfit })
    case 'other':
      return buildKartModel(false, false, body, driver, { detail: 'medium', driver: 'medium' }, { far: true, outfit })
    case 'ghost':
      return buildKartModel(false, true, body, driver)
    case 'standing':
      return buildKartModel(false, false, body, driver, { detail: 'high', driver: 'high' }, { standing: true, outfit })
    case 'low':
      return buildKartModel(false, false, body, driver, { detail: 'off', driver: 'low' }, { outfit })
  }
}

/** Frame `frame` of the drive: every way the look changes, in turn */
const lookAt = (frame: number): KartLook => {
  // A few short gestures, then the win: long enough for what it holds up, and Hartie's kiss to fly
  const gestures: (DriverGesture | undefined)[] = [undefined, 'wave', 'pump', 'podium', 'idle', 'ready']
  const gesture: DriverGesture | undefined = frame > 10 ? 'cheer' : gestures[Math.floor(frame / 2) % gestures.length]
  const steer = Math.sin(frame * 0.21)
  const boosting = frame % 40 >= 18 && frame % 40 < 34
  return {
    speed: 8 + 22 * Math.abs(Math.sin(frame * 0.07)) - (frame % 29 === 0 ? 12 : 0),
    steer,
    drift: frame % 30 >= 10 && frame % 30 < 22 ? Math.sign(steer) || 1 : 0,
    boosting,
    // A full boost changes the kart's shape, an instant one does not
    ...(boosting ? { boostKind: frame % 80 < 40 ? ('n2o' as const) : ('mini' as const) } : {}),
    bursts: Math.floor(frame / 17),
    burstPower: 0.7,
    skid: 0.6,
    charge: frame % 30 >= 16 && frame % 30 < 22 ? 2 : 0,
    airborne: frame % 45 >= 36,
    landings: Math.floor((frame + 9) / 45),
    ...(gesture ? { gesture } : {}),
    throttle: frame % 29 === 0 ? 0 : 1,
    dazed: frame % 50 >= 42 ? 1 : 0,
  }
}

const placeOf = (object: Object3D): string =>
  [...object.position.toArray(), ...object.quaternion.toArray(), ...object.scale.toArray()].join(',')

const pathOf = (object: Object3D): string => {
  const parts: string[] = []
  for (let at: Object3D | null = object; at; at = at.parent) parts.unshift(at.name || at.type)
  return parts.join('/')
}

const treeOf = (root: Object3D): Object3D[] => {
  const all: Object3D[] = []
  root.traverse((object) => all.push(object))
  return all
}

describe('the parts of a kart that stand still keep their matrix', () => {
  const cases = RACE_TRACK_IDS.flatMap((id, track) =>
    [0, 1, 2].map((slot) => {
      const index = track * 3 + slot
      return [id, ROLES[index % ROLES.length]!, index] as const
    }),
  )

  it.each(cases)('%s: a %s kart (%i)', (_id, role, index) => {
    const kart = build(role, index)
    try {
      // Every piece ever in the kart: the far looks are out of the tree until `detail` puts them in,
      // the near parts out of it while they are shown
      kart.detail(true)
      const farTree = treeOf(kart.group)
      kart.detail(false)
      const everything = [...new Set([...treeOf(kart.group), ...farTree])]
      const still = everything.filter((object) => object.userData.still === true)
      const movers = everything.filter((object) => object.userData.moves === true)
      // Every piece but the top (Scene.ts moves it) is frozen, marked as moving, or kept by hand
      expect(everything.filter((object) => object !== kart.group && !object.userData.still && !object.userData.moves && object.matrixAutoUpdate).map(pathOf)).toEqual([])
      const built = new Map(still.map((object) => [object, placeOf(object)]))
      const firstPlace = new Map(movers.map((object) => [object, placeOf(object)]))
      const moved = new Set<Object3D>()
      const drawn = new Set<Object3D>()
      for (let frame = 1; frame <= 90; frame++) {
        // Another racer's kart goes far and comes near again, as the camera leaves it and finds it
        if (role === 'other') kart.detail(frame % 24 >= 12)
        // Where Scene.ts puts it: along the road, turned, on a slope
        kart.group.position.set(frame * 0.5, 0.2 * Math.sin(frame * 0.1), -frame * 0.3)
        kart.group.rotation.set(0.05 * Math.sin(frame * 0.13), frame * 0.04, -0.03 * Math.cos(frame * 0.17), 'YXZ')
        kart.update(lookAt(frame), 1 / 60)
        kart.group.updateMatrixWorld()
        const tree = treeOf(kart.group)
        for (const object of tree) if (object.scale.x !== 0) drawn.add(object)
        const frozenWorlds = tree.map((object) => object.matrixWorld.toArray().join(','))
        for (const object of still) {
          if (placeOf(object) !== built.get(object)) throw new Error(`${pathOf(object)} moved but is frozen`)
        }
        for (const object of movers) {
          if (placeOf(object) !== firstPlace.get(object)) moved.add(object)
        }
        // Every few frames: the world matrices with nothing frozen, as three.js would have them
        if (frame % 10 === 0) {
          for (const object of still) object.matrixAutoUpdate = true
          kart.group.updateMatrixWorld(true)
          const differ = tree.filter((object, at) => object.matrixWorld.toArray().join(',') !== frozenWorlds[at])
          for (const object of still) object.matrixAutoUpdate = false
          expect(differ.map(pathOf)).toEqual([])
        }
      }
      // What is marked as moving, and drawn, is still moved: drawn, that is in the kart and not hidden
      // by its scale all along (a hand's shapes it never made, the last of Hartie's hearts in the air)
      expect(movers.filter((object) => drawn.has(object) && !moved.has(object)).map(pathOf)).toEqual([])
    } finally {
      kart.dispose()
    }
  }, 60_000)
})
