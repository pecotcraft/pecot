// jq のテストダブル。フックが使う `-r '.<キー> // ""'` のフィルターだけに応答し、ほかの引数は終了コード 99 で失敗する
import { readFileSync } from 'node:fs'
import process from 'node:process'

const [option, filter = '', ...rest] = process.argv.slice(2)
const keys = /^\.([\w.]+) \/\/ ""$/u.exec(filter)?.[1]

if (option !== '-r' || keys === undefined || rest.length > 0) {
  process.stderr.write(`jq のテストダブルに応答が無い: ${process.argv.slice(2).join(' ')}\n`)
  process.exitCode = 99
}
else {
  let value = JSON.parse(readFileSync(0, 'utf8'))
  for (const key of keys.split('.')) value = new Map(Object.entries(value ?? {})).get(key)
  process.stdout.write(`${value ?? ''}\n`)
}
