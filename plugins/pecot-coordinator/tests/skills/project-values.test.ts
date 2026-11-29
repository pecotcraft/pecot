// スキルはプロジェクトに固有の値をプロジェクト指示から読む。本文に、特定のプロジェクトの名前や Issue の番号が入っていないかを確かめる。
// 探す語は、もとのプロジェクト指示の文と、値の一覧の例の列から拾った。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { glob, readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

interface Pattern {
  readonly label: string
  readonly pattern: RegExp
}

const PATTERNS: readonly Pattern[] = [
  { label: 'pecotcraft', pattern: /pecotcraft/giu },
  { label: 'pecot-sandbox', pattern: /pecot-sandbox/giu },
  { label: 'pecot sandbox', pattern: /pecot sandbox/giu },
  { label: '/workspaces', pattern: /\/workspaces/giu },
  { label: 'base/pecot', pattern: /base\/pecot/giu },
  { label: 'wt と数字の組', pattern: /\bwt\d+/giu },
  { label: 'コネクタの名前', pattern: /\bpecot-[ab]\b/giu },
  // Markdown のリンク先の中の `#1-値を読む` のような見出しへのリンクは、Issue の番号でないので外す
  { label: '# と数字の組', pattern: /(?<!\]\([^)\s]*)#\d+/gu },
]

interface Hit {
  readonly where: string
  readonly label: string
  readonly text: string
}

function findHits(files: readonly string[]): readonly Hit[] {
  const hits: Hit[] = []
  for (const file of files) {
    for (const [index, line] of readPluginFile(file).split('\n').entries()) {
      for (const { label, pattern } of PATTERNS) {
        for (const match of line.matchAll(pattern)) {
          hits.push({ where: `${file}:${String(index + 1)}`, label, text: match[0] })
        }
      }
    }
  }
  return hits
}

describe('スキルの本文の固有の値', () => {
  it('skills の下の Markdown に、特定のプロジェクトのリポ・ボード・作業場所の名前と Issue の番号が無い', async () => {
    await explains('`skills/` の下の Markdown のテストです。特定のプロジェクトのリポ・ボード・作業場所の名前、コネクタの名前、`#` と数字の組が本文に存在しないことを確認します。')
    let files: readonly string[] = []
    let hits: readonly Hit[] = []
    await step('skills の下の Markdown から固有の名前と形を探す', () => {
      files = glob('skills/**/*.md')
      hits = findHits(files)
    })
    await step('読んだファイルが 1 つ以上あり、固有の名前と形が無いことを確かめる', () => {
      // 走査が空振りして通るのを止める
      expect(files.length).toBeGreaterThan(0)
      expect(hits).toEqual([])
    })
  })

  it('探す形は、もとのプロジェクト指示にあった固有の名前と番号の書き方に当たる', async () => {
    await explains('固有の値を探す形のテストです。もとのプロジェクト指示の書き方の例を渡した場合に、どの形も当たることを確認します。')
    const samples = ['pecotcraft/pecot', 'pecotcraft/pecot-sandbox', 'pecot sandbox', '/workspaces/wt3/pecot', 'base/pecot', 'wt12', 'pecot-a', 'pecot-b', '#800']
    let labels: readonly string[] = []
    await step('例の文を 1 行ずつ調べる', () => {
      labels = samples.flatMap(sample => PATTERNS.filter(({ pattern }) => sample.matchAll(pattern).some(() => true)).map(({ label }) => label))
    })
    await step('どの形も、いずれかの例に当たることを確かめる', () => {
      expect(new Set(labels)).toEqual(new Set(PATTERNS.map(({ label }) => label)))
    })
  })

  it('探す形は、pecot-actions や見出しの番号のような固有でない書き方に当たらない', async () => {
    await explains('固有の値を探す形のテストです。`pecot-actions`・`pecot-c`・`## 1.` のように、固有の値でない書き方を渡した場合に、どの形にも当たらないことを確認します。')
    const samples = ['pecot-actions', 'pecot-c', 'pecot-w', '## 1. 値を読む', '[値を読む](#1-値を読む)', 'swt1', '`/<Issue の番号>`']
    let hits: readonly string[] = []
    await step('固有でない例の文を調べる', () => {
      hits = samples.filter(sample => PATTERNS.some(({ pattern }) => sample.matchAll(pattern).some(() => true)))
    })
    await step('どの例も当たらないことを確かめる', () => {
      expect(hits).toEqual([])
    })
  })
})
