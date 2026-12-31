import { forwardRef, useImperativeHandle, useLayoutEffect, useRef, type ReactNode } from 'react'
import styled from 'styled-components'
import type { KartMessageKey } from '../../shared/kart/i18n.ts'
import { formatTime } from '../../shared/kart/timeTrial.ts'
import type { MessageParams } from '../i18n/t.ts'
import { displayType } from '../styles/esports.ts'
import { broadcast, digits, slam, splitShadow, ticker } from './ui/broadcast.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import type { SpikeTrial } from './spikeLoop.ts'
import { Celebration, LapSplitCard } from './ui/RaceShow.tsx'
import TrialResults from './ui/TrialResults.tsx'
import { formatDelta, useLapSplit } from './ui/lapSplit.ts'
import { holdBox, writeHeldText } from './ui/domText.ts'
import { formatRunning } from './ui/runningTime.ts'

type KartT = (key: KartMessageKey, params?: MessageParams) => string


/** Writes the running times without a React render: the loop calls it every frame */
export interface RaceClockHandle {
  set(total: number, lap: number): void
}

/**
 * The time trial's own layer (e8-t10): the lap and the running times beside the minimap, the
 * 3-2-1-GO in the middle, a wrong-way warning, and the results with "race again" at the finish
 */
export const RaceClock = forwardRef<RaceClockHandle, { t: KartT; trial: SpikeTrial }>(
  function RaceClock({ t, trial }, ref) {
    const total = useRef<HTMLSpanElement>(null)
    const lap = useRef<HTMLSpanElement>(null)
    useImperativeHandle(ref, () => ({
      set(totalSeconds, lapSeconds) {
        writeHeldText(total.current, formatRunning(totalSeconds))
        writeHeldText(lap.current, formatRunning(lapSeconds))
      },
    }))
    // 2026-12-04 (docs/KART-PERF.md §29): the two running times, each the root of its own layout
    useLayoutEffect(() => {
      const hold = () => {
        holdBox(total.current)
        holdBox(lap.current)
      }
      hold()
      window.addEventListener('resize', hold)
      // 2026-12-22 (docs/KART-PERF.md §52): held again once the web fonts are in (webFonts.ts swaps
      // them in as they come): on a first visit the box was held at the stand-in face's width, and
      // JetBrains Mono's text ran past it (47.9 px held, 52.1 px of text)
      const fonts = typeof document.fonts === 'object' ? document.fonts : null
      let live = true
      void fonts?.ready.then(() => {
        if (live) hold()
      })
      fonts?.addEventListener('loadingdone', hold)
      return () => {
        live = false
        window.removeEventListener('resize', hold)
        fonts?.removeEventListener('loadingdone', hold)
      }
    }, [])
    const best = trial.lapTimes.length > 0 ? Math.min(...trial.lapTimes) : null
    const record = trial.bestRun
    const last = trial.lapTimes.at(-1) ?? null
    return (
      <Clock data-testid="kart-race-clock">
        <LapLine data-testid="kart-lap">
          {t('kart.hud.lap', { count: trial.lap, of: trial.laps })}
        </LapLine>
        <Row>
          <Label>{t('kart.race.time')}</Label>
          <Time>
            <Held ref={total}>{formatRunning(0)}</Held>
          </Time>
        </Row>
        <Row>
          <Label>{t('kart.race.thisLap')}</Label>
          <Time>
            <Held ref={lap}>{formatRunning(0)}</Held>
          </Time>
        </Row>
        {last !== null && (
          <Row>
            <Label>{t('kart.race.lastLap')}</Label>
            <Time>{formatTime(last)}</Time>
          </Row>
        )}
        {best !== null && (
          <Row>
            <Label>{t('kart.race.bestLap')}</Label>
            <Time>{formatTime(best)}</Time>
          </Row>
        )}
        {record !== null && (
          <Row>
            <Label data-testid="kart-record-kart">
              {trial.recordKart
                ? t('kart.race.recordIn', {
                    kart:
                      trial.recordKart === 'unknown'
                        ? t('kart.race.unknownKart')
                        : t(`kart.body.${trial.recordKart}`),
                  })
                : t('kart.race.record')}
            </Label>
            <Time data-testid="kart-record">{formatTime(record)}</Time>
          </Row>
        )}
        {trial.kartBestRun !== null && (
          <Row>
            <Label>{t('kart.race.kartRecord')}</Label>
            <Time data-testid="kart-kart-record">{formatTime(trial.kartBestRun)}</Time>
          </Row>
        )}
      </Clock>
    )
  },
)

/**
 * 2026-11-23 (ui/lapSplit.ts): each lap's time as the line is crossed, for a few seconds. `lapTimes`
 * in seconds; `record` the best lap kept on this track (null: against this race's fastest)
 */
export function LapSplitShow({
  t,
  lapTimes,
  record,
}: {
  t: KartT
  lapTimes: readonly number[]
  record: number | null
}) {
  const split = useLapSplit(lapTimes, record)
  if (!split) return null
  return (
    <LapSplitCard
      key={split.id}
      label={t('kart.race.lapNumber', { lap: split.lap })}
      time={formatTime(split.time)}
      fastest={split.fastest ? t('kart.race.bestLap') : null}
      delta={split.delta === null ? null : formatDelta(split.delta)}
      faster={split.delta !== null && split.delta < 0}
      against={
        split.against === 'record'
          ? t('kart.race.lapVsRecord')
          : split.against === 'race'
            ? t('kart.race.lapVsBest')
            : null
      }
    />
  )
}

export function RaceCenter({
  t,
  trial,
  onRestart,
  onGarage,
  extra,
  menu,
}: {
  t: KartT
  trial: SpikeTrial
  onRestart: () => void
  /** 2026-11-17: opens the garage, to race again in another kart */
  onGarage?: () => void
  /** 2026-11-23 (§4.81): under the laps, the leaderboard's upload card */
  extra?: ReactNode
  /** 2026-12-31 ([prototype]): back to /kart's main menu (its words given: they are in its chunk) */
  menu?: { label: string; onClick: () => void }
}) {
  if (trial.phase === 'countdown') {
    return (
      <>
        <Big
          key={`countdown-${trial.countdown}`}
          role="status"
          data-testid="kart-countdown"
          data-go={trial.countdown > 0 ? undefined : true}
        >
          {trial.countdown > 0 ? String(trial.countdown) : t('kart.race.go')}
        </Big>
        {/* 2026-11-17 (the classic feel): how to launch */}
        <StartHint data-testid="kart-start-hint">{t('kart.race.startHint')}</StartHint>
      </>
    )
  }
  // 2026-11-20 (§4.43): the finish's show first, the results after it
  if (trial.phase === 'finished' && trial.total !== null && trial.celebrating) {
    return <Celebration big={t('kart.race.finish')} line={formatTime(trial.total)} />
  }
  if (trial.phase === 'finished' && trial.total !== null) {
    // 2026-12-31 ([prototype]): the results, the main menu's style (ui/TrialResults.tsx)
    return (
      <TrialResults t={t} trial={trial} total={trial.total} onRestart={onRestart} onGarage={onGarage} extra={extra} menu={menu} />
    )
  }
  if (trial.wrongWay) {
    return (
      <Warning role="alert" data-testid="kart-wrong-way">
        {t('kart.race.wrongWay')}
      </Warning>
    )
  }
  return null
}

const Clock = styled.div`
  ${broadcast}
  display: grid;
  gap: 2px;
  min-width: 132px;
  padding: ${space.xs}px ${space.sm}px;
`

// The lap on a ticker of the accent, as a broadcast's lap counter
const LapLine = styled.p`
  ${ticker(color.accent)}
  justify-self: start;
  margin: 0 0 2px;
  padding: 0 ${space.md}px;
  color: ${color.onAccent};
  ${displayType}
  font-size: ${fontSize.lg}px;
  text-transform: uppercase;
`

const Row = styled.p`
  display: flex;
  justify-content: space-between;
  gap: ${space.sm}px;
  margin: 0;
`

const Label = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Time = styled.span`
  ${digits}
  font-size: ${fontSize.sm}px;
`

// A running time's own box (domText.ts `holdBox`): a block inside the row's item, which is not one
const Held = styled.span`
  display: block;
`

/** The count's height: a quarter of a wide screen's height, less on a narrow one */
const BIG = 'clamp(88px, min(24vh, 30vw), 200px)'

// 3, 2, 1, GO: as tall as a fifth of the screen, the two brand colours split either side of it,
// slammed in; GO in green
const Big = styled.p`
  position: absolute;
  top: 24%;
  left: 50%;
  margin: 0;
  translate: -50% 0;
  color: ${color.text};
  ${displayType}
  font-size: ${BIG};
  line-height: 1;
  text-shadow: ${splitShadow};
  text-transform: uppercase;
  pointer-events: none;
  ${slam(360)}

  &[data-go] {
    color: ${color.success};
  }
`

// How to launch: a lower third under the count
const StartHint = styled.p`
  ${ticker(color.surface, 12)}
  position: absolute;
  top: calc(24% + ${BIG} + ${space.md}px);
  left: 50%;
  margin: 0;
  padding: ${space.xs}px ${space.xl}px;
  translate: -50% 0;
  max-width: calc(100% - ${space.lg * 2}px);
  color: ${color.text};
  font-size: ${fontSize.md}px;
  font-weight: 600;
  text-align: center;
  pointer-events: none;

  &::before {
    box-shadow: inset 0 -2px 0 0 ${color.accent};
  }
`

const Warning = styled.p`
  position: absolute;
  top: 28%;
  left: 50%;
  margin: 0;
  padding: ${space.sm}px ${space.lg}px;
  translate: -50% 0;
  color: ${color.onAccent};
  ${ticker(color.danger, 14)}
  position: absolute;
  ${displayType}
  font-size: ${fontSize.xl}px;
  text-transform: uppercase;
  pointer-events: none;
`
