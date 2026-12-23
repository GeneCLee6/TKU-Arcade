// 2026-11-30 (docs/KART-PERF.md §19, ROADMAP Q3): long work cut into pieces. Building a race's scene
// (the track's art, the karts) took one frame of 0.7–1.5 s on a mid phone, the loading screen frozen
// for all of it. The builders are generators that yield between pieces of work; `drain` runs them to
// the end at once (the editor, the tests: the very same scene), `runSteps` a slice of pieces a frame.
// 2026-12-01 (docs/KART-PERF.md §20): a piece may also yield a promise, work going on elsewhere (the
// driver compiling shaders in the background): `runSteps` waits for it before the next piece,
// `drain` goes straight on (the next piece then does it the slow way, as a plain call always did).

/** ms of building a slice (a race's or a watched race's scene): the loading screen keeps drawing between */
export const BUILD_SLICE_MS = 40

/** Work that yields between its pieces (a promise: wait for it, if there is time) and returns what it built */
export type Steps<T> = Generator<void | Promise<unknown>, T, void>

/** Every piece at once: what a plain call would have built */
export function drain<T>(steps: Steps<T>): T {
  for (;;) {
    const next = steps.next()
    if (next.done) return next.value
    // Not waited for: a failure is nobody's to hear
    next.value?.catch(() => {})
  }
}

/**
 * Pieces of `steps` until `sliceMs` has gone by, then a frame for the page (`nextFrame`), and so on
 * to the end; a piece that yields a promise ends its slice, and the next waits for it (frames go on
 * meanwhile; a promise that fails is waited for all the same). `stopped` asked between slices: once
 * true, the rest is not run (`null`)
 */
export async function runSteps<T>(
  steps: Steps<T>,
  sliceMs: number,
  nextFrame: () => Promise<void>,
  stopped: () => boolean,
): Promise<{ readonly value: T } | null> {
  for (;;) {
    const from = performance.now()
    let waitFor: Promise<unknown> | null = null
    do {
      const next = steps.next()
      if (next.done) return { value: next.value }
      if (next.value) waitFor = next.value
    } while (!waitFor && performance.now() - from < sliceMs)
    if (waitFor) await waitFor.catch(() => {})
    await nextFrame()
    if (stopped()) return null
  }
}

/**
 * 2026-12-23 (docs/KART-PERF.md §67): `runSteps` from the next frame on. Called from a React commit
 * (the race's, the watched race's effect), the first slice ran in that very task, before the loading
 * screen it had just put up was painted: 60–95 ms with the page held on the button pressed. A frame
 * first, and the loading screen is on the screen while the slices are built. `stopped` is asked after
 * that frame too: once true, nothing is run (`null`)
 */
export async function runStepsNextFrame<T>(
  steps: Steps<T>,
  sliceMs: number,
  nextFrame: () => Promise<void>,
  stopped: () => boolean,
): Promise<{ readonly value: T } | null> {
  await nextFrame()
  if (stopped()) return null
  return runSteps(steps, sliceMs, nextFrame, stopped)
}
