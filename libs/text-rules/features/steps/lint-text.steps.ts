import assert from 'node:assert/strict'
import path from 'node:path'

import { Then, When } from '@cucumber/cucumber'

import { lintText } from '../../index.js'
import { REAL_DEPS } from '../../src/main.js'
import { runCommand, violationsOf } from './command.js'
import { SECOND_MO } from './sentences.js'
import { literal } from './world.js'
import type { TextRulesWorld } from './world.js'

const NAME = 'lintText '

interface Input {
  readonly text?: string
  readonly file?: string
  readonly mode: 'fragment' | 'markdown'
}

function isInput(value: unknown): value is Input {
  return typeof value === 'object' && value !== null
    && 'mode' in value && (value.mode === 'fragment' || value.mode === 'markdown')
    && (('text' in value && typeof value.text === 'string') || ('file' in value && typeof value.file === 'string'))
}

async function callLintText(world: TextRulesWorld, line: string): Promise<void> {
  assert.ok(line.startsWith(NAME), `doc string の関数が一覧に無い: ${line}`)
  const input: unknown = JSON.parse(line.slice(NAME.length))
  assert.ok(isInput(input), `lintText の入力ではない: ${line}`)
  const text = input.text ?? await REAL_DEPS.readFile(path.join(world.directory, input.file ?? ''))
  world.findings = await lintText(text, input.mode)
}

When(/^開発者が `pecot-text-lint docs\/bad\.md` を実行し、スライドの検査が同じ文書の内容を `lintText` に渡す$/, async function (this: TextRulesWorld, calls: string) {
  const [command = '', call = ''] = calls.split('\n', 2)
  await runCommand(this, command)
  await callLintText(this, call)
})

When(/^スライドの検査がこの文字列を(?:項目| Markdown の本文)として `lintText` に渡す$/, async function (this: TextRulesWorld, call: string) {
  assert.ok(call.includes(JSON.stringify(this.slideText)), `前提の文字列と異なる: ${call}`)
  await callLintText(this, call)
})

Then(literal('どちらの結果も、3 行目の 2 つ目の「も」の位置の `no-doubled-joshi` の 1 件だけになる'), function (this: TextRulesWorld) {
  const expected = { line: 3, column: SECOND_MO, ruleId: 'no-doubled-joshi' }
  const found = {
    command: violationsOf(this).map(({ line, column, ruleId }) => ({ line, column, ruleId })),
    lintText: this.findings.map(({ line, column, ruleId }) => ({ line, column, ruleId })),
  }
  assert.deepEqual(found, { command: [expected], lintText: [expected] })
})

Then('違反が {int} 件になる', function (this: TextRulesWorld, count: number) {
  assert.equal(this.findings.length, count, JSON.stringify(this.findings))
})

Then('`{word}` の違反が報告される', function (this: TextRulesWorld, ruleId: string) {
  assert.deepEqual(this.findings.map(finding => finding.ruleId), [ruleId])
})
