import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedMesh,
  Mesh,
  Object3D,
  PerspectiveCamera,
  TorusGeometry,
  type Material,
} from 'three'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import type { Track } from '../../shared/kart/track.ts'
import { createKartEffects } from '../../src/kart/art/effects.ts'
import { buildKartModel } from '../../src/kart/art/kartModel.ts'
import { createSpeedLines } from '../../src/kart/art/speedLines.ts'
import { buildTrackArt } from '../../src/kart/art/trackArt.ts'
import { loadTrackFeatures } from '../../src/kart/art/trackFeatures.ts'
import { loadTrackScenery } from '../../src/kart/art/trackScenery.ts'
import { kartFestival } from '../../src/styles/kartTokens.ts'

// 2026-11-30 (docs/KART-PERF.md §17, ROADMAP Q3 second round): fewer draws and less of three.js's
// work a frame, the picture as it was

beforeAll(() => {
  // jsdom draws no canvas: the textures come out blank, which is all this needs
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterAll(() => vi.restoreAllMocks())

const materialsOf = (root: Object3D): Material[] => {
  const found = new Set<Material>()
  root.traverse((object) => {
    if (object instanceof Mesh) for (const one of [object.material].flat()) found.add(one as Material)
  })
  return [...found]
}

const LOOK = { speed: 0, steer: 0, drift: 0, boosting: false } as const

describe('draw cost', () => {
  it('draws every see-through two-sided glow in one pass (three.js would draw it twice, and look its shader up twice)', () => {
    const world = new Object3D()
    const kart = buildKartModel(false, false, 'tide', 'heart', {}, { far: true })
    createKartEffects(world, kart)
    const camera = new PerspectiveCamera()
    createSpeedLines(camera)
    const twoPass = [...materialsOf(world), ...materialsOf(kart.group), ...materialsOf(camera)].filter(
      (material) => material.transparent && material.side === DoubleSide && !material.forceSinglePass,
    )
    expect(twoPass).toEqual([])
    // Single pass is the same picture only for added light that writes no depth
    for (const material of [...materialsOf(world), ...materialsOf(kart.group), ...materialsOf(camera)]) {
      if (material.forceSinglePass && material.transparent && material.side === DoubleSide) {
        expect(material.blending).toBe(AdditiveBlending)
        expect(material.depthWrite).toBe(false)
      }
    }
  })

  it('takes a far kart out of the tree but what it draws and its thrusters, and puts it all back', () => {
    const kart = buildKartModel(false, false, 'tide', 'heart', { driver: 'medium' }, { far: true })
    const all = (): Set<Object3D> => {
      const found = new Set<Object3D>()
      kart.group.traverse((object) => found.add(object))
      return found
    }
    const near = all()
    kart.update(LOOK, 1 / 60)
    kart.detail(true)
    kart.update(LOOK, 1 / 60)
    const far = all()
    // Fewer pieces in the tree, every thruster still in it (the flame rides on it)
    expect(far.size).toBeLessThan(near.size)
    for (const nozzle of kart.nozzles) expect(far.has(nozzle)).toBe(true)
    const shownNear = [...near].filter((object) => object instanceof Mesh && object.visible)
    kart.detail(false)
    kart.update(LOOK, 1 / 60)
    const back = all()
    // Near again: the same pieces as before, shown as before, the far version out of the tree
    expect([...back].filter((object) => !near.has(object))).toEqual([])
    expect([...near].filter((object) => !back.has(object))).toEqual([])
    for (const mesh of shownNear) expect(mesh.visible).toBe(true)
    kart.dispose()
  })

  it('builds the arch as one mesh in its five colours, and draws no empty instanced mesh', async () => {
    const track = raceTrack('riverside') as Track
    const [scenery, features] = await Promise.all([loadTrackScenery(track), loadTrackFeatures(track)])
    const art = buildTrackArt(track, { density: 0.35, shadows: true, anisotropy: 1 }, scenery, features)
    try {
      const arch: Mesh[] = []
      art.group.traverse((object) => {
        if (object instanceof Mesh && object.geometry.getAttribute('color') && object.parent?.scale.y === 0.55) {
          arch.push(object)
        }
      })
      expect(arch).toHaveLength(1)
      const [mesh] = arch
      const band = new TorusGeometry(1, 1, 8, 6, Math.PI / 14).getAttribute('position').count
      const colours = mesh!.geometry.getAttribute('color')
      expect(colours.count).toBe(band * 14)
      for (let index = 0; index < 14; index++) {
        // The colour the band's own material had, as the GPU gets it (32-bit, like a uniform)
        const want = new Color(kartFestival.arch[index % kartFestival.arch.length])
        expect([colours.getX(index * band), colours.getY(index * band), colours.getZ(index * band)]).toEqual([
          Math.fround(want.r),
          Math.fround(want.g),
          Math.fround(want.b),
        ])
      }
      expect(mesh!.castShadow).toBe(true)
      for (const object of art.group.children) {
        if (object instanceof InstancedMesh && object.count === 0) expect(object.visible).toBe(false)
      }
    } finally {
      art.dispose()
    }
  })

  it('draws no skid marks or glowing trail while none shows', () => {
    const world = new Object3D()
    const kart = buildKartModel(false, false, 'tide', 'heart')
    const effects = createKartEffects(world, kart, true)
    const marks = () => {
      const found: Mesh[] = []
      world.traverse((object) => {
        if (object instanceof Mesh && (object.renderOrder === 1 || object.renderOrder === 2)) found.push(object)
      })
      return found
    }
    expect(marks()).toHaveLength(2)
    for (const mesh of marks()) expect(mesh.visible).toBe(false)
    // Another racer's kart in a drift: dark marks only, no glowing trail
    let x = 0
    for (let frame = 0; frame < 60; frame++) {
      x += 0.5
      effects.update({ x, z: 0, heading: Math.PI / 2 }, { ...LOOK, speed: 30, drift: 1 }, 1 / 60)
    }
    const [skids, trail] = marks().sort((a, b) => a.renderOrder - b.renderOrder)
    expect(skids!.visible).toBe(true)
    expect(trail!.visible).toBe(false)
  })
})
