// 2026-12-23 (docs/BOARD-PERF.md §33): the race room's screen's own words (shared/games/kart/
// i18n.room.*.ts), in the page's language only (src/i18n/t.ts): screens.ts starts this alongside the
// screen's chunk, so the screen shows with them and no later. The race's, the watching's and the
// replays' words come with their own chunks (messages.ts), out of the room's first screen
import { registerLanguageParts } from '../../i18n/t.ts'

export const loadKartRoomStrings = (): Promise<void> =>
  registerLanguageParts('kart-room', {
    en: () => import('../../../shared/games/kart/i18n.room.en.ts').then((module) => module.messages),
    'zh-TW': () => import('../../../shared/games/kart/i18n.room.zh-TW.ts').then((module) => module.messages),
  })
