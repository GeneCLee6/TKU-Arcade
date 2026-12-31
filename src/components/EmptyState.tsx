// 2026-12-29 (owner: "it looks as if nobody designed it"): what a list shows when it has no rows, as a
// panel of the site (a glass Card with its cut corner, a slanted badge in the current hue, a display-type
// title) rather than one line of text. 2026-12-31 [prototype]: out of States.tsx (which the entry
// loads) into the chunk of the one list that shows it (PublicRooms.tsx)
import type { ReactNode } from 'react'
import styled from 'styled-components'
import { clippedFill, displayType, slantClip } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import { Card } from './Card.tsx'

const PATHS = {
  // A table with no one at it
  empty: 'M3 8h14M5 8v8M15 8v8M7 4h6',
  // A broken link
  lost: 'M8 6H6a4 4 0 0 0 0 8h2M12 6h2a4 4 0 0 1 0 8h-2M3 3l14 14',
} as const

const Icon = ({ icon }: { icon: keyof typeof PATHS }) => (
  <svg viewBox="0 0 20 20" width="26" height="26" focusable="false">
    <path d={PATHS[icon]} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="square" strokeLinejoin="miter" />
  </svg>
)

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
  icon?: keyof typeof PATHS
  action?: ReactNode
  /** Read out when it changes (a list that may empty or fail while the page is open) */
  status?: boolean
}) {
  return (
    <Panel data-state="empty" role={status ? 'status' : undefined}>
      <Mark aria-hidden="true">
        <Icon icon={icon} />
      </Mark>
      {title && <Title>{title}</Title>}
      <Message>{message}</Message>
      {action && <Actions>{action}</Actions>}
    </Panel>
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

const Mark = styled.span`
  ${clippedFill(slantClip(10), `color-mix(in srgb, ${color.accent} 18%, transparent)`)}
  display: grid;
  place-items: center;
  width: 64px;
  height: 48px;
  color: ${color.accent};

  &::before {
    box-shadow: inset 0 0 0 1px currentColor;
  }
`

const Title = styled.p`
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
