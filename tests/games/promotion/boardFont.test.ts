import { afterEach, describe, expect, it, vi } from 'vitest'
import { BOARD } from '../../../shared/games/promotion/board.ts'
import { promotionScreenMessages } from '../../../shared/games/promotion/i18n.screen.ts'
import { boardCharacters, loadBoardFont } from '../../../src/games/promotion/boardFont.ts'
import { FULL_BOARD_CHARACTERS, loadFullBoardFont } from '../../../src/games/promotion/full/fullFont.ts'

describe('the board font', () => {
  afterEach(() => {
    for (const link of document.head.querySelectorAll('link')) link.remove()
  })

  it('asks for every character the board writes in it, each once, always in one order', () => {
    const chars = boardCharacters()
    const wanted = [
      ...BOARD.map((cell) => cell.name['zh-TW']),
      ...Object.values(promotionScreenMessages['zh-TW']),
      'Ronggui Waiwei Qianzong',
    ].join('')
    for (const char of wanted) expect(chars, char).toContain(char)
    expect(new Set(chars).size).toBe([...chars].length)
    expect(boardCharacters()).toBe(chars)
  })

  it('is asked for once per page, from Google Fonts, with only those characters', () => {
    loadBoardFont()
    loadBoardFont()
    const links = document.head.querySelectorAll('link[rel="stylesheet"]')
    expect(links).toHaveLength(1)
    const href = new URL((links[0] as HTMLLinkElement).href)
    expect(href.origin).toBe('https://fonts.googleapis.com')
    expect(href.searchParams.get('family')).toBe('LXGW WenKai TC:wght@700')
    expect(href.searchParams.get('text')).toBe(boardCharacters())
  })

  // 2026-12-23 (docs/BOARD-PERF.md §32): the two boards' stylesheets declare the same family and
  // weight without a unicode-range, so only the board about to be drawn keeps its own
  it('keeps only the stylesheet of the board asked for last', () => {
    loadBoardFont()
    loadFullBoardFont()
    let links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    expect(links.map((link) => link.id)).toEqual(['promotion-full-board-font'])
    expect(new URL(links[0].href).searchParams.get('text')).toBe(FULL_BOARD_CHARACTERS)
    loadBoardFont()
    links = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    expect(links.map((link) => link.id)).toEqual(['promotion-board-font'])
    expect(new URL(links[0].href).searchParams.get('text')).toBe(boardCharacters())
  })

  it('fetches the face as soon as its stylesheet is in, before any board draws it', () => {
    const load = vi.fn(() => Promise.resolve([]))
    Object.defineProperty(document, 'fonts', { value: { load }, configurable: true })
    try {
      loadBoardFont()
      expect(load).not.toHaveBeenCalled()
      document.head.querySelector('link')!.dispatchEvent(new Event('load'))
      expect(load).toHaveBeenCalledWith("700 1em 'LXGW WenKai TC'", boardCharacters())
    } finally {
      delete (document as { fonts?: unknown }).fonts
    }
  })
})
