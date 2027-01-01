import assert from 'node:assert/strict'

import { Then } from '@cucumber/cucumber'

import { sentence as redundant } from '../../tests/helpers/strings.js'
import { FORTY_CHARACTERS, LONG, SECOND_MO } from './sentences.js'
import type { CommandResult, Report, TextRulesWorld, Violation } from './world.js'

const DOUBLED_JOSHI = 'no-doubled-joshi'
const SENTENCE_LENGTH = 'sentence-length'
const REDUNDANT = 'ja-no-redundant-expression'

type Place = readonly [file: string, line: number]

function fileReport(world: TextRulesWorld): Report {
  assert.ok(world.fileReport, 'ファイルを検査する When の step が実行されていない')
  return world.fileReport
}

function slideReport(world: TextRulesWorld): Report {
  assert.ok(world.slideReport, 'スライドを検査する When の step が実行されていない')
  return world.slideReport
}

function command(world: TextRulesWorld): CommandResult {
  const result = fileReport(world).command
  assert.ok(result, 'コマンドで検査していない')
  return result
}

// コマンドの報告が expected の違反だけで、終了コードが 1 であることを確認する
function assertOnly(world: TextRulesWorld, expected: readonly Violation[]): void {
  assert.deepEqual(
    { violations: fileReport(world).violations, exitCode: command(world).exitCode },
    { violations: expected, exitCode: 1 },
  )
}

// 桁を除いて、assertOnly と同じことを確認する
function assertOnlyAt(world: TextRulesWorld, ruleId: string, expected: readonly Place[]): void {
  const places = fileReport(world).violations.map(violation => [violation.file, violation.line, violation.ruleId])
  assert.deepEqual(
    { places, exitCode: command(world).exitCode },
    { places: expected.map(([file, line]) => [file, line, ruleId]), exitCode: 1 },
  )
}

// 検査したファイルで、phrases のどれかがある行と桁
function placesOf(world: TextRulesWorld, phrases: readonly string[], ruleId: string): readonly Violation[] {
  return world.targets.flatMap(file => world.read(file).split('\n').flatMap((text, index) => phrases
    .filter(phrase => text.includes(phrase))
    .map(phrase => ({ file, line: index + 1, column: text.indexOf(phrase) + 1, ruleId }))))
}

Then('違反が 1 件も報告されない', function (this: TextRulesWorld) {
  const report = this.slideReport ?? fileReport(this)
  assert.deepEqual(report, {
    violations: [],
    ...(report.command && { command: { stdout: '', stderr: '', exitCode: 0 } }),
  })
})

Then('3 行目の 2 つ目の「も」に、助詞の重複の違反が報告される', function (this: TextRulesWorld) {
  const found = fileReport(this).violations.filter(({ ruleId }) => ruleId === DOUBLED_JOSHI)
  assert.deepEqual(found, [{ file: 'sample.feature', line: 3, column: '  Scenario: '.length + SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('{int} 行目に、文の長さの違反が報告される', function (this: TextRulesWorld, line: number) {
  const { violations, command: run } = fileReport(this)
  const found = violations.filter(({ ruleId }) => ruleId === SENTENCE_LENGTH)
  const expected = placesOf(this, [LONG, FORTY_CHARACTERS], SENTENCE_LENGTH).filter(place => place.line === line)
  assert.deepEqual({ found, exitCode: run?.exitCode }, { found: expected, exitCode: run && 1 })
})

Then('{int} 行目の {int} 列目だけに、文の長さの違反が報告される', function (this: TextRulesWorld, line: number, column: number) {
  const places = fileReport(this).violations.filter(({ ruleId }) => ruleId === SENTENCE_LENGTH).map(violation => [violation.line, violation.column])
  assert.deepEqual({ places, exitCode: command(this).exitCode }, { places: [[line, column]], exitCode: 1 })
})

Then('{int} 行目に、冗長な表現の違反が報告される', function (this: TextRulesWorld, line: number) {
  const all = fileReport(this).violations.filter(({ ruleId }) => ruleId === REDUNDANT)
  const expected = placesOf(this, [redundant], REDUNDANT)
  assert.deepEqual({ all, here: all.filter(violation => violation.line === line).length }, { all: expected, here: 1 })
})

Then('コメントと文字列だけに、助詞の重複の違反が報告される', function (this: TextRulesWorld) {
  assertOnlyAt(this, DOUBLED_JOSHI, [['src/sample.ts', 1], ['src/sample.ts', 3]])
})

Then('JSON の値と YAML の値だけに、助詞の重複の違反が報告される', function (this: TextRulesWorld) {
  assertOnlyAt(this, DOUBLED_JOSHI, [['data/sample.json', 3], ['data/sample.yaml', 2]])
})

Then('手順書の違反だけが報告される', function (this: TextRulesWorld) {
  assertOnly(this, [{ file: 'docs/a.md', line: 1, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('2 つ目の文の違反だけが報告される', function (this: TextRulesWorld) {
  assertOnly(this, [{ file: 'docs/quote.md', line: 7, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('どのファイルでも、2 つ目の文の違反だけが報告される', function (this: TextRulesWorld) {
  assertOnlyAt(this, DOUBLED_JOSHI, [['src/sample.ts', 4], ['src/sample.vue', 5], ['features/sample.feature', 8]])
})

Then('文の長さの違反だけが報告される', function (this: TextRulesWorld) {
  assertOnlyAt(this, SENTENCE_LENGTH, [['docs/rule.md', 3]])
})

Then('4 行目の本文の違反だけが報告される', function (this: TextRulesWorld) {
  assertOnly(this, [{ file: '.git/COMMIT_EDITMSG', line: 4, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('開発者に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される', function (this: TextRulesWorld) {
  assertOnly(this, [{ file: 'docs/bad.md', line: 3, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('スライドの検査に、3 行目の 2 つ目の「も」の、助詞の重複の違反だけが報告される', function (this: TextRulesWorld) {
  const found = slideReport(this).violations.map(({ line, column, ruleId }) => ({ line, column, ruleId }))
  assert.deepEqual(found, [{ line: 3, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('箇条書きの文体の違反だけが報告される', function (this: TextRulesWorld) {
  assert.deepEqual(slideReport(this).violations.map(({ ruleId }) => ruleId), ['no-mix-dearu-desumasu'])
})

Then('文書のパス、2 つ目の「も」の行と列、規則の名前、理由が、1 行で出力される', function (this: TextRulesWorld) {
  assert.match(command(this).stdout, /^docs\/bom\.md:3:6 no-doubled-joshi \S[^\n]*\n$/)
})

Then('エスケープを変換する前のコードでの、2 つ目の「も」の行と列が出力される', function (this: TextRulesWorld) {
  const column = String.raw`x = "a\n\u3042 `.length + SECOND_MO
  assert.deepEqual(fileReport(this).violations, [{ file: 'src/message.py', line: 1, column, ruleId: DOUBLED_JOSHI }])
})

Then(/^`(.+)` だけに、誇張した表現の違反が報告される$/, function (this: TextRulesWorld, phrase: string) {
  assertOnly(this, placesOf(this, [phrase], 'no-ai-hype-expressions'))
})

Then('2 つ目の「は」だけに、助詞の重複の違反が報告される', function (this: TextRulesWorld) {
  assertOnly(this, [{ file: 'docs/guide.md', line: 1, column: 7, ruleId: DOUBLED_JOSHI }])
})

Then('2 つ目の「も」に、助詞の重複の違反が報告される', function (this: TextRulesWorld) {
  assertOnly(this, [{ file: 'docs/bad.md', line: 3, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('1 つ目の文書の違反が報告される', function (this: TextRulesWorld) {
  assert.deepEqual(fileReport(this).violations, [{ file: 'docs/bad.md', line: 3, column: SECOND_MO, ruleId: DOUBLED_JOSHI }])
})

Then('何も出力されない', function (this: TextRulesWorld) {
  const { stdout, stderr } = command(this)
  assert.deepEqual({ stdout, stderr }, { stdout: '', stderr: '' })
})

Then('標準エラーに、2 つ目の文書のパスと、存在しないことを示す理由が出力される', function (this: TextRulesWorld) {
  assert.match(command(this).stderr, /^pecot-text-lint: docs\/none\.md: ENOENT: no such file or directory/m)
})

Then('標準エラーに、.feature のパスと、構文の誤りの行と理由が出力される', function (this: TextRulesWorld) {
  assert.match(command(this).stderr, /^pecot-text-lint: sample\.feature: .*\(1:1\): expected: .*got 'Scenario: 短い名前'/m)
})

Then('終了コード {int} で終了する', function (this: TextRulesWorld, code: number) {
  const { stdout, stderr, exitCode } = command(this)
  assert.equal(exitCode, code, `${stdout}${stderr}`)
})
