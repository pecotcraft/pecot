/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
// KNP と日本語 WordNet の代わりを、辞書の導入先に作成する。CI には KNP と日本語 WordNet を導入しない
import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { writeCdb } from '../../tests/helpers/cdb.ts'

const FIXTURES = path.resolve(import.meta.dirname, '../../tests/fixtures')
// 実物の KNP で解析した記録。文ごとの出力が `# S-ID:` の行で始まる
const RECORDS = ['phrases.knp', 'verbs.knp']

// KNP の代わりのプログラム
const KNP = path.resolve(import.meta.dirname, '../fixtures/knp.mjs')
// node で KNP の代わりのプログラムを起動する
const KNP_COMMAND = '#!/bin/sh\nexec node "$(dirname "$0")/knp.mjs" "$@"\n'
// Juman++ の代わり。入力をそのまま出力する
const JUMANPP = '#!/bin/sh\ncat\n'

function isMorpheme(line: string): boolean {
  return line !== '' && line !== 'EOS' && !/^[#*+@] /u.test(line)
}

// 記録を、文（形態素の表層をつないだもの）から引ける形にする
function recordsBySentence(): Record<string, string> {
  const blocks = RECORDS.flatMap(name => readFileSync(path.join(FIXTURES, name), 'utf8').split(/^(?=# S-ID:)/mu))
  return Object.fromEntries(blocks.map((block) => {
    const surface = block.split('\n').filter(line => isMorpheme(line)).map(line => line.split(' ', 1)[0] ?? '').join('')
    return [surface.replaceAll(/\s/gu, ''), block]
  }))
}

function isFrames(value: unknown): value is { readonly frames: Record<string, Record<string, Record<string, string[]>>> } {
  return typeof value === 'object' && value !== null && 'frames' in value
}

// 記録した格フレームを、KNP の辞書の形式（cf.db と cf.dat）で書き出す
function writeCaseFrames(directory: string): void {
  const recorded: unknown = JSON.parse(readFileSync(path.join(FIXTURES, 'case-frames.json'), 'utf8'))
  if (!isFrames(recorded)) throw new TypeError('case-frames.json の形が違います')
  const data: Buffer[] = []
  let offset = 0
  const entries = Object.entries(recorded.frames).map(([predicate, usages]): [string, string] => {
    const locations = Object.entries(usages).map(([id, cases]) => {
      const fields = [id, '', predicate, '', ...Object.entries(cases).flatMap(([kase, examples]) => [kase, examples.join(' ')])]
      const record = Buffer.from(fields.join('\0'), 'utf8')
      data.push(record)
      offset += record.length
      return `${String(offset - record.length)}:${String(record.length)}`
    })
    return [predicate, locations.join('/')]
  })
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'cf.dat'), Buffer.concat(data))
  writeCdb(path.join(directory, 'cf.db'), entries)
}

// root は辞書の導入先（<XDG_CACHE_HOME>/pecot/ja-writing）
export function buildAnalyzers(root: string): void {
  const bin = path.join(root, 'knp', 'bin')
  mkdirSync(bin, { recursive: true })
  writeFileSync(path.join(bin, 'records.json'), JSON.stringify(recordsBySentence()))
  copyFileSync(KNP, path.join(bin, 'knp.mjs'))
  writeFileSync(path.join(bin, 'knp'), KNP_COMMAND)
  writeFileSync(path.join(bin, 'jumanpp'), JUMANPP)
  for (const name of ['knp', 'jumanpp']) chmodSync(path.join(bin, name), 0o755)
  writeCaseFrames(path.join(root, 'knp', 'share', 'knp', 'dict', 'ebcf'))
  writeFileSync(path.join(root, 'knp', '.version'), 'test\n')
  const wordnet = path.join(root, 'wordnet')
  mkdirSync(wordnet, { recursive: true })
  copyFileSync(path.join(FIXTURES, 'verbs-wordnet.json'), path.join(wordnet, 'verbs.json'))
  writeFileSync(path.join(wordnet, '.version'), 'test\n')
}
