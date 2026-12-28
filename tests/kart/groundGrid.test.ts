import { describe, expect, it } from 'vitest'
import { groundAt, terrainOf, type Ground, type Terrain } from '../../shared/kart/terrain.ts'
import { ALL_RACE_TRACK_IDS } from '../../shared/kart/tracks/list.ts'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import { inZone, ZONE_PAD } from '../../shared/kart/levels.ts'

// 2026-12-28 (docs/KART-PERF.md §73): on a track without branches, groundAt measures only the centre
// line's segments near the place (the grid §26 made for branches), when that proves the answer. It
// must be the full scan's ground bit for bit: here the full scan as it was, against groundAt, on every
// built-in track with terrain (reversed ones too), at places on the road, beside it and far off it.

/** A repeatable stream of numbers in [0, 1) */
function stream(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** groundAt's plain scan before §73, word for word, its bank included */
function fullScan(terrain: Terrain, x: number, z: number): Ground {
  const { points } = terrain
  const count = points.length
  let best = Infinity
  let y = points[0]?.y ?? 0
  let gx = 0
  let gz = 0
  let found = -1
  let foundT = 0
  for (let index = 0; index < count; index++) {
    const a = points[index]!
    const b = points[(index + 1) % count]!
    const sx = b.x - a.x
    const sz = b.z - a.z
    const lengthSq = sx * sx + sz * sz
    if (lengthSq === 0) continue
    const t = Math.max(0, Math.min(1, ((x - a.x) * sx + (z - a.z) * sz) / lengthSq))
    const px = a.x + sx * t
    const pz = a.z + sz * t
    const distance = (x - px) * (x - px) + (z - pz) * (z - pz)
    if (distance >= best) continue
    best = distance
    const rise = (b.y - a.y) / lengthSq
    y = a.y + (b.y - a.y) * t
    gx = rise * sx
    gz = rise * sz
    found = index
    foundT = t
  }
  const flat: Ground = { y, gx, gz, distance: Math.sqrt(best) }
  if (!terrain.banked || found < 0) return flat
  const a = points[found]!
  const b = points[(found + 1) % count]!
  const t = foundT
  const cant = (a.cant ?? 0) + ((b.cant ?? 0) - (a.cant ?? 0)) * t
  if (cant === 0) return flat
  const length = Math.hypot(b.x - a.x, b.z - a.z) || 1
  const dx = (b.x - a.x) / length
  const dz = (b.z - a.z) / length
  const across = (x - (a.x + (b.x - a.x) * t)) * -dz + (z - (a.z + (b.z - a.z) * t)) * dx
  return { ...flat, y: flat.y - across * cant, cant, rx: -dz, rz: dx }
}

const plainTracks = ALL_RACE_TRACK_IDS.flatMap((id) => {
  const track = raceTrack(id)
  const terrain = track ? terrainOf(track) : null
  // Branches go to groundOfRoads (§26's own grid); crossings only near them, the plain scan elsewhere
  return terrain && !terrain.forks ? [{ id, terrain }] : []
})

describe('the ground on a track without branches, from the segments near the place', () => {
  it('has tracks to check', () => {
    expect(plainTracks.length).toBeGreaterThan(10)
  })

  it.each(plainTracks.map(({ id }) => id))('%s: the full scan’s ground, bit for bit', (id) => {
    const { terrain } = plainTracks.find((one) => one.id === id)!
    const random = stream(73)
    const { points } = terrain
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (const point of points) {
      minX = Math.min(minX, point.x)
      maxX = Math.max(maxX, point.x)
      minZ = Math.min(minZ, point.z)
      maxZ = Math.max(maxZ, point.z)
    }
    let checked = 0
    let differ = 0
    for (let i = 0; i < 6000; i++) {
      let x: number
      let z: number
      if (i % 3 === 0) {
        // Anywhere round the track, up to 200 m out
        x = minX - 200 + random() * (maxX - minX + 400)
        z = minZ - 200 + random() * (maxZ - minZ + 400)
      } else {
        // Near the road: a point on a segment, moved up to 30 m (some exactly on a point)
        const index = Math.floor(random() * points.length)
        const a = points[index]!
        const b = points[(index + 1) % points.length]!
        const t = i % 7 === 0 ? 0 : random()
        const off = i % 11 === 0 ? 0 : (random() - 0.5) * 60
        const angle = random() * Math.PI * 2
        x = a.x + (b.x - a.x) * t + Math.cos(angle) * off
        z = a.z + (b.z - a.z) * t + Math.sin(angle) * off
      }
      // Round a crossing the levels decide (levels.ts, unchanged): left out here
      if (terrain.crossings && inZone(terrain.crossings, x, z, ZONE_PAD)) continue
      // Away from one the plain scan runs whatever `near` says: a height or none
      const near = i % 2 === 0 ? undefined : (random() - 0.5) * 40
      checked++
      if (JSON.stringify(groundAt(terrain, x, z, near)) !== JSON.stringify(fullScan(terrain, x, z))) differ++
    }
    expect(checked).toBeGreaterThan(3000)
    expect(differ).toBe(0)
  })
})
