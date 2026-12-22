import assert from 'node:assert/strict'

import { Given, Then, When } from '@cucumber/cucumber'
import { z } from 'zod'

import { copyInterface, copySkill, copyTargets, featureText, trackAll } from './fixture.js'
import { literal, runDocumentString, temporaryDirectory, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

const WORKFLOW_FEATURE = 'plugins/pecot-workflow/cli/tests/features/a.feature'
const ACTION_FEATURE = 'libs/actions/tests/features/a.feature'
const LIBS_FEATURE = 'libs/text-rules/tests/features/a.feature'
const STEPS = ['    Given 前提がある', '    When 操作する', '      """', '      入力', '      """', '    Then 結果になる'].join('\n')

const requirementsSchema = z.array(z.object({
  id: z.string(),
  rule: z.string(),
  feature: z.string(),
  file: z.string(),
  line: z.number(),
}).loose())
type Requirement = z.infer<typeof requirementsSchema>[number]

function parsed(world: RequirementsWorld): readonly Requirement[] {
  const command = world.command
  assert.ok(command, 'When の step が実行されていない')
  assert.equal(command.status, 0, `requirements が失敗した: ${command.stderr}`)
  const list = requirementsSchema.parse(JSON.parse(command.stdout))
  return list.toSorted((a, b) => a.id.localeCompare(b.id))
}

function stderr(world: RequirementsWorld): string {
  const command = world.command
  assert.ok(command, 'When の step が実行されていない')
  return command.stderr
}

Given(literal('一時のリポの plugins/・actions/・libs/ に、識別子のある Rule・無い Rule・Rule の外の Scenario がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  writeText(this.directory, WORKFLOW_FEATURE, [
    'Feature: pecot-workflow',
    '',
    '  @component',
    '  Scenario: Rule の外の Scenario',
    STEPS,
    '',
    '  @req-a-001',
    '  Rule: 識別子のある Rule',
    '',
    '    @component-integration',
    '    Scenario: 識別子のあるシナリオ',
    STEPS,
    '',
    '  Rule: 識別子の無い Rule',
    '',
    '    @component',
    '    Scenario: 識別子の無いシナリオ',
    STEPS,
    '',
  ].join('\n'))
  writeText(this.directory, ACTION_FEATURE, featureText('pecot-actions', [{ tag: '@req-a-002', rule: 'Action の Rule' }]))
  writeText(this.directory, LIBS_FEATURE, featureText('文字', [{ tag: '@req-a-003', rule: 'libs の Rule' }]))
  trackAll(this.directory)
})

Given(literal('一時のリポの plugins/ の 2 つの Rule に、同じ `@req-a-003` がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  const first = 'plugins/pecot-workflow/cli/tests/features/a.feature'
  const second = 'plugins/pecot-visual/cli/tests/features/a.feature'
  // 2 つのタグの行が違うように、2 つ目のファイルには Feature の説明を足す
  writeText(this.directory, first, featureText('pecot-workflow', [{ tag: '@req-a-003', rule: '1 つ目' }]))
  writeText(this.directory, second, featureText('pecot-visual', [{ tag: '@req-a-003', rule: '2 つ目' }], ['  行をずらす説明']))
  this.tagLocations = [`${first}:3`, `${second}:4`]
  trackAll(this.directory)
})

Given(literal('一時のリポの plugins/ の `.feature` の Feature が `スライドの pptx への変換` で、その Rule に `@req-a-003` がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  copyInterface(this.directory, 'pecot-visual', ['slide_convert'])
  const file = 'plugins/pecot-visual/cli/tests/features/a.feature'
  writeText(this.directory, file, featureText('スライドの pptx への変換', [{ tag: '@req-a-003', rule: 'セクションのアニメーションを残す' }]))
  this.tagLocations = [`${file}:4`]
  trackAll(this.directory)
})

Given(literal('一時のリポに、`board_check` という MCP のツールとスキルがある。Feature が `board_check` の Rule に `@req-a-001` がある'), function (this: RequirementsWorld) {
  this.directory = temporaryDirectory()
  copyTargets(this.directory)
  copyInterface(this.directory, 'pecot-workflow', ['board_check'])
  copySkill(this.directory, 'pecot-workflow', 'board_check')
  writeText(this.directory, 'plugins/pecot-workflow/cli/tests/features/a.feature', featureText('board_check', [{ tag: '@req-a-001', rule: 'ボードを確かめる' }]))
  trackAll(this.directory)
})

When(literal('開発者が `interface-spec requirements --root <一時のリポ>` を実行する'), function (this: RequirementsWorld, documentString: string) {
  this.command = runDocumentString(documentString, { FIXTURE: this.directory })
})

Then(literal('plugins/ と actions/ の識別子のある Rule だけが、JSON の配列で出力される'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, file }) => ({ id, file }))
  assert.deepEqual(found, [
    { id: 'req-a-001', file: WORKFLOW_FEATURE },
    { id: 'req-a-002', file: ACTION_FEATURE },
  ])
})

Then(literal('各要件に、識別子・Rule の文・Feature の名前・場所（ファイルと Rule の行）がある'), function (this: RequirementsWorld) {
  const found = parsed(this).map(({ id, rule, feature, file, line }) => ({ id, rule, feature, file, line }))
  assert.deepEqual(found, [
    { id: 'req-a-001', rule: '識別子のある Rule', feature: 'pecot-workflow', file: WORKFLOW_FEATURE, line: 13 },
    { id: 'req-a-002', rule: 'Action の Rule', feature: 'pecot-actions', file: ACTION_FEATURE, line: 4 },
  ])
})

Then(literal('2 つの Rule の場所を示すエラーを出力する'), function (this: RequirementsWorld) {
  const text = stderr(this)
  const reported = this.tagLocations.filter(location => text.includes(location))
  assert.deepEqual(reported, this.tagLocations, `標準エラーに 2 つの場所が無い: ${text}`)
})

Then(literal('`<ファイル>:<行>` と Feature の名前を示すエラーを出力する'), function (this: RequirementsWorld) {
  const text = stderr(this)
  const [location = ''] = this.tagLocations
  const line = text.split('\n').find(item => item.startsWith(`${location}:`))
  assert.ok(line?.includes('スライドの pptx への変換'), `場所と Feature の名前を示す行が無い: ${text}`)
})

Then(literal('`board_check` と 2 つの主題を示すエラーを出力する'), function (this: RequirementsWorld) {
  const text = stderr(this)
  const line = text.split('\n').find(item => item.includes('board_check'))
  assert.ok(line !== undefined && line.includes('MCP tool') && line.includes('skill'), `名前と 2 つの主題を示す行が無い: ${text}`)
})

Then(literal('終了コードが 1 になる'), function (this: RequirementsWorld) {
  assert.equal(this.command?.status, 1)
})
