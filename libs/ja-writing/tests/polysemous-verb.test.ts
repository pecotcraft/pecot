import { rm } from 'node:fs/promises'
import path from 'node:path'
import type { TextlintRuleModule } from '@textlint/types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { step, stepSync } from '../../interface-spec/src/vitest/step.ts'
import { rules, rulesConfig } from '../index.ts'
import { missingMessage, VERSION_FILE } from '../lib/resources.ts'
import { createRule as createOmittedArgumentRule } from '../lib/rules/no-omitted-argument/rule.ts'
import { createRule, defaultAnalyzer, headOf, KNP, sensesText, WORDNET } from '../lib/rules/no-polysemous-verb/rule.ts'
import { INDEX_FILE, openWordNet, wordNetOf } from '../lib/rules/no-polysemous-verb/wordnet.ts'
import { shareParse } from '../lib/text/knp.ts'
import { explains } from './helpers/explains.ts'
import { lintPolysemous, polysemousAnalyzer, verbOfMessage } from './helpers/polysemous.ts'
import { fixture, recordedAnalyzer } from './helpers/recorded.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

const SECOND = 'Its senses are listed in the report on line'

// 境界の文の KNP の出力から、番号の文を取り出し、1 番の文にする
function firstSentenceOf(id: number): string {
  const block = fixture('verbs-boundary.knp').split(/^(?=# S-ID:)/mu).find(item => item.startsWith(`# S-ID:${String(id)} `))
  if (block === undefined) throw new Error(`記録に S-ID:${String(id)} がありません`)
  return block.replace(`# S-ID:${String(id)} `, '# S-ID:1 ')
}

describe('no-polysemous-verb', () => {
  it('規則の例のうち、悪い例の動詞だけを、語義の数と日本語の定義を添えて元の表記の位置に報告する', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。規則「多義的な動詞の使用」の悪い例 4 文と良い例 4 文を、記録した KNP の出力と日本語 WordNet で確かめ、悪い例の 7 つの動詞だけを報告することを確認します。')
    const text = fixture('verbs.md')
    const result = await step('記録した解析結果で規則の例に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp'), text))
    stepSync('報告の行と動詞と位置の表記を比べる', () => {
      expect(result.messages.map(message => [message.loc.start.line, verbOfMessage(message.message), text.slice(...message.range)])).toEqual([
        [5, '入れる', '入れて'],
        [6, 'やめる', 'やめて'],
        [7, '書く', '書いた'],
        [7, '見る', '見る'],
        [8, '作る', '作る'],
        [8, '持つ', '持た'],
        [8, '置ける', '置け'],
      ])
    })
    stepSync('語義の数と、別の見出しで検索したときの見出しを比べる', () => {
      expect(result.messages.map(message => message.message.split(': 1. ', 1)[0])).toEqual([
        'The verb "入れる" has 14 senses in Japanese WordNet',
        'The verb "やめる" has 19 senses in Japanese WordNet (entries: 止める, 辞める)',
        'The verb "書く" has 9 senses in Japanese WordNet',
        'The verb "見る" has 18 senses in Japanese WordNet',
        'The verb "作る" has 21 senses in Japanese WordNet',
        'The verb "持つ" has 18 senses in Japanese WordNet',
        'The verb "置ける" has 10 senses in Japanese WordNet (entry: 置く)',
      ])
      expect(result.messages.at(0)?.message).toMatch(/: 1\. .+ \[synonyms: .+ \(\d+\)/u)
    })
  })

  it('補助動詞・複合辞・かぎ括弧の 1 語・連用形の名詞・副詞を除き、2 件目からは最初の報告の行を示す', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。補助動詞や複合辞などの検出の境界の文で、対象外の語を報告しないことを確認します。同じ動詞の 2 件目からは、語義の一覧の代わりに最初の報告の行を示すことも確認します。')
    const text = fixture('verbs-boundary.md')
    const result = await step('記録した解析結果で境界の文に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs-boundary.knp'), text))
    stepSync('報告の行と動詞と位置の表記を比べる', () => {
      expect(result.messages.map(message => [message.loc.start.line, verbOfMessage(message.message), text.slice(...message.range)])).toEqual([
        [3, '見る', '見て'],
        [3, '見る', '見て'],
        [3, 'やめる', 'やめて'],
        [5, 'チェックする', 'チェック'],
        [5, '置ける', '置ける'],
        [7, '書く', '書く'],
        [7, '調べる', '調べる'],
        [9, '調べる', '調べる'],
        [9, '直す', '直す'],
        [9, '続ける', '続けて'],
        [13, '見る', '見る'],
      ])
    })
    stepSync('2 件目からの報告の文を比べる', () => {
      expect(result.messages.filter(message => message.message.includes(SECOND)).map(message => message.message)).toEqual([
        `The verb "見る" has 18 senses in Japanese WordNet. ${SECOND} 3.`,
        `The verb "調べる" has 11 senses in Japanese WordNet. ${SECOND} 7.`,
        `The verb "見る" has 18 senses in Japanese WordNet. ${SECOND} 3.`,
      ])
    })
  })

  it('KNP と日本語 WordNet が導入されていないと、それぞれの導入の手順を文書全体に 1 回だけ報告する', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。KNP と日本語 WordNet が導入されていない場合に、解析せずに、資源ごとに導入のコマンドを示す文を 1 件だけ報告することを確認します。')
    const parse = vi.fn(() => Promise.resolve(''))
    const none = await step('どちらも無い解析器で文書に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp', { knp: undefined, wordNet: undefined, parse }), '見る。\n\n作る。\n'))
    const noWordNet = await step('WordNet だけが無い解析器で文書に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp', { wordNet: undefined, parse }), '見る。\n'))
    stepSync('報告の文を比べる', () => {
      expect(parse).not.toHaveBeenCalled()
      expect(none.messages.map(message => message.message)).toEqual([missingMessage('KNP', KNP), missingMessage('Japanese WordNet', WORDNET)])
      expect(noWordNet.messages.map(message => message.message)).toEqual([missingMessage('Japanese WordNet', WORDNET)])
    })
  })

  it('対象の文が無い文書では、KNP を呼ばずに何も報告しない', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。コードのブロックだけの文書で、解析器を呼ばず、何も報告しないことを確認します。')
    const parse = vi.fn(() => Promise.resolve(''))
    const result = await step('コードのブロックだけの文書に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp', { parse }), '```sh\nls\n```\n'))
    stepSync('報告が無いことを比べる', () => {
      expect(parse).not.toHaveBeenCalled()
      expect(result.messages).toEqual([])
    })
  })

  it('KNP が解析できなかった文は、文全体の位置に確認を促す文言で報告する', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。KNP の出力にその文の結果が存在しない場合に、文全体の位置へ動詞の確認を促す文言を報告することを確認します。')
    const result = await step('結果を返さない解析器で文書に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp', { parse: () => Promise.resolve('') }), '前置き。見る。\n'))
    stepSync('報告の位置と文言を比べる', () => {
      expect(result.messages.map(message => [message.range, message.message])).toEqual([
        [[0, 4], 'KNP could not parse this sentence. Check its verbs yourself.'],
        [[4, 7], 'KNP could not parse this sentence. Check its verbs yourself.'],
      ])
    })
  })

  it('KNP の出力の語が元の文とそろわないときは、文全体の位置に報告する', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。KNP の出力の語をつないだ文字列が元の文と一致しない場合に、文全体の位置へ報告することを確認します。')
    const parse = vi.fn(() => Promise.resolve(firstSentenceOf(2)))
    const result = await step('別の文の解析結果を返す解析器で文書に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp', { parse }), 'ログを見ていた件。\n'))
    stepSync('報告の位置を比べる', () => {
      expect(result.messages.map(message => message.range)).toEqual([[0, 9]])
    })
  })

  it('150 字のインラインコードと、空白で並べた 45 字のインラインコード 3 つを含む文でも、動詞を元の表記の位置に報告する', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。長いインラインコードを含む文を、実際の KNP の記録で確かめ、「解析できなかった文」の報告をせずに、動詞「見る」の位置へ報告することを確認します。')
    const text = fixture('long-code.md')
    const result = await step('記録した解析結果で長いインラインコードの文に規則を適用する', () => lintPolysemous(polysemousAnalyzer('long-code.knp'), text))
    stepSync('報告の行と動詞と位置の表記を比べる', () => {
      expect(result.messages.map(message => [message.loc.start.line, verbOfMessage(message.message), text.slice(...message.range)])).toEqual([
        [3, '見る', '見る'],
        [5, '見る', '見る'],
      ])
    })
  })

  it('辞書に無い漢字・カタカナ・漢数字などの長い並びを含む文でも、動詞を元の表記の位置に報告する', async () => {
    await explains('実際の KNP の記録で、規則 `no-polysemous-verb` を確かめるテストです。Juman++ が 128 バイトを超える 1 つの形態素にする並びを含む 5 つの文で、「解析できなかった文」の報告をせず、動詞「見る」の位置へ報告することを確認します。')
    const text = fixture('long-kanji.md')
    const result = await step('記録した解析結果で長い文字の並びの文に規則を適用する', () => lintPolysemous(polysemousAnalyzer('long-kanji.knp'), text))
    stepSync('報告の行と位置と表記を比べる', () => {
      expect(result.messages.map(message => [message.loc.start.line, message.loc.start.column, text.slice(...message.range)])).toEqual([
        [3, 102, '見る'],
        [5, 62, '見る'],
        [7, 72, '見る'],
        [9, 102, '見る'],
        [11, 52, '見る'],
      ])
    })
  })
})

describe('no-polysemous-verb の 2 件目の報告', () => {
  it('同じ表記の動詞でも検索した見出しの組が異なると、2 件目にも語義の一覧を記載する', async () => {
    await explains('規則 `no-polysemous-verb` のテストです。同じ「やめる」でも、KNP の代表表記の候補が文によって異なる場合に、2 件目の報告にも語義の一覧を記載することを確認します。')
    const original = firstSentenceOf(4)
    const narrowed = original.replace('# S-ID:1 ', '# S-ID:2 ').replace(/(<用言代表表記:止める\/やめる~テ形\+いる\/いる)[^>]*>/u, '$1>')
    const parse = vi.fn(() => Promise.resolve(original + narrowed))
    const result = await step('候補の異なる 2 文の解析結果で文書に規則を適用する', () => lintPolysemous(polysemousAnalyzer('verbs.knp', { parse }), '手順をやめている。\n\n手順をやめている。\n'))
    stepSync('2 つの報告の文の先頭を比べる', () => {
      expect(result.messages.map(message => message.message.split(': 1. ', 1)[0])).toEqual([
        'The verb "やめる" has 19 senses in Japanese WordNet (entries: 止める, 辞める)',
        'The verb "やめる" has 16 senses in Japanese WordNet (entry: 止める)',
      ])
    })
  })
})

describe('sensesText', () => {
  it('語義ごとに定義と同義語を並べ、定義と同義語の無い語義もその旨を示す', async () => {
    await explains('語義の一覧の文を作る `sensesText` のテストです。同義語を語義の数の少ない順に並べ、動詞自身の見出しを除き、定義と同義語の無い語義に `(no definition)` と `none` を示すことを確認します。')
    const wordNet = wordNetOf({
      senses: { '見る': ['a', 'b'], '眺める': ['a'], '確認+する': ['a', 'c'] },
      synsets: { a: { definition: '目で知覚する', lemmas: ['見る', '確認+する', '眺める'] }, b: { definition: ' ', lemmas: ['見る'] } },
    })
    stepSync('語義の一覧の文を比べる', () => {
      expect(sensesText(wordNet, ['a', 'b', 'x'], ['見る']).split('; ')).toEqual([
        '1. 目で知覚する [synonyms: 眺める (1), 確認する (2)]',
        '2. (no definition) [synonyms: none]',
        '3. (no definition) [synonyms: none]',
      ])
    })
  })
})

describe('headOf', () => {
  it('動詞の見出しと異なる見出しで語義を得たときだけ、検索した見出しを示す', async () => {
    await explains('報告の文の先頭を作る `headOf` のテストです。動詞の見出しで語義を得たときは見出しを示さず、異なる見出しが 1 つなら `entry`、複数なら `entries` で示すことを確認します。')
    stepSync('報告の文の先頭を比べる', () => {
      expect(headOf('見る', ['見る'], 18)).toBe('The verb "見る" has 18 senses in Japanese WordNet')
      expect(headOf('置ける', ['置く'], 10)).toBe('The verb "置ける" has 10 senses in Japanese WordNet (entry: 置く)')
      expect(headOf('チェックする', ['チェック+する'], 12)).toBe('The verb "チェックする" has 12 senses in Japanese WordNet')
      expect(headOf('やめる', ['止める', '辞める'], 19)).toBe('The verb "やめる" has 19 senses in Japanese WordNet (entries: 止める, 辞める)')
    })
  })
})

describe('no-polysemous-verb の defaultAnalyzer', () => {
  let directory: string | undefined

  afterEach(async () => {
    vi.unstubAllEnvs()
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('XDG_CACHE_HOME の下に導入の終わった KNP と日本語 WordNet があると、その場所を導入先とし、索引を読む', async () => {
    await explains('既定の解析器 `defaultAnalyzer` のテストです。`XDG_CACHE_HOME` の下に導入の終わった資源が存在する場合に、その場所を導入先として返し、索引から語義を読むことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const knp = path.join(created, 'pecot', 'ja-writing', 'knp')
    const wordNet = path.join(created, 'pecot', 'ja-writing', 'wordnet')
    await step('導入の終わった KNP と日本語 WordNet の場所を用意する', async () => {
      await writeIn(knp, VERSION_FILE, '1\n')
      await writeIn(wordNet, VERSION_FILE, '1\n')
      await writeIn(wordNet, INDEX_FILE, JSON.stringify({ senses: { 見る: ['a'] }, synsets: { a: { definition: '目で知覚する', lemmas: ['見る'] } } }))
      vi.stubEnv('XDG_CACHE_HOME', created)
    })
    stepSync('導入先と、索引から読んだ語義を比べる', () => {
      expect([defaultAnalyzer.knp, defaultAnalyzer.wordNet]).toEqual([knp, wordNet])
      const index = defaultAnalyzer.openWordNet(wordNet)
      expect([index.sensesOf('見る'), index.sensesOf('作る'), index.synsetOf('a')?.definition]).toEqual([['a'], [], '目で知覚する'])
    })
  })

  it('索引の形が違うと、導入先を示すエラーにする', async () => {
    await explains('日本語 WordNet の索引を読む `openWordNet` のテストです。`verbs.json` に `senses` と `synsets` が無い場合に、導入先を含むエラーで終わることを確認します。')
    const created = await temporaryDirectory()
    directory = created
    await step('形の違う索引を用意する', () => writeIn(created, INDEX_FILE, '{"verbs":{}}'))
    stepSync('索引を読み、エラーを比べる', () => {
      expect(() => openWordNet(created)).toThrow(`verbs.json in ${created} is not a WordNet index`)
    })
  })
})

describe('preset', () => {
  it('3 つの規則（no-omitted-argument・heading-terms・no-polysemous-verb）を持ち、設定が無くても有効にする', async () => {
    await explains('textlint のプリセットのテストです。`rules` と `rulesConfig` が、3 つの規則を持ち、設定が無くても有効にすることを確認します。')
    stepSync('プリセットの規則と設定を比べる', () => {
      expect(Object.keys(rules)).toEqual(['no-omitted-argument', 'heading-terms', 'no-polysemous-verb'])
      expect(rulesConfig).toEqual({ 'no-omitted-argument': true, 'heading-terms': true, 'no-polysemous-verb': true })
    })
  })

  it('2 つの規則で 1 つの文書を確かめると、KNP の解析は 1 回だけ動き、両方の規則が報告する', async () => {
    await explains('KNP の解析を共有する `shareParse` を、プリセットの 2 つの規則に渡すテストです。同じ文書を 2 つの規則で確かめた場合に、解析の関数が 1 回だけ呼ばれ、両方の規則が同じ解析結果から報告することを確認します。')
    const parse = vi.fn(() => Promise.resolve(fixture('verbs-boundary.knp')))
    const shared = shareParse(parse)
    const rulesUnderTest: { ruleId: string, rule: TextlintRuleModule }[] = [
      { ruleId: 'no-omitted-argument', rule: createOmittedArgumentRule(recordedAnalyzer({ parse: shared })) },
      { ruleId: 'no-polysemous-verb', rule: createRule(polysemousAnalyzer('verbs-boundary.knp', { parse: shared })) },
    ]
    const descriptor = createTextlintKernelDescriptor({ testName: 'preset', testRuleDefinition: { rules: rulesUnderTest } })
    const result = await step('2 つの規則で境界の文を確かめる', () => createTestLinter(descriptor).lintText(fixture('verbs-boundary.md'), '.md'))
    stepSync('解析の回数と、報告した規則を比べる', () => {
      expect(parse).toHaveBeenCalledTimes(1)
      expect(new Set(result.messages.map(message => message.ruleId))).toEqual(new Set(['no-polysemous-verb']))
      expect(result.messages).toHaveLength(11)
    })
  })
})
