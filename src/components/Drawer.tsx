import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type SyntheticEvent,
} from 'react'
import styled, { keyframes } from 'styled-components'
import { useT } from '../i18n/useT.ts'
import { displayType } from '../styles/esports.ts'
import { color, fontSize, space } from '../styles/tokens.ts'
import { Button } from './Button.tsx'

export interface DrawerProps {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  /**
   * 2026-11-30 (ROADMAP Q5, docs/BOARD-PERF.md §6): false opens it with `show()`, out of the top layer,
   * its backdrop, Esc and Tab kept in it by this component. `showModal()` makes the rest of the page
   * inert and `close()` lively again, a style recalculation of every element: over promotion's boards
   * (thousands of SVG nodes) some 75 ms each way on a slowed phone, for a sheet of a cell's details.
   * Looks and behaves the same, except that a screen reader may still find the page behind
   */
  modal?: boolean
}

/**
 * A sheet that slides up from the bottom of a phone's screen, on the native <dialog> like Dialog: the
 * focus trap, Esc, the top layer and returning focus come with it. The parent owns `open`.
 *
 * The content mounts only once the sheet is showing, since what lays itself out when it mounts (a
 * chat log going to its last message) cannot measure anything inside a closed dialog.
 */
export function Drawer({ open, onClose, title, children, modal = true }: DrawerProps) {
  const t = useT()
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [showing, setShowing] = useState(false)
  const opener = useRef<Element | null>(null)
  const focusFrame = useRef(0)
  const closeFrame = useRef(0)
  // 2026-12-03 (docs/BOARD-PERF.md §10): what a light sheet showed last, kept while it closes. The
  // parent's content goes as it closes (a cell's sheet has nothing to say of no cell), and the sheet
  // stays a frame longer than that (below): nothing in it changes with the tap
  const [shown, setShown] = useState({ title, children })
  if (open && (shown.title !== title || shown.children !== children)) setShown({ title, children })

  useEffect(
    () => () => {
      cancelAnimationFrame(focusFrame.current)
      cancelAnimationFrame(closeFrame.current)
    },
    [],
  )

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    // Opened again while closing: it is still open, and stays
    if (open && closeFrame.current) {
      cancelAnimationFrame(closeFrame.current)
      closeFrame.current = 0
      dialog.removeAttribute('data-closing')
    }
    if (open && !dialog.open) {
      opener.current = document.activeElement
      if (modal) dialog.showModal()
      else {
        // Not show(): its focusing steps lay out, there and then, the page React has just changed
        // (over promotion's full board some 50 ms of a slowed phone's tap). The attribute shows the
        // sheet as show() does; the focus goes in two frames later, once the tap has painted
        dialog.setAttribute('open', '')
        focusFrame.current = requestAnimationFrame(() => {
          focusFrame.current = requestAnimationFrame(() => {
            focusFrame.current = 0
            if (dialog.open && !dialog.contains(document.activeElement)) focusFirst(dialog)
          })
        })
      }
    }
    if (!open && dialog.open) {
      cancelAnimationFrame(focusFrame.current)
      focusFrame.current = 0
      if (modal) dialog.close()
      else {
        // 2026-12-03 (docs/BOARD-PERF.md §10): first only out of sight (its own layer's opacity, as
        // the backdrop's), and closed for real a frame after that has painted. Closed with the tap,
        // the focus went back to the cell there and then (a style recalculation and a layout of the
        // page React had just changed), its focus ring painted the whole board again, and the sheet
        // out of the page laid all of its layers out again: some 30 to 60 ms of a slowed phone's Esc.
        // Not close() then either, but the attribute, as it opened: close() works out the page's
        // style on the spot (its toggle events)
        if (!closeFrame.current) {
          dialog.setAttribute('data-closing', '')
          closeFrame.current = requestAnimationFrame(() => {
            closeFrame.current = requestAnimationFrame(() => {
              closeFrame.current = 0
              // What showModal's close does by itself: the focus back where it came from
              returnFocus(dialog, opener.current)
              dialog.removeAttribute('open')
              dialog.removeAttribute('data-closing')
              setShowing(false)
            })
          })
        }
        return
      }
    }
    setShowing(open)
  }, [open, modal])

  // Esc, which only a modal dialog has of its own
  useEffect(() => {
    if (modal || !open) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [modal, open, onClose])

  // Tab and Shift+Tab go round the sheet, as in a modal one
  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDialogElement>) => {
    if (modal || event.key !== 'Tab') return
    const stops = [...event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
      (element) => element.tabIndex >= 0,
    )
    const first = stops[0]
    const last = stops.at(-1)
    if (!first || !last) return
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault()
      first.focus()
    }
  }

  const handleCancel = (event: SyntheticEvent) => {
    event.preventDefault()
    onClose()
  }

  // A browser may close the dialog itself (a second Esc skips cancel); keep the parent in step
  const handleNativeClose = () => {
    if (open) onClose()
  }

  // The content fills the sheet, so a click landing on the dialog itself is on the backdrop
  const handleClick = (event: MouseEvent) => {
    if (event.target === event.currentTarget) onClose()
  }

  const closing = !modal && !open

  return (
    <>
      {!modal && <Scrim aria-hidden="true" data-open={open ? '' : undefined} onClick={onClose} />}
      <Sheet
        ref={ref}
        aria-labelledby={titleId}
        aria-modal={modal ? undefined : true}
        data-light={modal ? undefined : ''}
        onCancel={handleCancel}
        onClose={handleNativeClose}
        onClick={handleClick}
        onKeyDown={handleKeyDown}
      >
        {/* A light sheet keeps its content, as it last was, until its closing has painted: the
            focus goes back from inside it, not from a removed button (a forced style recalculation
            of the page), and nothing in it changes with the tap */}
        {(open || (!modal && showing)) && (
          <Content>
            <Header>
              <Title id={titleId}>{closing ? shown.title : title}</Title>
              <Button $variant="ghost" $size="sm" onClick={onClose}>
                {t('common.close')}
              </Button>
            </Header>
            {showing && <Body>{closing ? shown.children : children}</Body>}
          </Content>
        )}
      </Sheet>
    </>
  )
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select, textarea, [tabindex]'

/** Back to what had it before the sheet, if it is still in the sheet */
function returnFocus(dialog: HTMLDialogElement, back: Element | null): void {
  if (!dialog.contains(document.activeElement)) return
  if (back instanceof HTMLElement || back instanceof SVGElement) back.focus({ preventScroll: true })
}

/** Where show() puts the focus: the first control that takes it (here always at least Close) */
function focusFirst(dialog: HTMLDialogElement): void {
  const target =
    dialog.querySelector<HTMLElement>('[autofocus]') ??
    [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].find((element) => element.tabIndex >= 0)
  target?.focus({ preventScroll: true })
}

// Above the room's bar (10, 11), as the top layer was; the sheet after it in the page, so over it
const LIGHT_LAYER = 12

// Always there, on a layer of its own, and shown by its opacity: one that came and went was a new
// layer over the whole page, every layer of it worked out again (over promotion's full board some
// 20 ms of a slowed phone's frame), and its whole screen painted
const Scrim = styled.div`
  position: fixed;
  inset: 0;
  z-index: ${LIGHT_LAYER};
  background: ${color.overlay};
  opacity: 0;
  pointer-events: none;
  will-change: opacity;

  &[data-open] {
    opacity: 1;
    pointer-events: auto;
  }
`

const slideUp = keyframes`
  from {
    transform: translateY(100%);
  }
`

const Sheet = styled.dialog`
  width: 100%;
  max-width: 560px;
  max-height: 85dvh;
  margin: auto auto 0;
  padding: 0;
  overflow: hidden;
  background: ${color.surface};
  color: ${color.text};
  border: 1px solid ${color.border};
  border-top: 3px solid ${color.accent};
  border-bottom: none;

  &[open] {
    display: flex;
    flex-direction: column;
    animation: ${slideUp} 180ms ease-out;
  }

  &::backdrop {
    background: ${color.overlay};
  }

  &[data-light] {
    position: fixed;
    inset: auto 0 0;
    z-index: ${LIGHT_LAYER};
    will-change: opacity;
  }

  /* Closing: out of sight for a frame before it closes, on the compositor alone (see Drawer) */
  &[data-closing] {
    opacity: 0;
    pointer-events: none;
  }

  @media (prefers-reduced-motion: reduce) {
    &[open] {
      animation: none;
    }
  }
`

const Content = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${space.md}px;
  min-height: 0;
  padding: ${space.lg}px ${space.lg}px calc(${space.lg}px + env(safe-area-inset-bottom));
`

const Header = styled.div`
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.lg}px;

  & > button {
    flex: none;
  }
`

const Title = styled.h2`
  min-width: 0;
  margin: 0;
  ${displayType}
  font-size: ${fontSize.lg}px;
  overflow-wrap: anywhere;
`

const Body = styled.div`
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
`
