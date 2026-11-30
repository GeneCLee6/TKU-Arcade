// 2026-11-23: for each problem the checks find (shared/kart/editor/build.ts), what to do about it:
// a line of advice, and for the ones with a single right answer, the change itself, which the
// editor offers as a button ("Fix it": the bend opened to the least radius that works, the slope
// eased to the most it may climb, the loop closed). A fix is an ordinary edit and Undo takes it
// back. The checks are not loosened: a fixed track is built and checked again like any other.
import type { Problem } from '../../../shared/kart/editor/build.ts'
import { closeLoop } from '../../../shared/kart/editor/close.ts'
import { pieceLength } from '../../../shared/kart/editor/layout.ts'
import { tenth, type Piece, type TrackSpec } from '../../../shared/kart/editor/spec.ts'
import type { KartEditorKey } from '../../../shared/kart/i18n.editor.ts'

export interface Fix {
  /** What to do, in words */
  readonly advice: KartEditorKey
  readonly params?: Readonly<Record<string, number>>
  /** The change that does it, when there is one; null when it cannot be made here */
  readonly apply?: (spec: TrackSpec) => TrackSpec | null
}

function editPiece(spec: TrackSpec, index: number, edit: (piece: Piece) => Piece | null): TrackSpec | null {
  const piece = spec.pieces[index]
  if (!piece) return null
  const next = edit(piece)
  if (!next) return null
  return { ...spec, pieces: spec.pieces.map((one, i) => (i === index ? next : one)) }
}

export function fixFor(problem: Problem): Fix {
  const params = problem.params ?? {}
  const piece = problem.pieces[0]
  switch (problem.code) {
    case 'tight':
      return {
        advice: 'kart.editor.fix.tight',
        params,
        apply: (spec) =>
          piece === undefined
            ? null
            : editPiece(spec, piece, (one) =>
                one.kind === 'turn' ? { ...one, radius: params.radius ?? one.radius } : null,
              ),
      }
    case 'steep':
      return {
        advice: 'kart.editor.fix.steep',
        params,
        apply: (spec) =>
          piece === undefined
            ? null
            : editPiece(spec, piece, (one) =>
                one.kind === 'slope'
                  ? { ...one, rise: Math.sign(one.rise) * Math.max(1, params.rise ?? 1) }
                  : null,
              ),
      }
    case 'bank':
      return {
        advice: 'kart.editor.fix.bank',
        params,
        apply: (spec) =>
          piece === undefined
            ? null
            : editPiece(spec, piece, (one) => {
                if (one.kind !== 'turn') return null
                const most = Math.floor(tenth(pieceLength(one) / 4.5))
                const { bank: _old, ...level } = one
                return most >= 1 ? { ...level, bank: most } : level
              }),
      }
    case 'open':
      return {
        advice: 'kart.editor.fix.open',
        apply: (spec) => {
          const added = closeLoop(spec)
          return added ? { ...spec, pieces: [...spec.pieces, ...added] } : null
        },
      }
    case 'level':
      return { advice: 'kart.editor.fix.level', params }
    case 'high':
      return { advice: 'kart.editor.fix.high', params }
    case 'short':
      return { advice: 'kart.editor.fix.short', params }
    case 'long':
      return { advice: 'kart.editor.fix.long', params }
    case 'grid':
      return { advice: 'kart.editor.fix.grid' }
    case 'boxes':
      return { advice: 'kart.editor.fix.boxes', params }
    case 'pieces':
      return { advice: 'kart.editor.fix.pieces', params }
    case 'crosses':
      return { advice: 'kart.editor.fix.crosses' }
    case 'crossing':
      return { advice: 'kart.editor.fix.crossing' }
    case 'bypass':
      return { advice: 'kart.editor.fix.bypass' }
    case 'obstacle':
      return { advice: 'kart.editor.fix.obstacle' }
  }
}
