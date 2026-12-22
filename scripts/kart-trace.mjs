// 2026-12-02 (docs/KART-PERF.md §25, ROADMAP Q3 seventh round): the main thread's time outside the
// race's requestAnimationFrame callback, by where it came from. Used by `kart-fps.mjs --scene jank
// --trace 10`.
//
// - `reactCounter` (an init script): a stand-in for React's DevTools hook that, while the page's
//   `window.__countReact` is true, counts the commits and, by component, the fibers that rendered in
//   each one (a fiber new to the tree since the last commit that did work, React's PerformedWork
//   flag), and counts the DOM's changes by the nearest `data-testid` (a MutationObserver). Counting
//   walks the whole fiber tree a commit, so it runs in its own window, not in the trace's.
// - `traceRace`: a CDP trace (devtools.timeline, toplevel, V8's sampling profiler) of the main
//   thread, cut into its tasks. A task with the frame's rAF callback (FireAnimationFrame) is the
//   frame: the callback is "in the frame", the rest of that task (style, layout, paint, the
//   compositor's commit) is the page's rendering. Every other task is outside the frame and goes
//   by what started it: a timer (and whose function), an event, a function call (React's scheduler,
//   a socket's message, ...) or the browser's own. The sampling profiler's stacks name the React
//   components in those tasks. Names need an unminified build (`vite build --minify false`).

/** Runs in the page before anything else (see above) */
export function reactCounter() {
  const counts = { commits: 0, components: {}, mutations: {}, ms: 0 }
  window.__reactCounts = counts
  const seen = new WeakMap() // root -> Set of the fibers in its tree at the last commit
  const nameOf = (fiber) => {
    const type = fiber.type
    if (!type) return null
    if (typeof type === 'string') return null
    return type.displayName || type.name || type.render?.displayName || type.render?.name || type.type?.name || '(anonymous)'
  }
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject() {
      return 1
    },
    checkDCE() {},
    onScheduleFiberRoot() {},
    onPostCommitFiberRoot() {},
    onCommitFiberUnmount() {},
    onCommitFiberRoot(_id, root) {
      if (!window.__countReact) {
        seen.delete(root)
        return
      }
      const started = performance.now()
      const last = seen.get(root)
      const now = new Set()
      const stack = [root.current]
      while (stack.length > 0) {
        const fiber = stack.pop()
        now.add(fiber)
        // 0 function, 1 class, 11 forwardRef, 14 memo, 15 simple memo
        if (last && !last.has(fiber) && (fiber.flags & 1) !== 0 && [0, 1, 11, 14, 15].includes(fiber.tag)) {
          const name = nameOf(fiber)
          if (name) {
            counts.components[name] = (counts.components[name] ?? 0) + 1
          }
        }
        if (fiber.sibling) stack.push(fiber.sibling)
        if (fiber.child) stack.push(fiber.child)
      }
      seen.set(root, now)
      if (last) counts.commits++
      counts.ms += performance.now() - started
    },
  }
  const observer = new MutationObserver((records) => {
    if (!window.__countReact) return
    for (const record of records) {
      let node = record.target
      while (node && !(node.nodeType === 1 && node.getAttribute('data-testid'))) node = node.parentNode
      const target = record.target.nodeType === 1 ? record.target : record.target.parentNode
      const what = target ? `${target.nodeName.toLowerCase()}${target.getAttribute?.('data-tag') !== null && target.getAttribute?.('data-tag') !== undefined ? '[data-tag]' : ''}${target.getAttribute?.('data-dot') ? '[data-dot]' : ''}` : '?'
      const key = `${node ? node.getAttribute('data-testid') : '(none)'} ${record.type}${record.attributeName ? `:${record.attributeName}` : ''} on ${what}`
      counts.mutations[key] = (counts.mutations[key] ?? 0) + 1
    }
  })
  const watch = () => observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true })
  if (document.documentElement) watch()
  else document.addEventListener('DOMContentLoaded', watch)
}

/** React's commits and renders by component, and the DOM's changes, over `seconds` (a second each) */
export async function countReact(page, seconds) {
  await page.evaluate(() => {
    const counts = window.__reactCounts
    counts.commits = 0
    counts.components = {}
    counts.mutations = {}
    counts.ms = 0
    window.__countReact = true
  })
  await page.waitForTimeout(seconds * 1000)
  const counts = await page.evaluate(() => {
    window.__countReact = false
    return window.__reactCounts
  })
  const each = (map) =>
    Object.entries(map)
      .map(([name, n]) => [name, Math.round((n / seconds) * 10) / 10])
      .sort((a, b) => b[1] - a[1])
  return {
    seconds,
    commits: Math.round((counts.commits / seconds) * 10) / 10,
    components: each(counts.components).slice(0, 30),
    mutations: each(counts.mutations).slice(0, 30),
    countingMs: Math.round(counts.ms),
  }
}

const RENDERING = {
  UpdateLayoutTree: 'style',
  RecalculateStyles: 'style',
  ParseAuthorStyleSheet: 'style',
  Layout: 'layout',
  UpdateLayerTree: 'layout',
  PrePaint: 'paint',
  Paint: 'paint',
  PaintImage: 'paint',
  Layerize: 'paint',
  UpdateLayer: 'paint',
  'Commit': 'commit',
  'CompositeLayers': 'commit',
  HitTest: 'hit test',
  IntersectionObserverController: 'observers',
  'ScrollLayer': 'paint',
}
const isGc = (name) => name === 'MinorGC' || name === 'MajorGC' || name === 'BlinkGC.AtomicPhase' || /^V8\.GC/.test(name) || name === 'ThreadState::performIdleLazySweep' || name === 'CppGC.AtomicPause'
const JS = new Set(['FunctionCall', 'EvaluateScript', 'v8.compile', 'v8.compileModule', 'V8.Execute', 'v8.callFunction', 'TimerFire', 'EventDispatch', 'FireAnimationFrame', 'v8.run', 'RunMicrotasks', 'V8.RunMicrotasks'])

/** A trace of `seconds` from now: the main thread's tasks by where they came from */
export async function traceRace(cdp, seconds) {
  const events = []
  const onData = ({ value }) => {
    for (const one of value) events.push(one)
  }
  cdp.on('Tracing.dataCollected', onData)
  const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      recordMode: 'recordContinuously',
      includedCategories: [
        'devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'v8', 'v8.execute',
        'disabled-by-default-v8.cpu_profiler', 'blink.user_timing', 'disabled-by-default-v8.gc',
        'disabled-by-default-devtools.timeline.invalidationTracking',
      ],
    },
  })
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000))
  await cdp.send('Tracing.end')
  await done
  cdp.off('Tracing.dataCollected', onData)
  return summarize(events)
}

function summarize(events) {
  // The page's main thread: the CrRendererMain with the most work
  const names = new Map()
  for (const one of events) {
    if (one.ph === 'M' && one.name === 'thread_name') names.set(`${one.pid}:${one.tid}`, one.args.name)
  }
  const busy = new Map()
  for (const one of events) {
    if (one.ph !== 'X' || !one.dur) continue
    const key = `${one.pid}:${one.tid}`
    if (names.get(key) !== 'CrRendererMain') continue
    busy.set(key, (busy.get(key) ?? 0) + one.dur)
  }
  const main = [...busy].sort((a, b) => b[1] - a[1])[0]?.[0]
  if (!main) return null
  const [pid, tid] = main.split(':').map(Number)
  // Its events as [start, end] spans (B/E pairs closed), sorted by start, longest first
  const spans = []
  const open = []
  let first = Infinity
  let last = -Infinity
  for (const one of events) {
    if (one.pid !== pid || one.tid !== tid) continue
    if (one.ph === 'X') spans.push({ name: one.name, start: one.ts, end: one.ts + (one.dur ?? 0), args: one.args ?? {}, kids: [] })
    else if (one.ph === 'B') open.push(one)
    else if (one.ph === 'E') {
      const begin = open.pop()
      if (begin) spans.push({ name: begin.name, start: begin.ts, end: one.ts, args: { ...(begin.args ?? {}), ...(one.args ?? {}) }, kids: [] })
    }
    if (one.ts) {
      first = Math.min(first, one.ts)
      last = Math.max(last, one.ts)
    }
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  // A tree by nesting
  const roots = []
  const stack = []
  for (const span of spans) {
    while (stack.length > 0 && stack.at(-1).end <= span.start) stack.pop()
    if (stack.length > 0 && span.end <= stack.at(-1).end + 1) stack.at(-1).kids.push(span)
    else if (stack.length === 0) roots.push(span)
    else {
      // Overlaps without nesting (clock rounding): put it beside
      roots.push(span)
      continue
    }
    stack.push(span)
  }
  // The trace's span: from the main thread's first task to its last (other events carry older times)
  const taskSpans = spans.filter((span) => span.name === 'ThreadControllerImpl::RunTask' || span.name === 'RunTask')
  const seconds = taskSpans.length > 1
    ? (Math.max(...taskSpans.map((span) => span.end)) - taskSpans[0].start) / 1e6
    : (last - first) / 1e6
  // CPU samples (V8's sampling profiler in the trace) on this thread: [time, stack of frames]
  const samples = profileSamples(events, pid, tid)
  // (2026-12-08, §35: to a tenth, so that a step of well under 1 ms/s, layerize, is still seen)
  const perSecond = (us) => Math.round(us / 100 / seconds) / 10
  const table = new Map() // source -> { us, tasks, long, kinds: { js, style, layout, paint, commit, gc, other } }
  const add = (source, us, kinds, long) => {
    const row = table.get(source) ?? { us: 0, tasks: 0, long: 0, kinds: {} }
    row.us += us
    row.tasks++
    if (long) row.long++
    for (const [kind, value] of Object.entries(kinds)) row.kinds[kind] = (row.kinds[kind] ?? 0) + value
    table.set(source, row)
  }
  // Self time by kind under a span (minus what its children took)
  const kindsOf = (span, into = {}, skip = null) => {
    if (span === skip) return into
    const kid = span.kids.reduce((sum, one) => sum + (one.end - one.start), 0)
    const self = Math.max(0, span.end - span.start - kid - (span.overhead ?? 0))
    const kind = isGc(span.name) ? 'gc' : RENDERING[span.name] ?? (JS.has(span.name) ? 'js' : 'other')
    if (isGc(span.name)) {
      into.gc = (into.gc ?? 0) + (span.end - span.start)
      return into
    }
    into[kind] = (into[kind] ?? 0) + self
    for (const one of span.kids) kindsOf(one, into, skip)
    return into
  }
  const find = (span, test) => {
    if (test(span)) return span
    for (const one of span.kids) {
      const hit = find(one, test)
      if (hit) return hit
    }
    return null
  }
  const findAll = (span, test, into = []) => {
    if (test(span)) into.push(span)
    else for (const one of span.kids) findAll(one, test, into)
    return into
  }
  const fileOf = (url) => (url ?? '').split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? ''
  const callName = (span) => {
    const data = span?.args?.data ?? {}
    return `${data.functionName || '(anonymous)'} ${fileOf(data.url)}:${data.lineNumber ?? ''}`.trim()
  }
  const isTask = (name) => name === 'ThreadControllerImpl::RunTask' || name === 'RunTask' || name === 'ThreadPool_RunTask'
  const tasks = []
  const collect = (span) => {
    if (isTask(span.name)) tasks.push(span)
    else for (const one of span.kids) collect(one)
  }
  for (const root of roots) collect(root)
  let inFrameUs = 0
  let frames = 0
  // The frame's rendering by event (self µs), and what was invalidated (style, layout, paint) by node
  const renderingByName = new Map()
  const layouts = { count: 0, dirty: 0, total: 0, roots: new Map() }
  const outsideByName = new Map()
  const selfByName = (span, into, skip) => {
    if (skip.has(span)) return
    const kid = span.kids.reduce((sum, one) => sum + (one.end - one.start), 0)
    into.set(span.name, (into.get(span.name) ?? 0) + Math.max(0, span.end - span.start - kid - (span.overhead ?? 0)))
    if (span.name === 'Layout') {
      layouts.count++
      layouts.dirty += span.args?.beginData?.dirtyObjects ?? 0
      layouts.total += span.args?.beginData?.totalObjects ?? 0
      for (const root of span.args?.endData?.layoutRoots ?? []) layouts.roots.set(root.nodeName ?? `${root.nodeId}`, (layouts.roots.get(root.nodeName ?? `${root.nodeId}`) ?? 0) + 1)
    }
    for (const one of span.kids) selfByName(one, into, skip)
  }
  const invalidations = new Map()
  for (const one of events) {
    if (one.pid !== pid || !/InvalidationTracking$/.test(one.name)) continue
    const data = one.args?.data ?? {}
    const key = `${one.name.replace('InvalidationTracking', '')}: ${data.nodeName ?? '?'}${data.reason ? ` (${data.reason})` : ''}${data.changedAttribute ? ` [${data.changedAttribute}]` : ''}${data.changedClass ? ` .${data.changedClass}` : ''}`
    invalidations.set(key, (invalidations.get(key) ?? 0) + 1)
  }
  const outsideTasks = []
  const longTasks = { all: 0, outside: 0 }
  // The trace's own cost (the sampling profiler starting up in a task): left out
  const overheadOf = (span) =>
    span.name.startsWith('CpuProfiler::') ? span.end - span.start : span.kids.reduce((sum, one) => sum + overheadOf(one), 0)
  // Each span's own overhead children taken out (`overhead`: their µs, left out of its self time)
  const dropOverhead = (span) => {
    span.overhead = span.kids.filter((one) => one.name.startsWith('CpuProfiler::')).reduce((sum, one) => sum + one.end - one.start, 0)
    span.kids = span.kids.filter((one) => !one.name.startsWith('CpuProfiler::'))
    for (const one of span.kids) dropOverhead(one)
  }
  let overheadUs = 0
  for (const task of tasks) {
    const overhead = overheadOf(task)
    overheadUs += overhead
    // The callbacks' own overhead, counted before it is taken out of the tree
    const rafOverhead = findAll(task, (span) => span.name === 'FireAnimationFrame').reduce((sum, one) => sum + overheadOf(one), 0)
    dropOverhead(task)
    const us = task.end - task.start - overhead
    const long = us > 50_000
    if (long) longTasks.all++
    const rafs = findAll(task, (span) => span.name === 'FireAnimationFrame')
    if (rafs.length > 0) {
      frames++
      const raf = rafs.reduce((sum, one) => sum + (one.end - one.start), 0) - rafOverhead
      inFrameUs += raf
      selfByName(task, renderingByName, new Set(rafs))
      const rest = kindsOf(task)
      // Take the callbacks' time back out of the frame's rendering (kindsOf counted it as js/other)
      const inside = {}
      for (const one of rafs) kindsOf(one, inside)
      for (const [kind, value] of Object.entries(inside)) rest[kind] = (rest[kind] ?? 0) - value
      add('frame: rendering after the rAF callback (style, layout, paint, commit)', us - raf, rest, false)
      continue
    }
    let source
    const timer = find(task, (span) => span.name === 'TimerFire')
    const event = find(task, (span) => span.name === 'EventDispatch')
    const call = find(task, (span) => span.name === 'FunctionCall') ?? find(task, (span) => span.name === 'v8.callFunction')
    const frame = find(task, (span) => span.name === 'BeginMainFrame' || span.name === 'UpdateLayoutTree' || span.name === 'Paint' || span.name === 'Layout')
    const gcOnly = find(task, (span) => isGc(span.name))
    if (timer) source = `timer: ${callName(find(timer, (span) => span.name === 'FunctionCall'))}`
    else if (event) source = `event: ${event.args?.data?.type ?? '?'}`
    else if (call) source = `call: ${callName(call)}`
    else if (frame) source = 'rendering without a rAF callback'
    else if (gcOnly) source = 'gc'
    else {
      const kid = [...task.kids].sort((a, b) => b.end - b.start - (a.end - a.start))[0]
      source = `browser: ${kid?.name ?? task.name}`
    }
    if (long) longTasks.outside++
    add(source, us, kindsOf(task), long)
    selfByName(task, outsideByName, new Set())
    outsideTasks.push({ task, source })
  }
  // Samples in the tasks outside the frame: by the component (or React's own work) on their stack
  const components = new Map()
  const reactParts = new Map()
  const bySource = new Map()
  const selfOutside = new Map()
  if (samples.length > 0) {
    outsideTasks.sort((a, b) => a.task.start - b.task.start)
    let at = 0
    for (const [time, stack, us] of samples) {
      while (at < outsideTasks.length && outsideTasks[at].task.end < time) at++
      const hit = outsideTasks[at]
      if (!hit || hit.task.start > time) continue
      const top = stack[0]
      if (!top || top.functionName === '(idle)' || top.functionName === '(program)') continue
      const react = stack.some((frame) => /react-dom|scheduler|vendor/i.test(frame.url) || ['performWorkUntilDeadline', 'commitRoot', 'performWorkOnRoot', 'renderRootSync', 'workLoopSync', 'flushSyncWorkAcrossRoots_impl', 'flushPassiveEffects'].includes(frame.functionName))
      if (react) {
        const component = stack.find((frame) => /^[A-Z]/.test(frame.functionName) && !/react-dom|vendor/.test(frame.url) && !['Object', 'Array', 'Map', 'Set', 'Promise'].includes(frame.functionName))
        const key = component ? component.functionName : '(React itself)'
        components.set(key, (components.get(key) ?? 0) + us)
        const phase = stack.find((frame) => ['commitRoot', 'commitRootImpl', 'renderRootSync', 'renderRootConcurrent', 'flushPassiveEffects', 'commitMutationEffects', 'commitLayoutEffects'].includes(frame.functionName))
        const part = phase ? phase.functionName : top.functionName
        reactParts.set(part, (reactParts.get(part) ?? 0) + us)
      }
      const topKey = `${hit.source.split(':')[0]} ${top.functionName || '(anonymous)'} ${fileOf(top.url)}`
      selfOutside.set(topKey, (selfOutside.get(topKey) ?? 0) + us)
      const entry = stack.findLast((frame) => frame.url) ?? stack.at(-1)
      const entryName = entry ? `${entry.functionName || '(anonymous)'} ${fileOf(entry.url)}` : '?'
      hit.entries ??= new Map()
      hit.entries.set(entryName, (hit.entries.get(entryName) ?? 0) + 1)
      const key = `${hit.source} <- ${entryName}`
      bySource.set(key, (bySource.get(key) ?? 0) + us)
    }
  }
  // Each task outside the frame by the JS it ran (the bottom frame of most of its samples): its
  // whole time, not only the samples
  const byEntry = new Map()
  for (const one of outsideTasks) {
    const votes = one.entries
    let label = one.source
    if (votes && votes.size > 0) label = `${one.source.split(':')[0]}: ${[...votes].sort((a, b) => b[1] - a[1])[0][0]}`
    const row = byEntry.get(label) ?? { us: 0, tasks: 0 }
    row.us += one.task.end - one.task.start
    row.tasks++
    byEntry.set(label, row)
  }
  const sortUs = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, us]) => [name, perSecond(us)])
  const rows = [...table]
    .sort((a, b) => b[1].us - a[1].us)
    .map(([source, row]) => ({
      source,
      msPerSecond: Math.round((row.us / 1000 / seconds) * 10) / 10,
      tasksPerSecond: Math.round((row.tasks / seconds) * 10) / 10,
      long: row.long,
      kinds: Object.fromEntries(Object.entries(row.kinds).filter(([, us]) => us > 0).map(([kind, us]) => [kind, Math.round((us / 1000 / seconds) * 10) / 10])),
    }))
  const outsideUs = [...table].filter(([source]) => !source.startsWith('frame:')).reduce((sum, [, row]) => sum + row.us, 0)
  const renderingUs = table.get('frame: rendering after the rAF callback (style, layout, paint, commit)')?.us ?? 0
  return {
    seconds: Math.round(seconds * 10) / 10,
    frames,
    rafMsPerSecond: perSecond(inFrameUs),
    renderingMsPerSecond: perSecond(renderingUs),
    outsideMsPerSecond: perSecond(outsideUs),
    longTasks,
    rows,
    components: sortUs(components, 25),
    reactParts: sortUs(reactParts, 15),
    renderingByName: sortUs(renderingByName, 20),
    outsideByName: sortUs(outsideByName, 15),
    selfOutside: sortUs(selfOutside, 30),
    overheadMsPerSecond: perSecond(overheadUs),
    byEntry: [...byEntry].sort((a, b) => b[1].us - a[1].us).slice(0, 20).map(([name, row]) => [name, Math.round((row.us / 1000 / seconds) * 10) / 10, Math.round((row.tasks / seconds) * 10) / 10]),
    layouts: {
      perSecond: Math.round((layouts.count / seconds) * 10) / 10,
      dirty: Math.round(layouts.dirty / Math.max(1, layouts.count)),
      total: Math.round(layouts.total / Math.max(1, layouts.count)),
      roots: [...layouts.roots].sort((a, b) => b[1] - a[1]).slice(0, 8),
    },
    invalidations: [...invalidations].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, n]) => [name, Math.round((n / seconds) * 10) / 10]),
    bySampleSource: sortUs(bySource, 25),
    samples: samples.length,
  }
}

/** The sampling profiler's samples in the trace for this thread: [time µs, stack top first, µs] */
function profileSamples(events, pid, tid) {
  const profiles = new Map() // id -> { start, nodes: Map, samples: [], deltas: [], tid }
  for (const one of events) {
    if (one.pid !== pid) continue
    if (one.name === 'Profile') {
      profiles.set(one.id, { start: one.args?.data?.startTime ?? one.ts, nodes: new Map(), samples: [], deltas: [], tid: one.tid })
    } else if (one.name === 'ProfileChunk') {
      const profile = profiles.get(one.id)
      if (!profile) continue
      const data = one.args?.data ?? {}
      for (const node of data.cpuProfile?.nodes ?? []) profile.nodes.set(node.id, node)
      profile.samples.push(...(data.cpuProfile?.samples ?? []))
      profile.deltas.push(...(data.timeDeltas ?? []))
    }
  }
  // The main thread's profile (the one started on it, else the one with the most samples)
  const all = [...profiles.values()]
  const profile = all.find((one) => one.tid === tid) ?? all.sort((a, b) => b.samples.length - a.samples.length)[0]
  if (!profile) return []
  const out = []
  let time = profile.start
  const stackOf = new Map()
  const stack = (id) => {
    if (stackOf.has(id)) return stackOf.get(id)
    const frames = []
    for (let at = profile.nodes.get(id); at; at = profile.nodes.get(at.parent)) {
      if (at.callFrame?.functionName !== '(root)') frames.push(at.callFrame ?? {})
    }
    stackOf.set(id, frames)
    return frames
  }
  for (let i = 0; i < profile.samples.length; i++) {
    time += profile.deltas[i] ?? 0
    const next = profile.deltas[i + 1] ?? 0
    out.push([time, stack(profile.samples[i]), next])
  }
  return out
}

/** The trace's summary, printed */
export function printTrace(trace, counts) {
  if (counts) {
    console.log(`  React over ${counts.seconds} s: ${counts.commits} commits/s (counting took ${counts.countingMs} ms); renders/s by component:`)
    for (const [name, n] of counts.components) console.log(`    ${String(n).padStart(6)}  ${name}`)
    console.log('  DOM changes/s by data-testid:')
    for (const [name, n] of counts.mutations) console.log(`    ${String(n).padStart(6)}  ${name}`)
  }
  if (!trace) {
    console.log('  trace: no main thread found')
    return
  }
  console.log(`  trace over ${trace.seconds} s, ${trace.frames} frame tasks: rAF callbacks ${trace.rafMsPerSecond} ms/s, rendering after them ${trace.renderingMsPerSecond} ms/s, outside the frame ${trace.outsideMsPerSecond} ms/s; tasks > 50 ms ${trace.longTasks.all} (${trace.longTasks.outside} outside the frame); ${trace.samples} samples`)
  console.log('  by source (ms/s, tasks/s, > 50 ms, by kind ms/s):')
  for (const row of trace.rows.slice(0, 30)) {
    console.log(`    ${String(row.msPerSecond).padStart(6)}  ${String(row.tasksPerSecond).padStart(6)}/s  ${String(row.long).padStart(3)}  ${row.source}  ${JSON.stringify(row.kinds)}`)
  }
  console.log('  the frame rendering after the rAF callback by event (self ms/s):')
  for (const [name, ms] of trace.renderingByName) console.log(`    ${String(ms).padStart(6)}  ${name}`)
  console.log(`  layouts in the frames: ${trace.layouts.perSecond}/s, ${trace.layouts.dirty} of ${trace.layouts.total} objects dirty on average; roots ${JSON.stringify(trace.layouts.roots)}`)
  console.log('  invalidations a second (style, layout, paint) by node:')
  for (const [name, n] of trace.invalidations) console.log(`    ${String(n).padStart(6)}  ${name}`)
  console.log('  outside the frame by event (self ms/s):')
  for (const [name, ms] of trace.outsideByName) console.log(`    ${String(ms).padStart(6)}  ${name}`)
  console.log(`  (the trace's own profiler start-up, left out: ${trace.overheadMsPerSecond} ms/s)`)
  console.log('  outside the frame, sampled self time by function (ms/s):')
  for (const [name, ms] of trace.selfOutside) console.log(`    ${String(ms).padStart(6)}  ${name}`)
  console.log('  outside the frame by task, named by the JS it ran (ms/s, tasks/s):')
  for (const [name, ms, n] of trace.byEntry) console.log(`    ${String(ms).padStart(6)}  ${String(n).padStart(6)}/s  ${name}`)
  console.log('  React outside the frame by component (ms/s, sampled):')
  for (const [name, ms] of trace.components) console.log(`    ${String(ms).padStart(6)}  ${name}`)
  console.log('  React by part (ms/s, sampled):')
  for (const [name, ms] of trace.reactParts) console.log(`    ${String(ms).padStart(6)}  ${name}`)
  console.log('  outside the frame by source and entry (ms/s, sampled):')
  for (const [name, ms] of trace.bySampleSource) console.log(`    ${String(ms).padStart(6)}  ${name}`)
}

// 2026-12-22 (docs/KART-PERF.md §50): a long frame taken apart. The page marks each gap over 50 ms
// (`kart-gap`, kart-fps.mjs warpClock); for each, what the main thread did in it (by task: JS by
// function, style, layout, paint, GC) and how busy the GPU process's main thread was

/** Tracing from now; the returned function ends it and gives the raw events */
export async function startTrace(cdp) {
  const events = []
  const onData = ({ value }) => {
    for (const one of value) events.push(one)
  }
  cdp.on('Tracing.dataCollected', onData)
  await cdp.send('Tracing.start', {
    transferMode: 'ReportEvents',
    traceConfig: {
      recordMode: 'recordContinuously',
      includedCategories: [
        'devtools.timeline', 'disabled-by-default-devtools.timeline', 'toplevel', 'v8', 'v8.execute',
        'disabled-by-default-v8.cpu_profiler', 'blink.user_timing', 'disabled-by-default-v8.gc', 'gpu', 'viz',
        'disabled-by-default-devtools.timeline.frame', 'benchmark', 'cc',
      ],
    },
  })
  return async () => {
    const done = new Promise((resolve) => cdp.once('Tracing.tracingComplete', resolve))
    await cdp.send('Tracing.end')
    await done
    cdp.off('Tracing.dataCollected', onData)
    return events
  }
}

/** A thread's events as a tree of spans */
function treeOf(events, pid, tid) {
  const spans = []
  const open = []
  for (const one of events) {
    if (one.pid !== pid || one.tid !== tid) continue
    if (one.ph === 'X') spans.push({ name: one.name, start: one.ts, end: one.ts + (one.dur ?? 0), args: one.args ?? {}, kids: [] })
    else if (one.ph === 'B') open.push(one)
    else if (one.ph === 'E') {
      const begin = open.pop()
      if (begin) spans.push({ name: begin.name, start: begin.ts, end: one.ts, args: { ...(begin.args ?? {}), ...(one.args ?? {}) }, kids: [] })
    }
  }
  spans.sort((a, b) => a.start - b.start || b.end - a.end)
  const roots = []
  const stack = []
  for (const span of spans) {
    while (stack.length > 0 && stack.at(-1).end <= span.start) stack.pop()
    if (stack.length > 0 && span.end <= stack.at(-1).end + 1) stack.at(-1).kids.push(span)
    else if (stack.length === 0) roots.push(span)
    else continue
    stack.push(span)
  }
  return roots
}

/** Each long frame the page marked, taken apart; `least` ms the shortest gap looked at */
export function takeApart(events, least = 50) {
  const names = new Map()
  for (const one of events) if (one.ph === 'M' && one.name === 'thread_name') names.set(`${one.pid}:${one.tid}`, one.args.name)
  const marks = events.filter((one) => one.name === 'kart-gap' && (one.ph === 'R' || one.ph === 'I' || one.ph === 'n' || one.ph === 'b'))
  if (marks.length === 0) return []
  const pid = marks[0].pid
  const tid = marks[0].tid
  const gpu = [...names].find(([, name]) => name === 'CrGpuMain')?.[0]?.split(':').map(Number)
  const viz = [...names].find(([, name]) => name === 'VizCompositorThread')?.[0]?.split(':').map(Number)
  const compositor = [...names].find(([key, name]) => name === 'Compositor' && key.startsWith(`${pid}:`))?.[0]?.split(':').map(Number)
  const roots = treeOf(events, pid, tid)
  const gpuRoots = gpu ? treeOf(events, gpu[0], gpu[1]) : []
  const vizRoots = viz ? treeOf(events, viz[0], viz[1]) : []
  const compositorRoots = compositor ? treeOf(events, compositor[0], compositor[1]) : []
  const samples = profileSamples(events, pid, tid)
  const fileOf = (url) => (url ?? '').split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? ''
  const detail = (span) => {
    const data = span.args?.data ?? span.args?.beginData ?? {}
    if (span.name === 'FunctionCall') return `${data.functionName || '(anonymous)'} ${fileOf(data.url)}:${data.lineNumber ?? ''}`
    if (span.name === 'EventDispatch') return data.type ?? ''
    if (span.name === 'TimerFire') return `timer ${data.timerId ?? ''}`
    if (span.name === 'UpdateLayoutTree') return `${span.args?.elementCount ?? data.elementCount ?? ''} elements`
    if (span.name === 'Layout') return `${span.args?.beginData?.dirtyObjects ?? ''}/${span.args?.beginData?.totalObjects ?? ''} objects`
    if (span.name === 'ParseHTML' || span.name === 'EvaluateScript' || span.name === 'v8.compile') return fileOf(data.url)
    return ''
  }
  const self = (span) => Math.max(0, span.end - span.start - span.kids.reduce((sum, one) => sum + (one.end - one.start), 0))
  const kindOf = (name) => (isGc(name) ? 'gc' : RENDERING[name] ?? (JS.has(name) || name.startsWith('v8') || name.startsWith('V8') ? 'js' : 'other'))
  const walk = (span, from, to, out) => {
    if (span.end <= from || span.start >= to) return
    if (isGc(span.name)) {
      out.kinds.gc = (out.kinds.gc ?? 0) + (Math.min(to, span.end) - Math.max(from, span.start))
      out.items.push([span.name, span.end - span.start, ''])
      return
    }
    const own = self(span)
    const kind = kindOf(span.name)
    out.kinds[kind] = (out.kinds[kind] ?? 0) + own
    if (own > 1000 || (span.end - span.start > 3000 && span.kids.length > 0 && kind !== 'other')) out.items.push([span.name, span.end - span.start, detail(span), own])
    for (const kid of span.kids) walk(kid, from, to, out)
  }
  const busy = (list, from, to) => {
    let us = 0
    const top = new Map()
    const add = (span) => {
      if (span.end <= from || span.start >= to) return
      const own = self(span)
      top.set(span.name, (top.get(span.name) ?? 0) + own)
      for (const kid of span.kids) add(kid)
    }
    for (const root of list) {
      if (root.end <= from || root.start >= to) continue
      us += Math.min(to, root.end) - Math.max(from, root.start)
      add(root)
    }
    return { ms: Math.round(us / 100) / 10, top: [...top].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, value]) => `${name} ${Math.round(value / 100) / 10}`) }
  }
  const out = []
  for (const mark of marks) {
    const gap = mark.args?.data?.detail ? JSON.parse(mark.args.data.detail) : mark.args?.detail
    const ms = Number(gap?.gap ?? gap ?? 0)
    if (!(ms >= least)) continue
    const to = mark.ts
    const from = to - ms * 1000
    const found = { kinds: {}, items: [] }
    for (const root of roots) walk(root, from, to, found)
    // JS by function: the samples in the gap, by their top frame and by the first frame of the app's own code
    const byTop = new Map()
    const byApp = new Map()
    for (const [time, stack, next] of samples) {
      if (time < from || time >= to) continue
      const top = stack[0]
      const keyTop = top ? `${top.functionName || '(anonymous)'} ${fileOf(top.url)}:${top.lineNumber ?? ''}` : '(idle)'
      byTop.set(keyTop, (byTop.get(keyTop) ?? 0) + next)
      const app = stack.find((frame) => /\/assets\//.test(frame.url ?? '') && !/vendor|react|three/i.test(frame.url ?? ''))
      const keyApp = app ? `${app.functionName || '(anonymous)'} ${fileOf(app.url)}:${app.lineNumber ?? ''}` : '(no app frame)'
      byApp.set(keyApp, (byApp.get(keyApp) ?? 0) + next)
    }
    const ranked = (map) => [...map].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([key, us]) => `${key} ${Math.round(us / 100) / 10}`)
    out.push({
      ms,
      kinds: Object.fromEntries(Object.entries(found.kinds).map(([kind, us]) => [kind, Math.round(us / 100) / 10])),
      items: found.items.sort((a, b) => b[1] - a[1]).slice(0, 14).map(([name, us, what, own]) => `${name}${what ? ` (${what})` : ''} ${Math.round(us / 100) / 10}${own !== undefined ? `/${Math.round(own / 100) / 10}` : ''}`),
      top: ranked(byTop),
      app: ranked(byApp),
      gpu: busy(gpuRoots, from, to + 20_000),
      viz: busy(vizRoots, from, to),
      compositor: busy(compositorRoots, from, to),
    })
  }
  return out
}

/** takeApart's result, printed */
export function printApart(frames, label) {
  for (const frame of frames) {
    console.log(`  ${label}: a gap of ${frame.ms} ms. Main thread, ms by kind: ${JSON.stringify(frame.kinds)}`)
    console.log(`    spans (whole/self ms): ${frame.items.join('; ')}`)
    console.log(`    JS by top frame: ${frame.top.join('; ')}`)
    console.log(`    JS by the app's frame: ${frame.app.join('; ')}`)
    console.log(`    GPU main (to 20 ms after): ${frame.gpu.ms} ms: ${frame.gpu.top.join('; ')}; viz ${frame.viz.ms} ms: ${frame.viz.top.join('; ')}; compositor ${frame.compositor.ms} ms`)
  }
}
