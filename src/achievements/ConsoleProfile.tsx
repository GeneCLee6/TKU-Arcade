// 2026-12-31 [prototype]: /me as a console's screen (A's layout, B's neon), on a wide screen only
// (ProfilePage.tsx picks it; a phone keeps the page as it was). The player card down the left, its
// title as a "◀ value ▶" row (no drop-down) and its sharing as a switch row; the achievements at the
// right as a grid of squares under the categories, the stats below them, scrolling inside the panel;
// the keys on a hint bar. Solid edges and transforms only
import { useRef, type CSSProperties, type ReactNode } from 'react'
import styled from 'styled-components'
import { CONSOLE_MESSAGES } from '../../shared/console/i18n.ts'
import { BackButton } from '../components/ButtonLink.tsx'
import { Hint, HintKeys, HintNote, Hints, Key } from '../components/console/hints.ts'
import { Panel, slab } from '../components/console/slab.ts'
import { useConsoleKeys } from '../components/console/useConsoleKeys.ts'
import { ValueRow } from '../components/console/ValueRow.tsx'
import { TopBar } from '../components/TopBar.tsx'
import { registerMessages, type TextKey, type Translate } from '../i18n/t.ts'
import { displayType, monoType } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import { BadgeEmblem } from './Badge.tsx'
import { setCardShared, setTitleChoice, useCardShared, useTitleChoice } from './cardPrefs.ts'
import { evaluate, progressOf, type Category, type Rule } from './rules.ts'
import type { Stats } from './stats.ts'
import type { Saved } from './store.ts'
import { pickTitle } from './summary.ts'
import { TIER_COLORS } from './tiers.ts'

registerMessages(CONSOLE_MESSAGES)

export type Filter = 'all' | Category

export interface ConsoleProfileProps {
  t: Translate
  name: string
  percent: number
  done: readonly Rule[]
  total: number
  saved: Saved
  filters: readonly Filter[]
  filter: Filter
  onFilter(filter: Filter): void
  shown: readonly Rule[]
  date: Intl.DateTimeFormat
  /** The stats as the page has them (ProfilePage.tsx's StatsView) */
  stats: ReactNode
}

export function ConsoleProfile({
  t,
  name,
  percent,
  done,
  total,
  saved,
  filters,
  filter,
  onFilter,
  shown,
  date,
  stats,
}: ConsoleProfileProps) {
  const { unlocked } = saved
  const filterGroup = useRef<HTMLDivElement>(null)

  // Left and right step through the categories, from anywhere but a control that takes them itself.
  // 2027-01-01: the focus goes with them to the new one's button, so that Enter or a screen reader is
  // on the category shown, not the one before
  useConsoleKeys((event, target) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    if (target !== null && target !== document.body && !target.closest('[data-console-filter]')) return
    event.preventDefault()
    const at = filters.indexOf(filter)
    const to = Math.min(Math.max(at + (event.key === 'ArrowRight' ? 1 : -1), 0), filters.length - 1)
    const next = filters[to]
    if (next === undefined) return
    onFilter(next)
    filterGroup.current?.querySelectorAll<HTMLButtonElement>('button')[to]?.focus()
  })

  return (
    <Frame>
      <TopBar />
      <Screen data-testid="console-profile" style={{ '--hue': color.accent } as CSSProperties}>
        <h1 className="visually-hidden">{t('ach.profile.title')}</h1>
        <Side>
          <BackButton to="/">{t('ach.profile.back')}</BackButton>
          <Card aria-labelledby="profile-name" data-testid="profile-card">
            <Kicker>{t('ach.profile.kicker')}</Kicker>
            <PlayerName id="profile-name">{name}</PlayerName>
            <Score>
              <Big data-testid="profile-percent">{t('ach.profile.percent', { percent })}</Big>
              <span>{t('ach.profile.unlocked', { count: done.length, total })}</span>
            </Score>
            <Bar aria-hidden="true">
              <Fill style={{ width: `${percent}%` }} />
            </Bar>
            <CardRows done={done} saved={saved} t={t} />
            <Note>{t('ach.profile.local')}</Note>
          </Card>
        </Side>

        <Wall aria-labelledby="profile-wall">
          <WallHead>
            <SectionTitle id="profile-wall">{t('ach.profile.achievements')}</SectionTitle>
            <Filters ref={filterGroup} role="group" aria-label={t('ach.profile.filter')} data-console-filter="">
              {filters.map((value) => (
                <FilterButton
                  key={value}
                  type="button"
                  aria-pressed={value === filter}
                  onClick={() => onFilter(value)}
                >
                  <span>{t(`ach.cat.${value}`)}</span>
                </FilterButton>
              ))}
            </Filters>
          </WallHead>
          <Grid aria-labelledby="profile-wall" data-testid="achievement-wall">
            {shown.map((rule) => (
              <Square
                key={rule.id}
                rule={rule}
                stats={saved.stats}
                on={unlocked[rule.id] !== undefined || evaluate(rule, saved.stats)}
                at={unlocked[rule.id]}
                date={date}
                t={t}
              />
            ))}
          </Grid>
          <section aria-labelledby="profile-stats">
            <SectionTitle id="profile-stats">{t('ach.profile.stats')}</SectionTitle>
            {stats}
          </section>
        </Wall>

        <Hints>
          <HintKeys aria-hidden="true">
            <Hint>
              <Key>←</Key>
              <Key>→</Key>
              {t('ach.profile.filter')}
            </Hint>
          </HintKeys>
          <HintNote>{t('ach.profile.cardShareHint')}</HintNote>
        </Hints>
      </Screen>
    </Frame>
  )
}

/** The card's title and whether rooms see the card, as the console's rows */
function CardRows({ done, saved, t }: { done: readonly Rule[]; saved: Saved; t: Translate }) {
  const shared = useCardShared()
  const choice = useTitleChoice()
  const shownTitle = pickTitle(done, saved, choice)
  const values = ['auto', 'none', ...done.map((rule) => rule.id)]
  const value = values.includes(choice) ? choice : 'auto'
  const label = (one: string) =>
    one === 'auto'
      ? t('ach.profile.cardTitleAuto')
      : one === 'none'
        ? t('ach.profile.cardTitleNone')
        : t(`ach.rule.${one}.name` as TextKey)
  return (
    <Rows>
      {shownTitle && <ShownTitle data-testid="profile-title">{t(`ach.rule.${shownTitle}.name` as TextKey)}</ShownTitle>}
      <ValueRow
        label={t('ach.profile.cardTitle')}
        value={label(value)}
        aria-label={`${t('ach.profile.cardTitle')}: ${label(value)}`}
        onStep={(by) => {
          const next = values[(values.indexOf(value) + by + values.length) % values.length]
          if (next !== undefined) setTitleChoice(next)
        }}
      />
      <ValueRow
        label={t('ach.profile.cardShare')}
        value={t(shared ? 'console.on' : 'console.off')}
        checked={shared}
        aria-label={t('ach.profile.cardShare')}
        onStep={() => setCardShared(!shared)}
      />
    </Rows>
  )
}

/** An achievement as a square: its emblem large, its name and where it stands under it */
function Square({
  rule,
  stats,
  on,
  at,
  date,
  t,
}: {
  rule: Rule
  stats: Stats
  on: boolean
  at: number | undefined
  date: Intl.DateTimeFormat
  t: Translate
}) {
  const secret = rule.hidden === true && !on
  const progress = on ? null : progressOf(rule, stats)
  const params = rule.game ? { game: t(`games.${rule.game}.name`) } : undefined
  return (
    <Tile
      data-on={on ? '' : undefined}
      style={{ '--tier': TIER_COLORS[rule.tier] } as CSSProperties}
      data-testid={`achievement-${rule.id}`}
      data-unlocked={on}
    >
      <BadgeEmblem category={rule.category} tier={rule.tier} unlocked={on} hidden={rule.hidden === true} />
      <TileName>{secret ? t('ach.badge.hiddenName') : t(`ach.rule.${rule.id}.name` as TextKey)}</TileName>
      <TileLine>{secret ? t('ach.badge.hiddenDesc') : t(`ach.rule.${rule.id}.desc` as TextKey, params)}</TileLine>
      <TileState>
        <Tier>{t(`ach.tier.${rule.tier}` as TextKey)}</Tier>
        {on ? (
          <span>{at === undefined ? t('ach.badge.unlocked') : t('ach.badge.unlockedOn', { date: date.format(at) })}</span>
        ) : progress ? (
          <span>{t('ach.badge.progress', progress)}</span>
        ) : (
          <span>{t('ach.badge.locked')}</span>
        )}
      </TileState>
      {progress && (
        <Bar aria-hidden="true" $thin>
          <Fill style={{ width: `${(100 * progress.have) / progress.need}%` }} />
        </Bar>
      )}
    </Tile>
  )
}

// The top bar and the screen: the window's height and not a pixel more
const Frame = styled.div`
  display: grid;
  grid-template-rows: auto minmax(0, 1fr);
  height: 100dvh;
  overflow: hidden;
`

const Screen = styled.main`
  display: grid;
  grid-template-columns: 440px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  gap: ${space.lg}px ${space.xl}px;
  min-height: 0;
  padding: ${space.lg}px ${space.xl}px 0;

  .visually-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`

const Side = styled.div`
  display: grid;
  align-content: start;
  gap: ${space.lg}px;
  min-height: 0;
  overflow: hidden auto;
  scrollbar-width: thin;
  padding: 0 ${space.sm}px ${space.md}px 0;
`

const Card = styled(Panel).attrs({ as: 'section' })`
  display: grid;
  gap: ${space.md}px;
  padding: ${space.xl}px ${space.xl}px ${space.xl}px calc(${space.xl}px + 6px);
  overflow: visible;
`

const Kicker = styled.span`
  ${monoType}
  color: var(--hue);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
`

const PlayerName = styled.p`
  ${displayType}
  margin: 0;
  font-size: 44px;
  line-height: 1.05;
  overflow-wrap: anywhere;
`

const Score = styled.p`
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: ${space.md}px;
  margin: 0;
  color: ${color.muted};
`

const Big = styled.span`
  ${monoType}
  color: ${color.text};
  font-size: 40px;
  font-weight: 800;
`

const Bar = styled.span<{ $thin?: boolean }>`
  display: block;
  height: ${({ $thin }) => ($thin ? 4 : 10)}px;
  overflow: hidden;
  background: ${color.raised};
`

const Fill = styled.span`
  display: block;
  height: 100%;
  background: var(--hue);
`

const Rows = styled.div`
  display: grid;
  gap: ${space.md}px;
  padding: ${space.sm}px ${space.sm}px ${space.sm}px 0;
`

const ShownTitle = styled.p`
  margin: 0;
  color: var(--hue);
  ${displayType}
  font-size: ${fontSize.lg}px;
`

const Note = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Wall = styled(Panel).attrs({ as: 'section' })`
  display: grid;
  align-content: start;
  gap: ${space.lg}px;
  padding: ${space.lg}px ${space.xl}px ${space.xl}px calc(${space.xl}px + 6px);
  overflow: hidden auto;
  scrollbar-width: thin;
`

const WallHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${space.md}px;
`

const SectionTitle = styled.h2`
  ${displayType}
  margin: 0 0 ${space.sm}px;
  font-size: ${fontSize.xl}px;
`

const Filters = styled.div`
  display: flex;
  gap: ${space.md}px;
  padding: 0 ${space.sm}px ${space.sm}px;
`

const FilterButton = styled.button`
  ${slab}
  --face: ${color.sunken};
  min-height: 44px;
  padding: 0 ${space.lg}px;
  ${displayType}
  font-size: ${fontSize.md}px;

  &[aria-pressed='true'] {
    --face: var(--hue);
    color: ${color.onAccent};
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 4px;
  }
`

const Grid = styled.ul`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: ${space.lg}px;
  margin: 0;
  padding: 0 0 ${space.sm}px;
  list-style: none;
`

// A square, its tier's colour down the top edge once unlocked; a solid edge under it
const Tile = styled.li`
  display: grid;
  grid-template-rows: auto auto 1fr auto;
  justify-items: center;
  gap: ${space.xs}px;
  aspect-ratio: 1;
  padding: ${space.md}px;
  background: ${color.sunken};
  color: ${color.muted};
  text-align: center;
  box-shadow:
    inset 0 0 0 1px ${color.line},
    0 5px 0 color-mix(in srgb, ${color.sunken} 55%, #000);

  &[data-on] {
    background: ${color.surface};
    color: ${color.text};
    box-shadow:
      inset 0 4px 0 var(--tier),
      inset 0 0 0 1px ${color.line},
      0 5px 0 color-mix(in srgb, var(--tier) 45%, #000);
  }

  & > svg {
    width: 64px;
    height: 64px;
  }

  & > ${Bar} {
    justify-self: stretch;
  }
`

const TileName = styled.strong`
  ${displayType}
  font-size: ${fontSize.md}px;
`

const TileLine = styled.span`
  font-size: ${fontSize.sm}px;
  color: ${color.muted};
  overflow: hidden;
`

const TileState = styled.span`
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: ${space.sm}px;
  color: ${color.muted};
  font-size: 12px;
`

const Tier = styled.span`
  ${monoType}
  text-transform: uppercase;
`
