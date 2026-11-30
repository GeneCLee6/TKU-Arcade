import { BufferAttribute, Mesh, Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import { createKartEffects } from '../../src/kart/art/effects.ts'
import { buildKartModel } from '../../src/kart/art/kartModel.ts'

// 2026-11-30 (docs/KART-PERF.md §16): the skid marks write and send only the pieces that are laid or
// still fading, not the whole ring every frame. What is drawn must be what the old full pass drew:
// every piece's opacity from its age, held dark for 60 % of its 40 s, then fading out

const SKID_FADE = 40
const SKID_OPACITY = 0.9

/** The skid marks' mesh: the dark one drawn first (renderOrder 1) */
function skidMesh(world: Object3D): Mesh {
  let found: Mesh | null = null
  world.traverse((object) => {
    if (object instanceof Mesh && object.renderOrder === 1) found = object
  })
  if (!found) throw new Error('no skid marks')
  return found
}

/**
 * What was sent since the last look: the ranges given, or all of it when marked with none (the
 * renderer clears them as it uploads)
 */
function sent(attribute: BufferAttribute, version: { last: number }): (index: number) => boolean {
  const marked = attribute.version !== version.last
  version.last = attribute.version
  const ranges = attribute.updateRanges.map((range) => ({ ...range }))
  attribute.clearUpdateRanges()
  if (marked && ranges.length === 0) return () => true
  return (index) =>
    marked && ranges.some((range) => index >= range.start && index < range.start + range.count)
}

describe.each([
  ['a kart of its own', false],
  ['another racer (lite)', true],
])('skid marks of %s', (_, lite) => {
  it('draw every piece as the full pass did, and send every piece that changed', () => {
    const world = new Object3D()
    const kart = buildKartModel(false, false, 'tide', 'spade')
    const effects = createKartEffects(world, kart, lite)
    const mesh = skidMesh(world)
    const positions = mesh.geometry.getAttribute('position') as BufferAttribute
    const colours = mesh.geometry.getAttribute('color') as BufferAttribute
    const pieces = positions.count / 4
    const born = new Float32Array(pieces).fill(-Infinity)
    const dark = new Float32Array(pieces)
    let lastPositions = Float32Array.from(positions.array as Float32Array)
    let lastColours = Float32Array.from(colours.array as Float32Array)
    // Pseudo-random, the same every run
    let seed = 7
    const random = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646
    let clock = 0
    let angle = 0
    let checked = 0
    const wrong: string[] = []
    const positionVersion = { last: positions.version }
    const colourVersion = { last: colours.version }
    // Long enough for the ring to be laid over and for the oldest marks to fade out, with breaks
    for (let frame = 0; frame < 5200; frame++) {
      const seconds = frame % 97 === 0 ? 0.1 : 1 / 30 + random() * 0.02
      clock += seconds
      // Drift for a while, drive straight for a while (the marks fade with nothing laid)
      const sliding = Math.floor(frame / 700) % 3 !== 2
      const skid = sliding ? 0.3 + 0.7 * random() : 0
      angle += seconds * 0.4
      const pose = { x: Math.cos(angle) * 60, z: Math.sin(angle) * 60, heading: angle + Math.PI / 2 }
      effects.update(
        pose,
        { speed: 20, steer: 0, drift: sliding ? 1 : 0, boosting: false, skid },
        seconds,
      )
      const now = positions.array as Float32Array
      const positionSent = sent(positions, positionVersion)
      for (let piece = 0; piece < pieces; piece++) {
        let laid = false
        for (let at = piece * 12; at < piece * 12 + 12; at++) {
          if (now[at] !== lastPositions[at]) {
            laid = true
            if (!positionSent(at)) wrong.push(`frame ${frame}: position ${at} not sent`)
          }
        }
        if (laid) {
          born[piece] = clock
          dark[piece] = Math.max(skid, 0) * (lite ? 0.75 : 1)
        }
      }
      lastPositions = Float32Array.from(now)
      const alphas = colours.array as Float32Array
      const colourSent = sent(colours, colourVersion)
      for (let piece = 0; piece < pieces; piece++) {
        const share = Math.max(0, 1 - (clock - born[piece]!) / SKID_FADE)
        const expected = Math.fround(Math.min(1, share * 2.5) * SKID_OPACITY * dark[piece]!)
        for (let corner = 0; corner < 4; corner++) {
          const at = (piece * 4 + corner) * 4 + 3
          if (alphas[at] !== expected) wrong.push(`frame ${frame}: piece ${piece} ${alphas[at]} not ${expected} (born ${born[piece]}, clock ${clock})`)
          if (alphas[at] !== lastColours[at] && !colourSent(at)) {
            wrong.push(`frame ${frame}: colour ${at} not sent`)
          }
        }
        checked++
      }
      lastColours = Float32Array.from(alphas)
      if (wrong.length > 0) break
    }
    expect(wrong.slice(0, 5)).toEqual([])
    // The ring was laid over at least once
    expect(born.every((one) => one > -Infinity)).toBe(true)
    expect(checked).toBeGreaterThan(0)
    effects.dispose?.()
    kart.dispose()
  }, 60_000)
})
