// A nickname's length and how a name is normalised (E1), out of shared/protocol.ts (2026-12-23,
// docs/BOARD-PERF.md §24): the lobby needs these (the nickname form, the account's name) and nothing
// else of the protocol, whose parsers and constants then load with the room, not with the lobby.
// shared/protocol.ts exports them as before

/** A nickname's length in characters (code points), after normalizeName (E1) */
export const MAX_NAME_CHARS = 16

// Control characters and the bidirectional overrides that could make a name render as someone
// else's (U+202A–202E, U+2066–2069)
const UNSAFE_NAME_CHARS = /[\p{Cc}‪-‮⁦-⁩]/gu

// Characters that show as nothing (e12-t06), so that a name is not blank and two that look the same
// are not told apart by one: soft hyphen, zero-width space and non-joiner, direction marks, word
// joiner and invisible operators, the Hangul and Braille blanks, the byte order mark, tag
// characters. The zero-width joiner is kept where it builds an emoji, see LONE_JOINER
const INVISIBLE_NAME_CHARS =
  /\u034F|[\u00AD\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B\u200C\u200E\u200F\u2060-\u2064\u206A-\u206F\u2800\u3164\uFEFF\uFFA0\u{E0000}-\u{E007F}]/gu
// A zero-width joiner that is not between two parts of an emoji
const LONE_JOINER =
  /(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\uFE0F])\u200D|\u200D(?!\p{Extended_Pictographic})/gu

/**
 * A nickname as the room stores it: unsafe and invisible characters removed, runs of whitespace
 * (the full-width space too) collapsed to one space, trimmed; null when nothing is left or it is
 * too long. The browser uses it before sending, the server again on receipt. What the name may
 * not say is shared/nickname.ts
 */
export function normalizeName(raw: unknown): string | null {
  return normalizeText(raw, MAX_NAME_CHARS)
}

/**
 * `normalizeName` up to `maxChars`: also a room's name (2026-11-23, shared/roomName.ts, which stays
 * out of the first load)
 */
export function normalizeText(raw: unknown, maxChars: number): string | null {
  if (typeof raw !== 'string') return null
  // NFC last: removing a character can bring together two that compose
  const name = raw
    .replace(UNSAFE_NAME_CHARS, '')
    .replace(INVISIBLE_NAME_CHARS, '')
    .replace(LONE_JOINER, '')
    .replace(/\s+/g, ' ')
    .trim()
    .normalize('NFC')
  // Only zero-width characters would look like nobody at all in the seat list
  if (name.replace(/[\p{Cf}\s]/gu, '') === '' || [...name].length > maxChars) return null
  return name
}

