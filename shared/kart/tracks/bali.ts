// 2026-11-23 (owner: "think of it as an online game"; season 2, docs/KART-WORLD.md §4.5 and §6): the
// second of the second season's two tracks. A working name: Bali Left Bank (八里左岸), an original
// riverside promenade on the far bank of the river mouth: a cycle path along the water, a pier with
// a ferry shed, an observation deck over the shore and a slipway, at sunset. Laid corner by corner
// (lay.ts). Every track format there is, each asking for its own hands:
//
// - the observation deck (shared/kart/ledges.ts, platform.ts's pattern): a ramp, the road swinging a
//   long way round the deck's pavilion, the deck straight on beside it, off the ramp at a slant;
// - the ferry shed's roof (west): the same, its face further off and a gap halfway along it;
// - the slipway carts (obstacles.ts): two boat carts sliding across the promenade out of step with
//   each other, so that the way through is a weave;
// - the cycle path: the road swings a long way round the bike park; the path runs straight past it
//   (a real branch, branches.ts), its mouth a slot between two planters;
// - the banked hairpin (east): leaning 12° into the bend round the end of the promenade;
// - the step (south-west): a lip a few metres before the right-hander home, the drift jump
//   (terrain.ts) lands already turned in.
//
// The layout is ours; no other game's track was looked at.
import { branchPath, gatesClearOf, routeRoad, type BranchJson } from '../branches.ts'
import type { ObstacleJson } from '../obstacles.ts'
import { padsAlong, TRACK_FORMAT, type RoadPoint, type TrackJson } from '../track.ts'
import type { Wall } from '../walls.ts'
import { circuit } from './circuit.ts'
import { fence, guideFor, type TrackGuide } from './guide.ts'
import { fitted, lay, LAY_SAMPLE, left, line, right } from './lay.ts'
import { blockDetour, straightPlatform, type StraightPlatform } from './platform.ts'
import { SHED_HEIGHT } from './wharf.ts'

/** The road's width, and up each ramp and beside each face */
const W = 30
const RAMP = 28
/** The cycle path's width */
const PATH = 14
/** The bank of the east hairpin, degrees */
const BANK = 12

/** Each high platform: the detour round its building, and the platform itself (breakwater.ts's way) */
interface Roof {
  readonly run: number
  readonly land: number
  readonly lip: number
  readonly radius: number
  readonly out: number
  readonly along: number
  readonly platform: Omit<StraightPlatform, 'merge' | 'down'>
  readonly bend: number
}

/** How far right of its line the road comes back after a roof (its platform's line) */
const lineOf = (roof: Roof) =>
  roof.platform.side +
  (roof.platform.side / roof.platform.face) * (roof.bend / 2) +
  (roof.platform.kinks ?? []).reduce((sum, kink) => sum + kink.shift, 0)

const DECK: Roof = {
  run: 40,
  land: 70,
  lip: 2.8,
  radius: 38,
  out: 70,
  along: 26,
  bend: 30,
  platform: { width: 13, face: 32, side: 21, top: 2.6, downAt: 70, gaps: [] },
}
const PIER: Roof = {
  run: 40,
  land: 70,
  lip: 3,
  radius: 38,
  out: 70,
  along: 30,
  bend: 30,
  platform: {
    width: 12,
    face: 34,
    side: 21,
    top: 3.2,
    downAt: 70,
    gaps: [{ at: 60, length: 10, depth: 1.5 }],
  },
}

/** A roof's stretch of road: the ramp, the landing straight, the detour */
const roofRoad = (roof: Roof, mark: string) => [
  line(roof.run, RAMP, { mark: `${mark}Lip` }),
  line(roof.land, RAMP),
  ...blockDetour(-1, roof.radius, roof.out, roof.along, W, mark, { shift: lineOf(roof) }),
]

const laid = lay(
  [
    // The start straight, north along the shore, an S past the lighthouse lawn
    line(90, W, { mid: 'pad1' }),
    left(30, 90, W),
    right(30, 90, W),
    line(30, W),
    // East onto the promenade: the slipway carts, the bike park and its cycle path
    right(90, 48, W),
    fitted(W, { mid: 'boxes1' }),
    line(100, W, { mid: 'carts' }),
    line(100, W, { mark: 'pathIn' }),
    left(90, 35, W),
    line(100, W),
    right(180, 45, W, { mid: 'park' }),
    line(100, W),
    left(90, 35, W, { mark: 'pathOut' }),
    line(60, W, { mid: 'pad2' }),
    // The banked bend round the end of the promenade, south past the observation deck
    right(90, 60, W, { bank: BANK, mid: 'bankMid' }),
    line(30, W, { bank: 0 }),
    ...roofRoad(DECK, 'deck'),
    line(30, W),
    right(90, 50, W),
    // West along the water: the ferry shed's ramp
    line(30, W, { mid: 'boxes2' }),
    ...roofRoad(PIER, 'pier'),
    line(40, W),
    // The step before the right-hander home
    line(60, W, { mid: 'step' }),
    right(90, 44, W),
    fitted(W),
  ],
  { width: W, height: 0 },
)

const made = circuit({
  control: laid.control,
  sample: LAY_SAMPLE,
  line: [0, 0],
  jumps: [
    [...laid.marks.deckLip!, DECK.lip],
    [...laid.marks.pierLip!, PIER.lip],
    [...laid.marks.step!, 1.6],
  ],
  pads: [
    [...laid.marks.pad1!, 7],
    [...laid.marks.pad2!, -7],
  ],
  boxes: [
    [...laid.marks.boxes1!, [-9, -3, 3, 9]],
    [...laid.marks.boxes2!, [-9, -3, 3, 9]],
  ],
})

const { road } = made
const at = (mark: string) => made.nearest(...laid.marks[mark]!)

/** A roof's branch: from its lip to where the road is back on the roof's line, a drop at its end */
const roofBranch = (roof: Roof, mark: string): BranchJson =>
  straightPlatform(road, at(`${mark}Lip`), at(`${mark}Back`) + 4, {
    ...roof.platform,
    mouth: RAMP - 4,
    end: 10,
    bend: roof.bend,
    merge: 0,
    down: 0,
  })

// ── The cycle path ──
// Straight past the bike park, from where the road swings out round it to where it is back
const pathFrom = at('pathIn') - 1
const pathTo = at('pathOut') + 1
const pathRoad: RoadPoint[] = (() => {
  const a = road[pathFrom]!
  const b = road[pathTo]!
  const length = Math.hypot(b.x - a.x, b.z - a.z)
  const pieces = Math.round(length / LAY_SAMPLE)
  const round = (value: number) => Math.round(value * 100) / 100
  return Array.from({ length: pieces - 1 }, (_, k) => {
    const t = (k + 1) / pieces
    return { x: round(a.x + (b.x - a.x) * t), z: round(a.z + (b.z - a.z) * t), width: PATH, y: 0 }
  })
})()

const branches: BranchJson[] = [
  roofBranch(DECK, 'deck'),
  { from: pathFrom, to: pathTo, road: pathRoad },
  roofBranch(PIER, 'pier'),
]
const paths = branches.map((branch) => branchPath(road, branch))
const deckPath = paths[0]!
const cyclePath = paths[1]!
const pierPath = paths[2]!

// The planters across the path halfway along, a slot between them a little right of its middle
const slotAt = Math.round(cyclePath.length / 2)
const SLOT_ACROSS = 0
const SLOT = 10
const walls: Wall[] = [
  ...fence(
    cyclePath,
    [
      [slotAt, -(PATH / 2 + 1)],
      [slotAt, SLOT_ACROSS - SLOT / 2],
    ],
    SHED_HEIGHT,
  ),
  ...fence(
    cyclePath,
    [
      [slotAt, SLOT_ACROSS + SLOT / 2],
      [slotAt, PATH / 2 + 1],
    ],
    SHED_HEIGHT,
  ),
]

/**
 * The slipway carts (obstacles.ts): two boxes sliding across the promenade out of step with each
 * other (one holds left while the other holds right). Steps of 1/60 s from GO
 */
const cartsAt = at('carts')
export const BALI_OBSTACLES: readonly ObstacleJson[] = [
  { kind: 'slider', at: cartsAt - 4, length: 6.1, size: 12, a: -5.8, b: 5.8, period: 360, shift: 0, move: 72, warn: 48 },
  { kind: 'slider', at: cartsAt + 4, length: 6.1, size: 12, a: 5.5, b: -5.5, period: 360, shift: 0, move: 72, warn: 48 },
]

export const BALI_MARKS = {
  deckLip: at('deckLip'),
  pierLip: at('pierLip'),
  step: at('step'),
  bankMid: at('bankMid'),
  carts: cartsAt,
  pathFrom,
  count: road.length,
} as const

// Boost pads: the road's two, one on the deck, one down the cycle path past its slot
const branchPads = [
  ...padsAlong(deckPath, [[Math.round(deckPath.length / 2), 0]], { length: 12, width: 6 }),
  ...padsAlong(cyclePath, [[Math.min(cyclePath.length - 3, slotAt + 6), 0]], { length: 12, width: 6 }),
]

const branchCleared = gatesClearOf(road, made.gates, made.respawns, branches)

/**
 * No respawn point right beside a cart (2026-12-03): one a point or two past a cart is, the other way round
 * (reverse.ts turns it round where it stands), a kart put back facing the cart from a few metres,
 * the road's middle always under one of them, and the careful autopilot and the average driver sat
 * there for good (`npm run kart:board-walls`). Moved three points past it along the straight (the
 * promenade is straight there, so the gate keeps its direction): three points clear either way
 */
const NEAR_CART = 2
const cleared = (() => {
  const gates = [...branchCleared.gates]
  const respawns = [...branchCleared.respawns]
  respawns.forEach((spot, k) => {
    if (k === 0) return
    let index = 0
    let best = Infinity
    road.forEach((point, i) => {
      const d = Math.hypot(point.x - spot.x, point.z - spot.z)
      if (d < best) {
        best = d
        index = i
      }
    })
    const cart = BALI_OBSTACLES.find((one) => Math.abs(index - one.at) <= NEAR_CART)
    if (!cart) return
    const to = road[cart.at + 3]!
    const dx = to.x - road[index]!.x
    const dz = to.z - road[index]!.z
    const gate = gates[k]!
    gates[k] = { ax: gate.ax + dx, az: gate.az + dz, bx: gate.bx + dx, bz: gate.bz + dz }
    respawns[k] = { ...spot, x: to.x, z: to.z }
  })
  return { gates, respawns }
})()

export const BALI: TrackJson = {
  format: TRACK_FORMAT,
  id: 'bali',
  // A working name (2026-11-23, season 2): the owner settles it (docs/KART-WORLD.md §6)
  name: { en: 'Bali Left Bank', 'zh-TW': '八里左岸' },
  theme: 'sunset',
  laps: 3,
  road,
  gates: cleared.gates,
  respawns: cleared.respawns,
  grid: made.grid,
  solo: made.solo,
  walls,
  boostPads: [...made.boostPads, ...branchPads],
  itemBoxes: made.itemBoxes,
  decor: [],
  jumps: made.jumps,
  branches,
  obstacles: BALI_OBSTACLES,
}

/** For the art and the tests: each platform's own centre line */
export const BALI_ROOFS: readonly (readonly RoadPoint[])[] = [deckPath, pierPath]

// ── The lines ──
const stepLip = made.jumps.reduce((best, lip) => (Math.abs(lip - at('step')) < Math.abs(best - at('step')) ? lip : best))
/** The step's drift jump: begun on the left of the road, a right drift, landing turning in */
const stepCue = (lines: ReturnType<typeof guideFor>, lip: number) => {
  lines.tech.hold(lip - 10, lip, -6, 3)
  lines.cue({ lip, way: 1, land: [lip + 6, 2], into: 0.2, nose: (35 * Math.PI) / 180, most: 62 })
}
// The main road: one line for everyone, round every building, but for the step's drift jump
const mainLines = guideFor(road)
stepCue(mainLines, stepLip)
export const BALI_GUIDE: TrackGuide = mainLines.build()

// The route over both platforms and down the cycle path (routes.ts drives it)
const route = routeRoad(
  {
    road,
    jumps: made.jumps,
    forks: branches.map((branch, index) => ({
      from: branch.from,
      to: branch.to,
      path: paths[index]!,
      jumps: (branch.jumps ?? []).map((lip) => lip + 1),
    })),
  },
  [0, 1, 2],
)
const onMain = (index: number) => route.main[index]!
const onFork = (k: number, index: number) => route.main[branches[k]!.from]! + index
const routeLines = guideFor(route.road)
// Up each ramp on its left, so as to cross it slanting to the right
for (const k of [0, 2]) {
  const lip = onMain(branches[k]!.from)
  routeLines.tech.hold(lip - 12, lip - 4, -8, 2).chord([lip - 4, -8], [lip + 3, 0], 1.5)
}
// The cycle path: down its middle from well before its mouth to well past the slot, so that the
// line through the slot is the same either way round (reverseGuides.ts)
routeLines.tech.hold(onMain(pathFrom) - 10, onMain(pathTo) + 10, SLOT_ACROSS, 1.5)
routeLines.slot(onFork(1, slotAt), SLOT_ACROSS)
stepCue(routeLines, onMain(stepLip))
export const BALI_ROUTE_GUIDE: TrackGuide = routeLines.build()
