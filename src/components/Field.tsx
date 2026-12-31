import type { ReactNode } from 'react'
import styled from 'styled-components'
import { cornerClip, displayType, monoType } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'

export const FieldLabel = styled.label`
  display: block;
  margin-bottom: ${space.xs}px;
  font-weight: 700;
`

// Sunk into the panel, with the current hue along the bottom once it has the focus
const field = `
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 0 ${space.md}px;
  background: ${color.sunken};
  color: ${color.text};
  border: 1px solid ${color.border};
  border-radius: 0;
  font-family: inherit;
  font-size: ${fontSize.md}px;

  &:focus-visible {
    border-color: ${color.accent};
    box-shadow: inset 0 -2px 0 ${color.accent};
  }
`

// 16px text: iOS zooms the page when focusing anything smaller
export const TextInput = styled.input`
  ${field}

  &[aria-invalid='true'] {
    border-color: ${color.danger};
  }
`

// 2026-12-29 (owner: "native drop-downs, not a game's"): the field's sunk box with the site's own
// face: a cut corner (cornerClip; the focus is drawn inside, never cut off), the display type, the
// hue down its left edge and a chevron of its own in the hue instead of the browser's arrow. The
// list it opens is still the system's, as it must be on a phone
export const SelectInput = styled.select`
  ${field}
  ${displayType}
  font-weight: 700;
  appearance: none;
  padding-right: ${space.xxl + space.sm}px;
  clip-path: ${cornerClip(10)};
  background-image:
    linear-gradient(45deg, transparent 50%, ${color.accent} 50%),
    linear-gradient(135deg, ${color.accent} 50%, transparent 50%);
  background-position:
    calc(100% - ${space.lg + 6}px) 50%,
    calc(100% - ${space.lg}px) 50%;
  background-size: 6px 6px;
  background-repeat: no-repeat;
  box-shadow: inset 3px 0 0 ${color.accent};
  cursor: pointer;

  /* 2026-12-30 (#323's review): the clip-path cuts off the site's ring outside the box
     (GlobalStyle's :focus-visible), so the same 2px ring goes inside it; && to win over that rule */
  &&:focus-visible {
    outline: 2px solid ${color.accent};
    outline-offset: -2px;
    box-shadow: inset 3px 0 0 ${color.accent};
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  option {
    font-family: inherit;
    font-style: normal;
    font-weight: 400;
    color: ${color.text};
    background: ${color.surface};
  }
`

/** Fields someone may read but not change, as label and value; holds `ReadOnlyField`s */
export const ReadOnlyFields = styled.dl`
  display: grid;
  gap: ${space.sm}px;
  margin: 0;
`

export function ReadOnlyField({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <ReadOnlyLabel>{label}</ReadOnlyLabel>
      <ReadOnlyValue>{value}</ReadOnlyValue>
    </div>
  )
}

const ReadOnlyLabel = styled.dt`
  ${monoType}
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const ReadOnlyValue = styled.dd`
  margin: 0;
  font-weight: 700;
`

export const FieldError = styled.p`
  margin: ${space.xs}px 0 0;
  color: ${color.danger};
  font-size: ${fontSize.sm}px;
`

/** The input and its button on one line, wrapping when a long translation needs the room */
export const FieldRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.sm}px;

  & > input {
    flex: 1 1 160px;
    width: auto;
  }
`
