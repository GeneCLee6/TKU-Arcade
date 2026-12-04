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

// 2026-12-04 (docs/KART-PERF.md §29): a running time changed every frame, and each change laid the
// whole page out again from the document (a text's box can change its line, its parent's size, the
// page's). A box held at the size it has, with `contain: size layout`, is the root of its own layout:
// the browser lays out only the box. Its size is read from the page once (and again when the text's
// length changes, or the page is resized), so it looks the same. Only for a block that is not itself
// a flex or grid item (Chrome lays those out with their container whatever their containment: put a
// block inside the item), and not lined up by its baseline (a contained box has none of its own).

/** Holds `element` at the size it has now, as the root of its own layout (released first) */
export function holdBox(element: HTMLElement | null): void {
  if (!element) return
  const style = element.style
  style.contain = ''
  style.width = ''
  style.height = ''
  const { display } = getComputedStyle(element)
  // An inline box (containment does not apply), or not laid out (inside something hidden)
  if (display !== 'block' || element.offsetWidth === 0) return
  // The box's own size to the layout's 1/64 px (the computed width is rounded to 1/100 px, enough
  // to move the text by a fraction of a pixel); unless something turns or scales it on the screen
  const box = element.getBoundingClientRect()
  const turned =
    Math.abs(box.width - element.offsetWidth) > 1 || Math.abs(box.height - element.offsetHeight) > 1
  const computed = turned ? getComputedStyle(element) : null
  style.width = computed ? computed.width : `${box.width}px`
  style.height = computed ? computed.height : `${box.height}px`
  style.contain = 'size layout'
}

/**
 * `writeText` for a box held by `holdBox`: when the text's length changes (a time past ten
 * minutes), or the box was not held yet, held again at the new text's size
 */
export function writeHeldText(element: HTMLElement | null, text: string): void {
  if (!element) return
  const node = element.firstChild
  const before = node && node === element.lastChild ? node.nodeValue : element.textContent
  if (before === text) return
  writeText(element, text)
  if (before?.length !== text.length || !element.style.contain) holdBox(element)
}
