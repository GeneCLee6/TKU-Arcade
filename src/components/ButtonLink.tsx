// 2026-12-29 (owner: "many links are a line of underlined text, not a game's buttons"): what goes
// somewhere but is an action to the eye (back to the lobby, the replay, how to play, my profile) looks
// like a `Button` (its slant, cut corners and display type) and is still a link: a real `<a href>`,
// opened in a new tab with a middle click, read out as a link.
import type { MouseEventHandler, ReactNode } from 'react'
import styled from 'styled-components'
import { isPlainClick, Link } from '../lib/router.tsx'
import { space } from '../styles/tokens.ts'
import { BUTTON_MARK, buttonLook, type ButtonStyleProps } from './Button.tsx'

/** A link inside the site, looking like a `Button` ($variant, $size as there) */
export const ButtonLink = styled(Link).attrs(BUTTON_MARK as object)<ButtonStyleProps>`
  ${buttonLook}
  text-decoration: none;
`

/** A link that leaves the app (a full page load: signing in), looking like a `Button` */
export const ButtonAnchor = styled.a.attrs(BUTTON_MARK as object)<ButtonStyleProps>`
  ${buttonLook}
  text-decoration: none;
`

/**
 * The way back (to the lobby, to the kart's menu, to the room): a quiet button with an arrow.
 * `compact`: on a narrow screen only the arrow shows, its words still its name.
 * `onClick` (leaving the room) only on a plain click: Ctrl, Cmd or Shift opens the lobby in another
 * tab and leaves this one where it is
 */
export function BackButton({
  to,
  onClick,
  compact = false,
  children,
  ...rest
}: {
  to: string
  onClick?: MouseEventHandler<HTMLAnchorElement>
  compact?: boolean
  children: ReactNode
  'data-testid'?: string
}) {
  return (
    <Back
      to={to}
      onClick={onClick && ((event) => isPlainClick(event) && onClick(event))}
      $variant="secondary" $size="sm" $compact={compact} {...rest}>
      <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false">
        <path d="M12 3 5 10l7 7" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square" />
      </svg>
      <BackWords $compact={compact}>{children}</BackWords>
    </Back>
  )
}

const Back = styled(ButtonLink)<{ $compact: boolean }>`
  flex: none;
  justify-self: start;
  gap: ${space.xs}px;
  white-space: nowrap;

  svg {
    flex: none;
  }

  @media (max-width: 899px) {
    ${(p) => (p.$compact ? `padding: 0; min-width: 44px;` : '')}
  }
`

// Out of sight on a narrow screen (VisuallyHidden's way), still the link's name
const BackWords = styled.span<{ $compact: boolean }>`
  @media (max-width: 899px) {
    ${(p) =>
      p.$compact
        ? `position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;`
        : ''}
  }
`
