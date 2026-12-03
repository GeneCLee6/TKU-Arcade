// 2026-11-23: the editor's templates, tracks to start from rather than a blank page. Each is an
// ordinary spec of ordinary pieces (shared/kart/editor/spec.ts), original to this game, and legal as
// it stands (tests/kart/editorTemplates.test.ts builds each one as the server would). Each shows
// one thing the library can do: a plain ring, S-bends, a figure of eight over itself, a bypass with
// a jump and a plateau, the moving obstacles, a banked speedway.
import {
  boomPiece,
  jump,
  overpass,
  slope,
  sliderPiece,
  straight,
  turn,
  type TrackSpec,
} from '../../../shared/kart/editor/spec.ts'
import type { KartEditorKey } from '../../../shared/kart/i18n.editor.ts'

export interface Template {
  readonly id: string
  readonly name: KartEditorKey
  readonly about: KartEditorKey
  /** How hard it drives, 1 to 3: the card shows it as pips */
  readonly level: 1 | 2 | 3
  make(): TrackSpec
}

export const TEMPLATES: readonly Template[] = [
  {
    id: 'ring',
    name: 'kart.editor.template.ring',
    about: 'kart.editor.template.ringAbout',
    level: 1,
    make: () => ({
      name: '',
      theme: 'day',
      pieces: [
        straight(160, 40, { boxes: true }),
        turn(90, 80, 40),
        straight(120, 40),
        turn(90, 80, 40),
        straight(320, 40, { pad: 'middle' }),
        turn(90, 80, 40),
        straight(120, 40),
        turn(90, 80, 40),
        straight(160, 40),
      ],
    }),
  },
  {
    id: 'esses',
    name: 'kart.editor.template.esses',
    about: 'kart.editor.template.essesAbout',
    level: 2,
    make: () => ({
      name: '',
      theme: 'campus',
      pieces: [
        straight(140, 36, { boxes: true }),
        turn(-40, 90),
        turn(80, 90),
        turn(-40, 90),
        straight(60),
        turn(90, 70),
        straight(140, 36, { pad: 'left' }),
        turn(90, 70),
        straight(60),
        turn(40, 90),
        turn(-80, 90),
        turn(40, 90),
        straight(140),
        turn(90, 70),
        straight(140, 36, { boxes: true }),
        turn(90, 70),
      ],
    }),
  },
  {
    id: 'eight',
    name: 'kart.editor.template.eight',
    about: 'kart.editor.template.eightAbout',
    level: 2,
    make: () => ({
      name: '',
      theme: 'night',
      pieces: [
        overpass(240, 5, 36),
        turn(270, 120, 36, { bank: 8 }),
        overpass(240, -5, 36),
        turn(-270, 120, 36, { bank: 8 }),
      ],
    }),
  },
  {
    id: 'plateau',
    name: 'kart.editor.template.plateau',
    about: 'kart.editor.template.plateauAbout',
    level: 3,
    make: () => ({
      name: '',
      theme: 'sunset',
      pieces: [
        straight(120, 40, { boxes: true }),
        turn(90, 80, 40),
        slope(100, 10, 40),
        straight(80, 40, { pad: 'middle' }),
        slope(100, -10, 40),
        turn(90, 80, 40),
        straight(80, 40),
        straight(80, 40),
        straight(80, 40),
        turn(90, 80, 40),
        jump(120, 2.5, 40),
        straight(160, 40),
        turn(90, 80, 40),
        straight(120, 40),
      ],
      bypasses: [{ from: 6, to: 8, side: 1, offset: 60, width: 18, feature: 'jump' }],
    }),
  },
  {
    id: 'obstacles',
    name: 'kart.editor.template.obstacles',
    about: 'kart.editor.template.obstaclesAbout',
    level: 3,
    make: () => ({
      name: '',
      theme: 'campus',
      pieces: [
        straight(160, 40, { boxes: true }),
        turn(90, 80, 40),
        boomPiece(100, 40, 'full', 8, 0),
        turn(90, 80, 40),
        straight(40, 40),
        boomPiece(100, 40, 'left', 6, 0),
        straight(40, 40),
        boomPiece(100, 40, 'right', 6, 3),
        straight(40, 40),
        turn(90, 80, 40),
        sliderPiece(100, 40, 6, 0),
        turn(90, 80, 40),
        straight(160, 40),
      ],
    }),
  },
  {
    id: 'speedway',
    name: 'kart.editor.template.speedway',
    about: 'kart.editor.template.speedwayAbout',
    level: 1,
    make: () => ({
      name: '',
      theme: 'sunset',
      pieces: [
        straight(200, 44, { boxes: true }),
        turn(180, 110, 44, { bank: 12 }),
        straight(400, 44, { pad: 'middle' }),
        turn(180, 110, 44, { bank: 12 }),
        straight(200, 44),
      ],
    }),
  },
]

export const templateById = (id: string): Template | undefined =>
  TEMPLATES.find((template) => template.id === id)
