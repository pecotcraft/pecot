// 規則 no-polysemous-verb のテストの補助。KNP の出力は、実際の KNP で tests/fixtures/verbs*.md を解析した記録を使う。
// 日本語 WordNet は、その解析で検索した見出しと synset だけを記録した verbs-wordnet.json を使う。LICENSE は verbs-wordnet.LICENSE。
import type { TextlintResult } from '@textlint/types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'
import { createRule } from '../../lib/rules/no-polysemous-verb/rule.ts'
import type { Analyzer } from '../../lib/rules/no-polysemous-verb/rule.ts'
import { wordNetOf } from '../../lib/rules/no-polysemous-verb/wordnet.ts'
import type { WordNet, WordNetIndex } from '../../lib/rules/no-polysemous-verb/wordnet.ts'
import { fixture } from './recorded.ts'

function isIndex(value: unknown): value is WordNetIndex {
  return typeof value === 'object' && value !== null && 'senses' in value && 'synsets' in value
}

export function recordedWordNet(): WordNet {
  const index: unknown = JSON.parse(fixture('verbs-wordnet.json'))
  if (!isIndex(index)) throw new TypeError('verbs-wordnet.json の形が違います')
  return wordNetOf(index)
}

export function polysemousAnalyzer(knp: string, overrides: Partial<Analyzer> = {}): Analyzer {
  return {
    knp: '/knp',
    wordNet: '/wordnet',
    parse: () => Promise.resolve(fixture(knp)),
    openWordNet: () => recordedWordNet(),
    ...overrides,
  }
}

export async function lintPolysemous(analyzer: Readonly<Analyzer>, text: string): Promise<TextlintResult> {
  const descriptor = createTextlintKernelDescriptor({ testName: 'no-polysemous-verb', testRuleDefinition: createRule(analyzer) })
  return createTestLinter(descriptor).lintText(text, '.md')
}

// 報告の文の先頭の「The verb "見る"」から、動詞を取り出す
export function verbOfMessage(message: string): string {
  return /^The verb "([^"]+)"/u.exec(message)?.[1] ?? ''
}
