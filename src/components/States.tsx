// 2026-12-29 (owner: "it looks as if nobody designed it"): what a page shows when there is nothing,
// not yet anything, or a problem, as a panel of the site (a glass Card with its cut corner, a slanted
// badge in the current hue, a display-type title) rather than one line of text.
import type { ReactNode } from 'react'
import styled, { css, keyframes } from 'styled-components'
import { clippedFill, displayType, slantClip } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import { Card } from './Card.tsx'

const PATHS = {
  // A table with no one at it
  empty: 'M3 8h14M5 8v8M15 8v8M7 4h6',
  // A warning sign
  problem: 'M10 3 18 17H2L10 3ZM10 8v4M10 14.5v.5',
  // A broken link
  lost: 'M8 6H6a4 4 0 0 0 0 8h2M12 6h2a4 4 0 0 1 0 8h-2M3 3l14 14',
  // An hourglass
  wait: 'M5 2h10M5 18h10M6 2c0 5 8 5 8 8s-8 3-8 8M14 2c0 5-8 5-8 8s8 3 8 8',
} as const

export type StateIcon = keyof typeof PATHS

function Badge({ icon, tone }: { icon: StateIcon; tone: 'accent' | 'danger' }) {
  return (
    <Mark $tone={tone} aria-hidden="true">
      <svg viewBox="0 0 20 20" width="26" height="26" focusable="false">
        <path d={PATHS[icon]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
      </svg>
    </Mark>
  )
}

/** Nothing here yet: a list with no rows. `message` says so; an action may follow */
export function EmptyState({
  message,
  title,
  icon = 'empty',
  action,
  status = false,
}: {
  message: ReactNode
  title?: ReactNode
  icon?: StateIcon
  action?: ReactNode
  /** Read out when it changes (a list that may empty or fail while the page is open) */
  status?: boolean
}) {
  return (
    <Panel $size="small" data-state="empty" role={status ? 'status' : undefined}>
      <Badge icon={icon} tone="accent" />
      {title && <Title as="p">{title}</Title>}
      <Message>{message}</Message>
      {action && <Actions>{action}</Actions>}
    </Panel>
  )
}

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
    <Panel $size="small" role="status" data-state="loading">
      {bars}
      <Message>{label}</Message>
    </Panel>
  )
}

/**
 * What stopped the page: a missing room or page, a room that turned someone away, a lost connection.
 * `alert`: said at once by a screen reader (it happened while the person was here)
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
    <Panel $size="large" data-state="problem">
      <Badge icon={icon} tone={icon === 'problem' ? 'danger' : 'accent'} />
      {/* The alert inside the heading: a heading it stays */}
      <Title as={level === 1 ? 'h1' : 'h2'}>{alert ? <span role="alert">{title}</span> : title}</Title>
      {message && <Message>{message}</Message>}
      {actions && <Actions>{actions}</Actions>}
    </Panel>
  )
}

const Panel = styled(Card)<{ $size: 'small' | 'large' }>`
  display: grid;
  justify-items: center;
  gap: ${space.md}px;
  width: min(${(p) => (p.$size === 'large' ? 560 : 480)}px, 100%);
  margin: ${(p) => (p.$size === 'large' ? space.xxl : space.lg)}px auto;
  padding: ${(p) => (p.$size === 'large' ? space.xxl : space.xl)}px ${space.xl}px;
  text-align: center;
`

const Mark = styled.span<{ $tone: 'accent' | 'danger' }>`
  ${(p) => clippedFill(slantClip(10), `color-mix(in srgb, ${p.$tone === 'danger' ? color.danger : color.accent} 18%, transparent)`)}
  display: grid;
  place-items: center;
  width: 64px;
  height: 48px;
  color: ${(p) => (p.$tone === 'danger' ? color.danger : color.accent)};

  &::before {
    box-shadow: inset 0 0 0 1px currentColor;
  }
`

const Title = styled.h1`
  ${displayType}
  margin: 0;
  font-size: ${fontSize.xl}px;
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
  justify-content: center;
  gap: ${space.sm}px;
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
