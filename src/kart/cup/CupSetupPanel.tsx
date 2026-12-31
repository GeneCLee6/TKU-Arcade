// /kart's menu for the Grand Prix (owner 2026-11-17; docs/ARCHITECTURE.md §4.24): a panel over the
// track like the race against the computer's. The cup (its tracks listed, and the best result in it),
// how many opponents, how good they are, items or not, and the laps; Start draws the opponents and
// hands the new cup to the page. A cup under way can be continued or abandoned from here. Escape
// closes it.
import { useEffect, useId, useRef, useState } from 'react'
import styled from 'styled-components'
import { MAX_LAPS } from '../../../shared/games/kart/info.ts'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { Button } from '../../components/Button.tsx'
import type { MessageParams } from '../../i18n/t.ts'
import { color, space } from '../../styles/tokens.ts'
import { OptionRow, PanelFoot, PanelHead, PanelTitle, SettingRows, ThickButton, panelLook } from '../menu/SettingRows.tsx'
import { MAX_BOTS } from '../bots/roster.ts'
import { DIFFICULTIES, type Difficulty } from '../bots/skill.ts'
import {
  currentTrack,
  raceCount,
  resumeCup,
  startCup,
  type CupRun,
  type CupSetup,
} from './cupRun.ts'
import { cupOf, pickableCups, type CupId } from './cups.ts'
import {
  clearCupRun,
  loadCupBest,
  loadCupRun,
  loadCupSetup,
  saveCupRun,
  saveCupSetup,
} from './store.ts'
import { OVER_TOP_ROW } from '../layout.ts'

export interface CupSetupPanelProps {
  t: (key: KartMessageKey, params?: MessageParams) => string
  onCup(run: CupRun): void
  onClose(): void
}

const COUNTS = Array.from({ length: MAX_BOTS }, (_, i) => i + 1)
const LAPS = Array.from({ length: MAX_LAPS }, (_, i) => i + 1)

export function CupSetupPanel({ t, onCup, onClose }: CupSetupPanelProps) {
  const ids = useId()
  const title = useRef<HTMLHeadingElement>(null)
  // The hidden test cup shows only for the tests' autopilot
  const [testing] = useState(() => new URLSearchParams(window.location.search).has('autopilot'))
  const cups = pickableCups(testing)
  const [setup, setSetup] = useState<CupSetup>(() => {
    const stored = loadCupSetup()
    return cups.some((cup) => cup.id === stored.cup) ? stored : { ...stored, cup: cups[0]!.id }
  })
  const [underway, setUnderway] = useState<CupRun | null>(loadCupRun)
  const [abandoning, setAbandoning] = useState(false)
  useEffect(() => {
    title.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const change = (next: Partial<CupSetup>) => setSetup((current) => ({ ...current, ...next }))
  const start = () => {
    saveCupSetup(setup)
    const run = startCup(setup, Math.floor(Math.random() * 2 ** 31))
    saveCupRun(run)
    onCup(run)
  }
  const carryOn = () => {
    if (!underway) return
    const run = resumeCup(underway)
    saveCupRun(run)
    onCup(run)
  }
  const abandon = () => {
    clearCupRun()
    setUnderway(null)
    setAbandoning(false)
  }

  const cupName = (id: CupId) => t(`kart.cup.name.${id}`)
  const best = loadCupBest(setup.cup)
  const next = underway ? currentTrack(underway) : null

  return (
    <Panel aria-labelledby={`${ids}title`} data-testid="kart-cup-setup">
      <PanelHead>
        <PanelTitle id={`${ids}title`} ref={title} tabIndex={-1}>
          {t('kart.cup.title')}
        </PanelTitle>
        <Button type="button" $variant="secondary" $size="sm" onClick={onClose}>
          {t('kart.cup.close')}
        </Button>
      </PanelHead>
      {underway && (
        <Underway>
          <ThickButton type="button" onClick={carryOn} data-testid="kart-cup-continue">
            {next
              ? t('kart.cup.continue', {
                  cup: cupName(underway.setup.cup),
                  race: underway.results.length + 1,
                  races: raceCount(underway),
                })
              : t('kart.cup.continuePodium', { cup: cupName(underway.setup.cup) })}
          </ThickButton>
          {abandoning ? (
            <Confirm role="group" aria-label={t('kart.cup.abandon')}>
              <span>{t('kart.cup.abandonSure')}</span>
              <Button
                type="button"
                $variant="secondary"
                $size="sm"
                onClick={abandon}
                data-testid="kart-cup-abandon-yes"
              >
                {t('kart.cup.abandonYes')}
              </Button>
              <Button type="button" $size="sm" onClick={() => setAbandoning(false)}>
                {t('kart.cup.abandonNo')}
              </Button>
            </Confirm>
          ) : (
            <Button
              type="button"
              $variant="secondary"
              $size="sm"
              onClick={() => setAbandoning(true)}
              data-testid="kart-cup-abandon"
            >
              {t('kart.cup.abandon')}
            </Button>
          )}
        </Underway>
      )}
      <SettingRows testId="kart-cup-rows">
        <OptionRow
          label={t('kart.cup.cup')}
          choices={cups.map((cup) => ({ value: cup.id, label: cupName(cup.id) }))}
          value={setup.cup}
          onPick={(value) => change({ cup: value as CupId })}
          testId="kart-cup-cup"
        />
        <OptionRow
          label={t('kart.bots.count')}
          list={false}
          choices={COUNTS.map((count) => ({ value: String(count), label: String(count) }))}
          value={String(setup.bots)}
          onPick={(value) => change({ bots: Number(value) })}
          testId="kart-cup-count"
        />
        <OptionRow
          label={t('kart.bots.difficulty')}
          list={false}
          choices={DIFFICULTIES.map((one) => ({ value: one, label: t(`kart.bots.difficulty.${one}`) }))}
          value={setup.difficulty}
          onPick={(value) => change({ difficulty: value as Difficulty })}
          testId="kart-cup-difficulty"
        />
        <OptionRow
          label={t('kart.bots.mode')}
          list={false}
          choices={[
            { value: 'items', label: t('kart.bots.mode.items') },
            { value: 'race', label: t('kart.bots.mode.race') },
          ]}
          value={setup.mode}
          onPick={(value) => change({ mode: value === 'race' ? 'race' : 'items' })}
          testId="kart-cup-mode"
        />
        <OptionRow
          label={t('kart.bots.teams')}
          list={false}
          choices={[
            { value: 'solo', label: t('kart.bots.teams.solo') },
            { value: 'teams', label: t('kart.bots.teams.teams') },
          ]}
          value={setup.teams ?? 'solo'}
          onPick={(value) => change({ teams: value === 'teams' ? 'teams' : 'solo' })}
          testId="kart-cup-teams"
        />
        <OptionRow
          label={t('kart.bots.laps')}
          list={false}
          choices={LAPS.map((laps) => ({ value: String(laps), label: String(laps) }))}
          value={String(setup.laps)}
          onPick={(value) => change({ laps: Number(value) })}
          testId="kart-cup-laps"
        />
      </SettingRows>
      <Tracks aria-label={t('kart.cup.tracksOf', { cup: cupName(setup.cup) })}>
        {cupOf(setup.cup).tracks.map((track, index) => (
          <li key={`${track}-${index}`}>{t(`kart.course.${track}`)}</li>
        ))}
      </Tracks>
      <Muted data-testid="kart-cup-best">
        {best ? t('kart.cup.best', { place: best.place, points: best.points }) : t('kart.cup.noBest')}
      </Muted>
      <Muted>{t('kart.cup.pointsNote')}</Muted>
      {underway && <Muted>{t('kart.cup.replaces')}</Muted>}
      <PanelFoot>
        <ThickButton type="button" onClick={start} data-testid="kart-cup-start">
          {t('kart.cup.start')}
        </ThickButton>
      </PanelFoot>
    </Panel>
  )
}

const Panel = styled.section`
  position: absolute;
  top: 56px;
  ${OVER_TOP_ROW}
  right: ${space.sm}px;
  ${panelLook}
`

const Underway = styled.div`
  display: grid;
  gap: ${space.sm}px;
  padding-bottom: ${space.md}px;
  border-bottom: 1px solid ${color.border};
`

const Confirm = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.sm}px;
`

// The cup's tracks in racing order, on a line under its row
const Tracks = styled.ol`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.xs}px ${space.lg}px;
  margin: 0;
  padding: 0 ${space.xl}px;
  color: ${color.muted};
  list-style: none;
  counter-reset: race;

  & > li::before {
    counter-increment: race;
    content: counter(race) '. ';
    color: ${color.accent};
  }
`

const Muted = styled.p`
  margin: 0;
  color: ${color.muted};
`
