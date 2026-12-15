import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { literal, runDocumentString, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

const WORKFLOW_FEATURE = 'plugins/pecot-workflow/cli/tests/features/plan.feature'
const ACTION_FEATURE = 'actions/tests/features/ops.feature'
const LIBS_FEATURE = 'libs/text-rules/tests/features/text.feature'
const STEPS = ['    Given 前提がある', '    When 操作する', '      """', '      入力', '      """', '    Then 結果になる'].join('\n')

const scenarioSchema = z.object({ name: z.string(), level: z.string(), eval: z.boolean() })
const requirementsSchema = z.array(z.object({
  id: z.string(),
  rule: z.string(),
  file: z.string(),
  owner: z.string(),
  feature: z.string(),
  scenarios: z.array(scenarioSchema),
}))
type Requirement = z.infer<typeof requirementsSchema>[number]

function project(world: RequirementsWorld, relative: string, name: string): void {
  writeText(world.directory, relative, `${JSON.stringify({ name })}\n`)
}

// 一時のリポを git で管理する。git ls-files で .feature を探す実装も、ファイルを走査する実装も、同じ木を読める
function trackAll(world: RequirementsWorld): void {
  const options = { cwd: world.directory, encoding: 'utf8' } as const
  for (const arguments_ of [['init', '-q'], ['add', '-A']]) {
    const run = spawnSync('git', arguments_, options)
    assert.equal(run.status, 0, run.stderr)
  }
}

function parsed(world: RequirementsWorld): readonly Requirement[] {
  const command = world.command
  assert.ok(command, 'When の step が実行されていない')
  assert.equal(command.status, 0, `requirements が失敗した: ${command.stderr}`)
  const list = requirementsSchema.parse(JSON.parse(command.stdout))
  return list.toSorted((a, b) => a.id.localeCompare(b.id))
}

Given(literal('一時のリポの plugins/・actions/・libs/ に、識別子のある Rule・無い Rule・Rule の外の Scenario がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  project(this, 'plugins/pecot-workflow/project.json', 'pecot-workflow')
  project(this, 'actions/project.json', 'pecot-actions')
  project(this, 'libs/text-rules/project.json', 'text-rules')
  writeText(this.directory, WORKFLOW_FEATURE, [
    'Feature: 計画',
    '',
    '  @component',
    '  Scenario: Rule の外の Scenario',
    STEPS,
    '',
    '  @req-001',
    '  Rule: 識別子のある Rule',
    '',
    '    @component-integration',
    '    Scenario: 識別子のあるシナリオ',
    STEPS,
    '',
    '    @system @eval',
    '    Scenario: eval のシナリオ',
    STEPS,
    '',
    '  Rule: 識別子の無い Rule',
    '',
    '    @component',
    '    Scenario: 識別子の無いシナリオ',
    STEPS,
    '',
  ].join('\n'))
  writeText(this.directory, ACTION_FEATURE, [
    'Feature: 操作',
    '',
    '  @req-002',
    '  Rule: Action の Rule',
    '',
    '    @component',
    '    Scenario: Action のシナリオ',
    STEPS,
    '',
  ].join('\n'))
  writeText(this.directory, LIBS_FEATURE, [
    'Feature: 文字',
    '',
    '  @req-003',
    '  Rule: libs の Rule',
    '',
    '    @component',
    '    Scenario: libs のシナリオ',
    STEPS,
    '',
  ].join('\n'))
  trackAll(this)
})

Given(literal('Feature に `@system`、識別子のある Rule に `@eval` があり、その配下の Scenario にはタグが無い'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  project(this, 'plugins/pecot-visual/project.json', 'pecot-visual')
  writeText(this.directory, 'plugins/pecot-visual/cli/tests/features/skill.feature', [
    '@system',
    'Feature: スキル',
    '',
    '  @req-005 @eval',
    '  Rule: eval のある Rule',
    '',
    '    Scenario: タグの無いシナリオ',
    STEPS,
    '',
  ].join('\n'))
  trackAll(this)
})

Given(literal('一時のリポの plugins/ の 2 つの Rule に、同じ `@req-003` がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  project(this, 'plugins/pecot-workflow/project.json', 'pecot-workflow')
  project(this, 'plugins/pecot-visual/project.json', 'pecot-visual')
  const first = 'plugins/pecot-workflow/cli/tests/features/a.feature'
  const second = 'plugins/pecot-visual/cli/tests/features/b.feature'
  // 2 つのタグの行が違うように、2 つ目のファイルにはコメントを足す
  writeText(this.directory, first, ['Feature: A', '', '  @req-003', '  Rule: 1 つ目', '', '    @component', '    Scenario: シナリオ A', STEPS, ''].join('\n'))
  writeText(this.directory, second, ['Feature: B', '# 行をずらすコメント', '', '  @req-003', '  Rule: 2 つ目', '', '    @component', '    Scenario: シナリオ B', STEPS, ''].join('\n'))
  this.tagLocations = [`${first}:3`, `${second}:4`]
  trackAll(this)
})

When(literal('開発者が `interface-spec requirements --root <一時のリポ>` を実行する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { FIXTURE: this.directory })
})

Then(literal('plugins/ と actions/ の識別子のある Rule だけが、JSON の配列で出力される'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, rule, file }) => ({ id, rule, file }))
  assert.deepEqual(found, [
    { id: 'req-001', rule: '識別子のある Rule', file: WORKFLOW_FEATURE },
    { id: 'req-002', rule: 'Action の Rule', file: ACTION_FEATURE },
  ])
})

Then(literal('各要件に、`.feature` のある nx project の名前がある'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, owner, feature }) => ({ id, owner, feature }))
  assert.deepEqual(found, [
    { id: 'req-001', owner: 'pecot-workflow', feature: '計画' },
    { id: 'req-002', owner: 'pecot-actions', feature: '操作' },
  ])
})

Then(literal('各シナリオに、名前・テストレベル・eval の有無がある'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, scenarios }) => ({ id, scenarios }))
  assert.deepEqual(found, [
    {
      id: 'req-001',
      scenarios: [
        { name: '識別子のあるシナリオ', level: 'component-integration', eval: false },
        { name: 'eval のシナリオ', level: 'system', eval: true },
      ],
    },
    { id: 'req-002', scenarios: [{ name: 'Action のシナリオ', level: 'component', eval: false }] },
  ])
})

Then(literal('その Scenario のテストレベルが `system`、eval の有無が真になる'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, scenarios }) => ({ id, scenarios }))
  assert.deepEqual(found, [{ id: 'req-005', scenarios: [{ name: 'タグの無いシナリオ', level: 'system', eval: true }] }])
})

Then(literal('2 つの Rule の場所を示すエラーを出力する'), function (this: RequirementsWorld) {
  const command = this.command
  assert.ok(command, 'When の step が実行されていない')
  const reported = this.tagLocations.filter(location => command.stderr.includes(location))
  assert.deepEqual(reported, this.tagLocations, `標準エラーに 2 つの場所が無い: ${command.stderr}`)
})

Then(literal('終了コードが 1 になる'), function (this: RequirementsWorld) {
  assert.equal(this.command?.status, 1)
})
