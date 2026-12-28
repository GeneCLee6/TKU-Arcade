// Both languages of the race room's own words (i18n.room.en.ts), for check-i18n, `npm run play`, the
// tests and the kart's own chunks (src/games/kart/messages.ts). The room's screen loads one language
// at a time instead (src/games/kart/roomStrings.ts).
import { messages as en } from './i18n.room.en.ts'
import { messages as zhTW } from './i18n.room.zh-TW.ts'

export const kartRoomMessages = { en, 'zh-TW': zhTW } as {
  en: Record<string, string>
  'zh-TW': Record<string, string>
}
