// 2026-12-23: the room's chat, beside the room's parts (GameLayout's `RoomParts`) rather than in them.
// In them, every message made the parts anew and the game's whole screen drew again (its Screen,
// GameLayout, RoomInPlay) for a line in a panel; here only what reads it draws: the chat panel and
// the phone dock's unread count. RoomPage provides it; with no provider (a replay, a screen's tests)
// the chat is empty and locked
import { createContext, useContext } from 'react'
import { ChatDraft } from '../lib/chatState.ts'
import type { ChatPanelProps } from './ChatPanel.tsx'

export type RoomChat = Pick<ChatPanelProps, 'messages' | 'locked' | 'onSend' | 'draftStore'>

const LOCKED: RoomChat = {
  messages: [],
  locked: true,
  onSend: async () => 'chat_locked',
  draftStore: new ChatDraft(),
}

export const RoomChatContext = createContext<RoomChat>(LOCKED)

export const useRoomChat = (): RoomChat => useContext(RoomChatContext)
