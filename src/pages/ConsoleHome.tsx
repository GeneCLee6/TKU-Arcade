// 2026-12-30 [prototype] (owner: "still looks like a web page"): the lobby on a wide screen as a games
// console's menu. One screen, no page scroll: the games in a column of thick buttons on the left, the
// chosen one pushed out with a focus frame; on the right its picture, facts and ways in, and the other
// panels of the lobby (Play the computer, the public rooms, joining by number) as tabs; a hint bar at
// the foot. The arrow keys, Enter and Esc work it, the mouse and touch as ever. Only a screen at least
// 1200 x 760 shows it (HomePage); anything smaller keeps the lobby as it was. Its own chunk.
// Depth is drawn with solid shadows and transforms only: no blur, and nothing moves while it is idle.
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import styled, { css } from 'styled-components'
import { APP_NAME } from '../../shared/app.ts'
import { CONSOLE_MESSAGES } from '../../shared/console/i18n.ts'
import { LOBBY_GAMES, type GameCard } from '../../shared/games/lobby.ts'
import { QUICK_BOT_LEVEL, quickBotCount } from '../../shared/games/quickBots.ts'
import type { QuickBots } from '../../shared/protocol.ts'
import { AccountControl } from '../components/AccountControl.tsx'
import { Button } from '../components/Button.tsx'
import { ButtonLink } from '../components/ButtonLink.tsx'
import { GameCover } from '../components/GameArt.tsx'
import { InstallApp } from '../components/InstallApp.tsx'
import { TopBar } from '../components/TopBar.tsx'
import { JoinRoomForm } from '../components/JoinRoomForm.tsx'
import { LoadingState } from '../components/States.tsx'
import { registerMessages } from '../i18n/t.ts'
import { useT } from '../i18n/useT.ts'
import { Link } from '../lib/router.tsx'
import { hasRules } from '../lib/rulesList.ts'
import { displayType, monoType, SLANT } from '../styles/esports.ts'
import { color, fontSize, gameHue, space } from '../styles/tokens.ts'

const PublicRooms = lazy(() =>
  import('../components/PublicRooms.tsx').then(({ PublicRooms }) => ({ default: PublicRooms })),
)
const QuickPlay = lazy(() => import('../components/QuickPlay.tsx'))

registerMessages(CONSOLE_MESSAGES)

const GAMES = LOBBY_GAMES

type Tab = 'about' | 'computer' | 'rooms' | 'join'
const TABS: readonly Tab[] = ['about', 'computer', 'rooms', 'join']

export interface ConsoleHomeProps {
  /** A room is being created: a second press would make a second room */
  creating: boolean
  /** Paused by the owner (e12-t11) */
  paused: readonly string[]
  listPublicly: boolean
  onListPublicly(listed: boolean): void
  onNewRoom(gameId: string, bots?: QuickBots): void
  /** Who is playing, on the hint bar's right end: the account's name, or else the nickname */
  accountName: string | null
  nickname: string | null
  onChangeNickname(): void
  /** The join box afresh after Back (HomePage's `visit`) */
  joinKey: number
}

export default function ConsoleHome({
  creating,
  paused,
  listPublicly,
  onListPublicly,
  onNewRoom,
  accountName,
  nickname,
  onChangeNickname,
  joinKey,
}: ConsoleHomeProps) {
  const t = useT()
  const [chosen, setChosen] = useState(0)
  const [tab, setTab] = useState<Tab>('about')
  const menu = useRef<HTMLUListElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLDivElement>(null)
  const screen = useRef<HTMLElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const game = GAMES[chosen] as GameCard
  const name = t(`${game.meta.i18nKey}.name`)
  const stopped = paused.includes(game.id)

  const itemAt = (index: number) =>
    menu.current?.querySelectorAll<HTMLButtonElement>('[data-console-game]')[index]

  const choose = useCallback((index: number, focus: boolean) => {
    const next = (index + GAMES.length) % GAMES.length
    setChosen(next)
    setTab('about')
    const item = menu.current?.querySelectorAll<HTMLButtonElement>('[data-console-game]')[next]
    item?.scrollIntoView({ block: 'nearest' })
    if (focus) item?.focus()
  }, [])

  // Joining by number: its tab, with the focus in the number's box
  const openJoin = () => {
    setTab('join')
    requestAnimationFrame(() => panel.current?.querySelector<HTMLInputElement>('input')?.focus())
  }

  const newRoom = useCallback(() => {
    if (!creating && !paused.includes(game.id)) onNewRoom(game.id)
  }, [creating, paused, game.id, onNewRoom])

  // The keys, from anywhere on the page but a field or a dialog: up and down choose a game, Enter opens
  // its room, right goes to its buttons and left back, Esc comes back to the menu
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target instanceof HTMLElement ? event.target : null
      if (target?.closest('input, textarea, select, [contenteditable="true"], dialog')) return
      const onPage = target === null || target === document.body
      const onGame = target?.hasAttribute('data-console-game') === true
      // Up and down from the page itself only while the game's panel shows: on another tab they are
      // the page's (its list scrolls), not a way back to the games
      const inMenu = (onPage && tab === 'about') || (menu.current?.contains(target) ?? false)
      const inActions = actions.current?.contains(target) ?? false
      const inTabs = tabs.current?.contains(target) ?? false
      const buttons = () => [
        ...(actions.current?.querySelectorAll<HTMLElement>('[data-console-action]') ?? []),
      ]
      switch (event.key) {
        case 'ArrowDown':
        case 'ArrowUp':
          if (!inMenu) return
          event.preventDefault()
          choose(chosen + (event.key === 'ArrowDown' ? 1 : -1), true)
          return
        case 'Home':
        case 'End':
          if (!inMenu) return
          event.preventDefault()
          choose(event.key === 'Home' ? 0 : GAMES.length - 1, true)
          return
        case 'ArrowRight':
        case 'ArrowLeft': {
          if (target?.hasAttribute('data-console-listed')) {
            event.preventDefault()
            onListPublicly(!listPublicly)
            return
          }
          if (inTabs) {
            event.preventDefault()
            const at = TABS.indexOf(tab) + (event.key === 'ArrowRight' ? 1 : -1)
            const next = TABS[(at + TABS.length) % TABS.length] as Tab
            setTab(next)
            tabs.current?.querySelector<HTMLElement>(`[data-console-tab="${next}"]`)?.focus()
            return
          }
          if (inMenu && event.key === 'ArrowRight') {
            event.preventDefault()
            setTab('about')
            requestAnimationFrame(() =>
              buttons()
                .find((one) => !one.hasAttribute('disabled'))
                ?.focus(),
            )
            return
          }
          if (inActions && target !== null) {
            event.preventDefault()
            const list = buttons().filter((one) => !one.hasAttribute('disabled'))
            const at = list.indexOf(target) + (event.key === 'ArrowRight' ? 1 : -1)
            if (at < 0) itemAt(chosen)?.focus()
            else list[Math.min(at, list.length - 1)]?.focus()
          }
          return
        }
        case 'Enter':
          // On a game, focused: open its room (a click on it only chooses it). Not from the page
          // itself, where nothing says Enter would make a room
          if (!onGame) return
          event.preventDefault()
          newRoom()
          return
        case 'Escape':
          // Only in the page's own part: the top bar's menus have their own Esc
          if (!onPage && !(screen.current?.contains(target) ?? false)) return
          event.preventDefault()
          setTab('about')
          itemAt(chosen)?.focus()
          return
      }
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [chosen, tab, choose, newRoom, listPublicly, onListPublicly])

  const { minPlayers, maxPlayers, minutes, i18nKey } = game.meta
  const players =
    minPlayers === maxPlayers
      ? t('lobby.players.exact', { count: minPlayers })
      : t('lobby.players.range', { min: minPlayers, max: maxPlayers })
  const bots: QuickBots = { count: quickBotCount(game.id, game.meta), level: QUICK_BOT_LEVEL }

  return (
    <Frame>
      <TopBar />
      <Screen data-testid="console-home" ref={screen}>
        <PageTitle>{APP_NAME}</PageTitle>
        <Menu aria-label={t('lobby.games')}>
          <MenuList ref={menu}>
            {GAMES.map((one, index) => {
              const label = t(`${one.meta.i18nKey}.name`)
              const { minPlayers: min, maxPlayers: max } = one.meta
              return (
                <li key={one.id}>
                  <Item
                    type="button"
                    style={{ '--hue': gameHue(one.id) } as CSSProperties}
                    aria-current={index === chosen ? 'true' : undefined}
                    tabIndex={index === chosen ? 0 : -1}
                    onClick={() => choose(index, false)}
                    data-console-game={one.id}
                  >
                    <ItemName>{label}</ItemName>
                    {/* A screen reader hears "2 to 6 players", not "2 dash 6" */}
                    <ItemFacts aria-hidden="true">{min === max ? min : `${min}–${max}`}</ItemFacts>
                    <Unseen>
                      {min === max
                        ? t('lobby.players.exact', { count: min })
                        : t('console.players.range', { min, max })}
                    </Unseen>
                  </Item>
                </li>
              )
            })}
          </MenuList>
        </Menu>

        <Stage style={{ '--hue': gameHue(game.id) } as CSSProperties}>
          <Tabs role="tablist" aria-label={name} ref={tabs}>
            {TABS.map((one) => (
              <TabButton
                key={one}
                type="button"
                role="tab"
                id={`console-tab-${one}`}
                aria-selected={tab === one}
                aria-controls="console-panel"
                tabIndex={tab === one ? 0 : -1}
                onClick={() => setTab(one)}
                data-console-tab={one}
              >
                {one === 'about'
                  ? name
                  : one === 'computer'
                    ? t('lobby.quick.title')
                    : one === 'rooms'
                      ? t('lobby.publicRooms.heading')
                      : t('lobby.join.appTitle')}
              </TabButton>
            ))}
          </Tabs>
          <Panel ref={panel} id="console-panel" role="tabpanel" aria-labelledby={`console-tab-${tab}`}>
            {tab === 'about' && (
              <About>
                <Name>{name}</Name>
                <Facts>
                  <span>{players}</span>
                  <span>{t('lobby.minutes', { minutes })}</span>
                  {(game.meta.computer === true || game.meta.tryAlone !== undefined) && (
                    <span data-computer>{t('lobby.computerTag')}</span>
                  )}
                </Facts>
                <Summary>{t(`${i18nKey}.summary`)}</Summary>
                <Art aria-hidden="true">
                  <GameCover gameId={game.id} index={chosen} />
                </Art>
                {stopped && <Paused role="note">{t('lobby.paused')}</Paused>}
                <Actions ref={actions}>
                  <Thick
                    type="button"
                    $primary
                    disabled={creating || stopped}
                    onClick={newRoom}
                    data-console-action
                    data-console-new
                  >
                    <span>{t('lobby.newRoom')}</span>
                  </Thick>
                  {game.meta.computer === true && (
                    <Thick
                      type="button"
                      disabled={creating || stopped}
                      onClick={() => onNewRoom(game.id, bots)}
                      data-console-action
                    >
                      <span>{t('lobby.quick.title')}</span>
                    </Thick>
                  )}
                  {game.meta.tryAlone !== undefined && (
                    <ThickLink to={game.meta.tryAlone} data-console-action data-try={game.id}>
                      <span>{t(`${i18nKey}.tryAlone`)}</span>
                    </ThickLink>
                  )}
                  {hasRules(game.id) && (
                    <ThickLink
                      to={`/games/${game.id}/rules`}
                      aria-label={t('rules.pageTitle', { game: name })}
                      data-console-action
                    >
                      <span>{t('rules.howToPlay')}</span>
                    </ThickLink>
                  )}
                  <Thick type="button" onClick={openJoin} data-console-action>
                    <span>{t('lobby.join.appTitle')}</span>
                  </Thick>
                </Actions>
                <Listed
                  type="button"
                  role="switch"
                  aria-checked={listPublicly}
                  aria-describedby="console-listed-hint"
                  onClick={() => onListPublicly(!listPublicly)}
                  data-console-listed
                >
                  <span>{t('console.listed')}</span>
                  <ListedValue>
                    <span aria-hidden="true">◀</span>
                    {t(listPublicly ? 'console.listed.on' : 'console.listed.off')}
                    <span aria-hidden="true">▶</span>
                  </ListedValue>
                </Listed>
              </About>
            )}
            {tab === 'computer' && (
              <Scroll>
                <Suspense fallback={<LoadingState inline label={t('common.loading')} />}>
                  <QuickPlay disabled={creating} paused={paused} onPlay={onNewRoom} />
                </Suspense>
              </Scroll>
            )}
            {tab === 'rooms' && (
              <Scroll>
                <Suspense fallback={<LoadingState inline label={t('common.loading')} />}>
                  <PublicRooms />
                </Suspense>
              </Scroll>
            )}
            {tab === 'join' && (
              <JoinBox>
                <JoinRoomForm key={joinKey} prominent />
              </JoinBox>
            )}
          </Panel>
        </Stage>

        <Hints>
          {/* What the keys do, for the eyes: each key's work is on its control too */}
          <HintKeys aria-hidden="true">
            <Hint>
              <Key>↑</Key>
              <Key>↓</Key>
              {t('console.choose')}
            </Hint>
            <Hint>
              {/* // i18n-ignore-next-line: a key's own name */}
              <Key>Enter</Key>
              {t('lobby.newRoom')}
            </Hint>
            <Hint>
              <Key>→</Key>
              {t('console.more')}
            </Hint>
            <Hint>
              {/* // i18n-ignore-next-line: a key's own name */}
              <Key>Esc</Key>
              {t('console.back')}
            </Hint>
          </HintKeys>
          <HintNote id="console-listed-hint">
            {t(listPublicly ? 'console.listed.onHint' : 'console.listed.offHint')}
          </HintNote>
          <Who>
            {accountName !== null ? (
              <span>{t('account.playingAs', { name: accountName })}</span>
            ) : (
              nickname !== null && (
                <>
                  <span>{t('lobby.playingAs', { name: nickname })}</span>
                  <Button $variant="ghost" $size="sm" onClick={onChangeNickname}>
                    {t('lobby.changeNickname')}
                  </Button>
                </>
              )
            )}
            <ButtonLink to="/me" $variant="secondary" $size="sm" data-testid="profile-link">
              {t('lobby.profile')}
            </ButtonLink>
            <AccountControl />
            <InstallApp />
          </Who>
        </Hints>
      </Screen>
    </Frame>
  )
}

// The page's own heading, for a screen reader: the top bar already shows the name
const PageTitle = styled.h1`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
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

// The top bar and the menu: the window's height and not a pixel more
const Frame = styled.div`
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100dvh;
  overflow: hidden;
`

// The page under the top bar, all of it, and nothing past it
const Screen = styled.main`
  display: grid;
  grid-template-columns: 400px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  gap: ${space.lg}px ${space.xl}px;
  min-height: 0;
  padding: ${space.lg}px ${space.xl}px 0;
`

const Menu = styled.nav`
  min-height: 0;
  /* Room for the chosen one to stand out, and for its frame */
  margin: 0 -${space.lg}px;
  padding: 0 ${space.lg}px;
  overflow: hidden auto;
  scrollbar-width: thin;
`

const MenuList = styled.ul`
  display: grid;
  gap: ${space.sm}px;
  margin: 0;
  padding: ${space.sm}px 40px ${space.md}px ${space.lg}px;
  list-style: none;
`

// A thick slab: a solid edge under it, pressed down when pressed. Slanted like the site's buttons
const slab = css`
  --edge: color-mix(in srgb, var(--face) 55%, #000);
  position: relative;
  display: flex;
  align-items: center;
  border: 0;
  background: var(--face);
  color: ${color.text};
  box-shadow:
    inset 0 0 0 1px ${color.line},
    0 6px 0 var(--edge);
  transform: skewX(${SLANT});
  transition:
    transform 90ms ease-out,
    box-shadow 90ms ease-out;
  cursor: pointer;

  & > * {
    transform: skewX(calc(-1 * ${SLANT}));
  }

  &:active:not(:disabled) {
    transform: skewX(${SLANT}) translateY(4px);
    box-shadow:
      inset 0 0 0 1px ${color.line},
      0 2px 0 var(--edge);
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`

const Item = styled.button`
  ${slab}
  --face: ${color.surface};
  gap: ${space.md}px;
  width: 100%;
  min-height: 50px;
  padding: 0 ${space.lg}px 0 ${space.xl}px;
  box-shadow:
    inset 6px 0 0 var(--hue),
    inset 0 0 0 1px ${color.line},
    0 5px 0 var(--edge);
  text-align: left;

  &:hover {
    --face: color-mix(in srgb, ${color.surface} 85%, var(--hue));
  }

  &[aria-current] {
    --face: var(--hue);
    color: ${color.onAccent};
    box-shadow:
      inset 0 0 0 1px ${color.line},
      0 6px 0 var(--edge);
    transform: skewX(${SLANT}) translateX(${space.lg}px);
  }

  /* The pointer at the chosen one */
  &[aria-current]::before {
    content: '';
    position: absolute;
    left: -${space.xl}px;
    top: 50%;
    margin-top: -9px;
    border: 9px solid transparent;
    border-left: 13px solid ${color.text};
    transform: skewX(calc(-1 * ${SLANT}));
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 4px;
  }
`

const ItemName = styled.span`
  ${displayType}
  font-size: ${fontSize.lg}px;
  white-space: nowrap;
`

const ItemFacts = styled.span`
  ${monoType}
  margin-left: auto;
  font-size: ${fontSize.sm}px;
`

const Stage = styled.section`
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  min-height: 0;
`

const Tabs = styled.div`
  display: flex;
  gap: ${space.sm}px;
  padding: 0 0 ${space.md}px ${space.sm}px;
`

const TabButton = styled.button`
  ${slab}
  --face: ${color.surface};
  min-height: 44px;
  padding: 0 ${space.lg}px;
  ${displayType}
  font-size: ${fontSize.md}px;
  box-shadow:
    inset 0 0 0 1px ${color.line},
    0 4px 0 var(--edge);

  &[aria-selected='true'] {
    --face: ${color.accent};
    color: ${color.onAccent};
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 3px;
  }
`

// The stage: a panel with a solid edge of the game's hue down its left
const Panel = styled.div`
  min-height: 0;
  background: ${color.surface};
  box-shadow:
    inset 6px 0 0 var(--hue),
    inset 0 0 0 1px ${color.line},
    0 8px 0 color-mix(in srgb, ${color.surface} 50%, #000);
  overflow: hidden;
`

const About = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: ${space.xl}px ${space.xxl}px ${space.xl}px 56px;
`

// The game's cover, large, between its words and its buttons; in the game's hue
const Art = styled.div`
  flex: 1;
  min-height: 0;
  margin: 0 0 ${space.lg}px;
  color: var(--hue);
  box-shadow: inset 0 0 0 1px ${color.line};
`

const Name = styled.h2`
  position: relative;
  margin: 0 0 ${space.sm}px;
  ${displayType}
  font-size: clamp(56px, 6vw, 104px);
  line-height: 1;
`

const Facts = styled.p`
  position: relative;
  ${monoType}
  display: flex;
  flex-wrap: wrap;
  gap: ${space.sm}px;
  margin: 0 0 ${space.md}px;

  & > span {
    padding: ${space.xs}px ${space.md}px;
    background: ${color.sunken};
    box-shadow: inset 0 0 0 1px ${color.line};
    font-size: ${fontSize.md}px;
    font-weight: 700;
  }

  & > [data-computer] {
    color: ${color.onAccent};
    background: var(--hue);
  }
`

const Summary = styled.p`
  position: relative;
  max-width: 34em;
  margin: 0 0 ${space.lg}px;
  color: ${color.muted};
  font-size: ${fontSize.lg}px;
`

const Paused = styled.p`
  position: relative;
  margin: 0 0 ${space.md}px;
  color: ${color.danger};
  font-weight: 700;
`

const Actions = styled.div`
  position: relative;
  display: flex;
  flex-wrap: wrap;

  @media (max-width: 1499px) {
    flex-wrap: nowrap;
    gap: ${space.md}px;
  }
  gap: ${space.md}px ${space.lg}px;
  padding-left: ${space.sm}px;
`

const thick = css<{ $primary?: boolean }>`
  ${slab}
  --face: ${({ $primary }) => ($primary ? 'var(--hue)' : color.sunken)};
  justify-content: center;
  min-height: 64px;
  padding: 0 ${space.xl}px;
  color: ${({ $primary }) => ($primary ? color.onAccent : color.text)};
  ${displayType}
  font-size: ${({ $primary }) => ($primary ? fontSize.xl : fontSize.lg)}px;
  text-decoration: none;

  &:hover:not(:disabled) {
    --face: ${({ $primary }) =>
      $primary
        ? 'color-mix(in srgb, var(--hue) 85%, #fff)'
        : `color-mix(in srgb, ${color.sunken} 70%, var(--hue))`};
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 4px;
  }

  /* A narrower screen: the buttons on one row still */
  @media (max-width: 1499px) {
    flex: 1 1 auto;
    min-width: 0;
    min-height: 54px;
    padding: 0 ${space.md}px;
    font-size: ${fontSize.md}px;
    white-space: nowrap;
  }
`

const Thick = styled.button<{ $primary?: boolean }>`
  ${thick}
  ${({ $primary }) => $primary && 'min-width: 240px; @media (max-width: 1499px) { min-width: 0; }'}
`

const ThickLink = styled(Link)<{ $primary?: boolean }>`
  ${thick}
`

// The room's listing as a switch of the same thickness as the buttons: ◀ its value ▶, a press (or
// left and right on it) turns it over
const Listed = styled.button`
  ${slab}
  --face: ${color.sunken};
  gap: ${space.lg}px;
  align-self: flex-start;
  min-height: 52px;
  margin: ${space.lg}px 0 0 ${space.sm}px;
  padding: 0 ${space.lg}px;
  ${displayType}
  font-size: ${fontSize.md}px;

  &[aria-checked='true'] {
    --face: color-mix(in srgb, ${color.sunken} 60%, var(--hue));
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 4px;
  }
`

const ListedValue = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${space.sm}px;
  min-width: 9em;
  justify-content: space-between;
  padding: ${space.xs}px ${space.sm}px;
  background: ${color.surface};
  box-shadow: inset 0 0 0 1px ${color.line};

  & > span {
    color: var(--hue);
    font-size: ${fontSize.sm}px;
  }

  button[aria-checked='true'] > & {
    color: ${color.onAccent};
    background: var(--hue);
  }

  button[aria-checked='true'] > & > span {
    color: inherit;
  }
`

const Scroll = styled.div`
  height: 100%;
  padding: ${space.lg}px ${space.xl}px ${space.lg}px 40px;
  overflow: hidden auto;
  scrollbar-width: thin;
`

const JoinBox = styled.div`
  display: grid;
  align-content: center;
  height: 100%;
  padding: 0 15%;
`

const Hints = styled.footer`
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: ${space.xl}px;
  min-height: 60px;
  margin: 0 -${space.xl}px;
  padding: ${space.sm}px ${space.xl}px;
  background: ${color.sunken};
  box-shadow: inset 0 1px 0 ${color.line};
`

const HintKeys = styled.span`
  display: contents;
`

const Hint = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${space.xs}px;
  font-weight: 700;
  white-space: nowrap;
`

const Key = styled.kbd`
  ${monoType}
  display: inline-grid;
  place-items: center;
  min-width: 32px;
  height: 30px;
  padding: 0 ${space.xs}px;
  background: ${color.surface};
  box-shadow:
    inset 0 0 0 1px ${color.border},
    0 3px 0 ${color.border};
  font-size: ${fontSize.sm}px;
  font-weight: 700;
`

const HintNote = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
`

const Who = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: ${space.xs}px ${space.sm}px;
  margin-left: auto;
  min-width: 0;
`
