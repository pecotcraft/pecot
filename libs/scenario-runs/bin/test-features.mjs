import process from 'node:process'

import { register } from 'tsx/esm/api'

register()
const { testFeatures } = await import('../src/test-features.ts')
try {
  process.exitCode = testFeatures(process.argv.slice(2), process.cwd())
}
catch (error) {
  process.stderr.write(`test-features: ${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
}
