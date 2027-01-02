import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'
import { outcomeOf, replay } from '../src/vitest/outcome.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { coverageThresholds, selectTestFiles, testLevelRange } from '../src/vitest/test-levels.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const TABLE = 'component tests/\nsystem-integration tests/git.test.ts\nsystem-integration tests/npm/\n'
const FILES = { include: ['tests/**/*.test.ts'], exclude: ['node_modules/**'] }

function projectDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'test-levels-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  mkdirSync(path.join(directory, 'tests/npm'), { recursive: true })
  for (const file of ['tests/git.test.ts', 'tests/npm/install.test.ts', 'tests/parse.test.ts']) writeFileSync(path.join(directory, file), '')
  writeFileSync(path.join(directory, 'test-levels.txt'), TABLE)
  return directory
}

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

describe('selectTestFiles', () => {
  it('範囲を指定しないと、渡した設定をそのまま返す', async () => {
    await explains('実行するテストのファイルの選択のテストです。範囲を指定しない場合に、`include` と `exclude` を変更せずに返すことを確認します。')
    const directory = givenStepSync('システム統合テストのファイルを含む project がある', () => projectDirectory())
    const selected = whenStepSync('範囲を指定せずに選択する', () => selectTestFiles(FILES, directory, directory, ''))
    thenStepSync('渡した設定のままになっている', () => {
      expect(selected).toEqual(FILES)
    })
  })

  it('システム統合テスト以外の範囲を指定すると、test-levels.txt のシステム統合テストのファイルを除外する', async () => {
    await explains('実行するテストのファイルの選択のテストです。`exclude-system-integration` の場合に、`test-levels.txt` でシステム統合テストとしたファイルだけが `exclude` に加わることを確認します。')
    const directory = givenStepSync('システム統合テストのファイルを含む project がある', () => projectDirectory())
    const selected = whenStepSync('システム統合テスト以外の範囲で選択する', () => selectTestFiles(FILES, directory, directory, 'exclude-system-integration'))
    thenStepSync('システム統合テストのファイルが除外に加わる', () => {
      expect(selected).toEqual({ include: FILES.include, exclude: ['node_modules/**', 'tests/git.test.ts', 'tests/npm/install.test.ts'] })
    })
  })

  it('システム統合テストだけの範囲を指定すると、test-levels.txt のシステム統合テストのファイルだけを実行する', async () => {
    await explains('実行するテストのファイルの選択のテストです。`only-system-integration` の場合に、`include` がシステム統合テストのファイルだけになることを確認します。')
    const directory = givenStepSync('システム統合テストのファイルを含む project がある', () => projectDirectory())
    const selected = whenStepSync('システム統合テストだけの範囲で選択する', () => selectTestFiles(FILES, directory, directory, 'only-system-integration'))
    thenStepSync('システム統合テストのファイルだけになる', () => {
      expect(selected).toEqual({ include: ['tests/git.test.ts', 'tests/npm/install.test.ts'], exclude: FILES.exclude })
    })
  })

  it('テストの設定が project の下のディレクトリにあっても、project からのパスで照合する', async () => {
    await explains('実行するテストのファイルの選択のテストです。vitest の設定が project の直下に無い場合も、`test-levels.txt` の行を、project からのパスで照合することを確認します。')
    const root = givenStepSync('vitest の設定が cli/ にある project がある', () => {
      const directory = mkdtempSync(path.join(tmpdir(), 'test-levels-'))
      onTestFinished(() => {
        rmSync(directory, { recursive: true, force: true })
      })
      mkdirSync(path.join(directory, 'cli/tests'), { recursive: true })
      writeFileSync(path.join(directory, 'cli/tests/git.test.ts'), '')
      writeFileSync(path.join(directory, 'test-levels.txt'), 'component cli/\nsystem-integration cli/tests/git.test.ts\n')
      return directory
    })
    const selected = whenStepSync('システム統合テストだけの範囲で選択する', () => selectTestFiles(FILES, path.join(root, 'cli'), root, 'only-system-integration'))
    thenStepSync('設定のディレクトリからのパスで返す', () => {
      expect(selected.include).toEqual(['tests/git.test.ts'])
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
