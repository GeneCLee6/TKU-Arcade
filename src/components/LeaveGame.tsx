// 2027-01-02 (owner): leaving a table game in play, asked first. Every way off the room asks: the
// room's way back to the lobby, the top bar's logo, the player card's "My profile", the achievement
// badge's, the browser's Back and Forward. The router holds each (useLeaveGuard, in RoomPage's
// HoldLeaving, so that a move is held before this chunk is in) to be made once answered; Leave sends
// the socket's `leave` and then makes it. What it says is what
// the room does with someone who leaves on purpose during a game (shared/protocol.ts 17.): the game
// goes on, their seat stays theirs marked away (the host may skip or play its turns as the game
// allows, 11.), until the game is over they may come back with this browser's token, and a host
// passes the room on. Staying is the default: it has the focus, and Esc, Close or a click outside is
// staying. Held only while mounted: RoomPage mounts it while the game is in play, so whatever was
// held goes with it when the game ends.
// Its own chunk with its words (roomExtras), fetched when a game starts: no first screen carries it
import { useEffect, useRef } from 'react'
import styled from 'styled-components'
import '../i18n/roomExtras.ts'
import { useT } from '../i18n/useT.ts'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'

export interface LeaveGameProps {
  /** A move off the room held (RoomPage's HoldLeaving, through the router's guard) */
  open: boolean
  /** The host: the room passes to someone else */
  host: boolean
  /** Stay: the move dropped */
  onStay(): void
  /** Leave: the room left on purpose (the socket's `leave`), then the move made */
  onLeave(): void
}

export default function LeaveGame({ open, host, onStay, onLeave }: LeaveGameProps) {
  const t = useT()
  const stay = useRef<HTMLButtonElement>(null)
  // After the dialog's own effect has opened it (which focuses its first button, the close one)
  useEffect(() => {
    if (open) stay.current?.focus()
  }, [open])

  const close = onStay
  const leave = onLeave

  return (
    <Dialog
      open={open}
      onClose={close}
      inGame
      title={t('room.extra.leave.title')}
      actions={
        <>
          <Button ref={stay} $variant="secondary" onClick={close}>
            {t('room.extra.leave.stay')}
          </Button>
          <Button $variant="danger" onClick={leave}>
            {t('room.extra.leave.go')}
          </Button>
        </>
      }
    >
      <Body>{t('room.extra.leave.body')}</Body>
      {host && <Body>{t('room.extra.leave.host')}</Body>}
    </Dialog>
  )
}

const Body = styled.p`
  margin: 0;

  & + & {
    margin-top: 8px;
  }
`
