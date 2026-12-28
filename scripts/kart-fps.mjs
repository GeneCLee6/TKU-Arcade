// 2026-11-18: how many frames a second the kart draws on this machine's GPU with the frame rate
// uncapped, one line per quality: a race against seven computer karts on Riverside, the player on
// the test autopilot, counted over ten seconds from the start. For comparing a branch with another
// (run each on its own port); it says nothing about a phone.
//
//   node scripts/kart-fps.mjs [--base http://localhost:5263] [--qualities low,medium,high]
//        [--bots 7] [--seconds 10] [--warmup 0] [--mobile] [--track riverside]
//
// 2026-11-20: `--track danhai` (or oldstreet) measures a night track, its headlights and street
// lamps (ARCHITECTURE.md §4.47)
//
// 2026-11-20 (docs/KART-PERF.md): `--track all` runs every built-in track; `--screens
// desktop,phone,small` picks the sizes (1280x720@1, 844x390@3, 667x375@2; `--mobile` is `phone`);
// each line also says the frame's draw calls, triangles, the geometries and textures held on the GPU
// and the JS time of a frame (window.__kartSpike.render / jsMs). `--json out.json` keeps the rows.
//
// 2026-11-23 (docs/KART-PERF.md §11): every line also says what the page holds on the GPU (`gpu`,
// MB: buffers, textures and render buffers as WebGL was asked for them, the canvas itself left out;
// counted by wrapping WebGL in the page, so any renderer is counted, the race's or another's).
// `--scene` picks what is measured besides the race:
//   race     (the default) as above; `--pause 4` then also counts two seconds of the race and four
//            paused (the pause menu over it)
//   podium   a one-lap race, then the podium after it (its own renderer), counted while it shows
//   lobby    a race room's waiting room with eight racers (the host and seven computer karts; needs
//            the Worker: `npm run preview`), counted on the host's page, then with the tab hidden
//   room-long (2026-12-23, docs/KART-PERF.md §72) a race room, host and guest, rematch after rematch
//            for `--minutes 20`, the guest's network worse from `--lossy-from 5` (measureRoomLong)
//   soak     `--races 5` one-lap races in a row (podium, results, "again"), the JS heap (after a
//            collection) and the GPU memory after each: what grows from one race to the next is not
//            freed
//   jank     (2026-11-30, docs/KART-PERF.md §15, ROADMAP Q1) the stutters, not the mean: a whole
//            `--laps 3` race from the page's load (menu, loading, the group shot, the countdown, GO,
//            the race to the finish), the frame rate locked to the screen (vsync on: what a player
//            sees; `--uncapped` for as fast as it can draw), each frame's gap from one
//            requestAnimationFrame to the next (src/kart/jank.ts). Says p50/p95/p99/longest gap and
//            the gaps over 33 and 50 ms by part of the race (load, opening, every `--segment 10`
//            race seconds), what the page holds as the race goes on (JS heap, GPU geometries,
//            textures, programs, scene objects, DOM elements), and each long frame's likely cause,
//            ranked. `--cpu 4` slows the processor four times (CDP Emulation.setCPUThrottlingRate),
//            a mid phone; `--room` races in a room (host and seven room bots; needs the Worker:
//            `npm run preview`) instead of /kart's computer race. 2026-11-30 (§17): also the draw
//            calls a frame from GO to the finish (the wrapped WebGL's, every pass); `--profile 15`
//            takes a CPU profile (CDP Profiler) of that many race seconds from 20 s after GO and
//            says where the drawing's time goes (three.js by function, inclusive, and the busiest
//            functions by self time); build with `vite build --minify false` for the names
//
// 2026-11-30 (docs/KART-NETCODE.md §27, ROADMAP Q4): `--scene jank` also presses a driving key every
// so often from GO and says how long each took to reach a step and the picture (the autopilot still
// drives: only the reading is timed); with `--room`, how the other karts came in (spacing, jitter)
// and were drawn (between two frames, carried on, standing; how far behind; jumps off their path);
// `--net 100,30` puts a phone's network between the page and the room (round trip 100 ms, each
// message up to 30 ms later still, in order, like TCP: the page's WebSocket is wrapped); `--profile`
// also sums the time by what started each task (the frame, a socket message, React, a timer)
// 2026-12-01 (docs/KART-PERF.md §20, ROADMAP Q2): `--scene entry` the way into a mode with no race
// against others: `--entry menu` (the default) opens /kart?track=… (the time trial's free run behind
// /kart's menu), `--entry school` the driving school's first lesson (on its own track), `--entry
// challenge` the first challenge. Says the longest frame from the navigation (or the click) to 3 s
// after the first frame on screen, the frames over 50 ms, how long until that first frame, and the
// shader programs, geometries and textures the GPU took on from just before that first frame to 3 s
// after it (what the player waited for on screen; 0 is the aim)
// 2026-12-01 (docs/KART-PERF.md §22): `--scene entry --moments` also profiles the way in (its longest
// busy stretches by function); `--scene small --small garage|podium|lobby` a small 3D scene's opening
// (the longest frame, the frames over 50 ms), `--screens upright` a phone held upright (390x844@3)
// 2026-12-11 (docs/KART-PERF.md §42): `--scene jank` also lists the race's bursts (six frames or more over
// 33 ms, none further than 300 ms from the next): when, how long, the GPU's time a frame in it (`--gpu`)
// against the whole race's, and what lay over the whole screen meanwhile (the sea fog, the stun's red
// edges); and the shader programs linked after GO, by name. A burst whose GPU time is *shorter* than the
// race's is the GPU busy with something other than the race: the page's own drawing, as the fog's was
// 2026-12-13 (docs/KART-PERF.md §45): `--scene jank` also lists each moment of an item race the first time it
// comes (an item's use and its hit, by item; what this kart hears: hit, fogged, jammed...; a bump; the finish)
// with its own frame and the second from it, when either was long (`--moments-all`: every one)
// 2026-12-11 (docs/KART-PERF.md §43): `--scene chain` several races in a row on one page and how each way
// from one to the next feels: `--steps again,track:datun,menu,cup` (after a first race on `--track`: "race
// again"; back to the menu and a race on another track, or the same one; a three-race Grand Prix from the
// menu). Says for each part (the finish to the podium, the podium to the results, the results to the next
// race on screen) how long it took and its longest frames, and after each race what the page holds (the JS
// heap after a collection, GPU memory, live contexts, shader programs, textures). `--fast 8` runs the
// middle of each race eight times as fast (the page's clock, from 1 to 30 s after GO): it is the
// ways between that are measured. The page's gaps are always the wall's
// Those other counts take frames from the page's own requestAnimationFrame, draw calls from the
// wrapped WebGL, and JS time from the DevTools protocol (`Performance.getMetrics`, ScriptDuration)
import { execSync } from 'node:child_process'
import { appendFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { countReact, printApart, printTrace, reactCounter, startTrace, takeApart, traceRace } from './kart-trace.mjs'

const args = process.argv.slice(2)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = option('base', 'http://localhost:5263')
const qualities = option('qualities', 'low,medium,high').split(',')
const bots = option('bots', '7')
// 2026-12-13 (docs/KART-PERF.md §46): `--teams` a team race; `--force-items shield,hail` on a measuring
// build that has the hook (rules.ts asks `window.__forceItem(seat)`; never in the real one) hands the
// player the first item at every box and the computer karts the second ('-': drawn as ever)
const teamRace = args.includes('--teams')
// (and `--difficulty easy`: computer karts the player gets ahead of, so that what hits the front reaches it)
const difficulty = option('difficulty', 'hard')
const forceItems = option('force-items', '')
const seconds = Number(option('seconds', '10'))
// Seconds of the race let run before counting: the grid spreads out (docs/KART-PERF.md)
const warmup = Number(option('warmup', '0'))
const pauseSeconds = Number(option('pause', '0'))
const sceneName = option('scene', 'race')
const races = Number(option('races', '5'))
const TRACKS = [
  'riverside', 'harbour', 'tamkang', 'oldstreet', 'guanyin', 'mangrove',
  'fort', 'danhai', 'datun', 'wharf', 'lanes', 'works', 'zhuwei', 'breakwater', 'beitou', 'bali',
]
const SCREENS = {
  desktop: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, label: '1280x720@1' },
  // 2026-12-05 (docs/KART-PERF.md §32): a desktop's full HD screen, the owner's main target
  fhd: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, label: '1920x1080@1' },
  // 2026-12-08 (docs/KART-PERF.md §36): other desktops: 2560x1440 at 100 %, a 4K screen at 150 %
  // (2560x1440@1.5) and at 200 % (1920x1080@2); a desktop has a mouse, not a touch screen
  qhd: { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1, label: '2560x1440@1' },
  qhd15: { viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 1.5, label: '2560x1440@1.5' },
  fhd2: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 2, label: '1920x1080@2' },
  // 2026-12-22 (§49): a window on that 4K screen at 150 %, not full screen (then `--grow 2560x1440`)
  win15: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1.5, label: '1600x900@1.5' },
  // 2026-12-22 (§51): a smaller window there, too small for the GPU to be timed before the race
  small15: { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, label: '1280x720@1.5' },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, label: '844x390@3' },
  upright: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, label: '390x844@3' },
  small: { viewport: { width: 667, height: 375 }, deviceScaleFactor: 2, label: '667x375@2' },
}
const DESKTOPS = new Set(['desktop', 'fhd', 'qhd', 'qhd15', 'fhd2', 'win15', 'small15'])
const trackOption = option('track', 'riverside')
const tracks = trackOption === 'all' ? TRACKS : trackOption.split(',')
const screens = option('screens', args.includes('--mobile') ? 'phone' : 'desktop').split(',')
const jsonOut = option('json', '')
const lapsOption = Number(option('laps', '3'))
const segmentSeconds = Number(option('segment', '10'))
const cpuRate = Number(option('cpu', '1'))
// 2026-12-01 (docs/KART-PERF.md §24): the frame-rate setting for the race (settings.ts `frameRate`):
// auto (the default), 60 (never paced) or 30 (always a steady 30)
const frameRate = option('rate', 'auto')
// 2026-12-03 (docs/KART-PERF.md §26): `--fixed` turns the race's own shedding off (settings
// `autoQuality`), so that two tracks are compared at the same picture, the quality's own
const fixedQuality = args.includes('--fixed')
// 2026-12-23 (docs/KART-PERF.md §68): `--feel snappy` races with the owner's trial on (src/kart/snappyPose.ts,
// `?feel=snappy`, kept in sessionStorage): the own kart drawn where it is now, not up to a step behind
const feelOption = option('feel', '')
// 2026-12-05 (docs/KART-PERF.md §33): `--body magpie` races the player in that vehicle (the garage's
// pick, `tku-arcade.kart.body`), so that one vehicle's model is weighed against another's
const bodyOption = option('body', '')
// 2026-12-22 (docs/KART-PERF.md §48): `--scene modes --mode trial|school|challenge|watch|replay|cup|single` a mode
// not raced against the computer, from where it comes on screen: the time trial with a ghost (a first run on a
// clock eight times as fast leaves one; the page is loaded again and raced at speed), the driving school's
// first lesson, the first challenge, watching a room's race live (then the broadcast's look), the replay and
// the highlights of a race against the computer, a whole Grand Prix (`--cup`, ebb's two races by default).
// Says each part's frames, those over 33
// and 50 ms and the longest (the page's own gaps, the loading screens left out)
// 2026-12-14 (docs/KART-PERF.md §47): `--guest` the measured page is a guest in a room: a second browser (not
// measured, small and on low) makes the room, adds the room's computer karts and starts it once the guest is
// ready; `--net` slows the guest's socket alone. Says, besides the room's numbers, how far apart GO came on
// the two screens
const asGuest = args.includes('--guest')
// 2026-12-23 (docs/KART-PERF.md §62): `--scene modes --mode watch --emotes` emotes from the racing host
const emotes = args.includes('--emotes')
const inRoom = args.includes('--room') || asGuest
/** The host's browser context in a `--guest` run */
let hostContext = null
// 2026-12-04 (docs/KART-PERF.md §29): `--trial` races the time trial alone (/kart?track=…, the free
// run's own trial, driven by the autopilot) instead of a race against the computer
const trialRun = args.includes('--trial')
const verbose = args.includes('--verbose')
// 2026-12-08 (docs/KART-PERF.md §36): `--gpu` times the GPU's work a frame (a timer query)
const measureGpu = args.includes('--gpu')
const profileSeconds = Number(option('profile', '0'))
// A network between the page and the room: round trip and jitter, ms
const [netRtt, netJitter] = option('net', '0,0').split(',').map(Number)
// With `--profile`: who calls these functions (comma separated), by their self time
const callersOf = option('callers', '').split(',').filter(Boolean)
// 2026-12-28 (docs/KART-PERF.md §73): `--profile-out file.cpuprofile` also keeps the raw profile, for
// scripts/kart-profile-parts.mjs (the race frame's time by part: physics, bots, remotes, three.js...)
const profileOut = option('profile-out', '')
// 2026-11-30 (docs/KART-PERF.md §19): `--heap 15` a sampling heap profile (CDP HeapProfiler) of that
// many race seconds from 20 s after GO: what the race allocates a second, by function; `--moments`
// a CPU profile from the start button to 2 s after GO, cut to the load's longest frame and GO's frame
const heapSeconds = Number(option('heap', '0'))
const moments = args.includes('--moments')
// 2026-12-02 (docs/KART-PERF.md §25): `--trace 10` counts React's commits and renders by component
// and the DOM's changes for 10 s from 10 s after GO, then traces that many race seconds (CDP Tracing:
// the main thread's tasks outside the frame's rAF callback, by source; kart-trace.mjs)
const traceSeconds = Number(option('trace', '0'))
/**
 * A frame longer than this is a long one, ms: as src/kart/jank.ts LONG_MS. Two refreshes at 60 Hz
 * (33.3 ms) count. 2026-12-22 (docs/KART-PERF.md §50): §45's moments and §48's modes had 33.4, which
 * left those out
 */
const LONG_MS = 33
// A stutter is a frame the screen waited for: counted with the frame rate locked to the screen
const uncapped = (sceneName !== 'jank' && sceneName !== 'entry' && sceneName !== 'small' && sceneName !== 'chain' && sceneName !== 'modes' && sceneName !== 'long') || args.includes('--uncapped')
const entryOption = option('entry', 'menu')
const rows = []

/**
 * Runs in the page before anything else: counts what WebGL holds (bytes by buffer, texture level and
 * render buffer, less what is deleted or goes with a lost context), the draw calls, and the frames
 */
function countWebGL() {
  const held = new Map() // object -> { context, bytes } or { context, levels: Map }
  // 2026-12-11 (§43): the shader programs and contexts alive
  const programs = new Map()
  const contexts = new Set()
  const bound = new WeakMap()
  let calls = 0
  let frames = 0
  // Bytes a texel by internal format (RGBA16F, RGBA32F, R11F_G11F_B10F, RGBA8, RGB8, DEPTH24,
  // DEPTH24_STENCIL8, SRGB8_ALPHA8, R8, R16F, RG8, RG16F, ..., ALPHA, RGB, RGBA)
  // 2026-12-08 (docs/KART-PERF.md §36, `--gpu`): the GPU's time from one requestAnimationFrame to the
  // next (EXT_disjoint_timer_query_webgl2 on the context that last drew), [page ms, GPU ms] pairs.
  // 2026-12-23 (§57): and the race's phase as the frame began (`--scene long` counts racing frames only)
  let lastDrawn = null
  let open = null
  const pending = []
  const gpuTimes = []
  window.__gpuTimes = gpuTimes
  const timeGpu = (now) => {
    for (let i = 0; i < pending.length; ) {
      const { gl, ext, query, at, phase } = pending[i]
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        i++
        continue
      }
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT) && gpuTimes.length < 60000) {
        gpuTimes.push([at, gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6, phase])
      }
      gl.deleteQuery(query)
      pending.splice(i, 1)
    }
    if (open) {
      open.gl.endQuery(open.ext.TIME_ELAPSED_EXT)
      pending.push(open)
      open = null
    }
    const gl = lastDrawn
    if (!gl || !(gl instanceof WebGL2RenderingContext) || gl.isContextLost() || pending.length > 8) return
    const ext = gl.__timer ?? (gl.__timer = gl.getExtension('EXT_disjoint_timer_query_webgl2'))
    if (!ext) return
    const query = gl.createQuery()
    gl.beginQuery(ext.TIME_ELAPSED_EXT, query)
    open = { gl, ext, query, at: now, phase: window.__kartSpike?.jank?.phase ?? null }
  }
  const BYTES = {
    0x881a: 8, 0x8814: 16, 0x8c3a: 4, 0x8058: 4, 0x8051: 4, 0x81a6: 4, 0x88f0: 4, 0x8c43: 4,
    0x8229: 1, 0x822d: 2, 0x822b: 2, 0x822f: 4, 0x81a5: 2, 0x8cac: 4, 0x1906: 1, 0x1907: 4, 0x1908: 4,
  }
  const bytesPer = (format, type) => {
    if (BYTES[format]) return BYTES[format]
    if (type === 0x140b || type === 0x8d61) return 8 // HALF_FLOAT
    if (type === 0x1406) return 16 // FLOAT
    return 4
  }
  const state = (gl) => {
    let s = bound.get(gl)
    if (!s) bound.set(gl, (s = { buffers: {}, unit: 0x84c0, textures: {}, renderbuffer: null }))
    return s
  }
  const total = () => {
    let sum = 0
    for (const entry of held.values()) {
      if (entry.levels) for (const b of entry.levels.values()) sum += b
      else sum += entry.bytes
    }
    return sum
  }
  const textureFor = (gl, target) => {
    const cube = target >= 0x8515 && target <= 0x851a
    return state(gl).textures[`${state(gl).unit}:${cube ? 0x8513 : target}`]
  }
  const setLevel = (gl, target, level, bytes) => {
    const texture = textureFor(gl, target)
    if (!texture) return
    let entry = held.get(texture)
    if (!entry) held.set(texture, (entry = { context: gl, levels: new Map() }))
    entry.levels.set(`${target}:${level}`, bytes)
  }
  for (const Context of [globalThis.WebGL2RenderingContext, globalThis.WebGLRenderingContext]) {
    if (!Context) continue
    const proto = Context.prototype
    const wrap = (name, after) => {
      const original = proto[name]
      if (!original) return
      proto[name] = function (...a) {
        const result = original.apply(this, a)
        after.call(this, a, result)
        return result
      }
    }
    wrap('bindBuffer', function ([target, buffer]) { state(this).buffers[target] = buffer })
    wrap('bufferData', function ([target, sizeOrData]) {
      const buffer = state(this).buffers[target]
      if (!buffer) return
      const bytes = typeof sizeOrData === 'number' ? sizeOrData : (sizeOrData?.byteLength ?? 0)
      held.set(buffer, { context: this, bytes })
    })
    wrap('linkProgram', function ([program]) {
      programs.set(program, this)
      contexts.add(this)
    })
    wrap('deleteProgram', function ([program]) { programs.delete(program) })
    wrap('activeTexture', function ([unit]) { state(this).unit = unit })
    wrap('bindTexture', function ([target, texture]) { state(this).textures[`${state(this).unit}:${target}`] = texture })
    wrap('texImage2D', function (a) {
      const [target, level, internal] = a
      let width
      let height
      let type
      if (a.length >= 8) {
        width = a[3]
        height = a[4]
        type = a[7]
      } else {
        const source = a[5]
        type = a[4]
        width = source?.width ?? source?.videoWidth ?? source?.displayWidth ?? 0
        height = source?.height ?? source?.videoHeight ?? source?.displayHeight ?? 0
      }
      setLevel(this, target, level, width * height * bytesPer(internal, type))
    })
    wrap('texImage3D', function ([target, level, internal, width, height, depth, , , type]) {
      setLevel(this, target, level, width * height * depth * bytesPer(internal, type))
    })
    wrap('texStorage2D', function ([target, levels, internal, width, height]) {
      const faces = target === 0x8513 ? 6 : 1
      for (let level = 0; level < levels; level++) {
        const w = Math.max(1, width >> level)
        const h = Math.max(1, height >> level)
        setLevel(this, target, level, w * h * bytesPer(internal, 0) * faces)
      }
    })
    wrap('compressedTexImage2D', function ([target, level, , , , , data]) {
      setLevel(this, target, level, data?.byteLength ?? 0)
    })
    wrap('generateMipmap', function ([target]) {
      const texture = textureFor(this, target)
      const entry = texture && held.get(texture)
      if (!entry?.levels) return
      let top = 0
      for (const [key, b] of entry.levels) if (key.endsWith(':0')) top += b
      entry.levels.set('mips', top / 3)
    })
    wrap('bindRenderbuffer', function ([, renderbuffer]) { state(this).renderbuffer = renderbuffer })
    wrap('renderbufferStorage', function ([, internal, width, height]) {
      const rb = state(this).renderbuffer
      if (rb) held.set(rb, { context: this, bytes: width * height * bytesPer(internal, 0) })
    })
    wrap('renderbufferStorageMultisample', function ([, samples, internal, width, height]) {
      const rb = state(this).renderbuffer
      if (rb) held.set(rb, { context: this, bytes: width * height * bytesPer(internal, 0) * Math.max(1, samples) })
    })
    for (const name of ['deleteBuffer', 'deleteTexture', 'deleteRenderbuffer']) {
      wrap(name, function ([object]) { held.delete(object) })
    }
    for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
      wrap(name, function () {
        calls++
        lastDrawn = this
      })
    }
    wrap('getExtension', function ([name], extension) {
      if (name !== 'WEBGL_lose_context' || !extension || extension.__counted) return
      extension.__counted = true
      const lose = extension.loseContext.bind(extension)
      const gl = this
      extension.loseContext = () => {
        for (const [object, entry] of held) if (entry.context === gl) held.delete(object)
        for (const [program, context] of programs) if (context === gl) programs.delete(program)
        contexts.delete(gl)
        // (Nothing of a context gone is kept here: it would be counted as the page's own heap)
        bound.delete(gl)
        if (lastDrawn === gl) lastDrawn = null
        if (open?.gl === gl) open = null
        for (let i = pending.length - 1; i >= 0; i--) if (pending[i].gl === gl) pending.splice(i, 1)
        lose()
      }
    })
  }
  // 2026-12-11 (§42): when each shader program was linked, and its material's name
  const links = []
  window.__links = links
  const link = globalThis.WebGL2RenderingContext?.prototype.linkProgram
  if (link) {
    WebGL2RenderingContext.prototype.linkProgram = function (program) {
      const source = (this.getAttachedShaders(program) ?? []).map((one) => this.getShaderSource(one) ?? '').join('\n')
      const name = /#define SHADER_NAME (\S+)/.exec(source)?.[1] ?? /#define SHADER_TYPE (\S+)/.exec(source)?.[1] ?? '?'
      // (Copied: a piece of a string keeps the whole source)
      const label = JSON.parse(JSON.stringify(`${name} ${[...new Set(source.match(/(?<=#define )USE_\w+/g) ?? [])].join(' ')}`))
      links.push([performance.now(), label])
      return link.call(this, program)
    }
  }
  // 2026-11-30 (jank): the page's own long gaps, also before the race's loop is there (the load)
  const gaps = []
  let lastTick = null
  // What lies over the whole race: [page ms, its test id], each change
  const veils = []
  window.__veils = veils
  const tick = (now) => {
    frames++
    if (window.__kartJank) {
      const veil = document.querySelector('[data-testid="kart-fogged"], [data-testid="kart-stunned"]')?.dataset.testid ?? ''
      if (veil !== (veils.at(-1)?.[1] ?? '')) veils.push([now, veil])
    }
    if (window.__measureGpu) timeGpu(now)
    // (In the page: LONG_MS written out)
    if (lastTick !== null && now - lastTick > 33 && gaps.length < 2000) gaps.push([lastTick, now - lastTick])
    lastTick = now
    requestAnimationFrame(tick)
  }
  window.__pageGaps = gaps
  requestAnimationFrame(tick)
  window.__webgl = () => ({
    bytes: total(), objects: held.size, calls, frames, programs: programs.size, contexts: contexts.size,
    textures: [...held.values()].filter((entry) => entry.levels).length,
  })
}

const MB = (bytes) => Number((bytes / 1e6).toFixed(1))

/**
 * 2026-12-05 (docs/KART-PERF.md §34): the page's composited layers as the compositor has them now
 * (CDP LayerTree), all and those drawing content of their own; null when none came in 3 s
 */
async function countLayers(cdp) {
  const tree = new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 3000)
    cdp.once('LayerTree.layerTreeDidChange', (event) => {
      clearTimeout(timer)
      resolve(event)
    })
  })
  await cdp.send('LayerTree.enable')
  const event = await tree
  await cdp.send('LayerTree.disable').catch(() => {})
  const layers = event?.layers
  return layers ? { all: layers.length, drawing: layers.filter((one) => one.drawsContent).length } : null
}

const browser = await chromium.launch({
  args: [
    '--use-angle=d3d11',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    // As fast as it can draw, not as fast as the screen shows
    ...(uncapped ? ['--disable-frame-rate-limit', '--disable-gpu-vsync'] : []),
    '--enable-precise-memory-info',
  ],
})

/**
 * Runs in the page: every WebSocket's messages each way half the round trip late, plus up to `jitter`
 * more, never overtaking one another (a TCP stream holds the later ones back behind a slow one)
 */
/**
 * 2026-12-04 (docs/KART-NETCODE.md §29): every message the page's WebSockets take, and the binary
 * ones, as they come off the network (before `--net` holds them)
 */
function countSockets() {
  const Native = window.WebSocket
  const count = { messages: 0, binary: 0 }
  window.__socketCount = count
  class Counted extends Native {
    constructor(...args) {
      super(...args)
      this.addEventListener('message', (event) => {
        count.messages++
        if (typeof event.data !== 'string') count.binary++
      })
    }
  }
  window.WebSocket = Counted
}

function slowSocket([rtt, jitter]) {
  const Native = window.WebSocket
  const later = () => {
    let last = 0
    return (run) => {
      const at = Math.max(last, performance.now() + rtt / 2 + Math.random() * jitter)
      last = at
      setTimeout(run, at - performance.now())
    }
  }
  class Slow extends Native {
    constructor(...args) {
      super(...args)
      const out = later()
      const into = later()
      const send = this.send.bind(this)
      this.send = (data) => {
        if (this.readyState !== 1) return send(data)
        out(() => {
          if (this.readyState === 1) send(data)
        })
      }
      let handler = null
      super.onmessage = (event) => into(() => handler?.call(this, event))
      Object.defineProperty(this, 'onmessage', {
        get: () => handler,
        set: (value) => {
          handler = value
        },
      })
    }
  }
  window.WebSocket = Slow
}

async function newPage(screenName, quality) {
  const screen = SCREENS[screenName]
  if (!screen) throw new Error(`No screen ${screenName}`)
  const context = await browser.newContext({
    viewport: screen.viewport,
    deviceScaleFactor: screen.deviceScaleFactor,
    hasTouch: !DESKTOPS.has(screenName),
    locale: 'en-US',
  })
  if (measureGpu) await context.addInitScript(() => (window.__measureGpu = true))
  await context.addInitScript(countWebGL)
  if (traceSeconds > 0) await context.addInitScript(reactCounter)
  await context.addInitScript(countSockets)
  if (netRtt > 0 || netJitter > 0) await context.addInitScript(slowSocket, [netRtt, netJitter])
  if (forceItems) {
    await context.addInitScript(([items, player]) => {
      const [mine, theirs] = items.split(',').map((one) => (one === '-' ? undefined : one))
      // ('a|b': one or the other, each time)
      const pick = (list) => {
        const one = list?.split('|')[Math.floor(Math.random() * list.split('|').length)]
        return one === '-' ? undefined : one
      }
      // (and what hits a chosen kart, a headwind or static, reaches the player wherever it is)
      window.__forceTarget = player
      window.__forceItem = (seat) => pick(seat === player ? mine : theirs)
    }, [forceItems, Number(bots)])
  }
  await context.addInitScript(([level, jank, rate, fixed, body]) => {
    localStorage.setItem('tku-arcade.kart.quality', level)
    if (body) localStorage.setItem('tku-arcade.kart.body', body)
    localStorage.setItem('tku-arcade.language', 'en')
    const settings = { ...(rate !== 'auto' ? { frameRate: rate } : {}), ...(fixed ? { autoQuality: false } : {}) }
    if (Object.keys(settings).length > 0) localStorage.setItem('tku-arcade.kart.settings', JSON.stringify(settings))
    if (jank) window.__kartJank = true
  }, [quality, sceneName === 'jank' || sceneName === 'entry' || sceneName === 'small' || sceneName === 'chain' || sceneName === 'modes' || sceneName === 'long' || sceneName === 'room-long', frameRate, fixedQuality, bodyOption])
  if (feelOption) await context.addInitScript((feel) => sessionStorage.setItem('tku-arcade.kart.feel', feel), feelOption)
  const page = await context.newPage()
  // A page that fails mid-run says so (a race that stops early is otherwise a short, odd row)
  page.on('pageerror', (error) => console.log(`  page error: ${error.message}`))
  page.on('console', (message) => {
    if (message.type() === 'error') console.log(`  console error: ${message.text().slice(0, 300)}`)
  })
  const cdp = await context.newCDPSession(page)
  await cdp.send('Performance.enable')
  if (cpuRate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
  return { context, page, cdp, screen }
}

/** Frames, draw calls and JS time over `ms`, by the page's own counters (any renderer) */
async function countFor(page, cdp, ms) {
  const metric = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics')
    return Object.fromEntries(metrics.map(({ name, value }) => [name, value]))
  }
  const fromGl = await page.evaluate(() => window.__webgl())
  const fromCdp = await metric()
  const started = Date.now()
  await page.waitForTimeout(ms)
  const toGl = await page.evaluate(() => window.__webgl())
  const toCdp = await metric()
  const frames = toGl.frames - fromGl.frames
  const elapsed = (Date.now() - started) / 1000
  const script = toCdp.ScriptDuration - fromCdp.ScriptDuration
  return {
    fps: Math.round(frames / elapsed),
    calls: Math.round((toGl.calls - fromGl.calls) / Math.max(1, frames)),
    callsPerSecond: Math.round((toGl.calls - fromGl.calls) / elapsed),
    jsMs: Number(((script * 1000) / Math.max(1, frames)).toFixed(2)),
    jsShare: Number((script / elapsed).toFixed(3)),
    gpuMB: MB(toGl.bytes),
    heapMB: MB(toCdp.JSHeapUsedSize),
  }
}

/** /kart's menu to a race against the computer, counting down or running */
async function startBotRace(page, { track, laps, wait = true, beforeStart = async () => {}, beforeLoad = async () => {}, afterLoad = async () => {} }) {
  await beforeLoad()
  await page.goto(`${base}/kart?autopilot`)
  // The top row is there once the page has loaded: only then is it known whether it is a menu
  await page.getByTestId('kart-hud').waitFor({ timeout: 60_000 })
  await afterLoad()
  if (await page.getByTestId('kart-menu').isVisible()) await page.getByTestId('kart-menu').click()
  await page.getByTestId('kart-bots-open').click()
  const setup = page.getByTestId('kart-bots-setup')
  await setup.getByTestId('kart-bots-track').selectOption(track)
  await setup.getByTestId('kart-bots-count').selectOption(bots)
  await setup.getByTestId('kart-bots-difficulty').selectOption(difficulty)
  await setup.getByTestId('kart-bots-mode').selectOption('items')
  if (teamRace) await setup.getByTestId('kart-bots-teams').selectOption('teams')
  await setup.getByTestId('kart-bots-laps').selectOption(String(laps))
  await beforeStart()
  // 2026-12-01 (§23): the free run behind the menu has a loop (and a jank log) of its own; the race's
  // is the one that comes after this
  await page.evaluate(() => {
    window.__kartSpikeBefore = window.__kartSpike ?? null
  })
  await setup.getByTestId('kart-bots-start').click()
  await page.getByTestId('kart-race').waitFor({ timeout: 60_000 })
  if (wait) await page.waitForFunction(() => (window.__kartSpike?.tick ?? 0) > 60, undefined, { timeout: 60_000 })
}

/** §47: a room made by another browser, joined by `page` as a guest; the host adds the computer karts and starts */
async function startGuestRace(page, { track, laps }) {
  hostContext = await browser.newContext({ viewport: { width: 640, height: 360 }, locale: 'en-US' })
  await hostContext.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    window.__kartJank = true
  })
  const host = await hostContext.newPage()
  const response = await host.request.post(`${base}/api/rooms`, {
    data: { gameId: 'kart', options: { track, laps, mode: 'items' } },
  })
  const { id } = await response.json()
  for (const [who, name] of [[host, 'Ann'], [page, 'Bob']]) {
    await who.goto(`${base}/r/${id}?autopilot`)
    await who.getByRole('textbox', { name: 'Nickname' }).fill(name)
    await who.getByRole('textbox', { name: 'Nickname' }).press('Enter')
    await who.getByTestId('kart-lobby').waitFor({ timeout: 60_000 })
  }
  for (let count = 3; count <= Number(bots) + 1; count++) {
    await host.getByTestId('kart-lobby-add-bot').click()
    await host.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
  }
  await page.getByTestId('kart-lobby-ready').click()
  await host.getByTestId('kart-lobby-waiting').filter({ hasText: 'Everyone is ready' }).waitFor()
  await host.getByRole('button', { name: 'Start game' }).click()
  await page.getByTestId('kart-race').waitFor({ timeout: 60_000 })
  return host
}

/** §47: when GO came on this page, ms since the epoch (its jank log's) */
const goEpoch = (page) =>
  page.evaluate(() => {
    const log = window.__kartSpike?.jank
    return log?.go == null ? null : performance.timeOrigin + log.started + log.go
  }).catch(() => null)

/** §61: [cause, m] pairs as [cause, how many, the largest m], the commonest first */
const byCause = (pairs = []) =>
  Object.entries(
    pairs.reduce((by, [cause, m]) => {
      const one = (by[cause] ??= { n: 0, max: 0 })
      one.n++
      one.max = Math.max(one.max, m)
      return by
    }, {}),
  )
    .sort((x, y) => y[1].n - x[1].n)
    .map(([cause, one]) => [cause, one.n, Number(one.max.toFixed(2))])

/** A room's race (`--room`): the host and seven room bots, started by the host */
async function startRoomRace(page, { track, laps }) {
  const response = await page.request.post(`${base}/api/rooms`, {
    data: { gameId: 'kart', options: { track, laps, mode: 'items' } },
  })
  const { id } = await response.json()
  await page.goto(`${base}/r/${id}?autopilot`)
  await page.getByRole('textbox', { name: 'Nickname' }).fill('Ann')
  await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  await page.getByTestId('kart-lobby').waitFor({ timeout: 60_000 })
  for (let count = 2; count <= Number(bots) + 1; count++) {
    await page.getByTestId('kart-lobby-add-bot').click()
    await page.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
  }
  await page.getByRole('button', { name: 'Start game' }).click()
  await page.getByTestId('kart-race').waitFor({ timeout: 60_000 })
}

const quantile = (sorted, q) =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]

/** p50/p95/p99/longest of these gaps (ms), and how many are over 33 and 50 */
function spread(gaps) {
  const sorted = [...gaps].sort((a, b) => a - b)
  const round = (n) => Number(n.toFixed(1))
  return {
    frames: gaps.length,
    p50: round(quantile(sorted, 0.5)),
    p95: round(quantile(sorted, 0.95)),
    p99: round(quantile(sorted, 0.99)),
    max: round(sorted.at(-1) ?? 0),
    over33: gaps.filter((gap) => gap > LONG_MS).length,
    over50: gaps.filter((gap) => gap > 50).length,
    // 2026-12-01 (§24): how even the gaps are: the standard deviation, and the share (%) one, two,
    // three and more vsyncs of a 60 Hz screen long
    sd: round(Math.sqrt(gaps.reduce((sum, gap) => sum + gap * gap, 0) / Math.max(1, gaps.length) - (gaps.reduce((sum, gap) => sum + gap, 0) / Math.max(1, gaps.length)) ** 2)),
    vsyncs: [[0, 25], [25, 41.7], [41.7, 58.3], [58.3, Infinity]].map(([from, to]) =>
      round((100 * gaps.filter((gap) => gap > from && gap <= to).length) / Math.max(1, gaps.length)),
    ),
  }
}

/** §42: long frames in a row with none further than 300 ms from the one before, six or more */
function burstsOf(long) {
  const bursts = []
  let burst = []
  for (const frame of long) {
    const last = burst.at(-1)
    if (last && frame.from - (last.from + last.gap) > 300) {
      bursts.push(burst)
      burst = []
    }
    burst.push(frame)
  }
  return [...bursts, burst].filter((one) => one.length >= 6)
}

/**
 * A long frame's likely cause, the first that holds: a shader program built, a script loaded, a
 * texture or geometry put on the GPU, something built the first time, a collection, the frame's own
 * JS, a long task outside it (React, the browser), or none seen (the GPU, the compositor)
 */
function causeOf(frame, tasks) {
  const first = frame.marks.filter((mark) => !mark.startsWith('chunk:'))
  const named = first.join(', ') || 'no mark'
  if (frame.programs > 0) return `shader (${named})`
  if (frame.marks.some((mark) => mark.startsWith('chunk:'))) return `chunk (${frame.marks.join(', ')})`
  if (frame.textures > 0 || frame.geometries > 0) return `upload (${named})`
  if (first.length > 0) return `first (${named})`
  if (frame.heapDrop > 1) return 'gc'
  if (frame.work > frame.gap * 0.5) return frame.draw > frame.work * 0.5 ? 'js: drawing' : 'js: physics, bots, hud'
  const end = frame.from + frame.gap
  const outside = tasks.some((task) => task.start < end && task.start + task.duration > frame.from + frame.work)
  return outside ? 'long task outside the frame (react, browser)' : 'none seen (gpu, compositor)'
}

/**
 * three.js's drawing, by function (inclusive: a function's time with all it called, counted once
 * where it calls itself): what each part of WebGLRenderer.render costs. Names as an unminified build
 * keeps them
 */
const PROFILED = [
  'render', 'updateMatrixWorld', 'projectObject', 'renderScene', 'renderObjects', 'renderObject',
  'renderBufferDirect', 'setProgram', 'getProgram', 'upload', 'setValue', 'refreshMaterialUniforms',
  'setup', 'bindVertexArrayObject', 'drawElements', 'drawArrays', 'onBeforeRender',
  'renderTransmissionPass', 'intersectsObject', 'intersectsSphere', 'computeBoundingSphere',
  'setMaterial', 'setFromProjectionMatrix', 'getProgramCacheKey', 'getParameters', 'materialNeedsLights',
  'needsUpdate', 'updateMatrix', 'compose', 'multiplyMatrices', 'draw', 'frame', 'present', 'advance',
]

/** A CPU profile of `profileSeconds` race seconds from 20 s after GO, summed by function */
async function profileRace(page, cdp) {
  await page.waitForTimeout(20_000)
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await cdp.send('Profiler.start')
  await page.waitForTimeout(profileSeconds * 1000)
  const { profile } = await cdp.send('Profiler.stop')
  if (profileOut) writeFileSync(profileOut, JSON.stringify(profile))
  const seconds = (profile.endTime - profile.startTime) / 1e6
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const parent = new Map()
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id)
  const self = new Map()
  const deltas = profile.timeDeltas
  for (let i = 0; i < profile.samples.length; i++) {
    const ms = (deltas[i + 1] ?? 0) / 1000
    self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + ms)
  }
  const label = (frame) => {
    const file = frame.url.split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? ''
    return `${frame.functionName || '(anonymous)'} ${file}`.trim()
  }
  const inclusive = new Map()
  const bySelf = new Map()
  for (const [id, ms] of self) {
    const node = nodes.get(id)
    bySelf.set(label(node.callFrame), (bySelf.get(label(node.callFrame)) ?? 0) + ms)
    const seen = new Set()
    for (let at = id; at !== undefined; at = parent.get(at)) {
      const name = nodes.get(at).callFrame.functionName
      if (seen.has(name)) continue
      seen.add(name)
      inclusive.set(name, (inclusive.get(name) ?? 0) + ms)
    }
  }
  const perSecond = (ms) => Math.round(ms / seconds)
  // 2026-11-30 (§27): by what started the task: the first frame under the profile's root
  const entries = new Map()
  for (const [id, ms] of self) {
    let at = id
    let entry = nodes.get(at)
    while (parent.has(at) && nodes.get(parent.get(at)).callFrame.functionName !== '(root)') {
      at = parent.get(at)
      entry = nodes.get(at)
    }
    const name = label(entry.callFrame)
    entries.set(name, (entries.get(name) ?? 0) + ms)
  }
  const callers = new Map()
  for (const [id, ms] of self) {
    const node = nodes.get(id)
    if (!callersOf.includes(node.callFrame.functionName)) continue
    const up = nodes.get(parent.get(id))
    const up2 = up && nodes.get(parent.get(up.id))
    const key = `${node.callFrame.functionName} <- ${up ? label(up.callFrame) : '?'} <- ${up2 ? label(up2.callFrame) : '?'}`
    callers.set(key, (callers.get(key) ?? 0) + ms)
  }
  return {
    callers: [...callers].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([name, ms]) => [name, perSecond(ms)]),
    seconds,
    entries: [...entries].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([name, ms]) => [name, perSecond(ms)]),
    inclusive: [
      ...PROFILED.filter((name) => inclusive.has(name)).map((name) => [name, perSecond(inclusive.get(name))]),
      ['(program)', perSecond(inclusive.get('(program)') ?? 0)],
      ['(garbage collector)', perSecond(inclusive.get('(garbage collector)') ?? 0)],
      ['(idle)', perSecond(inclusive.get('(idle)') ?? 0)],
    ],
    self: [...bySelf].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([name, ms]) => [name, perSecond(ms)]),
  }
}

/** A sampling heap profile of `heapSeconds` race seconds from 20 s after GO: kB a second by function */
async function heapRace(page, cdp) {
  await page.waitForTimeout(20_000)
  await cdp.send('HeapProfiler.enable')
  // Every 4 kB allocated on average: fine enough for the race's small objects
  // Counting what was collected too (Chromium 108+): the race's garbage is what is wanted here
  await cdp.send('HeapProfiler.startSampling', {
    samplingInterval: 4096,
    includeObjectsCollectedByMajorGC: true,
    includeObjectsCollectedByMinorGC: true,
  })
  const started = Date.now()
  await page.waitForTimeout(heapSeconds * 1000)
  const { profile } = await cdp.send('HeapProfiler.stopSampling')
  const seconds = (Date.now() - started) / 1000
  const self = new Map()
  const stacks = new Map()
  const label = (frame) => {
    const file = frame.url.split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? ''
    return `${frame.functionName || '(anonymous)'} ${file}:${frame.lineNumber + 1}`.trim()
  }
  let total = 0
  const walk = (node, path) => {
    const here = [...path, label(node.callFrame)]
    if (node.selfSize > 0) {
      total += node.selfSize
      const name = here.at(-1)
      self.set(name, (self.get(name) ?? 0) + node.selfSize)
      const key = here.slice(-4).join(' <- ')
      stacks.set(key, (stacks.get(key) ?? 0) + node.selfSize)
    }
    for (const child of node.children ?? []) walk(child, here)
  }
  walk(profile.head, [])
  const kB = (bytes) => Math.round(bytes / 1024 / seconds)
  return {
    seconds,
    kBPerSecond: kB(total),
    self: [...self].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, bytes]) => [name, kB(bytes)]),
    stacks: [...stacks].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([name, bytes]) => [name, kB(bytes)]),
  }
}

/**
 * A CPU profile cut to a window of the page's time (performance.now() ms): self ms by function and
 * inclusive ms by function, busiest first. `pageAtStart` is the page's clock when the profile started
 */
function profileWindow(profile, pageAtStart, from, to) {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const parent = new Map()
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id)
  const label = (frame) => {
    const file = frame.url.split('/').pop()?.replace(/-[\w-]{8}\.js$/, '.js') ?? ''
    return `${frame.functionName || '(anonymous)'} ${file}${frame.url ? `:${frame.lineNumber + 1}` : ''}`.trim()
  }
  const self = new Map()
  const inclusive = new Map()
  let at = profile.startTime
  for (let i = 0; i < profile.samples.length; i++) {
    at += profile.timeDeltas[i]
    const page = pageAtStart + (at - profile.startTime) / 1000
    if (page < from || page > to) continue
    const ms = (profile.timeDeltas[i + 1] ?? 0) / 1000
    const id = profile.samples[i]
    const name = label(nodes.get(id).callFrame)
    self.set(name, (self.get(name) ?? 0) + ms)
    const seen = new Set()
    for (let up = id; up !== undefined; up = parent.get(up)) {
      const one = label(nodes.get(up).callFrame)
      if (seen.has(one)) continue
      seen.add(one)
      inclusive.set(one, (inclusive.get(one) ?? 0) + ms)
    }
  }
  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, ms]) => [name, Math.round(ms)])
  return { self: top(self, 25), inclusive: top(inclusive, 45) }
}

/**
 * §19: a profile's longest busy stretches (no idle sample in them), each with its busiest functions
 * by self and inclusive ms: the load's long frames, without knowing the page's clock
 */
function busyStretches(profile, count) {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const stretches = []
  let start = null
  let at = profile.startTime
  for (let i = 0; i <= profile.samples.length; i++) {
    if (i < profile.samples.length) at += profile.timeDeltas[i]
    const idle = i === profile.samples.length || nodes.get(profile.samples[i]).callFrame.functionName === '(idle)'
    if (!idle && start === null) start = { i, at }
    if (idle && start !== null) {
      stretches.push({ from: start.i, to: i, ms: (at - start.at) / 1000, startAt: start.at })
      start = null
    }
  }
  stretches.sort((a, b) => b.ms - a.ms)
  return stretches.slice(0, count).map((one) => {
    let t = profile.startTime
    for (let i = 0; i < one.from; i++) t += profile.timeDeltas[i]
    const page = 0
    const from = page + (t - profile.startTime) / 1000
    const cut = profileWindow(profile, 0, from - 0.001, from + one.ms)
    return { ms: Math.round(one.ms), at: Math.round(from), ...cut }
  })
}

/** Until the race (jank.ts's log) is at this phase; `--verbose` says where it is meanwhile */
async function waitPhase(page, phase, timeout, every) {
  const until = Date.now() + timeout
  let said = 0
  for (;;) {
    const now = await page.evaluate(() => {
      const spike = window.__kartSpike
      return { phase: spike?.jank?.phase, race: spike?.jank?.race, tick: spike?.tick, running: spike?.running }
    })
    if (now.phase === phase) return
    // The race screen gone (the room's podium may come before this kart's own finish line): over
    if (phase === 'finished' && now.running === false) return
    if (Date.now() > until) throw new Error(`Never ${phase}: ${JSON.stringify(now)}`)
    if (verbose && Date.now() - said > 10_000) {
      said = Date.now()
      console.log(`  ... ${JSON.stringify(now)}`)
    }
    await page.waitForTimeout(every)
  }
}

/** §20: into a mode with no race against others, to 3 s after its first frame on screen */
async function measureEntry(screenName, track, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  let from = 0
  // 2026-12-01 (§22): `--moments` a CPU profile of the way in, cut to its longest busy stretches
  if (moments) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  }
  if (entryOption === 'school' || entryOption === 'challenge') {
    await page.goto(`${base}/kart?${entryOption}`)
    const go = entryOption === 'school'
      ? page.getByTestId('kart-school-start-drive')
      : page.locator('[data-testid^="kart-challenge-start-"]').first()
    await go.waitFor({ timeout: 60_000 })
    await page.waitForTimeout(1000)
    if (moments) await cdp.send('Profiler.start')
    from = await page.evaluate(() => performance.now())
    await go.click()
  } else {
    if (moments) await cdp.send('Profiler.start')
    await page.goto(`${base}/kart?track=${track}`)
  }
  await page.waitForFunction(() => window.__kartSpike?.jank?.shown != null, undefined, { timeout: 120_000 })
  await page.waitForTimeout(3000)
  const profile = moments ? (await cdp.send('Profiler.stop')).profile : null
  const got = await page.evaluate(() => {
    const log = window.__kartSpike.jank
    return {
      started: log.started,
      shown: log.shown,
      atShown: log.atShown,
      now: log.now,
      warmMs: window.__kartSpike.warmMs ?? null,
      pageGaps: window.__pageGaps,
    }
  })
  const shownAt = got.started + got.shown
  const gaps = got.pageGaps.filter(([at]) => at >= from && at < shownAt + 3000)
  const before = gaps.filter(([at]) => at < shownAt).map(([, gap]) => gap)
  const after = gaps.filter(([at]) => at >= shownAt).map(([, gap]) => gap)
  const added = got.atShown && got.now
    ? {
        programs: got.now.programs - got.atShown.programs,
        geometries: got.now.geometries - got.atShown.geometries,
        textures: got.now.textures - got.atShown.textures,
      }
    : null
  const row = {
    scene: 'entry', entry: entryOption, screen: screen.label, track, quality, cpu: cpuRate,
    longest: Math.round(Math.max(0, ...before, ...after)),
    longestBefore: Math.round(Math.max(0, ...before)),
    longestAfter: Math.round(Math.max(0, ...after)),
    over50: [...before, ...after].filter((gap) => gap > 50).length,
    toShownMs: Math.round(shownAt - from),
    warmMs: got.warmMs === null ? null : Math.round(got.warmMs),
    added,
    gaps: gaps.filter(([, gap]) => gap > 100).map(([at, gap]) => [Math.round(at - shownAt), Math.round(gap)]),
  }
  rows.push(row)
  const where = entryOption === 'menu' ? track : entryOption
  console.log(`${screen.label} ${where} ${quality}${cpuRate > 1 ? ` cpu${cpuRate}x` : ''} entry: longest ${row.longest} ms (before the first frame ${row.longestBefore}, after ${row.longestAfter}), ${row.over50} over 50; first frame at ${row.toShownMs} ms (warming ${row.warmMs ?? '-'} ms); after it the GPU took on ${added ? `${added.programs} programs, ${added.geometries} geometries, ${added.textures} textures` : '-'}`)
  console.log(`  gaps > 100 ms (ms from the first frame, length): ${JSON.stringify(row.gaps)}`)
  if (profile) printStretches(busyStretches(profile, 4))
  await context.close()
}

/** §19–21: each busy stretch's busiest functions, by self and inclusive ms */
function printStretches(stretches) {
  for (const one of stretches) {
    console.log(`  busy from ${one.at} ms of the profile (${one.ms} ms), self ms:`)
    for (const [fn, ms] of one.self.slice(0, 15)) console.log(`    ${String(ms).padStart(6)}  ${fn}`)
    console.log('  inclusive ms:')
    for (const [fn, ms] of one.inclusive.slice(0, 35)) console.log(`    ${String(ms).padStart(6)}  ${fn}`)
  }
}

/**
 * 2026-12-01 (docs/KART-PERF.md §22): a small 3D scene's opening, the longest frame from just before
 * it is asked for to `--seconds` after (the page's own requestAnimationFrame gaps): `--small garage`
 * the garage's preview behind /kart's menu (opened with the button), `podium` the podium after a
 * one-lap race against the computer, `lobby` a race room's waiting room (needs the Worker: `npm run
 * preview`), from the room's page to its cards, then seven computer karts added one by one
 */
async function measureSmall(screenName, quality) {
  const which = option('small', 'garage')
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  if (moments) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  }
  const now = () => page.evaluate(() => performance.now())
  const window_ = Math.max(2, Math.min(seconds, 8)) * 1000
  const gapsFrom = async (from, to) => {
    const gaps = await page.evaluate(() => window.__pageGaps)
    return gaps.filter(([at]) => at >= from && at < to).map(([at, gap]) => [Math.round(at - from), Math.round(gap)])
  }
  const parts = []
  const measure = async (label, open, ready) => {
    if (moments) await cdp.send('Profiler.start')
    const from = await now()
    await open()
    await ready()
    await page.waitForTimeout(window_)
    const to = await now()
    const gaps = await gapsFrom(from, to)
    const profile = moments ? (await cdp.send('Profiler.stop')).profile : null
    const longest = Math.max(0, ...gaps.map(([, gap]) => gap))
    const over50 = gaps.filter(([, gap]) => gap > 50).length
    parts.push({ part: label, longest, over50, gaps: gaps.filter(([, gap]) => gap > 50) })
    console.log(`${screen.label} ${quality}${cpuRate > 1 ? ` cpu${cpuRate}x` : ''} ${label}: longest ${longest} ms, ${over50} over 50  ${JSON.stringify(gaps.filter(([, gap]) => gap > 50))}`)
    if (profile) printStretches(busyStretches(profile, 3))
  }
  if (which === 'garage') {
    await page.goto(`${base}/kart?track=riverside`)
    await page.waitForFunction(() => window.__kartSpike?.jank?.shown != null, undefined, { timeout: 120_000 })
    await page.waitForTimeout(3000)
    // A small screen folds the top row into a menu
    const menu = page.getByTestId('kart-menu')
    if (await menu.isVisible()) {
      await menu.click()
      await page.waitForTimeout(500)
    }
    await measure(
      'garage',
      () => page.getByTestId('kart-garage-open').click(),
      () => page.getByTestId('kart-preview').waitFor({ timeout: 60_000 }),
    )
  } else if (which === 'podium') {
    await startBotRace(page, { track: tracks[0], laps: 1 })
    await waitPhase(page, 'racing', 300_000, 200)
    await waitPhase(page, 'finished', 600_000, 200)
    await measure(
      'podium',
      async () => {},
      () => page.getByTestId('kart-podium').waitFor({ timeout: 240_000 }),
    )
  } else {
    const response = await page.request.post(`${base}/api/rooms`, {
      data: { gameId: 'kart', options: { track: 'riverside', laps: 1, mode: 'items' } },
    })
    const { id } = await response.json()
    await page.goto(`${base}/r/${id}`)
    await page.getByRole('textbox', { name: 'Nickname' }).fill('Ann')
    await measure(
      'lobby open',
      () => page.getByRole('textbox', { name: 'Nickname' }).press('Enter'),
      () => page.getByTestId('kart-lobby').waitFor({ timeout: 60_000 }),
    )
    await measure(
      'lobby 7 bots',
      async () => {
        for (let count = 2; count <= 8; count++) {
          await page.getByTestId('kart-lobby-add-bot').click()
          await page.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
        }
      },
      async () => {},
    )
  }
  rows.push({ scene: 'small', small: which, screen: screen.label, quality, cpu: cpuRate, parts })
  await context.close()
}

async function measureJank(screenName, track, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  const started = Date.now()
  let pageAtStart = 0
  if (moments) {
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  }
  // §19: the profile starts just before the start button's click (and the page's clock with it)
  const beforeStart = async () => {
    if (!moments) return
    await cdp.send('Profiler.start')
    pageAtStart = await page.evaluate(() => performance.now())
  }
  // The page's own load (/kart, its menu and the free run behind it): a profile of its own, cut to
  // its busiest stretches (the page's clock starts over with the navigation)
  let loadProfile = null
  const beforeLoad = async () => {
    if (moments) await cdp.send('Profiler.start')
  }
  const afterLoad = async () => {
    if (!moments) return
    await page.waitForTimeout(3000)
    loadProfile = (await cdp.send('Profiler.stop')).profile
  }
  let host = null
  if (asGuest) host = await startGuestRace(page, { track, laps: lapsOption })
  else if (inRoom) await startRoomRace(page, { track, laps: lapsOption })
  else if (trialRun) {
    await page.goto(`${base}/kart?track=${track}&autopilot`)
    await page.getByTestId('kart-race-clock').waitFor({ timeout: 60_000 })
  } else await startBotRace(page, { track, laps: lapsOption, wait: false, beforeStart, beforeLoad, afterLoad })
  // (Not the free run's behind the menu, which can reach its own GO first on a quick load)
  await page.waitForFunction(
    () => window.__kartSpike?.jank && (window.__kartSpikeBefore === undefined || window.__kartSpike !== window.__kartSpikeBefore),
    undefined,
    { timeout: 60_000 },
  )
  // From GO to the finish: the page's JS time all told (DevTools), and the frames' own share of it
  const script = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics')
    return metrics.find((one) => one.name === 'ScriptDuration').value * 1000
  }
  const atGo = async () => {
    const log = await page.evaluate(() => {
      const one = window.__kartSpike.jank
      let work = 0
      for (let i = 0; i < Math.min(one.count, one.works.length); i++) work += one.works[i]
      const sockets = window.__socketCount ?? { messages: 0, binary: 0 }
      return { hud: one.hud, renders: one.renders ?? 0, work, count: one.count, gl: window.__webgl(), sockets: { ...sockets }, pageNow: performance.now() }
    })
    return { ...log, script: await script(), wall: Date.now() }
  }
  // §49: a window gone full screen at the race's first key, in the countdown (`--grow 2560x1440`)
  // §51: or in the race, `--grow-at` race seconds (the race's first key pressed late)
  const grow = option('grow', '')
  const growAt = Number(option('grow-at', '0'))
  const growNow = async () => {
    const [width, height] = grow.split('x').map(Number)
    const at = await page.evaluate(() => performance.now() - window.__kartSpike.jank.started)
    await page.setViewportSize({ width, height })
    return at
  }
  let grewAt = null
  if (grow && !(growAt > 0)) {
    await waitPhase(page, 'countdown', 300_000, 50)
    await page.waitForTimeout(500)
    grewAt = await growNow()
  }
  await waitPhase(page, 'racing', 300_000, 100)
  const go = await atGo()
  if (grow && growAt > 0) {
    await page.waitForFunction((at) => (window.__kartSpike?.jank?.race ?? 0) >= at, growAt, { timeout: 120_000, polling: 100 })
    grewAt = await growNow()
  }
  let momentProfile = null
  if (moments) {
    await page.waitForTimeout(2000)
    momentProfile = (await cdp.send('Profiler.stop')).profile
  }
  // A driving key now and then (the autopilot drives on; only the key's way to a step is timed)
  let pressing = true
  const presser = (async () => {
    while (pressing) {
      await page.waitForTimeout(400 + Math.random() * 400)
      if (!pressing) break
      await page.keyboard.down('ArrowLeft').catch(() => {})
      await page.waitForTimeout(80)
      await page.keyboard.up('ArrowLeft').catch(() => {})
    }
  })()
  // §36: the pixel ratio (resolution.ts) and the shed level as the race goes, every half second
  const ratios = []
  let polling = true
  const poller = (async () => {
    while (polling) {
      const now = await page.evaluate(() => [window.__kartSpike?.render?.pixelRatio, window.__kartSpike?.render?.shed]).catch(() => null)
      const last = ratios.at(-1)
      if (now && (!last || last[1] !== now[0] || last[2] !== now[1])) ratios.push([Math.round((Date.now() - go.wall) / 100) / 10, now[0], now[1]])
      await page.waitForTimeout(500)
    }
  })()
  const profile = profileSeconds > 0 ? await profileRace(page, cdp) : null
  let reactCounts = null
  let trace = null
  if (traceSeconds > 0) {
    await page.waitForTimeout(10_000)
    reactCounts = await countReact(page, 10)
    trace = await traceRace(cdp, traceSeconds)
    if (trace) trace.layers = await countLayers(cdp)
  }
  const heap = heapSeconds > 0 ? await heapRace(page, cdp) : null
  await waitPhase(page, 'finished', 900_000, 1000)
  pressing = false
  polling = false
  await presser
  await poller
  console.log(`  pixel ratio, shed (s from GO): ${ratios.map(([at, ratio, shed]) => `${ratio}/${shed}@${at}`).join(' ')}`)
  if (grewAt !== null) {
    const after = await page.evaluate((at) => window.__kartSpike.jank.long.filter((frame) => frame.from + frame.gap > at && frame.from < at + 1500).map((frame) => [Math.round(frame.from - at), Math.round(frame.gap), Math.round(frame.work), Math.round(frame.draw)]), grewAt).catch(() => [])
    console.log(`  the window grown (§51): frames over 33 ms in the 1.5 s from it [ms after, gap, work, draw]: ${JSON.stringify(after)}`)
  }
  const end = await atGo()
  // §24: the pacing as the race left it
  const render = await page.evaluate(() => window.__kartSpike?.render ?? null).catch(() => null)
  if (feelOption) console.log(`  feel: ${await page.evaluate(() => window.__kartSpike?.feel ?? 'off').catch(() => '?')}`)
  if (render) console.log(`  render at the end: shed ${render.shed}, steady30 ${render.steady30}, rate ${render.frameRate}, vsyncs ${render.vsyncs} of ${render.vsyncMs} ms`)
  // §36: what drew it, at what pixel ratio, and the GPU's time a frame from GO to the finish
  const gpu = await page.evaluate(([from, to]) => {
    const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
    const gl = canvas?.getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    const ms = (window.__gpuTimes ?? []).filter(([at]) => at >= from && at <= to).map(([, one]) => one).sort((a, b) => a - b)
    const at = (q) => (ms.length > 0 ? Math.round(ms[Math.min(ms.length - 1, Math.floor(ms.length * q))] * 10) / 10 : null)
    return {
      renderer: info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : null,
      buffer: canvas ? `${canvas.width}x${canvas.height}` : null,
      dpr: window.devicePixelRatio,
      frames: ms.length,
      p50: at(0.5),
      p95: at(0.95),
      p99: at(0.99),
      max: ms.length > 0 ? Math.round(ms.at(-1) * 10) / 10 : null,
    }
  }, [go.pageNow, end.pageNow]).catch(() => null)
  if (gpu) console.log(`  drawn by ${gpu.renderer} at ${gpu.buffer} (dpr ${gpu.dpr}, ratio ${render?.pixelRatio}); GPU ms a frame (${gpu.frames}): p50 ${gpu.p50} p95 ${gpu.p95} p99 ${gpu.p99} max ${gpu.max}`)
  const raceSeconds = (end.wall - go.wall) / 1000
  const outsideFrames = {
    hudPerSecond: Math.round((end.hud - go.hud) / raceSeconds),
    // 2026-11-30 (docs/KART-PERF.md §16): the race screen's own React renders
    rendersPerSecond: Math.round(((end.renders - go.renders) / raceSeconds) * 10) / 10,
    scriptMsPerSecond: Math.round((end.script - go.script) / raceSeconds),
    frameJsMsPerSecond: Math.round((end.work - go.work) / raceSeconds),
    // 2026-11-30 (§17): every pass's draw calls (shadow, scene, post), a frame
    callsPerFrame: Math.round((end.gl.calls - go.gl.calls) / Math.max(1, end.gl.frames - go.gl.frames)),
    // 2026-12-04 (docs/KART-NETCODE.md §29): socket messages a second, and the binary ones
    socketPerSecond: Math.round((end.sockets.messages - go.sockets.messages) / raceSeconds),
    binaryPerSecond: Math.round((end.sockets.binary - go.sockets.binary) / raceSeconds),
  }
  const got = await page.evaluate(() => {
    const log = window.__kartSpike.jank
    const n = Math.min(log.count, log.gaps.length)
    const at = log.count - n
    const pick = (array) => Array.from({ length: n }, (_, i) => array[(at + i) % array.length])
    return {
      gaps: pick(log.gaps),
      phases: pick(log.phases),
      long: log.long,
      links: window.__links ?? [],
      veils: window.__veils ?? [],
      gpuTimes: window.__gpuTimes ?? [],
      tasks: log.tasks,
      samples: log.samples,
      started: log.started,
      pageGaps: window.__pageGaps,
      keys: log.keys,
      net: log.net,
      // 2026-11-30 (docs/KART-PERF.md §18): the warming, GO, the first times, the GPU's counts
      warmed: log.warmed ?? null,
      warmMs: window.__kartSpike.warmMs ?? null,
      warmSteps: window.__kartSpike.warmSteps ?? null,
      go: log.go ?? null,
      atGo: log.atGo ?? null,
      now: log.now ?? null,
      firsts: log.firsts ?? [],
      gcs: log.gcs ?? null,
      gcsLong: log.gcsLong ?? null,
      // §23 (shed.ts): each change of the shed level, with the frame that changed it and the next two
      sheds: (log.sheds ?? []).map((one) => ({
        level: one.level,
        race: one.race,
        gaps: [one.at + 1, one.at + 2, one.at + 3]
          .filter((index) => index < log.count && index >= log.count - log.gaps.length)
          .map((index) => log.gaps[index % log.gaps.length]),
      })),
    }
  })
  const PHASES = ['free', 'intro', 'countdown', 'racing', 'finished']
  const opening = []
  const racing = []
  got.gaps.forEach((gap, i) => {
    const phase = PHASES[got.phases[i]]
    if (phase === 'intro' || phase === 'countdown') opening.push(gap)
    else if (phase === 'racing') racing.push(gap)
  })
  // The race's gaps cut every `segmentSeconds` of the wall's time since GO
  const segments = []
  let clock = 0
  let segment = []
  for (const gap of racing) {
    clock += gap
    segment.push(gap)
    if (clock >= segmentSeconds * 1000) {
      segments.push(segment)
      segment = []
      clock = 0
    }
  }
  if (segment.length > 0) segments.push(segment)
  // §24: the race's gaps from the last change of the shed level on (where it settled)
  const settledFrom = (got.sheds.at(-1)?.race ?? 0) * 1000
  const settled = []
  let since = 0
  for (const gap of racing) {
    since += gap
    if (since >= settledFrom) settled.push(gap)
  }
  // The page's gaps before the race's loop started: the load and the building of the race (and,
  // 2026-11-30, §18, the making of the scene ready, until the loop's first frame)
  const loadEnd = got.started + (got.warmed ?? 0)
  const load = got.pageGaps.filter(([at]) => at < loadEnd).map(([, gap]) => gap)
  // §18: the long frames within 2 s either side of GO, the frames that saw a first time, and what
  // the GPU took on after GO
  const nearGo = got.go === null ? [] : got.long.filter((frame) => Math.abs(frame.from - got.go) <= 2000)
  const firstBy = (pattern) => {
    const hits = got.firsts.filter((one) => one.marks.some((mark) => pattern.test(mark)))
    return {
      count: hits.length,
      max: Math.round(Math.max(0, ...hits.map((one) => one.gap))),
      programs: hits.reduce((sum, one) => sum + one.programs, 0),
    }
  }
  const afterGo = got.atGo && got.now
    ? {
        programs: got.now.programs - got.atGo.programs,
        geometries: got.now.geometries - got.atGo.geometries,
        textures: got.now.textures - got.atGo.textures,
      }
    : null
  const label = `${screen.label} ${track} ${quality}${cpuRate > 1 ? ` cpu${cpuRate}x` : ''}${inRoom ? ' room' : ''}`
  const causes = new Map()
  for (const frame of got.long) {
    const cause = causeOf(frame, got.tasks)
    const key = cause.replace(/ \(.*\)$/, '')
    const entry = causes.get(key) ?? { count: 0, excessMs: 0, examples: [] }
    entry.count++
    entry.excessMs += frame.gap - 1000 / 60
    if (entry.examples.length < 4) {
      entry.examples.push(`${frame.phase}@${frame.race.toFixed(1)}s ${Math.round(frame.gap)}ms ${cause}`)
    }
    causes.set(key, entry)
  }
  const sortedOf = (list) => [...list].sort((a, b) => a - b)
  const q = (list) => {
    const sorted = sortedOf(list)
    const r = (n) => Number(n.toFixed(1))
    return { n: list.length, p50: r(quantile(sorted, 0.5)), p95: r(quantile(sorted, 0.95)), p99: r(quantile(sorted, 0.99)), max: r(sorted.at(-1) ?? 0) }
  }
  const keys = {
    toStep: q(got.keys.map((one) => one.toStep)),
    toDrawn: q(got.keys.map((one) => one.toDrawn)),
    waited: got.keys.filter((one) => one.frames > 0).length,
  }
  const drawnKarts = got.net.between + got.net.ahead + got.net.stale
  // §47: GO on the guest's screen less GO on the host's (one machine: one clock)
  const guestGo = host ? await goEpoch(page) : null
  const hostGo = host ? await goEpoch(host) : null
  const net = inRoom
    ? {
        goSkewMs: guestGo !== null && hostGo !== null ? Math.round(guestGo - hostGo) : null,
        arrivals: got.net.arrivals,
        spacing: q(got.net.spacing),
        late: q(got.net.late),
        between: got.net.between,
        aheadShare: Number(((got.net.ahead / Math.max(1, drawnKarts)) * 100).toFixed(2)),
        staleShare: Number(((got.net.stale / Math.max(1, drawnKarts)) * 100).toFixed(2)),
        lag: q(got.net.lag),
        buffer: q(got.net.buffer),
        jumps: q(got.net.jumps),
        // §61: the jumps by what they came with: [cause, how many, the largest m]
        jumpCauses: byCause(got.net.jumpCauses),
        drawnJumps: byCause(got.net.drawnJumps),
        drawnJumpsPerKartMinute: Number(((got.net.drawnJumps ?? []).length / ((Number(bots) * raceSeconds) / 60)).toFixed(2)),
        // Jumps a kart a minute
        jumpsPerKartMinute: Number(
          (got.net.jumps.length / ((Number(bots) * raceSeconds) / 60)).toFixed(2),
        ),
      }
    : null
  // §42: the bursts, and the programs linked between GO and the finish
  const bursts = burstsOf(got.long.filter((frame) => frame.phase === 'racing')).map((frames) => {
    const from = got.started + frames[0].from
    const to = got.started + frames.at(-1).from + frames.at(-1).gap
    const gpuIn = got.gpuTimes.filter(([at]) => at >= from && at < to).map(([, ms]) => ms).sort((a, b) => a - b)
    const over = got.veils.filter(([at, veil], i) => veil && at < to && (got.veils[i + 1]?.[0] ?? Infinity) > from)
    return {
      race: Number(frames[0].race.toFixed(1)),
      seconds: Number(((to - from) / 1000).toFixed(1)),
      lost: frames.length,
      gpuMs: gpuIn.length > 0 ? Number(quantile(gpuIn, 0.5).toFixed(1)) : null,
      over: [...new Set(over.map(([, veil]) => veil))],
    }
  })
  const goAt = got.started + (got.go ?? 0)
  const linked = got.links
    .filter(([at]) => at >= go.pageNow && at <= goAt + racing.reduce((sum, gap) => sum + gap, 0))
    .map(([at, name]) => [Number(((at - go.pageNow) / 1000).toFixed(1)), name])
  const row = {
    scene: 'jank',
    bursts,
    linked,
    gpu,
    pixelRatio: render?.pixelRatio,
    ratios,
    keys,
    net, screen: screen.label, track, quality, cpu: cpuRate, room: inRoom, laps: lapsOption,
    wallSeconds: Math.round((Date.now() - started) / 1000),
    load: { longest: Math.round(Math.max(0, ...load)), over50: load.filter((gap) => gap > 50).length },
    // §18: from the start button to GO (wall clock), the warming, GO's neighbourhood, the first times
    loadToGo: Math.round((go.wall - started) / 100) / 10,
    warmMs: got.warmMs === null ? null : Math.round(got.warmMs),
    warmSteps: got.warmSteps,
    // The page's gaps over 100 ms up to the loop's first frame, ms from the loop's start (negative: before)
    loadGaps: got.pageGaps
      .filter(([at, gap]) => at < loadEnd && gap > 100)
      .map(([at, gap]) => [Math.round(at - got.started), Math.round(gap)]),
    nearGo: {
      max: Math.round(Math.max(0, ...nearGo.map((frame) => frame.gap))),
      over33: nearGo.length,
    },
    firsts: {
      go: firstBy(/^go$/),
      boost: firstBy(/^boost:/),
      shot: firstBy(/^(shot:|shield|mirror)/),
      burst: firstBy(/^burst:/),
      wall: firstBy(/^wall-hit/),
    },
    // 2026-12-13 (§45): each moment's first frame (an item's use and hit, a cue, a bump, the finish), its own
    // frame and the longest and the frames over 33 ms in the second from it
    moments: got.firsts
      .filter((one) => !one.marks.includes('go'))
      .map((one) => {
        const after = got.long.filter((frame) => frame.from >= one.from && frame.from < one.from + 1000)
        return {
          race: Math.round(one.race * 10) / 10,
          marks: one.marks,
          gap: Math.round(one.gap),
          longest: Math.round(Math.max(one.gap, ...after.map((frame) => frame.gap))),
          over33: after.filter((frame) => frame.gap > LONG_MS).length,
          programs: one.programs,
        }
      }),
    afterGo,
    // §19: the collections in the race (all, and those in a long frame); GO's own frame
    gcs: got.gcs,
    gcsLong: got.gcsLong,
    goFrame: (() => {
      const one = got.firsts.find((first) => first.marks.includes('go'))
      return one ? { gap: Math.round(one.gap), work: Math.round(one.work ?? 0), marks: one.marks } : null
    })(),
    // §23: where the shed level went, when, and the longest of the frames around each change
    sheds: got.sheds.map((one) => ({ level: one.level, race: Number(one.race.toFixed(1)), frameMs: Math.round(Math.max(0, ...one.gaps)) })),
    shedAtEnd: got.sheds.at(-1)?.level ?? 0,
    opening: spread(opening),
    racing: spread(racing),
    settled: spread(settled),
    frameRate,
    segments: segments.map(spread),
    samples: got.samples,
    outsideFrames,
    // 2026-12-02 (§25): the browser's long tasks (> 50 ms, PerformanceObserver) from GO to the finish
    longTasks: (() => {
      const after = got.tasks.filter((task) => got.go !== null && task.start >= got.go)
      return { count: after.length, ms: Math.round(after.reduce((sum, task) => sum + task.duration, 0)) }
    })(),
    causes: [...causes]
      .sort((a, b) => b[1].excessMs - a[1].excessMs)
      .map(([cause, entry]) => ({ cause, ...entry, excessMs: Math.round(entry.excessMs) })),
    long: got.long,
  }
  rows.push(row)
  const line = (name, one) =>
    `  ${name.padEnd(10)} n ${String(one.frames).padStart(5)}  p50 ${one.p50}  p95 ${one.p95}  p99 ${one.p99}  max ${one.max}  >33 ${one.over33}  >50 ${one.over50}`
  const even = (one) => `sd ${one.sd} ms; 1/2/3/4+ vsyncs ${one.vsyncs.join(' / ')} %`
  console.log(`${label}  (${row.wallSeconds}s)  load: longest ${row.load.longest} ms, ${row.load.over50} over 50`)
  console.log(`  long tasks from GO: ${row.longTasks.count} (${row.longTasks.ms} ms)`)
  console.log(`  from GO: ${outsideFrames.hudPerSecond} HUD changes/s, ${outsideFrames.rendersPerSecond} race-screen renders/s, JS ${outsideFrames.scriptMsPerSecond} ms/s all told, ${outsideFrames.frameJsMsPerSecond} ms/s in the frames, ${outsideFrames.callsPerFrame} draw calls a frame, ${outsideFrames.socketPerSecond} socket messages/s (${outsideFrames.binaryPerSecond} binary)`)
  if (profile) {
    row.profile = profile
    console.log(`  profile over ${profile.seconds.toFixed(1)} s (ms a second, inclusive):`)
    for (const [name, ms] of profile.inclusive) console.log(`    ${String(ms).padStart(6)}  ${name}`)
    console.log('  busiest by self time (ms a second):')
    for (const [name, ms] of profile.self) console.log(`    ${String(ms).padStart(6)}  ${name}`)
    console.log('  by what started the task (ms a second):')
    for (const [name, ms] of profile.entries) console.log(`    ${String(ms).padStart(6)}  ${name}`)
    if (profile.callers.length > 0) console.log('  callers (ms a second of the callee self time):')
    for (const [name, ms] of profile.callers) console.log(`    ${String(ms).padStart(6)}  ${name}`)
  }
  if (trace || reactCounts) {
    row.trace = trace
    row.reactCounts = reactCounts
    printTrace(trace, reactCounts)
    if (trace?.layers) console.log(`  composited layers: ${trace.layers.all} (${trace.layers.drawing} drawing content)`)
  }
  const qs = (one, unit = 'ms') => `n ${one.n} p50 ${one.p50} p95 ${one.p95} p99 ${one.p99} max ${one.max} ${unit}`
  console.log(`  key to step: ${qs(keys.toStep)}; to drawn: ${qs(keys.toDrawn)}; waited a frame or more: ${keys.waited}`)
  if (net) {
    console.log(`  others: ${net.arrivals} frames in; spacing ${qs(net.spacing)}; late ${qs(net.late)}`)
    console.log(`  others drawn: carried on ${net.aheadShare} %, standing ${net.staleShare} %; behind ${qs(net.lag)}; buffer ${qs(net.buffer)}`)
    console.log(`  others' jumps > 0.25 m: ${net.jumpsPerKartMinute} a kart a minute; ${qs(net.jumps, 'm')}`)
    if (net.jumpCauses?.length) console.log(`  others' jumps by cause [cause, n, max m]: ${JSON.stringify(net.jumpCauses)}`)
    console.log(`  the drawn path's own jumps > 0.25 m: ${net.drawnJumpsPerKartMinute} a kart a minute; by cause [cause, n, max m]: ${JSON.stringify(net.drawnJumps)}`)
    if (asGuest) console.log(`  GO on the guest's screen less the host's: ${net.goSkewMs ?? '-'} ms`)
  }
  console.log(`  load to GO ${row.loadToGo} s (warming ${row.warmMs ?? '-'} ms); GO ±2 s: longest ${row.nearGo.max} ms, ${row.nearGo.over33} over 33; after GO the GPU took on ${row.afterGo ? `${row.afterGo.programs} programs, ${row.afterGo.geometries} geometries, ${row.afterGo.textures} textures` : '-'}`)
  console.log(`  collections in the race: ${row.gcs ?? '-'} (${row.gcsLong ?? '-'} in a long frame); GO's frame: ${row.goFrame ? `${row.goFrame.gap} ms (its JS ${row.goFrame.work} ms; ${row.goFrame.marks.join(', ')})` : '-'}`)
  if (heap) {
    row.heap = heap
    console.log(`  allocated ${heap.kBPerSecond} kB a second over ${heap.seconds.toFixed(1)} s; by function (kB/s):`)
    for (const [name, kB] of heap.self) console.log(`    ${String(kB).padStart(6)}  ${name}`)
    console.log('  by stack (kB/s):')
    for (const [name, kB] of heap.stacks) console.log(`    ${String(kB).padStart(6)}  ${name}`)
  }
  if (momentProfile) {
    const started = got.started
    const go = got.firsts.find((first) => first.marks.includes('go'))
    const windows = [
      go && ['GO and the half second after it', started + go.from, started + go.from + 500],
    ].filter(Boolean)
    // The longest frames of GO's half second, each on its own
    if (go) {
      const near = got.long
        .filter((frame) => frame.from >= go.from && frame.from < go.from + 500)
        .sort((a, b) => b.gap - a.gap)
        .slice(0, 2)
      for (const frame of near) {
        windows.push([`a long frame ${Math.round(frame.from - go.from)} ms after GO (${(frame.marks.join(',') || '-')})`, started + frame.from, started + frame.from + frame.gap])
      }
    }
    console.log(`  profile from ${Math.round(pageAtStart - started)} ms (the loop's clock); load gaps over 100 ms: ${JSON.stringify(row.loadGaps)}`)
    if (go) {
      const after = got.long.filter((frame) => frame.from >= go.from && frame.from < go.from + 500)
      console.log(`  GO's half second: the GO frame ${Math.round(go.gap)} ms, long frames after it ${after.map((frame) => `${Math.round(frame.gap)} ms (JS ${Math.round(frame.work)}; ${frame.marks.join(',') || '-'})`).join(', ') || 'none'}`)
    }
    const cuts = windows.map(([name, from, to]) => [name, Math.round(to - from), profileWindow(momentProfile, pageAtStart, from, to)])
    if (loadProfile) {
      for (const one of busyStretches(loadProfile, 2)) cuts.push([`the page's load, busy from ${one.at} ms`, one.ms, one])
    }
    for (const one of busyStretches(momentProfile, 3)) cuts.push([`the race's setup, busy from ${one.at} ms of the profile`, one.ms, one])
    for (const [name, length, cut] of cuts) {
      console.log(`  ${name} (${length} ms), self ms:`)
      for (const [fn, ms] of cut.self) console.log(`    ${String(ms).padStart(6)}  ${fn}`)
      console.log('  inclusive ms:')
      for (const [fn, ms] of cut.inclusive) console.log(`    ${String(ms).padStart(6)}  ${fn}`)
    }
  }
  console.log(`  first times (frames, longest ms, programs): ${Object.entries(row.firsts).map(([name, one]) => `${name} ${one.count}/${one.max}/${one.programs}`).join('  ')}`)
  // §45: each moment's first frame; `--moments-all` lists the quiet ones too
  for (const one of row.moments ?? []) {
    if (one.longest <= 20 && one.over33 === 0 && !args.includes('--moments-all')) continue
    console.log(`  moment @${one.race}s ${one.marks.join(',')}: its frame ${one.gap} ms; the second from it: longest ${one.longest} ms, ${one.over33} over 33 ms${one.programs ? `, ${one.programs} programs` : ''}`)
  }
  for (const one of bursts) {
    console.log(`  burst @${one.race}s: ${one.lost} frames over 33 ms in ${one.seconds} s; GPU p50 ${one.gpuMs ?? '-'} ms (the race's ${gpu?.p50 ?? '-'}); over the screen: ${one.over.join(', ') || 'nothing'}`)
  }
  for (const [at, name] of linked) console.log(`  shader program linked @${at}s: ${name}`)
  console.log(`  shed (shed.ts): ends at level ${row.shedAtEnd}; changes ${row.sheds.map((one) => `${one.level}@${one.race}s (${one.frameMs} ms)`).join(' ') || 'none'}`)
  console.log(line('opening', row.opening))
  console.log(line('racing', row.racing))
  console.log(`  racing ${even(row.racing)}; settled (from ${(settledFrom / 1000).toFixed(0)} s, rate ${frameRate}) n ${row.settled.frames} p50 ${row.settled.p50} p95 ${row.settled.p95} max ${row.settled.max} >50 ${row.settled.over50}, ${even(row.settled)}`)
  row.segments.forEach((one, i) => console.log(line(`${i * segmentSeconds}-${(i + 1) * segmentSeconds}s`, one)))
  for (const one of got.samples) {
    console.log(
      `  holds @${one.race.toFixed(0).padStart(3)}s  heap ${one.heap.toFixed(1)} MB  geo ${one.geometries}  tex ${one.textures}  prog ${one.programs}  objects ${one.objects}  dom ${one.elements}`,
    )
  }
  for (const cause of row.causes) {
    console.log(`  cause ${String(cause.count).padStart(4)} x  +${cause.excessMs} ms  ${cause.cause}   e.g. ${cause.examples.join(' | ')}`)
  }
  // 2026-12-23 (§59, `--guest --to-end`): how the room counted the race, on the result it shows after
  // the podium: each racer's note ("Finished in", or "Did not finish (n laps)": a racer the room dropped
  // out, or whose laps it missed, reads so), against the guest's own count of the line's crossings
  if (asGuest && host && args.includes('--to-end')) {
    const own = await page.evaluate(() => window.__kartRace?.crossings ?? null).catch(() => null)
    let notes = null
    for (let i = 0; i < 40 && notes === null; i++) {
      const text = await page.evaluate(() => document.body.innerText).catch(() => '')
      const lines = text.split('\n').map((one) => one.trim()).filter(Boolean)
      if (lines.some((one) => /^(Finished in|Did not finish)/.test(one))) {
        // Each note with the line before it (the racer's name)
        notes = lines.flatMap((one, at) => (/^(Finished in|Did not finish)/.test(one) ? [`${lines[at - 1]}: ${one}`] : []))
      } else await page.waitForTimeout(3000)
    }
    rows.push({ scene: 'guest-end', notes, crossings: own })
    console.log(`  the room's result: ${JSON.stringify(notes)}; the guest's own line crossings at the race's end ${own} (laps done ${own === null ? '-' : Math.max(0, own - 1)} of ${lapsOption})`)
  }
  await context.close()
  await hostContext?.close()
  hostContext = null
}

function print(row) {
  const parts = [
    `${row.quality.padEnd(6)} ${String(row.fps).padStart(4)} fps  ${String(row.label ?? row.track ?? row.scene).padEnd(10)} ${row.screen.padEnd(10)}`,
    row.calls !== undefined && `calls ${row.calls}`,
    row.triangles !== undefined && `tris ${(row.triangles / 1000).toFixed(0)}k`,
    row.geometries !== undefined && `geo ${row.geometries}`,
    row.textures !== undefined && `tex ${row.textures}`,
    row.programs !== undefined && `prog ${row.programs}`,
    row.pixelRatio !== undefined && `pr ${row.pixelRatio}`,
    row.jsMs !== null && row.jsMs !== undefined && `js ${row.jsMs} ms`,
    row.gpuMB !== undefined && `gpu ${row.gpuMB} MB`,
    row.heapMB !== null && row.heapMB !== undefined && `heap ${row.heapMB} MB`,
    row.callsPerSecond !== undefined && `${row.callsPerSecond} calls/s`,
    row.jsShare !== undefined && `js ${Math.round(row.jsShare * 100)}% of the time`,
  ].filter(Boolean)
  console.log(parts.join('  '))
}

async function measureRace(screenName, track, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  await startBotRace(page, { track, laps: 3 })
  if (warmup > 0) await page.waitForTimeout(warmup * 1000)
  const totals = () => page.evaluate(() => ({ ...window.__kartSpike.totals }))
  const from = await totals()
  const started = Date.now()
  await page.waitForTimeout(seconds * 1000)
  const to = await totals()
  const drawn = to.frames - from.frames
  const fps = drawn / ((Date.now() - started) / 1000)
  // Averaged over the frames counted, where the build keeps totals (2026-11-20)
  const mean = (key) => (to[key] === undefined ? undefined : (to[key] - from[key]) / drawn)
  const stats = await page.evaluate(() => ({
    render: window.__kartSpike.render ?? null,
    jsMs: window.__kartSpike.jsMs ?? null,
    heap: performance.memory ? performance.memory.usedJSHeapSize / 1e6 : null,
    gpu: window.__webgl().bytes,
  }))
  const r = stats.render && { ...stats.render, calls: Math.round(mean('calls') ?? stats.render.calls), triangles: mean('triangles') ?? stats.render.triangles }
  if (mean('jsMs') !== undefined) stats.jsMs = mean('jsMs')
  const row = {
    scene: 'race', screen: screen.label, track, quality, fps: Math.round(fps),
    calls: r?.calls, triangles: r?.triangles, geometries: r?.geometries, textures: r?.textures,
    programs: r?.programs, pixelRatio: r?.pixelRatio,
    jsMs: stats.jsMs === null ? null : Number(stats.jsMs.toFixed(2)),
    gpuMB: MB(stats.gpu),
    heapMB: stats.heap === null ? null : Number(stats.heap.toFixed(0)),
  }
  rows.push(row)
  print(row)
  if (pauseSeconds > 0) {
    // The pause menu (Esc): the race stands still behind its blur
    const running = await countFor(page, cdp, 2000)
    await page.keyboard.press('Escape')
    await page.getByTestId('kart-pause').waitFor()
    await page.waitForTimeout(500)
    const paused = await countFor(page, cdp, pauseSeconds * 1000)
    for (const [scene, counted] of [['running', running], ['paused', paused]]) {
      const one = { scene, screen: screen.label, track, quality, ...counted }
      rows.push(one)
      print({ ...one, label: `${track}:${scene}` })
    }
  }
  await context.close()
}

async function measurePodium(screenName, track, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  await startBotRace(page, { track, laps: 1 })
  await page.getByTestId('kart-podium').waitFor({ timeout: 240_000 })
  await page.waitForTimeout(800)
  const counted = await countFor(page, cdp, Math.min(seconds, 5) * 1000)
  const row = { scene: 'podium', screen: screen.label, track, quality, ...counted }
  rows.push(row)
  print({ ...row, label: 'podium' })
  await context.close()
}

async function measureLobby(screenName, quality) {
  const host = await newPage(screenName, quality)
  const response = await host.page.request.post(`${base}/api/rooms`, {
    data: { gameId: 'kart', options: { track: 'riverside', laps: 1, mode: 'items' } },
  })
  const { id } = await response.json()
  await host.page.goto(`${base}/r/${id}`)
  await host.page.getByRole('textbox', { name: 'Nickname' }).fill('Ann')
  await host.page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
  await host.page.getByTestId('kart-lobby').waitFor({ timeout: 60_000 })
  for (let count = 2; count <= 8; count++) {
    await host.page.getByTestId('kart-lobby-add-bot').click()
    await host.page.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
  }
  await host.page.waitForTimeout(3000)
  const counted = await countFor(host.page, host.cdp, seconds * 1000)
  const row = { scene: 'lobby', screen: host.screen.label, quality, ...counted }
  rows.push(row)
  print({ ...row, label: 'lobby' })
  await host.context.close()
}

async function soak(screenName, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  const sample = async (label) => {
    await cdp.send('HeapProfiler.collectGarbage')
    await page.waitForTimeout(500)
    await cdp.send('HeapProfiler.collectGarbage')
    const { metrics } = await cdp.send('Performance.getMetrics')
    const value = (name) => metrics.find((one) => one.name === name).value
    const gl = await page.evaluate(() => window.__webgl())
    const row = {
      scene: 'soak', screen: screen.label, quality, at: label, heapMB: MB(value('JSHeapUsedSize')),
      gpuMB: MB(gl.bytes), glObjects: gl.objects, nodes: value('Nodes'), listeners: value('JSEventListeners'),
    }
    rows.push(row)
    console.log(
      `soak ${String(label).padEnd(8)} heap ${row.heapMB} MB  gpu ${row.gpuMB} MB (${gl.objects} objects)  nodes ${row.nodes}  listeners ${row.listeners}`,
    )
  }
  await startBotRace(page, { track: tracks[0], laps: 1 })
  for (let race = 1; race <= races; race++) {
    await page.getByTestId('kart-podium').waitFor({ timeout: 300_000 })
    await page.getByTestId('kart-podium-skip').click()
    await page.getByTestId('kart-bots-results').waitFor({ timeout: 60_000 })
    await sample(`race ${race}`)
    if (race === races) break
    await page.getByTestId('kart-bots-again').click()
    await page.getByTestId('kart-race').waitFor({ timeout: 60_000 })
  }
  await context.close()
}

/**
 * §43, in the page before anything else: its clock (performance.now, Date.now, requestAnimationFrame's
 * stamps) as fast as `__warp` says, the gaps between frames kept by the wall's
 */
function warpClock() {
  const now = performance.now.bind(performance)
  const raf = window.requestAnimationFrame.bind(window)
  const epoch = Date.now() - now()
  let rate = 1
  let wall = now()
  let page = wall
  const warped = (at = now()) => page + (at - wall) * rate
  window.__warp = (next) => {
    const at = now()
    page = warped(at)
    wall = at
    rate = next
  }
  performance.now = () => warped()
  Date.now = () => Math.floor(epoch + warped())
  // (A frame's stamp may lie just before the last change of rate: never backwards)
  let last = 0
  window.requestAnimationFrame = (call) => raf((at) => call((last = Math.max(last, warped(at)))))
  window.__wall = now
  const gaps = (window.__wallGaps = [])
  let before = null
  const tick = (at) => {
    if (before !== null && at - before > 25) gaps.push([before, at - before])
    // §50: a long one marked, for the trace (`--trace-finish`) to find
    if (before !== null && at - before > 40) performance.mark('kart-gap', { detail: { gap: Math.round(at - before) } })
    before = at
    raf(tick)
  }
  raf(tick)
}

/** The race seconds `--fast` runs up to: before the finish on every track */
const FAST_TO = 30

/** §48: a mode on screen, measured part by part */
async function measureModes(screenName, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  await context.addInitScript(warpClock)
  await context.addInitScript(() => (window.__kartJank = true))
  // §56: when each podium was put on the page (by the page's clock), for the frames around it
  await context.addInitScript(() => {
    window.__podiumAt = []
    new MutationObserver(() => {
      const shown = document.querySelector('[data-testid="kart-podium"]') !== null
      if (shown && !window.__podiumOn) window.__podiumAt.push(performance.now())
      window.__podiumOn = shown
    }).observe(document, { childList: true, subtree: true })
  })
  // 2026-12-23 (§58): every AudioContext made (when, in which phase of the race) and the sounds started
  // on each (oscillators and buffers, by when), and the moment the race first read 'finished'
  await context.addInitScript(() => {
    // (By the wall's clock, as `__wallGaps` is: warpClock runs the page's faster)
    const W = () => (window.__wall ?? performance.now.bind(performance))()
    const Original = window.AudioContext
    if (typeof Original !== 'function') return
    window.__audioMade = []
    window.AudioContext = class extends Original {
      constructor(...rest) {
        const at = W()
        super(...rest)
        const made = { at, took: W() - at, phase: window.__kartSpike?.jank?.phase ?? null, started: [] }
        window.__audioMade.push(made)
        for (const name of ['createOscillator', 'createBufferSource']) {
          const create = this[name].bind(this)
          this[name] = () => {
            const source = create()
            const start = source.start.bind(source)
            source.start = (...when) => {
              made.started.push(W())
              return start(...when)
            }
            return source
          }
        }
      }
    }
    window.__phases = []
    const look = () => {
      const phase = window.__kartSpike?.jank?.phase ?? null
      if (phase !== window.__phases.at(-1)?.[1]) window.__phases.push([Math.round(W()), phase])
      if (window.__finishAt === undefined && phase === 'finished') window.__finishAt = W()
      requestAnimationFrame(look)
    }
    requestAnimationFrame(look)
  })
  const mode = option('mode', 'trial')
  /** §58: the contexts made, the sounds started on each around the finish, and the long frames after it */
  const audioAround = async (label) => {
    const got = await page.evaluate(() => {
      const finish = window.__finishAt ?? null
      const podium = window.__podiumAt.at(-1) ?? null
      const made = (window.__audioMade ?? []).map((one) => ({
        madeAt: finish === null ? Math.round(one.at) : Math.round(one.at - finish), took: Math.round(one.took), phase: one.phase,
        sounds: one.started.length,
        afterFinish: finish === null ? null : one.started.filter((at) => at >= finish && at < (podium ?? finish) + 3000).length,
      }))
      const frames = finish === null ? [] : window.__wallGaps.filter(([from, gap]) => from + gap > finish && from < finish + 1000 && gap > 34).map(([from, gap]) => [Math.round(from + gap - finish), Math.round(gap)])
      return { made, frames, phases: window.__phases, podiums: window.__podiumAt.map(Math.round) }
    })
    rows.push({ scene: 'modes', mode, part: `${label}: audio`, ...got })
    console.log(`${mode.padEnd(9)} ${label}: contexts (made ms from the finish, took, phase, sounds, of them from the finish to 3 s after the podium): ${JSON.stringify(got.made)}; frames over 34 ms in the second after the finish: ${JSON.stringify(got.frames)}; phases ${JSON.stringify(got.phases)}`)
  }
  /** §56: the frames over 33 ms from 1 s before the last podium came to 1.5 s after it, ms from it */
  const aroundPodium = async (label) => {
    const around = await page.evaluate(() => {
      const at = window.__podiumAt.at(-1)
      if (at === undefined) return null
      return window.__wallGaps.filter(([from, gap]) => from + gap > at - 1000 && from < at + 1500 && gap > 34).map(([from, gap]) => [Math.round(from + gap - at), Math.round(gap)])
    })
    if (!around) return
    rows.push({ scene: 'modes', mode, part: `${label}: around the podium`, frames: around })
    console.log(`${mode.padEnd(9)} ${label}: around the podium (ms from it, gap): ${JSON.stringify(around)}`)
  }
  // §50: each race's finish traced, from `--trace-finish` race seconds (38) to the podium and 2 s on
  const traceFrom = args.includes('--trace-finish') ? Number(option('trace-finish', '38')) || 38 : null
  let stopTrace = null
  const traceFinish = async () => {
    if (traceFrom === null) return
    await page.waitForFunction((at) => (window.__kartSpike?.jank?.race ?? 0) >= at || window.__kartSpike?.jank?.phase === 'finished', traceFrom, { timeout: 170_000, polling: 200 }).catch(() => {})
    stopTrace = await startTrace(cdp)
  }
  const endTrace = async (label) => {
    if (!stopTrace) return
    await page.waitForTimeout(2000)
    const events = await stopTrace()
    stopTrace = null
    const frames = takeApart(events, 40)
    rows.push({ scene: 'modes', mode, part: `${label}: traced`, frames })
    printApart(frames, label)
  }
  const track = tracks[0]
  const wall = () => page.evaluate(() => window.__wall())
  // 2026-12-22 (§50): what did not happen as it should (a loading screen that stayed, a button not
  // there, a part that ran out of time) marks the next part `incomplete`, said on its line
  let trouble = []
  const failed = (what) => (error) => {
    trouble.push(`${what}: ${String(error?.message ?? error).split('\n')[0]}`)
  }
  // 2026-12-23 (docs/KART-PERF.md §66): the loading screen waited for to come first (up to 3 s): right after
  // the button it is not there yet (the replay's comes some 330 ms later), and waiting only for it to be
  // gone let the part start behind it, its scene being built counted as the replay's first frames
  const loading = () =>
    page.getByTestId('kart-loading').waitFor({ state: 'attached', timeout: 3000 }).catch(() => {})
      .then(() => page.getByTestId('kart-loading').waitFor({ state: 'detached', timeout: 120_000 }))
      .catch(failed('loading'))
  /** A part that runs its full time by design */
  const FOR_ITS_TIME = null
  /**
   * Frames from now until `until` resolves (or `most` seconds; `until` FOR_ITS_TIME: those seconds, by
   * design): the page's gaps by the wall
   */
  // 2026-12-23 (§62): the main thread's script, style and layout time over each part (DevTools)
  const mainThread = async () => {
    const { metrics } = await cdp.send('Performance.getMetrics')
    return Object.fromEntries(metrics.map(({ name, value }) => [name, value]))
  }
  const part = async (label, until, most = 60) => {
    const busyFrom = await mainThread()
    const from = await wall()
    if (until === FOR_ITS_TIME) await page.waitForTimeout(most * 1000)
    else {
      const timedOut = Symbol('timed out')
      const ended = await Promise.race([until(), page.waitForTimeout(most * 1000).then(() => timedOut)]).catch((error) => {
        failed('until')(error)
        return null
      })
      if (ended === timedOut) trouble.push(`ran out of its ${most} s`)
    }
    const to = await wall()
    const busyTo = await mainThread()
    const busy = (name) => Math.round((busyTo[name] - busyFrom[name]) * 1000)
    const gaps = await page.evaluate(([a, b]) => {
      const inside = window.__wallGaps.filter(([at, gap]) => at + gap > a && at < b)
      return { long: inside.map(([, gap]) => gap), at: inside.filter(([, gap]) => gap > 50).map(([at, gap]) => [Math.round(at - a), Math.round(gap)]) }
    }, [from, to])
    for (const [at, gap] of gaps.at) console.log(`    a gap of ${gap} ms, ${(at / 1000).toFixed(2)} s in`)
    const long = gaps.long
    const row = {
      scene: 'modes', mode, part: label, screen: screen.label, quality, seconds: Number(((to - from) / 1000).toFixed(1)),
      over33: long.filter((gap) => gap > LONG_MS).length, over50: long.filter((gap) => gap > 50).length,
      longest: Math.round(Math.max(16.7, ...long)),
      scriptMs: busy('ScriptDuration'), styleMs: busy('RecalcStyleDuration'), layoutMs: busy('LayoutDuration'),
    }
    if (trouble.length > 0) {
      row.incomplete = true
      row.trouble = trouble
    }
    trouble = []
    if (row.over50 > 0) {
      const frames = await page.evaluate(() => (window.__kartSpike?.jank?.long ?? []).filter((frame) => frame.gap > 40).slice(-3))
      row.long = frames
      for (const frame of frames) console.log(`    ${Math.round(frame.gap)} ms at race ${frame.race.toFixed(1)} s, ${frame.phase}: work ${frame.work.toFixed(1)} draw ${frame.draw.toFixed(1)}, programs ${frame.programs}, heap -${frame.heapDrop} MB, ${frame.marks.join(' ')}`)
    }
    rows.push(row)
    console.log(`${mode.padEnd(9)} ${label.padEnd(26)} ${String(row.seconds).padStart(5)} s  over 33 ms ${row.over33}  over 50 ms ${row.over50}  longest ${row.longest} ms  script ${row.scriptMs} style ${row.styleMs} layout ${row.layoutMs} ms${row.incomplete ? `  INCOMPLETE (${row.trouble.join('; ')})` : ''}`)
  }
  /**
   * From the player's finish to the podium, or to the results where there is none (the cup's last race):
   * the early results button pressed if it is there (it is not when the race closed at the finish)
   */
  const toPodium = () =>
    Promise.race([
      page.getByTestId('kart-podium').waitFor({ timeout: 60_000 }),
      page.getByTestId('kart-bots-results').waitFor({ timeout: 60_000 }),
      page.getByTestId('kart-bots-show-results').click({ timeout: 8000 }).then(() => new Promise(() => {}), () => new Promise(() => {})),
    ])
  const racing = (past = 0) =>
    page.waitForFunction((after) => window.__kartSpike?.jank?.phase === 'racing' && window.__kartSpike.jank.race > after, past, { timeout: 120_000, polling: 100 })
  const finished = () => page.waitForFunction(() => window.__kartSpike?.jank?.phase === 'finished', undefined, { timeout: 170_000, polling: 100 })
  /** A race against the computer from the menu, run on a fast clock: for its replay */
  const quickRace = async () => {
    await page.goto(`${base}/kart?autopilot`)
    await page.getByTestId('kart-hud').waitFor({ timeout: 60_000 })
    if (await page.getByTestId('kart-menu').isVisible()) await page.getByTestId('kart-menu').click()
    await page.getByTestId('kart-bots-open').click()
    const setup = page.getByTestId('kart-bots-setup')
    await setup.getByTestId('kart-bots-track').selectOption(track)
    await setup.getByTestId('kart-bots-count').selectOption(bots)
    await setup.getByTestId('kart-bots-mode').selectOption('items')
    await setup.getByTestId('kart-bots-laps').selectOption('1')
    await page.evaluate(() => (window.__kartSpikeBefore = window.__kartSpike ?? null))
    await setup.getByTestId('kart-bots-start').click()
    await page.waitForFunction(() => window.__kartSpike && window.__kartSpike !== window.__kartSpikeBefore && window.__kartSpike.jank?.phase === 'racing', undefined, { timeout: 120_000, polling: 100 })
    await page.evaluate(() => window.__warp(8))
    // §66: a quick race whose player never finished (the autopilot stuck) says where it was
    await finished().catch(async (error) => {
      const where = await page.evaluate(() => JSON.stringify({ phase: window.__kartSpike?.jank?.phase, race: window.__kartSpike?.jank?.race, debug: window.__kartSpike?.debug ?? null })).catch(() => '?')
      console.log(`replay    the quick race did not finish: ${where.slice(0, 600)}`)
      throw error
    })
    await page.evaluate(() => window.__warp(1))
    const early = page.getByTestId('kart-bots-show-results')
    await early.click({ timeout: 8000 }).catch(() => {})
    await page.getByTestId('kart-podium-skip').click({ timeout: 30_000 }).catch(() => {})
    await page.getByTestId('kart-bots-results').waitFor({ timeout: 60_000 })
  }
  if (mode === 'trial') {
    // A first run, fast, for a best run and its ghost
    await page.goto(`${base}/kart?track=${track}&autopilot`)
    await racing()
    await page.evaluate(() => window.__warp(8))
    await finished()
    await page.evaluate(() => window.__warp(1))
    await page.waitForTimeout(1500)
    const kept = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('bestRun')).map((key) => `${key} ${localStorage.getItem(key)}`).join('; '))
    console.log(`  best run kept: ${kept}`)
    await page.reload()
    await racing()
    console.log(`  ghost drawn: ${await page.evaluate(() => window.__kartSpike?.render?.calls ?? null)} calls; picker ${await page.getByTestId('kart-ghost').count()}`)
    // (Its first 70 s: the trial runs three laps)
    await part('race with the ghost', FOR_ITS_TIME, 70)
  } else if (mode === 'school' || mode === 'challenge') {
    await page.goto(`${base}/kart?${mode}&autopilot`)
    await page.locator(`[data-testid^="kart-${mode}-start-"]`).first().click()
    await loading()
    await part(mode === 'school' ? 'first lesson' : 'first challenge', () => page.getByTestId(`kart-${mode}-result`).waitFor({ timeout: 120_000 }), 100)
  } else if (mode === 'watch') {
    hostContext = await browser.newContext({ viewport: { width: 640, height: 360 }, locale: 'en-US' })
    await hostContext.addInitScript(() => localStorage.setItem('tku-arcade.kart.quality', 'low'))
    const host = await hostContext.newPage()
    const response = await host.request.post(`${base}/api/rooms`, { data: { gameId: 'kart', options: { track, laps: 2, mode: 'items' } } })
    const { id } = await response.json()
    await host.goto(`${base}/r/${id}?autopilot`)
    await host.getByRole('textbox', { name: 'Nickname' }).fill('Ann')
    await host.getByRole('textbox', { name: 'Nickname' }).press('Enter')
    await host.getByTestId('kart-lobby').waitFor({ timeout: 60_000 })
    for (let count = 2; count <= Number(bots) + 1; count++) {
      await host.getByTestId('kart-lobby-add-bot').click()
      await host.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
    }
    await host.getByRole('button', { name: 'Start game' }).click()
    await host.getByTestId('kart-race').waitFor({ timeout: 60_000 })
    // (The emotes that came on the page, counted)
    await page.addInitScript(() => {
      window.__bubbles = 0
      new MutationObserver((changes) => {
        for (const change of changes) {
          for (const node of change.addedNodes) if (node instanceof HTMLElement && node.dataset.testid === 'emote-bubble') window.__bubbles++
        }
      }).observe(document, { childList: true, subtree: true })
    })
    await page.goto(`${base}/r/${id}`)
    await page.getByRole('textbox', { name: 'Nickname' }).fill('Cara')
    await page.getByRole('textbox', { name: 'Nickname' }).press('Enter')
    await page.getByTestId('kart-spectate').waitFor({ timeout: 60_000 })
    await loading()
    await page.waitForTimeout(1000)
    // 2026-12-23 (§62): `--emotes` the racing host sends an emote every 2.6 s (the room's pace) while
    // the page watches: it floats by the host's name tag, followed every frame
    let emoting = emotes
    const emoteLoop = (async () => {
      for (let round = 0; emoting; round++) {
        // (Dispatched: the host's page is behind the measured one, its frames held back, and a click
        // waits for a frame to see the button stand still)
        await host.getByTestId('emote-toggle').dispatchEvent('click').catch(() => {})
        await host.locator('#room-reactions button').nth(round % 4).dispatchEvent('click').catch(() => {})
        await host.waitForTimeout(2600)
      }
    })()
    await part(emotes ? 'watching live, emotes' : 'watching live', FOR_ITS_TIME, 25)
    await page.getByTestId('kart-broadcast-toggle').click({ timeout: 10_000 }).catch(failed('the broadcast toggle'))
    await part(emotes ? 'watching, broadcast, emotes' : 'watching, the broadcast', FOR_ITS_TIME, 25)
    emoting = false
    await emoteLoop
    if (emotes) console.log(`watch     emotes on the page: ${await page.evaluate(() => window.__bubbles)}`)
  } else if (mode === 'replay') {
    await quickRace()
    // 2026-12-23 (docs/KART-PERF.md §66): `--trace-replay` traces from the replay's button to 2 s into it
    if (args.includes('--trace-replay')) stopTrace = await startTrace(cdp)
    await page.evaluate(() => {
      window.__replayOpenAt = window.__wall()
      // When the loading screen came and went, ms from the button
      window.__loadingSeen = []
      let was = !!document.querySelector('[data-testid="kart-loading"]')
      new MutationObserver(() => {
        const is = !!document.querySelector('[data-testid="kart-loading"]')
        if (is !== was) window.__loadingSeen.push([is ? 'in' : 'out', Math.round(window.__wall() - window.__replayOpenAt)])
        was = is
      }).observe(document.body, { childList: true, subtree: true })
    })
    await page.getByTestId('kart-replay-open').click()
    await loading()
    await page.waitForTimeout(500)
    const tracedReplay = endTrace('replay start')
    await part('replay', FOR_ITS_TIME, 30)
    await tracedReplay
    const opening = await page.evaluate(() => ({
      loading: window.__loadingSeen,
      frames: window.__wallGaps.filter(([at, gap]) => at + gap > window.__replayOpenAt && at < window.__replayOpenAt + 6000 && gap > 34).map(([at, gap]) => [Math.round(at + gap - window.__replayOpenAt), Math.round(gap)]),
    }))
    rows.push({ scene: 'modes', mode, part: 'replay: its opening', ...opening })
    console.log(`replay    its opening (ms from the button): loading screen ${JSON.stringify(opening.loading)}; frames over 34 ms (ended at, gap) ${JSON.stringify(opening.frames)}`)
    await page.getByTestId('kart-watch-close').click().catch(() => page.keyboard.press('Escape'))
    await page.getByTestId('kart-bots-results').waitFor({ timeout: 30_000 })
    await page.getByTestId('kart-highlights-results').click()
    await loading()
    await part('highlights', () => page.getByTestId('kart-highlights-done').waitFor({ timeout: 120_000 }), 60)
  } else if (mode === 'single') {
    // §50: one race against the computer from the menu, at its own speed: its finish and what follows
    await page.goto(`${base}/kart?autopilot`)
    await page.getByTestId('kart-hud').waitFor({ timeout: 60_000 })
    if (await page.getByTestId('kart-menu').isVisible()) await page.getByTestId('kart-menu').click()
    await page.getByTestId('kart-bots-open').click()
    const setup = page.getByTestId('kart-bots-setup')
    await setup.getByTestId('kart-bots-track').selectOption(track)
    await setup.getByTestId('kart-bots-count').selectOption(bots)
    await setup.getByTestId('kart-bots-mode').selectOption('items')
    await setup.getByTestId('kart-bots-laps').selectOption('1')
    await page.evaluate(() => (window.__kartSpikeBefore = window.__kartSpike ?? null))
    await setup.getByTestId('kart-bots-start').click()
    await page.waitForFunction(() => window.__kartSpike && window.__kartSpike !== window.__kartSpikeBefore && window.__kartSpike.jank?.phase === 'racing', undefined, { timeout: 120_000, polling: 100 })
    const tracing = traceFinish()
    await part('race', () => Promise.race([finished(), page.getByTestId('kart-bots-show-results').waitFor({ timeout: 170_000 }), page.getByTestId('kart-podium').waitFor({ timeout: 170_000 })]), 150)
    const traced = tracing.then(() => page.getByTestId('kart-podium').waitFor({ timeout: 15_000 }).catch(() => {})).then(() => endTrace('race'))
    await part('finish to podium or results', toPodium, 60)
    await traced
    await part('podium', () => page.getByTestId('kart-bots-results').waitFor({ timeout: 20_000 }), 15)
    await aroundPodium('race')
    await audioAround('race')
  } else if (mode === 'cup') {
    await page.goto(`${base}/kart?autopilot`)
    await page.getByTestId('kart-hud').waitFor({ timeout: 60_000 })
    if (await page.getByTestId('kart-menu').isVisible()) await page.getByTestId('kart-menu').click()
    await page.getByTestId('kart-bots-open').click()
    await page.getByTestId('kart-cup-open').click()
    const setup = page.getByTestId('kart-cup-setup')
    await setup.getByTestId('kart-cup-cup').selectOption(option('cup', 'ebb'))
    await setup.getByTestId('kart-cup-count').selectOption(bots)
    await setup.getByTestId('kart-cup-laps').selectOption('1')
    await setup.getByTestId('kart-cup-start').click()
    for (let race = 1; ; race++) {
      await page.getByTestId('kart-cup-ready').waitFor({ timeout: 60_000 })
      await page.evaluate(() => (window.__kartSpikeBefore = window.__kartSpike ?? null))
      await page.getByTestId('kart-cup-start-race').click()
      await page.waitForFunction(() => window.__kartSpike && window.__kartSpike !== window.__kartSpikeBefore && window.__kartSpike.jank?.phase === 'racing', undefined, { timeout: 120_000, polling: 100 })
      // (Over at the player's finish: its button for the results, or the podium if the others are in)
      const tracing = traceFinish()
      await part(`race ${race}`, () => Promise.race([finished(), page.getByTestId('kart-bots-show-results').waitFor({ timeout: 170_000 }), page.getByTestId('kart-podium').waitFor({ timeout: 170_000 })]), 150)
      // (The trace ends 6 s after the finish, the podium or not)
      const traced = tracing.then(() => page.getByTestId('kart-podium').waitFor({ timeout: 15_000 }).catch(() => {})).then(() => endTrace(`race ${race}`))
      await part(`race ${race}: finish to podium`, toPodium, 60)
      await traced
      await part(`race ${race}: podium`, () => page.getByTestId('kart-podium').waitFor({ state: 'detached', timeout: 20_000 }), 15)
      await aroundPodium(`race ${race}`)
      await page.getByTestId('kart-bots-results').waitFor({ timeout: 30_000 })
      await page.getByTestId('kart-cup-next').click()
      const last = await page.getByTestId('kart-podium').waitFor({ timeout: 3000 }).then(() => true, () => false)
      if (last) {
        // (The cup's podium runs its full seven seconds)
        await part('the cup\'s podium', () => page.getByTestId('kart-cup-podium').waitFor({ timeout: 20_000 }), 15)
        await page.waitForTimeout(500)
        await part('the cup\'s card', FOR_ITS_TIME, 5)
        break
      }
    }
  }
  await context.close()
  await hostContext?.close()
  hostContext = null
}

/**
 * §52: in the page, each frame's interval while a race is on (by the minute since `__longFrom`): how
 * many, how many over LONG_MS (33, written out: this runs in the page) and a histogram by the ms
 */
function longCounter() {
  const minutes = (window.__longMinutes = [])
  let before = null
  const tick = (at) => {
    // (§57: not while the measuring forces a collection, `__holding`)
    if (before !== null && window.__longFrom != null && !window.__holding && window.__kartSpike?.jank?.phase === 'racing') {
      const gap = at - before
      const minute = Math.floor((at - window.__longFrom) / 60_000)
      const row = (minutes[minute] ??= { frames: 0, ms: 0, over33: 0, over50: 0, hist: new Array(201).fill(0) })
      row.frames++
      row.ms += gap
      if (gap > 33) row.over33++
      if (gap > 50) row.over50++
      row.hist[Math.min(200, Math.round(gap))]++
    }
    before = at
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

/**
 * 2026-12-22 (docs/KART-PERF.md §52): a long sitting. Races against the computer on one page, one after
 * another ("race again"), for `--minutes` (30); `--race-laps` (3) each. Every 10 s the pixel ratio and
 * the shed level; every 5 minutes the frames while racing (over 33 ms a minute, p99), the JS heap, the
 * DOM's nodes, what WebGL holds and the GPU's time a frame. The wall-clock times are printed so that
 * the machine's own counters (typeperf, alongside) can be matched to each five minutes
 */
async function measureLong(screenName, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  await context.addInitScript(() => (window.__kartJank = true))
  await context.addInitScript(longCounter)
  const minutes = Number(option('minutes', '30'))
  const laps = option('race-laps', '3')
  const track = tracks[0]
  // §57: one start for all of it, the page's `__longFrom` (set below), on the wall clock
  let started = Date.now()
  const elapsed = () => (Date.now() - started) / 60_000
  await page.goto(`${base}/kart?autopilot`)
  await page.getByTestId('kart-hud').waitFor({ timeout: 60_000 })
  if (await page.getByTestId('kart-menu').isVisible()) await page.getByTestId('kart-menu').click()
  await page.getByTestId('kart-bots-open').click()
  const setup = page.getByTestId('kart-bots-setup')
  await setup.getByTestId('kart-bots-track').selectOption(track)
  await setup.getByTestId('kart-bots-count').selectOption(bots)
  await setup.getByTestId('kart-bots-mode').selectOption('items')
  await setup.getByTestId('kart-bots-laps').selectOption(laps)
  started = await page.evaluate(() => {
    window.__longFrom = performance.now()
    return performance.timeOrigin + window.__longFrom
  })
  const newRace = async (start) => {
    await page.evaluate(() => (window.__kartSpikeBefore = window.__kartSpike ?? null))
    await start()
    await page.waitForFunction(() => window.__kartSpike && window.__kartSpike !== window.__kartSpikeBefore && window.__kartSpike.jank?.phase === 'racing', undefined, { timeout: 180_000, polling: 200 })
  }
  // Every 10 s: the pixel ratio and the shed level, and what the GPU took a frame since the last time
  const trail = []
  const gpu = []
  let sampling = true
  const sampler = (async () => {
    while (sampling) {
      const now = await page.evaluate(() => {
        const render = window.__kartSpike?.render
        // §57: racing frames only (the results and the podium draw far less)
        const times = (window.__gpuTimes ?? []).splice(0).filter(([, , phase]) => phase === 'racing').map(([, ms]) => ms)
        return { ratio: render?.pixelRatio ?? null, shed: render?.shed ?? null, phase: window.__kartSpike?.jank?.phase ?? null, times }
      }).catch(() => null)
      if (now) {
        trail.push([Number(elapsed().toFixed(2)), now.ratio, now.shed, now.phase])
        for (const ms of now.times) gpu.push([elapsed(), ms])
      }
      await page.waitForTimeout(10_000)
    }
  })()
  // Every 5 minutes: what the page holds
  const holds = []
  const hold = async () => {
    // §57: what is still held, not what waits for the collector (the frames meanwhile not counted)
    await page.evaluate(() => (window.__holding = true)).catch(() => {})
    for (let i = 0; i < 2; i++) {
      await cdp.send('HeapProfiler.collectGarbage')
      await page.waitForTimeout(250)
    }
    await page.waitForTimeout(500)
    await page.evaluate(() => (window.__holding = false)).catch(() => {})
    const { metrics } = await cdp.send('Performance.getMetrics')
    const value = (name) => metrics.find((one) => one.name === name)?.value ?? 0
    const page_ = await page.evaluate(() => ({ gl: window.__webgl(), render: window.__kartSpike?.render ?? null })).catch(() => ({ gl: {}, render: null }))
    holds.push({
      at: Number(elapsed().toFixed(2)), wall: new Date().toISOString(), heapMB: MB(value('JSHeapUsedSize')), nodes: value('Nodes'),
      listeners: value('JSEventListeners'), glObjects: page_.gl.objects, glMB: MB(page_.gl.bytes ?? 0), contexts: page_.gl.contexts,
      programs: page_.render?.programs, textures: page_.render?.textures, geometries: page_.render?.geometries,
    })
    console.log(`  holds at ${holds.at(-1).at} min (${holds.at(-1).wall}): ${JSON.stringify(holds.at(-1))}`)
  }
  let nextHold = 0
  // (In a race, five seconds in, so that each holds the same: not on the results)
  const inRace = () => page.waitForFunction(() => window.__kartSpike?.jank?.phase === 'racing' && window.__kartSpike.jank.race > 5, undefined, { timeout: 180_000, polling: 500 })
  const holding = (async () => {
    while (sampling) {
      if (elapsed() >= nextHold) {
        await inRace().catch(() => {})
        await hold().catch(() => {})
        nextHold += 5
      }
      await page.waitForTimeout(5000)
    }
  })()
  let races = 0
  await newRace(() => setup.getByTestId('kart-bots-start').click())
  for (;;) {
    races++
    // (The finish, or what follows it if that went by between two looks)
    await Promise.race([
      page.waitForFunction(() => window.__kartSpike?.jank?.phase === 'finished', undefined, { timeout: 600_000, polling: 250 }),
      page.getByTestId('kart-podium').waitFor({ timeout: 600_000 }),
      page.getByTestId('kart-bots-results').waitFor({ timeout: 600_000 }),
    ])
    await Promise.race([
      page.getByTestId('kart-bots-results').waitFor({ timeout: 90_000 }),
      page.getByTestId('kart-bots-show-results').click({ timeout: 8000 }).then(() => new Promise(() => {}), () => new Promise(() => {})),
    ])
    console.log(`  race ${races} done at ${elapsed().toFixed(1)} min`)
    if (elapsed() >= minutes) break
    await newRace(() => page.getByTestId('kart-bots-again').click())
  }
  sampling = false
  await sampler
  await holding
  // (The frames counted up to here: the race below is only for the last holds)
  const counted = await page.evaluate(() => window.__longMinutes.map((row) => row ?? null))
  const end = elapsed()
  // §57: the last one too in a race, five seconds into one more (not on the results, while the race
  // just over is still being put away)
  await newRace(() => page.getByTestId('kart-bots-again').click())
  await inRace()
  await hold()
  // By five minutes: the frames while racing, the GPU, the pixel ratio and the shed level
  const windows = []
  for (let from = 0; from < Math.ceil(end); from += 5) {
    const rowsIn = counted.slice(from, from + 5).filter(Boolean)
    const frames = rowsIn.reduce((sum, row) => sum + row.frames, 0)
    const hist = new Array(201).fill(0)
    for (const row of rowsIn) row.hist.forEach((n, ms) => (hist[ms] += n))
    let seen = 0
    let p99 = null
    for (let ms = 0; ms <= 200 && frames > 0; ms++) {
      seen += hist[ms]
      if (seen >= frames * 0.99) {
        p99 = ms
        break
      }
    }
    // §57: the frames' own intervals summed (not 16.7 ms each)
    const racingMinutes = rowsIn.reduce((sum, row) => sum + row.ms, 0) / 60_000
    const gpuIn = gpu.filter(([at]) => at >= from && at < from + 5).map(([, ms]) => ms).sort((a, b) => a - b)
    const trailIn = trail.filter(([at, , , phase]) => at >= from && at < from + 5 && phase === 'racing')
    const ratios = trailIn.map(([, ratio]) => ratio).filter((ratio) => ratio != null)
    const sheds = trailIn.map(([, , shed]) => shed).filter((shed) => shed != null)
    const quantile = (list, q) => (list.length ? Math.round(list[Math.min(list.length - 1, Math.floor(list.length * q))] * 10) / 10 : null)
    const row = {
      scene: 'long', screen: screen.label, quality, from, to: from + 5, racingMinutes: Number(racingMinutes.toFixed(1)),
      over33PerMinute: racingMinutes > 0 ? Number((rowsIn.reduce((sum, row) => sum + row.over33, 0) / racingMinutes).toFixed(1)) : null,
      over50: rowsIn.reduce((sum, row) => sum + row.over50, 0), p99,
      ratio: ratios.length ? [Math.min(...ratios), Math.max(...ratios)] : null, shed: sheds.length ? [Math.min(...sheds), Math.max(...sheds)] : null,
      gpuP50: quantile(gpuIn, 0.5), gpuP95: quantile(gpuIn, 0.95),
      over33ByMinute: counted.slice(from, from + 5).map((one) => one?.over33 ?? null),
    }
    windows.push(row)
    rows.push(row)
    console.log(`long ${String(from).padStart(2)}-${String(from + 5).padEnd(2)} min: racing ${row.racingMinutes} min, over 33 ms ${row.over33PerMinute} a minute (over 50: ${row.over50}), p99 ${row.p99} ms, ratio ${JSON.stringify(row.ratio)}, shed ${JSON.stringify(row.shed)}, GPU ms p50 ${row.gpuP50} p95 ${row.gpuP95}; over 33 ms by minute ${JSON.stringify(row.over33ByMinute)}`)
  }
  rows.push({ scene: 'long', holds, trail, races })
  console.log(`  ${races} races in ${end.toFixed(1)} min; started ${new Date(started).toISOString()}`)
  console.log(`  pixel ratio / shed changes: ${trail.filter((one, i) => i === 0 || one[1] !== trail[i - 1][1] || one[2] !== trail[i - 1][2]).map(([at, ratio, shed]) => `${ratio}/${shed}@${at}`).join(' ')}`)
  await context.close()
}

/**
 * 2026-12-23 (docs/KART-PERF.md §72): runs in the guest's page of `--scene room-long`: its WebSockets
 * wrapped as `slowSocket` does, but switchable while the page stays open (`window.__net`: `rtt` ms
 * round trip, `jitter`, and `loss` the share of messages each way that come later by a TCP
 * retransmission, 200 to 300 ms, holding back the ones behind them; a WebSocket never loses one),
 * and `window.__pingMs()` the round trip of one `ping` to the room's `pong`, as the page sees them
 */
function switchableSocket() {
  const Native = window.WebSocket
  const net = (window.__net = { rtt: 0, jitter: 0, loss: 0, retransmitted: 0 })
  let pong = null
  const later = () => {
    let last = 0
    return (run) => {
      const now = performance.now()
      if (net.rtt === 0 && net.jitter === 0 && net.loss === 0 && last <= now) return run()
      let delay = net.rtt / 2 + Math.random() * net.jitter
      if (net.loss > 0 && Math.random() < net.loss) {
        delay += 200 + Math.random() * 100
        net.retransmitted++
      }
      const at = Math.max(last, now + delay)
      last = at
      setTimeout(run, at - now)
    }
  }
  class Switchable extends Native {
    constructor(...args) {
      super(...args)
      window.__roomSocket = this
      const out = later()
      const into = later()
      const send = this.send.bind(this)
      this.send = (data) => {
        if (this.readyState !== 1) return send(data)
        out(() => {
          if (this.readyState === 1) send(data)
        })
      }
      let handler = null
      super.onmessage = (event) =>
        into(() => {
          if (event.data === 'pong' && pong) pong()
          handler?.call(this, event)
        })
      Object.defineProperty(this, 'onmessage', {
        get: () => handler,
        set: (value) => {
          handler = value
        },
      })
    }
  }
  window.WebSocket = Switchable
  window.__pingMs = () =>
    new Promise((resolve) => {
      const socket = window.__roomSocket
      if (!socket || socket.readyState !== 1) return resolve(null)
      const from = performance.now()
      const timer = setTimeout(() => {
        pong = null
        resolve(null)
      }, 5000)
      pong = () => {
        pong = null
        clearTimeout(timer)
        resolve(Math.round(performance.now() - from))
      }
      socket.send('ping')
    })
}

/**
 * 2026-12-23 (docs/KART-PERF.md §72): a race room played for a long time. A host (640×360, low, as
 * §47's) and a guest (`--screens`, `--qualities`) in one room with computer karts, `--race-laps` (3)
 * races one after another by the host's "Rematch", for `--minutes` (20) and `--races` (8) at least.
 * From race `--lossy-from` (5) on, the guest's network is 100 ms round trip (CDP
 * Network.emulateNetworkConditions; checked by a ping: if the WebSocket did not slow down, the page's
 * own wrapper adds it instead) and 2 % of its messages each way retransmitted (`switchableSocket`).
 * Each race: both pages' frames over 33 and 50 ms while racing, the others' jumps by §61's causes,
 * the socket messages, and from "Rematch" to GO on each screen. Every 5 minutes, on both pages: the JS
 * heap after two collections, the DOM's nodes, what WebGL holds; and the local Worker's process
 * memory (workerd, where the room's Durable Object runs)
 */
async function measureRoomLong(screenName, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  await context.addInitScript(longCounter)
  await context.addInitScript(switchableSocket)
  const minutes = Number(option('minutes', '20'))
  const atLeast = Number(option('races', '8'))
  const lossyFrom = Number(option('lossy-from', '5'))
  const laps = option('race-laps', '3')
  const track = tracks[0]
  const diag = args.includes('--diag')
  const snapAt = option('snap', '').split(',').filter(Boolean).map(Number)
  hostContext = await browser.newContext({ viewport: { width: 640, height: 360 }, locale: 'en-US' })
  await hostContext.addInitScript(() => {
    localStorage.setItem('tku-arcade.kart.quality', 'low')
    localStorage.setItem('tku-arcade.language', 'en')
    window.__kartJank = true
  })
  await hostContext.addInitScript(countWebGL)
  await hostContext.addInitScript(countSockets)
  await hostContext.addInitScript(longCounter)
  const host = await hostContext.newPage()
  host.on('pageerror', (error) => console.log(`  host page error: ${error.message}`))
  const hostCdp = await hostContext.newCDPSession(host)
  await hostCdp.send('Performance.enable')
  const started = Date.now()
  const elapsed = () => (Date.now() - started) / 60_000
  const response = await host.request.post(`${base}/api/rooms`, {
    data: { gameId: 'kart', options: { track, laps: Number(laps), mode: 'items' } },
  })
  const { id } = await response.json()
  for (const [who, name] of [[host, 'Ann'], [page, 'Bob']]) {
    await who.goto(`${base}/r/${id}?autopilot`)
    await who.getByRole('textbox', { name: 'Nickname' }).fill(name)
    await who.getByRole('textbox', { name: 'Nickname' }).press('Enter')
    await who.getByTestId('kart-lobby').waitFor({ timeout: 60_000 })
  }
  for (let count = 3; count <= Number(bots) + 1; count++) {
    await host.getByTestId('kart-lobby-add-bot').click()
    await host.getByTestId('kart-lobby-count').filter({ hasText: `${count}/8` }).waitFor()
  }
  await page.getByTestId('kart-lobby-ready').click()
  await host.getByTestId('kart-lobby-waiting').filter({ hasText: 'Everyone is ready' }).waitFor()
  const pages = [['guest', page, cdp], ['host', host, hostCdp]]
  for (const [, who] of pages) await who.evaluate(() => (window.__longFrom = performance.now()))
  const markBefore = () => Promise.all(pages.map(([, who]) => who.evaluate(() => (window.__kartSpikeBefore = window.__kartSpike ?? null))))
  const goOn = (who) =>
    who.waitForFunction(() => window.__kartSpike && window.__kartSpike !== window.__kartSpikeBefore && window.__kartSpike.jank?.go != null, undefined, { timeout: 120_000, polling: 50 })
  /** From the click to GO on each screen, ms */
  const newRace = async (click) => {
    await markBefore()
    const from = Date.now()
    await click()
    await Promise.all(pages.map(([, who]) => goOn(who)))
    const [guestGo, hostGo] = [await goEpoch(page), await goEpoch(host)]
    return { guest: guestGo === null ? null : Math.round(guestGo - from), host: hostGo === null ? null : Math.round(hostGo - from) }
  }
  // Every 5 minutes, both pages, five seconds into a race
  const holds = []
  const workerdMB = () => {
    try {
      const out = execSync('powershell -NoProfile -c "Get-Process workerd -ErrorAction SilentlyContinue | ForEach-Object { [math]::Round($_.WorkingSet64/1MB,1) }"', { encoding: 'utf8' })
      return out.split(/\s+/).filter(Boolean).map(Number)
    } catch {
      return []
    }
  }
  const hold = async (n) => {
    const row = { at: Number(elapsed().toFixed(2)), wall: new Date().toISOString(), workerdMB: workerdMB() }
    for (const [name, who, session] of pages) {
      await who.evaluate(() => (window.__holding = true)).catch(() => {})
      for (let i = 0; i < 2; i++) {
        await session.send('HeapProfiler.collectGarbage')
        await who.waitForTimeout(250)
      }
      await who.waitForTimeout(500)
      await who.evaluate(() => (window.__holding = false)).catch(() => {})
      // (`--snap 2,7`: the guest's heap snapshot before those races' numbers, to a file beside `--json`)
      if (name === 'guest' && snapAt.includes(n) && jsonOut) {
        const file = jsonOut.replace(/\.json$/, '') + `-snap-${n}.heapsnapshot`
        writeFileSync(file, '')
        const chunk = ({ chunk }) => appendFileSync(file, chunk)
        session.on('HeapProfiler.addHeapSnapshotChunk', chunk)
        await session.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
        session.off('HeapProfiler.addHeapSnapshotChunk', chunk)
        console.log(`  heap snapshot of race ${n}: ${file}`)
      }
      const { metrics } = await session.send('Performance.getMetrics')
      const value = (key) => metrics.find((one) => one.name === key)?.value ?? 0
      const inPage = await who.evaluate(() => ({ gl: window.__webgl(), render: window.__kartSpike?.render ?? null })).catch(() => ({ gl: {}, render: null }))
      // (`--diag`: the listeners on the window and the document, by event)
      let on = undefined
      if (diag) {
        on = {}
        for (const target of ['window', 'document']) {
          const { result } = await session.send('Runtime.evaluate', { expression: target })
          const { listeners } = await session.send('DOMDebugger.getEventListeners', { objectId: result.objectId })
          on[target] = Object.fromEntries(Object.entries(listeners.reduce((by, one) => ((by[one.type] = (by[one.type] ?? 0) + 1), by), {})).sort())
        }
      }
      row[name] = {
        on,
        heapMB: MB(value('JSHeapUsedSize')), nodes: value('Nodes'), listeners: value('JSEventListeners'),
        glMB: MB(inPage.gl.bytes ?? 0), contexts: inPage.gl.contexts, programs: inPage.render?.programs,
        textures: inPage.render?.textures, geometries: inPage.render?.geometries,
      }
    }
    holds.push(row)
    console.log(`  holds at ${row.at} min (${row.wall}): ${JSON.stringify(row)}`)
  }
  const inRace = () => page.waitForFunction(() => window.__kartSpike?.jank?.phase === 'racing' && window.__kartSpike.jank.race > 5, undefined, { timeout: 180_000, polling: 500 })
  let nextHold = 0
  /** One finished race's numbers on a page, read before the next replaces them */
  const raceOf = (who) =>
    who.evaluate(() => {
      const net = window.__kartSpike?.jank?.net
      return {
        jumpCauses: net?.jumpCauses ?? [],
        drawnJumps: net?.drawnJumps ?? [],
        sockets: { ...window.__socketCount },
        minutes: window.__longMinutes.map((row) => (row ? { frames: row.frames, ms: row.ms, over33: row.over33, over50: row.over50 } : null)),
      }
    })
  const lastOf = { guest: null, host: null }
  const races = []
  let rematch = await newRace(() => host.getByRole('button', { name: 'Start game' }).click())
  for (let n = 1; ; n++) {
    const lossy = n >= lossyFrom
    let ping = null
    if (lossy && n === lossyFrom) {
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: -1, uploadThroughput: -1 })
      const pings = []
      for (let i = 0; i < 5; i++) pings.push(await page.evaluate(() => window.__pingMs()))
      // (CDP's latency on the WebSocket, or not: then the page's wrapper adds the round trip)
      const cdpSlows = pings.filter((ms) => ms !== null).sort((a, b) => a - b)[2] >= 80
      await page.evaluate((rtt) => Object.assign(window.__net, { rtt, loss: 0.02 }), cdpSlows ? 0 : 100)
      const after = []
      for (let i = 0; i < 5; i++) after.push(await page.evaluate(() => window.__pingMs()))
      ping = { cdpOnly: pings, cdpSlowsSocket: cdpSlows, withWrapper: after }
      console.log(`  network from race ${n}: ping with CDP latency alone ${JSON.stringify(pings)} ms; CDP slows the WebSocket: ${cdpSlows}; with the loss (and the wrapper's round trip if not) ${JSON.stringify(after)} ms`)
    }
    if (diag || elapsed() >= nextHold) {
      await inRace().catch(() => {})
      await hold(n).catch((error) => console.log(`  hold failed: ${error.message}`))
      nextHold += 5
    }
    await host.getByRole('button', { name: 'Rematch' }).waitFor({ timeout: 600_000 })
    await page.getByText('Race over').waitFor({ timeout: 60_000 }).catch(() => {})
    const one = { race: n, lossy, endAt: Number(elapsed().toFixed(2)), rematchToGoMs: rematch, ping }
    for (const [name, who] of pages) {
      const got = await raceOf(who)
      const before = lastOf[name]
      lastOf[name] = got
      const rowsIn = got.minutes.map((row, i) => (row ? { ...row, before: before?.minutes[i] ?? null } : null)).filter(Boolean)
      // (This race's frames: the minute buckets less what the races before had put in them)
      const sum = (key) => rowsIn.reduce((total, row) => total + row[key] - (row.before?.[key] ?? 0), 0)
      one[name] = {
        racingMin: Number((sum('ms') / 60_000).toFixed(2)), over33: sum('over33'), over50: sum('over50'),
        jumps: got.jumpCauses.length, jumpCauses: byCause(got.jumpCauses), drawnJumps: got.drawnJumps.length, drawnCauses: byCause(got.drawnJumps),
        messages: got.sockets.messages - (before?.sockets.messages ?? 0),
      }
    }
    one.retransmitted = await page.evaluate(() => window.__net.retransmitted)
    races.push(one)
    rows.push({ scene: 'room-long', screen: screen.label, quality, ...one })
    console.log(`  race ${n}${lossy ? ' (100 ms, 2 %)' : ''} over at ${one.endAt} min: ${JSON.stringify(one)}`)
    if (elapsed() >= minutes && n >= atLeast) break
    rematch = await newRace(() => host.getByRole('button', { name: 'Rematch' }).click())
  }
  // (The last holds too in a race, five seconds into one more, as §57's)
  const last = await newRace(() => host.getByRole('button', { name: 'Rematch' }).click())
  console.log(`  one more rematch to GO: ${JSON.stringify(last)} ms`)
  await inRace().catch(() => {})
  await hold().catch((error) => console.log(`  hold failed: ${error.message}`))
  rows.push({ scene: 'room-long', holds })
  console.log(`  ${races.length} races in ${elapsed().toFixed(1)} min; started ${new Date(started).toISOString()}`)
  await hostContext.close()
  await context.close()
}

/** §43: races in a row on one page, and the ways from one to the next */
async function measureChain(screenName, quality) {
  const { context, page, cdp, screen } = await newPage(screenName, quality)
  await context.addInitScript(warpClock)
  const fast = Number(option('fast', '8'))
  const steps = option('steps', 'again,again').split(',').filter(Boolean)
  const wall = () => page.evaluate(() => window.__wall())
  const held = async (label) => {
    for (let i = 0; i < 2; i++) {
      await cdp.send('HeapProfiler.collectGarbage')
      await page.waitForTimeout(250)
    }
    const { metrics } = await cdp.send('Performance.getMetrics')
    const value = (name) => metrics.find((one) => one.name === name).value
    const gl = await page.evaluate(() => window.__webgl())
    const row = {
      scene: 'chain', screen: screen.label, quality, at: label, heapMB: MB(value('JSHeapUsedSize')), gpuMB: MB(gl.bytes),
      contexts: gl.contexts, programs: gl.programs, textures: gl.textures, glObjects: gl.objects,
      nodes: value('Nodes'), listeners: value('JSEventListeners'),
    }
    rows.push(row)
    console.log(`  holds ${label.padEnd(18)} heap ${row.heapMB} MB  gpu ${row.gpuMB} MB  contexts ${row.contexts}  programs ${row.programs}  textures ${row.textures}  objects ${row.glObjects}  nodes ${row.nodes}  listeners ${row.listeners}`)
  }
  /** Runs `go`, waits for `until`, then says how long it took and the long frames from its start to `after` ms on */
  const way = async (label, go, until, after = 1500) => {
    const from = await wall()
    await go()
    await until()
    const there = await wall()
    await page.waitForTimeout(after)
    const to = await wall()
    const gaps = await page.evaluate(([a, b]) => window.__wallGaps.filter(([at, gap]) => at + gap > a && at < b), [from, to])
    const part = (list) => ({ longest: Math.round(Math.max(0, ...list.map(([, gap]) => gap))), over50: list.filter(([, gap]) => gap > 50).length })
    const row = {
      scene: 'chain', screen: screen.label, quality, way: label, ms: Math.round(there - from),
      before: part(gaps.filter(([at]) => at < there)), after: part(gaps.filter(([at]) => at >= there)),
      gaps: gaps.filter(([, gap]) => gap > 50).map(([at, gap]) => [Math.round(at - from), Math.round(gap)]),
    }
    rows.push(row)
    console.log(`${label.padEnd(28)} ${String(row.ms).padStart(5)} ms  longest ${row.before.longest} ms (${row.before.over50} over 50), then ${row.after.longest} ms (${row.after.over50})  ${JSON.stringify(row.gaps)}`)
  }
  // A race's loop is a new `__kartSpike`; on screen once its jank log says so
  const nextShown = async () => {
    await page.waitForFunction(() => window.__kartSpike && window.__kartSpike !== window.__chainBefore && window.__kartSpike.running && window.__kartSpike.jank?.shown != null, undefined, { timeout: 60_000, polling: 16 })
  }
  const remember = () => page.evaluate(() => {
    window.__chainBefore = window.__kartSpike ?? null
  })
  /** From the race on screen to its results */
  const raceOn = async (label) => {
    const raced = (seconds) =>
      page.waitForFunction((past) => window.__kartSpike.jank.phase === 'racing' && window.__kartSpike.jank.race > past, seconds, { timeout: 60_000, polling: 16 })
    await raced(1)
    const racing = await page.evaluate(() => window.__webgl())
    rows.push({ scene: 'chain', screen: screen.label, quality, racing: label, gpuMB: MB(racing.bytes), contexts: racing.contexts, programs: racing.programs, textures: racing.textures, glObjects: racing.objects })
    console.log(`  racing ${label.padEnd(17)} gpu ${MB(racing.bytes)} MB  contexts ${racing.contexts}  programs ${racing.programs}  textures ${racing.textures}  objects ${racing.objects}`)
    await page.evaluate((rate) => window.__warp(rate), fast)
    await raced(FAST_TO)
    await page.evaluate(() => window.__warp(1))
    await page.waitForFunction(() => window.__kartSpike.jank.phase === 'finished' || !window.__kartSpike.running, undefined, { timeout: 120_000, polling: 16 })
    const after = await page.evaluate(() => {
      const { now, atGo } = window.__kartSpike.jank
      return now.programs - atGo.programs
    })
    console.log(`  (${label}: ${after} programs built after GO)`)
    // (The finish's own show is in it; the others still racing are not waited for)
    const early = page.getByTestId('kart-bots-show-results')
    await way(
      `${label}: finish > podium`,
      async () => {
        if (await early.isVisible()) await early.click({ timeout: 2000 }).catch(() => {})
      },
      () => page.getByTestId('kart-podium').waitFor({ timeout: 60_000 }),
      3000,
    )
    await way(
      `${label}: podium > results`,
      () => page.getByTestId('kart-podium-skip').click(),
      () => page.getByTestId('kart-bots-results').waitFor(),
      800,
    )
    await held(`after ${label}`)
  }
  const toSetup = async () => {
    if (await page.getByTestId('kart-menu').isVisible()) await page.getByTestId('kart-menu').click()
    await page.getByTestId('kart-bots-open').click()
    await page.getByTestId('kart-bots-setup').waitFor()
  }
  const toMenu = async (label) => {
    await remember()
    await way(
      `${label}: results > menu`,
      () => page.getByTestId('kart-bots-results').getByRole('button', { name: 'Change the settings' }).click(),
      nextShown,
    )
    await toSetup()
  }
  const choose = async (track) => {
    const setup = page.getByTestId('kart-bots-setup')
    await setup.getByTestId('kart-bots-track').selectOption(track)
    await setup.getByTestId('kart-bots-count').selectOption(bots)
    await setup.getByTestId('kart-bots-difficulty').selectOption('hard')
    await setup.getByTestId('kart-bots-mode').selectOption('items')
    await setup.getByTestId('kart-bots-laps').selectOption('1')
    await remember()
    await way(`start > ${track} on screen`, () => setup.getByTestId('kart-bots-start').click(), nextShown)
  }
  let track = tracks[0]
  await page.goto(`${base}/kart?autopilot`)
  await page.getByTestId('kart-hud').waitFor({ timeout: 60_000 })
  await toSetup()
  await choose(track)
  await raceOn(`1 ${track}`)
  let nth = 1
  for (const step of steps) {
    nth++
    if (step === 'again') {
      await remember()
      await way('again > on screen', () => page.getByTestId('kart-bots-again').click(), nextShown)
      await raceOn(`${nth} ${track}`)
    } else if (step === 'cup') {
      await toMenu(`${nth - 1}`)
      await page.getByTestId('kart-cup-open').click()
      const setup = page.getByTestId('kart-cup-setup')
      await setup.getByTestId('kart-cup-count').selectOption(bots)
      await setup.getByTestId('kart-cup-laps').selectOption('1')
      await setup.getByTestId('kart-cup-start').click()
      for (let race = 1; race <= 2; race++) {
        await page.getByTestId('kart-cup-ready').waitFor()
        await page.waitForTimeout(2500)
        await remember()
        await way(`cup race ${race} > on screen`, () => page.getByTestId('kart-cup-start-race').click(), nextShown)
        await raceOn(`cup ${race}`)
        await way(`cup ${race}: results > card`, () => page.getByTestId('kart-cup-next').click(), () => page.getByTestId('kart-cup-ready').waitFor())
      }
    } else {
      if (step.startsWith('track:')) track = step.slice('track:'.length)
      await toMenu(`${nth - 1}`)
      await choose(track)
      await raceOn(`${nth} ${track}`)
    }
  }
  await context.close()
}

for (const screenName of screens) {
  for (const quality of qualities) {
    if (sceneName === 'lobby') await measureLobby(screenName, quality)
    else if (sceneName === 'small') await measureSmall(screenName, quality)
    else if (sceneName === 'soak') await soak(screenName, quality)
    else if (sceneName === 'chain') await measureChain(screenName, quality)
    else if (sceneName === 'long') await measureLong(screenName, quality)
    else if (sceneName === 'room-long') await measureRoomLong(screenName, quality)
    else if (sceneName === 'modes') await measureModes(screenName, quality)
    else {
      for (const track of tracks) {
        if (sceneName === 'podium') await measurePodium(screenName, track, quality)
        else if (sceneName === 'jank') await measureJank(screenName, track, quality)
        else if (sceneName === 'entry') await measureEntry(screenName, track, quality)
        else await measureRace(screenName, track, quality)
      }
    }
  }
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(rows, null, 2))
await browser.close()
