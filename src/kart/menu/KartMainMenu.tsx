// 2026-12-29 ([prototype], owner's sample A, in the site's own neon look): /kart's main menu. The
// modes down the left, the one picked pushed out to the right with a focus frame; on the right what
// it is, a line about it, the track's best time and a big Go, the track and the laps stepped with
// ◀ ▶; along the bottom the keys and the gamepad's buttons. The race's track goes on behind it, drawn
// slowly (SpikePage's pace). Arrow keys, Enter and Esc, and a gamepad, as well as a mouse and touch.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import styled, { css } from 'styled-components'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { KART_MAIN_MESSAGES } from '../../../shared/kart/i18n.main.ts'
import { Button } from '../../components/Button.tsx'
import { VisuallyHidden } from '../../components/VisuallyHidden.ts'
import { registerMessages, type MessageParams } from '../../i18n/t.ts'
import { clippedFill, displayType, monoType, slantClip } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { broadcast, cutClip } from '../ui/broadcast.ts'

// Its own strings, with it: not in KART_MESSAGES, which a race in a room carries
registerMessages(KART_MAIN_MESSAGES)

type KartT = (key: KartMessageKey, params?: MessageParams) => string

export const MAIN_MODES = ['trial', 'bots', 'online', 'cup', 'school', 'challenge', 'garage', 'settings'] as const
export type MainMode = (typeof MAIN_MODES)[number]

/** A ◀ value ▶ stepper's content */
export interface Stepper {
  readonly label: string
  readonly value: string
  readonly prev: string
  readonly next: string
  readonly onStep: (by: -1 | 1) => void
  readonly testId: string
}

export interface KartMainMenuProps {
  readonly t: KartT
  readonly modes: readonly MainMode[]
  readonly mode: MainMode
  readonly onMode: (mode: MainMode) => void
  /** The line under the mode's name */
  readonly about: string
  /** Small cards on the right: the best time, the computer's level */
  readonly facts: readonly { label: string; value: string; testId: string }[]
  /** The track (stepped also by ← → and the shoulder buttons), and the laps */
  readonly track: Stepper | null
  readonly laps: Stepper | null
  /** What Go says (Go, or Open for a screen of its own); null: no Go (settings) */
  readonly goLabel: string | null
  readonly onGo: () => void
  /** Esc, or B: back to the lobby */
  readonly onBack: () => void
  /** Settings: their controls in place of the preview's middle */
  readonly body?: ReactNode
  /** Secondary buttons beside Go (the leaderboard, more options) */
  readonly extra?: ReactNode
  /** Above the modes: the driving school's invitation, a bad link's note */
  readonly notice?: ReactNode
  /** False while a panel over the menu (the garage, the controls) has the keys */
  readonly keys: boolean
  readonly header: ReactNode
}

/** Whether a key press belongs to a field (a select's arrows, a text box) rather than the menu */
const inField = (target: EventTarget | null): boolean =>
  target instanceof HTMLSelectElement ||
  target instanceof HTMLTextAreaElement ||
  (target instanceof HTMLInputElement && target.type !== 'checkbox' && target.type !== 'radio')

/** The gamepad is looked at this often while the menu is up, ms (it has no events for buttons) */
const PAD_EVERY_MS = 100
/** The keys' and buttons' own names, as printed on them: the same in every language */
const KEY_NAMES = { enter: 'Enter', esc: 'Esc', lb: 'LB', rb: 'RB' } as const
const PAD = { a: 0, b: 1, lb: 4, rb: 5, up: 12, down: 13, left: 14, right: 15 } as const

export function KartMainMenu(props: KartMainMenuProps) {
  const { t, modes, mode, onMode, keys } = props
  // The handlers change every render; the listeners below read the latest
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const list = useRef<HTMLDivElement>(null)
  const root = useRef<HTMLElement>(null)

  const move = (by: -1 | 1) => {
    const { modes: all, mode: now } = latest.current
    const at = all.indexOf(now)
    const next = all[(at + by + all.length) % all.length]!
    latest.current.onMode(next)
    // The keyboard's focus follows, so that Enter on it goes
    queueMicrotask(() =>
      list.current?.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)?.focus({ preventScroll: true }),
    )
  }

  useEffect(() => {
    if (!keys) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return
      const field = inField(event.target)
      const now = latest.current
      if (field) {
        // A field's own keys; Esc only takes the focus off it, never off /kart
        if (event.key === 'Escape' && event.target instanceof HTMLElement) {
          event.preventDefault()
          event.target.blur()
        }
        return
      } else if (event.key === 'Escape') {
        event.preventDefault()
        now.onBack()
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
        event.preventDefault()
        move(event.key === 'ArrowUp' ? -1 : 1)
      } else if ((event.key === 'ArrowRight' || event.key === 'Enter') && !now.track && !now.goLabel) {
        // The settings: → or Enter from the modes goes into their rows
        const row = root.current?.querySelector<HTMLElement>('[data-row]')
        if (!row) return
        event.preventDefault()
        row.focus()
      } else if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && now.track) {
        event.preventDefault()
        now.track.onStep(event.key === 'ArrowLeft' ? -1 : 1)
      } else if (event.key === 'Enter' && now.goLabel) {
        // A button with the focus other than a mode's does its own thing on Enter
        const focused = event.target instanceof HTMLElement ? event.target : null
        if (focused?.closest('button, a') && !focused.closest('[data-mode]')) return
        event.preventDefault()
        now.onGo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [keys])

  useEffect(() => {
    if (!keys || typeof navigator.getGamepads !== 'function') return
    let before = new Set<number>()
    let first = true
    const timer = window.setInterval(() => {
      let pads: (Gamepad | null)[] = []
      try {
        pads = [...navigator.getGamepads()]
      } catch {
        return
      }
      const pad = pads.find((one) => one?.connected)
      if (!pad) return
      const down = new Set<number>()
      pad.buttons.forEach((button, index) => {
        if (button.pressed) down.add(index)
      })
      // The stick as the pad's arrows
      const [x = 0, y = 0] = pad.axes
      if (y < -0.6) down.add(PAD.up)
      if (y > 0.6) down.add(PAD.down)
      if (x < -0.6) down.add(PAD.left)
      if (x > 0.6) down.add(PAD.right)
      // What was held when the menu came up (the race's A) counts once let go and pressed again
      const pressed = first ? [] : [...down].filter((index) => !before.has(index))
      first = false
      before = down
      // The pad as the keys, sent where the focus is: the modes, the settings' rows and their lists
      // all answer it as they answer the keyboard. A on a button presses it (a key's Enter would not)
      const focus = document.activeElement instanceof HTMLElement ? document.activeElement : document.body
      const key = (name: string) =>
        focus.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
      for (const index of pressed) {
        if (index === PAD.up) key('ArrowUp')
        else if (index === PAD.down) key('ArrowDown')
        else if (index === PAD.left || index === PAD.lb) key('ArrowLeft')
        else if (index === PAD.right || index === PAD.rb) key('ArrowRight')
        else if (index === PAD.b) key('Escape')
        else if (index === PAD.a) {
          const button = focus.closest('[data-rows] button, [data-rows] a')
          if (button instanceof HTMLElement && !focus.matches('[data-row][role="group"]')) button.click()
          else key('Enter')
        }
      }
    }, PAD_EVERY_MS)
    return () => window.clearInterval(timer)
  }, [keys])

  return (
    <Menu ref={root} aria-label={t('kart.main.label')} data-testid="kart-main-menu" data-mode={mode}>
      {/* The page's heading, for screen readers: the brand at the top says it to the eye */}
      <VisuallyHidden as="h1">{t('kart.main.label')}</VisuallyHidden>
      <Header>{props.header}</Header>
      <Columns>
        <Left>
          {props.notice}
          <Modes ref={list} role="group" aria-label={t('kart.main.modes')}>
            {modes.map((one) => (
              <ModeButton
                key={one}
                type="button"
                data-mode={one}
                data-testid={`kart-mode-${one}`}
                aria-pressed={one === mode}
                $on={one === mode}
                onClick={() => onMode(one)}
                onDoubleClick={() => {
                  if (one === latest.current.mode && latest.current.goLabel) latest.current.onGo()
                }}
              >
                <ModeName>{t(`kart.main.mode.${one}`)}</ModeName>
                <ModeTag>{t(`kart.main.tag.${one}`)}</ModeTag>
              </ModeButton>
            ))}
          </Modes>
        </Left>
        <Preview data-testid="kart-main-preview">
          <Top>
            <Heading>
              <Tag>{t(`kart.main.tag.${mode}`)}</Tag>
              <Title $small={Boolean(props.body)}>{t(`kart.main.mode.${mode}`)}</Title>
              <About data-testid="kart-main-about">{props.about}</About>
            </Heading>
            {props.facts.length > 0 && (
              <Facts>
                {props.facts.map((fact) => (
                  <Fact key={fact.testId} data-testid={fact.testId}>
                    <FactLabel>{fact.label}</FactLabel>
                    <FactValue>{fact.value}</FactValue>
                  </Fact>
                ))}
              </Facts>
            )}
          </Top>
          {props.body ? <Body>{props.body}</Body> : <Spacer />}
          <Foot>
            <Steppers>
              {props.track && <StepperBox stepper={props.track} />}
              {props.laps && <StepperBox stepper={props.laps} />}
            </Steppers>
            <Actions>
              {props.extra}
              {props.goLabel && (
                <GoButton type="button" onClick={props.onGo} data-testid="kart-go">
                  {props.goLabel}
                </GoButton>
              )}
            </Actions>
          </Foot>
        </Preview>
      </Columns>
      <Hints aria-hidden="true">
        {mode === 'settings' ? (
          // In the settings: from row to row, a row's value, and back
          <>
            <Hint>
              <Key>↑ ↓</Key>
              {t('kart.main.hint.option')}
            </Hint>
            <Hint>
              <Key>← →</Key>
              {t('kart.main.hint.change')}
            </Hint>
            <Hint>
              <PadKey $tone="danger">B</PadKey>
              <Key>{KEY_NAMES.esc}</Key>
              {t('kart.main.hint.return')}
            </Hint>
          </>
        ) : (
          <>
            <Hint>
              <PadKey $tone="success">A</PadKey>
              <Key>{KEY_NAMES.enter}</Key>
              {t('kart.main.hint.choose')}
            </Hint>
            <Hint>
              <PadKey $tone="danger">B</PadKey>
              <Key>{KEY_NAMES.esc}</Key>
              {t('kart.main.hint.back')}
            </Hint>
            <Hint>
              <PadKey $tone="muted">{KEY_NAMES.lb}</PadKey>
              <PadKey $tone="muted">{KEY_NAMES.rb}</PadKey>
              <Key>← →</Key>
              {t('kart.main.hint.track')}
            </Hint>
            <HintEnd>{t('kart.main.hint.move')}</HintEnd>
          </>
        )}
      </Hints>
    </Menu>
  )
}

function StepperBox({ stepper }: { stepper: Stepper }) {
  return (
    <StepGroup role="group" aria-label={stepper.label} data-testid={stepper.testId}>
      <StepArrow type="button" aria-label={stepper.prev} onClick={() => stepper.onStep(-1)} data-testid={`${stepper.testId}-prev`}>
        ◀
      </StepArrow>
      <StepValue aria-live="polite" data-testid={`${stepper.testId}-value`}>
        {stepper.value}
      </StepValue>
      <StepArrow type="button" aria-label={stepper.next} onClick={() => stepper.onStep(1)} data-testid={`${stepper.testId}-next`}>
        ▶
      </StepArrow>
    </StepGroup>
  )
}

// ── Styles ──────────────────────────────────────────────────────────────────────────────────

const Menu = styled.section`
  position: absolute;
  inset: 0;
  /* No z-index: the panels it opens (the garage, the Grand Prix) come after it and lie over it */
  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: ${space.lg}px;
  padding: ${space.xl}px ${space.xxl}px 0;
  overflow-y: auto;
  color: ${color.text};
  /* The track behind, darkened towards the left where the modes are read */
  background: linear-gradient(
    90deg,
    color-mix(in srgb, ${color.bg} 88%, transparent) 0%,
    color-mix(in srgb, ${color.bg} 62%, transparent) 45%,
    color-mix(in srgb, ${color.bg} 40%, transparent) 100%
  );

  @media (max-width: 899px), (max-height: 599px) {
    /* A small screen: everything at its own height, and the menu scrolls */
    grid-template-rows: auto auto auto;
    padding: ${space.md}px ${space.md}px 0;
  }
`

const Header = styled.header`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: ${space.md}px;
`

const Columns = styled.div`
  display: grid;
  grid-template-columns: minmax(280px, 520px) minmax(0, 1fr);
  gap: ${space.xxl}px;
  /* In its row: the settings' rows scroll inside the panel */
  min-height: 0;

  @media (max-width: 899px) {
    grid-template-columns: minmax(0, 1fr);
    gap: ${space.lg}px;
  }

  /* A small screen: as tall as it needs, and the whole menu scrolls (the Menu's rows there) */
  @media (max-width: 899px), (max-height: 599px) {
    min-height: auto;
  }
`

const Left = styled.div`
  display: grid;
  align-content: start;
  gap: ${space.md}px;
  min-height: 0;
  overflow-y: auto;
  /* Room for the picked mode's frame, which the scrolling would cut */
  padding: 8px 10px 8px 0;

  @media (max-width: 899px), (max-height: 599px) {
    overflow-y: visible;
  }
`

const Modes = styled.div`
  display: grid;
  gap: ${space.sm}px;
  /* Room for the picked one to move out */
  padding-right: ${space.xl}px;

  @media (max-width: 899px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    padding-right: 0;
  }
`

const ModeButton = styled.button<{ $on: boolean }>`
  ${({ $on }) => clippedFill(cutClip(14), $on ? color.accent : color.panel)}
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.md}px;
  min-height: 64px;
  padding: 0 ${space.xl}px;
  border: 0;
  background: transparent;
  color: ${({ $on }) => ($on ? color.onAccent : color.text)};
  text-align: left;
  cursor: pointer;
  transition:
    transform 0.16s ease-out,
    color 0.16s;

  &::before {
    box-shadow: inset 0 0 0 1px ${color.line};
  }

  &:hover:not([aria-pressed='true'])::before {
    background: ${color.raisedHover};
  }

  ${({ $on }) =>
    $on &&
    css`
      transform: translateX(${space.xl}px);
      /* The focus frame: a second outline, the magenta of the brand, around the picked one */
      outline: 3px solid ${color.magenta};
      outline-offset: 4px;
    `}

  &:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 4px;
  }

  /* A laptop's 720 rows: the eight modes still in one screen, beside the panel */
  @media (min-width: 900px) and (max-height: 820px) {
    min-height: 48px;
  }

  @media (max-width: 899px) {
    min-height: 52px;
    padding: 0 ${space.md}px;
    transform: none;
  }

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`

const ModeName = styled.span`
  ${displayType}
  font-size: ${fontSize.xl}px;

  @media (max-width: 899px) {
    font-size: ${fontSize.md}px;
  }
`

const ModeTag = styled.span`
  ${monoType}
  font-size: ${fontSize.xs}px;
  opacity: 0.8;

  @media (max-width: 899px) {
    display: none;
  }
`

const Preview = styled.div`
  ${broadcast}

  /* No blur: this panel covers most of a 1080p screen over a scene that still draws, and a blur that
     big is redrawn whenever the scene does, which the computer's own graphics can't spare */
  &::before {
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }

  display: grid;
  grid-template-rows: auto 1fr auto;
  gap: ${space.lg}px;
  min-height: 0;
  padding: ${space.xxl}px;

  @media (max-width: 899px) {
    padding: ${space.lg}px;
  }
`

const Top = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: start;
  gap: ${space.lg}px;
`

const Heading = styled.div`
  display: grid;
  justify-items: start;
  gap: ${space.sm}px;
`

const Tag = styled.span`
  ${clippedFill(slantClip(8), color.magenta)}
  ${monoType}
  padding: 2px ${space.lg}px;
  color: ${color.onAccent};
  font-size: ${fontSize.sm}px;
  font-weight: 700;
`

const Title = styled.h2<{ $small: boolean }>`
  ${displayType}
  margin: 0;
  /* Smaller over the settings' rows, which want the room */
  font-size: ${({ $small }) => ($small ? 'clamp(32px, 3vw, 56px)' : 'clamp(40px, 5vw, 88px)')};
  color: ${color.text};
  text-shadow: 0 0 24px color-mix(in srgb, ${color.accent} 45%, transparent);
`

const About = styled.p`
  margin: 0;
  max-width: 40em;
  color: ${color.muted};
  font-size: ${fontSize.lg}px;
`

const Facts = styled.div`
  display: grid;
  gap: ${space.sm}px;
  min-width: 220px;
`

const Fact = styled.div`
  ${clippedFill(cutClip(10), color.sunken)}
  display: grid;
  gap: 2px;
  padding: ${space.md}px ${space.lg}px;

  &::before {
    box-shadow: inset 0 0 0 1px ${color.line};
  }
`

const FactLabel = styled.span`
  color: ${color.muted};
  font-size: ${fontSize.xs}px;
`

const FactValue = styled.span`
  ${monoType}
  color: ${color.accent};
  font-size: ${fontSize.xl}px;
  font-weight: 700;
`

const Spacer = styled.div``

const Body = styled.div`
  min-height: 0;
  overflow-y: auto;
`

const Foot = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  justify-content: space-between;
  gap: ${space.lg}px;
`

const Steppers = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: ${space.md}px;
`

const StepGroup = styled.div`
  ${clippedFill(cutClip(10), color.sunken)}
  display: flex;
  align-items: center;
  gap: ${space.sm}px;
  padding: ${space.xs}px;

  &::before {
    box-shadow: inset 0 0 0 1px ${color.line};
  }
`

const StepArrow = styled.button`
  display: grid;
  place-items: center;
  min-width: 44px;
  min-height: 44px;
  border: 0;
  background: transparent;
  color: ${color.accent};
  font-size: ${fontSize.lg}px;
  cursor: pointer;

  &:hover {
    background: ${color.raised};
  }

  &:focus-visible {
    outline: 2px solid ${color.magenta};
    outline-offset: -2px;
  }
`

const StepValue = styled.span`
  ${displayType}
  min-width: 6em;
  text-align: center;
  font-size: ${fontSize.lg}px;
`

const Actions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.md}px;
`

const GoButton = styled(Button)`
  min-width: 240px;
  min-height: 72px;
  font-size: ${fontSize.xxl}px;
  box-shadow: 0 0 32px color-mix(in srgb, ${color.accent} 40%, transparent);
`

const Hints = styled.footer`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xl}px;
  margin: 0 -${space.xxl}px;
  padding: ${space.md}px ${space.xxl}px;
  background: color-mix(in srgb, ${color.bg} 85%, transparent);
  border-top: 1px solid ${color.line};
  color: ${color.text};
  font-size: ${fontSize.sm}px;

  @media (pointer: coarse), (max-width: 899px) {
    display: none;
  }
`

const Hint = styled.span`
  display: inline-flex;
  align-items: center;
  gap: ${space.sm}px;
  font-weight: 700;
`

const HintEnd = styled.span`
  margin-left: auto;
  color: ${color.muted};
`

const Key = styled.kbd`
  ${monoType}
  padding: 2px ${space.sm}px;
  border: 1px solid ${color.border};
  border-bottom-width: 3px;
  border-radius: 4px;
  background: ${color.raised};
  font-size: ${fontSize.sm}px;
`

const PadKey = styled.span<{ $tone: 'success' | 'danger' | 'muted' }>`
  ${monoType}
  display: inline-grid;
  place-items: center;
  min-width: 28px;
  height: 28px;
  padding: 0 4px;
  border-radius: 999px;
  background: ${({ $tone }) => ($tone === 'success' ? color.success : $tone === 'danger' ? color.danger : color.border)};
  color: ${({ $tone }) => ($tone === 'muted' ? color.text : color.onAccent)};
  font-size: ${fontSize.xs}px;
  font-weight: 700;
`
