// 2026-12-30 ([prototype], owner's sample A): the kart menu's settings as a game's, one big row a
// setting: its name on the left, ◀ its value ▶ on the right, changed by ← → or the pad. A row that
// opens a panel or goes to a page ends in ›. ↑ ↓ go from row to row, the one with the focus framed in
// magenta as the modes are; Esc goes back to the modes. A long list (the courses, the karts) also
// opens whole by Enter or a click on its value, to pick one at once.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from 'react'
import styled, { css } from 'styled-components'
import { KART_PAGES_MESSAGES } from '../../../shared/kart/i18n.pages.ts'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { Button } from '../../components/Button.tsx'
import { registerMessages, type MessageParams } from '../../i18n/t.ts'
import { useT } from '../../i18n/useT.ts'
import { Link } from '../../lib/router.tsx'
import { clippedFill, displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { broadcastSolid, cutClip } from '../ui/broadcast.ts'

// 2026-12-31: the words of every screen in this style beyond their own, with the rows
registerMessages(KART_PAGES_MESSAGES)

type KartT = (key: KartMessageKey, params?: MessageParams) => string
/** The kart's words, as the rows' screens say them */
export const useKartT = (): KartT => useT() as unknown as KartT

export interface Choice {
  readonly value: string
  readonly label: string
  /** Marked new this season */
  readonly isNew?: boolean
}

/** The focus to the row before or after this one (by: -1 or 1), if there is one */
function moveRow(from: HTMLElement, by: -1 | 1) {
  const rows = from.closest('[data-rows]')
  if (!rows) return
  const all = [...rows.querySelectorAll<HTMLElement>('[data-row]')]
  const row = from.closest<HTMLElement>('[data-row]')
  const at = row ? all.indexOf(row) : -1
  all[at + by]?.focus()
}

/** The rows' own keys: ↑ ↓ between them, Esc back to the modes; nothing gets past to the menu */
function onRowsKey(event: KeyboardEvent<HTMLElement>) {
  const target = event.target as HTMLElement
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    event.preventDefault()
    moveRow(target, event.key === 'ArrowUp' ? -1 : 1)
  } else if (event.key === 'Escape') {
    // In the main menu, back to its modes; in a panel, the panel's own Esc closes it
    const menu = target.closest('[data-testid="kart-main-menu"]')
    if (!menu) return
    event.preventDefault()
    menu.querySelector<HTMLElement>('[data-mode][aria-pressed="true"]')?.focus()
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight' || event.key === 'Enter') {
    // A row's own handler has had them; the menu's (the track, Go) must not
  } else {
    return
  }
  event.stopPropagation()
}

/** The rows' list, its keys */
export function SettingRows({ children, testId }: { children: ReactNode; testId: string }) {
  return (
    <Rows data-rows="" data-testid={testId} onKeyDown={onRowsKey}>
      {children}
    </Rows>
  )
}

/** A setting of a few values, or many: ◀ value ▶, and the whole list by Enter or a click on it */
export function OptionRow({
  label,
  note,
  choices,
  value,
  onPick,
  testId,
  prev,
  next,
  list = true,
}: {
  label: string
  /** A small line under the name (the course's quickest karts) */
  note?: ReactNode
  choices: readonly Choice[]
  value: string
  onPick: (value: string) => void
  testId: string
  /** The arrows' names, for screen readers (by default "Previous: label", "Next: label") */
  prev?: string
  next?: string
  /** Whether Enter and a click open the whole list (false: they step, as for a few values) */
  list?: boolean
}) {
  const t = useKartT()
  prev ??= t('kart.pages.prev', { label })
  next ??= t('kart.pages.next', { label })
  const [open, setOpen] = useState(false)
  const listId = useId()
  const listRef = useRef<HTMLDivElement>(null)
  // The list opened: the focus on the value now, for the arrows to go on from
  useEffect(() => {
    if (open) listRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus()
  }, [open])
  const at = Math.max(
    0,
    choices.findIndex((one) => one.value === value),
  )
  const now = choices[at]
  const step = (by: -1 | 1) => {
    const to = choices[(at + by + choices.length) % choices.length]
    if (to && to.value !== value) onPick(to.value)
  }
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      step(event.key === 'ArrowLeft' ? -1 : 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      if (list) setOpen(!open)
      else step(1)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
    }
  }
  const onListKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-choice]')]
    const here = buttons.indexOf(target as HTMLButtonElement)
    const by =
      event.key === 'ArrowLeft' || event.key === 'ArrowUp'
        ? -1
        : event.key === 'ArrowRight' || event.key === 'ArrowDown'
          ? 1
          : 0
    if (by !== 0) {
      event.preventDefault()
      event.stopPropagation()
      buttons[Math.min(buttons.length - 1, Math.max(0, here + by))]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      ;(target.closest('[data-row]') as HTMLElement | null)?.focus()
    } else if (event.key === 'Enter') {
      // The choice's own click
      event.stopPropagation()
    }
  }
  return (
    <RowBox
      data-row=""
      tabIndex={0}
      role="group"
      aria-label={`${label}: ${now?.label ?? ''}`}
      data-testid={testId}
      data-value={now?.value}
      data-list={list ? '' : undefined}
      onKeyDown={onKey}
      onClick={(event) => {
        // A click on the row's name does what its value does; its buttons do their own
        if ((event.target as HTMLElement).closest('button')) return
        if (list) setOpen(!open)
        else step(1)
      }}
    >
      <RowLine>
        <RowName>
          {label}
          {note && <RowNote>{note}</RowNote>}
        </RowName>
        <RowValueBox>
          <Arrow type="button" tabIndex={-1} aria-label={prev} onClick={() => step(-1)} data-testid={`${testId}-prev`}>
            ◀
          </Arrow>
          <RowValue
            type="button"
            tabIndex={-1}
            aria-expanded={list ? open : undefined}
            aria-controls={list && open ? listId : undefined}
            onClick={() => (list ? setOpen(!open) : step(1))}
            data-testid={`${testId}-value`}
          >
            {now?.label}
          </RowValue>
          <Arrow type="button" tabIndex={-1} aria-label={next} onClick={() => step(1)} data-testid={`${testId}-next`}>
            ▶
          </Arrow>
        </RowValueBox>
      </RowLine>
      {open && (
        <ChoiceList ref={listRef} id={listId} role="listbox" aria-label={label} onKeyDown={onListKey} data-testid={`${testId}-choices`}>
          {choices.map((one) => (
            <ChoiceButton
              key={one.value}
              type="button"
              role="option"
              aria-selected={one.value === value}
              data-choice=""
              data-value={one.value}
              {...(one.isNew ? { 'data-new': 'true' } : {})}
              $on={one.value === value}
              onClick={(event) => {
                setOpen(false)
                if (one.value !== value) onPick(one.value)
                ;(event.currentTarget.closest('[data-row]') as HTMLElement | null)?.focus()
              }}
            >
              {one.label}
            </ChoiceButton>
          ))}
        </ChoiceList>
      )}
    </RowBox>
  )
}

/** A row to a panel or a page: its name, a short line of what is there, and › */
export function ActionRow({
  label,
  value,
  onClick,
  to,
  testId,
  expanded,
  buttonRef,
  extra,
}: {
  label: string
  value?: ReactNode
  onClick?: () => void
  /** A page instead: a real link */
  to?: string
  testId: string
  expanded?: boolean
  buttonRef?: Ref<HTMLButtonElement>
  /** Data on the row (the full screen's mode) */
  extra?: Record<string, string>
}) {
  const inner = (
    <RowLine>
      <RowName>{label}</RowName>
      <RowEnd>
        {value !== undefined && <RowHint>{value}</RowHint>}
        <Chevron aria-hidden="true">›</Chevron>
      </RowEnd>
    </RowLine>
  )
  if (to)
    return (
      <RowLink to={to} data-row="" data-testid={testId} {...extra}>
        {inner}
      </RowLink>
    )
  return (
    <RowButton ref={buttonRef} type="button" data-row="" aria-expanded={expanded} onClick={onClick} data-testid={testId} {...extra}>
      {inner}
    </RowButton>
  )
}

/** A row that only shows (the season now): in the rows' order, nothing to change */
export function InfoRow({ label, value, valueTestId }: { label: string; value: string; valueTestId?: string }) {
  return (
    <RowBox data-row="" tabIndex={0} role="group" aria-label={`${label}: ${value}`}>
      <RowLine>
        <RowName>{label}</RowName>
        <InfoValue data-testid={valueTestId}>{value}</InfoValue>
      </RowLine>
    </RowBox>
  )
}

/** A row whose control is its own (a slider, a box to type in, key caps): its name, then it */
export function ControlRow({
  label,
  note,
  children,
  testId,
}: {
  label: ReactNode
  note?: ReactNode
  children: ReactNode
  testId?: string
}) {
  return (
    <RowBox
      data-row=""
      tabIndex={-1}
      data-testid={testId}
      onKeyDown={(event) => {
        // Enter on the row: into its control
        if (event.key === 'Enter' && event.target === event.currentTarget) {
          event.preventDefault()
          event.currentTarget.querySelector<HTMLElement>('input, select, textarea, button')?.focus()
        }
      }}
    >
      <RowLine>
        <RowName>
          {label}
          {note && <RowNote>{note}</RowNote>}
        </RowName>
        <ControlBox>{children}</ControlBox>
      </RowLine>
    </RowBox>
  )
}

/** A yes or no as a row: ◀ On / Off ▶, a click on it or ← → turns it over */
export function OnOffRow({
  label,
  note,
  on,
  onChange,
  testId,
}: {
  label: string
  note?: ReactNode
  on: boolean
  onChange: (on: boolean) => void
  testId: string
}) {
  const t = useKartT()
  return (
    <OptionRow
      label={label}
      note={note}
      list={false}
      choices={[
        { value: 'on', label: t('kart.pages.on') },
        { value: 'off', label: t('kart.pages.off') },
      ]}
      value={on ? 'on' : 'off'}
      onPick={(value) => onChange(value === 'on')}
      testId={testId}
    />
  )
}

/** The big buttons of these screens (Go, Race again, Join): the main menu's Go, as thick */
export const ThickButton = styled(Button)`
  min-width: 200px;
  min-height: 64px;
  padding: 0 ${space.xl}px;
  font-size: clamp(20px, 1.6vw, 28px);

  ${(p) =>
    (p.$variant ?? 'primary') === 'primary' &&
    css`
      box-shadow: 0 0 24px color-mix(in srgb, ${color.accent} 35%, transparent);
    `}
`

/**
 * A panel in these screens' style (the race against the computer, the Grand Prix, the tuning, the
 * keys, the touch controls): square cut corners, solid, wide, its rows big
 */
export const panelLook = css`
  ${broadcastSolid}
  display: grid;
  align-content: start;
  gap: ${space.md}px;
  width: min(760px, calc(100% - ${2 * space.sm}px));
  max-height: calc(100% - 56px - ${space.sm}px);
  overflow-y: auto;
  padding: ${space.xl}px;
  border: 0;
  border-radius: 0;
  color: ${color.text};
  font-size: ${fontSize.md}px;

  @media (max-width: 899px) {
    padding: ${space.md}px;
  }
`

/** A panel's head: its title big on the left, its close on the right */
export const PanelHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.md}px;
`

export const PanelTitle = styled.h2`
  ${displayType}
  margin: 0;
  font-size: clamp(28px, 2.4vw, 44px);
  text-shadow: 0 0 18px color-mix(in srgb, ${color.accent} 40%, transparent);
`

/** A panel's own buttons at its foot, the big one last */
export const PanelFoot = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
  gap: ${space.md}px;
`

/** A few words over a group of rows */
export const RowsTitle = styled.h3`
  ${monoType}
  margin: ${space.sm}px 0 0;
  color: ${color.accent};
  font-size: ${fontSize.sm}px;
  letter-spacing: 0.12em;
  text-transform: uppercase;
`

// ── Styles ──────────────────────────────────────────────────────────────────────────────────

const Rows = styled.div`
  display: grid;
  gap: ${space.sm}px;
  /* Room for the frame of the row at the edge */
  padding: 6px;
`

/** The row's frame when it has the focus: the modes' magenta */
const rowLook = css`
  ${clippedFill(cutClip(12), color.panel)}
  display: grid;
  width: 100%;
  min-height: 60px;
  padding: ${space.sm}px ${space.xl}px;
  border: 0;
  color: ${color.text};
  text-align: left;
  text-decoration: none;
  cursor: pointer;

  &::before {
    box-shadow: inset 0 0 0 1px ${color.line};
  }

  &:hover::before {
    background: ${color.raisedHover};
  }

  &:focus,
  &:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 3px;
  }

  &:focus::before,
  &:focus-within::before {
    background: ${color.raised};
  }

  @media (max-height: 820px), (max-width: 899px) {
    min-height: 52px;
    padding: ${space.xs}px ${space.lg}px;
  }
`

const RowBox = styled.div`
  ${rowLook}
`

const RowButton = styled.button`
  ${rowLook}
  background: transparent;
`

const RowLink = styled(Link)`
  ${rowLook}
`

// A container (2026-12-31): its value and its slider sized by the row, so that a narrow panel's
// rows (touch, the waiting room's dialog) keep room for their names
const RowLine = styled.div`
  container-type: inline-size;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.lg}px;
  min-height: inherit;
`

const RowName = styled.span`
  ${displayType}
  display: grid;
  gap: 2px;
  flex: 1 1 0;
  min-width: 0;
  font-size: clamp(20px, 1.6vw, 28px);
  line-height: 1.1;
`

const RowNote = styled.span`
  font-family: inherit;
  font-size: ${fontSize.sm}px;
  font-weight: 400;
  font-style: normal;
  letter-spacing: 0;
  text-transform: none;
  color: ${color.muted};
`

const ControlBox = styled.span`
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  font-size: ${fontSize.md}px;

  flex: none;

  input[type='range'] {
    width: clamp(100px, 40cqi, 300px);
    accent-color: ${color.accent};
  }
`

const RowValueBox = styled.span`
  flex: none;
  display: flex;
  align-items: center;
  gap: ${space.xs}px;
`

const Arrow = styled.button`
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  border: 0;
  background: transparent;
  color: ${color.accent};
  font-size: 20px;
  cursor: pointer;

  &:hover {
    color: ${color.text};
  }
`

const RowValue = styled.button`
  ${displayType}
  min-width: clamp(100px, min(16vw, 40cqi), 300px);
  padding: 0 ${space.sm}px;
  border: 0;
  background: transparent;
  color: ${color.text};
  font-size: clamp(18px, 1.4vw, 24px);
  text-align: center;
  cursor: pointer;
`

const InfoValue = styled.span`
  ${displayType}
  color: ${color.accent};
  font-size: clamp(18px, 1.4vw, 24px);
  padding-right: 44px;
`

const RowEnd = styled.span`
  display: flex;
  align-items: center;
  gap: ${space.lg}px;
`

const RowHint = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.md}px;
`

const Chevron = styled.span`
  color: ${color.accent};
  font-size: 34px;
  line-height: 1;
  width: 44px;
  text-align: center;
`

const ChoiceList = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: ${space.xs}px;
  padding: ${space.sm}px 0 ${space.md}px;
`

const ChoiceButton = styled.button<{ $on: boolean }>`
  ${({ $on }) => clippedFill(cutClip(8), $on ? color.accent : color.sunken)}
  min-height: 44px;
  padding: 0 ${space.md}px;
  border: 0;
  color: ${({ $on }) => ($on ? color.onAccent : color.text)};
  font-size: ${fontSize.md}px;
  font-weight: 700;
  text-align: left;
  cursor: pointer;

  &:hover:not([aria-selected='true'])::before {
    background: ${color.raisedHover};
  }

  &:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 2px;
  }
`
