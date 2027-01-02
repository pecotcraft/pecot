/**
@module-tag component-integration
*/
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it } from 'vitest'

import { attachOutput } from '../src/vitest/attach.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'
import { outcomeOf, replay } from '../src/vitest/outcome.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { coverageThresholds, testLevelRange, testLevelTags } from '../src/vitest/test-levels.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const ROOT = path.resolve(import.meta.dirname, '../../..')
const LEVEL_ARGS = path.resolve(import.meta.dirname, '../bin/vitest-level-args.sh')

describe('testLevelRange', () => {
  it.for([
    { name: '未設定', value: undefined, expected: undefined },
    { name: '空文字', value: '', expected: undefined },
    { name: 'システム統合テスト以外の指定', value: 'exclude-system-integration', expected: 'exclude-system-integration' },
    { name: 'システム統合テストだけの指定', value: 'only-system-integration', expected: 'only-system-integration' },
  ])('環境変数が $name のとき、対応する範囲を返す', async ({ name, value, expected }) => {
    await explains(`実行するテストレベルの範囲のテストです。\`PECOT_TEST_LEVELS\` が${name}の場合に、範囲が \`${String(expected)}\` になることを確認します。`)
    const given = givenStepSync(`環境変数の値を${name}にする`, () => value)
    const range = whenStepSync('範囲を求める', () => testLevelRange(given))
    thenStepSync('対応する範囲を返す', () => {
      expect(range).toBe(expected)
    })
  })

  it('決まっていない値を渡すと、指定できる値を示して失敗する', async () => {
    await explains('実行するテストレベルの範囲のテストです。`system` のように決まっていない値の場合に、指定できる 2 つの値を示す例外を投げることを確認します。')
    const value = givenStepSync('環境変数の値を system にする', () => 'system')
    const outcome = whenStepSync('範囲を求める', () => outcomeOf(() => testLevelRange(value)))
    thenStepSync('指定できる値を示す例外を投げる', () => {
      expect(() => replay(outcome)).toThrow('PECOT_TEST_LEVELS は exclude-system-integration か only-system-integration にします: system')
    })
  })
})

describe('testLevelTags', () => {
  it('4 つのテストレベルを、テストピラミッドの下の段から並べて定義する', async () => {
    await explains('vitest の設定に記載するタグの定義のテストです。定義に無いタグは vitest がエラーにするため、4 つのテストレベルだけを定義していることを確認します。')
    const definitions = givenStepSync('vitest の設定に記載するタグの定義がある', () => testLevelTags)
    const names = whenStepSync('タグの名前を読む', () => definitions.map(tag => tag.name))
    thenStepSync('4 つのテストレベルの名前になる', () => {
      expect(names).toEqual(['component', 'component-integration', 'system', 'system-integration'])
    })
  })
})

describe('vitest-level-args.sh', () => {
  it.for([
    { name: '空文字', value: '', status: 0, stdout: '', stderr: '' },
    { name: 'システム統合テスト以外の指定', value: 'exclude-system-integration', status: 0, stdout: '--tags-filter=!system-integration\n', stderr: '' },
    { name: 'システム統合テストだけの指定', value: 'only-system-integration', status: 0, stdout: '--tags-filter=system-integration --experimental.preParse\n', stderr: '' },
    { name: '決まっていない値', value: 'system', status: 2, stdout: '', stderr: ['ERROR: PECOT_TEST_LEVELS に指定できない値です: system', '指定できる値: exclude-system-integration, only-system-integration', ''].join('\n') },
  ])('環境変数が $name のとき、終了コード $status で終了し、範囲に合わせた vitest の引数を出力する', async ({ name, value, status, stdout, stderr }) => {
    await explains(`実行するテストレベルの範囲を、vitest の引数に変換するスクリプトのテストです。\`PECOT_TEST_LEVELS\` が${name}の場合の、終了コードと出力を確認します。`)
    const environment = givenStepSync(`環境変数の値を${name}にする`, () => ({ ...process.env, PECOT_TEST_LEVELS: value }))
    const done = whenStepSync('スクリプトを実行する', () => {
      const result = spawnSync('bash', [LEVEL_ARGS], { encoding: 'utf8', env: environment })
      attachOutput('vitest-level-args.sh', result.status ?? undefined, result.stdout, result.stderr)
      return result
    })
    thenStepSync('範囲に合わせた引数か、指定できる値を出力する', () => {
      expect({ status: done.status, stdout: done.stdout, stderr: done.stderr }).toEqual({ status, stdout, stderr })
    })
  })

  it.for([
    { name: 'システム統合テストだけの指定', levels: 'only-system-integration', status: 0, stdout: `--tags-filter=system-integration --experimental.preParse ${ROOT}/libs/a/tests/git.test.ts:12 ${ROOT}/libs/a/tests/git.test.ts:30\n`, stderr: '' },
    { name: 'システム統合テスト以外の指定', levels: 'exclude-system-integration', status: 2, stdout: '', stderr: 'ERROR: PECOT_ADDED_TESTS は、PECOT_TEST_LEVELS=only-system-integration と一緒に指定します\n' },
  ])('追加したテストを渡し、範囲が $name のとき、終了コード $status で終了する', async ({ name, levels, status, stdout, stderr }) => {
    await explains(`PR で追加したテストを、vitest の引数に変換するスクリプトのテストです。\`PECOT_TEST_LEVELS\` が${name}の場合の、終了コードと出力を確認します。`)
    const environment = givenStepSync('追加したテストを 2 件にする', () => ({ ...process.env, PECOT_TEST_LEVELS: levels, PECOT_ADDED_TESTS: JSON.stringify(['libs/a/tests/git.test.ts:12', 'libs/a/tests/git.test.ts:30']) }))
    const done = whenStepSync('スクリプトを実行する', () => {
      const result = spawnSync('bash', [LEVEL_ARGS], { encoding: 'utf8', env: environment })
      attachOutput('vitest-level-args.sh', result.status ?? undefined, result.stdout, result.stderr)
      return result
    })
    thenStepSync('追加したテストのファイルと行か、指定の誤りを出力する', () => {
      expect({ status: done.status, stdout: done.stdout, stderr: done.stderr }).toEqual({ status, stdout, stderr })
    })
  })
})

describe('coverageThresholds', () => {
  it.for([
    { name: '範囲を指定しない', range: '', expected: { thresholds: { lines: 90 } } },
    { name: 'システム統合テスト以外の範囲を指定する', range: 'exclude-system-integration', expected: { thresholds: { lines: 90 } } },
    { name: 'システム統合テストだけの範囲を指定する', range: 'only-system-integration', expected: {} },
  ])('$name と、範囲に合わせてカバレッジの閾値を設定する', async ({ name, range, expected }) => {
    await explains(`カバレッジの閾値のテストです。条件が「${name}」の場合に、閾値の設定が期待どおりになることを確認します。`)
    const thresholds = givenStepSync('行の閾値を 90 にする', () => ({ lines: 90 }))
    const result = whenStepSync('設定に書く閾値を求める', () => coverageThresholds(thresholds, range))
    thenStepSync('システム統合テストだけのときは、閾値を設定しない', () => {
      expect(result).toEqual(expected)
    })
  })
})
