// 2026-11-23: a track's thumbnail, the little map "My tracks", the share card and an import's preview
// show: its centre line laid out (layout.ts, cheap: no checks), drawn at the road's width as one
// stroked path, north up as on the race's minimap, with the start line marked. And what a list
// row says beside it: the length round and the best time this browser has driven on it. Pure apart
// from the records read (localStorage), and kept by code so that a long list is laid out once.
import { specHash } from '../../../shared/kart/editor/codec.ts'
import { CUSTOM_REVISION } from '../../../shared/kart/editor/build.ts'
import { layout } from '../../../shared/kart/editor/layout.ts'
import type { TrackSpec } from '../../../shared/kart/editor/spec.ts'
import { recordKey } from '../../../shared/kart/track.ts'
import { STEP_SECONDS } from '../../../shared/kart/physics.ts'
import { loadBestRun } from '../records.ts'

export interface Thumbnail {
  /** The centre line, closed or not, in metres */
  readonly d: string
  readonly viewBox: string
  /** The road's width at its widest, for the stroke */
  readonly width: number
  /** The start line's two ends */
  readonly start: readonly [number, number, number, number]
  /** Metres round (along the centre line) */
  readonly length: number
}

const MARGIN = 24

export function thumbnailOf(spec: TrackSpec): Thumbnail {
  const laid = layout(spec.pieces)
  const road = laid.road
  let length = 0
  let width = 28
  let minX = 0
  let maxX = 0
  let minZ = 0
  let maxZ = 0
  road.forEach((point, index) => {
    const next = road[(index + 1) % road.length]!
    if (index < road.length - 1) length += Math.hypot(next.x - point.x, next.z - point.z)
    width = Math.max(width, point.width)
    minX = Math.min(minX, point.x)
    maxX = Math.max(maxX, point.x)
    minZ = Math.min(minZ, point.z)
    maxZ = Math.max(maxZ, point.z)
  })
  // An open track's end: the last joint, which may be far from the last road point
  const end = laid.joints[laid.joints.length - 1]
  if (end) {
    const last = road[road.length - 1]
    if (last) length += Math.hypot(end.x - last.x, end.z - last.z)
    minX = Math.min(minX, end.x)
    maxX = Math.max(maxX, end.x)
    minZ = Math.min(minZ, end.z)
    maxZ = Math.max(maxZ, end.z)
  }
  const pad = MARGIN + width / 2
  const side = Math.max(maxX - minX, maxZ - minZ) + pad * 2
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const points = [...road.map((point) => [point.x, point.z] as const), ...(end ? [[end.x, end.z] as const] : [])]
  const d = points
    .map(([x, z], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(1)} ${z.toFixed(1)}`)
    .join('')
  const half = (road[0]?.width ?? 36) / 2
  return {
    d,
    viewBox: `${(cx - side / 2).toFixed(1)} ${(cz - side / 2).toFixed(1)} ${side.toFixed(1)} ${side.toFixed(1)}`,
    width,
    start: [-half, 0, half, 0],
    length,
  }
}

/** The key a custom track's records are kept under (build.ts names it the same way) */
export const customRecordKey = (spec: TrackSpec): string =>
  recordKey({ id: `custom-${specHash(spec.pieces, spec.bypasses)}`, revision: CUSTOM_REVISION })

/** The best run this browser has driven on the track, seconds; null for none */
export function bestSecondsOf(spec: TrackSpec): number | null {
  const best = loadBestRun(customRecordKey(spec))
  return best ? best.total * STEP_SECONDS : null
}

const known = new Map<string, Thumbnail>()
const KEEP = 64

/** The thumbnail of the track in `code` (its spec given), laid out once */
export function thumbnailFor(code: string, spec: TrackSpec): Thumbnail {
  const cached = known.get(code)
  if (cached) return cached
  const made = thumbnailOf(spec)
  if (known.size >= KEEP) known.delete(known.keys().next().value!)
  known.set(code, made)
  return made
}
