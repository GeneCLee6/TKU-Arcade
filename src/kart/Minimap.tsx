import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef } from 'react'
import styled from 'styled-components'
import type { Fork } from '../../shared/kart/branches.ts'
import { findCrossings } from '../../shared/kart/levels.ts'
import {
  besideObstacle,
  obstacleState,
  obstaclesOf,
  sliderCorners,
  type Obstacle,
  type ObstacleJson,
} from '../../shared/kart/obstacles.ts'
import { trackBounds, type Gate, type RoadPoint } from '../../shared/kart/track.ts'
import type { Wall } from '../../shared/kart/walls.ts'
import type { KartMessageKey } from '../../shared/kart/i18n.ts'
import type { MessageParams } from '../i18n/t.ts'
import { color } from '../styles/tokens.ts'
import { kartScene, obstacleScene } from '../styles/kartTokens.ts'
import { canvasColor, lookVersion, onLookChange } from './ui/canvasColor.ts'

/** Moves the car's marker without a React render: the loop calls it every frame */
export interface MinimapHandle {
  /**
   * `tick` (2026-11-23): the race clock, steps since GO, by which the moving obstacles are drawn
   * down or up, held or sliding; left out, they stay as they were last drawn
   */
  place(x: number, z: number, heading: number, nextGate: number, tick?: number): void
  /** 2026-11-18: where the other karts are (those in `dots`), every frame */
  others?(karts: readonly { readonly seat: number; readonly x: number; readonly z: number }[]): void
}

interface MinimapProps {
  t: (key: KartMessageKey, params?: MessageParams) => string
  road: readonly RoadPoint[]
  gates: readonly Gate[]
  /** Walls on the road beyond its kerbs (N2: the old street's stall island), drawn over it */
  walls?: readonly Wall[]
  /**
   * 2026-11-18, a team race: a dot for each other kart, in its team's colour, moved by the handle's
   * `others`. Left out, only this kart is on the map
   */
  dots?: readonly { readonly seat: number; readonly fill: string }[]
  /**
   * 2026-11-20: the track's branches (shared/kart/branches.ts), each drawn as a road of its own, and
   * the next gate's stand-in on each marked with it
   */
  forks?: readonly Fork[]
  /**
   * 2026-11-23 (#143): the track's moving obstacles (shared/kart/obstacles.ts): each barrier's line
   * and each container where it is, coloured by what it is doing at the race clock `place` is given
   */
  obstacles?: readonly ObstacleJson[]
}

/** Room around the road, metres */
const MARGIN = 6
/** 2026-12-23 (docs/KART-PERF.md §62): no dots, one list for every render (a new `[]` made the handle anew) */
const NO_DOTS: NonNullable<MinimapProps['dots']> = []

/**
 * The track from above (e8-t09), drawn from the same JSON the physics drives on: the road at its
 * width, the finish line, the next gate, and the car. North is -z, up the screen, like the track's
 * own coordinates; it does not turn with the car.
 */
export const Minimap = forwardRef<MinimapHandle, MinimapProps>(function Minimap(
  { t, road, gates, walls = [], dots = NO_DOTS, forks, obstacles: obstacleList },
  ref,
) {
  const obstacles = useMemo(
    () => obstaclesOf({ road, ...(obstacleList ? { obstacles: obstacleList } : {}) }),
    [road, obstacleList],
  )
  const obstacleLayer = useRef<SVGGElement>(null)
  const box = useMemo(() => trackBounds({ road, forks }), [road, forks])
  const moving = useRef<HTMLCanvasElement>(null)
  const forkPaths = useMemo(
    () =>
      (forks ?? []).map((fork) => ({
        d: `M${fork.path.map((point) => `${point.x.toFixed(1)} ${point.z.toFixed(1)}`).join('L')}`,
        width: fork.path.reduce((sum, point) => sum + point.width, 0) / fork.path.length,
      })),
    [forks],
  )
  // What moves (2026-12-08, docs/KART-PERF.md §35): the car, the next gate and the other karts' dots,
  // drawn on the canvas over the map, not moved in the DOM
  const state = useRef<Moving>(freshMoving())
  const path = useMemo(
    () => `M${road.map((point) => `${point.x.toFixed(1)} ${point.z.toFixed(1)}`).join('L')}Z`,
    [road],
  )
  const width = road.reduce((sum, point) => sum + point.width, 0) / Math.max(1, road.length)
  // 2026-11-22 (shared/kart/levels.ts): where the road runs over itself, the stretch on top drawn
  // again over the one beneath, edged, so that the map shows which goes over
  const overpasses = useMemo(() => {
    const crossings = findCrossings(road, [])
    const count = road.length
    return crossings.map((crossing) => {
      const near = (index: number) => {
        const point = road[((index % count) + count) % count]!
        return Math.hypot(point.x - crossing.x, point.z - crossing.z) < crossing.reach + 12
      }
      let first = crossing.upper
      while (near(first - 1) && crossing.upper - first < count) first--
      let last = crossing.upper + 1
      while (near(last + 1) && last - crossing.upper < count) last++
      const points = Array.from({ length: last - first + 1 }, (_, k) => road[(((first + k) % count) + count) % count]!)
      return `M${points.map((point) => `${point.x.toFixed(1)} ${point.z.toFixed(1)}`).join('L')}`
    })
  }, [road])

  const viewBox = useMemo(
    () => [
      box.minX - MARGIN,
      box.minZ - MARGIN,
      box.maxX - box.minX + 2 * MARGIN,
      box.maxZ - box.minZ + 2 * MARGIN,
    ],
    [box],
  )
  // The canvas's backing store follows its box (the map is smaller on a phone held sideways) at the
  // screen's pixels, so that the arrow is as sharp as the SVG it replaced
  useEffect(() => {
    const canvas = moving.current
    if (!canvas || typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(([entry]) => {
      const ratio = window.devicePixelRatio || 1
      const css = entry?.contentRect.width ?? 0
      const width = Math.round(css * ratio)
      const height = Math.round((entry?.contentRect.height ?? 0) * ratio)
      // Half a CSS pixel on the map, in metres: what moves is drawn again only as it moves that far
      state.current.step = css > 0 ? (0.5 * ACROSS(viewBox)) / css : SUBPIXEL
      if (width === canvas.width && height === canvas.height) return
      canvas.width = width
      canvas.height = height
      state.current.drawn = ''
      drawMoving(canvas, state.current, viewBox)
    })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [viewBox])
  // 2026-12-22 (§52): the dots' colours are the page's (a team's token): drawn again in the new ones
  // when the theme or the system's changes
  useEffect(
    () =>
      onLookChange(() => {
        if (moving.current) drawMoving(moving.current, state.current, viewBox)
      }),
    [viewBox],
  )

  useImperativeHandle(ref, () => {
    // A new handle (new gates or forks) draws everything once again
    const now = state.current
    now.drawn = ''
    now.pose = ''
    now.gate = -1
    // 2026-12-22 (§52): the dots of karts no longer listed (the broadcast's map turned off) taken off
    for (const seat of [...now.dots.keys()]) {
      if (!dots.some((dot) => dot.seat === seat)) now.dots.delete(seat)
    }
    // The car, the gate and the dots may all change in one frame (a spectator's `place`, then its
    // `others`): drawn once, after the frame's callback, and at most every DRAW_GAP ms (each new
    // picture is a texture for the compositor to take on); a change held back is drawn by the
    // first `place` (every frame) after the gap
    const redraw = () => {
      if (now.queued) return
      if (performance.now() - now.drawnAt < DRAW_GAP) {
        now.held = true
        return
      }
      now.queued = true
      now.held = false
      queueMicrotask(() => {
        now.queued = false
        if (moving.current && drawMoving(moving.current, now, viewBox)) now.drawnAt = performance.now()
      })
    }
    return {
      place(x, z, heading, nextGate, tick) {
        if (now.held) redraw()
        if (tick !== undefined && obstacleLayer.current) drawObstacles(obstacleLayer.current, obstacles, tick)
        // Snapped to half a pixel and six degrees: a kart at speed crosses a pixel of the map in
        // several frames, and a canvas drawn again is a new picture for the compositor to take on
        const at = { x: snap(x, now.step), z: snap(z, now.step), degrees: snap((heading * 180) / Math.PI, TURN) }
        const pose = `${at.x.toFixed(1)} ${at.z.toFixed(1)} ${at.degrees.toFixed(0)}`
        if (pose !== now.pose) {
          now.pose = pose
          now.car = at
          if (moving.current) (moving.current as PoseHolder).kartPose = pose
          redraw()
        }
        // The next gate only changes as one is passed
        if (nextGate === now.gate) return
        now.gate = nextGate
        const gate = gates[nextGate]
        now.lines = gate ? [gate] : []
        for (const fork of forks ?? []) {
          const at = nextGate - fork.first
          const line = at >= 0 && at < fork.count ? fork.gates[at] : undefined
          if (line) now.lines.push(line)
        }
        redraw()
      },
      others(karts) {
        for (const kart of karts) {
          const fill = dots.find((dot) => dot.seat === kart.seat)?.fill
          if (fill === undefined) continue
          const x = snap(kart.x, now.step)
          const z = snap(kart.z, now.step)
          const last = now.dots.get(kart.seat)
          if (last && last.x === x && last.z === z && last.fill === fill) continue
          now.dots.set(kart.seat, { x, z, fill })
          redraw()
        }
        // (and of those no longer in the race's list: gone, or now the one followed)
        for (const seat of now.dots.keys()) {
          if (karts.some((kart) => kart.seat === seat)) continue
          now.dots.delete(seat)
          redraw()
        }
      },
    }
  }, [gates, forks, obstacles, viewBox, dots])

  const finish = gates[0]
  return (
    <Frame role="img" aria-label={t('kart.hud.minimap')} data-testid="kart-minimap">
      <svg viewBox={viewBox.join(' ')} preserveAspectRatio="xMidYMid meet">
        <path
          d={path}
          fill="none"
          stroke={kartScene.road}
          strokeWidth={width}
          strokeLinejoin="round"
        />
        {forkPaths.map((fork, index) => (
          <path
            key={index}
            d={fork.d}
            fill="none"
            stroke={kartScene.road}
            strokeWidth={fork.width}
            strokeLinejoin="round"
            data-testid="kart-minimap-branch"
          />
        ))}
        <path
          d={path}
          fill="none"
          stroke={kartScene.roadLine}
          strokeWidth={1.5}
          strokeDasharray="6 6"
        />
        {overpasses.map((d, index) => (
          <g key={index} data-testid="kart-minimap-overpass">
            <path d={d} fill="none" stroke={kartScene.nose} strokeWidth={width + 6} />
            <path d={d} fill="none" stroke={kartScene.road} strokeWidth={width} />
            <path
              d={d}
              fill="none"
              stroke={kartScene.roadLine}
              strokeWidth={1.5}
              strokeDasharray="6 6"
            />
          </g>
        ))}
        {walls.map((wall, index) => (
          <line
            key={index}
            x1={wall.ax}
            y1={wall.az}
            x2={wall.bx}
            y2={wall.bz}
            stroke={kartScene.barrier}
            strokeWidth={4}
            strokeLinecap="round"
          />
        ))}
        {obstacles.length > 0 && (
          <g ref={obstacleLayer}>
            {obstacles.map((obstacle, index) => {
              const look = obstacleLook(obstacle, 0)
              return obstacle.json.kind === 'boom' ? (
                <line
                  key={index}
                  {...boomLine(obstacle)}
                  stroke={look.color}
                  strokeWidth={look.width}
                  strokeLinecap="round"
                  data-obstacle={index}
                  data-state={look.state}
                  data-testid="kart-minimap-obstacle"
                />
              ) : (
                <path
                  key={index}
                  d={sliderPath(obstacle, 0)}
                  fill={look.color}
                  stroke={kartScene.nose}
                  strokeWidth={1}
                  data-obstacle={index}
                  data-state={look.state}
                  data-testid="kart-minimap-obstacle"
                />
              )
            })}
          </g>
        )}
        {finish && (
          <line
            x1={finish.ax}
            y1={finish.az}
            x2={finish.bx}
            y2={finish.bz}
            stroke={kartScene.finish}
            strokeWidth={3}
          />
        )}
      </svg>
      {/*
        2026-12-08 (docs/KART-PERF.md §35): what moves (the car, the next gate, the other karts) is
        drawn on a canvas of its own over the rest. A canvas's new picture goes to the compositor as
        it is: no style, layout, paint or layer tree of the page's changes, as a CSS transform or an
        SVG attribute did every frame
      */}
      <canvas ref={moving} width={0} height={0} aria-hidden="true" data-testid="kart-minimap-car" />
    </Frame>
  )
})

/** The longer side of a viewBox: the map's box is square, so that side fills it */
const ACROSS = (viewBox: readonly number[]) => Math.max(viewBox[2]!, viewBox[3]!)

/** The car's pose as last placed (`x z degrees`, snapped), on the canvas for a test to read */
type PoseHolder = HTMLCanvasElement & { kartPose?: string }

/** What the moving canvas shows, and what it last drew */
interface Moving {
  pose: string
  car: { x: number; z: number; degrees: number } | null
  /** Half a CSS pixel of the map, metres (SUBPIXEL until the canvas's box is known) */
  step: number
  gate: number
  /** The next gate and its stand-ins on the branches */
  lines: { ax: number; az: number; bx: number; bz: number }[]
  dots: Map<number, { x: number; z: number; fill: string }>
  /** A key of what is on the canvas: a draw that would put the same there is skipped */
  drawn: string
  queued: boolean
  /** When it last drew (performance.now()), and whether a change waits for DRAW_GAP to pass */
  drawnAt: number
  held: boolean
}

/** Before the canvas's size is known: a tenth of a metre, as the SVG's attributes were written */
const SUBPIXEL = 0.1
/** The arrow turns in steps of this many degrees: on its 3 px, 6 degrees moves its tip a third of a pixel */
const TURN = 6
/**
 * The least time between two pictures, ms: 20 a second at most. The arrow (3 px) moves about 12 px
 * a second at full speed on a desktop's map: in steps of half a pixel to a pixel, as before
 */
const DRAW_GAP = 48
const snap = (value: number, step: number) => Math.round(value / step) * step

const freshMoving = (): Moving => ({
  pose: '',
  car: null,
  step: SUBPIXEL,
  gate: -1,
  lines: [],
  dots: new Map(),
  drawn: '',
  queued: false,
  drawnAt: -Infinity,
  held: false,
})

/**
 * The moving canvas drawn again, as the SVG it replaced drew it: the viewBox fitted in the square
 * and centred (`xMidYMid meet`), the gate's line 2.5 m wide, each dot 5 m across its radius with a
 * 1 m edge, the car's arrow at the map's scale (16 m across), on top
 */
function drawMoving(canvas: HTMLCanvasElement, now: Moving, viewBox: readonly number[]): boolean {
  if (canvas.width === 0 || canvas.height === 0) return false
  const key = `${canvas.width} ${lookVersion()} ${now.pose} ${now.gate} ${[...now.dots].map(([seat, dot]) => `${seat}:${dot.x},${dot.z},${dot.fill}`).join(' ')}`
  if (key === now.drawn) return false
  const context = canvas.getContext('2d')
  if (!context) return false
  now.drawn = key
  const across = ACROSS(viewBox)
  const scale = Math.min(canvas.width, canvas.height) / across
  context.setTransform(1, 0, 0, 1, 0, 0)
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.setTransform(
    scale,
    0,
    0,
    scale,
    (canvas.width - viewBox[2]! * scale) / 2 - viewBox[0]! * scale,
    (canvas.height - viewBox[3]! * scale) / 2 - viewBox[1]! * scale,
  )
  if (now.lines.length > 0) {
    context.strokeStyle = kartScene.nextGate
    context.lineWidth = 2.5
    context.lineCap = 'butt'
    context.beginPath()
    for (const line of now.lines) {
      context.moveTo(line.ax, line.az)
      context.lineTo(line.bx, line.bz)
    }
    context.stroke()
  }
  context.lineWidth = 1
  context.strokeStyle = kartScene.nose
  for (const dot of now.dots.values()) {
    context.beginPath()
    context.arc(dot.x, dot.z, 5, 0, Math.PI * 2)
    // (A canvas takes no CSS variable: given one, it keeps the last colour)
    context.fillStyle = canvasColor(dot.fill)
    context.fill()
    context.stroke()
  }
  if (now.car) {
    // An arrow pointing -z (heading 0), turned to the car's heading
    context.translate(now.car.x, now.car.z)
    context.rotate((now.car.degrees * Math.PI) / 180)
    context.beginPath()
    context.moveTo(0, -7)
    context.lineTo(5, 5)
    context.lineTo(0, 2)
    context.lineTo(-5, 5)
    context.closePath()
    context.fillStyle = kartScene.body
    context.fill()
    context.lineWidth = 1.2
    context.lineJoin = 'miter'
    context.strokeStyle = kartScene.nose
    context.stroke()
  }
  return true
}

/** What an obstacle is doing at `tick`, as the map shows it: a state name, a colour and a width */
function obstacleLook(
  obstacle: Obstacle,
  tick: number,
): { state: 'open' | 'warn' | 'closed' | 'held' | 'sliding'; color: string; width: number } {
  const now = obstacleState(obstacle, tick)
  if (obstacle.json.kind === 'boom') {
    // Down: a red bar across the road; warned of: amber; up: a thin green line
    if (now.closed) return { state: 'closed', color: obstacleScene.armRed, width: 5 }
    if (now.warn) return { state: 'warn', color: obstacleScene.lampAmber, width: 4 }
    return { state: 'open', color: obstacleScene.lampGreen, width: 2 }
  }
  if (now.shut > 0) return { state: 'sliding', color: obstacleScene.armRed, width: 1 }
  if (now.warn) return { state: 'warn', color: obstacleScene.lampAmber, width: 1 }
  return { state: 'held', color: obstacleScene.trolley, width: 1 }
}

/** A barrier's line across the road, as SVG attributes */
function boomLine(obstacle: Obstacle): { x1: number; y1: number; x2: number; y2: number } {
  const json = obstacle.json
  if (json.kind !== 'boom') return { x1: 0, y1: 0, x2: 0, y2: 0 }
  const a = besideObstacle(obstacle, json.from)
  const b = besideObstacle(obstacle, json.to)
  return { x1: a.x, y1: a.z, x2: b.x, y2: b.z }
}

/** A container's outline where it is at `tick` */
function sliderPath(obstacle: Obstacle, tick: number): string {
  const json = obstacle.json
  if (json.kind !== 'slider') return ''
  const corners = sliderCorners(obstacle, json, obstacleState(obstacle, tick).across)
  return `M${corners.map((corner) => `${corner.x.toFixed(1)} ${corner.z.toFixed(1)}`).join('L')}Z`
}

/** Every obstacle in `layer` as it is at `tick`, without a React render (only what changed) */
function drawObstacles(layer: SVGGElement, obstacles: readonly Obstacle[], tick: number): void {
  obstacles.forEach((obstacle, index) => {
    const shape = layer.querySelector(`[data-obstacle="${index}"]`)
    if (!shape) return
    const look = obstacleLook(obstacle, tick)
    if (shape.getAttribute('data-state') !== look.state) {
      shape.setAttribute('data-state', look.state)
      shape.setAttribute(obstacle.json.kind === 'boom' ? 'stroke' : 'fill', look.color)
      if (obstacle.json.kind === 'boom') shape.setAttribute('stroke-width', String(look.width))
    }
    if (obstacle.json.kind !== 'slider') return
    // A container held still keeps its outline: written only as it moves
    const outline = sliderPath(obstacle, tick)
    if (shape.getAttribute('d') !== outline) shape.setAttribute('d', outline)
  })
}

const Frame = styled.div`
  width: 132px;
  height: 132px;
  padding: 4px;

  /* A phone held sideways: smaller, so that it clears the speed and boost panels */
  @media (max-height: 500px) {
    width: 88px;
    height: 88px;
  }
  background: color-mix(in srgb, ${color.bg} 55%, transparent);
  box-shadow: 0 0 0 1px ${color.line};

  position: relative;

  & > svg {
    display: block;
    width: 100%;
    height: 100%;
  }

  /* Exactly over the map's square (inside the padding) */
  & > canvas {
    position: absolute;
    top: 4px;
    left: 4px;
    width: calc(100% - 8px);
    height: calc(100% - 8px);
    pointer-events: none;
  }
`
