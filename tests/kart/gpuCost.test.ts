import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { BackSide, InstancedMesh, LessEqualCompare, Mesh, RedFormat, Vector2, type Material, type WebGLRenderer } from 'three'
import { raceTrack } from '../../shared/kart/tracks/registry.ts'
import type { Track } from '../../shared/kart/track.ts'
import { DRAW_GROUND, DRAW_PLAIN, DRAW_SKY, DRAW_WATER_OVER, DRAW_WATER_UNDER } from '../../src/kart/art/drawOrder.ts'
import { buildTrackArt } from '../../src/kart/art/trackArt.ts'
import { loadTrackFeatures } from '../../src/kart/art/trackFeatures.ts'
import { loadTrackScenery } from '../../src/kart/art/trackScenery.ts'
import { createPost } from '../../src/kart/post.ts'
import { createShadowMap } from '../../src/kart/shadowMap.ts'

// 2026-12-10 (docs/KART-PERF.md): what a frame costs the GPU, the picture the same

beforeAll(() => {
  // jsdom draws no canvas: the textures come out blank, which is all this needs
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterAll(() => vi.restoreAllMocks())

describe('GPU cost', () => {
  it("resolves only the colour of the scene's smoothed buffer", () => {
    const renderer = {
      capabilities: { isWebGL2: true },
      extensions: { has: () => true },
      getDrawingBufferSize: (into: Vector2) => into.set(64, 36),
    } as unknown as WebGLRenderer
    const post = createPost(renderer, 'full', 4)!
    expect(post.smoothed).toBe(true)
    expect(post.target().depthBuffer).toBe(true)
    expect(post.target().resolveDepthBuffer).toBe(false)
    post.dispose()
  })

  it('compares the shadow depth as three.js does, beside a one-byte colour', () => {
    const map = createShadowMap(1024)
    expect([map.width, map.height]).toEqual([1024, 1024])
    expect(map.texture.format).toBe(RedFormat)
    expect(map.depthTexture?.compareFunction).toBe(LessEqualCompare)
    map.dispose()
  })

  // A flat one with a river over the grass, a hilly one, the sea under the land, the campus, the
  // night market's river
  it.each(['riverside', 'datun', 'harbour', 'tamkang', 'oldstreet'])(
    '%s: sky, water and ground after all that covers them, the sky the first of them',
    async (id) => {
      const track = raceTrack(id) as Track
      const [scenery, features] = await Promise.all([loadTrackScenery(track), loadTrackFeatures(track)])
      const art = buildTrackArt(track, { density: 0.35, shadows: true, anisotropy: 1, water: 0 }, scenery, features)
      try {
        const wide: Mesh[] = []
        art.group.traverse((object) => {
          if (object instanceof Mesh && object.renderOrder >= DRAW_SKY) wide.push(object)
        })
        const order = [DRAW_SKY, DRAW_WATER_OVER, DRAW_GROUND, DRAW_PLAIN, DRAW_WATER_UNDER]
        expect(order).toEqual([...order].sort((a, b) => a - b))
        for (const mesh of wide) {
          expect(order).toContain(mesh.renderOrder)
          // Among the opaque things: the order means nothing to the see-through ones' list
          expect((mesh.material as Material).transparent).toBe(false)
        }
        const skies = wide.filter((mesh) => mesh.renderOrder === DRAW_SKY)
        expect(skies).toHaveLength(1)
        expect((skies[0]!.material as Material).side).toBe(BackSide)
        // The ground is drawn over it: it writes no depth of its own
        expect((skies[0]!.material as Material).depthWrite).toBe(false)
        expect(wide.some((mesh) => mesh.renderOrder === DRAW_GROUND || mesh.renderOrder === DRAW_PLAIN)).toBe(true)
      } finally {
        art.dispose()
      }
    },
    30_000,
  )

  // 2026-12-11 (§41): a depth material shared by instances of different kinds builds its shaders in the
  // order they happen to be drawn, some of them in the middle of a race
  it.each(['tamkang', 'harbour', 'works'])('%s: the instanced casters of one depth material are of one kind', async (id) => {
    const track = raceTrack(id) as Track
    const [scenery, features] = await Promise.all([loadTrackScenery(track), loadTrackFeatures(track)])
    const art = buildTrackArt(track, { density: 1, shadows: true, anisotropy: 1, water: 0 }, scenery, features)
    const kinds = new Map<Material, Set<string>>()
    art.group.traverse((object) => {
      if (!(object instanceof InstancedMesh) || !object.castShadow) return
      const depth = object.customDepthMaterial!
      expect(depth).toBeDefined()
      const faces = [object.material].flat() as (Material & { map?: unknown })[]
      const seen = kinds.get(depth) ?? new Set()
      kinds.set(depth, seen.add([object.instanceColor !== null, ...faces.map((one) => `${!!one.map}/${one.side}`)].join()))
    })
    expect(kinds.size).toBeGreaterThan(1)
    for (const seen of kinds.values()) expect([...seen]).toHaveLength(1)
    art.dispose()
  })
})
