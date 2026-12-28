// The full board's brush face: the same LXGW WenKai TC (SIL OFL 1.1) from Google Fonts as the simple
// board (boardFont.ts, docs/ASSETS.md), asked for only the characters the full board draws: the names
// of both boards' cells, the plaques, seals, grades and the six results. A request of its own, as the
// simple board's does not have these characters.
// 2026-12-23 (docs/BOARD-PERF.md §32): the characters written out here, sorted, rather than worked out
// from the board's data, so that the font is asked for with the screen (and from the waiting room),
// not once the board's data and the Chinese table have arrived. tests/games/promotion/fullScreen.test.ts
// works them out from the data and checks that they are these, so the address stays the one it was
import { brushFace } from '../brushFace.ts'

/** Every character the full board draws in the brush face, sorted, so that the URL never changes */
export const FULL_BOARD_CHARACTERS =
  // i18n-ignore-next-line: the font's subset, not words shown
  ' +.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz·×−一丁七三上丞中主九予事二五京人仁仕伯佐使侍侯保修倉傅備催僕儀允元光入內八公六兵典冠出分刑判副功助務千協南博印卿參召史司各吉同名吏告和品員善四國坐城場士外大天太委子學守宗官宮宿察寺封將尉導少尚居州巡工左布帖師常府庶廳廷弁式從御德戍戶房才把披拔指按挑捐授掌探提揮撫撰擊政敘教散整文方旗曠書會未林柔校業榜榮機檢欽正武歲歷歸殿河治注流淵游漕營爵狀班理生甲男略白監目眼督知祭祿禦禮科秩章童筆等管簿糧納級給統經綠編縣總績署翎習翰考職臚臣臬致舉舍良花英華蔭藍藩處行衛解計討訓評試詹課諭謄講議讀貢賀贊贓走起身軍辦通進運道郎部都鄉酒醫銜錄鑾長閣防院雲革領額館馬騎驍驛體鳴鴻鹽麾'

/** Asks for the font once per page; the board draws in the fallback until it is there */
export const loadFullBoardFont = (): void => brushFace('promotion-full-board-font', FULL_BOARD_CHARACTERS)
