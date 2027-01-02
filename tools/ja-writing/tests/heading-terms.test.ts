/**
@module-tag component
*/
import { rm } from 'node:fs/promises'
import path from 'node:path'
import type { TextlintResult } from '@textlint/types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../living-docs/src/vitest/step.ts'
import { missingMessage, VERSION_FILE } from '../src/resources.ts'
import { missingTermsOf } from '../src/rules/heading-terms/detect.ts'
import { createRule, defaultSource, RESOURCE } from '../src/rules/heading-terms/rule.ts'
import type { Source } from '../src/rules/heading-terms/rule.ts'
import { LABELS_FILE, hasWord, openTerms, TEXT_FILE } from '../src/rules/heading-terms/terms.ts'
import type { Terms } from '../src/rules/heading-terms/terms.ts'
import issueTerms from './fixtures/issue-1039-terms.json' with { type: 'json' }
import { explains } from './helpers/explains.ts'
import { testFeature } from './helpers/test-feature.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

testFeature('JA_WRITING-COMMAND-LINT')

// 比べる先の一覧の代わり。項目名の一覧と本文の一覧を、小さい文字列で持つ
function termsOf(labels: readonly string[], text: readonly string[]): Terms {
  const set = new Set(labels)
  const joined = labels.join('\n')
  const body = text.join('\n')
  return {
    isLabel: name => set.has(name),
    inLabels: part => joined.includes(part),
    inText: part => body.includes(part),
  }
}

const TERMS = termsOf(
  ['状態', 'パス', '失敗', 'スキップ', 'テスト', 'すべて', 'ケース', '形', '側', '復元', '設定'],
  ['失敗したすべてのテストを表示する。', 'クラスターを復元する。'],
)

function lintWith(source: Readonly<Source>, text: string): Promise<TextlintResult> {
  const descriptor = createTextlintKernelDescriptor({ testName: 'heading-terms', testRuleDefinition: createRule(source) })
  return createTestLinter(descriptor).lintText(text, '.md')
}

describe('missingTermsOf', () => {
  it('規則「項目名の造語」の悪い例と造語の例は検出し、良い例は検出しない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。Issue #1039 の 14 語のうち、規則の悪い例 5 語と Issue の造語の例 4 語だけが、一覧に無い語として返ることを確認します。14 語は `fixtures/issue-1039-terms.json` にあります。')
    const { bad, good } = issueTerms
    const names = givenStepSync('規則の悪い例と造語の例と良い例の 14 語がある', () => [...bad, ...good])
    const results = await whenStep('14 語を調べる', () => Promise.all(names.map(async name => [name, await missingTermsOf(name, TERMS)])))
    thenStepSync('一覧に無い語が期待どおりになる', () => {
      expect(results).toEqual([...bad.map(name => [name, [name]]), ...good.map(name => [name, []])])
    })
  })

  it('先頭の番号を外し、コロンの前後を別の項目名として調べる', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。先頭の番号を外し、「:」と「：」の前後を別々に調べ、英字だけの部分は調べないことを確認します。')
    const names = givenStepSync('番号とコロンを含む項目名がある', () => ['1. 状態: 失敗', '2.a 使う側', 'Step 2：使う側', 'README'])
    const results = await whenStep('番号とコロンを含む項目名を調べる', () => Promise.all(names.map(name => missingTermsOf(name, TERMS))))
    thenStepSync('一覧に無い語が期待どおりになる', () => {
      expect(results).toEqual([[], ['使う側'], ['使う側'], []])
    })
  })

  it('複合語は、構成語がそれぞれ項目名の一覧にあれば検出しない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。名詞の続く複合語を 1 つの文節にまとめ、全体が一覧に無くても構成語がすべて一覧にあれば検出せず、無い構成語があれば複合語を返すことを確認します。')
    const names = givenStepSync('2 つの複合語がある', () => ['テスト状態', 'テスト置き場'])
    const results = await whenStep('2 つの複合語を調べる', () => Promise.all(names.map(name => missingTermsOf(name, TERMS))))
    thenStepSync('一覧に無い語が期待どおりになる', () => {
      expect(results).toEqual([[], ['テスト置き場']])
    })
  })

  it('サ変名詞に係る「の」は「を」に替えた形も本文から探し、英字の語は調べない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。「クラスターの復元」は本文の「クラスターを復元」で検出せず、英字の語に係る組と、英字だけの語と、記号だけの項目名は調べないことを確認します。')
    const names = givenStepSync('4 つの項目名がある', () => ['クラスターの復元', 'kubectl の設定', 'Composition API とは', '→'])
    const results = await whenStep('4 つの項目名を調べる', () => Promise.all(names.map(name => missingTermsOf(name, TERMS))))
    thenStepSync('一覧に無い語が期待どおりになる', () => {
      expect(results).toEqual([[], [], [], []])
    })
  })

  it('名詞から係る組は、2 字以上の語がどちらも本文にあれば検出しない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。「計算をキャッシュ」のように組が本文に無くても、2 字以上の語がどちらも本文にある場合は検出しないことを確認します。')
    const terms = givenStepSync('本文の一覧だけがある', () => termsOf([], ['計算の結果をキャッシュする。', '全体の大きさと形。', '使う。', 'クライアント側。']))
    const missing = await whenStep('項目名を調べる', () => missingTermsOf('計算をキャッシュ', terms))
    thenStepSync('一覧に無い語が 1 件も返らない', () => {
      expect(missing).toEqual([])
    })
  })

  it('1 字の語と動詞から係る組は、語が本文にあっても組のまま探して検出する', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。「全体の形」と「使う側」は、語が本文にあっても組が無いため検出することを確認します。')
    const terms = givenStepSync('本文の一覧だけがある', () => termsOf([], ['計算の結果をキャッシュする。', '全体の大きさと形。', '使う。', 'クライアント側。']))
    const results = await whenStep('2 つの項目名を調べる', () => Promise.all(['全体の形', '使う側'].map(name => missingTermsOf(name, terms))))
    thenStepSync('一覧に無い語が期待どおりになる', () => {
      expect(results).toEqual([['全体の形'], ['使う側']])
    })
  })

  it('接続助詞と副詞と読点でつながる組は、項目名の語の組でないため調べない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。「クリックしても更新されない」のように節や副詞や読点でつながる組は、本文に無くても検出しないことを確認します。')
    const terms = givenStepSync('項目名の一覧だけがある', () => termsOf(['クリック', '更新', '試す', 'サイト', 'ドメイン', '新しい'], []))
    const results = await whenStep('3 つの項目名を調べる', () => Promise.all(['クリックしても更新されない', 'すぐ試す', 'サイト、新しいドメイン'].map(name => missingTermsOf(name, terms))))
    thenStepSync('一覧に無い語が期待どおりになる', () => {
      expect(results).toEqual([[], [], ['新しいドメイン']])
    })
  })

  it('項目名の全体が項目名の一覧にあれば、文節の組を調べない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。項目名の全体が一覧にある場合は、本文に組が無くても検出しないことを確認します。')
    const isInText = givenStepSync('本文を探すと必ず外れる一覧がある', () => vi.fn(() => false))
    const missing = await whenStep('一覧にある項目名を調べる', () => missingTermsOf('使う側', { ...termsOf(['使う側'], []), inText: isInText }))
    thenStepSync('結果が空で、本文を 1 回も探さない', () => {
      expect(missing).toEqual([])
      expect(isInText).not.toHaveBeenCalled()
    })
  })
})

describe('hasWord', () => {
  it('漢字とカタカナで終わる語は、語の途中で終わる一致を数えない', async () => {
    await explains('一覧の文字列を探す `hasWord` のテストです。「全体の形」が「全体の形式」の中にしか無い場合と、「キャッシュ」が「キャッシュライン」の中にしか無い場合は、一致としないことを確認します。')
    const cases = givenStepSync('語と、語を含む文字列の 4 つの組がある', (): [string, string][] => [
      ['列全体の形式が決まる', '全体の形'],
      ['列全体の形が決まる', '全体の形'],
      ['キャッシュラインの大きさ', 'キャッシュ'],
      ['結果をキャッシュする', 'キャッシュ'],
    ])
    const results = whenStepSync('4 つの語を探す', () => cases.map(([text, word]) => hasWord(text, word)))
    thenStepSync('一致の有無が期待どおりになる', () => {
      expect(results).toEqual([false, true, false, true])
    })
  })
})

describe('openTerms', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('導入先の 2 つの一覧を読み、項目名の一致と部分の一致と本文の一致を返す', async () => {
    await explains('一覧を読む `openTerms` のテストです。導入先の項目名の一覧と本文の一覧を読み、項目名の全体の一致・項目名の一部の一致・本文の一部の一致を返し、同じ導入先は 1 度だけ読むことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    await givenStep('2 つの一覧がある', async () => {
      await writeIn(created, LABELS_FILE, '状態\nテストの結果\n')
      await writeIn(created, TEXT_FILE, 'クラスターを復元する。\n')
    })
    const terms = whenStepSync('一覧を読む', () => openTerms(created))
    thenStepSync('3 つの一致が期待どおりになる', () => {
      expect([terms.isLabel('状態'), terms.isLabel('テスト'), terms.inLabels('テスト'), terms.inLabels('置き場')]).toEqual([true, false, true, false])
      expect([terms.inText('クラスターを復元'), terms.inText('使う側')]).toEqual([true, false])
      expect(openTerms(created)).toBe(terms)
    })
  })
})

describe('heading-terms', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('一覧に無い語を含む見出しと表のセルと箇条書きの太字を、その位置に報告する', async () => {
    await explains('規則 `heading-terms` のテストです。見出し・表のセル・箇条書きの先頭の太字のうち、一覧に無い語を含むものだけを、その位置に報告し、段落の文は調べないことを確認します。')
    const text = givenStepSync('一覧に無い語を含む Markdown の文書がある', () => ['# 状態', '', '## 全体の形', '', '| 合否 | 状態 |', '|:---|:---|', '', '- **使う側**: 説明の文', '- **失敗**: 失敗の説明', ''].join('\n'))
    const result = await whenStep('文書に規則を適用する', () => lintWith({ root: '/terms', open: () => TERMS }, text))
    thenStepSync('報告の位置と文言が期待どおりになる', () => {
      expect(result.messages.map(message => [message.loc.start.line, message.range, message.message])).toEqual([
        [3, [6, 13], 'The item name "全体の形" uses words not found in the reference documents: "全体の形". Use a term that those documents use.'],
        [5, [15, 20], 'The item name "合否" uses words not found in the reference documents: "合否". Use a term that those documents use.'],
        [8, [42, 49], 'The item name "使う側" uses words not found in the reference documents: "使う側". Use a term that those documents use.'],
      ])
    })
  })

  it('一覧が導入されていないと、導入の手順を文書全体に 1 回だけ報告する', async () => {
    await explains('規則 `heading-terms` のテストです。比べる先の一覧が導入されていない場合に、一覧を読まずに、導入のコマンドを示す文を 1 件だけ報告することを確認します。')
    const open = givenStepSync('一覧を返す読み手がある', () => vi.fn(() => TERMS))
    const result = await whenStep('一覧の無い状態で文書に規則を適用する', () => lintWith({ root: undefined, open }, '# 合否\n\n## 使う側\n'))
    thenStepSync('一覧を読まず、導入の手順を 1 件だけ報告する', () => {
      expect(open).not.toHaveBeenCalled()
      expect(result.messages.map(message => message.message)).toEqual([missingMessage('The reference list for item names', RESOURCE)])
    })
  })

  it('項目名の無い文書では、一覧を読まずに何も報告しない', async () => {
    await explains('規則 `heading-terms` のテストです。段落だけの文書で、一覧を読まず、何も報告しないことを確認します。')
    const open = givenStepSync('一覧を返す読み手がある', () => vi.fn(() => TERMS))
    const result = await whenStep('段落だけの文書に規則を適用する', () => lintWith({ root: undefined, open }, '説明の文。\n'))
    thenStepSync('一覧を読まず、報告が 1 件も返らない', () => {
      expect(open).not.toHaveBeenCalled()
      expect(result.messages).toEqual([])
    })
  })

  it('既定の読み手は、XDG_CACHE_HOME の下の導入の終わった一覧を導入先にする', async () => {
    await explains('既定の読み手 `defaultSource` のテストです。`XDG_CACHE_HOME` の下に版の目印のある一覧が存在する場合に、その場所を導入先として返し、そこから一覧を読むことを確認します。')
    const created = await temporaryDirectory()
    const root = path.join(created, 'pecot', 'ja-writing', RESOURCE)
    try {
      await givenStep('導入の終わった一覧がある', async () => {
        await writeIn(root, VERSION_FILE, '1\n')
        await writeIn(root, LABELS_FILE, '状態\n')
        await writeIn(root, TEXT_FILE, '')
        vi.stubEnv('XDG_CACHE_HOME', created)
      })
      const opened = whenStepSync('既定の読み手から一覧を読む', () => defaultSource.open(root))
      thenStepSync('導入先と読んだ一覧が期待どおりになる', () => {
        expect(defaultSource.root).toBe(root)
        expect(opened.isLabel('状態')).toBe(true)
      })
    }
    finally {
      await rm(created, { recursive: true, force: true })
    }
  })
})
