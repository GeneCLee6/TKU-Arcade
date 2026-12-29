// 2026-11-20: the host's computer players in a table game's waiting room (hold'em, promotion,
// traders; 2026-11-21 palace, secret-scroll, wasabi, tiles: GameMeta.computer), its own lazy chunk.
// A level and two buttons, one more or (2026-11-22) every free seat at once: the room puts each one in the
// lowest free seat, names it and plays its turns itself (worker/room-host.ts); each shows in the seat
// list with the host's way to remove it. The kart's computer karts have their own panel
// (src/kart/bots/RoomBots.tsx), since the host's browser drives those.
import { useState } from 'react'
import styled from 'styled-components'
import { TABLE_BOT_LEVELS, type TableBotLevel } from '../../shared/games/tableBots.ts'
import { useT } from '../i18n/useT.ts'
import { color, space } from '../styles/tokens.ts'
import { Button } from './Button.tsx'
import { SelectInput } from './Field.tsx'
import { Heading, Muted, Section } from './roomParts.ts'

export interface TableBotsProps {
  /** Seats nobody holds */
  free: number
  onAdd(level: string): void
}

export default function TableBots({ free, onAdd }: TableBotsProps) {
  const t = useT()
  const [level, setLevel] = useState<TableBotLevel>('normal')
  return (
    <Section data-testid="table-bots">
      <Heading>{t('room.bot.title')}</Heading>
      <Row>
        <Field>
          <span>{t('room.bot.level')}</span>
          <BotLevel
            value={level}
            onChange={(event) => setLevel(event.target.value as TableBotLevel)}
            data-testid="table-bots-level"
          >
            {TABLE_BOT_LEVELS.map((one) => (
              <option key={one} value={one}>
                {t(`room.bot.level.${one}`)}
              </option>
            ))}
          </BotLevel>
        </Field>
        <Buttons>
          <Button
            $variant="secondary"
            disabled={free <= 0}
            onClick={() => onAdd(level)}
            data-testid="table-bots-add"
          >
            {t('room.bot.add')}
          </Button>
          {/* One add_bot per free seat: the room seats each in the lowest free one, as for one */}
          <Button
            $variant="secondary"
            disabled={free <= 1}
            onClick={() => {
              for (let one = 0; one < free; one++) onAdd(level)
            }}
            data-testid="table-bots-fill"
          >
            {t('room.bot.fill', { count: free })}
          </Button>
        </Buttons>
      </Row>
      {free <= 0 && <Muted>{t('room.bot.full')}</Muted>}
      <Muted>{t('room.bot.note')}</Muted>
    </Section>
  )
}

const Row = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${space.sm}px;
`

const Buttons = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.sm}px;
`

// 2026-12-29: the site's drop-down (Field.tsx), as wide as its words
const BotLevel = styled(SelectInput)`
  width: auto;
  min-width: 9em;
`

const Field = styled.label`
  display: inline-flex;
  align-items: center;
  gap: ${space.sm}px;
  font-weight: 700;

`
