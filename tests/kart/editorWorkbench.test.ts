// 2026-11-30 (ROADMAP Q6): the editor's workbench, in the pure parts the page calls: the templates
// (each legal as the server would take it, and its code within the share limit), the edits Undo and
// Redo walk, copy and paste, moving a piece with a bypass on the track, the fixes offered with the
// problems, the thumbnail, and the expert's lap round a template.
import { describe, expect, it } from 'vitest'
import { buildSpec } from '../../shared/kart/editor/build.ts'
import { encodeSpec, MAX_CODE_CHARS } from '../../shared/kart/editor/codec.ts'
import { customTrack } from '../../shared/kart/editor/custom.ts'
import { slope, starterSpec, straight, turn, type TrackSpec } from '../../shared/kart/editor/spec.ts'
import { runBotCheck } from '../../src/kart/editor/botCheck.ts'
import {
  commit,
  copyPieces,
  HISTORY,
  insertPieces,
  movePiece,
  range,
  redo,
  removePieces,
  startHistory,
  undo,
} from '../../src/kart/editor/edits.ts'
import { fixFor } from '../../src/kart/editor/fixes.ts'
import { TEMPLATES } from '../../src/kart/editor/templates.ts'
import { thumbnailOf } from '../../src/kart/editor/thumbnail.ts'

describe('templates', () => {
  it.each(TEMPLATES.map((template) => [template.id, template] as const))(
    '%s is legal as a room would take it, and its code fits a link',
    (_id, template) => {
      const spec = template.make()
      expect(buildSpec(spec).problems).toEqual([])
      const code = encodeSpec(spec)
      expect(code.length).toBeLessThanOrEqual(MAX_CODE_CHARS)
      expect(customTrack(code).ok).toBe(true)
    },
  )

  it('has between four and six, each its own', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(4)
    expect(TEMPLATES.length).toBeLessThanOrEqual(6)
    expect(new Set(TEMPLATES.map((template) => template.id)).size).toBe(TEMPLATES.length)
  })
})

describe('edits and history', () => {
  const base = starterSpec()

  it('takes a change back and does it again', () => {
    let history = startHistory(base)
    const added = insertPieces(base, 1, [straight(60)])!
    history = commit(history, added)
    expect(history.present.pieces.length).toBe(base.pieces.length + 1)
    history = undo(history)
    expect(history.present).toBe(base)
    history = redo(history)
    expect(history.present).toBe(added)
    // A new change forgets what was undone
    history = undo(history)
    history = commit(history, removePieces(base, [0])!)
    expect(history.future).toEqual([])
    expect(redo(history)).toBe(history)
  })

  it('keeps at most HISTORY steps', () => {
    let history = startHistory(base)
    for (let i = 0; i < HISTORY + 20; i++) {
      history = commit(history, { ...history.present, name: `n${i}` })
    }
    expect(history.past.length).toBe(HISTORY)
  })

  it('copies pieces in order and pastes copies, not the same objects', () => {
    const copied = copyPieces(base, [2, 0, 2])
    expect(copied).toEqual([base.pieces[0], base.pieces[2]])
    expect(copied[0]).not.toBe(base.pieces[0])
    const pasted = insertPieces(base, base.pieces.length, copied)!
    expect(pasted.pieces.slice(-2)).toEqual(copied)
  })

  it('removes several at once but never the last one', () => {
    const two = removePieces(base, [0, 1])!
    expect(two.pieces.length).toBe(base.pieces.length - 2)
    expect(removePieces(base, base.pieces.map((_, i) => i))).toBeNull()
  })

  it('moves a piece, a bypass following its ends', () => {
    const spec: TrackSpec = {
      ...base,
      pieces: [straight(100), straight(100), straight(100), straight(100), turn(90, 80)],
      bypasses: [{ from: 1, to: 2, side: 1, offset: 60, width: 18 }],
    }
    const moved = movePiece(spec, 0, 3)!
    expect(moved.pieces[3]).toBe(spec.pieces[0])
    expect(moved.bypasses).toEqual([{ ...spec.bypasses![0]!, from: 0, to: 1 }])
    // Taking out an end of the bypass takes the bypass
    expect(removePieces(spec, [1])!.bypasses).toBeUndefined()
    expect(range(4, 2)).toEqual([2, 3, 4])
  })
})

describe('fixes', () => {
  it('opens a bend that is too tight to the least radius that works', () => {
    const spec: TrackSpec = { ...starterSpec(), pieces: [...starterSpec().pieces] }
    const at = spec.pieces.findIndex((piece) => piece.kind === 'turn')
    const tight = { ...spec, pieces: spec.pieces.map((p, i) => (i === at ? turn(90, 5, p.width) : p)) }
    const problem = buildSpec(tight).problems.find((one) => one.code === 'tight')!
    expect(problem).toBeDefined()
    const fixed = fixFor(problem).apply!(tight)!
    expect(buildSpec(fixed).problems.some((one) => one.code === 'tight')).toBe(false)
  })

  it('eases a slope that is too steep', () => {
    const spec: TrackSpec = { name: '', theme: 'day', pieces: [straight(200), slope(40, 30), slope(40, -30)] }
    const problem = buildSpec(spec).problems.find((one) => one.code === 'steep')!
    const fixed = fixFor(problem).apply!(spec)!
    expect(buildSpec(fixed).problems.filter((one) => one.code === 'steep').length).toBeLessThan(
      buildSpec(spec).problems.filter((one) => one.code === 'steep').length,
    )
  })

  it('gives every problem a line of advice', () => {
    const spec: TrackSpec = { name: '', theme: 'day', pieces: [straight(40)] }
    for (const problem of buildSpec(spec).problems) expect(fixFor(problem).advice).toMatch(/^kart\.editor\.fix\./)
  })
})

describe('thumbnail', () => {
  it('draws the road in a square box with its length', () => {
    const spec = TEMPLATES[0]!.make()
    const thumb = thumbnailOf(spec)
    const [, , w, h] = thumb.viewBox.split(' ').map(Number)
    expect(w).toBe(h)
    expect(thumb.d.startsWith('M')).toBe(true)
    expect(Math.abs(thumb.length - buildSpec(spec).length)).toBeLessThan(buildSpec(spec).length * 0.05)
  })
})

describe('the expert check', () => {
  it('drives a lap of the ring template with no trouble', () => {
    const spec = TEMPLATES[0]!.make()
    const built = buildSpec(spec)
    const result = customTrack(encodeSpec(spec))
    if (!result.ok) throw new Error('template not legal')
    const check = runBotCheck(result.track, built.laid.pieceOf)
    expect(check.finished).toBe(true)
    expect(check.seconds).toBeGreaterThan(0)
    expect(check.issues.filter((issue) => issue.kind !== 'reset')).toEqual([])
  }, 60_000)
})
