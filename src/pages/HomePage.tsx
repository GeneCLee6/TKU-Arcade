import { Component, lazy, Suspense, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import styled from 'styled-components'
import { APP_NAME } from '../../shared/app.ts'
import { LOBBY_GAMES } from '../../shared/games/lobby.ts'
import { AccountControl } from '../components/AccountControl.tsx'
import { Button } from '../components/Button.tsx'
import { ButtonLink } from '../components/ButtonLink.tsx'
import { CONSOLE_QUERY } from '../components/console/consoleQuery.ts'
import { GameCard } from '../components/GameCard.tsx'
import { InstallApp } from '../components/InstallApp.tsx'
import { JoinRoomForm } from '../components/JoinRoomForm.tsx'
import { LoadingState } from '../components/States.tsx'
import { isStandalone } from '../lib/installApp.ts'
import { TopBar } from '../components/TopBar.tsx'
import { useToast } from '../components/useToast.ts'
import { withLaterStrings } from '../i18n/laterStrings.ts'
import { useT } from '../i18n/useT.ts'
import { useAccount } from '../lib/account.ts'
import { isStaleChunkError } from '../lib/errorReport.ts'
import { whenIdle } from '../lib/idle.ts'
import { readNickname } from '../lib/nickname.ts'
import { lazyFrom, preload } from '../lib/preload.ts'
import { prefetchRoom } from '../lib/roomChunk.ts'
import { createRoom, fetchPausedGames } from '../lib/rooms.ts'
import { useNavigate } from '../lib/useRouter.ts'
import type { QuickBots } from '../../shared/protocol.ts'
import { clippedFill, displayType, SLANT, slantClip } from '../styles/esports.ts'
import { color, font, fontSize, space } from '../styles/tokens.ts'

// The games that are not open yet (E3): their own chunk, strings included, so they cost the first load
// only this line

// The public rooms come from the network anyway: their code arrives with them, after the first paint,
// which keeps it out of every game's first screen too (2026-11-14, with e16)
// (§53: their words with them, src/i18n/laterStrings.ts)
const PublicRooms = lazy(() =>
  withLaterStrings(import('../components/PublicRooms.tsx')).then(({ PublicRooms }) => ({ default: PublicRooms })),
)

// 2026-11-21: "Play the computer", after the first paint too: every game's first screen shares the
// lobby's entry chunk, so the lobby's own extras stay out of it
const QuickPlay = lazy(() => withLaterStrings(import('../components/QuickPlay.tsx')))

// 2026-12-23 (docs/BOARD-PERF.md §24): the nickname dialog, out of the first load; §27: fetched as
// soon as the lobby is painted. A new lazy for each try: React keeps a lazy's failure for good
const nicknameDialog = preload(() => withLaterStrings(import('../components/NicknameDialog.tsx')))
const dialogOf = () => lazyFrom(nicknameDialog, (module) => module.default)

/**
 * 2026-12-23 (docs/BOARD-PERF.md §27): the nickname dialog's code that cannot load (offline, a tab
 * older than the deploy) is told in a toast, not by the page's error screen in place of the lobby
 */
class DialogBoundary extends Component<{ children: ReactNode; onFail(error: unknown): void }, { failed: boolean }> {
  override state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  override componentDidCatch(error: unknown) {
    this.props.onFail(error)
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}

// 2026-11-23: the hero's arena, in the cards' pictures' chunk (only a wide screen shows it)
const HeroArena = lazy(() =>
  import('../components/GameArt.tsx').then(({ HeroArena }) => ({ default: HeroArena })),
)

// 2026-12-30 [prototype] (owner: "still looks like a web page"): on a screen at least 1200 x 760 the
// lobby is a games console's menu (ConsoleHome.tsx, its own chunk); anything smaller keeps the page below.
// 2027-01-01: with a mouse, not on a touch screen (console/consoleQuery.ts)
// With the later words: its tabs say Play the computer and Public rooms (src/i18n/laterStrings.ts)
const consoleChunk = preload(() => withLaterStrings(import('./ConsoleHome.tsx')))
const ConsoleHome = lazyFrom(consoleChunk, (module) => module.default)
const consoleQuery = typeof matchMedia === 'function' ? matchMedia(CONSOLE_QUERY) : null
const onConsoleChange = (changed: () => void) => {
  consoleQuery?.addEventListener('change', changed)
  return () => consoleQuery?.removeEventListener('change', changed)
}
const useConsole = () =>
  useSyncExternalStore(onConsoleChange, () => consoleQuery?.matches === true, () => false)
// A wide screen opening the lobby: its menu's chunk now, alongside the rest, not after the first render
if (consoleQuery?.matches && location.pathname === '/') void consoleChunk.load().catch(() => {})

/** The lobby: the games, a link box and the public rooms (e1-t02, e1-t09) */
export function HomePage() {
  const t = useT()
  // Opened as the installed app: joining by number is what it is for, so that comes first
  const [app] = useState(isStandalone)
  const navigate = useNavigate()
  const toast = useToast()
  const [guestName, setNickname] = useState(readNickname)
  // Signed in (e1-t13): the account's name, fixed; the room takes it from the session anyway
  const account = useAccount()?.account ?? null
  const nickname = account?.name ?? guestName
  // The nickname dialog is open; `gameId` is the "New room" waiting for it (with `bots` for a game
  // against the computer), null for a plain change
  const [asking, setAsking] = useState<{ gameId: string | null; bots?: QuickBots } | null>(null)
  const [creating, setCreating] = useState(false)
  // Off by default: nobody's room shows up in front of strangers unless they asked for that
  const [listPublicly, setListPublicly] = useState(false)
  const inFlight = useRef<AbortController | null>(null)
  // The games the owner has paused (e12-t11): their cards say so, and New room is off
  const [paused, setPaused] = useState<readonly string[]>([])
  // The nickname dialog's lazy, and its try: one that failed is replaced, the next ask tries again
  const [dialog, setDialog] = useState(() => ({ tries: 0, Shown: dialogOf() }))
  const { Shown: NicknameDialog } = dialog

  // Whoever left the lobby meanwhile should not be carried off to the new room
  useEffect(() => () => inFlight.current?.abort(), [])

  // 2026-12-23 (docs/BOARD-PERF.md §20): the room's code, once the lobby is up and idle
  useEffect(() => whenIdle(prefetchRoom), [])
  // §27: the nickname dialog's at once, once the lobby is painted: the first "New room" may ask for it
  useEffect(() => void nicknameDialog.load().catch(() => {}), [])

  // 2026-12-23 (docs/BOARD-PERF.md §23): Back while a room's code loads (the lobby still up, its
  // buttons held) leaves the lobby as it was: nothing held, no room in flight, the join box afresh
  const [visit, setVisit] = useState(0)
  useEffect(() => {
    const back = () => {
      inFlight.current?.abort()
      setCreating(false)
      setVisit((count) => count + 1)
    }
    addEventListener('popstate', back)
    return () => removeEventListener('popstate', back)
  }, [])


  useEffect(() => {
    const controller = new AbortController()
    // Added to, not replaced: a refusal may have marked one meanwhile
    void fetchPausedGames(controller.signal).then((games) =>
      setPaused((known) => [...new Set([...known, ...games])]),
    )
    return () => controller.abort()
  }, [])

  const create = async (gameId: string, bots?: QuickBots) => {
    const controller = new AbortController()
    inFlight.current = controller
    setCreating(true)
    // 2026-12-23 (docs/BOARD-PERF.md §20): the room's code comes alongside the new room, not after
    prefetchRoom()
    const id = await createRoom(gameId, listPublicly, controller.signal, bots)
    if (controller.signal.aborted) return
    // Still creating until the room is on screen: the lobby stays up while the room's code loads
    // (the router's transition), and a second tap meanwhile made a second room
    if (id === 'paused') {
      setPaused((games) => [...games, gameId])
      toast(t('lobby.paused'), { tone: 'danger' })
    } else if (id === 'rate_limited') toast(t('lobby.tooManyRooms'), { tone: 'danger' })
    else if (id === null) toast(t('lobby.newRoomFailed'), { tone: 'danger' })
    else return navigate(`/r/${id}`)
    setCreating(false)
  }

  const handleNewRoom = (gameId: string, bots?: QuickBots) => {
    if (nickname === null) setAsking({ gameId, bots })
    else void create(gameId, bots)
  }

  const handleNickname = (name: string) => {
    setNickname(name)
    if (asking?.gameId != null) void create(asking.gameId, asking.bots)
    setAsking(null)
  }

  const profile = (
    <ButtonLink to="/me" $variant="secondary" $size="sm" data-testid="profile-link">
      {t('lobby.profile')}
    </ButtonLink>
  )

  const consoleView = useConsole()

  // Once asked for, or once its chunk is here (fetched when idle): kept, so that it closes as a
  // dialog does and gives the focus back
  const nicknamePart = (asking !== null || nicknameDialog.peek() !== null) && (
    <DialogBoundary
      key={dialog.tries}
      onFail={(error) => {
        setAsking(null)
        toast(t(isStaleChunkError(error) ? 'errorPage.staleHint' : 'lobby.nicknameLoadFailed'), { tone: 'danger' })
        setDialog((was) => ({ tries: was.tries + 1, Shown: dialogOf() }))
      }}
    >
      <Suspense>
        <NicknameDialog open={asking !== null} onClose={() => setAsking(null)} onSubmit={handleNickname} />
      </Suspense>
    </DialogBoundary>
  )

  // 2027-01-01: the nickname dialog in the same place in both layouts, the third of the page's parts
  // (`{null}` stands for the page's top bar here): a window made wider or narrower across the console's
  // size keeps it open with what was typed in it, by its place and not by its key alone
  if (consoleView) {
    return (
      <>
        {null}
        {/* While it loads: the top bar and a loading line, not a blank page */}
        <Suspense
          fallback={
            <>
              <TopBar />
              <LoadingState label={t('common.loading')} />
            </>
          }
        >
          <ConsoleHome
            creating={creating}
            paused={paused}
            listPublicly={listPublicly}
            onListPublicly={setListPublicly}
            onNewRoom={handleNewRoom}
            joinKey={visit}
            accountName={account?.name ?? null}
            nickname={nickname}
            onChangeNickname={() => setAsking({ gameId: null })}
          />
        </Suspense>
        {nicknamePart}
      </>
    )
  }

  return (
    <>
      <TopBar />
      <Main>
        {app && (
          <AppJoin aria-labelledby="app-join-title">
            <SectionTitle id="app-join-title">{t('lobby.join.appTitle')}</SectionTitle>
            <JoinRoomForm key={visit} prominent />
          </AppJoin>
        )}
        <Hero>
          <Intro>
            <Eyebrow>
              <span>{t('home.eyebrow')}</span>
            </Eyebrow>
            <Title>{APP_NAME}</Title>
            <Tagline>{t('home.tagline')}</Tagline>
            {/* Signed in (e1-t13): the fixed name and sign-out, where a guest's nickname would be */}
            {/* e11-t06: "My profile" (achievements and stats) beside who is playing; for someone
                new it comes at the end, where it does not push the first game down on a phone */}
            {(account !== null || nickname !== null) && (
              <PlayingAs>
                {account !== null ? (
                  <>
                    <span>{t('account.playingAs', { name: account.name })}</span>
                    <AccountControl />
                  </>
                ) : (
                  <>
                    <span>{t('lobby.playingAs', { name: nickname ?? '' })}</span>
                    <Button $variant="ghost" $size="sm" onClick={() => setAsking({ gameId: null })}>
                      {t('lobby.changeNickname')}
                    </Button>
                  </>
                )}
                {profile}
              </PlayingAs>
            )}
            {!app && <JoinRoomForm key={visit} />}
            <InstallApp />
          </Intro>
          <HeroArt />
        </Hero>
        {/* 2026-11-23 (QA sweep): "Play the computer" is three dozen buttons since every game with
            computer players is in it; from the keyboard, a way past them to the games (WCAG 2.4.1).
            Out of sight until it has the focus */}
        <SkipLink
          href="#lobby-games"
          onClick={(event) => {
            event.preventDefault()
            document.getElementById('lobby-games')?.focus()
          }}
        >
          {t('lobby.skipToGames')}
        </SkipLink>
        {/* 2026-12-23 (docs/BOARD-PERF.md §17): its room kept while its code comes in */}
        <Suspense
          fallback={
            <QuickPlaySpace aria-hidden="true">
              <div />
            </QuickPlaySpace>
          }
        >
          <QuickPlay disabled={creating} paused={paused} onPlay={handleNewRoom} />
        </Suspense>
        {/* The games first: on a phone a list of rooms must not push "New room" off the screen */}
        <GamesSection id="lobby-games" tabIndex={-1} aria-labelledby="lobby-games-title">
          <SectionTitle id="lobby-games-title">{t('lobby.games')}</SectionTitle>
          <PublicChoice>
            <PublicCheck
              type="checkbox"
              checked={listPublicly}
              onChange={(event) => setListPublicly(event.target.checked)}
            />
            <span>
              {t('lobby.publicRooms.choice')}
              <PublicHint>{t('lobby.publicRooms.choiceHint')}</PublicHint>
            </span>
          </PublicChoice>
          <Grid>
            {LOBBY_GAMES.map((game, index) => (
              <li key={game.id}>
                <GameCard
                  game={game}
                  index={index}
                  disabled={creating}
                  paused={paused.includes(game.id)}
                  onNewRoom={() => handleNewRoom(game.id)}
                />
              </li>
            ))}
          </Grid>
        </GamesSection>
        <Suspense>
          <PublicRooms />
        </Suspense>
        {/* Signing in (e1-t13) is optional, so it comes last: not in the top bar, which stays one
            row on a 360 px phone, and not above the games, which must start on a phone's first
            screen. Nothing at all while sign-in is not configured */}
        {account === null && (
          <SignInRow>
            {nickname === null && profile}
            <AccountControl />
          </SignInRow>
        )}
      </Main>
      {nicknamePart}
    </>
  )
}

/** The hero's picture on a wide screen: the games' arena (GameArt.tsx). Only for the eye */
function HeroArt() {
  const t = useT()
  return (
    <Art aria-hidden="true">
      <Suspense>
        <HeroArena glyph={t('home.heroGlyph')} />
      </Suspense>
    </Art>
  )
}

// So that the first game's "New room" is on a phone's first screen
const Main = styled.main`
  display: grid;
  gap: ${space.xl}px;
  width: min(1120px, 100%);
  margin: 0 auto;
  padding: ${space.lg}px ${space.lg}px ${space.xxxl}px;

  @media (max-width: 480px) {
    gap: ${space.lg}px;
    padding-top: ${space.md}px;
  }
`

const Hero = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: center;
  gap: ${space.xl}px;

  @media (min-width: 900px) {
    grid-template-columns: minmax(0, 1.2fr) minmax(0, 1fr);
    padding: ${space.xl}px 0;
  }
`

const Intro = styled.div`
  display: grid;
  justify-items: start;
  gap: ${space.sm}px;

  & > form {
    justify-self: stretch;
    max-width: 560px;
    margin-top: ${space.md}px;
  }

  @media (max-width: 480px) {
    & > form {
      margin-top: ${space.xs}px;
    }
  }
`

// A slanted magenta tag
// A phone needs the height for the first game
const Eyebrow = styled.p`
  ${clippedFill(slantClip(10), color.magenta)}
  margin: 0;
  padding: ${space.xs}px ${space.lg}px;
  color: ${color.onAccent};
  ${displayType}
  font-size: ${fontSize.sm}px;

  @media (max-width: 480px) {
    display: none;
  }
`

const Title = styled.h1`
  margin: 0;
  font-family: ${font.display};
  font-size: clamp(${fontSize.xxl}px, 8vw, 96px);
  font-style: italic;
  font-weight: 900;
  line-height: 1;
  letter-spacing: 0.02em;
  text-shadow: 0 0 ${space.xxl}px color-mix(in srgb, ${color.brand} 45%, transparent);
`

// The title says enough on a phone, whose first screen is for the first game (2026-11-23)
const Tagline = styled.p`
  margin: 0;
  max-width: 34em;
  color: ${color.muted};
  font-size: ${fontSize.lg}px;

  @media (max-width: 480px) {
    display: none;
  }
`

const PlayingAs = styled.p`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xs}px ${space.sm}px;
  margin: 0;
  overflow-wrap: anywhere;
`

// Hidden on a phone, where the games must start on the first screen
const Art = styled.div`
  width: min(100%, 400px);
  aspect-ratio: 1;
  justify-self: center;

  @media (max-width: 899px) {
    display: none;
  }
`

const SignInRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${space.md}px;

  &:empty {
    display: none;
  }
`

// A broadcast heading (2026-11-23): a slanted bar in the hue, the title, a hairline to the edge
const SkipLink = styled.a`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;

  &:focus {
    position: static;
    width: auto;
    height: auto;
    clip-path: none;
    justify-self: start;
    color: ${color.accent};
  }
`

/** The skip link's target: focused by script only, no ring of its own around the whole list */
/**
 * 2026-12-23 (docs/BOARD-PERF.md §17, owner's choice): "Play the computer" is its own chunk and came in
 * some 370 ms after the first paint, pushing the games down (the home page's layout shift, 0.11). Its
 * room is kept empty meanwhile, as tall as it comes, measured in both languages. 2026-12-23 (§21): by
 * its own width (a container query), as its rows of tiles go, not the window's, which counts a
 * scrollbar: its tiles go 3 to a row from 584 px, 5 from 724, 7 from 1004 (132 px each, 8 apart,
 * 16 px of padding a side). A phone (480 px and under) folds it, by the window as QuickPlay does; an
 * English title wraps under 336 px. An empty block with nothing drawn in it
 */
const QuickPlaySpace = styled.div`
  container-type: inline-size;

  & > div {
    min-height: 491.2px;
  }

  &:lang(zh) > div {
    min-height: 412.4px;
  }

  @container (width < 1040px) {
    &:lang(zh) > div {
      min-height: 454.4px;
    }
  }

  @container (width < 1004px) {
    & > div {
      min-height: 685px;
    }

    &:lang(zh) > div {
      min-height: 604px;
    }
  }

  @container (width < 724px) {
    & > div {
      min-height: 857px;
    }

    &:lang(zh) > div {
      min-height: 736px;
    }
  }

  @container (width < 584px) {
    & > div {
      min-height: 1008px;
    }

    &:lang(zh) > div {
      min-height: 887px;
    }
  }

  @media (max-width: 480px) {
    & > div,
    &:lang(zh) > div {
      min-height: 60px;
    }
  }

  @container (width < 336px) {
    &:not(:lang(zh)) > div {
      min-height: 71.2px;
    }
  }
`

const GamesSection = styled.section`
  &&:focus,
  &&:focus-visible {
    outline: none;
  }
`

const SectionTitle = styled.h2`
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  margin: 0 0 ${space.md}px;
  ${displayType}
  font-size: ${fontSize.xl}px;

  &::before,
  &::after {
    content: '';
    flex: none;
    width: ${space.sm}px;
    height: 0.9em;
    background: ${color.accent};
    transform: skewX(${SLANT});
  }

  &::after {
    flex: 1;
    height: 1px;
    background: linear-gradient(90deg, ${color.accent}, transparent);
    transform: none;
  }

  @media (max-width: 480px) {
    margin-bottom: ${space.sm}px;
  }
`

const PublicChoice = styled.label`
  display: flex;
  align-items: flex-start;
  gap: ${space.sm}px;
  min-height: 44px;
  margin-bottom: ${space.md}px;
  font-weight: 700;
  cursor: pointer;

  /* A phone says who can see the room once it is ticked: the first game's New room needs the
     height (2026-11-23) */
  @media (max-width: 480px) {
    margin-bottom: ${space.sm}px;

    &:not(:has(input:checked)) small {
      display: none;
    }
  }
`

const PublicCheck = styled.input`
  flex: none;
  width: 20px;
  height: 20px;
  margin: 2px 0 0;
  accent-color: ${color.accent};
`

const PublicHint = styled.small`
  display: block;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  font-weight: 400;
`

// 280px columns: three at most on a desktop, one on a phone
const Grid = styled.ul`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
  gap: ${space.lg}px;
  margin: 0;
  padding: 0;
  list-style: none;
`

// The installed app's join box, above everything else on the page
const AppJoin = styled.section`
  display: grid;
  min-width: 0;
  gap: ${space.sm}px;
  padding: ${space.md}px;
  background: ${color.sunken};
  box-shadow: inset 4px 0 0 ${color.accent};
`
