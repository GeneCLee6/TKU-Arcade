// 2026-12-02 (docs/KART-PERF.md §25): text the race writes outside React (the running times, the
// speed), into the element's own text node and only when it changed. `textContent =` takes the text
// node out and puts a new one in, and a node put in makes the browser look at the page's
// `:root:has(...)` rules (GlobalStyle's accent colour) again: the whole page's style was worked out
// again each frame.

/** Writes `text` as the element's text (its one text node's, else its content) if it differs */
export function writeText(element: HTMLElement | null, text: string): void {
  if (!element) return
  const node = element.firstChild
  if (node && node.nodeType === Node.TEXT_NODE && node === element.lastChild) {
    if (node.nodeValue !== text) node.nodeValue = text
  } else if (element.textContent !== text) element.textContent = text
}
