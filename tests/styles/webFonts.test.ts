import { afterEach, describe, expect, it } from 'vitest'
import { font } from '../../src/styles/tokens.ts'
import { loadShellFonts, SHELL_FONTS_URL } from '../../src/styles/webFonts.ts'
import indexHtml from '../../index.html?raw'

afterEach(() => {
  document.getElementById('shell-fonts')?.remove()
})

describe('the shell fonts', () => {
  it('are asked for once per page, from Google Fonts, only the weights the shell draws', () => {
    loadShellFonts()
    loadShellFonts()
    const links = document.head.querySelectorAll('link#shell-fonts[rel="stylesheet"]')
    expect(links).toHaveLength(1)
    const href = new URL((links[0] as HTMLLinkElement).href)
    expect(href.origin).toBe('https://fonts.googleapis.com')
    expect(href.searchParams.getAll('family')).toEqual([
      'JetBrains Mono:wght@500;700',
      'Noto Sans TC:wght@900',
      'Saira:ital,wght@1,800;1,900',
    ])
    // The fallback shows at once, and the face swaps in when it is there
    expect(href.searchParams.get('display')).toBe('swap')
  })

  it('leave body text alone: only 900 of Noto Sans TC loads, so it is not in the body stacks', () => {
    expect(font.sans).not.toContain('Noto Sans TC')
    expect(font.mono).not.toContain('Noto Sans TC')
    expect(font.displayZh).toMatch(/^'Noto Sans TC'/)
  })

  // 2026-12-23 (docs/BOARD-PERF.md §32): index.html fetches the same stylesheet early, without applying it
  it('are fetched early by index.html, the same address, and applied by script or noscript only', () => {
    const page = new DOMParser().parseFromString(indexHtml, 'text/html')
    const preload = page.head.querySelector<HTMLLinkElement>('link[rel="preload"][as="style"]')
    expect(preload?.getAttribute('href')).toBe(SHELL_FONTS_URL)
    // Not crossorigin: the stylesheet webFonts.ts adds is not, and only a match reuses the fetch
    expect(preload?.hasAttribute('crossorigin')).toBe(false)
    const fallback = page.head.querySelector('noscript')?.innerHTML ?? ''
    const inside = new DOMParser().parseFromString(fallback, 'text/html').querySelector('link')
    expect(inside?.getAttribute('rel')).toBe('stylesheet')
    expect(inside?.getAttribute('href')).toBe(SHELL_FONTS_URL)
    // No stylesheet outside noscript: one would hold up the first paint
    const applied = [...page.head.querySelectorAll('link[rel="stylesheet"]')].filter((link) => !link.closest('noscript'))
    expect(applied).toHaveLength(0)
  })
})
