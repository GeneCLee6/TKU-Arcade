// 2026-11-23: the editor's panels over the page (templates, my tracks, share, import, shortcuts), a
// modal on the native <dialog> as the site's Dialog is (focus trap, Esc, focus back to the opener),
// wider, drawn as a broadcast panel, its body scrolling inside so that the page itself never does.
import { useEffect, useId, useRef, type MouseEvent, type ReactNode, type SyntheticEvent } from 'react'
import styled from 'styled-components'
import { Button } from '../../components/Button.tsx'
import { displayType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'

interface EditorSheetProps {
  readonly title: string
  readonly closeLabel: string
  readonly onClose: () => void
  readonly children: ReactNode
  readonly wide?: boolean
  readonly testId?: string
}

export function EditorSheet({ title, closeLabel, onClose, children, wide = false, testId }: EditorSheetProps) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => {
      if (dialog?.open) dialog.close()
    }
  }, [])
  const cancel = (event: SyntheticEvent) => {
    event.preventDefault()
    onClose()
  }
  const backdrop = (event: MouseEvent) => {
    if (event.target === event.currentTarget) onClose()
  }
  return (
    <Panel
      ref={ref}
      $wide={wide}
      aria-labelledby={titleId}
      onCancel={cancel}
      onClick={backdrop}
      data-testid={testId}
    >
      <Head>
        <Title id={titleId}>{title}</Title>
        <Button $size="sm" $variant="ghost" onClick={onClose}>
          {closeLabel}
        </Button>
      </Head>
      <Body>{children}</Body>
    </Panel>
  )
}

const Panel = styled.dialog<{ $wide: boolean }>`
  display: flex;
  flex-direction: column;
  width: min(${({ $wide }) => ($wide ? 920 : 560)}px, calc(100vw - ${space.xl}px));
  max-height: calc(100dvh - ${space.xl}px);
  padding: 0;
  overflow: hidden;
  background: ${color.surface};
  color: ${color.text};
  border: 1px solid ${color.line};
  border-top: 3px solid ${color.accent};
  border-radius: 0;
  box-shadow: 0 ${space.xxl}px ${space.xxxl}px ${color.overlay};

  &:not([open]) {
    display: none;
  }

  &::backdrop {
    background: ${color.overlay};
  }
`

const Head = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.md}px;
  padding: ${space.md}px ${space.lg}px;
  border-bottom: 1px solid ${color.line};
`

const Title = styled.h2`
  min-width: 0;
  margin: 0;
  ${displayType}
  font-size: ${fontSize.lg}px;
  text-transform: uppercase;
  overflow-wrap: anywhere;
`

const Body = styled.div`
  display: grid;
  gap: ${space.md}px;
  padding: ${space.md}px ${space.lg}px ${space.lg}px;
  overflow-y: auto;
  overscroll-behavior: contain;
`
