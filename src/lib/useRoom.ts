import { useCallback, useEffect, useRef, useState } from 'react'
import { REACTION_FLOAT_MS, type FloatingReaction } from './reactions.ts'
import { normalizeChatText, type ChatMessage } from '../../shared/chat.ts'
import type { OptionValues } from '../../shared/games/types.ts'
import type { JsonValue } from '../../shared/patch.ts'
import type { ClientMessage, CoverMessage, ErrorMessage, RoomView } from '../../shared/protocol.ts'
import type { ProfileSummary } from '../../shared/social.ts'
import { useToast } from '../components/useToast.ts'
import { hasMessage, t, type TextKey } from '../i18n/t.ts'
import { ChatSends, mergeChat, type ChatSendResult } from './chatState.ts'
import { connectRoom, type RoomConnection, type RoomEnd, type RoomTimer } from './roomConnection.ts'

export type RoomSession =
  | { phase: 'joining' }
  /** `reconnecting`: the connection dropped; `view` is the last one seen, nothing can be sent */
  | { phase: 'joined'; you: string; view: RoomView; reconnecting: boolean }
  /** The room has a password (e1-t16) and this browser has none, or the wrong one */
  | { phase: 'password'; wrong: boolean; held?: boolean }
  | { phase: 'ended'; end: RoomEnd }

export type RoomHandle = {
  session: RoomSession
  /** The countdowns running now; none once the connection has ended */
  timers: readonly RoomTimer[]
  /** The room's messages, oldest first; kept through a reconnect until a `reset` replaces them */
  chat: readonly ChatMessage[]
  retry(): void
  sit(seat: number | null): void
  setReady(ready: boolean): void
  start(): void
  act(action: JsonValue): void
  /**
   * 2026-12-23: how many times taps made while reconnecting were given up (roomConnection's
   * `onUnsent`): a screen holding a button for the room's answer lets go when this moves
   */
  unsent: number
  kick(memberId: string): void
  transfer(memberId: string): void
  dissolve(): void
  rematch(): void
  reopen(): void
  /** The host deals with a seat in `view.coverable` */
  cover(seat: number, how: CoverMessage['how']): void
  setGame(gameId: string, options?: OptionValues): void
  /** Only the fields that change (shared/protocol.ts 16.) */
  setOptions(options: OptionValues): void
  /** 2026-11-22: the host lists the room in the lobby or takes it off (shared/protocol.ts 19.) */
  setPublic(value: boolean): void
  /** 2026-11-22: going back to the lobby on purpose; the seat and the host go at once (17.) */
  leave(): void
  /** e1-t16: the host's; null takes the password away */
  setPassword(password: string | null): void
  /** e10-t05: a cosmetic choice for the others to see (RoomMember.look); null takes it away */
  setLook(look: string | null): void
  /** 2026-11-17: the host adds a computer member (shared/protocol.ts 14.) */
  addBot(level: string, look?: string): void
  /** 2026-11-18: a side in a game with teams (shared/protocol.ts 15.); `member` from the host */
  setTeam(team: 0 | 1 | null, member?: string): void
  /**
   * The host's browser acting for a computer seat; quiet when offline (the race loop asks often).
   * False when it could not go out
   */
  actFor(seat: number, action: JsonValue): boolean
  /** Settles when the room has answered or won't: anything but `sent` means it did not arrive */
  sendChat(text: string): Promise<ChatSendResult>
  /** e7-t11: the reactions floating now, oldest first */
  reactions: readonly FloatingReaction[]
  react(reaction: number): void
  /** 2026-11-23 (shared/social.ts): this person's card for the room, or null to hide it; quiet */
  sendProfile(profile: ProfileSummary | null): void
  /** A real-time game's channel (e2-t11): frames and clock pings, outside React */
  realtime: RoomRealtime
  /** 2026-11-22: while reconnecting, try now instead of waiting (the banner's button) */
  reconnectNow(): void
}

/**
 * A real-time game's channel (e2-t11): binary frames both ways, the race loop's own, outside React.
 * What comes in is a relayed frame (the sender's seat first), several merged (RELAY_BATCH first,
 * 2026-12-04: read with `eachRelayed`) or a clock answer (CLOCK_FRAME first)
 */
export type RoomRealtime = {
  /** False when it could not go out (reconnecting) */
  send(data: Uint8Array): boolean
  /** Returns the way to stop listening */
  listen(listener: (data: Uint8Array) => void): () => void
  /**
   * 2026-11-22: called when the socket is back after a drop, or the page after being hidden: a
   * clock synced against the room's starts over (the device may have slept, and this browser's
   * `performance.now()` with it). Returns the way to stop
   */
  onResume?(listener: () => void): () => void
}

/** More than this many on screen and the oldest go first */
const MAX_FLOATING = 12

function errorText(error: ErrorMessage): string {
  if (error.code === 'game_error') return t(error.error.gameError as TextKey, error.error.params)
  const key = `room.error.${error.code}`
  // A newer server can send a code this page does not know
  return t(hasMessage(key) ? (key as TextKey) : 'room.error.generic')
}

/** One person's connection to a room. Rules stay on the server: this only shows `view` and asks */
export function useRoom(roomId: string, name: string): RoomHandle {
  const toast = useToast()
  const [session, setSession] = useState<RoomSession>({ phase: 'joining' })
  const [timers, setTimers] = useState<readonly RoomTimer[]>([])
  const [unsent, setUnsent] = useState(0)
  const [attempt, setAttempt] = useState(0)
  const connection = useRef<RoomConnection | null>(null)
  const [chat, setChat] = useState<readonly ChatMessage[]>([])
  const [reactions, setReactions] = useState<readonly FloatingReaction[]>([])
  const reactionId = useRef(0)
  const chatSends = useRef(new ChatSends())
  const you = useRef<string | null>(null)
  // One channel for the life of the page: the race loop holds on to it across reconnects
  const listeners = useRef(new Set<(data: Uint8Array) => void>())
  const resumers = useRef(new Set<() => void>())
  const [realtime] = useState<RoomRealtime>(() => ({
    send: (data) => connection.current?.sendQuiet(data) ?? false,
    listen: (listener) => {
      listeners.current.add(listener)
      return () => listeners.current.delete(listener)
    },
    onResume: (listener) => {
      resumers.current.add(listener)
      return () => resumers.current.delete(listener)
    },
  }))

  useEffect(() => {
    if (session.phase === 'joined') you.current = session.you
  }, [session])

  // Another room's messages are not this one's. Not on a reconnect: those wait for the `reset`
  useEffect(() => {
    const sends = chatSends.current
    return () => {
      sends.reset()
      setChat([])
    }
  }, [roomId])

  useEffect(() => {
    const opened = connectRoom(roomId, name, {
      onView: (you, view) => setSession({ phase: 'joined', you, view, reconnecting: false }),
      // Sends still waiting stay so: one that got through shows up in the history the next socket
      // gets, and giving its text back now would have it sent twice. CHAT_ACK_TIMEOUT_MS ends the rest
      onReconnecting: () =>
        setSession((current) =>
          current.phase === 'joined' ? { ...current, reconnecting: true } : current,
        ),
      onUnanswered: () => toast(t('room.reconnecting.lostTap'), { tone: 'warning' }),
      // Waited for the new socket too long: the room has likely moved on
      onUnsent: () => {
        setUnsent((count) => count + 1)
        toast(t('room.reconnecting.notSent'), { tone: 'warning' })
      },
      onResumed: () => {
        for (const listener of resumers.current) listener()
      },
      onError: (error) => {
        // Not let in: ask for the password, and stop knocking until it is typed (`retry`)
        if (error.code === 'password_required' || error.code === 'wrong_password') {
          opened.leave()
          setSession({ phase: 'password', wrong: error.code === 'wrong_password' })
          return
        }
        // 2026-11-23: too many wrong passwords from this network (the room's PASSWORD_FAILS), before
        // ever getting in: the form says to wait instead of letting it knock again
        if (error.code === 'rate_limited' && you.current === null) {
          opened.leave()
          setSession({ phase: 'password', wrong: false, held: true })
          return
        }
        // A refused message is the composer's to explain, with its text back in the box
        if (!chatSends.current.refused(error.code)) toast(errorText(error), { tone: 'danger' })
      },
      onTimers: setTimers,
      onBinary: (data) => {
        for (const listener of listeners.current) listener(data)
      },
      onReaction: (member, reaction) => {
        const id = ++reactionId.current
        setReactions((current) => [...current, { id, member, reaction }].slice(-MAX_FLOATING))
        setTimeout(
          () => setReactions((current) => current.filter((one) => one.id !== id)),
          REACTION_FLOAT_MS,
        )
      },
      onChat: (messages, reset) => {
        setChat((current) => mergeChat(current, messages, reset))
        chatSends.current.heard(messages, you.current)
      },
      onEnd: (end) => {
        setSession({ phase: 'ended', end })
        setTimers([])
        chatSends.current.failAll()
      },
    })
    connection.current = opened
    return () => {
      opened.leave()
      // A sender can be called between this and the next effect
      if (connection.current === opened) connection.current = null
    }
  }, [roomId, name, attempt, toast])

  // Every button goes through here, so none of them can look as if it had worked while offline
  const send = useCallback(
    (message: ClientMessage) => {
      if (!connection.current?.send(message)) {
        toast(t('room.reconnecting.notSent'), { tone: 'warning' })
      }
    },
    [toast],
  )

  const reconnectNow = useCallback(() => connection.current?.reconnectNow(), [])
  const retry = useCallback(() => {
    setSession({ phase: 'joining' })
    setTimers([])
    setAttempt((count) => count + 1)
  }, [])
  const sit = useCallback((seat: number | null) => send({ t: 'sit', seat }), [send])
  const setReady = useCallback((ready: boolean) => send({ t: 'ready', ready }), [send])
  const start = useCallback(() => send({ t: 'start' }), [send])
  const act = useCallback((action: JsonValue) => send({ t: 'action', action }), [send])
  const kick = useCallback((member: string) => send({ t: 'kick', member }), [send])
  const transfer = useCallback((member: string) => send({ t: 'transfer', member }), [send])
  const dissolve = useCallback(() => send({ t: 'dissolve' }), [send])
  const rematch = useCallback(() => send({ t: 'rematch' }), [send])
  const reopen = useCallback(() => send({ t: 'reopen' }), [send])
  const cover = useCallback(
    (seat: number, how: CoverMessage['how']) => send({ t: 'cover', seat, how }),
    [send],
  )
  const setGame = useCallback(
    (gameId: string, options?: OptionValues) =>
      send(options ? { t: 'set_game', gameId, options } : { t: 'set_game', gameId }),
    [send],
  )
  // Only what changed: two quick changes in a row both stay (shared/protocol.ts 16.)
  const setOptions = useCallback(
    (options: OptionValues) => send({ t: 'set_options', options, patch: true }),
    [send],
  )
  const setPublic = useCallback(
    (value: boolean) => send({ t: 'set_public', public: value }),
    [send],
  )
  // Quiet: the page is on its way to the lobby, and a dropped socket goes the old way (17.)
  const leave = useCallback(() => void connection.current?.send({ t: 'leave' }, false), [])
  const react = useCallback((reaction: number) => send({ t: 'react', reaction }), [send])
  // Quiet: the card is sent again whenever the room has none (src/components/social/)
  const sendProfile = useCallback(
    (profile: ProfileSummary | null) =>
      void connection.current?.send({ t: 'profile_summary', profile }, false),
    [],
  )
  const setPassword = useCallback(
    (password: string | null) => send({ t: 'set_password', password }),
    [send],
  )
  // e10-t05: quiet when offline: the choice is sent again when the waiting room comes back
  const setLook = useCallback(
    (look: string | null) => void connection.current?.send({ t: 'set_look', look }, false),
    [],
  )
  // 2026-11-18: a side in a game with teams; `member` is the host's choice for someone else
  const setTeam = useCallback(
    (team: 0 | 1 | null, member?: string) =>
      send(member === undefined ? { t: 'set_team', team } : { t: 'set_team', team, member }),
    [send],
  )
  const addBot = useCallback(
    (level: string, look?: string) =>
      send(look === undefined ? { t: 'add_bot', level } : { t: 'add_bot', level, look }),
    [send],
  )
  const actFor = useCallback(
    (seat: number, action: JsonValue) =>
      connection.current?.send({ t: 'action', action, botSeat: seat }, false) ?? false,
    [],
  )
  const sendChat = useCallback((raw: string): Promise<ChatSendResult> => {
    // The room closes the socket over a message that does not parse
    const text = normalizeChatText(raw)
    // Not sent while reconnecting: the composer keeps the text and says so
    if (text === null || !connection.current?.send({ t: 'chat', text }, false)) {
      return Promise.resolve('failed')
    }
    return chatSends.current.add(text)
  }, [])

  return {
    session,
    timers,
    chat,
    retry,
    sit,
    setReady,
    start,
    act,
    unsent,
    kick,
    transfer,
    dissolve,
    rematch,
    reopen,
    cover,
    setGame,
    setOptions,
    setPublic,
    leave,
    setPassword,
    setLook,
    addBot,
    setTeam,
    actFor,
    reactions,
    react,
    sendProfile,
    sendChat,
    realtime,
    reconnectNow,
  }
}
