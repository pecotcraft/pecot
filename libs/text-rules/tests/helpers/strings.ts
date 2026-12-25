import { TextlintKernel } from '@textlint/kernel'
import { buildFilterRules } from '../../src/filters.js'
import { SUMMARY_PREFIX } from '../../src/findings.js'
import strings from '../../src/plugins/strings.js'
import { buildRules } from '../../src/rules.js'
import { redundantExpression } from './redundant-expression.js'

// ja-no-redundant-expression が 1 件返す違反文。語は辞書から組み立てる。
export const sentence = `${await redundantExpression()}。`

export interface Hit {
  readonly ruleId: string
  readonly line: number
  readonly column: number
}

const kernel = new TextlintKernel()

// kernel は実物で、strings だけを plugin に渡す。comments は strings が内包する。
export async function lintAll(text: string, extension: string): Promise<Hit[]> {
  const result = await kernel.lintText(text, {
    ext: extension,
    filePath: `sample${extension}`,
    plugins: [{ pluginId: 'strings', plugin: strings }],
    rules: buildRules(),
    filterRules: buildFilterRules(),
  })
  const failure = result.messages.find(message => message.ruleId === 'plugin-error')
  if (failure !== undefined) {
    throw new Error(failure.message)
  }
  return result.messages
    .filter(message => !message.message.startsWith(SUMMARY_PREFIX))
    .map(message => ({ ruleId: message.ruleId, line: message.loc.start.line, column: message.loc.start.column }))
}

export async function lint(text: string, extension: string, ruleId = 'ja-no-redundant-expression'): Promise<Hit[]> {
  const hits = await lintAll(text, extension)
  return hits.filter(hit => hit.ruleId === ruleId)
}

export function at(line: number, column: number): Hit {
  return { ruleId: 'ja-no-redundant-expression', line, column }
}
