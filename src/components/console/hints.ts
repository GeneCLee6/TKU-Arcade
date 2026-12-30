// 2026-12-30 [prototype]: the console layouts' hint bar at the foot of the screen: each key drawn as
// a keycap beside what it does; a note on what the current choice means; the rest at its right end
import styled from 'styled-components'
import { monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'

/** Spans its grid's every column, edge to edge of the page's padding (`space.xl` each side) */
export const Hints = styled.footer`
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

/** The keys' hints, for the eyes only (aria-hidden): each key's work is on its control too */
export const HintKeys = styled.span`
  display: contents;
`

export const Hint = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${space.xs}px;
  font-weight: 700;
  white-space: nowrap;
`

export const Key = styled.kbd`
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

export const HintNote = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
`
