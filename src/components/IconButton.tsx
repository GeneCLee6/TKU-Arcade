// 2026-12-29 (owner: the site's look, docs/DESIGN.md): a button that is only a picture (close, full
// screen, settings), the same slant and fill as a `Button`, square; its words its name and its tooltip
import type { ButtonHTMLAttributes } from 'react'
import styled from 'styled-components'
import { Button, type ButtonStyleProps } from './Button.tsx'

type IconButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> &
  ButtonStyleProps & {
    /** What it does, read out and shown on hover */
    label: string
    /** The icon: one SVG path on a 20×20 grid, stroked in the text colour */
    d: string
  }

export function IconButton({ label, d, $variant = 'secondary', $size = 'sm', ...rest }: IconButtonProps) {
  return (
    <Square aria-label={label} title={label} $variant={$variant} $size={$size} {...rest}>
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="square" />
      </svg>
    </Square>
  )
}

const Square = styled(Button)`
  padding: 0;
  min-width: ${(p) => (p.$size === 'md' ? 44 : 36)}px;

  svg {
    flex: none;
  }
`

/** Icons for it, on its 20×20 grid */
export const ICONS = {
  close: 'M5 5l10 10M15 5 5 15',
  back: 'M12 3 5 10l7 7',
  help: 'M7.5 7.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V12M10 15v.5',
} as const
