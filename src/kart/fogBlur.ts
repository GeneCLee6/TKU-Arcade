// 2026-12-11 (docs/KART-PERF.md §41): driven into a bank of sea fog, the view blurs a little under the
// fog's veil (race/HitHud.tsx). The veil did that with CSS (`backdrop-filter`) over the whole screen: the
// browser's compositor copied and blurred every pixel of the page again each frame, on top of the race's
// own drawing, and an integrated GPU lost several frames a second for as long as the fog lasted. The same
// blur is drawn here by the race itself, over the finished picture and its name tags: the canvas copied,
// blurred at half its size (two passes), and laid back over as far as the fog has closed in.
import {
  FramebufferTexture,
  LinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  UnsignedByteType,
  Vector2,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from 'three'

/** The blur's standard deviation, CSS pixels: what the veil's `blur(3px)` was */
export const FOG_BLUR_PX = 3
/** Samples either side of the middle one, a pass */
const REACH = 4
/** Samples a half-size pixel apart cover this much of a blur; a wider one spreads them */
const DENSE_SIGMA = 1.5
/** What shrinking the picture and stretching it back blurs by itself, half-size pixels squared */
const OWN_BLUR = 0.2

/**
 * The blur's samples at `pixelRatio` device pixels to a CSS pixel, for a picture half the canvas's size: how
 * far apart they are (its pixels) and their weights from the middle one out (all of them, both sides, add to 1)
 */
export function fogKernel(pixelRatio: number): { readonly step: number; readonly weights: readonly number[] } {
  const wanted = (FOG_BLUR_PX * pixelRatio) / 2
  const sigma = Math.sqrt(Math.max(0.1, wanted * wanted - OWN_BLUR))
  const step = Math.max(1, sigma / DENSE_SIGMA)
  const raw = Array.from({ length: REACH + 1 }, (_, i) => Math.exp(-((i * step) ** 2) / (2 * sigma * sigma)))
  const total = raw.reduce((sum, weight, i) => sum + (i === 0 ? weight : 2 * weight), 0)
  return { step, weights: raw.map((weight) => weight / total) }
}

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

const BLUR = /* glsl */ `
uniform sampler2D map;
uniform vec2 along;
uniform float weights[${REACH + 1}];
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(map, vUv).rgb * weights[0];
  for (int i = 1; i <= ${REACH}; i++) {
    vec2 away = along * float(i);
    sum += (texture2D(map, vUv + away).rgb + texture2D(map, vUv - away).rgb) * weights[i];
  }
  gl_FragColor = vec4(sum, 1.0);
}`

// The colours are the screen's already (sRGB), as the page's own blur takes them
const LAY = /* glsl */ `
uniform sampler2D map;
uniform float amount;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(map, vUv).rgb, amount);
}`

export interface FogBlur {
  /** Blurs what is on the canvas, `amount` (0 to 1) of the way */
  draw(renderer: WebGLRenderer, amount: number): void
  /** Its programs' meshes, for them to be built before the race (art/warm.ts): the passes', the screen's */
  readonly scene: Scene
  readonly passes: readonly Mesh[]
  readonly screen: Mesh
  /** The buffer the passes draw into */
  target(): WebGLRenderTarget
  dispose(): void
}

export function createFogBlur(): FogBlur {
  const geometry = new PlaneGeometry(2, 2)
  const weights = { value: [1, 0, 0, 0, 0] as number[] }
  const blur = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: BLUR,
    uniforms: { map: { value: null as Texture | null }, along: { value: new Vector2() }, weights },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const lay = new ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: LAY,
    uniforms: { map: { value: null as Texture | null }, amount: { value: 0 } },
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  })
  const pass = new Mesh(geometry, blur)
  const screen = new Mesh(geometry, lay)
  const scene = new Scene()
  for (const mesh of [pass, screen]) {
    mesh.frustumCulled = false
    mesh.visible = false
    scene.add(mesh)
  }
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const half = () =>
    new WebGLRenderTarget(1, 1, {
      type: UnsignedByteType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
    })
  const across = half()
  const down = half()
  let copy: FramebufferTexture | null = null
  const size = new Vector2()
  const corner = new Vector2(0, 0)
  let ratio = 0
  let step = 1

  const fit = (renderer: WebGLRenderer) => {
    renderer.getDrawingBufferSize(size)
    if (renderer.getPixelRatio() !== ratio) {
      ratio = renderer.getPixelRatio()
      const kernel = fogKernel(ratio)
      step = kernel.step
      weights.value = [...kernel.weights]
    }
    const image = copy?.image as { width: number; height: number } | undefined
    if (copy && image?.width === size.x && image.height === size.y) return copy
    copy?.dispose()
    copy = new FramebufferTexture(size.x, size.y)
    copy.minFilter = LinearFilter
    copy.magFilter = LinearFilter
    const width = Math.max(1, Math.round(size.x / 2))
    const height = Math.max(1, Math.round(size.y / 2))
    across.setSize(width, height)
    down.setSize(width, height)
    return copy
  }

  return {
    scene,
    passes: [pass],
    screen,
    target: () => across,
    draw(renderer, amount) {
      const autoClear = renderer.autoClear
      const target = renderer.getRenderTarget()
      renderer.autoClear = false
      renderer.setRenderTarget(null)
      const canvas = fit(renderer)
      renderer.copyFramebufferToTexture(canvas, corner)
      pass.visible = true
      screen.visible = false
      blur.uniforms.map!.value = canvas
      blur.uniforms.along!.value.set(step / across.width, 0)
      renderer.setRenderTarget(across)
      renderer.render(scene, flat)
      blur.uniforms.map!.value = across.texture
      blur.uniforms.along!.value.set(0, step / down.height)
      renderer.setRenderTarget(down)
      renderer.render(scene, flat)
      pass.visible = false
      screen.visible = true
      lay.uniforms.map!.value = down.texture
      lay.uniforms.amount!.value = amount
      renderer.setRenderTarget(null)
      renderer.render(scene, flat)
      renderer.setRenderTarget(target)
      renderer.autoClear = autoClear
    },
    dispose() {
      copy?.dispose()
      across.dispose()
      down.dispose()
      blur.dispose()
      lay.dispose()
      geometry.dispose()
    },
  }
}
