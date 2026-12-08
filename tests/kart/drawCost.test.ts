import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  AdditiveBlending,
  Color,
  DoubleSide,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  Scene,
  Vector3,
  PerspectiveCamera,
  TorusGeometry,
  type Material,
} from 'three'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import type { Track } from '../../shared/kart/track.ts'
import { createKartEffects } from '../../src/kart/art/effects.ts'
import { buildKartModel } from '../../src/kart/art/kartModel.ts'
import { loadBodies } from '../../src/kart/art/bodyLoad.ts'
import { createKartPools } from '../../src/kart/art/kartPools.ts'
import { createPuffs } from '../../src/kart/art/puffs.ts'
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

  it("lays every kart's two pools of light in one instanced mesh, where each kart is, in its colours", () => {
    const scene = new Scene()
    const pools = createKartPools(scene)
    const karts = [0, 1, 2].map(() => buildKartModel(false, false, 'tide', 'heart', {}, { far: true, pools }))
    karts.forEach((kart, index) => {
      scene.add(kart.group)
      kart.group.position.set(index * 10, 0, 5)
      kart.update(LOOK, 1 / 60)
    })
    // No pool of its own on any kart: one draw for the field
    for (const kart of karts) {
      kart.group.traverse((object) => {
        if (object instanceof Mesh) expect((object.material as Material & { polygonOffsetFactor: number }).polygonOffsetFactor).not.toBe(-3)
      })
    }
    expect(pools.size).toBe(6)
    pools.place()
    expect(pools.mesh.count).toBe(6)
    expect(pools.mesh.visible).toBe(true)
    // The second kart's glow beneath it lies under it, flat on the road
    const matrix = new Matrix4()
    pools.mesh.getMatrixAt(2, matrix)
    const at = new Vector3().setFromMatrixPosition(matrix)
    expect(at.x).toBeCloseTo(10)
    expect(at.z).toBeCloseTo(5)
    // A kart taken off the road: its pools drawn at no size; gone: no pools
    scene.remove(karts[1]!.group)
    pools.place()
    pools.mesh.getMatrixAt(2, matrix)
    expect(matrix.elements.slice(0, 12).every((value) => value === 0)).toBe(true)
    karts[1]!.dispose()
    expect(pools.size).toBe(4)
    pools.dispose()
  })

  it("draws a far kart's lamps as one and its own paints with the shared paint, the colours as they were", () => {
    const kart = buildKartModel(false, false, 'tide', 'heart', { driver: 'low' }, { far: true })
    kart.detail(true)
    kart.update({ ...LOOK, speed: 20 }, 1 / 60)
    const shown: Mesh[] = []
    kart.group.traverse((object) => {
      if (object instanceof Mesh && object.visible && object.parent?.visible !== false) shown.push(object)
    })
    const lamps = shown.filter((mesh) => mesh.geometry.getAttribute('litSlot'))
    expect(lamps).toHaveLength(1)
    // The near version's lamp materials, in their slots: what the far one draws, as they change
    const material = lamps[0]!.material as MeshBasicMaterial
    expect(material.toneMapped).toBe(false)
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: '#include <common>\n#include <color_fragment>',
    }
    material.onBeforeCompile(shader as never, undefined as never)
    const colours = shader.uniforms.litColours!.value as Color[]
    expect(colours).toHaveLength(5)
    // A part with a paint of its own merged into the shared paint, marked as having had no bump
    const paints = shown.filter((mesh) => mesh.geometry.getAttribute('paintEnv'))
    expect(paints).toHaveLength(1)
    const envs = paints[0]!.geometry.getAttribute('paintEnv')
    const woven = new Set<number>()
    for (let index = 0; index < envs.count; index++) woven.add(envs.getY(index))
    expect([...woven].some((value) => value < 0)).toBe(true)
    kart.dispose()
  })

  it("draws the vents' steam as one mesh, each puff its own opacity", () => {
    const puffs = createPuffs(new IcosahedronGeometry(1, 1), '#ffffff', 3)
    puffs.set(1, 4, 5, 6, 2, 0.25)
    puffs.done()
    const matrix = new Matrix4()
    puffs.mesh.getMatrixAt(1, matrix)
    expect(new Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([4, 5, 6])
    expect(puffs.mesh.geometry.getAttribute('puffOpacity').getX(1)).toBe(Math.fround(0.25))
  })

  // 2026-12-03 (docs/KART-PERF.md §26, ROADMAP Q6): a new track draws no more of its own than the
  // heaviest there was (Datun Hill): every visible mesh of the track's scene, an instanced one with
  // instances counted once
  // 2026-12-05 (docs/KART-PERF.md §32): the second season's flagship, near (every part its own draw)
  it('the blue magpie draws no more parts, nor more triangles, than the black kite', async () => {
    await loadBodies(['kite', 'magpie'])
    const count = (body: 'kite' | 'magpie') => {
      const kart = buildKartModel(true, false, body, 'heart', { driver: 'low' })
      kart.update({ ...LOOK, speed: 20 }, 1 / 60)
      let parts = 0
      let triangles = 0
      kart.group.traverse((object) => {
        if (!(object instanceof Mesh)) return
        parts++
        const { geometry } = object
        triangles += (geometry.index?.count ?? geometry.getAttribute('position').count) / 3
      })
      kart.dispose()
      return { parts, triangles }
    }
    const kite = count('kite')
    const magpie = count('magpie')
    expect(magpie.parts).toBeLessThanOrEqual(kite.parts)
    expect(magpie.triangles).toBeLessThanOrEqual(kite.triangles)
  })

  it('season 2’s tracks draw no more meshes than Datun Hill', async () => {
    const drawn = async (id: string) => {
      const track = raceTrack(id) as Track
      const [scenery, features] = await Promise.all([loadTrackScenery(track), loadTrackFeatures(track)])
      const art = buildTrackArt(track, { density: 0.7, shadows: true, anisotropy: 1 }, scenery, features)
      let count = 0
      art.group.traverseVisible((object) => {
        if (object instanceof InstancedMesh && object.count === 0) return
        if (object instanceof Mesh) count++
      })
      return count
    }
    const datun = await drawn('datun')
    for (const id of ['beitou', 'bali']) expect(await drawn(id), id).toBeLessThanOrEqual(datun)
  }, 60_000)
})
