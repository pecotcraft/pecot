// `_check` のツールの呼び出しと、結果の problems・stacked_on の確認
import assert from 'node:assert/strict'

import { Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

import { callLines, expandText, stateOf } from './common-tools-world.js'

const PROBLEM = z.looseObject({ field: z.string(), code: z.string(), message: z.string(), candidates: z.array(z.string()).optional() })
const STRUCTURED = z.looseObject({ problems: z.array(PROBLEM), stacked_on: z.string().optional() })

type Checked = z.infer<typeof STRUCTURED>

// 呼び出しが成功した結果。2 回以上呼び出したときは、どの回の結果も同じであることを確かめる
function checkedOf(world: World): Checked {
  const [result, ...rest] = stateOf(world).results
  assert.ok(result !== undefined, '結果が無い')
  for (const other of rest) assert.deepEqual(other, result)
  assert.notEqual(result.isError, true, `isError が true になった: ${JSON.stringify(result.content)}`)
  return STRUCTURED.parse(result.structuredContent)
}

function messageOf(world: World): string {
  const [problem, ...rest] = checkedOf(world).problems
  assert.ok(problem !== undefined && rest.length === 0, 'problems が 1 件でない')
  return problem.message
}

When(/^エージェントが `[a-z_]+_check` を、.+呼び出す$/u, async function (this: World, input: string) {
  await callLines(this, input)
})

When(/^エージェントが、.+を指定して、`[a-z_]+_check` を呼び出す$/u, async function (this: World, input: string) {
  await callLines(this, input)
})

Then(/^結果の (?:`isError` が `false` で、)?`problems` が空になる$/u, function (this: World) {
  assert.deepEqual(checkedOf(this).problems, [])
})

Then(/^結果の `problems` が、`code` が `([^`]+)` の 1 件になる$/u, function (this: World, code: string) {
  assert.deepEqual(checkedOf(this).problems.map(problem => problem.code), [code])
})

Then(/^結果の `problems` が、`code` が `([^`]+)` と `([^`]+)` の 2 件になる$/u, function (this: World, first: string, second: string) {
  assert.deepEqual(checkedOf(this).problems.map(problem => problem.code), [first, second])
})

Then(/^結果の `problems` が、`code` が `([^`]+)`、`candidates` が `([^`]+)` の 1 件になる$/u, function (this: World, code: string, candidates: string) {
  assert.deepEqual(checkedOf(this).problems.map(problem => [problem.code, problem.candidates]), [[code, JSON.parse(candidates)]])
})

// 1 件だけの problems の field と code を比べる
function assertSingleProblem(world: World, field: string, code: string): void {
  assert.deepEqual(checkedOf(world).problems.map(problem => [problem.field, problem.code]), [[field, code]])
}

Then(/^結果の `isError` が `false` で、`problems` が、`field` が `([^`]+)`、`code` が `([^`]+)` の 1 件になる$/u, function (this: World, field: string, code: string) {
  assertSingleProblem(this, field, code)
})

Then(/^結果の `isError` が `false` で、`problems` が、`field` が `([^`]+)`、`code` が `([^`]+)`、`candidates` が `([^`]+)` の 1 件になる$/u, function (this: World, field: string, code: string, candidates: string) {
  assertSingleProblem(this, field, code)
  assert.deepEqual(checkedOf(this).problems[0]?.candidates, JSON.parse(candidates))
})

Then(/^結果の `isError` が `false` で、`problems` の `code` が `([^`]+)` と `([^`]+)` の 2 件になる$/u, function (this: World, first: string, second: string) {
  assert.deepEqual(checkedOf(this).problems.map(problem => problem.code), [first, second])
})

Then(/^結果の `problems` の `candidates` が `([^`]+)` になる$/u, function (this: World, candidates: string) {
  assert.deepEqual(checkedOf(this).problems.map(problem => problem.candidates), [JSON.parse(candidates)])
})

Then('その `message` が次の文になる', function (this: World, expected: string) {
  assert.equal(messageOf(this), expandText(this, expected))
})

Then(/^その `message` の 1 行目が `([^`]+)` になる$/u, function (this: World, expected: string) {
  assert.equal(messageOf(this).split('\n', 1)[0], expected)
})

Then('結果に `stacked_on` が無い', function (this: World) {
  assert.ok(!('stacked_on' in checkedOf(this)))
})

Then(/^結果の `stacked_on` が `([^`]+)` になる$/u, function (this: World, expected: string) {
  assert.equal(checkedOf(this).stacked_on, expected)
})
