// 2026-12-31 ([prototype], the main menu's style): the race room's game and options as big rows, a
// row an option, ◀ value ▶ (src/kart/menu/SettingRows.tsx). The host steps them; anyone else reads
// them. The track made in the editor keeps the room's own control (src/components/optionControls.ts).
// In the waiting room's chunk (KartLobby.tsx), not in the room's first screen
import { lazy, Suspense } from 'react'
import { LOBBY_GAMES } from '../../../shared/games/lobby.ts'
import type { AnyOptionField, OptionsSchema, OptionValues } from '../../../shared/games/types.ts'
import type { RoomInfo } from '../../../shared/protocol.ts'
import { loadGameDetails, useGameDetails } from '../../i18n/gameDetails.ts'
import type { TextKey } from '../../i18n/t.ts'
import { useT } from '../../i18n/useT.ts'
import { gameTitle } from '../../lib/gameTitle.ts'
import { InfoRow, OptionRow, SettingRows } from '../menu/SettingRows.tsx'

// The track made in the editor's picker, already its own chunk: not OptionsForm.tsx, which would be
// split out of the room page's chunk to be shared with this one
const TrackPicker = lazy(() => import('../editor/RoomTrackPicker.tsx'))

export interface RoomRowsProps {
  room: RoomInfo
  isHost: boolean
  onSetGame(gameId: string): void
  /** Only the fields that change */
  onSetOptions(options: OptionValues): void
}

export default function RoomRows({ room, isHost, onSetGame, onSetOptions }: RoomRowsProps) {
  const t = useT()
  const game = useGameDetails(room.gameId)?.info
  const games = LOBBY_GAMES.map((other) => other.id)
  if (!games.includes(room.gameId)) games.unshift(room.gameId)

  const schema = (game?.options ?? {}) as OptionsSchema<OptionValues>
  // The room's values, a missing one its default (not shared/games/options.ts: it would be split out
  // of the room page's chunk to be shared with this one; the server checks them anyway)
  const complete: OptionValues = Object.fromEntries(
    Object.entries(schema as Record<string, AnyOptionField>).map(([key, field]) => [
      key,
      room.options[key] ?? field.default,
    ]),
  )
  const fields = Object.entries(schema as Record<string, AnyOptionField>).filter(
    ([, field]) => !field.hidden && (!field.showIf || complete[field.showIf.field] === field.showIf.value),
  )
  const label = (field: AnyOptionField) => t(field.labelKey as TextKey)
  const shown = (field: AnyOptionField, value: unknown): string => {
    if (field.kind === 'select') {
      const choice = field.choices.find((one) => one.value === value)
      return choice ? t(choice.labelKey as TextKey) : String(value)
    }
    if (field.kind === 'boolean') return value ? t('room.options.on') : t('room.options.off')
    return String(value)
  }

  return (
    <>
      <SettingRows testId="kart-room-rows">
        {isHost ? (
          <OptionRow
            label={t('room.setup.game')}
            choices={games.map((id) => ({ value: id, label: gameTitle(t, id) }))}
            value={room.gameId}
            onPick={(id) => {
              // Its options start loading now, alongside the server's answer
              void loadGameDetails(id)
              onSetGame(id)
            }}
            testId="kart-room-game"
          />
        ) : (
          <InfoRow label={t('room.setup.game')} value={gameTitle(t, room.gameId)} />
        )}
        {fields.map(([key, field]) => {
          if (field.kind === 'text') return null
          const value = complete[key]
          if (!isHost) return <InfoRow key={key} label={label(field)} value={shown(field, value)} />
          if (field.kind === 'select') {
            return (
              <OptionRow
                key={key}
                label={label(field)}
                list={field.choices.length > 4}
                choices={field.choices.map((one) => ({ value: String(one.value), label: t(one.labelKey as TextKey) }))}
                value={String(value)}
                onPick={(picked) => {
                  const choice = field.choices.find((one) => String(one.value) === picked)
                  if (choice) onSetOptions({ [key]: choice.value })
                }}
                testId={`kart-room-${key}`}
              />
            )
          }
          if (field.kind === 'int') {
            const values = Array.from({ length: field.max - field.min + 1 }, (_, i) => field.min + i)
            return (
              <OptionRow
                key={key}
                label={label(field)}
                list={false}
                choices={values.map((one) => ({ value: String(one), label: String(one) }))}
                value={String(value)}
                onPick={(picked) => onSetOptions({ [key]: Number(picked) })}
                testId={`kart-room-${key}`}
              />
            )
          }
          return (
            <OptionRow
              key={key}
              label={label(field)}
              list={false}
              choices={[
                { value: 'on', label: t('room.options.on') },
                { value: 'off', label: t('room.options.off') },
              ]}
              value={value ? 'on' : 'off'}
              onPick={(picked) => onSetOptions({ [key]: picked === 'on' })}
              testId={`kart-room-${key}`}
            />
          )
        })}
      </SettingRows>
      {fields.map(([key, field]) =>
        field.kind === 'text' && field.control === 'kart-track' ? (
          <Suspense key={key} fallback={null}>
            <TrackPicker
              value={String(complete[key])}
              editable={isHost}
              onPick={(value) => onSetOptions({ [key]: value })}
            />
          </Suspense>
        ) : null,
      )}
    </>
  )
}
