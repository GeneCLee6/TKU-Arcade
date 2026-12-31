// 2026-12-31 ([prototype], owner's sample A in the site's own look): what the kart's screens in the
// main menu's style say beyond their own strings: the rows' arrows, the panels' and the results'
// words. Registered by the rows' module (src/kart/menu/SettingRows.tsx), which every such screen
// loads, not merged into KART_MESSAGES: the kart room's first screen does not carry them.
// `npm run check-i18n` checks them. `en` is the source.
const en = {
  'kart.pages.prev': 'Previous: {label}',
  'kart.pages.next': 'Next: {label}',
  'kart.pages.on': 'On',
  'kart.pages.off': 'Off',
  'kart.pages.again': 'Race again',
  'kart.pages.menu': 'Main menu',
  'kart.pages.place': 'Place',
  'kart.pages.racer': 'Racer',
  'kart.pages.time': 'Time',
  'kart.pages.rooms': 'Rooms',
  'kart.pages.join': 'Join',
  'kart.pages.watch': 'Watch',
  'kart.pages.full': 'Full',
  'kart.pages.manage': 'Manage {name}',
  'kart.pages.game': 'Game',
  'kart.pages.lapTimes': 'Lap times',
  'kart.pages.lap': 'Lap {lap}',
} as const

export type KartPagesKey = keyof typeof en

const zhTW: Record<KartPagesKey, string> = {
  'kart.pages.prev': '上一個{label}',
  'kart.pages.next': '下一個{label}',
  'kart.pages.on': '開',
  'kart.pages.off': '關',
  'kart.pages.again': '再跑一次',
  'kart.pages.menu': '主選單',
  'kart.pages.place': '名次',
  'kart.pages.racer': '車手',
  'kart.pages.time': '時間',
  'kart.pages.rooms': '房間',
  'kart.pages.join': '加入',
  'kart.pages.watch': '觀戰',
  'kart.pages.full': '已滿',
  'kart.pages.manage': '管理 {name}',
  'kart.pages.game': '遊戲',
  'kart.pages.lapTimes': '每圈時間',
  'kart.pages.lap': '第 {lap} 圈',
}

export const KART_PAGES_MESSAGES = { en, 'zh-TW': zhTW }
