// The race room's own words in Traditional Chinese, key for key the English (i18n.room.en.ts).
import type { messages as en } from './i18n.room.en.ts'

export const messages: Record<keyof typeof en, string> = {
  'games.kart.error.phase': '現在不行：比賽已經過了這一步。',
  'games.kart.error.badAction': '賽車手不能這樣做。',
  'games.kart.result.won': '比賽結束',
  'games.kart.note.time': '完賽 {time}',
  'games.kart.note.out': '未完賽（{laps} 圈）',
  'games.kart.race.loading': '賽道載入中…',
  'games.kart.result.garage': '換車或換角色',
  'games.kart.result.garageClose': '選好了',
  'games.kart.watch.spectating': '比賽進行中。可以即時觀戰，或在這裡看名次。',
  'games.kart.watch.live': '即時觀戰',
  'games.kart.replay.watch': '看重播',
  'games.kart.highlights.watch': '看精華',
  'games.kart.result.redWon': '夕照隊獲勝，{red} 比 {blue}',
  'games.kart.result.blueWon': '河口隊獲勝，{blue} 比 {red}',
  'games.kart.result.teamDraw': '沒有人完賽：兩隊都不算贏',
  'games.kart.note.redTime': '夕照隊 · 完賽 {time}',
  'games.kart.note.blueTime': '河口隊 · 完賽 {time}',
  'games.kart.note.redOut': '夕照隊 · 未完賽（{laps} 圈）',
  'games.kart.note.blueOut': '河口隊 · 未完賽（{laps} 圈）',
}
