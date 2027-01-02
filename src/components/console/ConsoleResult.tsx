// 2026-12-31 [prototype]: how a table game ended, as a console's screen (A's layout, B's neon), on a
// wide screen only (ResultPanel.tsx picks it; a phone keeps the panel as it was). The standings as big
// rows, the winner pushed out in the game's hue; what comes next as thick buttons (Rematch, Back to the
// waiting room, Replay, Back to the lobby); the keys on a hint bar. Solid edges and transforms only:
// no blur, nothing that moves on its own
import { useId, useRef, type CSSProperties, type ReactNode } from 'react'
import styled from 'styled-components'
import { CONSOLE_MESSAGES } from '../../../shared/console/i18n.ts'
import type { GameResult, Standing } from '../../../shared/games/types.ts'
import type { RoomView } from '../../../shared/protocol.ts'
import { registerMessages, type TextKey } from '../../i18n/t.ts'
import { useLanguage, useT } from '../../i18n/useT.ts'
import { memberName } from '../../lib/memberName.ts'
import { isPlainClick } from '../../lib/router.tsx'
import { displayType, monoType, SLANT } from '../../styles/esports.ts'
import { color, fontSize, gameHue, seatColor, space } from '../../styles/tokens.ts'
import { Avatar } from '../Avatar.tsx'
import { DissolveButton } from '../HostControls.tsx'
import { offlineSeated, seatedMembers } from '../roomParts.ts'
import { Hint, HintKeys, HintNote, Hints, Key } from './hints.ts'
import { Panel, slab, Thick, ThickLink } from './slab.ts'
import { stepIn, useConsoleKeys } from './useConsoleKeys.ts'

registerMessages(CONSOLE_MESSAGES)

export interface ConsoleResultProps {
  view: RoomView
  you: string
  result: GameResult
  headline?: ReactNode
  detail?(standing: Standing): ReactNode
  unranked?: boolean
  extra?: ReactNode
  onRematch(): void
  onReopen(): void
  onDissolve(): void
  onLeave?(): void
}

export default function ConsoleResult({
  view,
  you,
  result,
  headline,
  detail,
  unranked,
  extra,
  onRematch,
  onReopen,
  onDissolve,
  onLeave,
}: ConsoleResultProps) {
  const t = useT()
  const language = useLanguage()
  const noteId = useId()
  const screen = useRef<HTMLElement>(null)
  const actions = useRef<HTMLDivElement>(null)
  const seated = seatedMembers(view)
  const isHost = view.members[you]?.host === true
  const offline = offlineSeated(seated)
  const enough = seated.length >= view.room.minPlayers
  const canRematch = isHost && enough && offline.length === 0
  const note = !isHost
    ? t('room.ended.waitForHost')
    : !enough
      ? t('room.waiting.needPlayers', { count: view.room.minPlayers })
      : offline.length > 0
        ? t('room.host.waitingOffline', { names: new Intl.ListFormat(language).format(offline) })
        : t('room.ended.host')

  // The keys, from the result's own part of the page: left and right between its big buttons, R a
  // rematch (the host's, when it can be)
  useConsoleKeys((event, target) => {
    const onPage = target === null || target === document.body
    if (!onPage && !(screen.current?.contains(target) ?? false)) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const list = [...(actions.current?.querySelectorAll<HTMLElement>('[data-console-action]') ?? [])].filter(
        (one) => !(one as HTMLButtonElement).disabled,
      )
      if (list.length === 0) return
      event.preventDefault()
      const from = list.includes(target as HTMLElement) ? (target as HTMLElement) : null
      const next = stepIn(list, from, event.key === 'ArrowRight' ? 1 : -1)
      list[Math.max(next, 0)]?.focus()
    } else if ((event.key === 'r' || event.key === 'R') && canRematch) {
      event.preventDefault()
      onRematch()
    }
  })

  return (
    <Screen
      ref={screen}
      aria-label={t('room.result.heading')}
      data-testid="console-result"
      style={{ '--hue': gameHue(view.room.gameId) } as CSSProperties}
    >
      <Head>
        <Kicker>
          <span>{t('room.result.final')}</span>
        </Kicker>
        <Title>{t('room.result.heading')}</Title>
        {headline && <Headline>{headline}</Headline>}
        <Summary>{t(result.summary.key as TextKey, result.summary.params)}</Summary>
      </Head>

      <Standings>
        {result.standings.map((standing) => {
          const member = seated.find((candidate) => candidate.seat === standing.seat)
          const name = member
            ? memberName(member, view.room.gameId)
            : t('room.waiting.seat', { seat: standing.seat + 1 })
          const top = !unranked && standing.rank === 1
          const said =
            detail?.(standing) ?? (standing.score !== null ? t('room.result.score', { score: standing.score }) : null)
          return (
            <Row key={standing.seat} data-top={top ? '' : undefined}>
              {!unranked && <Place data-place="">{t('room.result.place', { rank: standing.rank })}</Place>}
              <Avatar name={name} tint={seatColor(standing.seat)} size={top ? 56 : 40} />
              <Who data-who="">
                <Name>
                  {name}
                  {member?.id === you && <YouMark> · {t('room.waiting.badge.you')}</YouMark>}
                  {top && <WinnerTag>{t('room.result.winner')}</WinnerTag>}
                </Name>
                <Small>{t(standing.note.key as TextKey, standing.note.params)}</Small>
              </Who>
              {said && <Said data-said="">{said}</Said>}
            </Row>
          )
        })}
      </Standings>

      {extra && <Extra>{extra}</Extra>}

      <Actions ref={actions}>
        {isHost && (
          <Thick
            $primary
            type="button"
            data-console-action=""
            disabled={!canRematch}
            aria-describedby={canRematch ? undefined : noteId}
            onClick={onRematch}
          >
            <span>{t('room.host.rematch')}</span>
          </Thick>
        )}
        {isHost && (
          <Thick type="button" data-console-action="" onClick={onReopen}>
            <span>{t('room.host.reopen')}</span>
          </Thick>
        )}
        {/* Not inside a replay, which is the only place nobody is `you` */}
        {you !== '' && (
          <ThickLink to={`/r/${view.room.id}/replay`} data-console-action="">
            <span>{t('room.result.replay')}</span>
          </ThickLink>
        )}
        {/* Leaving the room only on a plain click, as BackButton does: Ctrl, Cmd or Shift opens the
            lobby in another tab and leaves this one in the room */}
        <ThickLink
          to="/"
          onClick={onLeave && ((event) => isPlainClick(event) && onLeave())}
          data-console-action=""
        >
          <span>{t('room.backToLobby')}</span>
        </ThickLink>
      </Actions>
      {isHost && (
        <Dissolve>
          <DissolveButton onDissolve={onDissolve} />
        </Dissolve>
      )}

      <Foot>
        <HintKeys aria-hidden="true">
          <Hint>
            <Key>←</Key>
            <Key>→</Key>
            {t('console.result.pick')}
          </Hint>
          <Hint>
            {/* // i18n-ignore-next-line: a key's own name */}
            <Key>Enter</Key>
            {t('console.result.go')}
          </Hint>
          {canRematch && (
            <Hint>
              {/* // i18n-ignore-next-line: a key's own name */}
              <Key>R</Key>
              {t('room.host.rematch')}
            </Hint>
          )}
        </HintKeys>
        <HintNote id={noteId} role="status">
          {note}
        </HintNote>
      </Foot>
    </Screen>
  )
}

const Screen = styled.section`
  display: grid;
  gap: ${space.lg}px;
  padding: ${space.xl}px ${space.xl}px 0;
  background: ${color.surface};
  box-shadow:
    inset 0 6px 0 var(--hue),
    inset 0 0 0 1px ${color.line},
    0 8px 0 color-mix(in srgb, ${color.surface} 50%, #000);

  & p {
    margin: 0;
  }
`

const Head = styled.div`
  display: grid;
  gap: ${space.xs}px;
  justify-items: start;
`

// A slanted tag in the game's hue over the title
const Kicker = styled.p`
  padding: ${space.xs}px ${space.lg}px;
  background: var(--hue);
  color: ${color.onAccent};
  ${displayType}
  font-size: ${fontSize.sm}px;
  text-transform: uppercase;
  transform: skewX(${SLANT});

  & > span {
    display: inline-block;
    transform: skewX(calc(-1 * ${SLANT}));
  }
`

const Title = styled.h2`
  margin: 0;
  ${displayType}
  font-size: 56px;
  line-height: 1;
`

const Headline = styled.p`
  font-size: ${fontSize.xl}px;
  font-weight: 700;
  overflow-wrap: anywhere;
`

const Summary = styled.p`
  color: ${color.muted};
`

const Standings = styled.ol`
  container: standings / inline-size;
  display: grid;
  gap: ${space.md}px;
  margin: 0;
  padding: 0 ${space.xl}px 0 ${space.md}px;
  list-style: none;
`

// A standing as a thick slab; the winner's in the game's hue and pushed out. Told by its place and
// its tag too, not by the look alone
// 2027-01-02: a grid, not the slab's row, so that what the game says of a standing (Promotion's office,
// a whole sentence) takes at most 40% of it and the name keeps the rest: it used to take all it
// wanted, and on a 1280 px screen the name went one letter to a line. Where the list is narrow, it
// goes under the name instead
const Row = styled.li`
  ${slab}
  --face: ${color.sunken};
  display: grid;
  grid-template-columns: auto auto minmax(0, 1fr) fit-content(40%);
  grid-template-areas: 'place avatar who said';
  column-gap: ${space.lg}px;
  row-gap: ${space.xs}px;
  min-height: 60px;
  padding: ${space.xs}px ${space.xl}px ${space.xs}px ${space.lg}px;
  cursor: default;

  &[data-top] {
    --face: var(--hue);
    min-height: 88px;
    color: ${color.onAccent};
    transform: skewX(${SLANT}) translateX(${space.lg}px);
  }

  &:active:not(:disabled) {
    transform: skewX(${SLANT});
    box-shadow:
      inset 0 0 0 1px ${color.line},
      0 6px 0 var(--edge);
  }

  &[data-top]:active {
    transform: skewX(${SLANT}) translateX(${space.lg}px);
  }

  & > :not([data-place], [data-who], [data-said]) {
    grid-area: avatar;
  }

  /* Unranked: no place, so the avatar starts the row */
  &:not(:has(> [data-place])) {
    grid-template-columns: auto minmax(0, 1fr) fit-content(40%);
    grid-template-areas: 'avatar who said';
  }

  @container standings (max-width: 640px) {
    grid-template-columns: auto auto minmax(0, 1fr);
    grid-template-areas:
      'place avatar who'
      'place avatar said';

    &:not(:has(> [data-place])) {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-areas:
        'avatar who'
        'avatar said';
    }
  }
`

const Place = styled.span`
  grid-area: place;
  min-width: 3.2em;
  ${displayType}
  font-size: ${fontSize.xl}px;
  text-align: center;

  [data-top] > & {
    font-size: 40px;
  }
`

const Who = styled.div`
  grid-area: who;
  min-width: 0;
  overflow-wrap: anywhere;
`

const Name = styled.div`
  ${displayType}
  font-size: ${fontSize.lg}px;

  [data-top] > * > & {
    font-size: ${fontSize.xxl}px;
  }
`

const YouMark = styled.span`
  opacity: 0.75;
`

const WinnerTag = styled.span`
  display: inline-block;
  margin-left: ${space.sm}px;
  padding: 0 ${space.sm}px;
  border: 2px solid currentColor;
  font-size: ${fontSize.sm}px;
  text-transform: uppercase;
  vertical-align: middle;
`

const Small = styled.div`
  font-size: ${fontSize.sm}px;
  opacity: 0.8;
`

const Said = styled.span`
  grid-area: said;
  min-width: 0;
  overflow-wrap: anywhere;
  text-align: right;
  ${monoType}
  font-size: ${fontSize.lg}px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;

  @container standings (max-width: 640px) {
    text-align: left;
    font-size: ${fontSize.md}px;
  }
`

const Extra = styled(Panel)`
  padding: ${space.md}px ${space.lg}px ${space.md}px ${space.xl}px;
  overflow: visible;
`

const Actions = styled.div`
  display: flex;
  flex-wrap: nowrap;
  gap: ${space.lg}px;
  padding: ${space.sm}px ${space.sm}px ${space.sm}px;
`

const Dissolve = styled.div`
  display: flex;
  justify-content: flex-end;
`

const Foot = styled(Hints)`
  margin: 0 -${space.xl}px;
`
