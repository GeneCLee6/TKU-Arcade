// 2026-12-10 (docs/KART-PERF.md): the sun's shadow map, made here rather than by three.js, for one
// difference: its colour. Only the depth is ever read (the PCF shader compares against it), but a
// render target must have a colour, and three.js's is four bytes a texel: clearing 2048x2048 of it
// was nearly all the shadow pass cost, 1.3 ms a frame on an Intel UHD 770. One byte a texel here;
// the depth, and so every shadow, is the same.
import {
  DepthFormat,
  DepthTexture,
  LessEqualCompare,
  LinearFilter,
  RedFormat,
  UnsignedIntType,
  WebGLRenderTarget,
} from 'three'

/**
 * What three.js's WebGLShadowMap would make for a light of its own on a PCFShadowMap renderer (its
 * `render`, r186), with a one-byte colour. Give it to `light.shadow.map` before the first frame
 */
export function createShadowMap(size: number): WebGLRenderTarget {
  const depthTexture = new DepthTexture(size, size, UnsignedIntType)
  depthTexture.name = 'sun.shadowMap'
  depthTexture.format = DepthFormat
  depthTexture.compareFunction = LessEqualCompare
  depthTexture.minFilter = LinearFilter
  depthTexture.magFilter = LinearFilter
  return new WebGLRenderTarget(size, size, { format: RedFormat, depthTexture })
}
