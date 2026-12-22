// 2026-11-30 (docs/KART-PERF.md §15, ROADMAP Q1): the race's long frames and what happened in them.
//
// Off unless the page set `window.__kartJank = true` before the race started (scripts/kart-fps.mjs
// `--scene jank`): a player's race pays a null check a frame and nothing else. On, every frame's gap
// (one requestAnimationFrame time stamp to the next) goes into a ring with the JS time and drawing
// time of the frame before it (whose work the gap mostly is); a gap over LONG_MS is kept whole, with
// what happened in that frame before: the race's moment, the things built or seen for the first time
// (`jankMark`, `jankFirst`), the shader programs, geometries and textures added, a JS heap that
// shrank (a collection) and the scripts loaded. The long tasks the browser reports (React, a
// collection, anything outside the frame) are kept apart, for the script to lay over the gaps.

/** A frame's gap over this (ms) is kept as a long frame */
export const LONG_MS = 33
/** The phases as the ring keeps them (JankLog.phases) */
export const PHASES = ['free', 'intro', 'countdown', 'racing', 'finished'] as const
export type JankPhase = (typeof PHASES)[number]
/** Frames kept in the ring (about nine minutes at 60 fps) */
const RING = 1 << 15
/** How often what the page holds is sampled (ms) */
const SAMPLE_MS = 5000
/** Long tasks kept */
const TASKS = 4000

/** A long frame: the gap that ended it, and the frame before it (its work, its moment, its news) */
export interface JankFrame {
  /** ms since the loop started: the gap's start (the frame before) and its length */
  readonly from: number
  readonly gap: number
  /** The frame before's JS time and, of it, its drawing (scene.draw), ms */
  readonly work: number
  readonly draw: number
  readonly phase: JankPhase
  /** Race seconds since GO (0 in the countdown) */
  readonly race: number
  /** What happened in the frame before (and between the two): see jankMark */
  readonly marks: readonly string[]
  /** Added in the frame before: shader programs, geometries, textures */
  readonly programs: number
  readonly geometries: number
  readonly textures: number
  /** MB the JS heap shrank by over the gap (a collection), 0 if it did not */
  readonly heapDrop: number
}

export interface JankLog {
  /** Gaps seen so far (the ring holds the last RING of them) */
  count: number
  /** Each gap, and the JS and drawing time of the frame before it, ms, by count modulo the ring */
  readonly gaps: Float32Array
  readonly works: Float32Array
  readonly draws: Float32Array
  /** The frame before's phase, as an index into PHASES */
  readonly phases: Uint8Array
  readonly long: JankFrame[]
  /** The browser's long tasks (PerformanceObserver), ms since the loop started */
  readonly tasks: { readonly start: number; readonly duration: number }[]
  /**
   * Every SAMPLE_MS, what the page holds (to see what grows as the race goes on): ms since the loop
   * started, race seconds, JS heap MB, the GPU's geometries, textures and programs, the scene's
   * objects (everything under it, visible or not) and the page's DOM elements
   */
  readonly samples: {
    readonly at: number
    readonly race: number
    readonly heap: number
    readonly geometries: number
    readonly textures: number
    readonly programs: number
    readonly objects: number
    readonly elements: number
  }[]
  /** The loop's start (performance.now()) */
  readonly started: number
  /** HUD changes handed to the page (until 2026-11-30 each one a React render of the race screen) */
  hud: number
  /** 2026-11-30 (docs/KART-PERF.md §16): the race screen's (RaceView's) own React renders */
  renders: number
  /** The race's moment as of the last frame */
  phase: JankPhase
  race: number
  /**
   * 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): a key's way to the picture. For each driving
   * key pressed: ms from the key's event to the start of the frame whose first step read it, to the
   * end of that frame's drawing, and the frames it waited (0: the very next frame stepped with it)
   */
  readonly keys: { readonly toStep: number; readonly toDrawn: number; readonly frames: number }[]
  /** The other karts' frames and how they were drawn (race/remotes.ts); a race in a room only */
  readonly net: JankNet
  /**
   * 2026-11-30 (docs/KART-PERF.md §18): ms since the loop started when the scene was made ready
   * (KartScene.prewarm; null until then), and when GO came
   */
  warmed: number | null
  go: number | null
  /** What the GPU held just before GO (the last countdown frame's counts), and as of the last frame */
  atGo: JankCounts | null
  now: JankCounts | null
  /**
   * 2026-12-01 (docs/KART-PERF.md §20): ms since the loop started when its first frame on screen
   * began (null until then), and what the GPU held just before that frame was drawn: what it took on
   * after is what the player waited for on screen
   */
  shown: number | null
  atShown: JankCounts | null
  /**
   * Each frame that saw something for the first time (FIRSTS: GO, a boost's kind, a shot, a hit's
   * burst, a shield, a mirror, a wall), long or not: its marks, the gap that ended it, and the
   * programs it added
   */
  readonly firsts: {
    readonly marks: readonly string[]
    /** §19: ms since the loop started at the frame's start, and its JS time */
    readonly from: number
    readonly gap: number
    readonly work: number
    readonly programs: number
    readonly race: number
  }[]
  /**
   * 2026-11-30 (docs/KART-PERF.md §19): collections seen in the race (the JS heap shrank by more than
   * GC_MB from one frame to the next, from GO on), and of them the ones whose frame was long
   */
  gcs: number
  gcsLong: number
  /**
   * 2026-12-01 (docs/KART-PERF.md §23, shed.ts): each change of the shed level: the gap count as
   * the frame that changed it was logged (gap `at + 1` is that frame's own, `at + 2` the first drawn
   * at the new level), the level and the race second
   */
  readonly sheds: { readonly at: number; readonly level: number; readonly race: number }[]
}

/** A heap that shrank by more than this (MB) from one frame to the next was a collection */
const GC_MB = 1

/** Values kept per list in JankNet, at most */
const NET_KEEP = 40_000

/**
 * 2026-11-30 (docs/KART-NETCODE.md §27): the other karts as this browser got them and drew them
 */
export interface JankNet {
  /** Frames taken in from the others */
  arrivals: number
  /** ms between two frames of the same kart coming in (this browser's clock) */
  readonly spacing: number[]
  /** ms a frame came after its kart's quickest (the jitter the drawing has to hide) */
  readonly late: number[]
  /** Karts drawn a frame, kart by kart: between two frames, carried on past the newest, standing */
  between: number
  ahead: number
  stale: number
  /** ms a kart is drawn behind where it is (the room's clock), each kart every frame */
  readonly lag: number[]
  /** ms the drawing is held behind the newest frame (the interpolation's buffer), every frame */
  readonly buffer: number[]
  /** m a drawn kart jumped off its own path from one frame to the next (over JUMP_M only) */
  readonly jumps: number[]
  /**
   * 2026-12-23 (docs/KART-PERF.md §61): the same jumps, each with what was going on (`JumpCause`):
   * [cause, m]
   */
  readonly jumpCauses: [string, number][]
  /**
   * 2026-12-23 (§61): jumps of the drawn path itself: the step from the last frame off the step
   * before it (scaled by the frames' lengths) by more than JUMP_M, which a viewer sees as a jump; the
   * jumps above compare with the frames' own speed, which also counts a kart drawn at another speed
   * than its frames say (smooth, but quicker or slower). [cause, m]
   */
  readonly drawnJumps: [string, number][]
}

/**
 * 2026-12-23 (§61): what a drawn kart's jump came with, the first that applies:
 * - `item:<item>`: an item that moves or stops a kart (a warp, a tow, a shot that hit) involving it
 *   was heard within ITEM_WINDOW of the jump
 * - `snap`: the hold-back was taken at once (more than half a second off)
 * - `rejoin`: back between two frames after being carried on past the newest (frames came late)
 * - `stale`: carried on as far as it goes, and stopped there waiting
 * - `frames`: the two frames drawn between are themselves apart (the kart's own path broke: a wall,
 *   a landing, a stun's spin), `frames-air` with one of them in the air
 * - `gap`: drawn between two frames further apart than three frames' spacing (frames lost or late)
 * - `other`
 */
export type JumpCause = string

/** An item heard this long before (or after) a kart's jump is what it came with, seconds */
export const ITEM_WINDOW = { before: 1.5, after: 0.5 } as const

/** Measuring only: the items heard that move or stop a kart, by seat: [item, raceNow seconds] */
const itemsHeard = new Map<number, [string, number][]>()

/** Measuring only (§61): an item that moved or stopped `seat`, heard at `at` (raceNow seconds) */
export function jankItem(seat: number, item: string, at: number): void {
  if (!jankNet()) return
  const list = itemsHeard.get(seat) ?? []
  list.push([item, at])
  if (list.length > 64) list.shift()
  itemsHeard.set(seat, list)
}

/** Measuring only (§61): the item heard for `seat` around `at`, if any */
export function jankItemNear(seat: number, at: number): string | null {
  for (const [item, heard] of itemsHeard.get(seat) ?? []) {
    if (heard <= at + ITEM_WINDOW.after && heard >= at - ITEM_WINDOW.before) return item
  }
  return null
}

/** A drawn kart that moved this far (m) off where its speed would take it jumped */
export const JUMP_M = 0.25

/** Keeps a value while measuring, up to NET_KEEP of each */
export function jankKeep(list: number[], value: number): void {
  if (list.length < NET_KEEP) list.push(value)
}

/** From this many race seconds on the others are measured: the start's catching up left out */
const NET_FROM_SECONDS = 3

/** The other karts' measures, while a race is measured and on; null otherwise */
export function jankNet(): JankNet | null {
  return measured && measured.phase === 'racing' && measured.race >= NET_FROM_SECONDS
    ? measured.net
    : null
}

/** The marks of a first time (jankFirst, and GO) */
// 2026-12-13 (docs/KART-PERF.md §45): and each item's first use and hit, the cues this kart hears, a bump, the finish
const FIRSTS = /^(go|boost:|shot:|burst:|shield|mirror|wall-hit|item:|cue:|bump|finish)/

/** The counts of what the GPU holds, read from the scene once a frame while measuring */
export interface JankCounts {
  readonly programs: number
  readonly geometries: number
  readonly textures: number
  /** shed.ts's level (Scene.ts's stats) */
  readonly shed?: number
}

interface Pending {
  marks: string[]
  readonly seen: Set<string>
}

let pending: Pending | null = null
let measured: JankLog | null = null

declare global {
  interface Window {
    __kartJank?: boolean
  }
}

/** Whether a race is being measured now (to skip building a mark's label otherwise) */
export function jankActive(): boolean {
  return pending !== null
}

/** The race screen drew (React); while measuring only */
export function jankRender(): void {
  if (measured) measured.renders++
}

/** Something happened that may cost a frame (a model built, a script loaded); while measuring only */
export function jankMark(label: string): void {
  pending?.marks.push(label)
}

/** The same, the first time only in this race (an item's first appearance, a burst's first kind) */
export function jankFirst(label: string): void {
  if (!pending || pending.seen.has(label)) return
  pending.seen.add(label)
  pending.marks.push(label)
}

type Memory = { usedJSHeapSize: number }

export interface JankRecorder {
  readonly log: JankLog
  /** At a frame's start */
  begin(): void
  /**
   * At its end: `now` its requestAnimationFrame time stamp, `work` and `draw` its ms; `objects`
   * counts the scene's objects (only called every few seconds)
   */
  frame(
    now: number,
    work: number,
    draw: number,
    phase: JankPhase,
    race: number,
    counts: JankCounts,
    objects: () => number,
  ): void
  stop(): void
}

/** Starts measuring; null unless the page asked for it */
export function startJank(): JankRecorder | null {
  if (typeof window === 'undefined' || window.__kartJank !== true) return null
  const state: Pending = { marks: [], seen: new Set() }
  pending = state
  const log: JankLog = {
    count: 0,
    gaps: new Float32Array(RING),
    works: new Float32Array(RING),
    draws: new Float32Array(RING),
    phases: new Uint8Array(RING),
    long: [],
    tasks: [],
    samples: [],
    started: performance.now(),
    hud: 0,
    renders: 0,
    phase: 'free',
    race: 0,
    keys: [],
    net: {
      arrivals: 0,
      spacing: [],
      late: [],
      between: 0,
      ahead: 0,
      stale: 0,
      lag: [],
      buffer: [],
      jumps: [],
      jumpCauses: [],
      drawnJumps: [],
    },
    warmed: null,
    go: null,
    atGo: null,
    now: null,
    shown: null,
    atShown: null,
    firsts: [],
    gcs: 0,
    gcsLong: 0,
    sheds: [],
  }
  measured = log
  itemsHeard.clear()
  const observers: PerformanceObserver[] = []
  const observe = (type: string, seen: (entry: PerformanceEntry) => void) => {
    try {
      const observer = new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) seen(entry)
      })
      observer.observe({ type, buffered: false })
      observers.push(observer)
    } catch {
      // Not in this browser
    }
  }
  observe('resource', (entry) => {
    if (/\.js(\?|$)/.test(entry.name)) {
      state.marks.push(`chunk:${entry.name.replace(/^.*\//, '').replace(/-[\w-]{8}\.js.*$/, '')}`)
    }
  })
  observe('longtask', (entry) => {
    if (log.tasks.length < TASKS) {
      log.tasks.push({ start: entry.startTime - log.started, duration: entry.duration })
    }
  })
  const memory = () => (performance as unknown as { memory?: Memory }).memory?.usedJSHeapSize ?? 0
  let lastNow: number | null = null
  let lastHeap = memory()
  let before: Omit<JankFrame, 'from' | 'gap' | 'heapDrop'> | null = null
  let lastCounts: JankCounts | null = null
  // What happened between the frame before's end and this frame's start (a script loaded)
  let between: string[] = []
  let sampledAt = -Infinity
  return {
    log,
    begin() {
      between = state.marks
      state.marks = []
    },
    frame(now, work, draw, phase, race, counts, objects) {
      log.phase = phase
      log.race = race
      const level = counts.shed ?? 0
      if (level !== (log.sheds.at(-1)?.level ?? 0)) log.sheds.push({ at: log.count, level, race })
      const heap = memory()
      if (now - sampledAt >= SAMPLE_MS) {
        sampledAt = now
        log.samples.push({
          at: now - log.started,
          race,
          heap: heap / 1e6,
          ...counts,
          objects: objects(),
          elements: document.getElementsByTagName('*').length,
        })
      }
      if (lastNow !== null && before) {
        const gap = now - lastNow
        const slot = log.count % RING
        log.gaps[slot] = gap
        log.works[slot] = before.work
        log.draws[slot] = before.draw
        log.phases[slot] = PHASES.indexOf(before.phase)
        log.count++
        const firsts = [...before.marks, ...between].filter((mark) => FIRSTS.test(mark))
        if (firsts.length > 0) {
          log.firsts.push({ marks: firsts, from: lastNow - log.started, gap, work: before.work, programs: before.programs, race: before.race })
        }
        const drop = Math.max(0, (lastHeap - heap) / 1e6)
        if (before.phase === 'racing' && drop > GC_MB) {
          log.gcs++
          if (gap > LONG_MS) log.gcsLong++
        }
        if (gap > LONG_MS) {
          log.long.push({
            ...before,
            from: lastNow - log.started,
            gap,
            marks: [...before.marks, ...between],
            heapDrop: drop,
          })
        }
      }
      if (phase === 'racing' && log.go === null) {
        log.go = now - log.started
        log.atGo = lastCounts ?? counts
      }
      log.now = counts
      // This frame's own news, for the gap that ends at the next frame
      before = {
        work,
        draw,
        phase,
        race,
        marks: state.marks,
        programs: lastCounts ? counts.programs - lastCounts.programs : 0,
        geometries: lastCounts ? counts.geometries - lastCounts.geometries : 0,
        textures: lastCounts ? counts.textures - lastCounts.textures : 0,
      }
      state.marks = []
      lastCounts = counts
      lastNow = now
      lastHeap = heap
    },
    stop() {
      for (const observer of observers) observer.disconnect()
      if (pending === state) pending = null
      if (measured === log) measured = null
    },
  }
}
