// 2026-12-23: what Vite puts on `import.meta.env` that the Worker reads (worker/testHooks.ts): true
// under the dev server and in the unit tests, replaced by false in `vite build`
interface ImportMetaEnv {
  readonly DEV: boolean
}
// Absent when the Worker runs without Vite (plain `wrangler dev`, or `wrangler deploy` before a build):
// read as `import.meta.env?.DEV === true`
interface ImportMeta {
  readonly env: ImportMetaEnv | undefined
}
