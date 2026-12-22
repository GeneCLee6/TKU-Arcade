import { useId } from 'react'
import { useLanguage, useT } from '../i18n/useT.ts'
import { Button } from './Button.tsx'
import { ConfirmButton } from './ConfirmButton.tsx'
import { Actions, Muted, Stack } from './roomParts.ts'

interface SeatedGateButtonProps {
  label: string
  seated: number
  minPlayers: number
  /** 2026-12-22, a rematch: names of seated people offline, whom it waits for */
  offline?: readonly string[]
  onClick(): void
}

/** Start or rematch: says how many it takes while too few are seated, or whom it waits for */
export function SeatedGateButton({
  label,
  seated,
  minPlayers,
  offline = [],
  onClick,
}: SeatedGateButtonProps) {
  const t = useT()
  const language = useLanguage()
  const hintId = useId()
  const enough = seated >= minPlayers
  const hint = !enough
    ? t('room.waiting.needPlayers', { count: minPlayers })
    : offline.length > 0
      ? t('room.host.waitingOffline', { names: new Intl.ListFormat(language).format(offline) })
      : null
  return (
    <Stack>
      <Button disabled={hint !== null} aria-describedby={hint === null ? undefined : hintId} onClick={onClick}>
        {label}
      </Button>
      {hint !== null && <Muted id={hintId}>{hint}</Muted>}
    </Stack>
  )
}

export function DissolveButton({ onDissolve }: { onDissolve(): void }) {
  const t = useT()
  return (
    <ConfirmButton
      variant="danger"
      label={t('room.host.dissolve')}
      title={t('room.host.dissolveTitle')}
      body={t('room.host.dissolveBody')}
      onConfirm={onDissolve}
    />
  )
}

interface HostEndedActionsProps {
  seated: number
  minPlayers: number
  /** Seated people offline (roomParts.ts `offlineSeated`): no rematch until they are back */
  offline: readonly string[]
  onRematch(): void
  onReopen(): void
  onDissolve(): void
}

/** What the host can do once a game is over */
export function HostEndedActions({
  seated,
  minPlayers,
  offline,
  onRematch,
  onReopen,
  onDissolve,
}: HostEndedActionsProps) {
  const t = useT()
  return (
    <Stack>
      <SeatedGateButton
        label={t('room.host.rematch')}
        seated={seated}
        minPlayers={minPlayers}
        offline={offline}
        onClick={onRematch}
      />
      <Actions>
        <Button $variant="secondary" onClick={onReopen}>
          {t('room.host.reopen')}
        </Button>
        <DissolveButton onDissolve={onDissolve} />
      </Actions>
    </Stack>
  )
}
