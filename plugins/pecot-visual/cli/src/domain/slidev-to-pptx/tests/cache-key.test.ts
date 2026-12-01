// computeEnvHash / computeSlideHash の純関数検証。
// envHash は、次の両面を確認する。
// 材料 1 つの変化で必ず変わること。入力順やキー順では変わらないこと。
// slideHash は、位置依存の挙動（末尾追加・中間挿入・削除・並べ替え）を確認する。
// どちらも、実データ形式の slides.md 文字列を @slidev/parser で分解して確かめる。
//
// 対象モジュールと同じく、manifest の鍵 `envHash` と同じ名前を使うため name-replacements を disable する。
/* eslint-disable unicorn/name-replacements */

import { createHash } from 'node:crypto'

import { parseSync } from '@slidev/parser'
import { describe, expect, it } from 'vitest'

import { isRecord } from '../../_shared/json.js'
import { computeEnvHash, computeSlideHash, type EnvHashInput } from '../cache-key.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { stepSync } from '../../../../tests/_helpers/step.js'

const baseInput: EnvHashInput = {
  headmatter: {
    theme: 'none',
    title: 'your-project 開発レポート',
    canvasWidth: 960,
    aspectRatio: '16/9',
    debug: false,
    fonts: { sans: ['Inter', 'Noto Sans JP'], weights: [400, 700] },
  },
  sharedFiles: [
    { path: 'layouts/cover.vue', hash: 'a'.repeat(64) },
    { path: 'components/LCodeBlock.vue', hash: 'b'.repeat(64) },
    { path: 'package.json', hash: 'c'.repeat(64) },
  ],
  bundleHash: 'd'.repeat(64),
  chromiumVersion: '141.0.7390.37',
  conversionConstants: {
    viewport: { width: 960, height: 540 },
    deviceScaleFactor: 5,
    targets: ['.terminal-window', '.diagram-block'],
    route: 'single-pass',
  },
  buildOptions: { theme: undefined },
  pluginVersion: '2.5.0',
  schemaVersion: 1,
}

function sha256Of(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/**
null を含む fixture を作るための JSON 経由の構築（domain では null リテラルを書けない）。
*/
function jsonRecord(text: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed)) throw new TypeError('fixture は JSON オブジェクトであること')
  return parsed
}

describe('computeEnvHash', () => {
  it('同一入力からは同一ハッシュを返す', async () => {
    await explains('変換環境のハッシュを求める `computeEnvHash` のテストです。同じ内容の入力を 2 回渡した場合に、同じハッシュが返ることを確認します。')
    const [first, second] = stepSync('同じ内容の入力から 2 回ハッシュを求める', () => [computeEnvHash(baseInput), computeEnvHash({ ...baseInput })])
    stepSync('2 回のハッシュが一致することを比べる', () => {
      expect(first).toBe(second)
    })
  })

  it('ハッシュは、16 進数 64 桁の文字列で返す', async () => {
    await explains('変換環境のハッシュを求める `computeEnvHash` のテストです。返り値が、sha256 の 16 進数表記（小文字の 64 桁）の形式であることを確認します。')
    const hash = stepSync('環境のハッシュを求める', () => computeEnvHash(baseInput))
    stepSync('16 進数 64 桁の形を比べる', () => {
      expect(hash).toMatch(/^[\da-f]{64}$/)
    })
  })

  it('共有ファイルの一覧の並び順が違っても、同じハッシュを返す', async () => {
    await explains('変換環境のハッシュを求める `computeEnvHash` のテストです。共有ファイルの一覧を逆順にして渡した場合でも、元の順の場合と同じハッシュが返ることを確認します。')
    const [reorderedHash, baseHash] = stepSync('共有ファイルを逆順にした入力と元の入力のハッシュを求める', () => {
      const reordered: EnvHashInput = {
        ...baseInput,
        sharedFiles: baseInput.sharedFiles.toReversed(),
      }
      return [computeEnvHash(reordered), computeEnvHash(baseInput)]
    })
    stepSync('逆順でもハッシュが一致することを比べる', () => {
      expect(reorderedHash).toBe(baseHash)
    })
  })

  it('headmatter のキーの並び順が違っても、同じハッシュを返す', async () => {
    await explains('変換環境のハッシュを求める `computeEnvHash` のテストです。`headmatter` の値は同じで、キーの並び順だけが違う場合に、同じハッシュが返ることを確認します。')
    const [reorderedHash, baseHash] = stepSync('キーの並びを変えた headmatter と元の入力のハッシュを求める', () => {
      const reordered: EnvHashInput = {
        ...baseInput,
        headmatter: {
          fonts: { weights: [400, 700], sans: ['Inter', 'Noto Sans JP'] },
          debug: false,
          aspectRatio: '16/9',
          canvasWidth: 960,
          title: 'your-project 開発レポート',
          theme: 'none',
        },
      }
      return [computeEnvHash(reordered), computeEnvHash(baseInput)]
    })
    stepSync('キーの並びが違ってもハッシュが一致することを比べる', () => {
      expect(reorderedHash).toBe(baseHash)
    })
  })

  it('headmatter に null や undefined が含まれていても、同じ入力なら同じハッシュを返し、null と undefined は同じ値として扱う', async () => {
    await explains('変換環境のハッシュを求める `computeEnvHash` のテストです。`highlighter` の値が `null` の場合と `undefined` の場合で、どちらも同じハッシュが返ることを確認します。')
    const withNull: EnvHashInput = stepSync('highlighter が null の入力を用意する', () => ({
      ...baseInput,
      headmatter: jsonRecord('{"theme":"none","highlighter":null,"canvasWidth":960}'),
    }))
    const withUndefined: EnvHashInput = stepSync('highlighter が undefined の入力を用意する', () => ({
      ...baseInput,
      headmatter: { theme: 'none', highlighter: undefined, canvasWidth: 960 },
    }))
    const [nullHash, nullHashAgain, undefinedHash] = stepSync('null と undefined の入力のハッシュを求める', () => [computeEnvHash(withNull), computeEnvHash(withNull), computeEnvHash(withUndefined)])
    stepSync('null と undefined が同じハッシュになることを比べる', () => {
      expect(nullHash).toBe(nullHashAgain)
      // null と undefined は「値なし」として同一に扱う。
      expect(nullHash).toBe(undefinedHash)
    })
  })

  const variations: readonly (readonly [string, EnvHashInput])[] = [
    ['headmatter の値', { ...baseInput, headmatter: { ...baseInput.headmatter, canvasWidth: 1280 } }],
    ['共有ファイルの内容ハッシュ', {
      ...baseInput,
      sharedFiles: [
        { path: 'layouts/cover.vue', hash: 'f'.repeat(64) },
        ...baseInput.sharedFiles.slice(1),
      ],
    }],
    ['共有ファイルの構成（1 件追加）', {
      ...baseInput,
      sharedFiles: [...baseInput.sharedFiles, { path: 'styles/index.css', hash: 'e'.repeat(64) }],
    }],
    ['bundle 実体ハッシュ', { ...baseInput, bundleHash: '0'.repeat(64) }],
    ['Chromium バージョン', { ...baseInput, chromiumVersion: '142.0.0.1' }],
    ['変換定数', {
      ...baseInput,
      conversionConstants: { ...baseInput.conversionConstants, deviceScaleFactor: 4 },
    }],
    ['変換方式（route）', {
      ...baseInput,
      conversionConstants: { ...baseInput.conversionConstants, route: 'per-step' },
    }],
    ['プラグインバージョン', { ...baseInput, pluginVersion: '2.6.0' }],
    ['スキーマバージョン', { ...baseInput, schemaVersion: 2 }],
    ['ビルドオプション（--theme）', { ...baseInput, buildOptions: { theme: 'custom-theme' } }],
  ]

  it.each(variations)('変換環境の「%s」が変わった場合は、ハッシュも変わる', async (_name, changed) => {
    await explains(`変換環境のハッシュを求める \`computeEnvHash\` のテストです。「${_name}」だけを変えた入力を渡した場合に、元の入力とは違うハッシュが返ることを確認します。`)
    const [changedHash, baseHash] = stepSync('変更した入力と元の入力のハッシュを求める', () => [computeEnvHash(changed), computeEnvHash(baseInput)])
    stepSync('ハッシュが変わったことを比べる', () => {
      expect(changedHash).not.toBe(baseHash)
    })
  })

  it('bundle は、宣言されたバージョンが同じでも中身が違う場合は、ハッシュが変わる', async () => {
    await explains('変換環境のハッシュを求める `computeEnvHash` のテストです。バージョンの宣言が同じで、関数の中身だけが違う 2 つの bundle を渡した場合に、違うハッシュが返ることを確認します。')
    // ワークスペースに宣言 1.1.10 / 実体 1.1.7 の乖離が実在したため、実体の内容で判定する。
    const [hashA, hashB] = stepSync('宣言は同じで中身が違う 2 つの bundle のハッシュを求める', () => {
      const declaredSameVersion = 'export const VERSION = "1.1.10"\n'
      const bundleA = `${declaredSameVersion}export function convert() { return 1 }\n`
      const bundleB = `${declaredSameVersion}export function convert() { return 2 }\n`
      return [
        computeEnvHash({ ...baseInput, bundleHash: sha256Of(bundleA) }),
        computeEnvHash({ ...baseInput, bundleHash: sha256Of(bundleB) }),
      ]
    })
    stepSync('bundle の中身でハッシュが変わることを比べる', () => {
      expect(hashA).not.toBe(hashB)
    })
  })
})

const coverBlock = [
  '---',
  'theme: none',
  'title: テストデッキ',
  'canvasWidth: 960',
  '---',
  '',
  '# 表紙',
  '',
].join('\n')

const sectionBlock = [
  '---',
  'layout: section',
  'sectionNumber: "01"',
  '---',
  '',
  '# セクション',
  '',
].join('\n')

const detailBlock = [
  '---',
  'src: ./pages/detail.md',
  '---',
  '',
].join('\n')

const closingBlock = [
  '---',
  'layout: default',
  '---',
  '',
  '# まとめ',
  '',
].join('\n')

const extraBlock = [
  '---',
  'layout: default',
  '---',
  '',
  '# 追加ページ',
  '',
].join('\n')

function slideHashesOf(blocks: readonly string[]): readonly string[] {
  const parsed = parseSync(blocks.join(''), '/deck/slides.md')
  return parsed.slides.map((slide, index) =>
    computeSlideHash({ slideNumber: index + 1, blockRaw: slide.raw }))
}

const baseBlocks = [coverBlock, sectionBlock, detailBlock, closingBlock]

describe('computeSlideHash', () => {
  it('同一入力からは同一ハッシュを返す', async () => {
    await explains('スライドのハッシュを求める `computeSlideHash` のテストです。同じ内容の入力を 2 回渡した場合に、同じハッシュが返り、その形が 16 進数 64 桁であることを確認します。')
    const input = { slideNumber: 3, blockRaw: sectionBlock, bodyRaw: '# 本文\n' }
    const [first, second] = stepSync('同じ内容の入力から 2 回スライドのハッシュを求める', () => [computeSlideHash(input), computeSlideHash({ ...input })])
    stepSync('一致と 16 進数 64 桁の形を比べる', () => {
      expect(first).toBe(second)
      expect(first).toMatch(/^[\da-f]{64}$/)
    })
  })

  it('スライド自身のブロックが変わった場合は、ハッシュも変わる', async () => {
    await explains('スライドのハッシュを求める `computeSlideHash` のテストです。同じ番号で、ブロックの内容だけが違う入力を渡した場合に、違うハッシュが返ることを確認します。')
    const [sectionHash, closingHash] = stepSync('ブロックが違う 2 つの入力のハッシュを求める', () => [
      computeSlideHash({ slideNumber: 1, blockRaw: sectionBlock }),
      computeSlideHash({ slideNumber: 1, blockRaw: closingBlock }),
    ])
    stepSync('ブロックでハッシュが変わることを比べる', () => {
      expect(sectionHash).not.toBe(closingHash)
    })
  })

  it('src で分離した本文が変わった場合は、ハッシュも変わる', async () => {
    await explains('スライドのハッシュを求める `computeSlideHash` のテストです。ブロックが同じで、`bodyRaw`（`src` で分離した本文）だけが違う入力を渡した場合に、違うハッシュが返ることを確認します。')
    const [hashA, hashB] = stepSync('本文が違う 2 つの入力のハッシュを求める', () => [
      computeSlideHash({ slideNumber: 1, blockRaw: detailBlock, bodyRaw: '# A\n' }),
      computeSlideHash({ slideNumber: 1, blockRaw: detailBlock, bodyRaw: '# B\n' }),
    ])
    stepSync('本文でハッシュが変わることを比べる', () => {
      expect(hashA).not.toBe(hashB)
    })
  })

  it('raw の末尾の改行の数が違っても、同じハッシュを返す', async () => {
    await explains('スライドのハッシュを求める `computeSlideHash` のテストです。ブロックと本文の末尾に改行が余分にある場合でも、ない場合と同じハッシュが返ることを確認します。')
    // @slidev/parser の raw は末尾スライドだけ末尾改行を含む。正規化しないと
    // 「末尾に 1 枚追加」で直前のスライドがミスになる。
    const hashes = stepSync('末尾の改行が違う入力のハッシュを求める', () => ({
      blockWithNewlines: computeSlideHash({ slideNumber: 2, blockRaw: `${sectionBlock}\n\n` }),
      blockTrimmed: computeSlideHash({ slideNumber: 2, blockRaw: sectionBlock.trimEnd() }),
      bodyWithNewlines: computeSlideHash({ slideNumber: 2, blockRaw: detailBlock, bodyRaw: '# 本文\n\n' }),
      bodyTrimmed: computeSlideHash({ slideNumber: 2, blockRaw: detailBlock, bodyRaw: '# 本文' }),
    }))
    stepSync('末尾の改行の数でハッシュが変わらないことを比べる', () => {
      expect(hashes.blockWithNewlines).toBe(hashes.blockTrimmed)
      expect(hashes.bodyWithNewlines).toBe(hashes.bodyTrimmed)
    })
  })

  it('本文が存在しない場合（inline）と、本文が空文字の場合は、違うハッシュを返す', async () => {
    await explains('スライドのハッシュを求める `computeSlideHash` のテストです。`bodyRaw` を渡さない場合と、空文字を渡した場合で、違うハッシュが返ることを確認します。')
    const [inlineHash, emptyBodyHash] = stepSync('本文が存在しない入力と本文が空文字の入力のハッシュを求める', () => [
      computeSlideHash({ slideNumber: 1, blockRaw: detailBlock }),
      computeSlideHash({ slideNumber: 1, blockRaw: detailBlock, bodyRaw: '' }),
    ])
    stepSync('本文の有無でハッシュが変わることを比べる', () => {
      expect(inlineHash).not.toBe(emptyBodyHash)
    })
  })

  it('デッキ内の位置（スライド番号）が変わった場合は、ハッシュも変わる', async () => {
    await explains('スライドのハッシュを求める `computeSlideHash` のテストです。ブロックは同じで、スライド番号だけが違う入力を渡した場合に、ページ番号が描画に含まれるため、違うハッシュが返ることを確認します。')
    const [secondHash, thirdHash] = stepSync('スライド番号が違う 2 つの入力のハッシュを求める', () => [
      computeSlideHash({ slideNumber: 2, blockRaw: sectionBlock }),
      computeSlideHash({ slideNumber: 3, blockRaw: sectionBlock }),
    ])
    stepSync('スライド番号でハッシュが変わることを比べる', () => {
      expect(secondHash).not.toBe(thirdHash)
    })
  })
})

describe('slides.md の構成変更と slideHash', () => {
  it('末尾にスライドを追加した場合は、既存のスライドのハッシュが変わらない', async () => {
    await explains('`slides.md` の構成を変えたときのスライドのハッシュのテストです。末尾へ 1 枚追加した場合は、枚数が 1 つ増え、既存のスライドのハッシュがすべて同じであることを確認します。')
    const [before, after] = stepSync('末尾に 1 枚追加する前後のスライドのハッシュを求める', () => [slideHashesOf(baseBlocks), slideHashesOf([...baseBlocks, extraBlock])])
    stepSync('枚数と既存のスライドのハッシュを比べる', () => {
      expect(after).toHaveLength(before.length + 1)
      expect(after.slice(0, before.length)).toStrictEqual(before)
    })
  })

  it('途中にスライドを挿入した場合は、挿入位置より前のハッシュは変わらず、後ろはすべて変わる', async () => {
    await explains('`slides.md` の構成を変えたときのスライドのハッシュのテストです。途中へ 1 枚挿入した場合は、前の 2 枚のハッシュが同じで、後ろの 2 枚は位置がずれるため変わることを確認します。')
    const [before, after] = stepSync('途中に 1 枚挿入する前後のスライドのハッシュを求める', () => [
      slideHashesOf(baseBlocks),
      slideHashesOf([coverBlock, sectionBlock, extraBlock, detailBlock, closingBlock]),
    ])
    stepSync('挿入位置の前後のハッシュを比べる', () => {
      expect(after.slice(0, 2)).toStrictEqual(before.slice(0, 2))
      // detail / closing は位置がシフトしたので別ハッシュ（= 再変換対象）。
      expect(after[3]).not.toBe(before[2])
      expect(after[4]).not.toBe(before[3])
    })
  })

  it('途中のスライドを削除した場合は、削除位置より前のハッシュは変わらず、後ろはすべて変わる', async () => {
    await explains('`slides.md` の構成を変えたときのスライドのハッシュのテストです。途中の 1 枚を削除した場合に、先頭のハッシュが同じで、後ろの 2 枚は位置がずれるため変わることを確認します。')
    const [before, after] = stepSync('途中の 1 枚を削除する前後のスライドのハッシュを求める', () => [
      slideHashesOf(baseBlocks),
      slideHashesOf([coverBlock, detailBlock, closingBlock]),
    ])
    stepSync('削除位置の前後のハッシュを比べる', () => {
      expect(after[0]).toBe(before[0])
      expect(after[1]).not.toBe(before[2])
      expect(after[2]).not.toBe(before[3])
    })
  })

  it('スライドを並べ替えた場合は、位置が変わらないスライドのハッシュは変わらない', async () => {
    await explains('`slides.md` の構成を変えたときのスライドのハッシュのテストです。中の 2 枚を入れ替えた場合に、先頭と末尾のハッシュが同じで、入れ替えた 2 枚だけが変わることを確認します。')
    const [before, after] = stepSync('中の 2 枚を入れ替える前後のスライドのハッシュを求める', () => [
      slideHashesOf(baseBlocks),
      slideHashesOf([coverBlock, detailBlock, sectionBlock, closingBlock]),
    ])
    stepSync('入れ替えた 2 枚だけが変わることを比べる', () => {
      expect(after[0]).toBe(before[0])
      expect(after[3]).toBe(before[3])
      expect(after[1]).not.toBe(before[1])
      expect(after[2]).not.toBe(before[2])
    })
  })

  it('コードフェンスの中の --- は、スライドの区切りとして扱わない', async () => {
    await explains('`slides.md` の構成を変えたときのスライドのハッシュのテストです。コードフェンスの中に `---` がある場合でも、スライドが 3 枚のまま分解され、フェンス内を編集したスライドだけハッシュが変わることを確認します。')
    const fencedBlock = [
      '---',
      'layout: default',
      '---',
      '',
      '# コード例',
      '',
      '```md',
      '---',
      'layout: cover',
      '---',
      '',
      'フェンス内の区切り',
      '```',
      '',
    ].join('\n')
    const [hashes, edited] = stepSync('フェンス内を編集する前後のスライドのハッシュを求める', () => [
      slideHashesOf([coverBlock, fencedBlock, closingBlock]),
      slideHashesOf([
        coverBlock,
        fencedBlock.replace('フェンス内の区切り', 'フェンス内の区切り（編集）'),
        closingBlock,
      ]),
    ])
    stepSync('3 枚のまま編集したスライドだけが変わることを比べる', () => {
      expect(hashes).toHaveLength(3)
      // フェンス内の変更は当該スライドだけを無効化する（分解が崩れていれば枚数が増える）。
      expect(edited).toHaveLength(3)
      expect(edited[0]).toBe(hashes[0])
      expect(edited[1]).not.toBe(hashes[1])
      expect(edited[2]).toBe(hashes[2])
    })
  })
})
