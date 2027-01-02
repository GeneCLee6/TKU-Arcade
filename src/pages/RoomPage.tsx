import { createElement, lazy, memo, Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import styled, { keyframes } from 'styled-components'
import type { RoomStatus } from '../../shared/protocol.ts'
import { isRoomId } from '../../shared/room-id.ts'
import { AccountControl } from '../components/AccountControl.tsx'
import { AppShell } from '../components/AppShell.tsx'
import { LateConnectionBanner as ConnectionBanner } from '../components/LateParts.tsx'
import { Button } from '../components/Button.tsx'
import { BackButton } from '../components/ButtonLink.tsx'
import { LoadingState, ProblemState, type StateIcon } from '../components/States.tsx'
import { Card } from '../components/Card.tsx'
import { GameLayout, RoomChatPanel, RoomChatView, type GamePanel, type RoomParts } from '../components/GameLayout.tsx'
import { RoomChatContext, type RoomChat } from '../components/roomChat.ts'
import { RoomTimersContext } from '../components/roomTimers.ts'
import { HowToPlay } from '../components/HowToPlay.tsx'
import { TopBar } from '../components/TopBar.tsx'
import { gameScreen, prefetchScreen } from '../games/screens.ts'
import type { RulesEdition } from '../lib/rulesDoc.ts'
import { loadGameDetails, useGameDetails } from '../i18n/gameDetails.ts'
import { withLaterStrings } from '../i18n/laterStrings.ts'
import { useLanguage, useT } from '../i18n/useT.ts'
import { ChatDraft, unreadCount } from '../lib/chatState.ts'
import { gameTitle } from '../lib/gameTitle.ts'
import { useAccount } from '../lib/account.ts'
import { readNickname } from '../lib/nickname.ts'
import { whenIdle } from '../lib/idle.ts'
import { lazyFrom, preload } from '../lib/preload.ts'
import { keepRoomPassword } from '../lib/roomPassword.ts'
import { fetchRoomSummary, type RoomLookup } from '../lib/rooms.ts'
import { useCompact } from '../lib/useMediaQuery.ts'
import { useRoom } from '../lib/useRoom.ts'
import { withBotNames } from '../lib/memberName.ts'
import type { LeaveGameProps } from '../components/LeaveGame.tsx'
import { useLeaveGuard } from '../lib/router.tsx'
import { parsePath, useLocation, useParams } from '../lib/useRouter.ts'
import { mainFlags, MainFlagsProvider, useGameHue, useMainFlag } from '../lib/pageFlags.ts'
import { useTableQuiet } from '../components/table/useTableQuiet.ts'
import { clippedFill, displayType, monoType, SLANT, slantClip } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import { RoomWatch } from '../achievements/RoomWatch.tsx'

// e7-t11's reactions, grown into emotes, phrases and player cards (2026-11-23): one chunk of its own,
// with its strings, over every screen of the room
const SocialLayer = lazy(() => import('../components/social/SocialLayer.tsx'))

// Only a room that has not started shows it: a game's first screen does not wait for the seats and
// the options form (every new game's lobby strings come out of the same 150 kB)
const waitingChunk = preload(() => import('../components/WaitingRoom.tsx'))
// Memoised (2026-11-30, docs/BOARD-PERF.md §6): an emote floating up re-renders the room's page,
// not the seats and the setup
const WaitingRoom = lazyFrom(waitingChunk, (module) => memo(module.WaitingRoom))
// 2026-12-23 (docs/BOARD-PERF.md §23): most rooms are entered waiting, and joining can be quicker than
// the summary's fetch of it (a room just made from the lobby, whose idle time fetched this chunk):
// fetched when this chunk is first idle, whatever the room
// 2026-12-23 (§26): not when this chunk came for a room's own link (a room under way would have it
// competing with its game's screen): there the room's summary says (prefetchWaiting)
whenIdle(() => void (location.pathname.startsWith('/r/') || waitingChunk.load().catch(() => {})))
// 2026-12-23 (docs/KART-PERF.md §68): the kart trial `?feel=snappy`, kept for the session as this chunk
// comes in (a room's address, or the lobby's, whose idle time fetches this chunk), before the address
// moves on. Fetched only when the address asks: a static import would cost the lobby's first load bytes
if (typeof location !== 'undefined' && location.search.includes('feel=')) {
  void import('../lib/feelTrial.ts').then(({ snappyFeel }) => snappyFeel()).catch(() => {})
}

/**
 * 2026-12-23 (docs/BOARD-PERF.md §20): a room still waiting will show the waiting room (the kart's,
 * its own lobby too), so their code is fetched alongside the joining, not one after the other once
 * the room is in, and then shown without a loading moment (lazyFrom). A failure is left for the
 * components, which try again
 */
function prefetchWaiting(gameId: string): void {
  void waitingChunk.load().catch(() => {})
  // (Through its own small module: the kart lobby's list of chunks stays out of the room's first load)
  if (gameId === 'kart') {
    void import('../kart/lobby/kartLobbyChunk.ts').then(({ kartLobbyChunk }) => kartLobbyChunk.load()).catch(() => {})
  } else {
    // 2026-12-23 (§23): its computer players' row, which came in a moment after the rest
    void import('../components/tableBotsChunk.ts').then(({ tableBotsChunk }) => tableBotsChunk.load()).catch(() => {})
  }
}

/**
 * 2026-12-23 (docs/BOARD-PERF.md §29): a kart room joined once its race is over: the podium, through
 * its own small module (as the kart lobby's), so that its list of chunks stays out of this one
 */
function prefetchPodium(): void {
  void import('../kart/ceremony/podiumChunk.ts').then(({ podiumCeremony }) => podiumCeremony.load()).catch(() => {})
}

// 2026-11-22: full screen (src/lib/fullscreen.ts), its button and words a small chunk of their own
const FullscreenButton = lazy(() => import('../components/FullscreenButton.tsx'))

// 2026-12-23 (docs/BOARD-PERF.md §39): the nickname's form, only for someone who has none yet: out of
// every game's first screen. Fetched as the room's summary is (RoomEntry), and shown with the card
// once both are here, without a loading moment of its own (lazyFrom)
const nicknameForm = preload(() => withLaterStrings(import('../components/NicknameForm.tsx')))
const NicknameForm = lazyFrom(nicknameForm, (module) => module.NicknameForm)

// e1-t16: only a room with a password, and only for someone new, ever needs it
const PasswordForm = lazy(() => import('../components/PasswordForm.tsx'))

const ReplayPage = lazy(() =>
  import('./ReplayPage.tsx').then(({ ReplayPage }) => ({ default: ReplayPage })),
)

/** `/r/<id>/replay` (e2-t09), loaded after this chunk: see src/App.tsx */
export function ReplayEntry() {
  const t = useT()
  return (
    <Suspense
      fallback={
        <>
          {/* 2026-12-23 (docs/BOARD-PERF.md §22): the replay's top bar where it will be */}
          <TopBar />
          <LoadingState label={t('common.loading')} />
        </>
      }
    >
      <ReplayPage />
    </Suspense>
  )
}

// The key gives each room its own state when the address changes without leaving this page
export function RoomPage() {
  const { id = '' } = useParams()
  // What the room's parts hold, for Main's width (pageFlags.ts)
  const [{ raise, attach }] = useState(mainFlags)
  return (
    <>
      <AppShell />
      <TopBar />
      <Main ref={attach}>
        <MainFlagsProvider value={raise}>
          {isRoomId(id) ? <RoomEntry key={id} id={id} /> : <NotFound />}
        </MainFlagsProvider>
      </Main>
    </>
  )
}

function RoomEntry({ id }: { id: string }) {
  const t = useT()
  const [lookup, setLookup] = useState<RoomLookup | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [guestName, setName] = useState(readNickname)
  // Signed in (e1-t13): the account's name, never asked for. Wait for /api/me before joining, so a
  // signed-in person is not asked for a nickname first
  const accountState = useAccount()
  const name = accountState?.account?.name ?? guestName
  // §39: someone with no nickname kept will be asked for one: its form comes alongside the summary,
  // and the card waits for it under the same loading line. Not through Suspense: a fallback once
  // shown holds the card back 300 ms more (React's throttle). A form that cannot load lets the card
  // try, as any lazy part does
  const [formHere, setFormHere] = useState(() => nicknameForm.peek() !== null)
  useEffect(() => {
    if (guestName !== null || formHere) return
    let live = true
    const done = () => {
      if (live) setFormHere(true)
    }
    nicknameForm.load().then(done, done)
    return () => {
      live = false
    }
  }, [guestName, formHere])

  useEffect(() => {
    const controller = new AbortController()
    void fetchRoomSummary(id, controller.signal).then((result) => {
      // The game's options and room strings start loading now, while the room is joined
      if (result.status === 'found') {
        void loadGameDetails(result.summary.gameId)
        if (result.summary.status === 'waiting') prefetchWaiting(result.summary.gameId)
        // 2026-12-23 (docs/BOARD-PERF.md §23): a game under way or over shows its screen at once; the
        // summary does not say promotion's edition, so both
        // 2026-12-23 (§26): its screen alone, not what it fetches ahead from a waiting room (the kart's
        // race view and podium): the screen fetches what it shows, the podium once it is up
        else {
          prefetchScreen(result.summary.gameId, undefined, () => false)
          if (result.summary.gameId === 'promotion') prefetchScreen('promotion', 'full', () => false)
          // 2026-12-23 (§29): a kart race already over shows its podium first, which nothing else
          // fetches here (KartScreen's fetches the podium during a race)
          if (result.summary.gameId === 'kart' && result.summary.status === 'ended') prefetchPodium()
        }
      }
      if (!controller.signal.aborted) setLookup(result)
    })
    return () => controller.abort()
  }, [id, attempt])

  // 2026-12-23 (docs/BOARD-PERF.md §22, owner's choice): someone who will go straight in (a name
  // known) most likely lands in a waiting room, so the page takes its width while it loads: the
  // waiting room (the kart's lobby has the same) then comes into the place kept for it, rather than
  // widening the page under it. Not for someone who will be asked for a nickname first (its card is
  // narrow), nor once the room is known to be past waiting
  const keepWaiting =
    name !== null && (lookup === null || (lookup.status === 'found' && lookup.summary.status === 'waiting'))
  // 2026-12-23 (§26): a room known to be past waiting takes its game's width at once (GameLayout's,
  // and a board that fits itself), rather than 480 px until the game's screen is in
  const keepGame =
    name !== null && lookup?.status === 'found' && lookup.summary.status !== 'waiting'
      ? lookup.summary.gameId
      : null

  if (lookup === null || accountState === null || (name === null && !formHere)) {
    return (
      <>
        <WaitingSpace on={keepWaiting} />
        <LoadingState label={t('common.loading')} />
      </>
    )
  }
  if (lookup.status === 'notFound') return <NotFound />
  if (lookup.status === 'failed') {
    const retry = () => {
      setLookup(null)
      setAttempt((count) => count + 1)
    }
    return <Problem icon="lost" message={t('room.loadFailed')} action={<RetryButton onClick={retry} />} />
  }

  const title = gameTitle(t, lookup.summary.gameId)
  if (name === null) {
    // §39: the heading and the card together, the form already here (formHere); the boundary only
    // for a form that could not load
    return (
      <Suspense fallback={<LoadingState label={t('common.loading')} />}>
        <RoomHeading
          title={title}
          members={lookup.summary.members}
          gameId={lookup.summary.gameId}
        />
        {/* One small card: a title, the nickname and Continue */}
        <JoinCard aria-labelledby="join-title">
          <JoinTitle id="join-title">{t('nickname.dialogTitle')}</JoinTitle>
          <NicknameForm onSubmit={setName} />
          {/* Or sign in instead, and come back to this room (e1-t13); nothing when not configured */}
          <SignInInstead>
            <AccountControl />
          </SignInInstead>
        </JoinCard>
      </Suspense>
    )
  }
  return (
    <RoomSession
      id={id}
      name={name}
      title={title}
      members={lookup.summary.members}
      keepWaiting={keepWaiting}
      keepGame={keepGame}
      kart={lookup.summary.gameId === 'kart'}
    />
  )
}

/**
 * The waiting room's width on the room's <main> (pageFlags.ts), with nothing in it yet; its body too
 * once the room is known not to be a kart room (whose lobby scrolls as the page)
 */
function WaitingSpace({ on, body = false }: { on: boolean; body?: boolean }) {
  useMainFlag('columns', on)
  useMainFlag('body', on && body)
  return null
}

/**
 * 2026-12-23 (docs/BOARD-PERF.md §26): a game's width on the room's <main> while it is joined, for a
 * room under way or over: GameLayout's (wide, its body), and the promotion board's (fit)
 */
function GameSpace({ gameId }: { gameId: string | null }) {
  useMainFlag('wide', gameId !== null)
  useMainFlag('body', gameId !== null)
  useMainFlag('fit', gameId === 'promotion')
  return null
}

interface RoomSessionProps {
  id: string
  name: string
  title: string
  members: number
  /** Joining a room that waits (RoomEntry): the page keeps the waiting room's width meanwhile */
  keepWaiting: boolean
  /** Joining a room under way or over: its game, whose width the page keeps meanwhile */
  keepGame: string | null
  kart: boolean
}

function RoomSession({ id, name, title, members, keepWaiting, keepGame, kart }: RoomSessionProps) {
  const t = useT()
  const room = useRoom(id, name)
  const { session, retry } = room
  // Here, not in the panel: what someone was writing outlives a connection problem and the retry
  const [chatDraft] = useState(() => new ChatDraft())
  // The room bar's place for the emote button (the app shell's buttons; SocialLayer fills it)
  const [emoteSlot, setEmoteSlot] = useState<HTMLElement | null>(null)
  const compact = useCompact()
  // The room waits for its game's room strings (results, errors, the options form) the first time;
  // a host's later pick of another game shows the room as it is while the new one's arrive
  const details = useGameDetails(session.phase === 'joined' ? session.view.room.gameId : null)
  const [detailsShown, setDetailsShown] = useState(false)
  if (details !== undefined && !detailsShown) setDetailsShown(true)

  // 2026-11-30 (ROADMAP Q5, docs/BOARD-PERF.md §3.2): the room's parts and the game's screen are kept
  // from one render to the next while what they show is the same, so that what the game does not
  // show (an emote floating up, a profile, the social layer's state) re-renders only its own part,
  // not the whole board. Before every early return: they are hooks
  const joined = session.phase === 'joined' ? session : null
  const joinedView = joined?.view ?? null
  const joinedYou = joined?.you ?? ''
  const chatLocked = joinedView?.game?.chatLocked ?? false
  // 2026-12-29 (docs/BOARD-PERF.md §44): the computer members' names are in the page's language
  // (memberName.ts): a switch names them anew at once, not at the room's next change
  const language = useLanguage()
  const {
    timers,
    sit,
    cover,
    kick,
    transfer,
    dissolve,
    reopen,
    rematch,
    act,
    unsent,
    realtime,
    setLook,
    actFor,
    leave,
    chat,
    sendChat,
  } = room
  const parts = useMemo<RoomParts | null>(
    () =>
      joinedView === null
        ? null
        : {
            // Computer members by the names people read (the screens show `member.name` as it is)
            view: withBotNames(joinedView, language),
            you: joinedYou,
            onSit: sit,
            onCover: cover,
            onKick: kick,
            onTransfer: transfer,
            onDissolve: dissolve,
            onReopen: reopen,
            onRematch: rematch,
            act,
            unsent,
            realtime,
            onSetLook: setLook,
            actFor,
            onLeave: leave,
          },
    [joinedView, joinedYou, language, sit, cover, kick, transfer, dissolve, reopen, rematch, act, unsent,
      realtime, setLook, actFor, leave],
  )
  // 2026-12-23: the chat beside the parts, not in them (components/roomChat.ts): a message draws the
  // chat panel and the dock's count, not the game's screen
  const roomChat = useMemo<RoomChat>(
    () => ({ messages: chat, locked: chatLocked, onSend: sendChat, draftStore: chatDraft }),
    [chat, chatLocked, sendChat, chatDraft],
  )
  const Screen = joinedView ? gameScreen(joinedView.room.gameId, joinedView.game?.view) : null
  const joinedGame = joinedView?.game ?? null
  // 2026-12-23 (docs/BOARD-PERF.md §29): a game over may go back to the waiting room (the host's
  // reopen, or another game picked): its code, the kart's lobby too, fetched at idle while the results
  // are read. Someone who came in under way had none of it (the summary said playing)
  const endedGame = joinedView?.room.status === 'ended' ? joinedView.room.gameId : null
  useEffect(() => (endedGame === null ? undefined : whenIdle(() => prefetchWaiting(endedGame))), [endedGame])
  // 2026-12-29 (docs/BOARD-PERF.md §47): 30 s with nothing happening, the turn's glow stops pulsing
  useTableQuiet(joinedView?.room.status === 'playing' && joinedView.room.gameId !== 'kart', joinedGame)
  const screen = useMemo(
    () => (Screen && parts && joinedGame ? createElement(Screen, { room: parts, game: joinedGame }) : null),
    [Screen, parts, joinedGame],
  )
  // The waiting room's chat, kept the same way. 2026-11-22: the race room's waiting room covers the
  // screen, its chat behind a button of its own
  const kartLobby = joinedView?.room.status === 'waiting' && joinedView.room.gameId === 'kart'
  const waitingAside = useMemo(
    () => (parts && !compact && !kartLobby ? <RoomChatPanel room={parts} /> : null),
    [parts, compact, kartLobby],
  )
  const waitingChat = useMemo(
    () =>
      parts && kartLobby
        ? { panel: <RoomChatView you={joinedYou} />, source: RoomChatContext, unreadCount }
        : undefined,
    [parts, kartLobby, joinedYou],
  )
  // On a phone the chat, the invitation and the setup are a sheet, its bar under the seats
  const waitingDock = useMemo(
    () =>
      parts && compact && !kartLobby
        ? (panels: readonly GamePanel[]) => <RoomChatPanel room={parts} panels={panels} />
        : undefined,
    [parts, compact, kartLobby],
  )

  if (session.phase === 'ended') {
    switch (session.end) {
      case 'notFound':
        return <NotFound />
      case 'versionMismatch':
        return (
          <Problem
            message={t('room.versionMismatch')}
            action={<Button onClick={() => window.location.reload()}>{t('room.reload')}</Button>}
          />
        )
      case 'full':
        return <Problem message={t('room.full')} />
      case 'tooManyConnections':
        return (
          <Problem message={t('room.tooManyConnections')} action={<RetryButton onClick={retry} />} />
        )
      case 'replaced':
        return <Problem message={t('room.replaced')} />
      case 'kicked':
        return <Problem message={t('room.kicked')} />
      case 'dissolved':
        return <Problem message={t('room.dissolved')} />
      case 'left':
        return <Problem message={t('room.left')} />
      case 'connectionLost':
        return (
          <Problem icon="lost" message={t('room.connectionLost')} action={<RetryButton onClick={retry} />} />
        )
      case 'disconnected':
        return <Problem icon="lost" message={t('room.disconnected')} action={<RetryButton onClick={retry} />} />
    }
  }

  if (session.phase === 'password') {
    return (
      <>
        <RoomHeading title={title} members={members} />
        <Suspense fallback={<LoadingState label={t('common.loading')} />}>
          <PasswordForm
            wrong={session.wrong}
            held={session.held === true}
            onSubmit={(password) => {
              keepRoomPassword(id, password)
              retry()
            }}
          />
        </Suspense>
      </>
    )
  }

  if (session.phase === 'joining' || (details === undefined && !detailsShown)) {
    return (
      <>
        <WaitingSpace on={keepWaiting} body={!kart} />
        <GameSpace gameId={keepGame} />
        <RoomHeading title={title} members={members} />
        <p role="status">{t('room.joining')}</p>
      </>
    )
  }

  // From here on the room itself says: the summary was read before this person joined
  const { view, you } = session
  if (parts === null) return null
  return (
    <RoomChatContext.Provider value={roomChat}>
      {/* 2026-12-28 (docs/BOARD-PERF.md §40): the countdowns beside the parts too (roomTimers.ts) */}
      <RoomTimersContext.Provider value={timers}>
        {/* Always in the page: screen readers only announce changes in a region they already know */}
        <ConnectionStatus aria-live="polite" data-inert-keep="">
          <ConnectionBanner reconnecting={session.reconnecting} onTryNow={room.reconnectNow} />
        </ConnectionStatus>
        <RoomHeading
          back={
            <LobbyLink
              onLeave={room.leave}
              compact
              ask={
                // 2027-01-02 (owner): leaving a table game in play is asked first; a spectator, the
                // waiting room, the result and the kart go straight back
                view.room.status === 'playing' &&
                view.room.gameId !== 'kart' &&
                view.game?.over !== true &&
                (view.members[you]?.seat ?? null) !== null
                  ? { host: view.members[you]?.host === true }
                  : undefined
              }
            />
          }
          title={gameTitle(t, view.room.gameId)}
          members={Object.keys(view.members).length}
          gameId={view.room.gameId}
          status={view.room.status}
          edition={view.room.options.edition === 'full' ? 'full' : 'simple'}
          emoteSlot={setEmoteSlot}
        />
        <Suspense>
          <SocialLayer
            members={view.members}
            gameId={view.room.gameId}
            status={view.room.status}
            you={you}
            reactions={room.reactions}
            onReact={room.react}
            onSendProfile={room.sendProfile}
            slot={view.room.gameId === 'kart' ? null : emoteSlot}
          />
        </Suspense>
        {view.room.status === 'waiting' ? (
          <Suspense
            fallback={
              <>
                <WaitingSpace on body={view.room.gameId !== 'kart'} />
                <LoadingState label={t('common.loading')} />
              </>
            }
          >
            <WaitingRoom
              roomId={id}
              view={view}
              you={you}
              onSit={room.sit}
              onReady={room.setReady}
              onStart={room.start}
              onKick={room.kick}
              onTransfer={room.transfer}
              onDissolve={room.dissolve}
              onSetGame={room.setGame}
              onSetOptions={room.setOptions}
              onSetPublic={room.setPublic}
              onSetPassword={room.setPassword}
              onSetLook={room.setLook}
              onAddBot={room.addBot}
              onSetTeam={room.setTeam}
              aside={waitingAside}
              chat={waitingChat}
              onLeave={room.leave}
              phoneDock={waitingDock}
            />
          </Suspense>
        ) : view.game && Screen ? (
          // While its code loads the room is already all there, chat included
          <Suspense
            fallback={
              <GameLayout room={parts} resultHeld>
                <LoadingState label={t('common.loading')} />
              </GameLayout>
            }
          >
            {screen}
          </Suspense>
        ) : (
          <GameLayout room={parts} />
        )}
        {/* e11-t06: a game's end, to the achievements */}
        <RoomWatch view={view} you={you} />
      </RoomTimersContext.Provider>
    </RoomChatContext.Provider>
  )
}

function RoomHeading({
  back,
  title,
  members,
  gameId,
  edition,
  status,
  emoteSlot,
}: {
  /** 2026-11-23 (app shell): the place in the bar the emote button goes to (SocialLayer) */
  emoteSlot?(element: HTMLElement | null): void
  /** 2026-11-23 (app shell): the way out, at the start of the bar as a game's exit button */
  back?: ReactNode
  title: string
  members: number
  gameId?: string
  /** Which rules "how to play" opens, for a game with two editions */
  edition?: RulesEdition
  /** Once in the room: waiting, live or final, on a ticker beside the title (2026-11-23) */
  status?: RoomStatus
}) {
  const t = useT()
  // The game's hue spreads to the whole page from here (GlobalStyle)
  useGameHue(gameId)
  return (
    <HeadingRow data-game={gameId}>
      {back}
      <Title>{title}</Title>
      {status !== undefined && (
        <StatusTag $live={status === 'playing'} data-status={status}>
          {t(`room.status.${status}`)}
        </StatusTag>
      )}
      <MemberCount>{t('room.memberCount', { count: members })}</MemberCount>
      {gameId !== undefined && (
        <HeadingAction>
          {emoteSlot && <EmoteSlot ref={emoteSlot} data-emote-slot="" />}
          {/* 2026-11-23 (QA sweep): not while Promotion is played, whose board has its own full
              screen (the board and the roll, #29): two buttons called "Full screen" that do
              different things */}
          {!(gameId === 'promotion' && status === 'playing') && (
            <Suspense>
              <FullscreenButton iconOnly />
            </Suspense>
          )}
          <HowToPlay gameId={gameId} edition={edition} />
        </HeadingAction>
      )}
    </HeadingRow>
  )
}

// 2026-12-29 (owner: the site's look): a panel with a badge, the words in display type and the
// ways on as buttons (components/States.tsx), not a line of text and a link
function NotFound() {
  const t = useT()
  return (
    <ProblemState
      icon="lost"
      title={t('room.notFound')}
      message={t('room.notFoundHint')}
      actions={<LobbyLink />}
    />
  )
}

function Problem({ message, action, icon }: { message: string; action?: ReactNode; icon?: StateIcon }) {
  return (
    // The page's one heading (nothing else is shown once a room has ended for someone): an h1
    <ProblemState
      alert
      icon={icon}
      title={message}
      actions={
        <>
          {action}
          <LobbyLink />
        </>
      }
    />
  )
}

function RetryButton({ onClick }: { onClick: () => void }) {
  const t = useT()
  return <Button onClick={onClick}>{t('room.retry')}</Button>
}

/**
 * `onLeave`: from inside a room, which is left on purpose on the way (shared/protocol.ts 17.).
 * `ask` (2027-01-02): a table game in play, where every way off the room asks first (LeaveGame.tsx,
 * through the router's guard) and Leave sends `leave`; Ctrl, Cmd, Shift or a middle click still open
 * the lobby in another tab, with no question and no leaving
 */
function LobbyLink({
  onLeave,
  compact,
  ask,
}: {
  onLeave?: () => void
  compact?: boolean
  ask?: { host: boolean }
}) {
  const t = useT()
  return (
    <>
      <BackButton to="/" onClick={ask ? undefined : onLeave} compact={compact}>
        {t('room.backToLobby')}
      </BackButton>
      {/* Mounted while asked for only: a question held when the game ends goes with it */}
      {ask && <HoldLeaving host={ask.host} onLeave={onLeave} />}
    </>
  )
}

/**
 * 2027-01-02: holds every way off the room (the router's guard) from the moment the game is under way,
 * here in the room's chunk and not in the dialog's, which may still be on its way: a click then was
 * neither asked nor left on purpose. Leave sends `leave`, then makes the move held
 */
function HoldLeaving({ host, onLeave }: { host: boolean; onLeave?: () => void }) {
  const { pathname } = useLocation()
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
  const leave = useCallback(() => {
    setHeld(null)
    onLeave?.()
    held?.proceed()
  }, [held, onLeave])
  return (
    <Suspense>
      <LeaveGame open={held !== null} host={host} onStay={() => setHeld(null)} onLeave={leave} />
    </Suspense>
  )
}

// Its chunk not fetched (offline, a deploy in between): nothing asked, as before, but a way off the
// room still leaves it on purpose
const LeaveGame = lazy<(props: LeaveGameProps) => ReactNode>(() =>
  import('../components/LeaveGame.tsx').catch(() => ({ default: LeaveWithoutAsking })),
)

function LeaveWithoutAsking({ open, onLeave }: LeaveGameProps) {
  useEffect(() => {
    if (open) onLeave()
  }, [open, onLeave])
  return null
}

// The app shell (AppShell.tsx): the rest of the screen under the top bar, a column. The room's body
// (a game's layout, the waiting room) takes what the bars above it leave and shares it out to its own
// scrolling panels. Anything else (a nickname to give, a problem) scrolls here, never the page
// The waiting room's two columns; a wide screen gives the seats its width (2026-11-23)
// A game needs the width its board can use, and on a phone every pixel of it
// A board that fits itself to the screen (the promotion board, e3-t10) can use all of a big one
// What it holds comes from the parts themselves (useMainFlag), not :has(): see pageFlags.ts
const Main = styled.main`
  display: grid;
  gap: ${space.lg}px;
  width: min(480px, 100%);
  margin: 0 auto;
  padding: ${space.xl}px ${space.lg}px;

  & p {
    margin: 0;
  }

  &[data-has-columns] {
    width: min(1120px, 100%);

    @media (min-width: 1280px) {
      width: min(1440px, 100%);
    }
  }

  &[data-has-wide] {
    width: min(1280px, 100%);
  }

  &[data-has-fit] {
    width: min(2200px, 100%);
  }

  @media (max-width: 899px) {
    &[data-has-wide] {
      padding: ${space.md}px ${space.sm}px ${space.sm}px;
    }
  }

  :root[data-app-shell] & {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: ${space.sm}px;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: ${space.sm}px max(${space.lg}px, env(safe-area-inset-right))
      max(${space.sm}px, env(safe-area-inset-bottom)) max(${space.lg}px, env(safe-area-inset-left));

    & > * {
      flex: none;
    }

    & > [data-room-body] {
      flex: 1 1 0;
      min-height: 0;
    }

    &[data-has-body] {
      overflow: hidden;
    }

    @media (max-width: 899px) {
      padding: ${space.xs}px max(${space.sm}px, env(safe-area-inset-right))
        max(${space.xs}px, env(safe-area-inset-bottom)) max(${space.sm}px, env(safe-area-inset-left));
    }
  }
`

// Stuck to the top, since the room can be longer than a phone's screen. Empty, it takes up no room:
// the negative margin cancels the gap of the grid it is in.
// Over the race room's waiting room too (z-index 9, KartLobby.tsx); the race (20) covers it
const ConnectionStatus = styled.div`
  position: sticky;
  top: 0;
  z-index: 10;

  &:empty {
    margin-bottom: -${space.lg}px;

    :root[data-app-shell] & {
      margin-bottom: -${space.sm}px;
    }
  }
`

// A broadcast bar (2026-11-23): the hue down from the left, hairlines above and below. In the app
// shell a game's bar, as low as it can be, on one line where the screen is short
const HeadingRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xs}px ${space.md}px;
  padding: ${space.sm}px 0;
  background: linear-gradient(
    90deg,
    color-mix(in srgb, ${color.accent} 14%, transparent),
    transparent 60%
  );
  box-shadow:
    inset 0 1px 0 ${color.line},
    inset 0 -1px 0 ${color.line};

  :root[data-app-shell] & {
    padding: ${space.xs}px 0;

    @media (max-height: 560px) {
      flex-wrap: nowrap;

      & > h1 {
        min-width: 0;
        font-size: ${fontSize.lg}px;
      }
    }
  }
`

const pulse = keyframes`
  50% {
    opacity: 0.3;
  }
`

// Waiting, live or final: a slanted tag; live is magenta with a beating dot
const StatusTag = styled.p<{ $live: boolean }>`
  ${(p) => clippedFill(slantClip(8), p.$live ? color.magenta : color.accent)}
  display: inline-flex;
  align-items: center;
  gap: ${space.xs}px;
  padding: ${space.xs}px ${space.lg}px;
  color: ${color.onAccent};
  ${displayType}
  font-size: ${fontSize.sm}px;
  text-transform: uppercase;

  &::after {
    content: '';
    display: ${(p) => (p.$live ? 'block' : 'none')};
    order: -1;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    animation: ${pulse} 1.2s steps(2) infinite;
  }

  @media (prefers-reduced-motion: reduce) {
    &::after {
      animation: none;
    }
  }
`

const EmoteSlot = styled.span`
  display: contents;
`

const HeadingAction = styled.div`
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  margin-left: auto;
`

// The game's name, in its hue, after a slanted bar
const Title = styled.h1`
  display: flex;
  align-items: center;
  gap: ${space.md}px;
  margin: 0;
  ${displayType}
  font-size: ${fontSize.xxl}px;
  overflow-wrap: anywhere;

  &::before {
    content: '';
    flex: none;
    width: ${space.md}px;
    height: 0.9em;
    background: ${color.accent};
    box-shadow: 0 0 ${space.lg}px ${color.accent};
    transform: skewX(${SLANT});
  }

  @media (max-width: 480px) {
    font-size: ${fontSize.xl}px;
  }
`

// A slanted tag. Not on a phone's room, whose members are a button away in the dock
const MemberCount = styled.p`
  @media (max-width: 899px) {
    :root[data-app-shell] & {
      display: none;
    }
  }

  ${clippedFill(slantClip(8), color.raised)}
  ${monoType}
  padding: ${space.xs}px ${space.lg}px;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`


// The nickname step's card (2026-12-15): framed like the lobby's panels instead of a bare form
const JoinCard = styled(Card).attrs({ as: 'section' })`
  display: grid;
  gap: ${space.md}px;
  margin-top: ${space.lg}px;
`

const JoinTitle = styled.h2`
  ${displayType}
  margin: 0;
  font-size: ${fontSize.xl}px;
`

const SignInInstead = styled.div`
  margin-top: ${space.sm}px;

  &:empty {
    display: none;
  }
`
