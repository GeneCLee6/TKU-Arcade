// 2026-12-31 [prototype]: a game's rules as a console's screen (A's layout, B's neon), on a wide
// screen only (RulesPage.tsx picks it; a phone keeps the page as it was). The game and its editions
// down the left as the console's menu (links still: each edition has its address), the way back
// (BackButton) over them; the rules on the big panel at the right, a page to read that scrolls inside itself;
// the keys on a hint bar
import { useRef, type CSSProperties } from 'react'
import styled from 'styled-components'
import { CONSOLE_MESSAGES } from '../../shared/console/i18n.ts'
import { Hint, HintKeys, HintNote, Hints, Key } from '../components/console/hints.ts'
import { MenuItem, Panel } from '../components/console/slab.ts'
import { useConsoleKeys } from '../components/console/useConsoleKeys.ts'
import { BackButton } from '../components/ButtonLink.tsx'
import { RulesText } from '../components/RulesText.tsx'
import { TopBar } from '../components/TopBar.tsx'
import { registerMessages } from '../i18n/t.ts'
import { useT } from '../i18n/useT.ts'
import { gameTitle } from '../lib/gameTitle.ts'
import { Link } from '../lib/router.tsx'
import type { RulesEdition } from '../lib/rulesList.ts'
import { useNavigate } from '../lib/useRouter.ts'
import { displayType, monoType } from '../styles/esports.ts'
import { color, fontSize, gameHue, space } from '../styles/tokens.ts'

registerMessages(CONSOLE_MESSAGES)

const EDITIONS = ['simple', 'full'] as const

export default function ConsoleRules({ id, edition, two }: { id: string; edition: RulesEdition; two: boolean }) {
  const t = useT()
  const navigate = useNavigate()
  const doc = useRef<HTMLElement>(null)
  const address = (each: RulesEdition) => (each === 'full' ? `/games/${id}/rules?edition=full` : `/games/${id}/rules`)

  // The keys, from anywhere on the page but a field: up and down read on, left and right go to the
  // other edition
  useConsoleKeys((event, target) => {
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      // The panel scrolls by itself when it has the focus
      if (target !== null && target !== document.body) return
      event.preventDefault()
      doc.current?.scrollBy({ top: event.key === 'ArrowDown' ? 80 : -80 })
    } else if (two && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
      if (target?.closest('[data-console-doc]')) return
      event.preventDefault()
      // 2027-01-01: the other edition in place of this one, not a history entry per press; on the
      // one already shown, nothing
      const next: RulesEdition = event.key === 'ArrowRight' ? 'full' : 'simple'
      if (next === edition) return
      navigate(address(next), { replace: true })
    }
  })

  return (
    <Frame>
      <TopBar />
      <Screen data-game={id} data-testid="console-rules" style={{ '--hue': gameHue(id) } as CSSProperties}>
        <Side>
          <BackButton to="/">{t('room.backToLobby')}</BackButton>
          <Kicker>{t('console.rules.kicker')}</Kicker>
          <Title>{t('rules.pageTitle', { game: gameTitle(t, id) })}</Title>
          {two && (
            <nav aria-label={t('rules.editions')}>
              <Editions>
                {EDITIONS.map((each) => (
                  <li key={each}>
                    <MenuItem as={Link} to={address(each)} aria-current={each === edition ? 'page' : undefined}>
                      <ItemName>{t(`rules.edition.${each}`)}</ItemName>
                    </MenuItem>
                  </li>
                ))}
              </Editions>
            </nav>
          )}
        </Side>
        <Doc ref={doc} tabIndex={0} data-console-doc="" aria-label={t('rules.pageTitle', { game: gameTitle(t, id) })}>
          <RulesText gameId={id} edition={edition} />
        </Doc>
        <Hints>
          <HintKeys aria-hidden="true">
            <Hint>
              <Key>↑</Key>
              <Key>↓</Key>
              {t('console.rules.read')}
            </Hint>
            {two && (
              <Hint>
                <Key>←</Key>
                <Key>→</Key>
                {t('rules.editions')}
              </Hint>
            )}
          </HintKeys>
          <HintNote>{t(`rules.edition.${edition}`)}</HintNote>
        </Hints>
      </Screen>
    </Frame>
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
  grid-template-columns: 400px minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
  gap: ${space.lg}px ${space.xl}px;
  min-height: 0;
  padding: ${space.lg}px ${space.xl}px 0;
`

const Side = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${space.lg}px;
  min-height: 0;
  padding: ${space.sm}px 40px 0 ${space.lg}px;
`

const Kicker = styled.p`
  ${monoType}
  margin: 0;
  color: var(--hue);
  font-size: ${fontSize.sm}px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
`

const Title = styled.h1`
  margin: 0;
  ${displayType}
  font-size: 44px;
  line-height: 1.05;
  overflow-wrap: anywhere;
`

const Editions = styled.ul`
  display: grid;
  gap: ${space.sm}px;
  margin: 0;
  padding: 0;
  list-style: none;

  a {
    text-decoration: none;
  }
`

const ItemName = styled.span`
  ${displayType}
  font-size: ${fontSize.lg}px;
`

// The rules, a page to read: the panel's own scroll, the text at a reading width
const Doc = styled(Panel).attrs({ as: 'article' })`
  overflow: hidden auto;
  scrollbar-width: thin;
  padding: ${space.xl}px ${space.xxxl}px ${space.xxl}px calc(${space.xxxl}px + 6px);
  line-height: 1.6;

  & > * {
    max-width: 72ch;
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: -3px;
  }
`
