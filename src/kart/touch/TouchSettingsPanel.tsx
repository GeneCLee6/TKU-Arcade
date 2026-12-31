import { memo, useEffect, useId, useRef, useState } from 'react'
import styled from 'styled-components'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import {
  MAX_OPACITY,
  MAX_SCALE,
  MIN_OPACITY,
  MIN_SCALE,
  type SteerStyle,
  type TouchSettings,
} from '../../../shared/kart/touch.ts'
import { Button } from '../../components/Button.tsx'
import type { MessageParams } from '../../i18n/t.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { ControlRow, OnOffRow, OptionRow, PanelHead, PanelTitle, SettingRows, panelLook } from '../menu/SettingRows.tsx'
import { VolumeSliders } from '../audio/VolumeSliders.tsx'

type KartT = (key: KartMessageKey, params?: MessageParams) => string

interface TouchSettingsPanelProps {
  readonly t: KartT
  readonly settings: TouchSettings
  /** False when the browser would not keep it */
  readonly onSettings: (next: TouchSettings) => boolean
  readonly onClose: () => void
}

const STEER_STYLES: readonly SteerStyle[] = ['buttons', 'slider']

/** The touch buttons' settings, and how to drive with them (2026-11-17) */
export const TouchSettingsPanel = memo(function TouchSettingsPanel({
  t,
  settings,
  onSettings,
  onClose,
}: TouchSettingsPanelProps) {
  const titleId = useId()
  const title = useRef<HTMLHeadingElement>(null)
  const [unsaved, setUnsaved] = useState(false)
  useEffect(() => title.current?.focus(), [])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const change = (patch: Partial<TouchSettings>) => {
    if (!onSettings({ ...settings, ...patch })) setUnsaved(true)
  }

  return (
    <Panel role="dialog" aria-labelledby={titleId} data-testid="kart-touch-panel">
      <PanelHead>
        <PanelTitle id={titleId} ref={title} tabIndex={-1}>
          {t('kart.touch.title')}
        </PanelTitle>
        <Button type="button" $variant="secondary" $size="sm" onClick={onClose}>
          {t('kart.touch.close')}
        </Button>
      </PanelHead>
      {/* 2026-12-31 ([prototype]): a row a setting, as the kart menu's */}
      <SettingRows testId="kart-touch-rows">
        <OptionRow
          label={t('kart.touch.steerStyle')}
          list={false}
          choices={STEER_STYLES.map((style) => ({
            value: style,
            label: t(style === 'buttons' ? 'kart.touch.steerButtons' : 'kart.touch.steerSlider'),
          }))}
          value={settings.steer}
          onPick={(value) => change({ steer: value as (typeof STEER_STYLES)[number] })}
          testId="kart-touch-steer"
        />
        <OnOffRow
          label={t('kart.touch.autoThrottle')}
          note={t('kart.touch.autoThrottleNote')}
          on={settings.autoThrottle}
          onChange={(on) => change({ autoThrottle: on })}
          testId="kart-touch-auto"
        />
        <ControlRow label={t('kart.touch.size')}>
          <input
            type="range"
            aria-label={t('kart.touch.size')}
            min={MIN_SCALE}
            max={MAX_SCALE}
            step={0.1}
            value={settings.scale}
            onChange={(event) => change({ scale: Number(event.target.value) })}
            data-testid="kart-touch-size"
          />
          <output>{t('kart.touch.percent', { value: Math.round(settings.scale * 100) })}</output>
        </ControlRow>
        <ControlRow label={t('kart.touch.opacity')}>
          <input
            type="range"
            aria-label={t('kart.touch.opacity')}
            min={MIN_OPACITY}
            max={MAX_OPACITY}
            step={0.1}
            value={settings.opacity}
            onChange={(event) => change({ opacity: Number(event.target.value) })}
            data-testid="kart-touch-opacity"
          />
          <output>{t('kart.touch.percent', { value: Math.round(settings.opacity * 100) })}</output>
        </ControlRow>
        <OnOffRow
          label={t('kart.touch.leftHanded')}
          on={settings.leftHanded}
          onChange={(on) => change({ leftHanded: on })}
          testId="kart-touch-lefty"
        />
        <OnOffRow
          label={t('kart.touch.vibrate')}
          on={settings.vibrate}
          onChange={(on) => change({ vibrate: on })}
          testId="kart-touch-vibrate"
        />
      </SettingRows>
      {unsaved && <Note role="status">{t('kart.touch.notSaved')}</Note>}
      <VolumeSliders t={t} />
      <Help>
        <HelpTitle>{t('kart.touch.howTo')}</HelpTitle>
        <p>{t('kart.touch.help')}</p>
      </Help>
    </Panel>
  )
})

// Above the page's top row (z-index 1), which it opens under on a short screen
const Panel = styled.section`
  position: absolute;
  z-index: 2;
  top: ${space.sm}px;
  left: 50%;
  translate: -50% 0;
  width: min(440px, calc(100% - ${2 * space.sm}px));
  max-height: calc(100% - ${2 * space.sm}px);
  overflow-y: auto;
  overscroll-behavior: contain;
  ${panelLook}
  width: min(560px, calc(100% - ${2 * space.sm}px));
  max-height: calc(100% - ${2 * space.sm}px);
  pointer-events: auto;
  touch-action: pan-y;
`






const Note = styled.span`
  display: block;
  margin: 0;
  color: ${color.muted};
`

const Help = styled.div`
  p {
    margin: ${space.xs}px 0 0;
    color: ${color.muted};
  }
`

const HelpTitle = styled.h3`
  margin: 0;
  font-size: ${fontSize.sm}px;
`
