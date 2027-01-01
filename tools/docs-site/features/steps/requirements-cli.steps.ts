import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { copyInterface, copyProject, copySkill, copyTargets, featureText, trackAll } from './fixture.js'
import type { RuleSpec } from './fixture.js'
import { literal, runInterfaceSpec, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

// project のディレクトリと、その .feature の Feature の名前
const PROJECTS = [
  { directory: 'plugins/pecot-workflow', feature: 'pecot-workflow' },
  { directory: 'packages/pecot-actions', feature: 'pecot-actions' },
  { directory: 'libs/text-rules', feature: '文字の規則' },
  { directory: '.githooks', feature: 'hook の規則' },
] as const

const requirementSchema = z.object({
  id: z.string(),
  rule: z.string(),
  feature: z.string(),
  file: z.string(),
  line: z.number(),
}).loose()
const outputSchema = z.object({ requirements: z.array(requirementSchema) })
type Requirement = z.infer<typeof requirementSchema>

function parsed(world: RequirementsWorld): readonly Requirement[] {
  const command = world.command
  assert.ok(command, 'When の step が実行されていない')
  assert.equal(command.status, 0, `requirements が失敗した: ${command.stderr}`)
  const { requirements } = outputSchema.parse(JSON.parse(command.stdout))
  return requirements.toSorted((a, b) => a.id.localeCompare(b.id))
}

function stderr(world: RequirementsWorld): string {
  const command = world.command
  assert.ok(command, 'When の step が実行されていない')
  return command.stderr
}

Given(literal('リポジトリに、pecot-workflow・pecot-actions・text-rules・githooks の 4 つの project がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  for (const { directory } of PROJECTS) copyProject(this.directory, directory)
})

// 各 project の .feature を、rules の Rule で作成する
function writeFeatures(world: RequirementsWorld, rules: (feature: string, index: number) => readonly RuleSpec[]): void {
  for (const [index, { directory, feature }] of PROJECTS.entries()) writeText(world.directory, `${directory}/features/a.feature`, featureText(feature, rules(feature, index)))
  if (world.fakeBin === '') trackAll(world.directory)
}

function identified(feature: string, index: number): RuleSpec {
  return { tag: `@req-a-00${String(index + 1)}`, rule: `${feature} の Rule` }
}

Given(literal('どの project にも、識別子のある Rule がある'), function (this: RequirementsWorld) {
  writeFeatures(this, (feature, index) => [identified(feature, index)])
})

Given(literal('どの project にも、識別子の無い Rule がある'), function (this: RequirementsWorld) {
  writeFeatures(this, (feature, index) => [identified(feature, index), { rule: '識別子の無い Rule' }])
})

Given(literal('pecot-workflow の Rule と pecot-visual の Rule に、同じ識別子がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  const first = 'plugins/pecot-workflow/features/a.feature'
  const second = 'plugins/pecot-visual/features/a.feature'
  // 2 つのタグの行が違うように、2 つ目のファイルには Feature の説明を足す
  writeText(this.directory, first, featureText('pecot-workflow', [{ tag: '@req-a-003', rule: '1 つ目' }]))
  writeText(this.directory, second, featureText('pecot-visual', [{ tag: '@req-a-003', rule: '2 つ目' }], ['  行をずらす説明']))
  this.tagLocations = [`${first}:3`, `${second}:4`]
  if (this.fakeBin === '') trackAll(this.directory)
})

Given(literal('pecot-workflow に、名前が `issue_check` の MCP のツールがある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  copyInterface(this.directory, 'pecot-workflow', ['issue_check'])
})

Given(literal('pecot-workflow に、名前が `issue_check` のスキルがある'), function (this: RequirementsWorld) {
  copySkill(this.directory, 'pecot-workflow', 'issue_check')
})

Given(literal('名前が `issue_check` の Feature に、識別子のある Rule がある'), function (this: RequirementsWorld) {
  writeText(this.directory, 'plugins/pecot-workflow/features/a.feature', featureText('issue_check', [{ tag: '@req-a-001', rule: 'Issue を確かめる' }]))
  if (this.fakeBin === '') trackAll(this.directory)
})

When(literal('開発者が、要件の一覧を取得する'), function (this: RequirementsWorld) {
  runInterfaceSpec(this, 'requirements')
})

Then(literal('要件の一覧に、4 つの project の識別子のある Rule だけが表示される'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, file }) => ({ id, file }))
  assert.deepEqual(found, PROJECTS.map(({ directory }, index) => ({ id: `req-a-00${String(index + 1)}`, file: `${directory}/features/a.feature` })))
})

Then(literal('どの要件にも、識別子・Rule の文・Feature の名前・Rule の場所が表示される'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, rule, feature, file, line }) => ({ id, rule, feature, file, line }))
  assert.deepEqual(found, PROJECTS.map(({ directory, feature }, index) => ({
    id: `req-a-00${String(index + 1)}`,
    rule: `${feature} の Rule`,
    feature,
    file: `${directory}/features/a.feature`,
    line: 4,
  })))
})

Then(literal('識別子の重複が、2 つの Rule の場所とともに報告される'), function (this: RequirementsWorld) {
  const text = stderr(this)
  const reported = this.tagLocations.filter(location => text.includes(location))
  assert.deepEqual(reported, this.tagLocations, `標準エラーに 2 つの場所が無い: ${text}`)
})

Then(literal('`issue_check` が MCP のツールとスキルの両方の名前であることが報告される'), function (this: RequirementsWorld) {
  const text = stderr(this)
  const line = text.split('\n').find(item => item.includes('issue_check'))
  assert.ok(line !== undefined && line.includes('MCP tool') && line.includes('skill'), `名前と 2 つの主題を示す行が無い: ${text}`)
})
