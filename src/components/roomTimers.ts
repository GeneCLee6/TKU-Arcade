// 2026-12-28 (docs/BOARD-PERF.md §39): the room's running countdowns, beside the room's parts
// (GameLayout's `RoomParts`) rather than in them, as the chat is (roomChat.ts). The room sends a
// countdown in a message of its own right after the move that started it: in the parts, that message
// made them anew and the game's whole screen drew a second time for the same move. Here only what
// shows a countdown draws again: the countdowns over the game (GameLayout), the members' panel's
// countdown and turn ring (RoomInPlay), the full promotion board's decision clock. RoomPage provides
// it; with no provider (a replay, a screen's tests) there are none
import { createContext, useContext } from 'react'
import type { RoomTimer } from '../lib/roomConnection.ts'

const NONE: readonly RoomTimer[] = []

export const RoomTimersContext = createContext<readonly RoomTimer[]>(NONE)

export const useRoomTimers = (): readonly RoomTimer[] => useContext(RoomTimersContext)
