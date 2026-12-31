import assert from 'node:assert/strict'

import { Then, When } from '@cucumber/cucumber'

import { runCommand, violationsOf } from './command.js'
import { SECOND_MO } from './sentences.js'
import { literal } from './world.js'
import type { TextRulesWorld } from './world.js'

const DOUBLED_JOSHI = 'no-doubled-joshi'

// eslint-disable-next-line security/detect-unsafe-regex -- step の文だけに使う
When(/^(?:開発者|`file_lint` )が.*`pecot-text-lint(?: [^`]+)?` を実行する$/, async function (this: TextRulesWorld, command: string) {
  if (this.content !== '' && command.endsWith('.py')) {
    const [, markdown = '', python = ''] = command.split(' ', 3)
    this.write(markdown, this.content)
    this.write(python, `x = """\n${this.content}"""\n`)
  }
  await runCommand(this, command)
})

When('書き手が文書を検査する', async function (this: TextRulesWorld) {
  this.write('docs/sample.md', this.content)
  await runCommand(this, 'pecot-text-lint docs/sample.md')
})

Then(literal('違反が 1 件も報告されない'), function (this: TextRulesWorld) {
  assert.deepEqual(this.result, { stdout: '', stderr: '', exitCode: 0 })
})

Then('標準出力に何も出力されない', function (this: TextRulesWorld) {
  assert.equal(this.result.stdout, '')
})

Then('終了コード {int} で終了する', function (this: TextRulesWorld, code: number) {
  assert.equal(this.result.exitCode, code, `${this.result.stdout}${this.result.stderr}`)
})

Then(/^標準出力が、`(.+)` と理由の 1 行だけになる$/, function (this: TextRulesWorld, head: string) {
  const lines = this.result.stdout.trimEnd().split('\n')
  assert.deepEqual(lines.map(line => line.slice(0, head.length + 1)), [`${head} `])
  assert.notEqual(lines[0], `${head} `)
})

Then(literal('出力の行番号と列番号が、ソースコードの 2 つ目の「も」の位置と一致する'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this), [{ file: 'src/message.py', line: 1, column: String.raw`x = "a\n\u3042 `.length + SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then(literal('1 行目の `sentence-length` の違反が出力される'), function (this: TextRulesWorld) {
  const long = violationsOf(this).filter(({ ruleId }) => ruleId === 'sentence-length')
  assert.deepEqual(long, [{ file: 'docs/join.md', line: 1, column: 1, ruleId: 'sentence-length' }])
})

Then(literal('`docs/bad.md` の違反が標準出力に出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this), [{ file: 'docs/bad.md', line: 3, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then(literal('標準エラーに、`docs/none.md` と、存在しないことを示す理由が出力される'), function (this: TextRulesWorld) {
  assert.match(this.result.stderr, /^pecot-text-lint: docs\/none\.md: ENOENT: no such file or directory/m)
})

Then(literal('標準エラーに、`sample.feature` と、構文の誤りの行番号と理由が出力される'), function (this: TextRulesWorld) {
  assert.match(this.result.stderr, /^pecot-text-lint: sample\.feature: .*\(1:1\): expected: .*got 'Scenario: 短い名前'/m)
})

Then(literal('`no-doubled-joshi` の違反が出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this), [{ file: 'docs/bad.md', line: 3, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('コメントの行と文字列の行の違反だけが出力される', function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this).map(({ line, ruleId }) => [line, ruleId]), [[1, DOUBLED_JOSHI], [3, DOUBLED_JOSHI]])
})

Then('{int} つのファイルの値の違反だけが出力される', function (this: TextRulesWorld, count: number) {
  const violations = violationsOf(this).map(({ file, line, ruleId }) => [file, line, ruleId])
  assert.equal(violations.length, count)
  assert.deepEqual(violations, [['data/sample.json', 3, DOUBLED_JOSHI], ['data/sample.yaml', 2, DOUBLED_JOSHI]])
})

Then(literal('`docs/a.md` の違反だけが出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this), [{ file: 'docs/a.md', line: 1, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then(literal('`textlint-enable` のコメントの後の違反だけが出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this), [{ file: 'docs/quote.md', line: 7, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then(literal('ファイルごとに、`textlint-enable` のコメントの後の違反だけが出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this).map(({ file, line, ruleId }) => [file, line, ruleId]), [
    ['src/sample.ts', 4, DOUBLED_JOSHI],
    ['src/sample.vue', 5, DOUBLED_JOSHI],
    ['features/sample.feature', 8, DOUBLED_JOSHI],
  ])
})

Then(literal('`sentence-length` の違反だけが出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this).map(({ file, line, ruleId }) => [file, line, ruleId]), [['docs/rule.md', 3, 'sentence-length']])
})

Then(literal('`.git/COMMIT_EDITMSG` の 4 行目の違反だけが出力される'), function (this: TextRulesWorld) {
  assert.deepEqual(violationsOf(this), [{ file: '.git/COMMIT_EDITMSG', line: 4, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})
