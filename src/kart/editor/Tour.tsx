// 2026-11-23: the editor's short tour, offered the first time it opens and again from its Tour
// button: one step for each part of the page, that part ringed in the accent and a card beside it
// saying what it is for. Next, Back, Skip; Esc skips. Each step finds its part by `data-tour`, so the
// layout can change without the tour.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import styled from 'styled-components'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { Button } from '../../components/Button.tsx'
import { broadcastSolid } from '../ui/broadcast.ts'
import { displayType, monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import type { EditorT } from './editorTypes.ts'
import { readStored, writeStored } from '../../lib/storage.ts'

export const TOUR_STEPS = [
  'templates',
  'library',
  'pieces',
  'map',
  'inspector',
  'status',
  'run',
  'share',
] as const
export type TourStep = (typeof TOUR_STEPS)[number]

const SEEN_KEY = 'tku-arcade.kart.editor.welcomed'

/** Whether this browser has been welcomed to the editor (the templates and the tour offered) */
export const welcomed = (): boolean => readStored(SEEN_KEY) === '1'
export const markWelcomed = (): void => {
  writeStored(SEEN_KEY, '1')
}

const CARD_WIDTH = 320
const GAP = 12

interface Box {
  readonly top: number
  readonly left: number
  readonly width: number
  readonly height: number
}

export function Tour({ t, onDone }: { t: EditorT; onDone: () => void }) {
  const [step, setStep] = useState(0)
  const [box, setBox] = useState<Box | null>(null)
  const card = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const name = TOUR_STEPS[step]!

  const measure = useCallback(() => {
    const target = document.querySelector(`[data-tour="${name}"]`)
    if (!target) {
      setBox(null)
      return
    }
    const rect = target.getBoundingClientRect()
    setBox({ top: rect.top, left: rect.left, width: rect.width, height: rect.height })
  }, [name])

  useLayoutEffect(() => {
    measure()
  }, [measure])
  useEffect(() => {
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [measure])
  useEffect(() => {
    card.current?.focus()
  }, [step])
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onDone()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onDone])

  // The card beside the part: below it when there is room, else above, else over it
  const viewW = typeof window === 'undefined' ? 1280 : window.innerWidth
  const viewH = typeof window === 'undefined' ? 800 : window.innerHeight
  const width = Math.min(CARD_WIDTH, viewW - GAP * 2)
  let top = viewH / 2 - 80
  let left = viewW / 2 - width / 2
  if (box) {
    left = Math.min(Math.max(GAP, box.left), viewW - width - GAP)
    if (box.top + box.height + GAP + 170 < viewH) top = box.top + box.height + GAP
    else if (box.top - GAP - 170 > 0) top = box.top - GAP - 170
    else {
      top = Math.max(GAP, Math.min(viewH - 190, box.top + GAP))
      // Beside it, where it is narrow enough to leave room
      if (box.left + box.width + GAP + width < viewW) left = box.left + box.width + GAP
      else if (box.left - GAP - width > 0) left = box.left - GAP - width
    }
  }
  const last = step === TOUR_STEPS.length - 1
  return (
    <Layer data-testid="kart-editor-tour">
      {box && (
        <Ring
          aria-hidden="true"
          style={{
            top: box.top - 4,
            left: box.left - 4,
            width: box.width + 8,
            height: box.height + 8,
          }}
        />
      )}
      <Card
        ref={card}
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={{ top, left, width }}
        data-step={name}
      >
        <Count>{t('kart.editor.tour.step', { n: step + 1, total: TOUR_STEPS.length })}</Count>
        <Title id={titleId}>{t(`kart.editor.tour.${name}.title` as KartMessageKey)}</Title>
        <Body>{t(`kart.editor.tour.${name}.body` as KartMessageKey)}</Body>
        <Buttons>
          <Button $size="sm" $variant="ghost" onClick={onDone} data-testid="kart-editor-tour-skip">
            {t('kart.editor.tour.skip')}
          </Button>
          <Spacer />
          {step > 0 && (
            <Button $size="sm" $variant="secondary" onClick={() => setStep(step - 1)}>
              {t('kart.editor.tour.back')}
            </Button>
          )}
          <Button
            $size="sm"
            onClick={() => (last ? onDone() : setStep(step + 1))}
            data-testid="kart-editor-tour-next"
          >
            {t(last ? 'kart.editor.tour.done' : 'kart.editor.tour.next')}
          </Button>
        </Buttons>
      </Card>
    </Layer>
  )
}

const Layer = styled.div`
  position: fixed;
  inset: 0;
  z-index: 40;
  pointer-events: none;
`

const Ring = styled.div`
  position: fixed;
  border: 2px solid ${color.accent};
  box-shadow: 0 0 0 9999px ${color.overlay};
  transition:
    top 0.2s,
    left 0.2s,
    width 0.2s,
    height 0.2s;

  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }
`

const Card = styled.div`
  ${broadcastSolid}
  position: fixed;
  display: grid;
  gap: ${space.xs}px;
  padding: ${space.md}px ${space.lg}px;
  color: ${color.text};
  pointer-events: auto;

  &:focus {
    outline: none;
  }

  &:focus-visible {
    outline: 2px solid ${color.accent};
  }
`

const Count = styled.p`
  margin: 0;
  ${monoType}
  color: ${color.accent};
  font-size: ${fontSize.sm}px;
`

const Title = styled.h2`
  margin: 0;
  ${displayType}
  font-size: ${fontSize.lg}px;
  text-transform: uppercase;
`

const Body = styled.p`
  margin: 0;
  font-size: ${fontSize.sm}px;
`

const Buttons = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: ${space.xs}px;
  margin-top: ${space.xs}px;
`

const Spacer = styled.span`
  flex: 1;
`
