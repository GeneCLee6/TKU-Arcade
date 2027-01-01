// e10-t07, 2026-11-23: the track's pieces in order from the start line. A press selects one; Ctrl
// (⌘) adds or drops one, Shift picks a run, the box beside each does the same by touch; a drag moves
// a piece to another place (Alt with the arrows does it from the keyboard, EditorPage.tsx). Each row
// says what the piece is, its tags, and whether a problem is on it.
import { useState, type DragEvent, type MouseEvent } from 'react'
import styled from 'styled-components'
import type { Piece } from '../../../shared/kart/editor/spec.ts'
import { monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import type { EditorT } from './editorTypes.ts'

export interface PieceListProps {
  readonly t: EditorT
  readonly pieces: readonly Piece[]
  /** The piece the inspector shows */
  readonly at: number
  readonly chosen: ReadonlySet<number>
  readonly faulty: ReadonlySet<number>
  readonly marked: ReadonlySet<number>
  readonly describe: (piece: Piece) => string
  onPress(index: number, how: 'one' | 'toggle' | 'range'): void
  onMove(from: number, to: number): void
}

export function PieceList({
  t,
  pieces,
  at,
  chosen,
  faulty,
  marked,
  describe,
  onPress,
  onMove,
}: PieceListProps) {
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const press = (index: number, event: MouseEvent) =>
    onPress(index, event.shiftKey ? 'range' : event.ctrlKey || event.metaKey ? 'toggle' : 'one')
  const drop = (index: number, event: DragEvent) => {
    event.preventDefault()
    if (dragging !== null && dragging !== index) onMove(dragging, index)
    setDragging(null)
    setOver(null)
  }
  return (
    <List data-testid="kart-editor-pieces">
      {pieces.map((piece, index) => (
        <Item
          key={index}
          draggable
          $over={over === index && dragging !== null && dragging !== index}
          $dragging={dragging === index}
          onDragStart={(event) => {
            setDragging(index)
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('text/plain', String(index))
          }}
          onDragOver={(event) => {
            if (dragging === null) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            setOver(index)
          }}
          onDragLeave={() => setOver((was) => (was === index ? null : was))}
          onDrop={(event) => drop(index, event)}
          onDragEnd={() => {
            setDragging(null)
            setOver(null)
          }}
          data-testid="kart-editor-piece-row"
        >
          <Handle aria-hidden="true" title={t('kart.editor.dragPiece', { n: index + 1 })}>
            ⋮⋮
          </Handle>
          <input
            type="checkbox"
            checked={chosen.has(index)}
            onChange={() => onPress(index, 'toggle')}
            aria-label={t('kart.editor.selectPiece', { n: index + 1 })}
            data-testid="kart-editor-piece-check"
          />
          <PieceButton
            type="button"
            aria-pressed={index === at}
            $chosen={chosen.has(index)}
            $faulty={faulty.has(index)}
            onClick={(event) => press(index, event)}
          >
            <Number>{index + 1}</Number>
            <span>{describe(piece)}</span>
            {piece.pad !== 'none' && <Tag>{t('kart.editor.tag.pad')}</Tag>}
            {piece.boxes && <Tag>{t('kart.editor.tag.boxes')}</Tag>}
            {faulty.has(index) && <Tag $tone="danger">{t('kart.editor.tag.problem')}</Tag>}
            {marked.has(index) && <Tag $tone="warning">{t('kart.editor.bot.run')}</Tag>}
          </PieceButton>
        </Item>
      ))}
    </List>
  )
}

const List = styled.ol`
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
`

const Item = styled.li<{ $over: boolean; $dragging: boolean }>`
  display: flex;
  align-items: stretch;
  gap: ${space.xs}px;
  opacity: ${({ $dragging }) => ($dragging ? 0.5 : 1)};
  box-shadow: ${({ $over }) => ($over ? `0 -3px 0 ${color.accent}` : 'none')};

  & > input {
    flex: none;
    margin: 0;
    align-self: center;
  }
`

const Handle = styled.span`
  display: grid;
  place-items: center;
  width: 14px;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
  cursor: grab;
  user-select: none;
`

const PieceButton = styled.button<{ $faulty: boolean; $chosen: boolean }>`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px ${space.xs}px;
  flex: 1;
  min-width: 0;
  min-height: 32px;
  padding: ${space.xs}px ${space.sm}px;
  text-align: left;
  color: ${color.text};
  background: ${({ $chosen }) => ($chosen ? color.raised : color.sunken)};
  border: 1px solid ${({ $faulty }) => ($faulty ? color.danger : color.line)};
  font: inherit;
  font-size: ${fontSize.sm}px;
  cursor: pointer;

  /* 2026-12-31 ([prototype]): the main menu's magenta frame on the one picked */
  &[aria-pressed='true'] {
    border-color: ${color.magenta};
    box-shadow: inset 0 0 0 2px ${color.magenta};
  }

  &:focus-visible {
    outline: 3px solid ${color.magenta};
    outline-offset: 2px;
  }
`

const Number = styled.span`
  ${monoType}
  min-width: 2ch;
  color: ${color.muted};
`

const Tag = styled.span<{ $tone?: 'danger' | 'warning' }>`
  padding: 0 ${space.xs}px;
  background: ${({ $tone }) =>
    $tone === 'danger' ? color.danger : $tone === 'warning' ? color.warning : color.surface};
  color: ${({ $tone }) => ($tone ? color.onAccent : color.muted)};
  font-size: ${fontSize.sm}px;
`
