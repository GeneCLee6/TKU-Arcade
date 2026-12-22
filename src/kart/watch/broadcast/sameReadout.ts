// 2026-12-23 (docs/KART-PERF.md §62): the broadcast's readout is taken every READOUT_MS; a new object
// each time drew the whole spectator's or replay's page again five times a second, the same picture
// or not. Kept when what the overlay shows of it is the same (a gap as it is written, to the
// millisecond under ten seconds and the tenth over)
import type { BroadcastReadout, StandingRow } from './broadcastRun.ts'

/** A gap to the kart ahead as the standings tower writes it */
export const gapText = (gap: number) => `+${gap.toFixed(gap >= 10 ? 1 : 3)}`

const sameRow = (a: StandingRow, b: StandingRow) =>
  a.seat === b.seat &&
  a.place === b.place &&
  a.lap === b.lap &&
  a.finishMs === b.finishMs &&
  a.out === b.out &&
  (a.gap === b.gap || (a.gap !== null && b.gap !== null && gapText(a.gap) === gapText(b.gap)))

/** Whether two readouts show the same */
export function sameReadout(a: BroadcastReadout | null, b: BroadcastReadout | null): boolean {
  if (a === b) return true
  if (!a || !b) return false
  return (
    a.seat === b.seat &&
    a.shot === b.shot &&
    a.reason === b.reason &&
    a.cuts === b.cuts &&
    a.speed === b.speed &&
    a.foresight?.made === b.foresight?.made &&
    a.foresight?.came === b.foresight?.came &&
    a.foresight?.missed === b.foresight?.missed &&
    a.rows.length === b.rows.length &&
    a.rows.every((row, index) => sameRow(row, b.rows[index]!)) &&
    a.captions.length === b.captions.length &&
    a.captions.every((one, index) => one.id === b.captions[index]!.id)
  )
}

/** The next readout for `setReadout`: the one before kept when it shows the same */
export const keepSame = (next: BroadcastReadout | null) => (before: BroadcastReadout | null) =>
  sameReadout(before, next) ? before : next
