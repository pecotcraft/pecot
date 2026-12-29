/* eslint-disable security/detect-non-literal-fs-filename -- Scenario の一時のファイルだけに書く */
// jq のテストダブル。フックが使う `-r '.<キー> // ""'` のフィルターだけに応答する
import { appendFileSync, readFileSync } from 'node:fs'
import process from 'node:process'

const [option, filter = '', ...rest] = process.argv.slice(2)
const keys = /^\.([\w.]+) \/\/ ""$/u.exec(filter)?.[1]

if (option !== '-r' || keys === undefined || rest.length > 0) {
  appendFileSync(process.env['FAKE_PROBLEMS'], `応答の無い jq の呼び出し: ${process.argv.slice(2).join(' ')}\n`)
  process.exitCode = 99
}
else {
  let value = JSON.parse(readFileSync(0, 'utf8'))
  for (const key of keys.split('.')) value = new Map(Object.entries(value ?? {})).get(key)
  process.stdout.write(`${value ?? ''}\n`)
}
