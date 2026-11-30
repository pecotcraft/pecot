// スキルはプロジェクトに固有の値を、つないだリポ・リポの pecot の設定・端末の一覧から読む。
// 本文に固有の名前が無いことと、利用者にプロジェクト指示へ値を書かせる文が無いことを確かめる。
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

// 利用者にプロジェクト指示へ値を書かせていた文の形。#987 で廃止した
const ASK_PATTERNS: readonly Pattern[] = [
  { label: '見出し「pecot の値」', pattern: /pecot の値/gu },
  { label: 'プロジェクト指示に書かせる文', pattern: /プロジェクト指示[にへ][^。]*書(?:くよう頼む|いてもら|かせる|くよう求め)/gu },
  { label: 'プロジェクト指示から値を読む文', pattern: /プロジェクト指示[^。]*から[^。]*値/gu },
]

function findHits(files: readonly string[], patterns: readonly Pattern[] = PATTERNS): readonly Hit[] {
  const hits: Hit[] = []
  for (const file of files) {
    for (const [index, line] of readPluginFile(file).split('\n').entries()) {
      for (const { label, pattern } of patterns) {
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

describe('プロジェクト指示に書かせる文', () => {
  it('skills の下の Markdown と README に、プロジェクト指示へ値を書かせる文と見出し「pecot の値」が無い', async () => {
    await explains('`skills/` の下の Markdown と `README.md` のテストです。見出し「pecot の値」と、利用者にプロジェクト指示へ値を書かせる文や、値をプロジェクト指示から読む文が存在しないことを確認します。')
    let files: readonly string[] = []
    let hits: readonly Hit[] = []
    await step('skills の下の Markdown と README から、書かせる文の形を探す', () => {
      files = [...glob('skills/**/*.md'), 'README.md']
      hits = findHits(files, ASK_PATTERNS)
    })
    await step('読んだファイルが 2 つ以上あり、書かせる文の形が無いことを確かめる', () => {
      expect(files.length).toBeGreaterThan(1)
      expect(hits).toEqual([])
    })
  })

  it('探す形は、廃止したプロジェクト指示の値の文に当たり、方針に従う文には当たらない', async () => {
    await explains('書かせる文の形のテストです。廃止した値の表の文と、間に語が入るその言い換えのどれにも当たり、方針に従う文と書かせない旨の文には当たらないことを確認します。')
    const asking = ['## pecot の値', '無い値の名前を示して、プロジェクト指示に書くよう頼む', '無い値を、プロジェクト指示へ値として書くよう頼む', 'プロジェクト指示に、リポとボードを書いてもらう', 'プロジェクトに固有の値は、プロジェクト指示の表から、値の名前で読む']
    const allowed = ['スキルとプロジェクト指示が食い違えば、プロジェクト指示に従う', 'プロジェクト指示は、利用者がそのプロジェクトでの方針と好みを書く場所', '利用者に、プロジェクト指示へ値を書くよう頼まない', 'プロジェクト指示に値を書く必要はありません']
    let askingLabels: readonly string[] = []
    let askingMisses: readonly string[] = []
    let allowedHits: readonly string[] = []
    await step('廃止した文と、方針に従う文を調べる', () => {
      askingLabels = asking.flatMap(sample => ASK_PATTERNS.filter(({ pattern }) => sample.matchAll(pattern).some(() => true)).map(({ label }) => label))
      askingMisses = asking.filter(sample => ASK_PATTERNS.every(({ pattern }) => !sample.matchAll(pattern).some(() => true)))
      allowedHits = allowed.filter(sample => ASK_PATTERNS.some(({ pattern }) => sample.matchAll(pattern).some(() => true)))
    })
    await step('廃止した文がどれも当たり、方針に従う文と書かせない旨の文が当たらないことを確かめる', () => {
      expect(askingMisses).toEqual([])
      expect(new Set(askingLabels)).toEqual(new Set(ASK_PATTERNS.map(({ label }) => label)))
      expect(allowedHits).toEqual([])
    })
  })
})
