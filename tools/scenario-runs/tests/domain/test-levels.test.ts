/**
@module-tag component
*/
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { describe, expect, it, onTestFinished } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

interface TestLevels {
  readonly takeTestLevelTags: () => string
}

function isTestLevels(value: unknown): value is TestLevels {
  return typeof value === 'object' && value !== null && 'takeTestLevelTags' in value
}

// cucumber.mjs が読み込む素の .mjs なので、型の無いモジュールとして読み込む
async function loadTestLevels(): Promise<TestLevels> {
  const loaded: unknown = await import(pathToFileURL(path.resolve(import.meta.dirname, '../../src/cucumber/test-levels.mjs')).href)
  if (!isTestLevels(loaded)) throw new Error('test-levels.mjs に takeTestLevelTags がありません')
  return loaded
}

function setTestLevels(value: string | undefined): void {
  const before = process.env['PECOT_TEST_LEVELS']
  onTestFinished(() => {
    if (before === undefined) delete process.env['PECOT_TEST_LEVELS']
    else process.env['PECOT_TEST_LEVELS'] = before
  })
  if (value === undefined) delete process.env['PECOT_TEST_LEVELS']
  else process.env['PECOT_TEST_LEVELS'] = value
}

function setAddedTests(value: string): void {
  onTestFinished(() => {
    delete process.env['PECOT_ADDED_TESTS']
  })
  process.env['PECOT_ADDED_TESTS'] = value
}

describe('takeTestLevelTags', () => {
  it.for([
    { name: '未設定', value: undefined, expected: '' },
    { name: 'システム統合テスト以外の指定', value: 'exclude-system-integration', expected: 'not @system-integration' },
    { name: 'システム統合テストだけの指定', value: 'only-system-integration', expected: '@system-integration' },
  ])('環境変数が $name のとき、範囲のタグの式を返し、環境変数を削除する', async ({ name, value, expected }) => {
    await explains(`Cucumber.js に渡すタグの式のテストです。\`PECOT_TEST_LEVELS\` が${name}の場合に、範囲のタグの式を返し、シナリオが起動するプロセスに環境変数を引き継がないことを確認します。`)
    givenStepSync(`環境変数の値を${name}にする`, () => {
      setTestLevels(value)
    })
    const { takeTestLevelTags } = await whenStep('タグの式の処理を読み込む', async () => await loadTestLevels())
    const tags = whenStepSync('タグの式を求める', () => takeTestLevelTags())
    thenStepSync('範囲のタグの式を返し、環境変数を削除する', () => {
      expect(tags).toBe(expected)
      expect(process.env['PECOT_TEST_LEVELS']).toBeUndefined()
    })
  })

  it('追加したシナリオの識別子を渡すと、そのシナリオだけを選択するタグの式を返し、環境変数を削除する', async () => {
    await explains('Cucumber.js に渡すタグの式のテストです。`PECOT_ADDED_TESTS` に識別子が 2 つある場合に、2 つのシナリオだけを選択する式を返し、シナリオが起動するプロセスに環境変数を引き継がないことを確認します。')
    givenStepSync('追加したシナリオの識別子を 2 つ渡す', () => {
      setTestLevels('only-system-integration')
      setAddedTests('["@A-MCP-B-001-001","@A-MCP-B-001-002"]')
    })
    const { takeTestLevelTags } = await whenStep('タグの式の処理を読み込む', async () => await loadTestLevels())
    const tags = whenStepSync('タグの式を求める', () => takeTestLevelTags())
    thenStepSync('2 つのシナリオだけを選択する式を返し、環境変数を削除する', () => {
      expect(tags).toBe('@system-integration and (@A-MCP-B-001-001 or @A-MCP-B-001-002)')
      expect(process.env['PECOT_ADDED_TESTS']).toBeUndefined()
    })
  })

  it.for([
    { name: '空の配列', levels: 'only-system-integration', value: '[]', message: 'PECOT_ADDED_TESTS は、シナリオの識別子の空でない配列の JSON にします: []' },
    { name: '識別子ではない値', levels: 'only-system-integration', value: '["@a or @b"]', message: 'PECOT_ADDED_TESTS は、シナリオの識別子の空でない配列の JSON にします: ["@a or @b"]' },
    { name: 'システム統合テスト以外の範囲', levels: 'exclude-system-integration', value: '["@A-MCP-B-001-001"]', message: 'PECOT_ADDED_TESTS は、PECOT_TEST_LEVELS=only-system-integration と一緒に指定します' },
  ])('追加したシナリオの指定が $name のとき、誤りを示して失敗する', async ({ name, levels, value, message }) => {
    await explains(`Cucumber.js に渡すタグの式のテストです。\`PECOT_ADDED_TESTS\` の指定が${name}の場合に、すべてのシナリオを実行せずに、誤りを示す例外を投げることを確認します。`)
    givenStepSync(`追加したシナリオの指定を${name}にする`, () => {
      setTestLevels(levels)
      setAddedTests(value)
    })
    const { takeTestLevelTags } = await whenStep('タグの式の処理を読み込む', async () => await loadTestLevels())
    const outcome = whenStepSync('タグの式を求める', () => outcomeOf(() => takeTestLevelTags()))
    thenStepSync('誤りを示す例外を投げる', () => {
      expect(() => replay(outcome)).toThrow(message)
    })
  })
})
