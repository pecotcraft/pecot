/* eslint-disable security/detect-non-literal-fs-filename -- CHROMIUM_DOUBLE のディレクトリだけに書く */
// playwright のコマンドのテストダブル。引数を記録し、headless shell のダウンロードにだけ成功を返す
import { appendFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const root = process.env.CHROMIUM_DOUBLE ?? ''
const line = process.argv.slice(2).join(' ')
appendFileSync(path.join(root, 'cli-calls.log'), `${line}\n`)
if (line === 'install chromium --only-shell') writeFileSync(path.join(root, 'installed'), '')
else {
  process.stderr.write(`playwright のテストダブルに応答が無い: ${line}\n`)
  process.exitCode = 99
}
