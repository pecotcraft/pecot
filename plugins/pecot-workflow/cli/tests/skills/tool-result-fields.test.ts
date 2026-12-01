// スキルが MCP ツールの結果を、文や行ではなく項目で読ませていることを確かめる。
// 結果に stdout・stderr は無く、結果の行（created: など）も項目に移った。#436 で、項目は data の下から最上位に上がった。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'
import { readDocuments } from './_helpers/documents.js'

/**
結果の文や行を読ませる書き方。stdout・stderr の名前、結果の行の前置き、CLI の表示の節と行、表示や返り値を文で読ませる言い方
*/
const RESULT_TEXT_PATTERNS: readonly RegExp[] = [
  /\bstdout\b/u,
  /\bstderr\b/u,
  /`(?:created|closed|added|moved|set|skipped|landed|warning|error):/u,
  /`=== /u,
  /Registered repositories|Roadmap repo:|`Parent:`|`Sub-issues:`|Current directory name/u,
  /`## (?:Active Issue|Stack)`/u,
  /\(stacked on/u,
  /`release_type: (?:<|\w+`\s*→)/u,
  /`(?:develop|release):`|`develop: /u,
  /が返(?:る|って|れば)/u,
  /が表示され/u,
  /出力された/u,
]

// 本文の写しは 1 行が長く文面の規則に当たるので、規則の対象外の .txt・.tsv に置く
function fixtureLines(name: string): string[] {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- このテストの隣の fixtures の固定のファイル
  return readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8').split('\n').filter(line => line !== '')
}

/**
MCP ツールの結果ではない出力を読ませる行。ファイル・理由と、前後の空白を除いた行の全文をタブで区切る
*/
const ALLOWED: readonly { readonly file: string, readonly reason: string, readonly line: string }[] = fixtureLines('result-text-allowed.tsv').map((row) => {
  const [file = '', reason = '', line = ''] = row.split('\t', 3)
  return { file, reason, line }
})

/**
#433 で skills・agents・hooks/templates から消した、結果の文を読ませていた行。パターンが弱くなると、どれかが当たらなくなる
*/
const RESULT_TEXT_BEFORE: readonly string[] = fixtureLines('result-text-before.txt')

function isAllowed(file: string, line: string): boolean {
  return ALLOWED.some(entry => entry.file === file && line.trim() === entry.line)
}

function isResultText(line: string): boolean {
  return RESULT_TEXT_PATTERNS.some(pattern => pattern.test(line))
}

describe('ツールの結果の読み方', () => {
  it('スキルは MCP ツールの結果を、stdout・stderr や結果の行ではなく、項目で読ませる', async () => {
    await explains('スキルの本文の、ツールの結果の読み方のテストです。`stdout`・`stderr` や `created:` などの結果の行を読ませる記述が、許可した行を除いて存在しないことを確認します。')
    const found = stepSync('本文を読み、結果の文や行を読ませる行を集める', () => readDocuments().flatMap(({ file, text }) => text.split('\n')
      .map((line, index) => ({ file, number: index + 1, line }))
      .filter(({ line }) => isResultText(line) && !isAllowed(file, line))
      .map(({ number, line }) => `${file}:${String(number)}: ${line.trim()}`)))
    stepSync('許可していない行が無いことを確かめる', () => {
      expect(found).toEqual([])
    })
  })

  it('結果の文を読ませていた変更前の行は、どれも検出パターンに一致する', async () => {
    await explains('検出パターンの感度のテストです。結果の文を読ませていた変更前の 74 行のすべてに、検出パターンが一致することを確認します。')
    const unmatched = stepSync('変更前の行を、検出パターンと比べる', () => RESULT_TEXT_BEFORE.filter(line => !isResultText(line)))
    stepSync('74 行すべてが検出パターンに一致することを確かめる', () => {
      expect(RESULT_TEXT_BEFORE).toHaveLength(74)
      expect(unmatched).toEqual([])
    })
  })

  it('許可した行は、どれも理由を持ち、今も本文に存在し、検出パターンに一致する', async () => {
    await explains('許可した行の一覧のテストです。2 件のすべてに理由があり、今も本文に存在し、検出パターンに一致することを確認します。')
    const lines = stepSync('本文を読み、ファイルごとの行を集める', () => new Map(readDocuments().map(({ file, text }) => [file, new Set(text.split('\n').map(line => line.trim()))])))
    const invalid = stepSync('許可した行を、理由・本文・検出パターンと比べる', () => ALLOWED.filter(entry => entry.reason === '' || lines.get(entry.file)?.has(entry.line) !== true || !isResultText(entry.line)))
    stepSync('2 件すべてに理由があり、本文にあり、パターンに一致することを確かめる', () => {
      expect(ALLOWED).toHaveLength(2)
      expect(invalid.map(entry => `${entry.file}: ${entry.line}`)).toEqual([])
    })
  })
})

/**
#436 で結果から外した入れ物の読み方。項目は `data.` を付けずに読み、失敗の原因は `kind` で読む
*/
const CONTAINER_PATTERNS: readonly RegExp[] = [
  /`data\.[A-Za-z_]/u,
  /`data`/u,
  /`ok`/u,
  /`exitCode`/u,
  /`artifacts`/u,
  /`data\.reason`/u,
  /結果の `message`/u,
]

describe('ツールの結果の入れ物', () => {
  it('スキルは、結果の項目を data. 付きで読ませず、ok・exitCode・artifacts で分岐させない', async () => {
    await explains('スキルの本文の、結果の入れ物の読み方のテストです。`data.` を付けた項目の読み方や、`ok`・`exitCode`・`artifacts` で分岐させる記述が、どの文書にも存在しないことを確認します。')
    const found = stepSync('本文を読み、入れ物の読み方の行を集める', () => readDocuments().flatMap(({ file, text }) => text.split('\n')
      .map((line, index) => ({ file, number: index + 1, line }))
      .filter(({ line }) => CONTAINER_PATTERNS.some(pattern => pattern.test(line)))
      .map(({ file: name, number, line }) => `${name}:${String(number)}: ${line.trim()}`)))
    stepSync('入れ物の読み方の行が無いことを確かめる', () => {
      expect(found).toEqual([])
    })
  })

  it('検出パターンは、変更前の読み方に一致する', async () => {
    await explains('検出パターンの感度のテストです。`data.branch` や `ok` を使う変更前の読み方の見本が、いずれも検出パターンに一致することを確認します。')
    const before = ['結果の `data.branch` を読む', '結果の `ok` が `false` なら止まる', '`kind` が `x`（`exitCode` は 2）', '結果の `artifacts` にある', '結果の `data` を見る']
    const unmatched = stepSync('変更前の見本を、検出パターンと比べる', () => before.filter(line => CONTAINER_PATTERNS.every(pattern => !pattern.test(line))))
    stepSync('どの見本も検出パターンに一致することを確かめる', () => {
      expect(unmatched).toEqual([])
    })
  })

  it('スキルは、失敗の読み方（isError・structuredContent・kind・detail）を説明しない', async () => {
    await explains('スキルの本文のテストです。失敗の読み方を説明する `isError`・`structuredContent`・`kind`・`detail` の語が、どの文書にも含まれないことを確認します。')
    const found = stepSync('本文を読み、失敗の読み方の語を含む行を集める', () => readDocuments().flatMap(({ file, text }) => text.split('\n')
      .map((line, index) => ({ file, number: index + 1, line }))
      .filter(({ line }) => /isError|structuredContent|`kind`|`detail`/u.test(line))
      .map(({ file: name, number, line }) => `${name}:${String(number)}: ${line.trim()}`)))
    stepSync('失敗の読み方の語を含む行が無いことを確かめる', () => {
      expect(found).toEqual([])
    })
  })
})
