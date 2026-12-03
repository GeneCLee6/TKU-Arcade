// 2026-11-23: the editor's edits as pure functions of a spec, so that each is tested alone and Undo
// has only specs to keep: pieces put in, taken out (several at once), moved by a drag, copied and
// pasted; and the history Undo and Redo walk. A bypass (spec.ts) names pieces by their place in the
// list: when pieces move, its ends move with them; when a piece it begins or ends on goes, so does
// the bypass. Nothing here changes what a spec means or how it is coded (codec.ts).
import { LIMITS, type Bypass, type Piece, type TrackSpec } from '../../../shared/kart/editor/spec.ts'

/** How many changes Undo can take back */
export const HISTORY = 100

/**
 * The bypasses of `spec` once its pieces are rearranged: `where[i]` is the new place of the piece
 * that was at `i`, or -1 for one taken out. A bypass whose ends are gone, swapped or on the new
 * last piece goes
 */
function remapBypasses(
  bypasses: readonly Bypass[] | undefined,
  where: readonly number[],
  count: number,
): readonly Bypass[] | undefined {
  const kept = (bypasses ?? []).flatMap((bypass) => {
    const from = where[bypass.from] ?? -1
    const to = where[bypass.to] ?? -1
    if (from < 0 || to < 0 || from > to || to >= count - 1) return []
    return [{ ...bypass, from, to }]
  })
  return kept.length > 0 ? kept : undefined
}

function withPieces(spec: TrackSpec, pieces: Piece[], where: readonly number[]): TrackSpec {
  const bypasses = remapBypasses(spec.bypasses, where, pieces.length)
  const { bypasses: _old, ...rest } = spec
  return bypasses ? { ...rest, pieces, bypasses } : { ...rest, pieces }
}

/** Room for this many more pieces */
export const roomFor = (spec: TrackSpec): number => LIMITS.maxPieces - spec.pieces.length

/** `added` put in at `at` (0 to the end); null when the track has no room for them */
export function insertPieces(spec: TrackSpec, at: number, added: readonly Piece[]): TrackSpec | null {
  if (added.length === 0 || added.length > roomFor(spec)) return null
  const place = Math.max(0, Math.min(at, spec.pieces.length))
  const pieces = [...spec.pieces.slice(0, place), ...added, ...spec.pieces.slice(place)]
  const where = spec.pieces.map((_, i) => (i < place ? i : i + added.length))
  return withPieces(spec, pieces, where)
}

/** The pieces at `indices` taken out; null when that would leave none */
export function removePieces(spec: TrackSpec, indices: Iterable<number>): TrackSpec | null {
  const gone = new Set([...indices].filter((i) => i >= 0 && i < spec.pieces.length))
  if (gone.size === 0 || gone.size >= spec.pieces.length) return null
  const where: number[] = []
  let next = 0
  spec.pieces.forEach((_, i) => where.push(gone.has(i) ? -1 : next++))
  return withPieces(
    spec,
    spec.pieces.filter((_, i) => !gone.has(i)),
    where,
  )
}

/** The piece at `from` moved to `to` (its place after the move); null when nothing moves */
export function movePiece(spec: TrackSpec, from: number, to: number): TrackSpec | null {
  const count = spec.pieces.length
  if (from === to || from < 0 || to < 0 || from >= count || to >= count) return null
  const order = spec.pieces.map((_, i) => i)
  const [moved] = order.splice(from, 1)
  order.splice(to, 0, moved!)
  const where: number[] = []
  order.forEach((old, place) => (where[old] = place))
  return withPieces(
    spec,
    order.map((old) => spec.pieces[old]!),
    where,
  )
}

/** Copies of the pieces at `indices`, in the track's order */
export const copyPieces = (spec: TrackSpec, indices: Iterable<number>): Piece[] =>
  [...new Set(indices)]
    .filter((i) => i >= 0 && i < spec.pieces.length)
    .sort((a, b) => a - b)
    .map((i) => ({ ...spec.pieces[i]! }))

/** The indices from `a` to `b`, both in: a shift-click's range */
export const range = (a: number, b: number): number[] =>
  Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => Math.min(a, b) + k)

// ── Undo and redo ──────────────────────────────────────────────────────────────────────────────

export interface History {
  readonly past: readonly TrackSpec[]
  readonly present: TrackSpec
  readonly future: readonly TrackSpec[]
}

export const startHistory = (present: TrackSpec): History => ({ past: [], present, future: [] })

/** A change: the present goes on the past, and whatever was undone is forgotten */
export function commit(history: History, next: TrackSpec): History {
  if (next === history.present) return history
  return {
    past: [...history.past, history.present].slice(-HISTORY),
    present: next,
    future: [],
  }
}

/** A change that does not get a step of its own (typing a name): the present replaced */
export const amend = (history: History, next: TrackSpec): History => ({ ...history, present: next })

export function undo(history: History): History {
  const last = history.past[history.past.length - 1]
  if (!last) return history
  return {
    past: history.past.slice(0, -1),
    present: last,
    future: [history.present, ...history.future],
  }
}

export function redo(history: History): History {
  const [next, ...rest] = history.future
  if (!next) return history
  return { past: [...history.past, history.present], present: next, future: rest }
}
