// The kart's 3D scene and art colours (e8-t01, e8-t05b, e8-t07), beside tokens.ts and part of the
// same token system (CLAUDE.md rule 5). A file of their own so that only the kart's chunk loads them:
// in tokens.ts, which the lobby also loads, they were in everyone's first load.
// The kart's 3D scene. Plain values, because WebGL materials cannot read CSS variables, and the same
// in both themes, because the scene's look does not follow the page's. Neutral on purpose: the
// visual style (PRD Q4) is still open.
export const kartScene = {
  sky: '#B9D3E6',
  ground: '#8A9A8C',
  gridLine: '#6B7A6E',
  body: '#C2410C',
  nose: '#F3F4F6',
  // The test arena's walls (e8-t02b)
  wall: '#3F4A5C',
  // A track's road, its centre line on the minimap, the finish line and the next gate (e8-t04)
  road: '#4B5563',
  roadLine: '#E5E7EB',
  finish: '#F9FAFB',
  nextGate: '#FACC15',
  // The track art (e8-t05b): our own palette, a sunny riverside afternoon
  skyTop: '#4F8FD6',
  skyHorizon: '#CFE6F5',
  asphalt: '#55585E',
  grass: '#5E9E3C',
  grassLight: '#86C25A',
  grassDark: '#3F7A2A',
  kerbRed: '#D7263D',
  kerbWhite: '#F4F4F4',
  barrier: '#1F6FB2',
  barrierTop: '#F4F4F4',
  barrierStripe: '#F2C230',
  // 2026-11-19: a fence a flying kart clears, a shed of containers and a yard's brick wall
  fence: '#F2C230',
  container: '#2F7F9E',
  yardWall: '#E9D8C4',
  water: '#2E8BC0',
  waterDeep: '#155E8C',
  checkerDark: '#1B1B1F',
  mortar: '#CDBFA8',
  brick: '#A2412B',
  roof: '#4A3F3A',
  sand: '#D9C38F',
  trunk: '#6B4A2E',
  leaf: '#3E8E3A',
  leafLight: '#6DB33F',
  hill: '#4E7D55',
  hillFar: '#7FA3A8',
  metal: '#9AA3AD',
  // 2026-11-22 (crossingArt.ts): a viaduct's deck and the underpass's walls beneath it
  concrete: '#B9B5AC',
  concreteDark: '#6E6A63',
  tyre: '#222326',
  seat: '#E4572E',
  lamp: '#FFF4C2',
  // The drift dust (e8-t07); the karts' own colours are kartBodies, below
  smoke: '#E5E7EB',
  // The dark skid marks a drift leaves on the road (2026-11-14), under the glowing trails
  skid: '#17171A',
  // The streaks rushing past the view at speed (2026-11-14)
  speedLine: '#F2FBFF',
  // The best run's ghost (e8-t11)
  ghost: '#9AD8FF',
  // The item race (e9-t05): the boxes' amber shell and pale core, and a shield's bubble
  itemBox: '#FFA62B',
  itemBoxCore: '#FFF6DA',
  shield: '#6FE0FF',
  // The shots (e9-t06b): an icy hailstone, a dark thundercloud and its bolt, a mud puddle
  hail: '#E3F4FF',
  cloud: '#4A5262',
  bolt: '#FFE14D',
  puddle: '#7A5A36',
  puddleDeep: '#4E3820',
  // 2026-11-20: a mirror's silver ring and its glint; a sea-fog bank's pale grey; a fake box's core,
  // a dull ember where a real box glows pale (the one tell); a skip's splash, a rally's cheer, static
  mirror: '#DDE7F2',
  mirrorGlint: '#9FF3FF',
  seaFog: '#D7DEE3',
  decoyCore: '#C2562E',
  splash: '#8FD8FF',
  cheer: '#7DFFB0',
  static: '#C59BFF',
  // A hit (2026-11-17): the four-pointed sparkles thrown up round a stunned kart, the white flash
  // of the moment it is hit, and the pale shards of a shield bubble popping
  hitStar: '#FFE98A',
  hitFlash: '#FFFFFF',
  popShard: '#C9F6FF',
  // The arrow boards along the outside of a corner (2026-11-17): the board and its arrows
  sign: '#FFD21F',
  signEdge: '#16171A',
  flame: '#FFB020',
  flameCore: '#FFF3C4',
  lightSky: '#FFFFFF',
  lightGround: '#6B7280',
} as const

/** The track editor's map (e10-t07): the road on grass, the piece picked, the pieces at fault */
export const kartEditor = {
  ground: '#4F8A3A',
  road: '#5A5E66',
  selected: '#38BDF8',
  problem: '#EF4444',
  joint: '#E5E7EB',
  finish: '#F9FAFB',
  grid: '#FDE68A',
  pad: '#22D3EE',
  box: '#FFA62B',
  arrow: '#F9FAFB',
  /** 2026-11-23: a barrier's line and a container's stretch (shared/kart/obstacles.ts) */
  obstacle: '#F472B6',
  /** 2026-11-23: where the expert check found trouble (src/kart/editor/botCheck.ts) */
  mark: '#F59E0B',
} as const

/**
 * A track's light and sky (N1, e10-t03): Riverside and the test tracks keep the sunny afternoon of
 * K1 (the same values as above, so they look as they did); the harbour is a sunset of our own. The
 * sun's direction points from the ground towards it.
 */
export interface KartTheme {
  readonly skyTop: string
  /** Between the horizon and the top; the sky blends horizon → middle → top */
  readonly skyMiddle: string
  readonly skyHorizon: string
  /** The fog and the background behind everything: the horizon's colour */
  readonly fog: string
  readonly hemisphereSky: string
  readonly hemisphereGround: string
  readonly hemisphereIntensity: number
  readonly sun: string
  readonly sunIntensity: number
  readonly sunDirection: readonly [number, number, number]
  /** A disc and a glow on the sky where the sun is; null draws none */
  readonly sunDisc: string | null
  readonly sunGlow: string | null
}

export const kartThemes = {
  // 2026-11-18 (owner: "more esports"): every theme has more contrast, as a race under lights is
  // filmed. Less light from the sky all round and more from the sun, so that shadows are dark and
  // the karts' lit lines read. Day is a late afternoon: a deeper sky, a low warm sun, long shadows
  day: {
    skyTop: '#2A62B8',
    skyMiddle: '#6FA3DC',
    skyHorizon: '#FFD9A8',
    fog: '#EBD3B6',
    hemisphereSky: '#DCE8FF',
    hemisphereGround: '#59606E',
    hemisphereIntensity: 1.45,
    sun: '#FFE2B8',
    sunIntensity: 2.3,
    sunDirection: [42, 36, 24],
    sunDisc: null,
    sunGlow: null,
  },
  sunset: {
    skyTop: '#2E3A86',
    skyMiddle: '#C46C9A',
    skyHorizon: '#FFB27A',
    fog: '#F4A47E',
    hemisphereSky: '#FFD6BA',
    hemisphereGround: '#4E4466',
    hemisphereIntensity: 1.3,
    sun: '#FFB878',
    sunIntensity: 2.9,
    sunDirection: [-62, 22, -80],
    sunDisc: '#FFF1C9',
    sunGlow: '#FFC27A',
  },
  // The campus on its hill (2026-11-14): a clear late morning, the sun high in the south-west
  campus: {
    skyTop: '#2F7BD6',
    skyMiddle: '#7DB6EC',
    skyHorizon: '#DCEEF8',
    fog: '#D4E7F2',
    hemisphereSky: '#FFFFFF',
    hemisphereGround: '#6E7A6A',
    hemisphereIntensity: 1.5,
    sun: '#FFEFD2',
    sunIntensity: 2.3,
    sunDirection: [-45, 52, 35],
    sunDisc: null,
    sunGlow: null,
  },
  // N2's item track (e10-t04b): a night market, the moon low over the river, the haze of the
  // street lights on the horizon; light enough to read the road by
  night: {
    skyTop: '#070B24',
    skyMiddle: '#1F2158',
    skyHorizon: '#4D3A74',
    fog: '#2C2552',
    hemisphereSky: '#A7B2FF',
    hemisphereGround: '#5A4466',
    hemisphereIntensity: 1.35,
    sun: '#C9D5FF',
    sunIntensity: 1.5,
    sunDirection: [-55, 40, -45],
    sunDisc: '#F6F2DC',
    sunGlow: '#8EA2E8',
  },
} as const satisfies Record<string, KartTheme>

/** The harbour at sunset (N1, e10-t03): our own palette */
export const harbourScene = {
  // The sea, tinting the shared water texture warm
  sea: '#E7A08C',
  concrete: '#B9B2A6',
  concreteDark: '#8D877E',
  quayEdge: '#F2C230',
  lighthouseRed: '#C8323C',
  lighthouseWhite: '#F6F1E7',
  lanternGlass: '#FFE7A3',
  harbourGreen: '#2E9E62',
  tetrapod: '#A7A39A',
  // Boats: hulls in four colours, white cabins, dark trim
  hulls: ['#D9443A', '#1F8A9E', '#2F5DA8', '#E8B330'],
  cabin: '#F4F1EA',
  boatTrim: '#2B2D33',
  flag: '#F24B3C',
  // Containers, sheds and the crane
  containers: ['#C0392B', '#1F6FB2', '#2E8B57', '#E67E22', '#7D3C98', '#D4AC0D'],
  shedWalls: ['#D8CFC0', '#9FB8AD', '#C9A27E'],
  roofs: ['#8C4A32', '#2F6F73', '#6B6F78'],
  crane: '#E2A72E',
  // The hillside town: painted walls, warm lit windows
  walls: ['#F3E3C3', '#F2C6B4', '#CFE3D0', '#C9DBEA', '#F6F0E6'],
  window: '#2C2F3A',
  windowLit: '#FFC66B',
  lantern: '#E5322D',
  lanternLit: '#FF7A3D',
  palmTrunk: '#8A6A48',
  palmLeaf: '#3C7F3A',
} as const

/**
 * The hover karts (owner, 2026-11-14: karts with no tyres, hugging the floor; e10-t05a: six): our
 * own bodies and their colours. 2026-11-18 (owner: "more esports"): a race team's look. `main` is
 * the satin black the body is cut from (a breath of the kart's hue in it), `second` its paler
 * panels, `accent` the kart's one neon colour (panels, the garage's swatch), `glow` the same as
 * light: the lit lines, the underglow, the thrusters and the drift sparks. The drivers' colours are
 * kartDrivers, below: any driver sits in any kart
 */
export const kartBodies = {
  // 2026-11-23 (§4.86; owner: "more striking"): not all satin black any more, so that 21 karts tell
  // apart at a glance: six stay dark (tide, eel, squid, swift, cormorant, the flagship), five are
  // pale (pearl, silver, white, cream) and ten are painted in a colour of their own, the neon picked
  // to stand out on it
  tide: { main: '#11181C', second: '#2A3740', accent: '#12D8F2', glow: '#4DEBFF' },
  comet: { main: '#E9E5DE', second: '#2A2420', accent: '#FF5A1F', glow: '#FF8A3D' },
  ray: { main: '#2B1E52', second: '#14101F', accent: '#B98CFF', glow: '#B58CFF' },
  crab: { main: '#3C4A2C', second: '#151B12', accent: '#35E85C', glow: '#7CFF8E' },
  heron: { main: '#C9CDD2', second: '#17171B', accent: '#FFD60A', glow: '#FFE75C' },
  flyfish: { main: '#6E1340', second: '#1C1218', accent: '#FF2E88', glow: '#FF7AB8' },
  // 2026-11-19: eight more karts and three bikes, each with a neon of its own
  dolphin: { main: '#EEF2F7', second: '#1B2638', accent: '#2F7BFF', glow: '#6FA4FF' },
  skipper: { main: '#4C5C14', second: '#171A10', accent: '#D4FF3A', glow: '#D4FF66' },
  shrimp: { main: '#B3161E', second: '#1D1113', accent: '#FFB3A8', glow: '#FF7D74' },
  marlin: { main: '#0E5A57', second: '#0B1A1C', accent: '#16E0C0', glow: '#6BF5DE' },
  eel: { main: '#141420', second: '#2E2E48', accent: '#5B5BFF', glow: '#9494FF' },
  squid: { main: '#1B1220', second: '#3D2A47', accent: '#D94DFF', glow: '#EB96FF' },
  hermit: { main: '#8C6B3E', second: '#1D1810', accent: '#FF9F1A', glow: '#FFC266' },
  whale: { main: '#F4F6F8', second: '#2B383E', accent: '#4FC3F7', glow: '#BDEBFF' },
  swift: { main: '#12161C', second: '#2A3340', accent: '#3DC8FF', glow: '#8ADEFF' },
  hornet: { main: '#F2B705', second: '#121212', accent: '#121212', glow: '#FFD45C' },
  petrel: { main: '#4A0F2C', second: '#1C1016', accent: '#FF4D9D', glow: '#FF94C4' },
  // 2026-11-20: the item series
  pelican: { main: '#EDE3C8', second: '#3B372B', accent: '#F08C2E', glow: '#FFF4D6' },
  otter: { main: '#7A3B1F', second: '#17120F', accent: '#FFB27A', glow: '#F5A474' },
  cormorant: { main: '#0E1312', second: '#24302D', accent: '#2BD9A0', glow: '#7AF0C8' },
  // 2026-11-21: the first season's flagship, platinum on black with a violet glow
  kite: { main: '#0D0C12', second: '#3A3848', accent: '#E9E4FF', glow: '#A98BFF' },
  // 2026-11-23: the second season's flagship, deep blue under a black hood, a red bill, white tips
  magpie: { main: '#1550B8', second: '#0B1020', accent: '#F0453A', glow: '#F2F7FF' },
} as const

/**
 * The four drivers (e10-t05b), card suits made people (club as in our bridge club). 2026-11-18: in
 * race kit. `suit` is the race suit's dark base, `panel` its colour blocks, `helmet` the shell,
 * `visor` the mirror's tint, `crest` the suit's sign (the team's logo) and the number's bar, `trim`
 * the gloves, the boots and the piping
 */
export const kartDrivers = {
  spade: { suit: '#15181E', panel: '#DDE4F0', helmet: '#EEF2F8', visor: '#6F8CFF', crest: '#AFC2FF', trim: '#8793B0' },
  heart: { suit: '#1A1216', panel: '#E0143F', helmet: '#1B1D24', visor: '#FF4F6E', crest: '#FF2E5C', trim: '#F4F4F6' },
  diamond: { suit: '#1A1510', panel: '#F2811D', helmet: '#F4EFE6', visor: '#FFB53D', crest: '#FF9A1F', trim: '#2A2C33' },
  club: { suit: '#101A14', panel: '#17A650', helmet: '#1B1D24', visor: '#55F59B', crest: '#3DFF86', trim: '#F5C542' },
} as const

/**
 * 2026-11-23 (docs/KART-WORLD.md §3.2, shared/kart/outfits.ts): what each driver wears, three outfits
 * each, all our own. `body` the torso, `sleeve` the arms, `legs` the trousers, `panel` the colour
 * blocks and bands, `trim` the gloves and piping, `boot` the shoes, `accent` the outfit's own marks
 * (stripes, a patch, pockets). The race suit is kartDrivers' colours, as before
 */
export const kartOutfits = {
  spade: {
    race: { body: '#15181E', sleeve: '#15181E', legs: '#15181E', panel: '#DDE4F0', trim: '#8793B0', boot: '#8793B0', accent: '#AFC2FF' },
    // A long charcoal coat over dark trousers, the scarf's ice blue in its lining
    street: { body: '#2B2F38', sleeve: '#2B2F38', legs: '#14161B', panel: '#5D6676', trim: '#1E2128', boot: '#E8ECF2', accent: '#AFC2FF' },
    // The club's jacket: navy, white sleeves, ice-blue bands
    campus: { body: '#1B2A4A', sleeve: '#EEF2F8', legs: '#23262E', panel: '#AFC2FF', trim: '#EEF2F8', boot: '#1B2A4A', accent: '#EEF2F8' },
  },
  heart: {
    race: { body: '#1A1216', sleeve: '#1A1216', legs: '#1A1216', panel: '#E0143F', trim: '#F4F4F6', boot: '#F4F4F6', accent: '#FF2E5C' },
    // A pink hoodie, white strings, black joggers, white trainers
    street: { body: '#FF7FA3', sleeve: '#FF7FA3', legs: '#1C1A20', panel: '#FFE3EC', trim: '#FFFFFF', boot: '#FFFFFF', accent: '#E0143F' },
    // The cheer squad's jacket: white, red sleeves and bands
    campus: { body: '#F7F4F2', sleeve: '#D8143D', legs: '#D8143D', panel: '#D8143D', trim: '#F7F4F2', boot: '#F7F4F2', accent: '#FF2E5C' },
  },
  diamond: {
    race: { body: '#1A1510', sleeve: '#1A1510', legs: '#1A1510', panel: '#F2811D', trim: '#2A2C33', boot: '#2A2C33', accent: '#FF9A1F' },
    // A sand utility vest with pockets over a grey long sleeve, olive trousers
    street: { body: '#C9B48A', sleeve: '#5C6068', legs: '#4E5338', panel: '#8E7A52', trim: '#2A2C33', boot: '#6B4B2A', accent: '#F2811D' },
    // A cream blazer with orange piping, the club's crest on the pocket
    campus: { body: '#EFE6D2', sleeve: '#EFE6D2', legs: '#3A3328', panel: '#F2811D', trim: '#3A3328', boot: '#3A2A1C', accent: '#F2811D' },
  },
  club: {
    race: { body: '#101A14', sleeve: '#101A14', legs: '#101A14', panel: '#17A650', trim: '#F5C542', boot: '#F5C542', accent: '#3DFF86' },
    // A green tracksuit, yellow stripes down the arms and legs
    street: { body: '#11663A', sleeve: '#11663A', legs: '#11663A', panel: '#0B3D23', trim: '#F5C542', boot: '#FFFFFF', accent: '#F5C542' },
    // The club's jersey: yellow, green yoke and number
    campus: { body: '#F5C542', sleeve: '#17A650', legs: '#1B2A22', panel: '#17A650', trim: '#17A650', boot: '#1B2A22', accent: '#0F6B33' },
  },
} as const

/**
 * 2026-11-23 (§3.2): each driver's own things besides the helmet: Spade's scarf, Hartie's ponytail
 * and its ribbon, Dee's headset, Clover's towel; and what each one wins with (Hartie's hearts, Dee's
 * calculator, Clover's dumbbell)
 */
export const kartFeatures = {
  spade: { main: '#DDE4F0', second: '#6F8CFF' },
  heart: { main: '#2A1A1E', second: '#FF2E5C', hearts: '#FF4F7B' },
  diamond: { main: '#2A2C33', second: '#FF9A1F', screen: '#B8FF7A' },
  club: { main: '#F4F1E8', second: '#17A650', metal: '#9AA3AD' },
} as const

/** The livery's marks (kartModel.ts): the number's white ink, and a cut through a mark's middle */
export const kartLivery = {
  ink: '#F4F7FA',
  cut: '#0B0C10',
} as const

/** The hover parts every body shares: thruster housings, the cockpit glass, the sparks */
/**
 * The race-day dressing every track shares (2026-11-14, festival.ts): our own bright, saturated
 * party palette for the arch, the flags, the crowds, the flowers, the Ferris wheel, the balloons and
 * the far skyline
 */
export const kartFestival = {
  arch: ['#FF3B6B', '#FFD23F', '#2EC4F1', '#7CE36B', '#B26BFF'],
  flags: ['#FF3B6B', '#FFD23F', '#2EC4F1', '#7CE36B', '#FF8A3D', '#B26BFF', '#FFFFFF'],
  pole: '#E9EEF5',
  standSeat: '#3C6FD8',
  standRoof: '#F4F7FB',
  crowd: ['#FF4D5E', '#FFC93C', '#2EC4F1', '#5BD16C', '#FF8A3D', '#9B6BFF', '#FFFFFF', '#1F2A44'],
  skin: '#F2C7A0',
  flowers: ['#FF4F8B', '#FFD23F', '#FFFFFF', '#FF8A3D', '#B26BFF'],
  flowerLeaf: '#3F9E3A',
  wheel: '#FFFFFF',
  cabins: ['#FF3B6B', '#FFD23F', '#2EC4F1', '#7CE36B'],
  balloons: ['#FF3B6B', '#FFD23F', '#2EC4F1', '#7CE36B', '#FF8A3D', '#B26BFF'],
  basket: '#8B5A2B',
  skyline: ['#9FB4CC', '#B7C6D8', '#8AA3BF', '#C9D4E2', '#A7B9CF'],
} as const

/**
 * A boost's fire (2026-11-18, boostFx.ts), by what fired it: the pale heart of the flame, its body
 * and its tips, and the ribbon of light it leaves. An instant boost is a short amber puff, a full
 * boost from the gauge a white-hot jet with crimson tips, a team boost the same in blue, a perfect
 * start gold. Our own palette
 */
export const kartBoost = {
  mini: { core: '#FFF3C4', flame: '#FFB020', tip: '#FF7A1A', trail: '#FFA63D' },
  n2o: { core: '#FFF6D8', flame: '#FF8E14', tip: '#FF3A1F', trail: '#FF6A2B' },
  team: { core: '#F0FCFF', flame: '#35B6FF', tip: '#3B4CFF', trail: '#4AA8FF' },
  start: { core: '#FFFFFF', flame: '#FFD23F', tip: '#FF8A1F', trail: '#FFC233' },
} as const

/**
 * What every kart is built from besides its own paint (2026-11-18, kartParts.ts): the carbon
 * weave's two threads, bare metal, the head lamps and the tail lamps, and the light the env map is
 * lit by (a pale sky over a dark floor, with three bright panels for the paint to catch)
 */
export const kartParts = {
  carbon: '#15171C',
  carbonThread: '#2B2F38',
  metal: '#C9CED6',
  dark: '#0B0C10',
  headLamp: '#F4FAFF',
  tailLamp: '#FF2A3C',
  envSky: '#BFD8F2',
  envHorizon: '#F6F1E6',
  envFloor: '#23262E',
  envPanel: '#FFFFFF',
} as const

/**
 * The bodies' fine detail (2026-11-22, art/bodyDetail.ts): a height map, so these are greys, not
 * colours: the panel at mid height, the seams between panels sunk, a screw's rim sunk round a raised
 * head, and the scratches of wear a little raised. And the wear on a livery decal, the paint gone
 */
export const kartDetail = {
  panel: '#808080',
  seam: '#303030',
  screwRim: '#4A4A4A',
  screwHead: '#B8B8B8',
  scratch: '#9A9A9A',
  wear: '#000000',
} as const

/**
 * A night track's light (2026-11-20, nightLights.ts): the headlights' beam and its pool on the road,
 * the tail lamps' glow behind, the street lamps (a sodium-warm head on a dark post) and their pools,
 * and the old street's lantern light pooled on the paving
 */
export const kartNight = {
  beam: '#FFF1D2',
  tailGlow: '#FF2A3C',
  lampPost: '#2A2C33',
  lampHead: '#FFE2B0',
  lampPool: '#FFC98A',
  lanternPool: '#FF9A5C',
} as const

export const kartHover = {
  housing: '#2E3138',
  glass: '#132033',
  spark: '#FFF6D6',
  // 2026-11-14: the sparks of a drift long enough to have earned its release boost, and the sparks
  // while the release boost's window is open
  sparkEarned: '#FFC21A',
  sparkReady: '#7CF3FF',
} as const

/**
 * The Tamkang campus track (2026-11-14): our own palette for a stylised 淡江大學 淡水校園, not taken
 * from any of the university's marks. Green glazed roofs and pale walls on the lantern avenue, red
 * columns, a pale library and towers, the river and the mountain across it hazy in the distance.
 */
export const tamkangScene = {
  paving: '#D9D2C3',
  pavingJoint: '#B9B0A0',
  roofGreen: '#2F7A5B',
  roofGreenDark: '#1F5A42',
  wallWhite: '#F3EFE6',
  column: '#A8322D',
  lanternGlass: '#FFF2C9',
  lanternFrame: '#2B4A3C',
  library: '#E8E1D3',
  libraryGlass: '#3D5A73',
  tower: '#E4DCCB',
  towerBand: '#9B6B4A',
  glassTower: '#7FA6C2',
  scroll: '#FAFAF7',
  museumHull: '#F4F6F8',
  museumStripe: '#2F5DA8',
  museumFunnel: '#D9443A',
  stone: '#B9B4AA',
  stoneDark: '#8E897F',
  rail: '#5B5F66',
  lawn: '#7DBB4E',
  river: '#6FA7BE',
  riverBank: '#9E9A86',
  mountain: '#6E8F86',
  mountainFar: '#9DB4B8',
  // The campus's other buildings and the town below: painted walls
  walls: ['#F1E9DA', '#E6DED0', '#EFD9C6', '#D9E2E6', '#F5F1E8', '#E3D5BD'],
  townRoofs: ['#8C4A32', '#6B6F78', '#A85B3A', '#4E5A63'],
  window: '#33465A',
  signText: '#2B2B2B',
} as const

/**
 * N2's item track, the old street night market (e10-t04b): our own palette. Stone paving, red brick
 * shophouses with lit windows, stall canopies and bright signboards, red lanterns, a temple with
 * red columns and orange tiled roofs, the river dark under the moon.
 */
export const oldStreetScene = {
  paving: '#6E6670',
  pavingJoint: '#4E4752',
  river: '#2B3F6E',
  riverGlint: '#FFD38A',
  rail: '#3A3540',
  shopWalls: ['#9C4A36', '#B0593F', '#8A4032', '#A86E52', '#C49A74'],
  shopRoof: '#3B2F33',
  arcade: '#1E1A22',
  window: '#2A2734',
  windowLit: '#FFC873',
  canopies: ['#E8423F', '#F2B530', '#2E9CCA', '#43B36B', '#E86AA6', '#F47B30', '#F4F1EA'],
  signs: ['#FF4F6E', '#FFD447', '#4FE3FF', '#7CFF8A', '#FF9F43', '#C68BFF', '#FFFFFF'],
  counter: '#5A3B2B',
  counterLight: '#FFE2A6',
  goods: ['#F2C14E', '#E4572E', '#7FB069', '#F6E8C3', '#C8553D'],
  lantern: '#FF4A2E',
  lanternCap: '#2B1B14',
  pole: '#2E2A30',
  templeWall: '#B8322B',
  templeColumn: '#C9302C',
  templeRoof: '#E07A2E',
  templeRidge: '#2F8F7A',
  templeStone: '#A9A29A',
  censer: '#3D3530',
  chevron: '#FFD23F',
  // The house fronts' texture: near white, each house tinting it; black where a glow map is unlit
  facade: '#F2F2F2',
  unlit: '#000000',
} as const

/**
 * The four technical tracks' own scenery (2026-11-18, src/kart/art/localArt.ts): our own palette.
 * The mangrove flats (tidal pools, dark green mangroves, a grey boardwalk, white egrets); the red
 * brick fort on its hill; the new town at night (dark towers, warm windows, three neons: the kart's
 * own cyan and magenta and an amber); the volcano's upper slopes (straw silver grass, dark rock, a
 * white weather dome, steam).
 */
/**
 * 2026-11-20: the Viaduct Works' own scenery (src/kart/art/worksArt.ts): factory sheds and their
 * roofs, chimneys, the concrete of the elevated line and of the loading deck's piers
 */
export const worksScene = {
  shedWalls: ['#B9A58C', '#8E9AA3', '#A7836A', '#C7C1B4'],
  shedRoof: '#55606B',
  chimney: '#9B5A43',
  chimneyTop: '#2B2B2E',
  concrete: '#B8B3AA',
  concreteDark: '#8F8A82',
  // 2026-11-20, dressed (docs/KART-WORLD.md §6.3): the sawtooth roofs' north lights, the foundry,
  // the pipe racks, the conveyor, the deck's railings and the alley's brick and spray paint
  glazing: '#8FB8CC',
  foundry: '#5B4B44',
  foundryGlow: '#FF8A3D',
  pipes: ['#7E8C96', '#B5532F', '#3F7F6A'],
  rack: '#4A4F55',
  conveyor: '#3A3F45',
  belt: '#202124',
  brick: '#8E4A36',
  graffiti: ['#22E6FF', '#FF3DC8', '#FFB02E', '#7CFF6B', '#8A5CFF', '#F4F4F4'],
  steam: '#FFFFFF',
} as const

/**
 * 2026-11-20: what shows the way on the tracks to learn by heart (src/kart/art/skillCues.ts): the
 * way through (a slot, a branch's mouth) in one colour, the drift jumps in another, the warning
 * stripes on a fence a flier clears and on a wall's end
 */
export const skillCue = {
  path: '#22E6FF',
  jump: '#FFB02E',
  hazard: '#F2C230',
  hazardDark: '#1B1B1F',
  post: '#2B2D33',
} as const

/**
 * 2026-11-22 (#94): Guanyin Hill Road's own scenery (src/kart/art/guanyinArt.ts): the ridge, the
 * trail pavilion, the temple, the river and the ferry pier
 */
export const guanyinScene = {
  ridgeFoot: '#3F6B45',
  ridgeTop: '#7E9C8A',
  stone: '#B9B2A4',
  pillar: '#B0362B',
  wood: '#7A4E2D',
  roof: '#3E5A4C',
  gold: '#D9A441',
  wall: '#E6DCC8',
  door: '#7E1F1A',
  ridge: '#C9A043',
  bronze: '#6E5636',
  lantern: '#FF6A3D',
  riverDeep: '#1E4F63',
  riverShallow: '#4E9C8E',
  riverFlat: '#7FB3C2',
  foam: '#EEF4F0',
  concrete: '#A9A9A2',
  pile: '#5A5650',
  post: '#2E2F33',
  hull: '#2B5F8E',
  cabin: '#F1EFE8',
  window: '#9FE3FF',
  band: '#C23B2E',
  funnel: '#D24A35',
} as const

/** 2026-11-22 (#115, seaWater.ts): each body of water's deep, shallow and foam colours */
export const waterScene = {
  harbour: { deep: '#1C4766', shallow: '#3F8F95', foam: '#F2E6DC' },
  wharf: { deep: '#1E5A86', shallow: '#47ABAE', foam: '#EEF5F4' },
  river: { deep: '#2A5F6E', shallow: '#5E9F8E', foam: '#E9F0EA' },
} as const

/**
 * 2026-11-23 (src/kart/art/ledgeArt.ts): the high platforms' buildings, by track: the walls under
 * each roof, its parapet, and the face a flier clears (striped in skillCue's hazard colours)
 */
export const ledgeScene = {
  walls: {
    wharf: '#3E7CA8',
    works: '#A7836A',
    danhai: '#4A4E63',
    breakwater: '#B9B3A6',
    // 2026-11-23, season 2: the left bank's pavilion and ferry shed, weathered teak
    bali: '#9C7A5B',
    other: '#9A958C',
  },
  parapet: '#E8E2D4',
  window: '#F5D27A',
} as const

/**
 * 2026-11-22 (#103): the moving obstacles (src/kart/art/obstacleArt.ts): the level crossing's posts,
 * striped arms and lamps, the container trolleys' rails, frames and beacons, the stop line
 */
export const obstacleScene = {
  post: '#3A3D44',
  housing: '#1E2024',
  armRed: '#D7263D',
  armWhite: '#F4F1EA',
  lampRed: '#FF3B30',
  lampGreen: '#34E07A',
  lampAmber: '#FFB02E',
  rail: '#5C6068',
  trolley: '#F2C230',
  containers: ['#1F6FB2', '#C0392B', '#2E8B57', '#E67E22'],
  stopLine: '#F4F1EA',
} as const

/** 2026-11-20: the Wharf Warehouses' own scenery (src/kart/art/wharfArt.ts) */
export const wharfScene = {
  containers: ['#C0392B', '#1F6FB2', '#2E8B57', '#E67E22', '#7D3C98', '#D4AC0D', '#2F7F9E', '#8C3B2E'],
  shedWalls: ['#B8C2C9', '#9FB0A6', '#C9B79C', '#D6D2C8'],
  shedRoof: '#4F5A63',
  door: '#39424A',
  number: '#F4F4F4',
  numberBack: '#1F3A5F',
  crane: '#D9442B',
  craneWhite: '#F4F1EA',
  craneDark: '#2B2D33',
  quay: '#B9B2A6',
  quayEdge: '#F2C230',
  quayFace: '#6E6A62',
  bollard: '#2B2D33',
  bollardCap: '#F2C230',
  sea: '#3B87B5',
  hulls: ['#B83A2E', '#1F4E79', '#2F6B4F'],
  deckhouse: '#F4F1EA',
  funnel: '#C8323C',
  boatTrim: '#2B2D33',
} as const

/** 2026-11-20: the Hillside Lanes' own scenery (src/kart/art/lanesArt.ts) */
export const lanesScene = {
  brick: '#A9452E',
  pillar: '#8E3A26',
  tile: '#3E3A38',
  tileEdge: '#5A524C',
  plaster: ['#EADFC9', '#DCCBA8', '#E6D3C3', '#D5D9CF'],
  window: '#2C2F3A',
  door: '#5A3A24',
  wood: '#6B4A2E',
  lantern: '#E5322D',
  lanternGlow: '#FF5A3D',
  tassel: '#F2C230',
  stone: '#A29D92',
  stoneDark: '#6E6A62',
  water: '#2E6F8C',
  pot: '#B5552F',
  leaf: '#3E8E3A',
  leafLight: '#6DB33F',
  pole: '#7A6A58',
  wire: '#202124',
  rail: '#4A4440',
} as const

export const localScene = {
  tidePool: '#3F8FA6',
  mangroveRoot: '#4A3A2C',
  mangroveLeaf: '#2F6B3F',
  mangroveLeafLight: '#4F8F4A',
  egret: '#F7F7F2',
  egretLeg: '#3B3B3B',
  boardwalk: '#8C8478',
  boardwalkRail: '#5E584F',
  fortBrick: '#A8452F',
  fortBrickDark: '#7C3222',
  fortStone: '#C9BBA2',
  fortRoof: '#3F3A38',
  fortGate: '#2A1E1A',
  cannon: '#2B2D31',
  fortFlag: '#F2C230',
  towerWall: '#1B2030',
  towerRoof: '#10131C',
  towerWindow: '#0D1018',
  towerWindowLit: '#FFD79A',
  towerWindowCool: '#9FD8FF',
  neons: ['#22E6FF', '#FF3DC8', '#FFB02E'],
  ringBase: '#2A2F3E',
  silverGrass: '#E3D9B4',
  silverGrassStem: '#A9A070',
  rock: '#5C5F66',
  domeTower: '#B9BCC2',
  dome: '#F4F6F8',
  ventMound: '#6E6A5C',
  steam: '#FFFFFF',
  // Unlit white: what an instance's own colour or a glow map multiplies
  glow: '#FFFFFF',
} as const

/**
 * The race room's waiting room backdrop (2026-11-21, src/kart/lobby/LobbyBackdrop.tsx): drawn over
 * the track's own sky (kartThemes), our own. Stars and the moon's halo at night, clouds by day, the
 * lit windows of the skyline, and the track's outline glowing across the foot of it
 */
export const kartLobby = {
  star: '#FFFFFF',
  cloud: '#FFFFFF',
  windowLit: '#FFC66B',
  skylineDay: '#3B4A63',
  skylineNight: '#120F2E',
  hillsDay: '#5C7A6A',
  hillsNight: '#231E47',
  trackGlow: '#FFFFFF',
} as const

/**
 * 2026-11-22 (docs/ARCHITECTURE.md §4.73): the podium after a race (src/kart/ceremony/): the three
 * steps (winner, second, third), the stage, the lights that sweep it and the trophy. Also the name
 * plates' medal colours over it (2D, read from here as the 3D's are)
 */
export const kartPodium = {
  steps: ['#E8B931', '#C9D1DC', '#C77B3A'],
  stepSide: '#1B2238',
  floor: '#10152A',
  sky: '#070A16',
  lights: ['#FF3B6B', '#2EC4F1', '#FFD23F'],
  spot: '#FFF4D6',
  trophy: '#F2C94C',
} as const
