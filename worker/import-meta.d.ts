// 2026-12-23: what Vite puts on `import.meta.env` that the Worker reads (worker/testHooks.ts): true
// under the dev server and in the unit tests, replaced by false in `vite build`
interface ImportMetaEnv {
  readonly DEV: boolean
}
interface ImportMeta {
  readonly env: ImportMetaEnv
}
