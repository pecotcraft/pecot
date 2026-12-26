// KNP の代わり。標準入力の文ごとに、記録にある出力を、入力の番号を付けて出力する。記録に無い文は出力しない
import { readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const file = path.join(import.meta.dirname, 'records.json')
const parsed = JSON.parse(readFileSync(file, 'utf8'))
const records = new Map(Object.entries(parsed))
const lines = readFileSync(0, 'utf8').split('\n')
const output = []
for (const [index, line] of lines.entries()) {
  const id = /^# S-ID:(\d+)/u.exec(line)
  if (!id) continue
  // 製品は、128 バイトを超える形態素を「表層 読み 見出し」の行に分けて渡す。先頭の欄をつなぐと、元の文になる
  const end = lines.findIndex((next, position) => position > index && next.startsWith('#'))
  const sentence = lines.slice(index + 1, end === -1 ? lines.length : end).map(part => part.split(' ', 1)[0]).join('')
  const record = records.get(sentence)
  if (typeof record === 'string') output.push(record.replace(/^# S-ID:\d+/u, () => `# S-ID:${id[1]}`))
}
process.stdout.write(output.join(''))
