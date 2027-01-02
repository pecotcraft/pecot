/**
@module-tag component
*/
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { describe, expect, it, onTestFinished } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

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
})
