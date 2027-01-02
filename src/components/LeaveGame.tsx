// 2027-01-02 (owner): leaving a table game in play, asked first: from the room's way back to the lobby
// (RoomPage's LobbyLink opens it) and from the browser's Back (the router's usePopGuard). What it says is what the
// room does with someone who leaves on purpose during a game (shared/protocol.ts 17.): the game goes
// on, their seat stays theirs marked away (the host may skip or play its turns as the game allows,
// 11.), they may come back with this browser's token, and a host passes the room on. Staying is the
// default: it has the focus, and Esc, Close or a click outside is staying.
// Its own chunk with its words (roomExtras), fetched when a game starts: no first screen carries it
import { useCallback, useEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import '../i18n/roomExtras.ts'
import { useT } from '../i18n/useT.ts'
import { usePopGuard } from '../lib/router.tsx'
import { useRouter } from '../lib/useRouter.ts'
import { Button } from './Button.tsx'
import { Dialog } from './Dialog.tsx'

export interface LeaveGameProps {
  /** Asked by the way back to the lobby */
  asked: boolean
  /** The host: the room passes to someone else */
  host: boolean
  /** Not asked any more (stayed) */
  onStay(): void
  /** Leave the room on purpose (the socket's `leave`) */
  onLeave?(): void
}

export default function LeaveGame({ asked, host, onStay, onLeave }: LeaveGameProps) {
  const t = useT()
  const { navigate } = useRouter()
  // The browser's Back, held by the router (usePopGuard): the address put back, the question asked
  const [backAsked, setBackAsked] = useState(false)
  const leaving = useRef(false)
  usePopGuard(
    useCallback(() => {
      if (leaving.current) return false
      setBackAsked(true)
      return true
    }, []),
  )

  const open = asked || backAsked
  const stay = useRef<HTMLButtonElement>(null)
  // After the dialog's own effect has opened it (which focuses its first button, the close one)
  useEffect(() => {
    if (open) stay.current?.focus()
  }, [open])

  const close = () => {
    setBackAsked(false)
    onStay()
  }
  const leave = () => {
    const back = backAsked && !asked
    leaving.current = true
    close()
    onLeave?.()
    // From the Back: on back (the address put back was in the place of this page's); from the link: to the lobby
    if (back) window.history.back()
    else navigate('/')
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
