// Writes /sw.js at build time (2026-11-21, docs/ARCHITECTURE.md §4.56): scripts/pwa/sw.js with this
// build's version and the app's shell filled in. A new build is a new worker, so a phone that opens
// the app finds the new version (and offers to reload, src/lib/installApp.ts); an unchanged build
// gives the same file, and nothing happens. The shell is what every first screen loads: the entry
// chunk, the chunks it imports, their styles and the two language chunks (src/i18n/messages.*.ts).
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { Plugin } from 'vite'

/** What of a bundled file the shell needs (Rollup's OutputChunk and OutputAsset, cut down) */
export type BundleFile =
  | {
      type: 'chunk'
      fileName: string
      isEntry: boolean
      imports: readonly string[]
      facadeModuleId: string | null
      viteMetadata?: { importedCss: ReadonlySet<string> }
    }
  | { type: 'asset'; fileName: string }

const TEMPLATE = new URL('./sw.js', import.meta.url)
const LANGUAGE = /\/src\/i18n\/messages\.(en|zh-TW)\.ts$/
/**
 * 2026-12-29 (docs/BOARD-PERF.md §50): the "new version" offer's own chunk, in the shell too. A tab
 * still on the last build loads it only once a newer build is out, when the server no longer has it:
 * kept from the install on, and kept one more deploy (sw.js `settle`), it is there when asked for
 */
const UPDATE_PROMPT = /\/src\/components\/UpdatePrompt\.tsx$/

/** The shell's files, as the site serves them, in a stable order */
export function shellFiles(bundle: Readonly<Record<string, BundleFile>>): string[] {
  const files = new Set<string>()
  const add = (fileName: string) => {
    const file = bundle[fileName]
    if (!file || files.has(fileName)) return
    files.add(fileName)
    if (file.type !== 'chunk') return
    for (const css of file.viteMetadata?.importedCss ?? []) files.add(css)
    for (const imported of file.imports) add(imported)
  }
  for (const file of Object.values(bundle)) {
    const source = file.type === 'chunk' ? (file.facadeModuleId?.replaceAll('\\', '/') ?? '') : ''
    if (file.type === 'chunk' && (file.isEntry || LANGUAGE.test(source) || UPDATE_PROMPT.test(source))) add(file.fileName)
  }
  return [...files].sort().map((file) => `/${file}`)
}

/**
 * The worker's source: the template with `version`, `shell` and `files` (every file of the build
 * under /assets/, §46) in place of its placeholders. Throws when the template has moved on from
 * them, so a build never ships a worker that caches nothing new
 */
export function serviceWorkerSource(
  template: string,
  version: string,
  shell: readonly string[],
  files: readonly string[],
): string {
  const VERSION = "const VERSION = 'dev'"
  const SHELL = 'const SHELL = []'
  const FILES = 'const FILES = []'
  if (!template.includes(VERSION) || !template.includes(SHELL) || !template.includes(FILES)) {
    throw new Error('service-worker: scripts/pwa/sw.js no longer has its placeholders')
  }
  return template
    .replace(VERSION, `const VERSION = ${JSON.stringify(version)}`)
    .replace(SHELL, `const SHELL = ${JSON.stringify(shell)}`)
    .replace(FILES, `const FILES = ${JSON.stringify(files)}`)
}

/** The build's files under /assets/, as the site serves them, sorted (§46) */
export function assetFiles(fileNames: readonly string[]): string[] {
  return fileNames
    .filter((name) => name.startsWith('assets/'))
    .sort()
    .map((name) => `/${name}`)
}

/** index.html with the build's version in its head (§50), as installApp.ts `pageVersion` reads it */
export function withPageVersion(html: string, version: string): string {
  if (!html.includes('</head>')) throw new Error('service-worker: index.html has no </head>')
  return html.replace('</head>', `  <meta name="sw-version" content="${version}" />\n  </head>`)
}

/** A short name for the build: a hash of every file name in it (each carries its own content hash) */
export function buildVersion(fileNames: readonly string[]): string {
  return createHash('sha256').update([...fileNames].sort().join('\n')).digest('hex').slice(0, 12)
}

/** The plugin: emits sw.js next to index.html in the client build */
export const serviceWorker = (): Plugin => ({
  name: 'service-worker',
  apply: 'build',
  // §50: after index.html is in the bundle (Vite's HTML plugin), which it writes the version into
  enforce: 'post',
  generateBundle(_options, bundle) {
    if (this.environment.name !== 'client') return
    const files = bundle as unknown as Record<string, BundleFile>
    const shell = shellFiles(files)
    const version = buildVersion(Object.keys(files))
    const source = serviceWorkerSource(readFileSync(TEMPLATE, 'utf8'), version, shell, assetFiles(Object.keys(files)))
    this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    // 2026-12-29 (docs/BOARD-PERF.md §50): the page says which build it is, so that it can tell a
    // worker of its own build (let take over at once) from a newer one (offered). Names only, so
    // writing it changes nothing the version is worked out from
    const page = bundle['index.html']
    if (page?.type !== 'asset') throw new Error('service-worker: no index.html in the client build')
    const html = typeof page.source === 'string' ? page.source : new TextDecoder().decode(page.source)
    page.source = withPageVersion(html, version)
  },
})
