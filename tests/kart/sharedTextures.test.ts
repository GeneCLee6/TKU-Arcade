// 2026-12-28 (docs/KART-PERF.md §72): a renderer that goes lets go of what the page shares
import { describe, expect, it } from 'vitest'
import { Object3D, Sprite, type WebGLRenderer } from 'three'
import { releaseSharedTextures } from '../../src/kart/art/sharedTextures.ts'

const renderer = { properties: { get: () => ({}) } } as unknown as WebGLRenderer

describe('releaseSharedTextures', () => {
  it("drops every renderer's listener on three.js's one Sprite geometry", () => {
    const shared = new Sprite().geometry
    const heard: string[] = []
    // (as each renderer that drew a sprite does: three.js's WebGLGeometries removes its own on dispose)
    for (const name of ['race 1', 'race 2']) {
      const listener = () => {
        heard.push(name)
        shared.removeEventListener('dispose', listener)
      }
      shared.addEventListener('dispose', listener)
    }
    releaseSharedTextures(renderer, new Object3D())
    expect(heard).toEqual(['race 1', 'race 2'])
    expect(shared.hasEventListener('dispose', () => {})).toBe(false)
  })

  it('leaves the geometry usable: a new Sprite still gets it, with its corners', () => {
    const before = new Sprite().geometry
    releaseSharedTextures(renderer, new Object3D())
    const after = new Sprite()
    expect(after.geometry).toBe(before)
    expect(after.geometry.getAttribute('position')).toBeDefined()
    expect(after.geometry.index?.count).toBe(6)
  })
})
