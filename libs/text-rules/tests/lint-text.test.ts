import { describe, expect, it } from 'vitest'
import { buildRules, EXCLUDED_RULE_IDS, lintText } from '../index.js'
import type { TextMode } from '../index.js'
import { sentence } from './helpers/strings.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../interface-spec/src/vitest/step.js'
import { explains } from './helpers/explains.js'

const modes: readonly TextMode[] = ['fragment', 'markdown']

describe('lintText', () => {
  it.each(modes)('冗長な表現を含む文を %s モードで渡すと、ja-no-redundant-expression の指摘を返す', async (mode) => {
    await explains(`文章の規則違反を返す \`lintText\` のテストです。冗長な表現を含む文を \`${mode}\` モードで渡した場合に、規則 \`ja-no-redundant-expression\` の指摘が含まれることを確認します。`)
    const text = givenStepSync('冗長な表現を含む文がある', () => sentence)
    const findings = await whenStep(`${mode} モードで規則にかける`, () => lintText(text, mode))
    thenStepSync('ja-no-redundant-expression の指摘が含まれる', () => {
      expect(findings.map(finding => finding.ruleId)).toContain('ja-no-redundant-expression')
    })
  })

  it('100 文字を超える文は、sentence-length の指摘として返す', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。101 文字の文を渡した場合に、規則 `sentence-length` の指摘が含まれることを確認します。')
    const text = givenStepSync('101 文字の文がある', () => `${'あ'.repeat(101)}。`)
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('sentence-length の指摘が含まれる', () => {
      expect(findings.some(finding => finding.ruleId.includes('sentence-length'))).toBe(true)
    })
  })

  it.each(['短い文です。', 'This is English only.', '', '   \n'])('指摘の対象にならない入力 %j は、どのモードでも空の配列を返す', async (text) => {
    await explains(`文章の規則違反を返す \`lintText\` のテストです。入力 \`${JSON.stringify(text)}\` を、\`fragment\` と \`markdown\` のどちらのモードで渡した場合も、空の配列を返すことを確認します。`)
    const input = givenStepSync('指摘の対象にならない入力がある', () => text)
    const results = await whenStep('2 つのモードで規則にかける', async () => {
      const found = []
      for (const mode of modes) {
        found.push(await lintText(input, mode))
      }
      return found
    })
    thenStepSync('どのモードでも空の配列を返す', () => {
      for (const result of results) {
        expect(result).toEqual([])
      }
    })
  })

  it.each(modes)('まとめの指摘を %s モードで除外し、個別の指摘だけを返す', async (mode) => {
    await explains(`文章の規則違反を返す \`lintText\` のテストです。複数の指摘をまとめる、【テクニカルライティング品質分析】で始まる指摘を \`${mode}\` モードで除外し、【構造化】などの個別の指摘だけが残ることを確認します。`)
    const text = givenStepSync('まとめの指摘が付く、短い文を 2 つ並べた入力がある', () => 'また、短い文です。'.repeat(2))
    const findings = await whenStep(`${mode} モードで規則にかける`, () => lintText(text, mode))
    thenStepSync('まとめの指摘を除き、個別の指摘だけが残る', () => {
      expect(findings.length).toBeGreaterThan(0)
      expect(findings.some(finding => finding.message.startsWith('【テクニカルライティング品質分析】'))).toBe(false)
      expect(findings.some(finding => finding.message.includes('【構造化】'))).toBe(true)
    })
  })

  it.each(['1. ', '- ', '# '])('fragment モードでは、行頭の %j を Markdown のブロック記法として扱わない', async (marker) => {
    await explains(`文章の規則違反を返す \`lintText\` のテストです。\`fragment\` モードで、行頭に \`${marker}\` を付けた文を渡した場合に、指摘が 1 件も返らないことを確認します。`)
    const text = givenStepSync('行頭にブロック記法の記号を付けた文がある', () => `${marker}概要を説明します`)
    const findings = await whenStep('fragment モードで規則にかける', () => lintText(text, 'fragment'))
    thenStepSync('指摘が 1 件も返らない', () => {
      expect(findings).toEqual([])
    })
  })

  it('markdown モードでは、箇条書きを Markdown として解釈する', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。`markdown` モードで `- 概要を説明します` を渡した場合に、箇条書きとして解釈され、規則 `no-mix-dearu-desumasu` の指摘が返ることを確認します。')
    const text = givenStepSync('箇条書きの文がある', () => '- 概要を説明します')
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('no-mix-dearu-desumasu の指摘が返る', () => {
      expect(findings.some(finding => finding.ruleId.includes('no-mix-dearu-desumasu'))).toBe(true)
    })
  })

  it('markdown の太字ラベル付き箇条書きを no-ai-list-formatting として 3 件返す', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。`markdown` モードで、太字のラベルを付けた箇条書きを 3 項目渡した場合に、規則 `no-ai-list-formatting` の指摘が 3 件返ることを確認します。')
    const text = givenStepSync('太字のラベルを付けた箇条書きが 3 項目ある', () => ['a', 'b', 'c'].map(label => `- **${label}**: 説明`).join('\n'))
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('no-ai-list-formatting の指摘が 3 件返る', () => {
      expect(findings.filter(finding => finding.ruleId.includes('no-ai-list-formatting'))).toHaveLength(3)
    })
  })

  it('textlint-disable のコメントがあっても指摘を返し、行番号を 1 から数える', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。`textlint-disable` のコメントの次の行に違反がある場合に、指摘が無効にならず、行番号が 2 になることを確認します。')
    const text = givenStepSync('textlint-disable のコメントの次の行に違反がある', () => `<!-- textlint-disable -->\n${sentence}`)
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('指摘が無効にならず、行番号が 2 になる', () => {
      const found = findings.find(finding => finding.ruleId === 'ja-no-redundant-expression')
      expect(found?.line).toBe(2)
    })
  })

  it('先頭に空行があると、空行も行番号に含める', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。先頭に空行が 2 つある文を渡した場合に、指摘の行番号が 3、桁が 1 になることを確認します。')
    const text = givenStepSync('先頭に 2 つの空行を持つ文がある', () => `\n\n${sentence}`)
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('指摘の行番号が 3、桁が 1 になる', () => {
      const found = findings.find(finding => finding.ruleId === 'ja-no-redundant-expression')
      expect(found).toMatchObject({ line: 3, column: 1 })
    })
  })

  it('違反の前に文字がある場合は、その文字数に 1 を加えた桁を返す', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。違反の前に 6 文字の文がある場合に、指摘の桁が文字数に 1 を加えた 7 になることを確認します。')
    const prefix = givenStepSync('違反の前に 6 文字の文がある', () => '短い文です。')
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(`${prefix}${sentence}`, 'markdown'))
    thenStepSync('指摘の桁が文字数に 1 を加えた値になる', () => {
      const found = findings.find(finding => finding.ruleId === 'ja-no-redundant-expression')
      expect(found?.column).toBe(prefix.length + 1)
    })
  })

  it('指摘の message に含まれる改行を取り除き、1 行にする', async () => {
    await explains('文章の規則違反を返す `lintText` のテストです。複数の指摘を返す文を渡した場合に、すべての指摘の message に改行が含まれないことを確認します。')
    const text = givenStepSync('複数の指摘を返す、短い文を 2 つ並べた入力がある', () => 'また、短い文です。'.repeat(2))
    const findings = await whenStep('markdown モードで規則にかける', () => lintText(text, 'markdown'))
    thenStepSync('すべての指摘の message に改行が含まれない', () => {
      expect(findings.length).toBeGreaterThan(0)
      for (const finding of findings) {
        expect(finding.message).not.toMatch(/\n/)
      }
    })
  })
})

describe('buildRules', () => {
  it('除外する規則の ID を、規則の一覧に含めない', async () => {
    await explains('規則の一覧を作成する `buildRules` のテストです。除外する規則 `ja-no-mixed-period` が、返された一覧に含まれないことを確認します。')
    const excluded = givenStepSync('除外する規則の ID の集合がある', () => EXCLUDED_RULE_IDS)
    const rules = whenStepSync('規則の一覧を作成する', () => buildRules())
    thenStepSync('除外する規則の ID が ja-no-mixed-period だけで、一覧に含まれない', () => {
      expect([...excluded]).toEqual(['ja-no-mixed-period'])
      expect(rules.some(rule => excluded.has(rule.ruleId))).toBe(false)
    })
  })

  it('2 回呼び出すと、同じ配列を返す', async () => {
    await explains('規則の一覧を作成する `buildRules` のテストです。2 回呼び出した場合に、どちらも同じ配列のインスタンスを返すことを確認します。')
    givenStepSync('規則の一覧を作成する関数がある', () => buildRules)
    const lists = whenStepSync('規則の一覧を 2 回作成する', () => [buildRules(), buildRules()])
    thenStepSync('2 回とも同じ配列を返す', () => {
      expect(lists[0]).toBe(lists[1])
    })
  })
})
