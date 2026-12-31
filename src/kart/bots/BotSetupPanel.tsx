// /kart's menu for a race against the computer (owner 2026-11-17; docs/ARCHITECTURE.md §4.20): a
// panel over the track like the garage. The track, how many opponents, how good they are, items or
// not, and the laps; Start hands the settings to the page. Escape closes it.
import { useEffect, useId, useRef, useState } from 'react'
import styled from 'styled-components'
import { MAX_LAPS } from '../../../shared/games/kart/info.ts'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { trackMeta } from '../../../shared/kart/meta.ts'
import { ALL_RACE_TRACK_IDS, type AnyRaceTrackId } from '../../../shared/kart/tracks/list.ts'
import { Button } from '../../components/Button.tsx'
import type { MessageParams } from '../../i18n/t.ts'
import { color, space } from '../../styles/tokens.ts'
import { OptionRow, PanelFoot, PanelHead, PanelTitle, SettingRows, ThickButton, panelLook } from '../menu/SettingRows.tsx'
import { MAX_BOTS } from './roster.ts'
import { loadBotSetup, saveBotSetup, type BotSetup } from './setup.ts'
import { DIFFICULTIES, type Difficulty } from './skill.ts'
import { OVER_TOP_ROW } from '../layout.ts'

export interface BotSetupPanelProps {
  t: (key: KartMessageKey, params?: MessageParams) => string
  onStart(setup: BotSetup): void
  onClose(): void
  /** 2026-11-17: opens the Grand Prix's panel instead (src/kart/cup/, docs/ARCHITECTURE.md §4.24) */
  onGrandPrix?: () => void
  /** e10-t07: the track made in the editor that /kart was opened with, offered first */
  custom?: { readonly code: string; readonly name: string }
}

const COUNTS = Array.from({ length: MAX_BOTS }, (_, i) => i + 1)
const LAPS = Array.from({ length: MAX_LAPS }, (_, i) => i + 1)

export function BotSetupPanel({ t, onStart, onClose, custom, onGrandPrix }: BotSetupPanelProps) {
  const ids = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const [setup, setSetup] = useState<BotSetup>(() => {
    const kept = loadBotSetup()
    return custom ? { ...kept, track: 'custom', custom: custom.code } : kept
  })
  useEffect(() => {
    title.current?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const change = (next: Partial<BotSetup>) => setSetup((current) => ({ ...current, ...next }))
  const start = () => {
    saveBotSetup(setup)
    onStart(setup)
  }

  const tracks = [
    ...(custom ? [{ value: 'custom', label: custom.name }] : []),
    ...ALL_RACE_TRACK_IDS.map((id) => ({ value: id, label: t(`kart.course.${id}`) })),
  ]
  const meta = setup.track !== 'custom' ? trackMeta(setup.track) : undefined
  // 2026-12-31 ([prototype], the main menu's style): a row a setting, ◀ value ▶
  return (
    <Panel aria-labelledby={`${ids}title`} data-testid="kart-bots-setup">
      <PanelHead>
        <PanelTitle id={`${ids}title`} ref={title} tabIndex={-1}>
          {t('kart.bots.title')}
        </PanelTitle>
        <Button type="button" $variant="secondary" $size="sm" onClick={onClose}>
          {t('kart.bots.close')}
        </Button>
      </PanelHead>
      <SettingRows testId="kart-bots-rows">
        <OptionRow
          label={t('kart.bots.track')}
          note={
            meta && (
              // 2026-11-21 (docs/KART-META.md): the track's quickest three, the flagship aside
              <span data-testid="kart-bots-track-meta">
                {t('kart.meta.line', { karts: meta.podium.map((one) => t(`kart.body.${one}`)).join(' · ') })}
              </span>
            )
          }
          choices={tracks}
          value={setup.track}
          onPick={(value) =>
            change(
              value === 'custom' && custom
                ? { track: 'custom', custom: custom.code }
                : { track: value as AnyRaceTrackId, custom: undefined },
            )
          }
          testId="kart-bots-track"
        />
        <OptionRow
          label={t('kart.bots.count')}
          list={false}
          choices={COUNTS.map((count) => ({ value: String(count), label: String(count) }))}
          value={String(setup.bots)}
          onPick={(value) => change({ bots: Number(value) })}
          testId="kart-bots-count"
        />
        <OptionRow
          label={t('kart.bots.difficulty')}
          list={false}
          choices={DIFFICULTIES.map((one) => ({ value: one, label: t(`kart.bots.difficulty.${one}`) }))}
          value={setup.difficulty}
          onPick={(value) => change({ difficulty: value as Difficulty })}
          testId="kart-bots-difficulty"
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
          testId="kart-bots-mode"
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
          testId="kart-bots-teams"
        />
        <OptionRow
          label={t('kart.bots.laps')}
          list={false}
          choices={LAPS.map((laps) => ({ value: String(laps), label: String(laps) }))}
          value={String(setup.laps)}
          onPick={(value) => change({ laps: Number(value) })}
          testId="kart-bots-laps"
        />
      </SettingRows>
      <Note>{t('kart.bots.note')}</Note>
      <PanelFoot>
        {onGrandPrix && (
          <ThickButton type="button" $variant="secondary" onClick={onGrandPrix} data-testid="kart-cup-open">
            {t('kart.cup.open')}
          </ThickButton>
        )}
        <ThickButton type="button" onClick={start} data-testid="kart-bots-start">
          {t('kart.bots.start')}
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

const Note = styled.p`
  margin: 0;
  color: ${color.muted};
`
