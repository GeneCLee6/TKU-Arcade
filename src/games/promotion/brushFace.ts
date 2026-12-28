// The promotion boards' brush face (docs/ASSETS.md): LXGW WenKai TC (SIL OFL 1.1) from Google Fonts,
// one stylesheet per board with only the characters it draws (boardFont.ts, full/fullFont.ts).
// 2026-12-23 (docs/BOARD-PERF.md §32): asked for from the waiting room as well as by the board, and
// its file fetched then (a face is fetched only once something asks for it), so that a board
// starting from the waiting room is drawn in it at once, not in the system's kai first.

const IDS = ['promotion-board-font', 'promotion-full-board-font'] as const
export type BrushFaceId = (typeof IDS)[number]

/**
 * Puts the stylesheet for `text` on the page, once. The other board's goes: both declare the same
 * family and weight without a unicode-range, and the one added last would draw this board too, its
 * characters missing
 */
export function brushFace(id: BrushFaceId, text: string): void {
  for (const other of IDS) if (other !== id) document.getElementById(other)?.remove()
  if (document.getElementById(id)) return
  const link = document.createElement('link')
  link.id = id
  link.rel = 'stylesheet'
  link.href = `https://fonts.googleapis.com/css2?family=LXGW+WenKai+TC:wght@700&display=swap&text=${encodeURIComponent(text)}`
  link.addEventListener('load', () => {
    if (typeof document.fonts === 'object') void document.fonts.load("700 1em 'LXGW WenKai TC'", text).catch(() => {})
  })
  document.head.append(link)
}
