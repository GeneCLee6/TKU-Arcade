// 2026-12-30 [prototype] (owner: the console look, A's layout in B's colours): a table game's waiting
// room on a wide screen as a games console's screen. One screen under the room's bar, nothing past
// it: the rules on the left as "label ◀ value ▶" rows (no drop-downs), the seats in the middle as big
// tiles with what can be done to the chosen one under them (sit, stand up, the host's transfer and
// kick), Start, Ready and the computer players as thick buttons; the invitation and the chat on the
// right; a hint bar at the foot. The arrow keys move between the seats, R is Ready, S Start, T the
// chat. Only a screen at least 1200 x 760 shows it (WaitingRoom.tsx); anything smaller keeps the
// waiting room as it was. Its own chunk. Depth is solid shadows and transforms only; nothing moves idle.
import { lazy, Suspense, useId, useRef, useState, type CSSProperties } from 'react'
import styled from 'styled-components'
import { CONSOLE_MESSAGES } from '../../../shared/console/i18n.ts'
import { getGameCard, LOBBY_GAMES } from '../../../shared/games/lobby.ts'
import { parseOptions } from '../../../shared/games/options.ts'
import { TABLE_BOT_LEVELS, type TableBotLevel } from '../../../shared/games/tableBots.ts'
import type { AnyOptionField, OptionsSchema, OptionValue, OptionValues } from '../../../shared/games/types.ts'
import type { RoomInfo, RoomMember } from '../../../shared/protocol.ts'
import { loadGameDetails, useGameDetails } from '../../i18n/gameDetails.ts'
import { registerMessages, type TextKey } from '../../i18n/t.ts'
import { useT } from '../../i18n/useT.ts'
import { gameTitle } from '../../lib/gameTitle.ts'
import { memberName } from '../../lib/memberName.ts'
import { forgetRoomPassword, keepRoomPassword, readRoomPassword } from '../../lib/roomPassword.ts'
import { displayType, monoType, SLANT } from '../../styles/esports.ts'
import { color, fontSize, gameHue, seatColor, space } from '../../styles/tokens.ts'
import { Avatar } from '../Avatar.tsx'
import { Dialog } from '../Dialog.tsx'
import { DissolveButton } from '../HostControls.tsx'
import { MemberEntry } from '../MemberEntry.tsx'
import { OptionsForm } from '../OptionsForm.tsx'
import { QrCode } from '../QrCode.tsx'
import { LoadingState } from '../States.tsx'
import { useToast } from '../useToast.ts'
import type { WaitingRoomProps } from '../WaitingRoom.tsx'
import { Hint, HintKeys, HintNote, Hints, Key } from './hints.ts'
import { Panel, Thick } from './slab.ts'
import { useConsoleKeys } from './useConsoleKeys.ts'
import { ValueRow } from './ValueRow.tsx'

// e1-t16: its own chunk, with its strings (the same as the waiting room's)
const RoomPasswordSetting = lazy(() => import('../RoomPasswordSetting.tsx'))

registerMessages(CONSOLE_MESSAGES)

/** Seats to a row: four, as many as six where there are more than eight */
const columnsFor = (seats: number) => (seats > 8 ? 6 : 4)

export default function ConsoleWaiting({
  roomId,
  view,
  you,
  onSit,
  onReady,
  onStart,
  onKick,
  onTransfer,
  onDissolve,
  onSetGame,
  onSetOptions,
  onSetPassword,
  onSetPublic,
  onAddBot,
  aside,
}: WaitingRoomProps) {
  const t = useT()
  const room = view.room
  const me = view.members[you]
  const isHost = me?.host === true
  const members = Object.values(view.members)
  const bySeat = new Map(
    members.filter((member) => member.seat !== null).map((member) => [member.seat as number, member]),
  )
  const spectators = members.filter((member) => member.seat === null)
  const seats = Array.from({ length: room.maxSeats }, (_, seat) => seat)
  const free = room.maxSeats - bySeat.size
  const enough = bySeat.size >= room.minPlayers
  const seated = me !== undefined && me.seat !== null
  const computer = isHost && onAddBot !== undefined && getGameCard(room.gameId)?.meta.computer === true
  const columns = columnsFor(room.maxSeats)

  // The chosen seat: one's own at first, else the first
  const [picked, setPicked] = useState<number | null>(null)
  const chosen = Math.min(picked ?? me?.seat ?? 0, room.maxSeats - 1)
  const [level, setLevel] = useState<TableBotLevel>('normal')
  const grid = useRef<HTMLUListElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const noteId = useId()
  const [focusHint, setFocusHint] = useState<string | null>(null)
  const [hoverHint, setHoverHint] = useState<string | null>(null)

  const seatAt = (seat: number) => grid.current?.querySelector<HTMLElement>(`[data-console-seat="${seat}"]`)
  const choose = (seat: number, focus: boolean) => {
    setPicked(seat)
    if (focus) seatAt(seat)?.focus()
  }
  const ready = () => {
    if (me && me.seat !== null) onReady(!me.ready)
  }
  const start = () => {
    if (isHost && enough) onStart()
  }

  // The keys, from the room's own part of the page (not the bar above it, a field or a dialog): the
  // arrows move between the seats, R is Ready, S Start, T the chat, Esc back to the seats
  useConsoleKeys((event, target) => {
    const onPage = target === null || target === document.body
    if (!onPage && !(screen.current?.contains(target) ?? false)) return
    const inSeats = onPage || (grid.current?.contains(target) ?? false)
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown': {
        if (!inSeats) return
        event.preventDefault()
        const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key]
        const next = chosen + by
        choose(next >= 0 && next < room.maxSeats ? next : chosen, true)
        return
      }
      case 'r':
      case 'R':
        if (!seated) return
        event.preventDefault()
        ready()
        return
      case 's':
      case 'S':
        if (!isHost) return
        event.preventDefault()
        start()
        return
      case 't':
      case 'T': {
        const box = screen.current?.querySelector<HTMLElement>('[data-console-chat] textarea')
        if (!box) return
        event.preventDefault()
        box.focus()
        return
      }
      case 'Escape':
        event.preventDefault()
        seatAt(chosen)?.focus()
        return
    }
  })

  const selected = bySeat.get(chosen)
  const note = !isHost
    ? t('room.waiting.waitForHost')
    : !enough
      ? t('room.waiting.needPlayers', { count: room.minPlayers })
      : t('console.waiting.canStart')

  return (
    <Screen
      ref={screen}
      data-room-columns=""
      data-room-body=""
      data-testid="console-waiting"
      style={{ '--hue': gameHue(room.gameId) } as CSSProperties}
    >
      <Rules
        aria-labelledby="console-rules"
        // A row's meaning in the hint bar while it is chosen: focused, or under the pointer
        onFocus={(event) => setFocusHint(hintOf(event.target))}
        onBlur={() => setFocusHint(null)}
        onPointerOver={(event) => setHoverHint(hintOf(event.target))}
        onPointerLeave={() => setHoverHint(null)}
      >
        <PanelTitle id="console-rules">{t('room.setup.heading')}</PanelTitle>
        <RuleRows room={room} isHost={isHost} onSetGame={onSetGame} onSetOptions={onSetOptions} />

        <PanelTitle as="h3">{t('console.waiting.room')}</PanelTitle>
        <Visibility
          isPublic={room.public === true}
          locked={room.locked === true}
          onSet={isHost ? onSetPublic : undefined}
        />
        <PasswordRow
          roomId={roomId}
          locked={room.locked === true}
          onSet={isHost ? onSetPassword : undefined}
        />
        {computer && (
          <ValueRow
            label={t('console.waiting.botLevel')}
            value={t(`room.bot.level.${level}`)}
            data-testid="console-bot-level"
            onStep={(by) => {
              const at = TABLE_BOT_LEVELS.indexOf(level) + by
              setLevel(TABLE_BOT_LEVELS[(at + TABLE_BOT_LEVELS.length) % TABLE_BOT_LEVELS.length] as TableBotLevel)
            }}
          />
        )}
        {isHost && (
          <Dissolve>
            <DissolveButton onDissolve={onDissolve} />
          </Dissolve>
        )}
      </Rules>

      <Seats aria-labelledby="console-seats">
        <SeatsTitle id="console-seats">{t('room.waiting.seats')}</SeatsTitle>
        <SeatGrid
          ref={grid}
          style={{ '--columns': columns, '--rows': Math.ceil(room.maxSeats / columns) } as CSSProperties}
        >
          {seats.map((seat) => {
            const member = bySeat.get(seat)
            return (
              <li key={seat}>
                <SeatTile
                  type="button"
                  data-console-seat={seat}
                  data-free={member ? undefined : ''}
                  data-away={member && !member.online && !member.bot ? '' : undefined}
                  aria-current={seat === chosen ? 'true' : undefined}
                  tabIndex={seat === chosen ? 0 : -1}
                  style={{ '--tint': seatColor(seat) } as CSSProperties}
                  onClick={() => choose(seat, false)}
                  onKeyDown={(event) => {
                    // Enter on the chosen free seat: sit there (a click only chooses it)
                    if (event.key !== 'Enter' || member || seat !== chosen) return
                    event.preventDefault()
                    onSit(seat)
                  }}
                >
                  <SeatNumber>{t('room.waiting.seat', { seat: seat + 1 })}</SeatNumber>
                  {member ? (
                    <>
                      <Avatar name={memberName(member, room.gameId)} tint={seatColor(seat)} size={64} />
                      <SeatName data-testid={member.bot ? 'bot-member' : undefined}>
                        {memberName(member, room.gameId)}
                      </SeatName>
                      <SeatState member={member} isYou={member.id === you} />
                    </>
                  ) : (
                    <>
                      <FreeMark aria-hidden="true">+</FreeMark>
                      <SeatName>{t('console.waiting.free')}</SeatName>
                    </>
                  )}
                </SeatTile>
              </li>
            )
          })}
        </SeatGrid>

        {/* What can be done to the chosen seat: only it, so the tiles stay clear */}
        <Chosen aria-label={t('room.waiting.seat', { seat: chosen + 1 })}>
          <ChosenTag aria-hidden="true">{chosen + 1}</ChosenTag>
          {!selected ? (
            <SmallThick type="button" onClick={() => onSit(chosen)}>
              <span>{t('room.waiting.sitIn', { seat: chosen + 1 })}</span>
            </SmallThick>
          ) : selected.id === you ? (
            <>
              <ChosenName>{memberName(selected, room.gameId)}</ChosenName>
              <SmallThick type="button" onClick={() => onSit(null)}>
                <span>{t('room.waiting.standUp')}</span>
              </SmallThick>
            </>
          ) : (
            <Entry>
              <MemberEntry
                key={selected.id}
                member={selected}
                isYou={false}
                viewerIsHost={isHost}
                onKick={onKick}
                onTransfer={onTransfer}
                gameId={room.gameId}
              />
            </Entry>
          )}
        </Chosen>

        {spectators.length > 0 && (
          <Watching>
            {t('room.waiting.spectators')}:{' '}
            {spectators.map((member) => memberName(member, room.gameId)).join(', ')}
          </Watching>
        )}

        <Big>
          {isHost && (
            <Thick type="button" $primary disabled={!enough} aria-describedby={noteId} onClick={start}>
              <span>{t('room.waiting.start')}</span>
            </Thick>
          )}
          {seated && (
            <Thick type="button" onClick={ready}>
              <span>{me.ready ? t('room.waiting.cancelReady') : t('room.waiting.ready')}</span>
            </Thick>
          )}
          {!seated && <Muted>{t('room.waiting.pickSeat')}</Muted>}
          {computer && (
            <Thick
              type="button"
              disabled={free <= 0}
              onClick={() => onAddBot?.(level)}
              data-testid="table-bots-add"
            >
              <span>{t('console.waiting.addBot')}</span>
            </Thick>
          )}
          {computer && free > 1 && (
            <Thick
              type="button"
              onClick={() => {
                // One add_bot per free seat: the room seats each in the lowest free one
                for (let one = 0; one < free; one++) onAddBot?.(level)
              }}
            >
              <span>{t('console.waiting.fill', { count: free })}</span>
            </Thick>
          )}
        </Big>
      </Seats>

      <Foot>
        <HintKeys aria-hidden="true">
          <Hint>
            <Key>←</Key>
            <Key>→</Key>
            {t('console.waiting.pick')}
          </Hint>
          <Hint>
            {/* // i18n-ignore-next-line: a key's own name */}
            <Key>Enter</Key>
            {t('room.waiting.sit')}
          </Hint>
          {seated && (
            <Hint>
              {/* // i18n-ignore-next-line: a key's own name */}
              <Key>R</Key>
              {t('room.waiting.ready')}
            </Hint>
          )}
          {isHost && (
            <Hint>
              {/* // i18n-ignore-next-line: a key's own name */}
              <Key>S</Key>
              {t('room.waiting.start')}
            </Hint>
          )}
          <Hint>
            {/* // i18n-ignore-next-line: a key's own name */}
            <Key>T</Key>
            {t('chat.heading')}
          </Hint>
        </HintKeys>
        <HintNote>{hoverHint ?? focusHint ?? note}</HintNote>
        <Unseen id={noteId}>{note}</Unseen>
      </Foot>

      {/* Last, a div: the side column the room's checks look for (e2e/app-shell.spec.ts) */}
      <Side>
        <Invite roomId={roomId} code={room.code ?? null} name={room.name ?? null} />
        <Chat data-console-chat="">{aside}</Chat>
      </Side>
    </Screen>
  )
}

/** The game and its rules as rows: the host steps them, everyone else reads them */
function RuleRows({
  room,
  isHost,
  onSetGame,
  onSetOptions,
}: {
  room: RoomInfo
  isHost: boolean
  onSetGame(gameId: string): void
  onSetOptions(options: OptionValues): void
}) {
  const t = useT()
  // Its options arrive with the room's game (src/i18n/gameDetails.ts); a new pick's a moment later
  const game = useGameDetails(room.gameId)?.info
  const choices = LOBBY_GAMES.map((other) => other.id)
  if (!choices.includes(room.gameId)) choices.unshift(room.gameId)
  const stepGame = (by: 1 | -1) => {
    const at = choices.indexOf(room.gameId) + by
    const next = choices[(at + choices.length) % choices.length] as string
    // Its options start loading now, alongside the server's answer
    void loadGameDetails(next)
    onSetGame(next)
  }
  const schema = (game?.options ?? {}) as Record<string, AnyOptionField>
  const values: OptionValues = game ? parseOptions(game.options, room.options) : {}
  // A field that only matters for another field's value is left out otherwise (`showIf`)
  const fields = Object.entries(schema).filter(
    ([, field]) => !field.showIf || values[field.showIf.field] === field.showIf.value,
  )
  return (
    <>
      <ValueRow
        label={t('room.setup.game')}
        value={gameTitle(t, room.gameId)}
        onStep={isHost ? stepGame : undefined}
      />
      {fields.map(([key, field]) => (
        <OptionRow
          key={`${room.gameId}.${key}`}
          name={key}
          field={field}
          value={values[key] as OptionValue}
          onPick={isHost ? (value) => onSetOptions({ [key]: value }) : undefined}
        />
      ))}
    </>
  )
}

function OptionRow({
  name,
  field,
  value,
  onPick,
}: {
  name: string
  field: AnyOptionField
  value: OptionValue
  onPick?: (value: OptionValue) => void
}) {
  const t = useT()
  const label = t(field.labelKey as TextKey)
  switch (field.kind) {
    case 'boolean':
      return (
        <ValueRow
          label={label}
          value={t(value ? 'room.options.on' : 'room.options.off')}
          checked={onPick ? value === true : undefined}
          onStep={onPick && (() => onPick(!value))}
        />
      )
    case 'int':
      return (
        <ValueRow
          label={label}
          value={String(value)}
          onStep={
            onPick &&
            ((by) => {
              const next = Math.min(field.max, Math.max(field.min, Number(value) + by))
              if (next !== value) onPick(next)
            })
          }
        />
      )
    case 'select': {
      const choices = field.choices as readonly { value: OptionValue; labelKey: string; hintKey?: string }[]
      const at = choices.findIndex((choice) => choice.value === value)
      const choice = choices[at]
      return (
        <>
          <ValueRow
            label={label}
            value={choice ? t(choice.labelKey as TextKey) : String(value)}
            hint={choice?.hintKey ? t(choice.hintKey as TextKey) : undefined}
            onStep={
              onPick &&
              ((by) => {
                const next = choices[(at + by + choices.length) % choices.length]
                if (next) onPick(next.value)
              })
            }
          />

        </>
      )
    }
    case 'text':
      // A short text (a kart track's code) or a game's own control: the waiting room's own form, for it alone
      return (
        <OptionsForm
          schema={{ [name]: { ...field, showIf: undefined } } as unknown as OptionsSchema<OptionValues>}
          values={{ [name]: value }}
          editable={onPick !== undefined}
          onChange={(changes) => {
            const changed = changes[name]
            if (changed !== undefined) onPick?.(changed)
          }}
        />
      )
  }
}

/** Listed in the lobby or not: the host's switch, everyone else's to read */
function Visibility({
  isPublic,
  locked,
  onSet,
}: {
  isPublic: boolean
  locked: boolean
  onSet?: (value: boolean) => void
}) {
  const t = useT()
  const text = !isPublic
    ? t('room.visibility.private')
    : locked
      ? t('room.visibility.publicLocked')
      : t('room.visibility.public')
  return (
    <>
      <ValueRow
        label={t('console.listed')}
        value={t(isPublic ? 'console.listed.on' : 'console.listed.off')}
        checked={onSet ? isPublic : undefined}
        onStep={onSet && (() => onSet(!isPublic))}
        hint={text}
        data-testid="room-visibility"
      />
    </>
  )
}

/** The hint of the row an event came from (ValueRow's `data-console-hint`), if any */
const hintOf = (target: EventTarget) =>
  target instanceof Element ? (target.closest('[data-console-hint]')?.getAttribute('data-console-hint') ?? null) : null

/**
 * The room's password as a row like the others: whether it has one; the host's press opens a small
 * panel to set or take it away (RoomPasswordSetting, its own chunk)
 */
function PasswordRow({
  roomId,
  locked,
  onSet,
}: {
  roomId: string
  locked: boolean
  onSet?: (password: string | null) => void
}) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const title = t('console.waiting.password')
  return (
    <>
      <ValueRow
        label={title}
        value={t(locked ? 'console.waiting.password.on' : 'console.waiting.password.off')}
        more={onSet !== undefined}
        onStep={onSet && (() => setOpen(true))}
        hint={
          onSet
            ? t('console.waiting.password.hint')
            : locked
              ? t('console.waiting.password.guestHint')
              : undefined
        }
        aria-haspopup="dialog"
        data-testid="console-password"
      />
      {onSet && (
        <Dialog open={open} onClose={() => setOpen(false)} title={title}>
          {open && (
            <Suspense fallback={<LoadingState inline label={t('common.loading')} />}>
              <RoomPasswordSetting
                locked={locked}
                known={locked ? readRoomPassword(roomId) : null}
                onSet={(password) => {
                  // Kept for this browser: the room itself only has the hash to show
                  if (password === null) forgetRoomPassword(roomId)
                  else keepRoomPassword(roomId, password)
                  onSet(password)
                  setOpen(false)
                }}
              />
            </Suspense>
          )}
        </Dialog>
      )}
    </>
  )
}

/** Who is in a seat, in words: host, ready, a computer player, away, not ready yet; and whether it is you */
function SeatState({ member, isYou }: { member: RoomMember; isYou: boolean }) {
  const t = useT()
  const [tone, text] = member.bot
    ? (['bot', t('console.waiting.computer')] as const)
    : !member.online
      ? (['away', t('room.waiting.badge.offline')] as const)
      : member.ready
        ? (['ready', t('room.waiting.badge.ready')] as const)
        : member.host
          ? (['host', t('room.waiting.badge.host')] as const)
          : (['wait', t('console.waiting.notReady')] as const)
  return (
    <States>
      <State data-tone={tone}>{text}</State>
      {member.host && tone !== 'host' && <State data-tone="host">{t('room.waiting.badge.host')}</State>}
      {isYou && <State data-tone="you">{t('room.waiting.badge.you')}</State>}
    </States>
  )
}

/** The room's number to say aloud (else its id), its QR code and link for phones */
function Invite({ roomId, code, name }: { roomId: string; code: string | null; name: string | null }) {
  const t = useT()
  const toast = useToast()
  const link = `${window.location.origin}/r/${roomId}`
  const copy = async () => {
    // A missing clipboard (an insecure page, an old browser) throws here too
    try {
      await navigator.clipboard.writeText(link)
      toast(t('room.waiting.copied'), { tone: 'success' })
    } catch {
      toast(t('room.waiting.copyFailed'), { tone: 'warning' })
    }
  }
  return (
    <InvitePanel aria-labelledby="console-invite">
      <PanelTitle id="console-invite">{t('room.waiting.invite')}</PanelTitle>
      {name !== null && <RoomName data-testid="room-name">{name}</RoomName>}
      <CodeRow>
        <Qr>
          <QrCode text={link} label={t('room.waiting.qrLabel')} />
        </Qr>
        <Code>
          <CodeLabel>{t(code !== null ? 'room.waiting.roomCode' : 'room.waiting.roomId')}</CodeLabel>
          {/* An id, not a word: no translating it */}
          <CodeValue translate="no" data-testid="room-code" $long={code === null}>
            {code ?? roomId}
          </CodeValue>
        </Code>
      </CodeRow>
      <LinkText>{link}</LinkText>
      <SmallThick type="button" onClick={() => void copy()}>
        <span>{t('room.waiting.copyLink')}</span>
      </SmallThick>
    </InvitePanel>
  )
}

// The room's body, under its bar: three columns and the hint bar, the height it is given and no more
const Screen = styled.div`
  display: grid;
  grid-template-columns: minmax(320px, 22%) minmax(0, 1fr) minmax(300px, 25%);
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-areas:
    'rules seats side'
    'foot foot foot';
  gap: ${space.lg}px ${space.xl}px;
  min-height: 0;
  padding-top: ${space.sm}px;
`

const PanelTitle = styled.h2`
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  margin: 0;
  ${displayType}
  font-size: ${fontSize.xl}px;

  &::before {
    content: '';
    flex: none;
    width: 10px;
    height: 0.8em;
    background: var(--hue);
    transform: skewX(${SLANT});
  }
`

const Rules = styled(Panel).attrs({ as: 'section' })`
  grid-area: rules;
  display: flex;
  flex-direction: column;
  gap: ${space.md}px;
  padding: ${space.lg}px ${space.lg}px ${space.lg}px ${space.xl}px;
  overflow: hidden auto;
  scrollbar-width: thin;

  & > h3 {
    margin-top: ${space.md}px;
    font-size: ${fontSize.lg}px;
  }

  /* The rows: the label on the left, the value to the right, the slab's edge in view */
  & > button,
  & > div[data-readonly] {
    flex: none;
    justify-content: space-between;
    margin: 0 ${space.sm}px ${space.xs}px;
    padding: 0 ${space.md}px;
  }

  & > button > span:first-child,
  & > div[data-readonly] > span:first-child {
    white-space: nowrap;
  }

  & > button > span:last-child,
  & > div[data-readonly] > span:last-child {
    flex: 0 1 11em;
    min-width: 0;
  }
`

// Words only a screen reader reads
const Unseen = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
`

const Dissolve = styled.div`
  margin-top: auto;
  padding-top: ${space.md}px;
`

const Seats = styled.section`
  grid-area: seats;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto auto auto;
  gap: ${space.md}px;
  min-height: 0;
`

const SeatsTitle = styled(PanelTitle)``

const SeatGrid = styled.ul`
  display: grid;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
  /* As tall as the screen lets every row be, within reason; past that the grid scrolls */
  grid-auto-rows: clamp(132px, calc((100dvh - 470px) / var(--rows)), 240px);
  align-content: start;
  gap: ${space.lg}px;
  margin: 0;
  /* Room for the chosen one to stand up and for its frame */
  padding: ${space.md}px ${space.sm}px ${space.lg}px;
  list-style: none;
  overflow: hidden auto;
  scrollbar-width: thin;
`

// A seat as a thick tile: its colour along the top, a solid edge under it. The chosen one stands up,
// in the game's hue; the white frame is the focus alone
const SeatTile = styled.button`
  --edge: color-mix(in srgb, ${color.surface} 50%, #000);
  position: relative;
  display: grid;
  justify-items: center;
  align-content: center;
  gap: ${space.xs}px;
  width: 100%;
  height: 100%;
  padding: ${space.xl}px ${space.sm}px ${space.md}px;
  border: 0;
  background: ${color.surface};
  color: ${color.text};
  box-shadow:
    inset 0 4px 0 var(--tint),
    inset 0 0 0 1px ${color.line},
    0 6px 0 var(--edge);
  cursor: pointer;
  transition:
    transform 90ms ease-out,
    box-shadow 90ms ease-out;

  &[data-free] {
    background: transparent;
    box-shadow:
      inset 0 0 0 2px ${color.border},
      0 6px 0 transparent;
  }

  &[data-away] > [aria-hidden='true'] {
    opacity: 0.45;
  }

  &:hover {
    background: color-mix(in srgb, ${color.surface} 85%, var(--hue));
  }

  &[aria-current] {
    transform: translateY(-6px);
    background: color-mix(in srgb, ${color.surface} 70%, var(--hue));
    box-shadow:
      inset 0 0 0 3px var(--hue),
      0 12px 0 var(--edge);
  }

  &:active {
    transform: translateY(2px);
    box-shadow:
      inset 0 0 0 3px var(--hue),
      0 2px 0 var(--edge);
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 4px;
  }

  /* A shorter screen: a smaller avatar and the badges on one line, so the tile holds them */
  @media (max-height: 900px) {
    gap: 0;
    padding-top: ${space.lg}px;
    overflow: hidden;

    & > div[aria-hidden='true'] {
      margin: -6px 0;
      transform: scale(0.75);
    }

    & > span:last-child {
      flex-wrap: nowrap;
      gap: 2px;
    }

    & > span:last-child > span {
      padding: 0 3px;
      font-size: ${fontSize.xs}px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`

const SeatNumber = styled.span`
  position: absolute;
  top: ${space.xs}px;
  left: ${space.sm}px;
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;

  [aria-current] > & {
    color: ${color.text};
  }
`

const SeatName = styled.span`
  max-width: 100%;
  ${displayType}
  font-size: ${fontSize.lg}px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  [data-free]:not([aria-current]) > & {
    color: ${color.muted};
  }
`

const FreeMark = styled.span`
  display: grid;
  place-items: center;
  width: 64px;
  height: 64px;
  color: ${color.muted};
  box-shadow: inset 0 0 0 2px ${color.border};
  font-size: ${fontSize.xxl}px;
  line-height: 1;
`

const States = styled.span`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: ${space.xs}px;
`

const State = styled.span`
  padding: 0 ${space.sm}px;
  background: ${color.sunken};
  box-shadow: inset 0 0 0 1px currentColor;
  font-size: ${fontSize.sm}px;
  font-weight: 700;
  white-space: nowrap;

  &[data-tone='ready'],
  &[data-tone='bot'] {
    color: ${color.success};
  }

  &[data-tone='host'] {
    color: ${color.accent};
  }

  &[data-tone='wait'],
  &[data-tone='away'] {
    color: ${color.muted};
  }
`

// The chosen seat's bar: its number on a slanted tag, then what can be done to it
const Chosen = styled.div`
  display: flex;
  align-items: center;
  gap: ${space.md}px;
  min-height: 56px;
  padding: ${space.xs}px ${space.md}px;
  background: ${color.sunken};
  box-shadow: inset 4px 0 0 var(--hue), inset 0 0 0 1px ${color.line};
`

const ChosenTag = styled.span`
  display: grid;
  place-items: center;
  min-width: 40px;
  height: 36px;
  background: var(--hue);
  color: ${color.onAccent};
  ${monoType}
  font-size: ${fontSize.lg}px;
  font-weight: 700;
  transform: skewX(${SLANT});
`

const ChosenName = styled.span`
  ${displayType}
  font-size: ${fontSize.lg}px;
`

const Entry = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.sm}px ${space.md}px;
  flex: 1;
  min-width: 0;

  & > span:first-child {
    ${displayType}
    font-size: ${fontSize.lg}px;
  }
`

const SmallThick = styled(Thick)`
  && {
    flex: none;
    min-width: 0;
    min-height: 44px;
    padding: 0 ${space.lg}px;
    font-size: ${fontSize.md}px;
  }
`

const Watching = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Muted = styled.p`
  align-self: center;
  margin: 0;
  color: ${color.muted};
  font-weight: 700;
`

const Big = styled.div`
  display: flex;
  flex-wrap: nowrap;
  gap: ${space.lg}px;
  padding: 0 ${space.sm}px ${space.sm}px;
`

const Foot = styled(Hints)`
  grid-area: foot;
  margin: 0;
  min-height: 52px;
  padding: ${space.sm}px ${space.lg}px;
`

const Side = styled.div`
  grid-area: side;
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  gap: ${space.lg}px;
  min-height: 0;
`

const InvitePanel = styled(Panel).attrs({ as: 'section' })`
  display: grid;
  gap: ${space.sm}px;
  padding: ${space.lg}px ${space.lg}px ${space.lg}px ${space.xl}px;
  justify-items: start;
`

const RoomName = styled.p`
  margin: 0;
  font-weight: 700;
  overflow-wrap: anywhere;
`

const CodeRow = styled.div`
  display: flex;
  align-items: center;
  gap: ${space.lg}px;
`

const Qr = styled.div`
  flex: none;
  width: 112px;

  @media (max-height: 900px) {
    width: 88px;
  }
`

const Code = styled.p`
  display: grid;
  min-width: 0;
  margin: 0;
`

const CodeLabel = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const CodeValue = styled.span<{ $long: boolean }>`
  ${monoType}
  font-size: ${(p) => (p.$long ? fontSize.lg : 56)}px;
  font-weight: 700;
  letter-spacing: 0.12em;
  line-height: 1.1;
  overflow-wrap: anywhere;
`

const LinkText = styled.p`
  ${monoType}
  max-width: 100%;
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  letter-spacing: 0;
  overflow-wrap: anywhere;
  user-select: all;
`

// The chat (the room's own panel, voice and all), the rest of the column; it scrolls inside itself
const Chat = styled.div`
  min-height: 0;
  overflow: hidden auto;
  scrollbar-width: thin;
`
