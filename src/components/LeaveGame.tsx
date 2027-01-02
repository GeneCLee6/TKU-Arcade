// 2027-01-02 (owner): leaving a table game in play, asked first. Every way off the room asks: the
// room's way back to the lobby, the top bar's logo, the player card's "My profile", the achievement
// badge's, the browser's Back and Forward. The router holds each (useLeaveGuard) and gives it here
// to be made once answered; Leave sends the socket's `leave` and then makes it. What it says is what
// the room does with someone who leaves on purpose during a game (shared/protocol.ts 17.): the game
// goes on, their seat stays theirs marked away (the host may skip or play its turns as the game
// allows, 11.), until the game is over they may come back with this browser's token, and a host
// passes the room on. Staying is the default: it has the focus, and Esc, Close or a click outside is
// staying. Held only while mounted: RoomPage mounts it while the game is in play, so whatever was
// held goes with it when the game ends.
// Its own chunk with its words (roomExtras), fetched when a game starts: no first screen carries it
import { useCallback, useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import '../i18n/roomExtras.ts'
import { useT } from '../i18n/useT.ts'
import { useLeaveGuard } from '../lib/router.tsx'
import { parsePath, useLocation } from '../lib/useRouter.ts'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'

export interface LeaveGameProps {
  /** The host: the room passes to someone else */
  host: boolean
  /** Leave the room on purpose (the socket's `leave`) */
  onLeave?(): void
}

export default function LeaveGame({ host, onLeave }: LeaveGameProps) {
  const t = useT()
  const { pathname } = useLocation()
  // The move held, to be made on Leave
  const [held, setHeld] = useState<{ proceed: () => void } | null>(null)
  useLeaveGuard(
    useCallback(
      (to: string, proceed: () => void) => {
        // A move inside the room (its own address again) is no leaving
        if (parsePath(to).pathname === pathname) return false
        setHeld({ proceed })
        return true
      },
      [pathname],
    ),
  )

  const open = held !== null
  const stay = useRef<HTMLButtonElement>(null)
  // After the dialog's own effect has opened it (which focuses its first button, the close one)
  useEffect(() => {
    if (open) stay.current?.focus()
  }, [open])

  const close = () => setHeld(null)
  const leave = () => {
    close()
    onLeave?.()
    held?.proceed()
  }

  return (
    <Dialog
      open={open}
      onClose={close}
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
