// 2026-12-23: the built Worker must not answer the browser tests' hooks (worker/testHooks.ts). They sit
// behind `import.meta.env.DEV`, which `vite build` replaces by false and drops; this fails the build
// check should that ever stop being so. Run after `npm run build`.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const MARKS = ['test-hooks', 'restarted for a test']
const root = 'dist'
const files = []
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path)
    else if (/\.(m?js)$/.test(name)) files.push(path)
  }
}
walk(root)
const worker = files.filter((path) => !path.startsWith(join(root, 'client')))
if (worker.length === 0) {
  console.error('check-test-hooks: no built Worker under dist/ (run npm run build first)')
  process.exit(1)
}
const found = []
for (const path of files) {
  const text = readFileSync(path, 'utf8')
  for (const mark of MARKS) if (text.includes(mark)) found.push(`${path}: ${mark}`)
}
if (found.length > 0) {
  console.error(`check-test-hooks: the browser tests' hooks are in the build:\n  ${found.join('\n  ')}`)
  process.exit(1)
}
console.log(`ok   check-test-hooks: none in ${files.length} built files (${worker.length} of the Worker)`)
