// How a member's name shows (2026-11-17): a person's as they typed it; a computer member's
// (shared/protocol.ts 14.) through its game's strings, `games.<id>.bot.name.<name>` and the tag that
// marks it as the computer, `games.<id>.bot.tag`, so it reads in the page's language. Until the
// game's strings have loaded, its name id. The table games' computer players (2026-11-20) have no
// strings of their own game: theirs are the room's, `room.bot.*`, which `botKey` falls back to.
import type { RoomMember, RoomView } from '../../shared/protocol.ts'
import { getLanguage, hasMessage, t, type Language, type TextKey } from '../i18n/t.ts'

/** The game's own key for a computer member's string if it has one, else the room's */
export function botKey(gameId: string, rest: string): TextKey {
  const own = `games.${gameId}.bot.${rest}` as const
  // `room.bot.*` are room strings (room.en.ts); the rest of the key is data, checked by hasMessage
  return hasMessage(own) ? own : (`room.bot.${rest}` as TextKey)
}

export function memberName(member: Pick<RoomMember, 'name' | 'bot'>, gameId: string): string {
  const bot = member.bot
  if (!bot) return member.name
  // The game's own strings, else the room's when the name is one of the room's, else the bare id
  for (const prefix of [`games.${gameId}.bot`, 'room.bot']) {
    const nameKey = `${prefix}.name.${bot.name}` as TextKey
    if (!hasMessage(nameKey)) continue
    const tagKey = `${prefix}.tag` as TextKey
    const name = t(nameKey)
    return hasMessage(tagKey) ? t(tagKey, { name }) : name
  }
  return member.name
}

/**
 * 2026-12-28 (docs/BOARD-PERF.md §40): the named members kept by the room's members they came from. A
 * patch leaves the members as they were unless it touched them (shared/patch.ts), so a move of the
 * game, or a countdown, finds the same named members here rather than new ones: whatever is drawn
 * from them can tell that nothing changed. The names are checked again (a language changed, the
 * game's strings came in) and the members named anew when one differs
 */
const named = new WeakMap<RoomView['members'], { language: Language; members: RoomView['members'] }>()

/**
 * The room as a game's screen gets it: computer members named as people read them, since the
 * screens show `member.name` as it is. People's names are left as they are. 2026-12-29
 * (docs/BOARD-PERF.md §44): in `language`, the page's (the room page passes the one it renders in,
 * so that a switch names them anew at once)
 */
export function withBotNames(view: RoomView, language: Language = getLanguage()): RoomView {
  const members = Object.values(view.members)
  if (!members.some((member) => member.bot)) return view
  const gameId = view.room.gameId
  const kept = named.get(view.members)
  if (
    kept &&
    kept.language === language &&
    members.every((member) => !member.bot || kept.members[member.id]?.name === memberName(member, gameId))
  ) {
    return { ...view, members: kept.members }
  }
  const fresh: RoomView['members'] = {}
  for (const member of members) {
    fresh[member.id] = member.bot ? { ...member, name: memberName(member, gameId) } : member
  }
  named.set(view.members, { language, members: fresh })
  return { ...view, members: fresh }
}
