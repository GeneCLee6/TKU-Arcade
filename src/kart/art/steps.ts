// 2026-11-30 (docs/KART-PERF.md §19, ROADMAP Q3): long work cut into pieces. Building a race's scene
// (the track's art, the karts) took one frame of 0.7–1.5 s on a mid phone, the loading screen frozen
// for all of it. The builders are generators that yield between pieces of work; `drain` runs them to
// the end at once (the editor, the tests: the very same scene), `runSteps` a slice of pieces a frame.

/** Work that yields between its pieces and returns what it built */
export type Steps<T> = Generator<void, T, void>

/** Every piece at once: what a plain call would have built */
export function drain<T>(steps: Steps<T>): T {
  for (;;) {
    const next = steps.next()
    if (next.done) return next.value
  }
}

/**
 * Pieces of `steps` until `sliceMs` has gone by, then a frame for the page (`nextFrame`), and so on
 * to the end. `stopped` asked between slices: once true, the rest is not run (`null`)
 */
export async function runSteps<T>(
  steps: Steps<T>,
  sliceMs: number,
  nextFrame: () => Promise<void>,
  stopped: () => boolean,
): Promise<{ readonly value: T } | null> {
  for (;;) {
    const from = performance.now()
    do {
      const next = steps.next()
      if (next.done) return { value: next.value }
    } while (performance.now() - from < sliceMs)
    await nextFrame()
    if (stopped()) return null
  }
}
