// 2026-12-31 ([prototype], the main menu's style): a time trial's results, its laps big rows and
// its buttons thick (RaceOverlay.tsx)
import type { ReactNode } from 'react'
import styled from 'styled-components'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { formatTime } from '../../../shared/kart/timeTrial.ts'
import { Button } from '../../components/Button.tsx'
import type { MessageParams } from '../../i18n/t.ts'
import { clippedFill, displayType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import type { SpikeTrial } from '../spikeLoop.ts'
import { broadcastSolid, cutClip, digits } from './broadcast.ts'

type KartT = (key: KartMessageKey, params?: MessageParams) => string

export default function TrialResults({
  t,
  trial,
  total,
  onRestart,
  onGarage,
  extra,
  menu,
}: {
  t: KartT
  trial: SpikeTrial
  total: number
  onRestart: () => void
  onGarage?: () => void
  extra?: ReactNode
  menu?: { label: string; onClick: () => void }
}) {
  const best = Math.min(...trial.lapTimes)
  return (
    <Results role="dialog" aria-labelledby="kart-results-title" data-testid="kart-results">
      <Title id="kart-results-title">{t('kart.race.finished')}</Title>
      <Total>{formatTime(total)}</Total>
      {(trial.newBestRun || trial.newBestLap || trial.newKartBestRun) && (
        <News role="status" data-testid="kart-new-record">
          {t(
            trial.newBestRun
              ? 'kart.race.newRecord'
              : trial.newKartBestRun
                ? 'kart.race.newKartRecord'
                : 'kart.race.newBestLap',
          )}
        </News>
      )}
      {trial.bestRun !== null && !trial.newBestRun && (
        <Record>{t('kart.race.recordIs', { time: formatTime(trial.bestRun) })}</Record>
      )}
      <Laps>
        {trial.lapTimes.map((time, index) => (
          <li key={index}>
            <span>{t('kart.race.lapNumber', { lap: index + 1 })}</span>
            <TimeCell $best={time === best}>
              {formatTime(time)}
              {time === best && ` · ${t('kart.race.best')}`}
            </TimeCell>
          </li>
        ))}
      </Laps>
      {extra}
      {/* 2026-12-31 ([prototype]): the main menu's thick buttons, the race again first */}
      <ResultButtons>
        {onGarage && (
          <ThickButton $variant="secondary" onClick={onGarage} data-testid="kart-results-garage">
            {t('kart.race.changeKart')}
          </ThickButton>
        )}
        {menu && (
          <ThickButton $variant="secondary" onClick={menu.onClick} data-testid="kart-results-menu">
            {menu.label}
          </ThickButton>
        )}
        <ThickButton onClick={onRestart} autoFocus data-testid="kart-results-again">
          {t('kart.race.again')}
        </ThickButton>
      </ResultButtons>
    </Results>
  )
}

const Results = styled.section`
  ${broadcastSolid}
  position: absolute;
  top: 50%;
  left: 50%;
  display: grid;
  gap: ${space.md}px;
  width: min(760px, calc(100% - ${space.lg * 2}px));
  min-width: min(320px, calc(100% - ${space.lg * 2}px));
  max-width: calc(100% - ${space.lg * 2}px);
  /* With the leaderboard's card (2026-11-23) it can outgrow a phone held sideways: it scrolls */
  max-height: calc(100% - ${space.lg * 2}px);
  overflow-y: auto;
  padding: ${space.xl}px;
  translate: -50% -50%;

  @media (max-width: 899px), (max-height: 599px) {
    padding: ${space.md}px;
  }
`

// As the main menu's (src/kart/menu/SettingRows.tsx), not imported: the room's race has this file too
const ThickButton = styled(Button)`
  min-width: 200px;
  min-height: 64px;
  padding: 0 ${space.xl}px;
  font-size: clamp(20px, 1.6vw, 28px);
`

const ResultButtons = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: ${space.md}px;
`

const Title = styled.h2`
  margin: 0;
  ${displayType}
  font-size: clamp(28px, 2.4vw, 44px);
  text-transform: uppercase;
`

const Total = styled.p`
  margin: 0;
  ${digits}
  font-size: clamp(40px, 4vw, 72px);
  color: ${color.accent};
  text-shadow: 0 0 20px color-mix(in srgb, ${color.accent} 40%, transparent);
`

const News = styled.p`
  margin: 0;
  color: ${color.success};
  ${displayType}
  font-size: ${fontSize.lg}px;
`

const Record = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

// A lap a big row, as the main menu's settings
const Laps = styled.ol`
  display: grid;
  gap: ${space.sm}px;
  margin: 0;
  padding: 0;
  list-style: none;

  & > li {
    ${clippedFill(cutClip(10), color.panel)}
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: ${space.md}px;
    min-height: 56px;
    padding: 0 ${space.xl}px;
    ${displayType}
    font-size: clamp(18px, 1.4vw, 24px);
  }

  & > li::before {
    box-shadow: inset 0 0 0 1px ${color.line};
  }
`

const TimeCell = styled.span<{ $best: boolean }>`
  ${digits}
  color: ${(p) => (p.$best ? color.success : color.text)};
`
