// 2026-12-29 (owner: "it looks as if nobody designed it"): what a page shows when there is not yet
// anything, or a problem, as a panel of the site rather than one line of text. 2026-12-31 [prototype]:
// a problem as the console's panel; an empty list's panel (EmptyState.tsx) out of this file, which the
// entry loads, into the one chunk that shows it
import type { CSSProperties, ReactNode } from 'react'
import styled, { css, keyframes } from 'styled-components'
import { displayType, SLANT } from '../styles/esports.ts'
import { color, space } from '../styles/tokens.ts'
import { Card } from './Card.tsx'

const PATHS = {
  // A warning sign
  problem: 'M10 3 18 17H2L10 3ZM10 8v4M10 14.5v.5',
  // A broken link
  lost: 'M8 6H6a4 4 0 0 0 0 8h2M12 6h2a4 4 0 0 1 0 8h-2M3 3l14 14',
  // An hourglass
  wait: 'M5 2h10M5 18h10M6 2c0 5 8 5 8 8s-8 3-8 8M14 2c0 5-8 5-8 8s8 3 8 8',
} as const

export type StateIcon = keyof typeof PATHS

/**
 * Something is on its way. A panel of its own on a page (`inline` false), or a line with the same
 * moving mark inside one (a dialog, a column)
 */
export function LoadingState({ label, inline = false }: { label: string; inline?: boolean }) {
  const bars = (
    <Bars aria-hidden="true">
      <i />
      <i />
      <i />
    </Bars>
  )
  if (inline) {
    return (
      <Inline role="status" data-state="loading">
        {bars}
        <span>{label}</span>
      </Inline>
    )
  }
  return (
    <Panel role="status" data-state="loading">
      {bars}
      <Message>{label}</Message>
    </Panel>
  )
}

/**
 * What stopped the page: a missing room or page, a room that turned someone away, a lost connection.
 * `alert`: said at once by a screen reader (it happened while the person was here). 2026-12-31
 * [prototype]: the console's panel (A's layout, B's neon) at every size: a solid face, a thick edge
 * down its left in the problem's hue, its mark on a slanted slab, the title large. The error page
 * (ErrorBoundary.tsx) and the offline page (public/offline.html) draw the same with their own rules
 */
export function ProblemState({
  title,
  message,
  icon = 'problem',
  actions,
  level = 1,
  alert = false,
}: {
  title: ReactNode
  message?: ReactNode
  icon?: StateIcon
  actions?: ReactNode
  level?: 1 | 2
  alert?: boolean
}) {
  return (
    <Problem data-state="problem" style={{ '--hue': icon === 'problem' ? color.danger : color.accent } as CSSProperties}>
      <Slab aria-hidden="true">
        <svg viewBox="0 0 20 20" width="26" height="26" focusable="false">
          <path d={PATHS[icon]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
        </svg>
      </Slab>
      {/* The alert inside the heading: a heading it stays */}
      <Title as={level === 1 ? 'h1' : 'h2'}>{alert ? <span role="alert">{title}</span> : title}</Title>
      {message && <Message>{message}</Message>}
      {actions && <Actions>{actions}</Actions>}
    </Problem>
  )
}

const Panel = styled(Card)`
  display: grid;
  justify-items: center;
  gap: ${space.md}px;
  width: min(480px, 100%);
  margin: ${space.lg}px auto;
  padding: ${space.xl}px;
  text-align: center;
`

// A solid face with the hue's thick edge, a solid edge under it: no glass, no blur
const Problem = styled.section`
  display: grid;
  justify-items: start;
  gap: ${space.md}px;
  width: min(640px, 100%);
  margin: ${space.xxl}px auto;
  padding: ${space.xxl}px ${space.xl}px ${space.xl}px ${space.xl + 8}px;
  background: ${color.surface};
  box-shadow:
    inset 8px 0 0 var(--hue),
    inset 0 0 0 1px ${color.line},
    0 8px 0 color-mix(in srgb, ${color.surface} 50%, #000);
`

const Slab = styled.span`
  display: grid;
  place-items: center;
  width: 72px;
  height: 56px;
  background: var(--hue);
  color: ${color.onAccent};
  box-shadow: 0 5px 0 color-mix(in srgb, var(--hue) 55%, #000);
  transform: skewX(${SLANT});

  svg {
    transform: skewX(calc(-1 * ${SLANT}));
  }
`

const Title = styled.h1`
  ${displayType}
  margin: 0;
  font-size: 40px;
  overflow-wrap: anywhere;
`

const Message = styled.p`
  margin: 0;
  color: ${color.muted};
  overflow-wrap: anywhere;
`

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.md}px;
  margin-top: ${space.xs}px;
`

const Inline = styled.p`
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  margin: ${space.md}px 0;
  color: ${color.muted};
`

const pulse = keyframes`
  0%, 100% { opacity: 0.25; }
  50% { opacity: 1; }
`

const Bars = styled.span`
  display: inline-flex;
  gap: 4px;

  i {
    width: 8px;
    height: 18px;
    background: ${color.accent};
    transform: skewX(-14deg);
    animation: ${pulse} 1.2s ease-in-out infinite;
  }

  i:nth-child(2) {
    animation-delay: 0.2s;
  }

  i:nth-child(3) {
    animation-delay: 0.4s;
  }

  ${css`
    :root[data-idle] & i {
      animation: none;
      opacity: 0.7;
    }

    @media (prefers-reduced-motion: reduce) {
      i {
        animation: none;
        opacity: 0.7;
      }
    }
  `}
`
