import process from 'node:process'

import { register } from 'tsx/esm/api'

register()
const { testCuj } = await import('../src/test-cuj.ts')
process.exitCode = testCuj(process.argv.slice(2), process.cwd())
