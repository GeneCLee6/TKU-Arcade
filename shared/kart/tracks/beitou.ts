// 2026-11-23 (owner: "think of it as an online game"; season 2, docs/KART-WORLD.md §4.5 and §6): the
// first of the second season's two tracks. A working name: Beitou Hot Spring Climb (北投溫泉坡道),
// an original hillside of bathhouses above a hot spring stream: the road climbs out of the valley,
// sweeps round the slope, winds through the bathhouse quarter and comes back down over the stream on
// a bridge, a figure of eight (shared/kart/levels.ts). Laid corner by corner (lay.ts). Every track
// format there is, each asking for its own hands:
//
// - the stream bridge (levels.ts): over the stream road on a bridge and, a lap's half later, along
//   the stream under it;
// - the hillside crest (works.ts's pattern): the road climbs 7 m and, over the top, a lane between
//   two bathhouses leaves to the left at once behind a wall (a real branch, branches.ts): a kart
//   must already be on the left and turning as it crests, without seeing where it goes;
// - the banked hairpin (east): a long right-hander leaning 12° into the bend;
// - the bathhouse loop: the road swings a long way round the public bath; a narrow alley runs
//   straight past it, its mouth a slot in a garden wall. Lined up early it is flat out; a little off,
//   the wall;
// - the park gates (obstacles.ts): two booms across the road home along the park, each over half of
//   it, the left one down while the right one is up and then the other way round;
// - the gully jump (west): a lip a few metres before the big left-hander, the drift jump
//   (terrain.ts) lands already turned in; a square jump lands wide.
//
// The layout is ours; no other game's track was looked at.
import { branchPath, gatesClearOf, roadDepth, routeRoad, type BranchJson } from '../branches.ts'
import type { ObstacleJson } from '../obstacles.ts'
import {
  gatesClearOfCrossings,
  padsAlong,
  TRACK_FORMAT,
  type RoadPoint,
  type TrackJson,
} from '../track.ts'
import type { Wall } from '../walls.ts'
import { circuit } from './circuit.ts'
import { fence, guideFor, type TrackGuide } from './guide.ts'
import { fitted, lay, LAY_SAMPLE, left, line, right, type Lay } from './lay.ts'
import { blockDetour } from './platform.ts'
import { SHED_HEIGHT } from './wharf.ts'

/** The loops' width, and the arms' over and under the crossing */
const W = 30
const ARM = 28
/** How high the bridge is over the valley floor, and how deep the stream road below it */
const OVER = 4.5
/** Each arm: a run-up, a ramp, the flat over (or under) the crossing, a ramp, a run-out */
const RUN = 40
const RAMP = 50
const FLAT = 90
/** From the crossing to the bend at either end of an arm */
const HALF_ARM = RUN + RAMP + FLAT / 2
/** The bank of the east hairpin, degrees */
const BANK = 12
/** The hillside crest's height, and the lane's and the alley's widths */
const CREST = 7
const LANE = 13
const ALLEY = 14

const RAD = Math.PI / 180
/** How far south a run of steps goes from heading `heading` (degrees): for the west loop's size */
function southOf(steps: readonly Lay[], heading: number): number {
  let h = heading * RAD
  let south = 0
  for (const step of steps) {
    if (step.kind === 'line') {
      south += -Math.cos(h) * step.length
      continue
    }
    const to = h + step.degrees * RAD
    south += Math.sign(step.degrees) * step.radius * (Math.sin(h) - Math.sin(to))
    h = to
  }
  return south
}

// The west loop, first half: from the stream road's end, heading north-west, to the middle of the
// big left-hander. Its second half is the first's mirror, so that the loop is symmetric about the
// line through the crossing exactly when this half ends level with it (zhuwei.ts's way)
const westHalf = (radius: number): Lay[] => [
  left(45, 50, W),
  line(40, W, { mid: 'boxes2' }),
  right(25, 60, W),
  left(25, 60, W),
  line(60, W, { mid: 'gully' }),
  left(90, radius, W),
]
const WEST = (() => {
  const target = HALF_ARM * Math.SQRT1_2
  const rest = southOf(westHalf(0), 315)
  return target - rest
})()

const arm = (height: number, mid: string, out: string): Lay[] => [
  line(RUN, ARM),
  line(RAMP, ARM, { height }),
  line(FLAT, ARM, { height, mid }),
  line(RAMP, ARM, { height: 0 }),
  line(RUN, ARM, { mid: out }),
]

const laid = lay(
  [
    // The start straight along the valley floor, east, then the climb to the hilltop
    fitted(W, { mid: 'boxes1' }),
    line(60, W, { height: CREST - 1 }),
    line(24, W, { height: CREST, mark: 'crest' }),
    // Round the hilltop bathhouse and back onto the same line; the lane runs straight past it
    ...blockDetour(1, 36, 100, 20, W, 'hill', { mid: 'hillMid' }),
    line(60, W, { height: 0, mid: 'pad2' }),
    // The banked hairpin round the east slope
    right(90, 60, W, { bank: BANK, mid: 'bankIn' }),
    fitted(W, { bank: BANK, mid: 'bankMid' }),
    right(90, 60, W, { bank: 0 }),
    // The bathhouse loop: round the public bath, the alley straight past it
    line(50, W, { mark: 'alleyIn' }),
    left(90, 35, W),
    line(140, W),
    right(180, 45, W, { mid: 'bath' }),
    line(140, W),
    left(90, 35, W, { mark: 'alleyOut' }),
    line(30, W),
    // Home along the park: an S through the trees, its gates
    left(30, 100, W),
    right(30, 100, W),
    line(120, W, { mid: 'gates' }),
    right(45, 55, ARM),
    // The stream road, north-west, under the bridge
    ...arm(-OVER, 'under', 'underOut'),
    // The west loop: the gully jump into the big left-hander, an S
    ...westHalf(WEST),
    left(90, WEST, W, { mark: 'westOut' }),
    line(60, W),
    left(25, 60, W),
    right(25, 60, W),
    line(40, W),
    left(45, 50, ARM),
    // The bridge, north-east, over the stream road
    ...arm(OVER, 'over', 'pad1'),
    right(45, 55, W),
    // Straight onto the line, so that the grid stands square behind it
    line(40, W),
  ],
  { width: W, height: 0, eight: true, heading: 90 },
)

const made = circuit({
  control: laid.control,
  sample: LAY_SAMPLE,
  line: [0, 0],
  jumps: [[...laid.marks.gully!, 2]],
  boxes: [
    [...laid.marks.boxes1!, [-9, -3, 3, 9]],
    [...laid.marks.boxes2!, [-9, -3, 3, 9]],
  ],
})

const { road } = made
const at = (mark: string) => made.nearest(...laid.marks[mark]!)
/** The road point nearest a named place on the bridge (+) or on the stream road (−) */
const atLevel = (mark: string, y: number) => {
  const [x, z] = laid.marks[mark]!
  let best = 0
  road.forEach((point, index) => {
    const score = (one: RoadPoint) => Math.hypot(one.x - x, one.z - z) + Math.abs((one.y ?? 0) - y) * 10
    if (score(point) < score(road[best]!)) best = index
  })
  return best
}
const count = road.length
const crest = at('crest')
const hillBack = at('hillBack')
const alleyIn = at('alleyIn')
const alleyOut = at('alleyOut')

// ── The branches ──
/** A straight branch `width` wide from main road point `from` to `to`, its height eased between theirs */
function chord(from: number, to: number, width: number): RoadPoint[] {
  const a = road[from]!
  const b = road[to]!
  const length = Math.hypot(b.x - a.x, b.z - a.z)
  const pieces = Math.round(length / LAY_SAMPLE)
  const round = (value: number) => Math.round(value * 100) / 100
  return Array.from({ length: pieces - 1 }, (_, k) => {
    const t = (k + 1) / pieces
    return {
      x: round(a.x + (b.x - a.x) * t),
      z: round(a.z + (b.z - a.z) * t),
      width,
      y: round((a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t),
    }
  })
}
// The lane: straight on over the hilltop past the bathhouse, from where the road swings out round it
// to where it is back, through its moon gate
const laneFrom = crest - 1
const laneTo = hillBack + 1
const laneRoad = chord(laneFrom, laneTo, LANE)
// The alley: straight past the public bath, from where the road swings out round it to where it is back
const alleyFrom = alleyIn - 1
const alleyTo = alleyOut + 1
const alleyRoad = chord(alleyFrom, alleyTo, ALLEY)

const branches: BranchJson[] = [
  { from: laneFrom, to: laneTo, road: laneRoad },
  { from: alleyFrom, to: alleyTo, road: alleyRoad },
]
const [lanePath, alleyPath] = branches.map((branch) => branchPath(road, branch)) as [
  RoadPoint[],
  RoadPoint[],
]

// ── The walls ──
/** The lane's moon gate: halfway along it, a little left of its middle */
const laneSlot = Math.round(lanePath.length / 2)
const LANE_SLOT_AT = -1.5
const LANE_SLOT = 9
/** The alley's slot: where it is along the alley, and how far right of its middle */
const alleySlot =
  alleyPath.findIndex((point) => roadDepth(road, true, point.x, point.z) < -point.width / 2) + 4
const ALLEY_SLOT_AT = 1.5
const ALLEY_SLOT = 9.5

const walls: Wall[] = [
  // The alley: a garden wall across it, a slot in it nearer its left side
  ...fence(
    alleyPath,
    [
      [alleySlot, -(ALLEY / 2 + 1)],
      [alleySlot, ALLEY_SLOT_AT - ALLEY_SLOT / 2],
    ],
    SHED_HEIGHT,
  ),
  ...fence(
    alleyPath,
    [
      [alleySlot, ALLEY_SLOT_AT + ALLEY_SLOT / 2],
      [alleySlot, ALLEY / 2 + 1],
    ],
    SHED_HEIGHT,
  ),
  // The lane: the bathhouse's garden wall across it, the moon gate in it
  ...fence(
    lanePath,
    [
      [laneSlot, -(LANE / 2 + 1)],
      [laneSlot, LANE_SLOT_AT - LANE_SLOT / 2],
    ],
    SHED_HEIGHT,
  ),
  ...fence(
    lanePath,
    [
      [laneSlot, LANE_SLOT_AT + LANE_SLOT / 2],
      [laneSlot, LANE / 2 + 1],
    ],
    SHED_HEIGHT,
  ),
]

/**
 * The park gates (obstacles.ts): a boom over each half of the road home, the left down while the
 * right is up and then the other way round, never both. Steps of 1/60 s from GO
 */
const gatesAt = at('gates')
export const BEITOU_OBSTACLES: readonly ObstacleJson[] = [
  { kind: 'boom', at: gatesAt, from: -15, to: 0, period: 420, shift: 60, closed: 150, warn: 60 },
  { kind: 'boom', at: gatesAt, from: 0, to: 15, period: 420, shift: 270, closed: 150, warn: 60 },
]

// Gates: off the branches, then off the crossing
const forked = gatesClearOf(road, made.gates, made.respawns, branches)
const cleared = gatesClearOfCrossings(road, forked.gates, forked.respawns)

export const BEITOU_MARKS = {
  /** Where the two roads cross: the bridge over the stream road */
  crossing: laid.marks.over!,
  under: atLevel('under', -OVER),
  over: atLevel('over', OVER),
  bankMid: at('bankMid'),
  gully: made.jumps[0]!,
  crest,
  gates: gatesAt,
  laneFrom,
  alleyFrom,
  count,
} as const

// Boost pads: the road's two, one down the lane and one down the alley past its slot
const branchPads = [
  ...padsAlong(lanePath, [[Math.min(lanePath.length - 3, laneSlot + 4), 0]], { length: 12, width: 6 }),
  ...padsAlong(alleyPath, [[Math.min(alleyPath.length - 3, alleySlot + 6), 0]], {
    length: 12,
    width: 6,
  }),
]

export const BEITOU: TrackJson = {
  format: TRACK_FORMAT,
  id: 'beitou',
  // A working name (2026-11-23, season 2): the owner settles it (docs/KART-WORLD.md §6)
  name: { en: 'Beitou Hot Spring Climb', 'zh-TW': '北投溫泉坡道' },
  theme: 'sunset',
  laps: 3,
  road,
  gates: cleared.gates,
  respawns: cleared.respawns,
  grid: made.grid,
  solo: made.solo,
  walls,
  boostPads: [
    ...padsAlong(road, [
      [at('pad1'), 7],
      [at('pad2'), -7],
    ]),
    ...branchPads,
  ],
  itemBoxes: made.itemBoxes,
  decor: [],
  jumps: made.jumps,
  branches,
  obstacles: BEITOU_OBSTACLES,
}

// ── The lines ──
// The main road: one line for everyone, but for the gully's drift jump
const gully = made.jumps[0]!
const mainLines = guideFor(road)
const gullyCue = (lines: ReturnType<typeof guideFor>, lip: number) => {
  // Begun on the right of the road, a left drift off the lip, landing already turned in
  lines.tech.hold(lip - 10, lip, 6, 3)
  lines.cue({ lip, way: -1, land: [lip + 6, -2], into: 0.2, nose: (35 * Math.PI) / 180, most: 62 })
}
gullyCue(mainLines, gully)
export const BEITOU_GUIDE: TrackGuide = mainLines.build()

// The route down the lane and the alley, by its own road points (routes.ts drives it)
const route = routeRoad(
  {
    road,
    jumps: made.jumps,
    forks: [
      { from: laneFrom, to: laneTo, path: lanePath, jumps: [] },
      { from: alleyFrom, to: alleyTo, path: alleyPath, jumps: [] },
    ],
  },
  [0, 1],
)
const onMain = (index: number) => route.main[index]!
const onFork = (k: number, index: number) => route.main[branches[k]!.from]! + index
const routeLines = guideFor(route.road)
// The lane: lined up with its moon gate from the climb, through it, then down the middle
routeLines.tech
  .chord([onMain(laneFrom) - 10, -4], [onFork(0, laneSlot), LANE_SLOT_AT], 1.5)
  .hold(onFork(0, laneSlot), onFork(0, laneSlot) + 1, LANE_SLOT_AT, 1)
routeLines.slot(onFork(0, laneSlot), LANE_SLOT_AT)
// The alley: lined up from far off with its slot, through it, then down the middle
routeLines.tech
  .chord([onMain(alleyFrom) - 8, 4], [onFork(1, alleySlot), ALLEY_SLOT_AT], 1.5)
  .hold(onFork(1, alleySlot), onFork(1, alleySlot) + 1, ALLEY_SLOT_AT, 1)
routeLines.slot(onFork(1, alleySlot), ALLEY_SLOT_AT)
gullyCue(routeLines, onMain(gully))
export const BEITOU_ROUTE_GUIDE: TrackGuide = routeLines.build()
