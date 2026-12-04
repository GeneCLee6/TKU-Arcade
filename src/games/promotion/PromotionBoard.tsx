import {
  memo,
  useMemo,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import styled, { keyframes } from 'styled-components'
import {
  BOARD,
  END_CELL,
  FACES,
  START_CELL,
  getCell,
  type Face,
} from '../../../shared/games/promotion/board.ts'
import { knobOf } from '../../../shared/games/promotion/departments.ts'
import { promotionScreenMessages } from '../../../shared/games/promotion/i18n.screen.ts'
import { VisuallyHidden } from '../../components/VisuallyHidden.ts'
import { registerMessages, type Translate } from '../../i18n/t.ts'
import { useT } from '../../i18n/useT.ts'
import { promotionBoard as paint } from '../../styles/promotionTokens.ts'
import { color, font, seatColor } from '../../styles/tokens.ts'
import { arcControl, arcPoints, cellNameLines, centre, piecePoints, type Point } from './boardGeometry.ts'
import { PLAQUE_HEIGHT, type BlockBox, type BoardLayout, type CellBox } from './boardLayout.ts'
import { loadBoardFont } from './boardFont.ts'
import { cellForKey } from './boardKeys.ts'
import { artHref, knobStyle, rankArtOf, rankArtSize } from './rankArt.ts'
import { MOVE_MS } from './playbackTimes.ts'

// The board's own strings (plaques, seals) and the rest of the screen's, cell and rank names among
// them: they load with the game's screen, not with the site (D4)
registerMessages(promotionScreenMessages)

export interface BoardPiece {
  seat: number
  cell: string
  /** A person's initial, or their seat's number if nobody sits there now */
  mark: string
}

export interface PieceFlight {
  seat: number
  from: string
  to: string
  demoted: boolean
}

export interface PromotionBoardProps {
  layout: BoardLayout
  pieces: readonly BoardPiece[]
  /** The seat to mark as about to move, or moving */
  activeSeat: number | null
  /** The cell being explained: it is outlined, and where each result leads from it is marked */
  selected: string | null
  onSelect(cell: string): void
  /** The piece in the air: `pieces` already has it where it lands */
  flight: PieceFlight | null
  reducedMotion: boolean
  /** How wide the board is drawn, as CSS; without one it fills the width it is given */
  width?: string
  /**
   * The board is drawn small (a phone, or a small window with the whole board on it): names grow to
   * fill their cells and the seals lose their words, which would be too small to read anyway. The
   * watermark, the hat button and the details still tell the rank
   */
  dense?: boolean
}

/** `url(#…)` of the board's gradients: lacquer, rice paper, gold and the shine on round things */
type Paints = Record<'l' | 'p' | 'g' | 's', string>

/**
 * The board (e3-t04, e3-t08): an original drawing of a lacquered sheet, the offices in departments,
 * with the pieces over them. It only shows `view`.
 */
export function PromotionBoard({
  layout,
  pieces,
  activeSeat,
  selected,
  onSelect,
  flight,
  reducedMotion,
  width,
  dense = false,
}: PromotionBoardProps) {
  const t = useT()
  // The brush face is asked for with the drawing that uses it (2026-11-23: not the screen's first load)
  useEffect(loadBoardFont, [])
  const points = piecePoints(pieces, layout)
  const flown = flight && !reducedMotion ? flightPath(flight, pieces, layout) : null
  const hintId = useId()
  // Unique to this board, so that two boards on one page never share gradients
  const prefix = `pb${useId().replace(/\W/g, '')}`
  // 2026-11-30 (docs/BOARD-PERF.md §3.2): made once, so that the memoised gradients and cells keep
  // their props and sit out a move, a roll's playback or a chat message. New objects every render
  // had all of the board's cells drawn again each time
  const { ids, paints } = useMemo(() => paintIds(prefix), [prefix])
  const here = pieces.find((piece) => piece.seat === activeSeat)?.cell ?? null

  return (
    <>
      <VisuallyHidden id={hintId}>{t('board.keyboardHint')}</VisuallyHidden>
      <BoardFrame data-board-frame="" style={{ width: width ?? '100%' }}>
        <Svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          style={{ width: '100%' }}
          role="group"
          aria-label={t('games.promotion.ui.boardLabel', { count: BOARD.length })}
          aria-describedby={hintId}
        >
          <Gradients ids={ids} />
          <Frame layout={layout} lacquer={paints.l} />
          <Cells
            layout={layout}
            selected={selected}
            here={here}
            hereSeat={activeSeat}
            onSelect={onSelect}
            paints={paints}
            dense={dense}
          />
          {flown && flight && (
            <FlightLine
              d={flown.d}
              pathLength={1}
              stroke={flight.demoted ? paint.face.zang : seatColor(flight.seat)}
            />
          )}
          {pieces.map((piece) => (
            <Piece
              key={piece.seat}
              piece={piece}
              point={points.get(piece.seat)}
              trail={flown && flight?.seat === piece.seat ? flown.trail : null}
              reducedMotion={reducedMotion}
              sheen={paints.s}
            />
          ))}
        </Svg>
        <Marks layout={layout} selected={selected} />
        {/* 2026-11-30 (docs/BOARD-PERF.md §3.5): the pulsing ring of whose turn it is, over the board
            and out of its drawing. Inside it, every frame of the pulse laid out and drew all of the
            board again (three quarters of a slowed phone's time while the game waits on a roll);
            here the pulse and the moves are transforms of a box of its own, the compositor's */}
        {activeSeat !== null && points.get(activeSeat) && (
          <RingLayer>
            <Ring
              key={activeSeat}
              point={points.get(activeSeat) as Point}
              boardWidth={layout.width}
              trail={flown && flight?.seat === activeSeat ? flown.trail : null}
              reducedMotion={reducedMotion}
            />
          </RingLayer>
        )}
      </BoardFrame>
    </>
  )
}

function flightPath(
  flight: PieceFlight,
  pieces: readonly BoardPiece[],
  layout: BoardLayout,
): { d: string; trail: Point[] } | null {
  // Where the piece stood before it left: its share of the cell, with it still there
  const before = pieces.map((piece) =>
    piece.seat === flight.seat ? { seat: piece.seat, cell: flight.from } : piece,
  )
  const from = piecePoints(before, layout).get(flight.seat)
  const to = piecePoints(pieces, layout).get(flight.seat)
  if (!from || !to) return null
  const control = arcControl(from, to)
  return {
    d: `M ${from.x} ${from.y} Q ${control.x} ${control.y} ${to.x} ${to.y}`,
    trail: arcPoints(from, to, 16),
  }
}

/** A radial gradient: [offset, colour, opacity] stops from its centre out */
const radial = (id: string, cx: string, cy: string, stops: [number, string, number?][]) => (
  <radialGradient id={id} cx={cx} cy={cy} r="110%">
    {stops.map(([offset, stop, opacity = 1]) => (
      <stop key={offset} offset={offset} stopColor={stop} stopOpacity={opacity} />
    ))}
  </radialGradient>
)

const Gradients = memo(function Gradients({ ids }: { ids: Paints }) {
  return (
    <defs>
      {radial(ids.l, '50%', '0%', [
        [0, paint.lacquerHi],
        [0.55, paint.lacquer],
        [1, paint.lacquerDeep],
      ])}
      {radial(ids.p, '30%', '20%', [
        [0, paint.paperHi],
        [0.6, paint.paper],
        [1, paint.paperShade],
      ])}
      {radial(ids.g, '50%', '25%', [
        [0, paint.endHi],
        [0.52, paint.end],
        [1, paint.endDeep],
      ])}
      {radial(ids.s, '35%', '28%', [
        [0, paint.sheen, 0.9],
        [0.18, paint.sheen, 0.35],
        [0.5, paint.sheen, 0],
        [0.9, paint.shade, 0.45],
      ])}
    </defs>
  )
})

/** The lacquered sheet with its gold trim, and each department's panel and plaque */
const Frame = memo(function Frame({ layout, lacquer }: { layout: BoardLayout; lacquer: string }) {
  const t = useT()
  const { width, height } = layout
  return (
    <g aria-hidden="true">
      <rect width={width} height={height} rx={10} fill={lacquer} stroke={paint.gold} strokeWidth={6} />
      <rect
        x={11}
        y={11}
        width={width - 22}
        height={height - 22}
        rx={4}
        fill="none"
        stroke={paint.goldDeep}
        strokeWidth={1.5}
      />
      {layout.blocks.map((block) => (
        <Department key={block.id} block={block} name={t(`games.promotion.dept.${block.id}`)} />
      ))}
    </g>
  )
})

function Department({ block, name }: { block: BlockBox; name: string }) {
  const latin = /[a-z]/i.test(name)
  const size = latin ? 15 : 19
  // Spaced out like carved characters; the space after the last one is taken back by moving over
  const spacing = latin ? 1.5 : size * 0.45
  const length = [...name].length
  const width = Math.min(block.width - 24, length * (spacing + (latin ? size * 0.58 : size)) + 40)
  const x = block.plaqueX - width / 2
  const y = block.plaqueY - PLAQUE_HEIGHT / 2
  return (
    <>
      <rect
        x={block.x}
        y={block.y}
        width={block.width}
        height={block.height}
        rx={4}
        fill={paint.block}
        fillOpacity={0.25}
        stroke={paint.gold}
        strokeOpacity={0.45}
      />
      <rect
        x={x}
        y={y}
        width={width}
        height={PLAQUE_HEIGHT}
        rx={2}
        fill={paint.plaque}
        stroke={paint.gold}
      />
      <rect
        x={x - 4}
        y={y - 4}
        width={width + 8}
        height={PLAQUE_HEIGHT + 8}
        rx={3}
        fill="none"
        stroke={paint.goldDeep}
        strokeWidth={1.5}
      />
      <Ink
        x={block.plaqueX + spacing / 2}
        y={block.plaqueY + 1}
        fill={paint.onPlaque}
        style={{ fontSize: size, letterSpacing: spacing }}
        textLength={width < 80 ? width - 16 : undefined}
        lengthAdjust="spacingAndGlyphs"
      >
        {name}
      </Ink>
    </>
  )
}

/** Which cells the selected one leads to, and on which results */
function destinations(selected: string | null): Map<string, Face[]> {
  const found = new Map<string, Face[]>()
  if (!selected || selected === END_CELL) return found
  const { moves } = getCell(selected)
  for (const face of FACES) found.set(moves[face], [...(found.get(moves[face]) ?? []), face])
  return found
}

// Apart from the pieces: 79 cells need no new drawing each time a piece moves
const Cells = memo(function Cells({
  layout,
  selected,
  here,
  hereSeat,
  onSelect,
  paints,
  dense,
}: {
  layout: BoardLayout
  selected: string | null
  here: string | null
  hereSeat: number | null
  onSelect(cell: string): void
  paints: Paints
  dense: boolean
}) {
  const t = useT()
  const group = useRef<SVGGElement>(null)
  // One Tab stop for the 79 cells: the cell in focus, or else the one being shown, so that coming
  // back to the board lands on what the game is about right now
  const [focused, setFocused] = useState<string | null>(null)
  const tabStop = focused ?? selected ?? START_CELL
  // 2026-11-30 (docs/BOARD-PERF.md §3.2): each cell memoised, so that picking a cell renders again
  // only the old and the new selection (aria-pressed, the Tab stop), not all 79. 2026-12-02 (§8):
  // what picking one changes in the drawing is in `Marks`, a layer of its own

  const onKeyDown = useCallback(
    (event: KeyboardEvent, id: string) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        if (!event.repeat) onSelect(id)
        return
      }
      const next = cellForKey(layout, id, event.key)
      if (next === null) return
      event.preventDefault()
      group.current?.querySelector<SVGGElement>(`[data-cell="${next}"]`)?.focus()
    },
    [layout, onSelect],
  )

  return (
    <g ref={group}>
      {layout.cells.map((box) => (
        <Cell
          key={box.id}
          box={box}
          selected={box.id === selected}
          // The selection's own outline is drawn over this one, in `Marks`
          outline={box.id === here && hereSeat !== null ? seatColor(hereSeat) : null}
          tabStop={box.id === tabStop}
          onSelect={onSelect}
          onKeyDown={onKeyDown}
          onFocusCell={setFocused}
          paints={paints}
          dense={dense}
          t={t}
        />
      ))}
    </g>
  )
})

const Cell = memo(function Cell({
  box,
  selected,
  outline,
  tabStop,
  onSelect,
  onKeyDown,
  onFocusCell,
  paints,
  dense,
  t,
}: {
  box: CellBox
  selected: boolean
  outline: string | null
  tabStop: boolean
  onSelect(cell: string): void
  onKeyDown(event: KeyboardEvent, id: string): void
  onFocusCell(cell: string | null): void
  paints: Paints
  dense: boolean
  t: Translate
}) {
  const full = t(`games.promotion.cell.${box.id}`)
  const end = box.id === END_CELL
  const { x, y, width, height } = box
  return (
    <CellGroup
      role="button"
      aria-pressed={selected}
      tabIndex={tabStop ? 0 : -1}
      onClick={() => onSelect(box.id)}
      onKeyDown={(event) => onKeyDown(event, box.id)}
      onFocus={() => onFocusCell(box.id)}
      onBlur={() => onFocusCell(null)}
      data-cell={box.id}
    >
      <title>{full}</title>
      {/* The focus ring sits on the lacquer around the cell, in a colour neither the
          selection nor any seat uses. The browser's outline round an SVG group is unreliable */}
      <rect
        data-ring=""
        x={x - 5}
        y={y - 5}
        width={width + 10}
        height={height + 13}
        rx={6}
        fill="none"
        strokeWidth={6}
      />
      {/* A raised tile: its edge below, then the paper (or the gold of the end) */}
      <rect x={x} y={y + 3} width={width} height={height} rx={3} fill={paint.drop} />
      <rect
        x={x}
        y={y}
        width={width}
        height={height}
        rx={3}
        fill={end ? paints.g : paints.p}
        stroke={paint.edge}
      />
      {end ? (
        <EndCell box={box} t={t} full={full} />
      ) : (
        <Tile box={box} full={full} t={t} sheen={paints.s} dense={dense} />
      )}
      {outline && (
        <rect
          x={x + 1.5}
          y={y + 1.5}
          width={width - 3}
          height={height - 3}
          rx={3}
          fill="none"
          stroke={outline}
          strokeWidth={4}
        />
      )}
    </CellGroup>
  )
})

/**
 * An office's paper: the faint watermark of its rank (e3-t11), its hat button, its rank's seal and
 * its name
 */
function Tile({
  box,
  full,
  t,
  sheen,
  dense,
}: {
  box: CellBox
  full: string
  t: Translate
  sheen: string
  dense: boolean
}) {
  const { rank } = getCell(box.id)
  const knob = knobOf(rank)
  const { lines, latin } = cellNameLines(full)
  const size = (latin ? 16 : 21) * (dense ? 1.3 : 1)
  const gap = size * 1.1
  // Clear of the seal on the right when the name is in Chinese; Latin seals are short and flat
  const middleX = box.x + (latin || dense ? box.width / 2 : box.width / 2 - 7)
  const middleY = box.y + Math.min(box.height / 2 - 2, 42)
  const room = box.width - (dense ? 8 : latin ? 14 : 30)
  const art = rankArtOf(box.id)
  const artSize = rankArtSize(rank) * box.height
  return (
    <>
      {/* Faint, behind the name: tells the rank at a glance, never the only way to tell */}
      {art && (
        <use
          href={artHref(art)}
          x={box.x + (box.width - artSize) / 2}
          y={box.y + (box.height - artSize) / 2}
          width={artSize}
          height={artSize}
          color={paint.ink}
          opacity={0.22}
          style={knobStyle(rank)}
        />
      )}
      {knob && (
        <>
          <circle
            cx={box.x + 12}
            cy={box.y + 12}
            r={5.5}
            fill={paint.knob[knob]}
            stroke={paint.ink}
            strokeOpacity={0.45}
          />
          <circle cx={box.x + 12} cy={box.y + 12} r={5.5} fill={sheen} />
        </>
      )}
      <Seal box={box} text={dense ? '' : t(`games.promotion.seal.${rank}`)} />
      {lines.map((line, at) => {
        const wide = line.length * size * (latin ? 0.56 : 1) > room
        return (
          <Ink
            key={at}
            x={middleX}
            y={middleY + (at - (lines.length - 1) / 2) * gap}
            fill={paint.ink}
            style={{ fontSize: size }}
            textLength={wide ? room : undefined}
            lengthAdjust={wide ? 'spacingAndGlyphs' : undefined}
          >
            {line}
          </Ink>
        )
      })}
    </>
  )
}

/**
 * The rank as a red seal in the corner, tilted a little as a stamp is: upright characters in
 * Chinese, a short flat tag in English
 */
function Seal({ box, text }: { box: CellBox; text: string }) {
  const latin = /[a-z]/i.test(text)
  const lines = latin ? [text] : [...text]
  const width = latin ? text.length * 5.6 + 8 : 14
  // No words, on a board drawn too small for them: a red mark where the seal is
  const height = latin ? 15 : lines.length * 11.5 + 6
  const x = box.x + box.width - width - 4
  const y = box.y + 5
  return (
    <g transform={latin ? undefined : `rotate(3 ${x + 7} ${y + height / 2})`}>
      <rect x={x} y={y} width={width} height={height} fill={paint.seal} stroke={paint.onSeal} strokeOpacity={0.35} strokeWidth={0.8} />
      {lines.map((line, at) => (
        <Ink key={at} x={x + width / 2} y={y + (latin ? 8 : 3 + (at + 0.5) * 11.5)} fill={paint.onSeal} style={{ fontSize: latin ? 9.5 : 10.5 }}>
          {line}
        </Ink>
      ))}
    </g>
  )
}

/** The end of the game: gold, a gateway, its name and the rule that ends the game */
function EndCell({ box, t, full }: { box: CellBox; t: Translate; full: string }) {
  const { lines, latin } = cellNameLines(full)
  const { x } = centre(box)
  const nameY = box.y + box.height * 0.47
  const top = box.y + 12
  return (
    <>
      <rect
        x={box.x + 5}
        y={box.y + 5}
        width={box.width - 10}
        height={box.height - 10}
        rx={2}
        fill="none"
        stroke={paint.onEnd}
        strokeOpacity={0.5}
        strokeWidth={1.5}
      />
      {/* A gateway (rankArt.svg): a roof, two beams' ends and four posts */}
      <use href={artHref('gate')} x={x - 40} y={top - 1} width={80} height={28} color={paint.onEnd} opacity={0.8} />
      <Ink
        x={x + (latin ? 0 : 7)}
        y={nameY}
        fill={paint.onEnd}
        style={{ fontSize: latin ? 34 : 44, letterSpacing: latin ? 2 : 14 }}
      >
        {lines.join(' ')}
      </Ink>
      <Ink x={x} y={nameY + 34} fill={paint.onEnd} style={{ fontSize: 15, letterSpacing: 2 }}>
        {t('games.promotion.end.motto')}
      </Ink>
    </>
  )
}

const BADGE = 20

/**
 * 2026-12-02 (docs/BOARD-PERF.md §8): what picking a cell changes in the drawing (its outline, and
 * the stamps on where each result leads) on a layer of its own over the board, at the board's
 * coordinates, so that a pick or a close paints this layer and not the whole board. It says nothing
 * to a screen reader: the cells' aria-pressed does, as before
 */
const Marks = memo(function Marks({ layout, selected }: { layout: BoardLayout; selected: string | null }) {
  const t = useT()
  const spots = useMemo(() => stampSpots(destinations(selected), layout), [selected, layout])
  const box = selected ? layout.byId.get(selected) : undefined
  // 2026-12-03 (docs/BOARD-PERF.md §10): the outline and a stamp for each result always there,
  // hidden or moved, never added or taken out: a node in or out of the room is a recalculation of
  // the page's :has() rules, each a walk of the board's nodes (gone since §11, src/lib/pageFlags.ts)
  return (
    <MarksLayer viewBox={`0 0 ${layout.width} ${layout.height}`} aria-hidden="true" data-board-marks="">
      <rect
        x={box ? box.x + 1.5 : 0}
        y={box ? box.y + 1.5 : 0}
        width={box ? box.width - 3 : 0}
        height={box ? box.height - 3 : 0}
        rx={3}
        fill="none"
        stroke={paint.select}
        strokeWidth={4}
        visibility={box ? undefined : 'hidden'}
        data-selected-outline={box?.id}
      />
      {FACES.map((face) => (
        <Stamp key={face} face={face} spot={spots.get(face)} t={t} />
      ))}
    </MarksLayer>
  )
})

interface StampSpot {
  cell: string
  x: number
  y: number
}

/** Where each result's small coloured stamp goes on the cell it leads to, side by side */
function stampSpots(leadsTo: Map<string, Face[]>, layout: BoardLayout): Map<Face, StampSpot> {
  const spots = new Map<Face, StampSpot>()
  for (const [id, faces] of leadsTo) {
    const box = layout.byId.get(id)
    if (!box) continue
    const end = box.id === END_CELL
    const left = end ? box.x + (box.width - faces.length * (BADGE + 3)) / 2 : box.x + 6
    const y = box.y + box.height - BADGE - (end ? 30 : 5)
    faces.forEach((face, at) => spots.set(face, { cell: id, x: left + at * (BADGE + 3), y }))
  }
  return spots
}

/** One result's stamp on where it leads, hidden while nothing is picked */
function Stamp({ face, spot, t }: { face: Face; spot: StampSpot | undefined; t: Translate }) {
  const x = spot?.x ?? 0
  const y = spot?.y ?? 0
  return (
    <g
      visibility={spot ? undefined : 'hidden'}
      data-badge={spot ? face : undefined}
      data-badge-cell={spot?.cell}
    >
      <rect
        x={x}
        y={y}
        width={BADGE}
        height={BADGE}
        rx={2}
        fill={paint.face[face]}
        stroke={paint.ink}
        strokeOpacity={0.5}
      />
      <Ink x={x + BADGE / 2} y={y + BADGE / 2 + 0.5} fill={paint.onFace} style={{ fontSize: 14 }}>
        {t(`games.promotion.glyph.${face}`)}
      </Ink>
    </g>
  )
}

const PIECE_RADIUS = 14

function Piece({
  piece,
  point,
  trail,
  reducedMotion,
  sheen,
}: {
  piece: BoardPiece
  point: Point | undefined
  trail: Point[] | null
  reducedMotion: boolean
  sheen: string
}) {
  const ref = useRef<SVGGElement>(null)
  useFlight(ref, trail)

  if (!point) return null
  return (
    <PieceGroup
      ref={ref}
      $glide={!reducedMotion && !trail}
      style={{ transform: `translate(${point.x}px, ${point.y}px)` }}
      aria-hidden="true"
      data-seat={piece.seat}
    >
      {/* A domed disc: its shadow on the paper, the seat's colour, then the light on top */}
      <ellipse cx={1.5} cy={8} rx={PIECE_RADIUS} ry={8.5} fill={paint.shade} opacity={0.4} />
      <circle r={PIECE_RADIUS} style={{ fill: seatColor(piece.seat) }} stroke={paint.ink} strokeWidth={1.5} />
      <circle r={PIECE_RADIUS} fill={sheen} />
      <Ink style={{ fill: color.onSeat, fontSize: 15, fontFamily: 'inherit' }}>
        {piece.mark}
      </Ink>
    </PieceGroup>
  )
}

/**
 * A piece's flight along `trail`, on the element `ref` holds, each point as `to` makes it a transform.
 * The keyframes as text: a re-render in mid-air (someone's chat, someone leaving) is the same flight
 * and must not start it over
 */
function useFlight(
  ref: RefObject<Element | null>,
  trail: Point[] | null,
  to: (point: Point) => string = ({ x, y }) => `translate(${x}px, ${y}px)`,
): void {
  const frames = trail?.map(to).join('|') ?? null
  useLayoutEffect(() => {
    if (!frames || !ref.current?.animate) return undefined
    const animation = ref.current.animate(
      frames.split('|').map((transform) => ({ transform })),
      { duration: MOVE_MS, easing: 'ease-in-out' },
    )
    return () => animation.cancel()
  }, [ref, frames])
}

/** The turn ring's radius, and half the side of the square it is drawn in (its stroke inside) */
const RING_RADIUS = PIECE_RADIUS + 5
const RING_HALF = RING_RADIUS + 2

/**
 * The ring round the piece whose turn it is, where the piece is, gliding and flying with it: a box a
 * ring wide, moved by a transform in its own size (a percentage of it), so that it scales with the
 * board without measuring it
 */
function Ring({
  point,
  boardWidth,
  trail,
  reducedMotion,
}: {
  point: Point
  boardWidth: number
  trail: Point[] | null
  reducedMotion: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const at = useCallback(
    ({ x, y }: Point) =>
      `translate(${((x - RING_HALF) / (2 * RING_HALF)) * 100}%, ${((y - RING_HALF) / (2 * RING_HALF)) * 100}%)`,
    [],
  )
  useFlight(ref, trail, at)
  return (
    <RingSpot
      ref={ref}
      $glide={!reducedMotion && !trail}
      style={{ width: `${((2 * RING_HALF) / boardWidth) * 100}%`, transform: at(point) }}
    >
      <RingPulse aria-hidden="true" viewBox={`${-RING_HALF} ${-RING_HALF} ${2 * RING_HALF} ${2 * RING_HALF}`} $still={reducedMotion}>
        <TurnRing r={RING_RADIUS} />
      </RingPulse>
    </RingSpot>
  )
}

/** The board and the ring over it, one box */
const BoardFrame = styled.div`
  position: relative;
  max-width: none;
`

/** Over the board and under the turn's ring; its own compositing layer, so the board is not painted again */
const MarksLayer = styled.svg`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  will-change: transform;
`

const RingLayer = styled.div`
  position: absolute;
  inset: 0;
  pointer-events: none;
`

const RingSpot = styled.div<{ $glide: boolean }>`
  position: absolute;
  top: 0;
  left: 0;
  transition: ${(p) => (p.$glide ? 'transform 220ms ease-out' : 'none')};
`

const RingPulse = styled.svg<{ $still: boolean }>`
  display: block;
  width: 100%;
  height: auto;
  overflow: visible;
  animation: ${(p) => (p.$still ? 'none' : pulse)} 1200ms ease-in-out infinite;
`

const Svg = styled.svg`
  display: block;
  max-width: none;
  height: auto;
  user-select: none;
`

/** Every word on the board: centred on its point, in the brush face */
const Ink = styled.text`
  font-family: ${font.kai};
  font-weight: 700;
  text-anchor: middle;
  dominant-baseline: central;
  pointer-events: none;
`

// The ring drawn round the cell (data-ring) is the focus style: the browser's own outline round an
// SVG group, which some draw even after a click, is not
const CellGroup = styled.g`
  cursor: pointer;

  &&:focus,
  &&:focus-visible {
    outline: none;
  }

  &:focus-visible > [data-ring] {
    stroke: ${paint.focus};
  }
`

const draw = keyframes`
  from {
    stroke-dashoffset: 1;
  }
  to {
    stroke-dashoffset: 0;
  }
`

const FlightLine = styled.path`
  fill: none;
  stroke-width: 5;
  stroke-linecap: round;
  stroke-dasharray: 1;
  opacity: 0.8;
  pointer-events: none;
  animation: ${draw} ${MOVE_MS}ms ease-in-out both;
`

const PieceGroup = styled.g<{ $glide: boolean }>`
  pointer-events: none;
  transition: ${(p) => (p.$glide ? 'transform 220ms ease-out' : 'none')};
`

const pulse = keyframes`
  50% {
    transform: scale(1.22);
    opacity: 0.45;
  }
`

// Whose turn it is must not rest on the colour alone: there is a ring, and the words in the dock
const TurnRing = styled.circle`
  fill: none;
  stroke: ${paint.ink};
  stroke-width: 3.5;
`

/** The board's gradient ids and the paints that use them, unique to `prefix` */
function paintIds(prefix: string): { ids: Paints; paints: Paints } {
  const ids = { l: `${prefix}l`, p: `${prefix}p`, g: `${prefix}g`, s: `${prefix}s` }
  const paints = Object.fromEntries(
    Object.entries(ids).map(([key, id]) => [key, `url(#${id})`]),
  ) as Paints
  return { ids, paints }
}
