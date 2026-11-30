// 2026-11-23: whether this browser has been welcomed to the editor (the templates and the tour
// offered the first time it opens, Tour.tsx and TemplatesDialog.tsx)
import { readStored, writeStored } from '../../lib/storage.ts'

const SEEN_KEY = 'tku-arcade.kart.editor.welcomed'

export const welcomed = (): boolean => readStored(SEEN_KEY) === '1'

export const markWelcomed = (): void => {
  writeStored(SEEN_KEY, '1')
}
