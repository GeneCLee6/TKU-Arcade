/**
 * 2026-12-05 (docs/KART-PERF.md §33): a running time to the tenth of a second (`1:23.4`), cut down
 * rather than rounded (it never shows a time not reached yet). Written each frame to the thousandth,
 * the text changed every frame, and the page under the race was painted and its layers sorted out
 * again every frame; to the tenth it changes ten times a second. Times that stand (a lap, the
 * finish, a record) keep the thousandths (`formatTime`).
 */
export function formatRunning(totalSeconds: number): string {
  const tenths = Math.max(0, Math.floor(totalSeconds * 10 + 1e-6))
  const minutes = Math.floor(tenths / 600)
  const rest = tenths - minutes * 600
  return `${minutes}:${String(Math.floor(rest / 10)).padStart(2, '0')}.${rest % 10}`
}
