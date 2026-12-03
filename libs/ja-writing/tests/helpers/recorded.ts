// 実際の KNP と格フレームで tests/fixtures/phrases.md を解析した記録。格フレームは、用いた用法と、ほかの用法の頻度の合計だけを残す。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import type { TextlintResult } from '@textlint/types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'
import type { CaseFrames, Frame } from '../../lib/rules/no-omitted-argument/case-frames.ts'
import { createRule } from '../../lib/rules/no-omitted-argument/rule.ts'
import type { Analyzer } from '../../lib/rules/no-omitted-argument/rule.ts'

const FIXTURES = path.join(import.meta.dirname, '..', 'fixtures')

export function fixture(name: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの記録のファイル
  return readFileSync(path.join(FIXTURES, name), 'utf8')
}

interface Recorded {
  readonly frames: Record<string, Record<string, Record<string, string[]>>>
  readonly ids: Record<string, string[]>
}

function isRecorded(value: unknown): value is Recorded {
  return typeof value === 'object' && value !== null && 'frames' in value && 'ids' in value
}

export function recordedCaseFrames(): CaseFrames {
  const recorded: unknown = JSON.parse(fixture('case-frames.json'))
  if (!isRecorded(recorded)) throw new TypeError('case-frames.json の形が違います')
  const frames = new Map(Object.entries(recorded.frames).map(([predicate, usages]) => [
    predicate,
    new Map(Object.entries(usages).map(([id, cases]): [string, Frame] => [id, new Map(Object.entries(cases))])),
  ]))
  const ids = new Map(Object.entries(recorded.ids))
  return {
    framesOf: predicate => frames.get(predicate) ?? new Map(),
    idsOf: word => ids.get(word) ?? [],
  }
}

// 記録の KNP の出力から、番号の文を取り出し、新しい番号を付ける。
export function recordedSentence(id: number, newId: number): string {
  const blocks = fixture('phrases.knp').split(/^(?=# S-ID:)/mu)
  const block = blocks.find(item => item.startsWith(`# S-ID:${String(id)} `))
  if (block === undefined) throw new Error(`記録に S-ID:${String(id)} がありません`)
  return block.replace(`# S-ID:${String(id)} `, () => `# S-ID:${String(newId)} `)
}

export function recordedAnalyzer(overrides: Partial<Analyzer> = {}): Analyzer {
  return {
    root: '/knp',
    parse: () => Promise.resolve(fixture('phrases.knp')),
    caseFrames: () => recordedCaseFrames(),
    ...overrides,
  }
}

export async function lintWith(analyzer: Readonly<Analyzer>, text: string): Promise<TextlintResult> {
  const descriptor = createTextlintKernelDescriptor({ testName: 'no-omitted-argument', testRuleDefinition: createRule(analyzer) })
  return createTestLinter(descriptor).lintText(text, '.md')
}
