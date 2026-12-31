// 2026-12-30 [prototype]: the console layouts' thick slanted buttons (the lobby's menu,
// src/pages/ConsoleHome.tsx; the waiting room, ConsoleWaiting.tsx). Depth is a solid edge under the
// face and a press moves it down: no blur, and nothing moves while idle. `--face` is the face's
// colour, `--hue` the game's
import styled, { css } from 'styled-components'
import { Link } from '../../lib/router.tsx'
import { displayType, SLANT } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'

// A thick slab: a solid edge under it, pressed down when pressed. Slanted like the site's buttons
export const slab = css`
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

/** A row of a console menu: a thick slab with the game's hue down its left; the chosen one (aria-current) pushed out, framed only while focused */
export const MenuItem = styled.button`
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

/** A big action: `$primary` in the game's hue. Narrower screens keep a row of them on one line */
export const thick = css<{ $primary?: boolean }>`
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

export const Thick = styled.button<{ $primary?: boolean }>`
  ${thick}
  ${({ $primary }) => $primary && 'min-width: 240px; @media (max-width: 1499px) { min-width: 0; }'}
`

export const ThickLink = styled(Link)<{ $primary?: boolean }>`
  ${thick}
`

/** The big panel beside a menu: a solid edge of the game's hue down its left */
export const Panel = styled.div`
  min-height: 0;
  background: ${color.surface};
  box-shadow:
    inset 6px 0 0 var(--hue),
    inset 0 0 0 1px ${color.line},
    0 8px 0 color-mix(in srgb, ${color.surface} 50%, #000);
  overflow: hidden;
`
