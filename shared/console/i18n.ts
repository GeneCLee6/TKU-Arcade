// 2026-12-30 [prototype]: the console lobby's own words (src/pages/ConsoleHome.tsx), registered by its
// lazy chunk, so the lobby's first load never carries them. Checked for parity by scripts/check-i18n.mjs
export const CONSOLE_MESSAGES = {
  en: {
    'console.choose': 'Choose a game',
    'console.more': 'Its buttons',
    'console.back': 'Back to the games',
    'console.listed': 'Public room',
    'console.listed.on': 'Listed',
    'console.listed.off': 'Not listed',
    'console.listed.onHint': 'Public: the new room shows on this page, anyone can join',
    'console.listed.offHint': 'Not listed: only people with the link can come in',
    'console.players.range': '{min} to {max} players',
  },
  'zh-TW': {
    'console.choose': '選遊戲',
    'console.more': '選動作',
    'console.back': '回到遊戲列表',
    'console.listed': '公開房間',
    'console.listed.on': '公開',
    'console.listed.off': '不公開',
    'console.listed.onHint': '公開：新房間會列在首頁，誰都能加入',
    'console.listed.offHint': '不公開：只有拿到連結的人能進來',
    'console.players.range': '{min} 到 {max} 人',
  },
} as const
