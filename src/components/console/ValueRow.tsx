// 2026-12-30 [prototype]: a setting as a thick row, "label ◀ value ▶" (the console layouts: the
// lobby's listing, the waiting room's rules), in place of a drop-down or a checkbox. A press steps to
// the next value, the ◀ to the one before, and left and right on it step either way. A switch
// (`checked`) is a row with two values. Without `onStep` it only shows the value
import { useId, type ButtonHTMLAttributes, type ReactNode } from 'react'
import styled from 'styled-components'
import { displayType, SLANT } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { slab } from './slab.ts'

export interface ValueRowProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'value' | 'children'> {
  label: ReactNode
  value: ReactNode
  /** One value on (1) or back (-1); without it the row only shows its value */
  onStep?(by: 1 | -1): void
  /** A switch, on or off (role="switch") */
  checked?: boolean
  /**
   * What the row means, in a sentence: read with it by a screen reader, and shown in the hint bar
   * while the row is chosen (focused or pointed at) by a part that reads `data-console-hint`
   */
  hint?: string
  /** It opens a panel (a press, not the arrows): "label value ›" */
  more?: boolean
}

export function ValueRow({ label, value, onStep, checked, hint, more, className, ...rest }: ValueRowProps) {
  const hintId = useId()
  const described = hint ? <Unseen id={hintId}>{hint}</Unseen> : null
  if (!onStep) {
    return (
      <>
        <Row
          as="div"
          className={className}
          data-readonly=""
          data-console-row=""
          data-console-hint={hint}
          aria-describedby={hint ? hintId : undefined}
        >
          <span>{label}</span>
          <Value data-console-value="">{value}</Value>
        </Row>
        {described}
      </>
    )
  }
  if (more) {
    return (
      <>
        <Row
          type="button"
          className={className}
          data-console-row=""
          data-console-hint={hint}
          aria-describedby={hint ? hintId : undefined}
          onClick={() => onStep(1)}
          {...rest}
        >
          <span>{label}</span>
          <Value data-console-value="" data-more="">
            {value}
            <span aria-hidden="true">›</span>
          </Value>
        </Row>
        {described}
      </>
    )
  }
  return (
    <>
      <Row
        type="button"
        role={checked === undefined ? undefined : 'switch'}
        aria-checked={checked}
        className={className}
        data-console-row=""
        data-console-hint={hint}
        aria-describedby={hint ? hintId : undefined}
        onClick={() => onStep(1)}
        onKeyDown={(event) => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          onStep(event.key === 'ArrowRight' ? 1 : -1)
        }}
        {...rest}
      >
        <span>{label}</span>
        <Value data-console-value="">
          <span
            aria-hidden="true"
            onClick={(event) => {
              event.stopPropagation()
              onStep(-1)
            }}
          >
            ◀
          </span>
          {value}
          <span aria-hidden="true">▶</span>
        </Value>
      </Row>
      {described}
    </>
  )
}

// Words only a screen reader reads
const Unseen = styled.span`
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
`

const Row = styled.button`
  ${slab}
  --face: ${color.sunken};
  gap: ${space.lg}px;
  min-height: 52px;
  padding: 0 ${space.lg}px;
  ${displayType}
  font-size: ${fontSize.md}px;

  &[aria-checked='true'] {
    --face: color-mix(in srgb, ${color.sunken} 60%, var(--hue));
  }

  &:focus-visible {
    outline: 3px solid ${color.text};
    outline-offset: 4px;
  }

  &[data-readonly] {
    cursor: default;
  }

  &[data-readonly]:active {
    transform: skewX(${SLANT});
    box-shadow:
      inset 0 0 0 1px ${color.line},
      0 6px 0 var(--edge);
  }
`

const Value = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${space.sm}px;
  min-width: 9em;
  justify-content: space-between;
  padding: ${space.xs}px ${space.sm}px;
  background: ${color.surface};
  box-shadow: inset 0 0 0 1px ${color.line};

  & > span {
    color: var(--hue);
    font-size: ${fontSize.sm}px;
  }

  [aria-checked='true'] > & {
    color: ${color.onAccent};
    background: var(--hue);
  }

  [aria-checked='true'] > & > span {
    color: inherit;
  }

  [data-readonly] > & {
    justify-content: center;
  }

  &[data-more] {
    justify-content: space-between;
  }

  &[data-more] > span {
    font-size: ${fontSize.lg}px;
  }
`
