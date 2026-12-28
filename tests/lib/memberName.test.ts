// 2026-12-28 (docs/BOARD-PERF.md §40): the screens' members, computer ones named, kept from one view
// to the next while the room's members are the same object (a patch that did not touch them)
import { afterEach, describe, expect, it } from 'vitest'
import type { RoomMember, RoomView } from '../../shared/protocol.ts'
import { setLanguage } from '../../src/i18n/t.ts'
import { withBotNames } from '../../src/lib/memberName.ts'

const person: RoomMember = { id: 'm1', name: 'Al', seat: 0, ready: true, host: true, online: true, absent: false }
const bot: RoomMember = {
  id: 'b1',
  name: 'egret',
  seat: 1,
  ready: true,
  host: false,
  online: true,
  absent: false,
  bot: { level: 'normal', name: 'egret' },
}

function viewOf(members: RoomView['members'], turn = 0): RoomView {
  return {
    room: { id: 'room', gameId: 'palace', status: 'playing', options: {}, minPlayers: 2, maxSeats: 4 },
    members,
    game: { view: { turn }, legal: [], over: false, result: null, chatLocked: false },
    coverable: [],
  }
}

afterEach(() => {
  setLanguage('en')
})

describe('withBotNames', () => {
  it('names the computer members and leaves people as they are', () => {
    const named = withBotNames(viewOf({ m1: person, b1: bot }))
    expect(named.members.b1.name).toBe('Egret (CPU)')
    expect(named.members.m1).toBe(person)
  })

  it('gives the same members while the room’s are the same, the game moving on', () => {
    const members = { m1: person, b1: bot }
    const first = withBotNames(viewOf(members, 0))
    const next = withBotNames(viewOf(members, 1))
    expect(next).not.toBe(first)
    expect(next.game).not.toBe(first.game)
    expect(next.members).toBe(first.members)
    expect(next.members.b1).toBe(first.members.b1)
  })

  it('names them anew when the members change', () => {
    const first = withBotNames(viewOf({ m1: person, b1: bot }))
    const next = withBotNames(viewOf({ m1: { ...person, online: false }, b1: bot }))
    expect(next.members).not.toBe(first.members)
    expect(next.members.m1.online).toBe(false)
    expect(next.members.b1.name).toBe('Egret (CPU)')
  })

  it('names them anew in another language, the members the same', () => {
    const members = { m1: person, b1: bot }
    const first = withBotNames(viewOf(members))
    setLanguage('zh-TW')
    const next = withBotNames(viewOf(members))
    expect(next.members).not.toBe(first.members)
    expect(next.members.b1.name).not.toBe('Egret (CPU)')
  })

  it('leaves a room without computer members as it is', () => {
    const view = viewOf({ m1: person })
    expect(withBotNames(view)).toBe(view)
  })
})
