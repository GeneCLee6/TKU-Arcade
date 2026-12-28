// 2026-12-28 (docs/KART-PERF.md §73): a race's CPU profile (`kart-fps.mjs --profile 30 --profile-out
// a.cpuprofile`, a build with `--minify false`) by part: each sample goes to the first part below whose
// mark is anywhere in its stack, so the computer karts' physics counts as the computer karts', and
// three.js's matrices under the renderer as the render's. Prints ms a second by part, and the busiest
// functions by self time with their part.
//
//   node scripts/kart-profile-parts.mjs a.cpuprofile [b.cpuprofile ...]
//
// With several files the numbers are each file's, side by side.

import { readFileSync } from 'node:fs'

/** In order: the first that matches a frame of the stack wins */
const PARTS = [
  ['measuring', (f) => f.file === 'jank.js' || f.name === 'get memory'],
  ['computer karts (AI + their physics)', (f) => f.file === 'eachFrame.js' || f.file === 'routes.js' || f.file === 'roomBots.js'],
  ['three.js render', (f) => f.file === 'three.js' && (f.name === 'WebGLRenderer.render' || f.name === 'render')],
  ['sound', (f) => /^(kartAudio|musicPlayer|audio|unlock|engineSound|sfx)/.test(f.file)],
  ['HUD / React', (f) => f.name === 'performWorkUntilDeadline' || /^(hudStore|Hud|Minimap|useCloseCountdown|TeamHud)\.js$/.test(f.file)],
  ['remotes (other karts\' poses)', (f) => (f.file === 'RaceView.js' && f.name === 'others') || /^(remotes|localRoom|net)\.js$/.test(f.file)],
  ['items and hits (drawing)', (f) => f.file === 'Scene.js' && (f.name === 'items' || f.name === 'hits' || f.name === 'bits')],
  ['other karts (models, lights, effects)', (f) => f.file === 'Scene.js' && f.name === 'others'],
  ['particles / speed lines / own effects', (f) => /^(particles|effects|speedLines)\.js$/.test(f.file) || (f.file === 'Scene.js' && f.name === 'update')],
  ['own kart model and camera', (f) => f.file === 'kartModel.js' || (f.file === 'Scene.js' && (f.name === 'draw' || f.name === 'kart'))],
  ['physics (own kart)', (f) => /^(course|custom|race|timeTrial)\.js$/.test(f.file) || /^step/.test(f.name)],
  ['rest of the frame (spikeLoop)', (f) => f.file === 'spikeLoop.js' || f.file === 'Scene.js'],
]

function fileOf(url) {
  return (url.split('/').pop() ?? '').replace(/-[\w-]{8}\.js$/, '.js')
}

function parts(profile) {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]))
  const parent = new Map()
  for (const node of profile.nodes) for (const child of node.children ?? []) parent.set(child, node.id)
  const seconds = (profile.endTime - profile.startTime) / 1e6
  const partOf = new Map()
  const findPart = (id) => {
    if (partOf.has(id)) return partOf.get(id)
    const stack = []
    for (let at = id; at !== undefined; at = parent.get(at)) {
      const frame = nodes.get(at).callFrame
      stack.push({ name: frame.functionName, file: fileOf(frame.url) })
    }
    const leaf = stack[0].name
    let part = ['(idle)', '(program)', '(garbage collector)'].includes(leaf) ? leaf : 'other'
    if (part === 'other') {
      for (const [name, matches] of PARTS) {
        if (stack.some(matches)) {
          part = name
          break
        }
      }
    }
    partOf.set(id, part)
    return part
  }
  const byPart = new Map()
  const bySelf = new Map()
  for (let i = 0; i < profile.samples.length; i++) {
    const ms = (profile.timeDeltas[i + 1] ?? 0) / 1000
    const id = profile.samples[i]
    const part = findPart(id)
    byPart.set(part, (byPart.get(part) ?? 0) + ms)
    const frame = nodes.get(id).callFrame
    const key = `${frame.functionName || '(anonymous)'} ${fileOf(frame.url)}`.trim()
    const one = bySelf.get(key) ?? { ms: 0, parts: new Map() }
    one.ms += ms
    one.parts.set(part, (one.parts.get(part) ?? 0) + ms)
    bySelf.set(key, one)
  }
  return { seconds, byPart, bySelf }
}

const files = process.argv.slice(2)
const all = files.map((file) => parts(JSON.parse(readFileSync(file, 'utf8'))))
const perSecond = (ms, seconds) => (ms / seconds).toFixed(1).padStart(6)
const names = [...new Set(all.flatMap((one) => [...one.byPart.keys()]))]
const total = (one) => [...one.byPart].filter(([name]) => name !== '(idle)').reduce((sum, [, ms]) => sum + ms, 0)
names.sort((a, b) => (all[0].byPart.get(b) ?? 0) - (all[0].byPart.get(a) ?? 0))
console.log(`ms a second by part (${files.length} profile${files.length > 1 ? 's' : ''}, ${all.map((one) => one.seconds.toFixed(1)).join(' / ')} s)`)
for (const name of names) {
  if (name === '(idle)') continue
  console.log(`  ${all.map((one) => perSecond(one.byPart.get(name) ?? 0, one.seconds)).join(' ')}  ${name}`)
}
console.log(`  ${all.map((one) => perSecond(total(one), one.seconds)).join(' ')}  all but idle`)
console.log('busiest by self time (ms a second; the part most of it went to)')
const selfNames = [...all[0].bySelf.keys()].filter((key) => !key.startsWith('(idle)'))
selfNames.sort((a, b) => all[0].bySelf.get(b).ms - all[0].bySelf.get(a).ms)
for (const key of selfNames.slice(0, 25)) {
  const top = [...all[0].bySelf.get(key).parts].sort((a, b) => b[1] - a[1])[0][0]
  console.log(`  ${all.map((one) => perSecond(one.bySelf.get(key)?.ms ?? 0, one.seconds)).join(' ')}  ${key}  [${top}]`)
}
console.log('in each part, its busiest functions by self time (the first profile; ms a second)')
for (const name of names) {
  if (name.startsWith('(') || name === 'three.js render') continue
  const inPart = [...all[0].bySelf].map(([key, one]) => [key, one.parts.get(name) ?? 0]).filter(([, ms]) => ms > 0)
  inPart.sort((a, b) => b[1] - a[1])
  console.log(`  ${name}: ${inPart.slice(0, 6).map(([key, ms]) => `${key} ${(ms / all[0].seconds).toFixed(1)}`).join(', ')}`)
}
