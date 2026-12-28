// The race screen's strings, registered once by whichever of this game's components loads first, so
// that they stay out of everyone's first load (shared/games/kart/i18n.screen.ts). Not the room's
// screen (KartScreen.tsx) since 2026-12-23: it waits for its own few only (roomStrings.ts).
import { kartRoomMessages } from '../../../shared/games/kart/i18n.room.ts'
import { kartScreenMessages } from '../../../shared/games/kart/i18n.screen.ts'
import { kartTeamMessages } from '../../../shared/games/kart/i18n.team.ts'
import { kartWatchMessages } from '../../../shared/games/kart/i18n.watch.ts'
import { registerMessages } from '../../i18n/t.ts'

registerMessages(kartScreenMessages)
// 2026-12-23 (docs/BOARD-PERF.md §33): the room's own few, which its screen loads in one language
// (roomStrings.ts), here in both with the rest for the race, the watching and the replays
registerMessages(kartRoomMessages)
registerMessages(kartWatchMessages)
registerMessages(kartTeamMessages)
