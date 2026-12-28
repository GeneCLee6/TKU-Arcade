// The board's brush face (docs/ASSETS.md): LXGW WenKai TC (SIL OFL 1.1) from Google Fonts, asked for
// only the characters the board draws. Google then sends one small font of those glyphs instead of a
// whole CJK face, and nothing is bundled, committed or kept on R2. Until it arrives, or if it never
// does, `font.kai` falls back to the system's own kai and then to a serif.
import { BOARD } from '../../../shared/games/promotion/board.ts'
import { promotionScreenMessages } from '../../../shared/games/promotion/i18n.screen.ts'
import { brushFace } from './brushFace.ts'

const LATIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 ·'

/** Every character the board draws in the brush face, sorted, so that the URL is always the same */
export const boardCharacters = (): string =>
  [
    ...new Set(
      LATIN +
        BOARD.map((cell) => cell.name['zh-TW']).join('') +
        // The four results among them, which the board writes in Chinese in both languages
        Object.values(promotionScreenMessages['zh-TW']).join(''),
    ),
  ]
    .sort()
    .join('')

/** Asks for the font once per page; the board draws in the fallback until it is there */
export const loadBoardFont = (): void => brushFace('promotion-board-font', boardCharacters())
