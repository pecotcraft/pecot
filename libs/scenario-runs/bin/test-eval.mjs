import process from 'node:process'

import { register } from 'tsx/esm/api'

register()
const { testEval } = await import('../src/test-eval.ts')
process.exitCode = testEval(process.argv.slice(2), process.cwd())
