// 2026-11-30 (docs/KART-PERF.md §16, ROADMAP Q3): the computer's karts in a race against them are run
// once a frame, from requestAnimationFrame, not from a 16 ms timer. The timer's runs fell between two
// frames (on a mid phone 127 ms a second of them, each one pushing the next frame back); in a frame
// they cost the same but no longer land in the gap the next frame waits on. The bots' own clock
// (botRace.ts `advance`) decides how many 60 Hz steps are due, so the steps and their results are the
// same whatever calls it. A hidden tab has no frames: a timer then keeps the bots going (the browser
// throttles it there, as it did the old one).

/** How often the bots are run up to the clock in a hidden tab, ms */
const HIDDEN_EVERY_MS = 16

/**
 * At most this many 60 Hz steps a frame while the page is showing (133 ms of race); the rest are
 * caught up by the frames after it, as the room's bots do (roomBots.ts)
 */
export const BOT_STEPS_PER_FRAME = 8

/** Calls `run` once a frame, or on a timer while the tab is hidden; returns the way to stop */
export function runEachFrame(run: () => void): () => void {
  let handle = 0
  let stopped = false
  const frame = () => {
    if (stopped) return
    // In the same frame as the race's own loop, before or after it (the karts of others are drawn
    // from their frames, a little behind, either way)
    handle = requestAnimationFrame(frame)
    run()
  }
  handle = requestAnimationFrame(frame)
  // The timer only while hidden: showing, nothing wakes between two frames
  let timer: number | null = null
  const watch = () => {
    if (document.hidden && timer === null) timer = window.setInterval(run, HIDDEN_EVERY_MS)
    if (!document.hidden && timer !== null) {
      window.clearInterval(timer)
      timer = null
    }
  }
  watch()
  document.addEventListener('visibilitychange', watch)
  return () => {
    stopped = true
    cancelAnimationFrame(handle)
    document.removeEventListener('visibilitychange', watch)
    if (timer !== null) window.clearInterval(timer)
  }
}
