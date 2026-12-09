#!/usr/bin/env node
// Cucumber.js の docs/transpiling.md の ESM と同じく、tsx を登録してから TypeScript のソースを読む
import process from 'node:process'

import { register } from 'tsx/esm/api'

register()
const { main, processIo } = await import('../src/cli.ts')
process.exitCode = main(process.argv.slice(2), processIo)
