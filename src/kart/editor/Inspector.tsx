// e10-t07, 2026-11-23: the selected piece's fields (its length, angle, radius, width, boost pad, item
// boxes and the rest by kind) and the bypass that may start on it. Every change goes back up as a
// whole new piece or list of bypasses, which the editor keeps as one step of Undo.
import { useState } from 'react'
import styled from 'styled-components'
import {
  BOOM_SPANS,
  BYPASS_FEATURES,
  LIMITS,
  PAD_PLACES,
  tenth,
  type BoomSpan,
  type Bypass,
  type PadPlace,
  type Piece,
  type TrackSpec,
} from '../../../shared/kart/editor/spec.ts'
import { Button } from '../../components/Button.tsx'
import { color, fontSize, space } from '../../styles/tokens.ts'
import type { EditorT } from './editorTypes.ts'

export interface InspectorProps {
  readonly t: EditorT
  readonly spec: TrackSpec
  readonly at: number
  onPiece(piece: Piece): void
  onBypasses(bypasses: Bypass[]): void
}

export function Inspector({ t, spec, at, onPiece, onBypasses }: InspectorProps) {
  const piece = spec.pieces[at]
  if (!piece) return null
  const edit = (change: Partial<Piece>) => onPiece({ ...piece, ...change } as Piece)
  const bypasses = spec.bypasses ?? []
  const bypassAt = bypasses.findIndex((bypass) => bypass.from === at)
  const bypass = bypasses[bypassAt]
  const editBypass = (change: Partial<Bypass>) =>
    onBypasses(bypasses.map((one, index) => (index === bypassAt ? { ...one, ...change } : one)))
  return (
    <>
      <Form>
        {piece.kind === 'straight' ? (
          <NumberField
            label={t('kart.editor.length')}
            value={piece.length}
            min={LIMITS.minLength}
            max={LIMITS.maxLength}
            onValue={(length) => edit({ length })}
            testId="kart-editor-length"
          />
        ) : piece.kind === 'slope' ? (
          <>
            <NumberField
              label={t('kart.editor.length')}
              value={piece.length}
              min={LIMITS.minSlope}
              max={LIMITS.maxLength}
              onValue={(length) => edit({ length })}
              testId="kart-editor-length"
            />
            <NumberField
              label={t('kart.editor.rise')}
              value={piece.rise}
              min={-LIMITS.maxRise}
              max={LIMITS.maxRise}
              onValue={(rise) => edit({ rise: rise === 0 ? piece.rise : rise })}
              testId="kart-editor-rise"
            />
          </>
        ) : piece.kind === 'overpass' ? (
          <>
            <NumberField
              label={t('kart.editor.length')}
              value={piece.length}
              min={LIMITS.minOverpass}
              max={LIMITS.maxOverpass}
              onValue={(length) => edit({ length })}
              testId="kart-editor-length"
            />
            <NumberField
              label={t('kart.editor.overpassRise')}
              value={piece.rise}
              min={-LIMITS.maxOverpassRise}
              max={LIMITS.maxOverpassRise}
              onValue={(rise) =>
                edit({
                  rise:
                    Math.abs(rise) < LIMITS.minOverpassRise
                      ? Math.sign(rise || piece.rise) * LIMITS.minOverpassRise
                      : rise,
                })
              }
              testId="kart-editor-overpass-rise"
            />
          </>
        ) : piece.kind === 'boom' || piece.kind === 'slider' ? (
          <>
            <NumberField
              label={t('kart.editor.length')}
              value={piece.length}
              min={LIMITS.minObstacle}
              max={LIMITS.maxLength}
              onValue={(length) => edit({ length })}
              testId="kart-editor-length"
            />
            {piece.kind === 'boom' && (
              <Inline>
                <span>{t('kart.editor.span')}</span>
                <select
                  value={piece.span}
                  onChange={(event) => edit({ span: event.target.value as BoomSpan })}
                  data-testid="kart-editor-span"
                >
                  {BOOM_SPANS.map((span) => (
                    <option key={span} value={span}>
                      {t(`kart.editor.span.${span}`)}
                    </option>
                  ))}
                </select>
              </Inline>
            )}
            <NumberField
              label={t('kart.editor.period')}
              value={piece.period}
              min={LIMITS.minObstaclePeriod}
              max={LIMITS.maxObstaclePeriod}
              onValue={(period) => edit({ period, phase: Math.min(piece.phase, tenth(period - 0.1)) })}
              testId="kart-editor-period"
            />
            <NumberField
              label={t('kart.editor.phase')}
              value={piece.phase}
              min={0}
              max={tenth(piece.period - 0.1)}
              onValue={(phase) => edit({ phase })}
              testId="kart-editor-phase"
            />
          </>
        ) : piece.kind === 'jump' ? (
          <>
            <NumberField
              label={t('kart.editor.length')}
              value={piece.length}
              min={LIMITS.minJump}
              max={LIMITS.maxJump}
              onValue={(length) => edit({ length })}
              testId="kart-editor-length"
            />
            <NumberField
              label={t('kart.editor.jumpHeight')}
              value={piece.height}
              min={LIMITS.minJumpHeight}
              max={LIMITS.maxJumpHeight}
              onValue={(height) => edit({ height })}
              testId="kart-editor-jump-height"
            />
          </>
        ) : (
          <>
            <Inline>
              <span>{t('kart.editor.direction')}</span>
              <select
                value={piece.angle < 0 ? 'left' : 'right'}
                onChange={(event) =>
                  edit({ angle: Math.abs(piece.angle) * (event.target.value === 'left' ? -1 : 1) })
                }
                data-testid="kart-editor-direction"
              >
                <option value="left">{t('kart.editor.left')}</option>
                <option value="right">{t('kart.editor.right')}</option>
              </select>
            </Inline>
            <NumberField
              label={t('kart.editor.angle')}
              value={Math.abs(piece.angle)}
              min={0.1}
              max={LIMITS.maxAngle}
              onValue={(angle) => edit({ angle: angle * (piece.angle < 0 ? -1 : 1) })}
              testId="kart-editor-angle"
            />
            <NumberField
              label={t('kart.editor.radius')}
              value={piece.radius}
              min={LIMITS.minRadius}
              max={LIMITS.maxRadius}
              onValue={(radius) => edit({ radius })}
              testId="kart-editor-radius"
            />
            <NumberField
              label={t('kart.editor.bank')}
              value={piece.bank ?? 0}
              min={0}
              max={LIMITS.maxBank}
              onValue={(bank) => {
                const { bank: _old, ...level } = piece
                onPiece(bank > 0 ? { ...level, bank } : level)
              }}
              testId="kart-editor-bank"
            />
          </>
        )}
        <NumberField
          label={t('kart.editor.width')}
          value={piece.width}
          min={LIMITS.minWidth}
          max={LIMITS.maxWidth}
          onValue={(width) => edit({ width })}
          testId="kart-editor-width"
        />
        {piece.kind !== 'jump' && piece.kind !== 'boom' && piece.kind !== 'slider' && (
          <>
            <Inline>
              <span>{t('kart.editor.pad')}</span>
              <select
                value={piece.pad}
                onChange={(event) => edit({ pad: event.target.value as PadPlace })}
                data-testid="kart-editor-pad"
              >
                {PAD_PLACES.map((place) => (
                  <option key={place} value={place}>
                    {t(`kart.editor.pad.${place}`)}
                  </option>
                ))}
              </select>
            </Inline>
            <Inline>
              <input
                type="checkbox"
                checked={piece.boxes}
                onChange={(event) => edit({ boxes: event.target.checked })}
                data-testid="kart-editor-boxes"
              />
              <span>{t('kart.editor.boxes')}</span>
            </Inline>
          </>
        )}
      </Form>
      {/* 2026-11-20: a bypass from this piece, a road of its own beside the road */}
      <Form data-testid="kart-editor-bypass-form">
        <SubTitle>{t('kart.editor.bypass.title')}</SubTitle>
        {!bypass ? (
          <>
            <Hint>{t('kart.editor.bypass.help')}</Hint>
            <Button
              $size="sm"
              $variant="secondary"
              onClick={() =>
                onBypasses([
                  ...bypasses,
                  { from: at, to: Math.min(at + 1, spec.pieces.length - 2), side: -1, offset: 50, width: 16 },
                ])
              }
              disabled={at >= spec.pieces.length - 1 || bypasses.length >= LIMITS.maxBypasses}
              data-testid="kart-editor-bypass-add"
            >
              {t('kart.editor.bypass.add')}
            </Button>
          </>
        ) : (
          <>
            <NumberField
              label={t('kart.editor.bypass.to')}
              value={bypass.to + 1}
              min={at + 1}
              max={spec.pieces.length - 1}
              onValue={(to) => editBypass({ to: Math.round(to) - 1 })}
              testId="kart-editor-bypass-to"
            />
            <Inline>
              <span>{t('kart.editor.bypass.side')}</span>
              <select
                value={bypass.side}
                onChange={(event) => editBypass({ side: event.target.value === '1' ? 1 : -1 })}
                data-testid="kart-editor-bypass-side"
              >
                <option value="-1">{t('kart.editor.bypass.left')}</option>
                <option value="1">{t('kart.editor.bypass.right')}</option>
              </select>
            </Inline>
            <NumberField
              label={t('kart.editor.bypass.offset')}
              value={bypass.offset}
              min={LIMITS.minBypassOffset}
              max={LIMITS.maxBypassOffset}
              onValue={(offset) => editBypass({ offset })}
              testId="kart-editor-bypass-offset"
            />
            <NumberField
              label={t('kart.editor.bypass.width')}
              value={bypass.width}
              min={LIMITS.minBypassWidth}
              max={LIMITS.maxBypassWidth}
              onValue={(width) => editBypass({ width })}
              testId="kart-editor-bypass-width"
            />
            <Inline>
              <span>{t('kart.editor.bypass.feature')}</span>
              <select
                value={bypass.feature ?? 'none'}
                onChange={(event) => {
                  const value = event.target.value
                  const feature = BYPASS_FEATURES.find((one) => one === value)
                  onBypasses(
                    bypasses.map((one, index) => {
                      if (index !== bypassAt) return one
                      const { feature: _old, ...plain } = one
                      return feature ? { ...plain, feature } : plain
                    }),
                  )
                }}
                data-testid="kart-editor-bypass-feature"
              >
                <option value="none">{t('kart.editor.bypass.feature.none')}</option>
                {BYPASS_FEATURES.map((feature) => (
                  <option key={feature} value={feature}>
                    {t(`kart.editor.bypass.feature.${feature}`)}
                  </option>
                ))}
              </select>
            </Inline>
            <Button
              $size="sm"
              $variant="danger"
              onClick={() => onBypasses(bypasses.filter((_, index) => index !== bypassAt))}
              data-testid="kart-editor-bypass-remove"
            >
              {t('kart.editor.bypass.remove')}
            </Button>
          </>
        )}
      </Form>
    </>
  )
}

/** A number typed in and taken on Enter or leaving the box: kept in range, to a tenth */
function NumberField({
  label,
  value,
  min,
  max,
  onValue,
  testId,
}: {
  label: string
  value: number
  min: number
  max: number
  onValue(value: number): void
  testId: string
}) {
  const [draft, setDraft] = useState<{ text: string; base: number } | null>(null)
  const typing = draft !== null && draft.base === value
  const commit = () => {
    setDraft(null)
    if (!typing) return
    const number = Number(draft.text)
    if (draft.text.trim() === '' || !Number.isFinite(number)) return
    const kept = tenth(Math.min(max, Math.max(min, number)))
    if (kept !== value) onValue(kept)
  }
  return (
    <Inline>
      <span>{label}</span>
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={1}
        value={typing ? draft.text : String(value)}
        onChange={(event) => setDraft({ text: event.target.value, base: value })}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
        data-testid={testId}
      />
    </Inline>
  )
}

const Form = styled.div`
  display: grid;
  gap: ${space.sm}px;
  margin-top: ${space.sm}px;
`

const SubTitle = styled.h3`
  margin: ${space.sm}px 0 0;
  color: ${color.accent};
  font-size: ${fontSize.md}px;
`

const Hint = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

export const Inline = styled.label`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${space.xs}px ${space.sm}px;
  font-size: ${fontSize.sm}px;
  font-weight: 600;

  & > input:not([type='checkbox']),
  & > select {
    min-height: 40px;
    min-width: 0;
    max-width: 14em;
    padding: 0 ${space.xs}px;
    color: ${color.text};
    background: ${color.sunken};
    border: 1px solid ${color.border};
    font: inherit;
  }

  & > input[type='checkbox'] {
    order: -1;
  }

  & > input[type='checkbox'] + span {
    flex: 1;
  }

  & > input[type='number'] {
    width: 6.5em;
  }
`
