// 2026-12-22 (docs/KART-PERF.md §50): a scene put away gives its GPU memory back a part at a time. All
// of it in the one frame, and its context lost on top, held the page 50-60 ms on the GPU, in the frame
// that puts up what comes next (the podium, the results)

/** The first part this long after (the next screen's own first frames done), ms */
export const RELEASE_AFTER_MS = 300
/** Then one part every this many ms */
export const RELEASE_EVERY_MS = 40

/**
 * Runs `parts` one at a time, the first RELEASE_AFTER_MS from now and then one every RELEASE_EVERY_MS;
 * `sent` after each but the last (the GPU's deletes sent on their own: a flush)
 */
export function releaseInParts(parts: readonly (() => void)[], sent: () => void): void {
  const left = [...parts]
  const next = () => {
    const part = left.shift()
    if (!part) return
    part()
    if (left.length > 0) sent()
    window.setTimeout(next, RELEASE_EVERY_MS)
  }
  window.setTimeout(next, RELEASE_AFTER_MS)
}
