/**
@module-tag component
*/
import { TextlintKernel } from '@textlint/kernel'
import type { TextlintRuleReporter } from '@textlint/types'
import { describe, expect, it } from 'vitest'
import { buildRules } from '../index.js'
import { lintText } from '../src/lint-text.js'
import type { TextFinding } from '../src/lint-text.js'
import { withMaskedSource } from '../src/masked-source.js'
import { loadMarkdownPlugin } from '../src/plugins/load.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'
import { lintAll } from './helpers/strings.js'

testFeature('TEXT_RULES-LIBRARY-LINT_TEXT')

const SENTENCE_LENGTH = 'sentence-length'

// 規則の ID と、その規則の違反になる文字列のインラインコード。
const VIOLATIONS: readonly (readonly [string, string])[] = [
  ['no-ai-list-formatting', '`✅ 完了`'],
  ['no-ai-hype-expressions', '`次世代の検索`'],
  ['no-ai-emphasis-patterns', '`**重要**: 値`'],
  ['ai-tech-writing-guideline', '`まず最初に値を設定する`'],
  ['no-ai-colon-continuation', '`実行します:`'],
  ['max-comma', '`a, b, c, d, e`'],
  ['max-ten', '`これは、それは、あれは、どれも、同じ`'],
  ['max-kanji-continuous-len', '`東西南北前後左右上下`'],
  ['arabic-kanji-numbers', '`十二個、一つ 2つ目`'],
  ['no-mix-dearu-desumasu', '`設定します。`'],
  ['no-double-negative-ja', '`できないことはない`'],
  ['no-dropping-the-ra', '`食べれる`'],
  ['no-doubled-conjunctive-particle-ga', '`読むが、書くが、消すが`'],
  ['no-doubled-conjunction', '`しかし、読む。しかし、書く。`'],
  ['no-doubled-joshi', '`私は彼は好き`'],
  ['no-nfd', '`ホ\u{309A}ケット`'],
  ['no-invalid-control-character', '`値\b値`'],
  ['no-zero-width-spaces', '`値\u{200B}値`'],
  ['no-exclamation-question-mark', '`値！`'],
  ['no-hankaku-kana', '`ﾊﾝｶｸ`'],
  ['ja-no-weak-phrase', '`できると思います`'],
  ['ja-no-successive-word', '`これはは問題`'],
  ['ja-no-abusage', '`値を適応する`'],
  ['ja-no-redundant-expression', '`設定を行うことができる`'],
  ['ja-unnatural-alphabet', '`リイr−ス対応aい`'],
  ['no-unmatched-pair', '`（値`'],
]

function textOf(code: string): string {
  return code.slice(1, -1)
}

function outside(code: string): string {
  const text = textOf(code)
  return `${text}\n\n- ${text}\n`
}

function inside(code: string): string {
  const text = textOf(code)
  return [
    `# ${code}`,
    `${code} を入力`,
    `- ${code}\n\n  \`\`\`text\n  - ${text}\n  \`\`\`\n\n      - ${text}`,
    `> ${code}`,
    `値は <a title="${text}">値</a>`,
    `- <a title="${text}">値</a>`,
    '',
  ].join('\n\n')
}

function commented(code: string): string {
  const text = textOf(code)
  const comment = `<!-- ${text} -->`
  return [
    `# 値 ${comment}`,
    `値 ${comment} を入力`,
    `> 値 ${comment}`,
    `- 値 ${comment}\n\n  ${comment}\n\n  <!--\n  - ${text}\n  -->`,
    '',
  ].join('\n\n')
}

async function ruleIdsOf(text: string): Promise<ReadonlySet<string>> {
  const findings = await lintText(text, 'markdown')
  return new Set(findings.map(({ ruleId }) => ruleId))
}

function placesOf(findings: readonly Readonly<TextFinding>[]): readonly string[] {
  return findings.map(({ line, column, ruleId }) => `${String(line)}:${String(column)} ${ruleId}`)
}

function keysOf(value: object): readonly string[] {
  const prototype: unknown = Object.getPrototypeOf(value)
  return [...Object.keys(value), ...Object.getOwnPropertyNames(prototype)].filter(name => name !== 'constructor')
}

function comparingRule(changed: Map<string, boolean>): TextlintRuleReporter {
  return (context, options) => {
    const compared = withMaskedSource((received) => {
      for (const name of keysOf(context)) {
        changed.set(name, Reflect.get(received, name) !== Reflect.get(context, name))
      }
      return {}
    })
    return typeof compared === 'function' ? compared(context, options) : {}
  }
}

describe('コード・HTML のタグ・HTML のコメントの中の違反', () => {
  it('文の長さの規則を除くすべての規則に、違反になる文字列の例がある', async () => {
    await explains('このファイルの表のテストです。文の長さの規則 `sentence-length` を除き、検査に使用するすべての規則の例が表にあることを確認します。')
    const listed = givenStepSync('規則の ID と違反になる文字列の表がある', () => VIOLATIONS.map(([ruleId]) => ruleId))
    const used = await whenStep('検査に使用する規則の一覧を作成する', () => buildRules().map(({ ruleId }) => ruleId))
    thenStepSync('表の規則が、文の長さの規則を除く一覧と一致する', () => {
      expect(new Set([...listed, SENTENCE_LENGTH])).toEqual(new Set(used))
    })
  })

  it.each(VIOLATIONS)('%s の違反になる文字列を、コードの外に記載すると報告し、コードと HTML の属性に記載すると報告しない', async (ruleId, code) => {
    await explains(`規則 \`${ruleId}\` の検査のテストです。違反になる文字列を、コードの外に記載した場合だけ報告することを確認します。`)
    const texts = givenStepSync('コードの外に記載した文書と、コードと HTML の属性に記載した文書がある', () => ({ outer: outside(code), inner: inside(code) }))
    const found = await whenStep('2 つの文書を検査する', async () => ({ outer: await ruleIdsOf(texts.outer), inner: await ruleIdsOf(texts.inner) }))
    thenStepSync('コードの外に記載した文書だけに、規則の違反がある', () => {
      expect({ outer: found.outer.has(ruleId), inner: found.inner.has(ruleId) }).toEqual({ outer: true, inner: false })
    })
  })

  it.each(VIOLATIONS)('%s の違反になる文字列を、段落・見出し・引用・箇条書きの項目の HTML のコメントに記載しても、報告しない', async (ruleId, code) => {
    await explains(`規則 \`${ruleId}\` の検査のテストです。違反になる文字列が HTML のコメントだけにある文書で、違反が報告されないことを確認します。`)
    const text = givenStepSync('違反になる文字列を HTML のコメントだけに記載した文書がある', () => commented(code))
    const found = await whenStep('文書を検査する', () => ruleIdsOf(text))
    thenStepSync('規則の違反が報告されない', () => {
      expect(found.has(ruleId)).toBe(false)
    })
  })

  it('箇条書きの項目に閉じていない HTML のコメントがあると、項目の終わりまでを検査しない', async () => {
    await explains('閉じていない HTML のコメントのテストです。箇条書きの項目に `-->` の無いコメントがある場合に、コメントの始まりから項目の終わりまでの違反が報告されないことを確認します。')
    const text = givenStepSync('閉じていないコメントの中に、3 つの規則の違反がある', () => '- 値\n\n  <!-- **重要**: 値（\n  - ✅ 完了\n')
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('違反が報告されない', () => {
      expect(placesOf(findings)).toEqual([])
    })
  })

  it.each(['<!-->', '<!--->'])('空のコメント %s の後ろに違反があると、違反の位置を返す', async (comment) => {
    await explains(`空の HTML のコメントのテストです。\`${comment}\` を 1 つのコメントとして扱い、その後ろに表示される文字列の違反が報告されることを確認します。`)
    const text = givenStepSync('箇条書きの項目で、空のコメントの後ろに違反がある', () => `- ${comment} ✅ 完了\n`)
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('空のコメントの後ろの位置を返す', () => {
      expect(placesOf(findings)).toEqual([`1:${String(comment.length + 4)} no-ai-list-formatting`])
    })
  })

  it('箇条書きの項目に textlint-disable と textlint-enable のコメントがあると、2 つのコメントの間だけ、指定した規則の違反を報告しない', async () => {
    await explains('検査を無効にするコメントのテストです。箇条書きの項目のコメントで規則を無効にしたとき、2 つのコメントの間を除く違反だけが報告されることを確認します。')
    const text = givenStepSync('無効にした範囲の中と外に、同じ違反がある', () => [
      '- <!-- textlint-disable no-ai-list-formatting -->✅ 完了<!-- textlint-enable no-ai-list-formatting -->',
      '- ✅ 完了\n',
    ].join('\n'))
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('範囲の外の違反だけが報告される', () => {
      expect(placesOf(findings)).toEqual(['2:3 no-ai-list-formatting'])
    })
  })

  it('HTML のコメントの直後に違反があると、文書の中の位置を返す', async () => {
    await explains('HTML のコメントを含む項目の検査のテストです。コメントの直後に違反がある場合に、報告の位置が文書の中の位置と一致することを確認します。')
    const text = givenStepSync('箇条書きの項目で、コメントの直後に違反がある', () => '- <!-- 補足 --> ✅ 完了\n')
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('コメントの後の位置を返す', () => {
      expect(placesOf(findings)).toEqual(['1:15 no-ai-list-formatting'])
    })
  })

  it.each([
    ['.ts', '// 値は `**重要**: 値` です。\nconst a = "値は `**重要**: 値` です。"\n'],
    ['.py', '# 値は `**重要**: 値` です。\na = "値は `**重要**: 値` です。"\n'],
  ])('%s のコメントと文字列のインラインコードに違反があっても、報告しない', async (extension, text) => {
    await explains(`コードのファイルの検査のテストです。\`${extension}\` のコメントと文字列のインラインコードに違反がある場合に、報告が 0 件になることを確認します。`)
    const source = givenStepSync('コメントと文字列のインラインコードに違反がある', () => text)
    const hits = await whenStep('ファイルを検査する', () => lintAll(source, extension))
    thenStepSync('違反が報告されない', () => {
      expect(hits).toEqual([])
    })
  })

  it('コードを含む文で、コードの外に違反があると、違反の位置と、コードをそのまま引用した理由を返す', async () => {
    await explains('コードを含む文の検査のテストです。コードの外で助詞を重ねた場合に、違反の位置が文書の位置と一致し、理由の文がコードを変更せずに引用することを確認します。')
    const text = givenStepSync('コードの外で助詞を重ねた文がある', () => ['`設定`', '`値`', '好き。\n'].join('は'))
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('2 つ目の助詞の位置と、コードを引用した理由を返す', () => {
      expect(placesOf(findings)).toEqual(['1:9 no-doubled-joshi'])
      expect(findings[0]?.message).toContain('`設定`"は"')
    })
  })

  it.each([
    ['>', '<a title="a > ✅ 完了">値</a>'],
    ['=>', '<a onclick="f(() => 1)">値</a>'],
    ['引用符', `<a title='a "✅ 完了'>値</a>`],
  ])('HTML のタグの属性の値に %s があっても、属性の終わりまでを検査しない', async (name, tag) => {
    await explains(`HTML のタグの範囲のテストです。属性の値に \`${name}\` がある場合に、タグの中の違反が報告されないことを確認します。`)
    const text = givenStepSync('段落と箇条書きの項目に、HTML のタグがある', () => `値は ${tag}\n\n- 値は ${tag}\n`)
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('違反が報告されない', () => {
      expect(placesOf(findings)).toEqual([])
    })
  })

  it('規則が使用する context のうち、getSource だけを置き換える', async () => {
    await explains('規則の context のテストです。textlint が作成する context と、規則が受け取る context を比べ、getSource のほかの値がすべて同じことを確認します。')
    const changed = new Map<string, boolean>()
    const rule = givenStepSync('2 つの context の値を比べる規則がある', () => comparingRule(changed))
    await whenStep('文書を検査する', async () => {
      await new TextlintKernel().lintText('値\n', { ext: '.md', plugins: [{ pluginId: 'markdown', plugin: loadMarkdownPlugin() }], rules: [{ ruleId: 'compare', rule }] })
    })
    thenStepSync('getSource だけが異なる', () => {
      expect(changed.size).toBeGreaterThan(1)
      expect([...changed].filter(([, isChanged]) => isChanged)).toEqual([['getSource', true]])
    })
  })

  it('コードで始まる文が 100 字を超えると、文の長さの違反を報告する', async () => {
    await explains('文の長さの検査のテストです。インラインコードの文字数も文の長さに数え、コードで始まる長い文を違反として報告することを確認します。')
    const text = givenStepSync('101 字のインラインコードで始まる文がある', () => `\`${'x'.repeat(101)}\` を入力します。\n`)
    const findings = await whenStep('文書を検査する', () => lintText(text, 'markdown'))
    thenStepSync('文の長さの違反だけを返す', () => {
      expect(placesOf(findings)).toEqual([`1:1 ${SENTENCE_LENGTH}`])
    })
  })
})
