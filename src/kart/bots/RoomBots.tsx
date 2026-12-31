// 2026-11-17: the host's computer karts in a race room's waiting room (docs/ARCHITECTURE.md §4.21),
// its own lazy chunk like the garage. A level and a button: the room puts each one in the lowest free
// seat and names it (shared/protocol.ts 14.); its kart and driver are drawn here. Each one shows in
// the seat list, with the host's way to remove it. Its strings are the race room's
// (shared/games/kart/i18n.ts), loaded with the room.
import { useState } from 'react'
import styled from 'styled-components'
import { BOT_LEVELS, type BotLevel } from '../../../shared/games/kart/bots.ts'
import { Heading, Muted, Section } from '../../components/roomParts.ts'
import { useT } from '../../i18n/useT.ts'
import { randomLook } from './botLook.ts'
import { space } from '../../styles/tokens.ts'
import { OptionRow, SettingRows, ThickButton } from '../menu/SettingRows.tsx'

export interface RoomBotsProps {
  /** Seats nobody holds */
  free: number
  onAdd(level: string, look?: string): void
  /** 2026-11-21: the level, kept by the waiting room (its place cards add one too); else its own */
  level?: BotLevel
  onLevel?(level: BotLevel): void
}

export default function RoomBots({ free, onAdd, level: given, onLevel }: RoomBotsProps) {
  const t = useT()
  const [own, setOwn] = useState<BotLevel>('normal')
  const level = given ?? own
  const setLevel = (next: BotLevel) => {
    setOwn(next)
    onLevel?.(next)
  }
  return (
    <Section data-testid="kart-room-bots">
      <Heading>{t('games.kart.bot.title')}</Heading>
      {/* 2026-12-31 ([prototype]): the level a big row, ◀ value ▶, as the room's other settings */}
      <SettingRows testId="kart-room-bots-rows">
        <OptionRow
          label={t('games.kart.bot.level')}
          list={false}
          choices={BOT_LEVELS.map((one) => ({ value: one, label: t(`games.kart.bot.level.${one}`) }))}
          value={level}
          onPick={(value) => setLevel(value as BotLevel)}
          testId="kart-room-bots-level"
        />
      </SettingRows>
      <Row>
        <ThickButton
          $variant="secondary"
          disabled={free <= 0}
          onClick={() => onAdd(level, randomLook())}
          data-testid="kart-room-bots-add"
        >
          {t('games.kart.bot.add')}
        </ThickButton>
      </Row>
      {free <= 0 && <Muted>{t('games.kart.bot.full')}</Muted>}
      <Muted>{t('games.kart.bot.note')}</Muted>
    </Section>
  )
}

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: ${space.sm}px;
`
