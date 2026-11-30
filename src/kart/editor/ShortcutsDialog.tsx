// 2026-11-23: the editor's keyboard shortcuts, one table (EditorPage.tsx handles them). Opened with
// its button or "?".
import styled from 'styled-components'
import type { KartMessageKey } from '../../../shared/kart/i18n.ts'
import { monoType } from '../../styles/esports.ts'
import { color, fontSize, space } from '../../styles/tokens.ts'
import { EditorSheet } from './EditorSheet.tsx'
import type { EditorT } from './editorTypes.ts'

/** [the keys, what they do] */
export const SHORTCUTS: readonly (readonly [KartMessageKey, KartMessageKey])[] = [
  ['kart.editor.key.undo', 'kart.editor.undo'],
  ['kart.editor.key.redo', 'kart.editor.redo'],
  ['kart.editor.key.copy', 'kart.editor.copyPieces'],
  ['kart.editor.key.cut', 'kart.editor.cutPieces'],
  ['kart.editor.key.paste', 'kart.editor.pastePieces'],
  ['kart.editor.key.duplicate', 'kart.editor.duplicate'],
  ['kart.editor.key.delete', 'kart.editor.remove'],
  ['kart.editor.key.selectAll', 'kart.editor.selectAll'],
  ['kart.editor.key.select', 'kart.editor.keys.select'],
  ['kart.editor.key.extend', 'kart.editor.keys.extend'],
  ['kart.editor.key.toggle', 'kart.editor.keys.toggle'],
  ['kart.editor.key.move', 'kart.editor.keys.move'],
  ['kart.editor.key.save', 'kart.editor.save'],
  ['kart.editor.key.testRun', 'kart.editor.testRun'],
  ['kart.editor.key.panel', 'kart.editor.keys.panel'],
  ['kart.editor.key.keys', 'kart.editor.shortcuts'],
]

export function ShortcutsDialog({ t, onClose }: { t: EditorT; onClose: () => void }) {
  return (
    <EditorSheet
      title={t('kart.editor.keys.title')}
      closeLabel={t('kart.editor.closePanel')}
      onClose={onClose}
      testId="kart-editor-keys-panel"
    >
      <Note>{t('kart.editor.keys.note')}</Note>
      <Table>
        <tbody>
          {SHORTCUTS.map(([keys, what]) => (
            <tr key={keys}>
              <th scope="row">
                <kbd>{t(keys)}</kbd>
              </th>
              <td>{t(what)}</td>
            </tr>
          ))}
        </tbody>
      </Table>
    </EditorSheet>
  )
}

const Note = styled.p`
  margin: 0;
  color: ${color.muted};
  font-size: ${fontSize.sm}px;
`

const Table = styled.table`
  border-collapse: collapse;
  font-size: ${fontSize.sm}px;

  th,
  td {
    padding: ${space.xs}px ${space.sm}px;
    border-bottom: 1px solid ${color.line};
    text-align: left;
    vertical-align: top;
  }

  th {
    white-space: nowrap;
    font-weight: 400;
  }

  kbd {
    ${monoType}
    padding: 0 ${space.xs}px;
    color: ${color.text};
    background: ${color.sunken};
    border: 1px solid ${color.line};
  }
`
