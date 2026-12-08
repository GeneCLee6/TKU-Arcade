// 2026-12-05 (docs/KART-PERF.md §33): the name tags over the other karts, drawn by WebGL on top of
// the finished picture instead of as page elements moved every frame. A tag moved by a CSS transform
// that is not on a layer of its own made the browser sort the page's layers out again every frame
// (layerize), and the canvas's frame then waited on that. Here every tag is one quad of a single mesh
// (one draw call for all of them), its picture cut from one canvas drawn when the names change.
//
// The rules are the page tags' (RaceView `Tag`, WatchParts `NameTag`): a fixed size on the screen
// whatever the distance, over everything (nothing hides a tag), its bottom centre `TAG_HEIGHT` over
// the kart as drawn, gone when that point is off the screen.
import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  DynamicDrawUsage,
  LinearFilter,
  Mesh,
  Scene,
  ShaderMaterial,
  Vector2,
  type Camera,
  type WebGLRenderer,
} from 'three'
import { color, fontSize, radius, space } from '../../styles/tokens.ts'
import type { ScreenPoint } from '../Scene.ts'

/** The race's look (an accent bar on the left, a team's bar under it) or the watching screens' */
export type TagLook = 'race' | 'watch'

export interface TagLabel {
  /** The kart's id in the scene (its seat) */
  readonly id: number
  readonly text: string
  readonly look: TagLook
  /** A team race: the side's colour under the name (any CSS colour, a token's variable included) */
  readonly edge?: string | null
}

/** Where a tag was drawn in the last frame, CSS pixels from the canvas's top left */
export interface TagRect {
  readonly id: number
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

export interface NameTags {
  /** The names to draw (redrawn only when they change) */
  label(labels: readonly TagLabel[]): void
  /** A kart whose tag is not drawn (the one a watcher follows); null for none */
  hide(id: number | null): void
  /** Lays the tags out over their karts (`at`: a kart's tag point on screen) and draws them */
  draw(renderer: WebGLRenderer, camera: Camera, at: (id: number) => ScreenPoint, width: number, height: number): void
  /** The tags drawn in the last frame */
  rects(): readonly TagRect[]
  /** Its scene and mesh, for the program to be built before the race (art/warm.ts) */
  readonly scene: Scene
  readonly mesh: Mesh
  dispose(): void
}

/** Name tags float this high over a kart, metres */
export const TAG_HEIGHT = 2.4

/** More than a room holds */
const MAX_TAGS = 16
/** The page tags' size: 14 px bold, 2 px over and under, 8 px either side, at most 12em wide */
const FONT_PX = fontSize.sm
const PAD_Y = 2
const PAD_X = space.sm
const BAR = 3
const MAX_WIDTH = 12 * FONT_PX
/** Between two tags in the picture, its pixels: none of one bleeds into the next when filtered */
const GUTTER = 2

const VERTEX = /* glsl */ `
uniform vec2 viewport;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.x / viewport.x * 2.0 - 1.0, 1.0 - position.y / viewport.y * 2.0, 0.0, 1.0);
}
`
// The picture's colours are the page's (sRGB), premultiplied: written as they are, like the page's
const FRAGMENT = /* glsl */ `
uniform sampler2D atlas;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(atlas, vUv);
}
`

interface Cut {
  readonly width: number
  readonly height: number
  /** Its place in the picture, 0 to 1 */
  readonly u0: number
  readonly v0: number
  readonly u1: number
  readonly v1: number
}

/** A CSS colour (a token's variable, a color-mix) as the page works it out */
function resolve(value: string): string {
  const probe = document.createElement('span')
  probe.style.color = value
  probe.style.display = 'none'
  document.body.append(probe)
  const resolved = getComputedStyle(probe).color
  probe.remove()
  return resolved
}

/** `text` cut to `room` pixels with an ellipsis, like the page's `text-overflow: ellipsis` */
function fit(context: CanvasRenderingContext2D, text: string, room: number): string {
  if (context.measureText(text).width <= room) return text
  const chars = [...text]
  while (chars.length > 0 && context.measureText(`${chars.join('')}…`).width > room) chars.pop()
  return `${chars.join('')}…`
}

export function createNameTags(): NameTags {
  const positions = new BufferAttribute(new Float32Array(MAX_TAGS * 4 * 3), 3)
  positions.setUsage(DynamicDrawUsage)
  const uvs = new BufferAttribute(new Float32Array(MAX_TAGS * 4 * 2), 2)
  uvs.setUsage(DynamicDrawUsage)
  const index = new Uint16Array(MAX_TAGS * 6)
  for (let i = 0; i < MAX_TAGS; i++) index.set([i * 4, i * 4 + 2, i * 4 + 1, i * 4 + 1, i * 4 + 2, i * 4 + 3], i * 6)
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', positions)
  geometry.setAttribute('uv', uvs)
  geometry.setIndex(new BufferAttribute(index, 1))
  geometry.setDrawRange(0, 0)

  const canvas = document.createElement('canvas')
  canvas.width = 1
  canvas.height = 1
  const makeTexture = () => {
    const texture = new CanvasTexture(canvas)
    texture.flipY = false
    texture.premultiplyAlpha = true
    texture.generateMipmaps = false
    texture.minFilter = LinearFilter
    texture.magFilter = LinearFilter
    return texture
  }
  let texture = makeTexture()
  const material = new ShaderMaterial({
    uniforms: { atlas: { value: texture }, viewport: { value: new Vector2(1, 1) } },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    transparent: true,
    premultipliedAlpha: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    fog: false,
  })
  const mesh = new Mesh(geometry, material)
  mesh.frustumCulled = false
  const scene = new Scene()
  scene.add(mesh)

  let cuts = new Map<number, Cut>()
  let key = ''
  let hidden: number | null = null
  let drawn: TagRect[] = []

  const paint = (labels: readonly TagLabel[]) => {
    const scale = Math.min(2, Math.max(1, window.devicePixelRatio || 1))
    const context = canvas.getContext('2d')
    if (!context) return
    const family = getComputedStyle(document.body).fontFamily || 'sans-serif'
    const fontCss = `700 ${FONT_PX}px ${family}`
    context.font = fontCss
    const metrics = context.measureText('Mg')
    const ascent = Math.ceil(metrics.fontBoundingBoxAscent || FONT_PX * 0.9)
    const lineHeight = ascent + Math.ceil(metrics.fontBoundingBoxDescent || FONT_PX * 0.25)
    const shown = labels.slice(0, MAX_TAGS).map((label) => {
      const bars = label.look === 'race' ? BAR : 0
      const room = MAX_WIDTH - 2 * PAD_X - bars
      const text = fit(context, label.text, room)
      const width = Math.ceil(Math.min(room, context.measureText(text).width) + 2 * PAD_X + bars)
      const edge = label.look === 'race' && label.edge ? label.edge : null
      const height = lineHeight + 2 * PAD_Y + (edge ? BAR : 0)
      return { label, text, width, height, bars, edge }
    })
    const pictureWidth = Math.max(1, Math.ceil((Math.max(1, ...shown.map((one) => one.width)) + GUTTER) * scale))
    const pictureHeight = Math.max(
      1,
      Math.ceil(shown.reduce((sum, one) => sum + one.height + GUTTER, GUTTER) * scale),
    )
    canvas.width = pictureWidth
    canvas.height = pictureHeight
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.clearRect(0, 0, pictureWidth, pictureHeight)
    const ink = {
      text: resolve(color.text),
      accent: resolve(color.accent),
      race: resolve(`color-mix(in srgb, ${color.bg} 78%, transparent)`),
      watch: resolve(`color-mix(in srgb, ${color.bg} 70%, transparent)`),
    }
    const next = new Map<number, Cut>()
    let y = GUTTER
    for (const one of shown) {
      const x = GUTTER / 2
      context.fillStyle = one.label.look === 'race' ? ink.race : ink.watch
      context.beginPath()
      if (one.label.look === 'watch') context.roundRect(x, y, one.width, one.height, radius.component)
      else context.rect(x, y, one.width, one.height)
      context.fill()
      if (one.label.look === 'race') {
        context.fillStyle = ink.accent
        context.fillRect(x, y, BAR, one.height)
      }
      if (one.edge) {
        context.fillStyle = resolve(one.edge)
        context.fillRect(x + BAR, y + one.height - BAR, one.width - BAR, BAR)
      }
      context.save()
      context.beginPath()
      context.rect(x + one.bars + PAD_X, y, one.width - one.bars - 2 * PAD_X, one.height)
      context.clip()
      context.font = fontCss
      context.fillStyle = ink.text
      context.textBaseline = 'alphabetic'
      context.fillText(one.text, x + one.bars + PAD_X, y + PAD_Y + ascent)
      context.restore()
      next.set(one.label.id, {
        width: one.width,
        height: one.height,
        u0: (x * scale) / pictureWidth,
        v0: (y * scale) / pictureHeight,
        u1: ((x + one.width) * scale) / pictureWidth,
        v1: ((y + one.height) * scale) / pictureHeight,
      })
      y += one.height + GUTTER
    }
    cuts = next
    // A picture of another size is another texture on the GPU
    texture.dispose()
    texture = makeTexture()
    material.uniforms.atlas!.value = texture
  }

  return {
    scene,
    mesh,
    label(labels) {
      const next = JSON.stringify(labels.map((one) => [one.id, one.text, one.look, one.edge ?? null]))
      if (next === key) return
      key = next
      paint(labels)
    },
    hide(id) {
      hidden = id
    },
    draw(renderer, camera, at, width, height) {
      drawn = []
      let count = 0
      const position = positions.array as Float32Array
      const uv = uvs.array as Float32Array
      for (const [id, cut] of cuts) {
        if (id === hidden || count >= MAX_TAGS) continue
        const point = at(id)
        if (!point) continue
        // As the page tag was placed: its bottom centre on the point, to the whole pixel
        const left = Math.round(Math.round(point.x) - cut.width / 2)
        const top = Math.round(point.y) - cut.height
        const right = left + cut.width
        const bottom = top + cut.height
        position.set([left, top, 0, right, top, 0, left, bottom, 0, right, bottom, 0], count * 12)
        uv.set([cut.u0, cut.v0, cut.u1, cut.v0, cut.u0, cut.v1, cut.u1, cut.v1], count * 8)
        drawn.push({ id, left, top, width: cut.width, height: cut.height })
        count++
      }
      geometry.setDrawRange(0, count * 6)
      if (count === 0) return
      positions.needsUpdate = true
      uvs.needsUpdate = true
      material.uniforms.viewport!.value.set(width, height)
      const autoClear = renderer.autoClear
      const target = renderer.getRenderTarget()
      renderer.autoClear = false
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
      renderer.setRenderTarget(target)
      renderer.autoClear = autoClear
    },
    rects: () => drawn,
    dispose() {
      geometry.dispose()
      material.dispose()
      texture.dispose()
    },
  }
}
