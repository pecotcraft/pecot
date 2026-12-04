import { rm } from 'node:fs/promises'
import path from 'node:path'
import type { TextlintResult } from '@textlint/types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { step, stepSync } from '../../interface-spec/src/vitest/step.ts'
import { missingMessage, VERSION_FILE } from '../lib/resources.ts'
import { missingTermsOf } from '../lib/rules/heading-terms/detect.ts'
import { createRule, defaultSource, RESOURCE } from '../lib/rules/heading-terms/rule.ts'
import type { Source } from '../lib/rules/heading-terms/rule.ts'
import { LABELS_FILE, openTerms, TEXT_FILE } from '../lib/rules/heading-terms/terms.ts'
import type { Terms } from '../lib/rules/heading-terms/terms.ts'
import { explains } from './helpers/explains.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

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
  it('規則 2 の悪い例と造語の例は検出し、良い例は検出しない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。Issue #1039 の 14 語のうち、規則 2 の悪い例と「入口」「使う側」「読むところ」「全体の形」だけが、一覧に無い語として返ることを確認します。')
    const bad = ['合否', '通った', '落ちた', '飛ばした', '落ちたケース', '入口', '使う側', '読むところ', '全体の形']
    const good = ['状態', 'パス', '失敗', 'スキップ', '失敗したすべてのテスト']
    const results = await step('14 語を調べる', () => Promise.all([...bad, ...good].map(async name => [name, await missingTermsOf(name, TERMS)])))
    stepSync('一覧に無い語を比べる', () => {
      expect(results).toEqual([
        ['合否', ['合否']],
        ['通った', ['通った']],
        ['落ちた', ['落ちた']],
        ['飛ばした', ['飛ばした']],
        ['落ちたケース', ['落ちたケース']],
        ['入口', ['入口']],
        ['使う側', ['使う側']],
        ['読むところ', ['読むところ']],
        ['全体の形', ['全体の形']],
        ['状態', []],
        ['パス', []],
        ['失敗', []],
        ['スキップ', []],
        ['失敗したすべてのテスト', []],
      ])
    })
  })

  it('先頭の番号を外し、コロンの前後を別の項目名として調べる', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。先頭の番号を外し、「:」と「：」の前後を別々に調べ、英字だけの部分は調べないことを確認します。')
    const results = await step('番号とコロンを含む項目名を調べる', () => Promise.all(['1. 状態: 失敗', '2.a 入口', 'Step 2：入口', 'README'].map(name => missingTermsOf(name, TERMS))))
    stepSync('一覧に無い語を比べる', () => {
      expect(results).toEqual([[], ['入口'], ['入口'], []])
    })
  })

  it('複合語は、構成語がそれぞれ項目名の一覧にあれば検出しない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。名詞の続く複合語を 1 つの文節にまとめ、全体が一覧に無くても構成語がすべて一覧にあれば検出せず、無い構成語があれば複合語を返すことを確認します。')
    const results = await step('2 つの複合語を調べる', () => Promise.all(['テスト状態', 'テスト入口'].map(name => missingTermsOf(name, TERMS))))
    stepSync('一覧に無い語を比べる', () => {
      expect(results).toEqual([[], ['テスト入口']])
    })
  })

  it('サ変名詞に係る「の」は「を」に替えた形も本文から探し、英字の語は調べない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。「クラスターの復元」は本文の「クラスターを復元」で検出せず、英字の語に係る組と、英字だけの語と、記号だけの項目名は調べないことを確認します。')
    const results = await step('4 つの項目名を調べる', () => Promise.all(['クラスターの復元', 'kubectl の設定', 'Composition API とは', '→'].map(name => missingTermsOf(name, TERMS))))
    stepSync('一覧に無い語を比べる', () => {
      expect(results).toEqual([[], [], [], []])
    })
  })

  it('項目名の全体が項目名の一覧にあれば、文節の組を調べない', async () => {
    await explains('項目名を調べる `missingTermsOf` のテストです。項目名の全体が一覧にある場合は、本文に組が無くても検出しないことを確認します。')
    const isInText = vi.fn(() => false)
    const missing = await step('一覧にある項目名を調べる', () => missingTermsOf('使う側', { ...termsOf(['使う側'], []), inText: isInText }))
    stepSync('結果と本文の検索の回数を比べる', () => {
      expect(missing).toEqual([])
      expect(isInText).not.toHaveBeenCalled()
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
    await step('2 つの一覧を書く', async () => {
      await writeIn(created, LABELS_FILE, '状態\nテストの結果\n')
      await writeIn(created, TEXT_FILE, 'クラスターを復元する。\n')
    })
    const terms = stepSync('一覧を読む', () => openTerms(created))
    stepSync('3 つの一致を比べる', () => {
      expect([terms.isLabel('状態'), terms.isLabel('テスト'), terms.inLabels('テスト'), terms.inLabels('入口')]).toEqual([true, false, true, false])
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
    const text = ['# 状態', '', '## 全体の形', '', '| 合否 | 状態 |', '|:---|:---|', '', '- **使う側**: 入口の説明', '- **失敗**: 失敗の説明', ''].join('\n')
    const result = await step('文書に規則を適用する', () => lintWith({ root: '/terms', open: () => TERMS }, text))
    stepSync('報告の位置と文言を比べる', () => {
      expect(result.messages.map(message => [message.loc.start.line, message.range, message.message])).toEqual([
        [3, [6, 13], 'The item name "全体の形" uses words not found in the reference documents: "全体の形". Use a term that those documents use.'],
        [5, [15, 21], 'The item name "合否" uses words not found in the reference documents: "合否". Use a term that those documents use.'],
        [8, [42, 49], 'The item name "使う側" uses words not found in the reference documents: "使う側". Use a term that those documents use.'],
      ])
    })
  })

  it('一覧が導入されていないと、導入の手順を文書全体に 1 回だけ報告する', async () => {
    await explains('規則 `heading-terms` のテストです。比べる先の一覧が導入されていない場合に、一覧を読まずに、導入のコマンドを示す文を 1 件だけ報告することを確認します。')
    const open = vi.fn(() => TERMS)
    const result = await step('一覧の無い状態で文書に規則を適用する', () => lintWith({ root: undefined, open }, '# 合否\n\n## 入口\n'))
    stepSync('報告の数と文言を比べる', () => {
      expect(open).not.toHaveBeenCalled()
      expect(result.messages.map(message => message.message)).toEqual([missingMessage('The reference list for item names', RESOURCE)])
    })
  })

  it('項目名の無い文書では、一覧を読まずに何も報告しない', async () => {
    await explains('規則 `heading-terms` のテストです。段落だけの文書で、一覧を読まず、何も報告しないことを確認します。')
    const open = vi.fn(() => TERMS)
    const result = await step('段落だけの文書に規則を適用する', () => lintWith({ root: undefined, open }, '入口の説明。\n'))
    stepSync('報告が無いことを比べる', () => {
      expect(open).not.toHaveBeenCalled()
      expect(result.messages).toEqual([])
    })
  })

  it('既定の読み手は、XDG_CACHE_HOME の下の導入の終わった一覧を導入先にする', async () => {
    await explains('既定の読み手 `defaultSource` のテストです。`XDG_CACHE_HOME` の下に版の目印のある一覧が存在する場合に、その場所を導入先として返し、そこから一覧を読むことを確認します。')
    const created = await temporaryDirectory()
    const root = path.join(created, 'pecot', 'ja-writing', RESOURCE)
    try {
      await step('導入の終わった一覧を用意する', async () => {
        await writeIn(root, VERSION_FILE, '1\n')
        await writeIn(root, LABELS_FILE, '状態\n')
        await writeIn(root, TEXT_FILE, '')
        vi.stubEnv('XDG_CACHE_HOME', created)
      })
      stepSync('導入先と読んだ一覧を比べる', () => {
        expect(defaultSource.root).toBe(root)
        expect(defaultSource.open(root).isLabel('状態')).toBe(true)
      })
    }
    finally {
      await rm(created, { recursive: true, force: true })
    }
  })
})
