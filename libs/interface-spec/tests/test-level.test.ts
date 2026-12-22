import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { explains } from '../src/vitest/explains.js'
import { outcomeOf, replay } from '../src/vitest/outcome.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { blobReporter, levelSetupFile, levelThresholds, otherLevelFiles, selectedLevels } from '../src/vitest/test-level.js'

const THRESHOLDS = { lines: 90, branches: 90, functions: 90, statements: 90 }

// project.json と test-levels.txt と、テストレベルの違うテストのファイルを持つ一時の project を作成する。
function makeProject(table: string | undefined): string {
  const project = mkdtempSync(path.join(tmpdir(), 'test-level-'))
  onTestFinished(() => {
    rmSync(project, { recursive: true, force: true })
  })
  writeFileSync(path.join(project, 'project.json'), '{}\n')
  if (table !== undefined) writeFileSync(path.join(project, 'test-levels.txt'), table)
  for (const file of ['cli/src/a.test.ts', 'cli/tests/b.test.ts', 'cli/tests/e2e/c.test.mjs', 'cli/tests/helper.ts', 'cli/node_modules/d.test.ts']) {
    mkdirSync(path.dirname(path.join(project, file)), { recursive: true })
    writeFileSync(path.join(project, file), '')
  }
  return project
}

const TABLE = 'component cli/src/\ncomponent-integration cli/tests/\nsystem cli/tests/e2e/\n'

describe('selectedLevels', () => {
  it.for([
    { name: '変数が無い', environment: {} },
    { name: '変数が空文字', environment: { PECOT_TEST_LEVEL: '' } },
  ])('$name と、テストレベルを選ばない', async ({ environment }) => {
    await explains('`PECOT_TEST_LEVEL` を読む関数のテストです。変数が存在しないか空の場合に、すべてのテストレベルを実行する `undefined` を返すことを確認します。')
    const given = givenStepSync('PECOT_TEST_LEVEL を持たない環境変数がある', () => environment)
    const levels = whenStepSync('選んだテストレベルを読む', () => selectedLevels(given))
    thenStepSync('undefined を返す', () => {
      expect(levels).toBeUndefined()
    })
  })

  it('テストレベルを , で並べると、その集合を返す', async () => {
    await explains('`PECOT_TEST_LEVEL` を読む関数のテストです。`,` で区切った 2 つのテストレベルを渡した場合に、その 2 つの集合を返すことを確認します。')
    const environment = givenStepSync('テストレベルを 2 つ並べた環境変数がある', () => ({ PECOT_TEST_LEVEL: 'component,system' }))
    const levels = whenStepSync('選んだテストレベルを読む', () => selectedLevels(environment))
    thenStepSync('2 つのテストレベルの集合を返す', () => {
      expect([...levels ?? []].toSorted((a, b) => a.localeCompare(b))).toEqual(['component', 'system'])
    })
  })
})

describe('otherLevelFiles', () => {
  it('テストレベルを選ばないと、除外するファイルを返さない', async () => {
    await explains('vitest の `exclude` に追加するファイルを求める関数のテストです。テストレベルを選ばない場合に、空の配列を返すことを確認します。')
    const project = givenStepSync('テストレベルの違うテストのファイルを持つ project がある', () => makeProject(TABLE))
    const files = whenStepSync('テストレベルを選ばずに、除外するファイルを求める', () => otherLevelFiles(path.join(project, 'cli'), {}))
    thenStepSync('空の配列を返す', () => {
      expect(files).toEqual([])
    })
  })

  it('テストレベルを選ぶと、ほかのテストレベルのテストのファイルを、設定のディレクトリからのパスで返す', async () => {
    await explains('vitest の `exclude` に追加するファイルを求める関数のテストです。`component` を選んだ場合に、ほかのテストレベルのテストのファイルだけを返し、`node_modules` とテストでないファイルを含まないことを確認します。')
    const project = givenStepSync('テストレベルの違うテストのファイルを持つ project がある', () => makeProject(TABLE))
    const files = whenStepSync('component を選んで、除外するファイルを求める', () => otherLevelFiles(path.join(project, 'cli'), { PECOT_TEST_LEVEL: 'component' }))
    thenStepSync('component-integration と system のテストのファイルだけを返す', () => {
      expect(files.toSorted((a, b) => a.localeCompare(b))).toEqual(['tests/b.test.ts', 'tests/e2e/c.test.mjs'])
    })
  })

  it('テストレベルの表が無い project でテストレベルを選ぶと、例外を投げる', async () => {
    await explains('vitest の `exclude` に追加するファイルを求める関数のテストです。`test-levels.txt` が存在しない project でテストレベルを選んだ場合に、表が存在しないことを伝える例外を投げることを確認します。')
    const project = givenStepSync('テストレベルの表を持たない project がある', () => makeProject(undefined))
    const outcome = whenStepSync('component を選んで、除外するファイルを求める', () => outcomeOf(() => otherLevelFiles(path.join(project, 'cli'), { PECOT_TEST_LEVEL: 'component' })))
    thenStepSync('表が無いことを伝える例外を投げる', () => {
      expect(() => replay(outcome)).toThrow('test-levels.txt が無い')
    })
  })
})

describe('levelThresholds', () => {
  it('テストレベルを選ばないと、閾値をそのまま返す', async () => {
    await explains('カバレッジの閾値を決める関数のテストです。テストレベルを選ばない場合に、渡した閾値をそのまま返すことを確認します。')
    const given = givenStepSync('90% の閾値がある', () => THRESHOLDS)
    const thresholds = whenStepSync('テストレベルを選ばずに、閾値を求める', () => levelThresholds(given, {}))
    thenStepSync('渡した閾値を返す', () => {
      expect(thresholds).toEqual(THRESHOLDS)
    })
  })

  it('テストレベルを選ぶと、閾値を外す', async () => {
    await explains('カバレッジの閾値を決める関数のテストです。テストレベルを選んだ場合に、1 つのテストレベルだけのカバレッジで判定しないよう、空の閾値を返すことを確認します。')
    const given = givenStepSync('90% の閾値がある', () => THRESHOLDS)
    const thresholds = whenStepSync('component を選んで、閾値を求める', () => levelThresholds(given, { PECOT_TEST_LEVEL: 'component' }))
    thenStepSync('空の閾値を返す', () => {
      expect(thresholds).toEqual({})
    })
  })
})

describe('blobReporter', () => {
  const ENVIRONMENT = { PECOT_TEST_LEVEL: 'system,component', NX_TASK_TARGET_TARGET: 'test-cli' }

  it('テストレベルを選んでカバレッジを取る nx の実行では、設定とテストレベルから決まる場所に blob を書く', async () => {
    await explains('カバレッジを合算するための blob の reporter を決める関数のテストです。テストレベルを選び、`--coverage` を付けた nx の実行の場合に、target・設定のパス・テストレベルから決まるファイルを返し、前の実行の blob を削除することを確認します。')
    const { project, stale } = givenStepSync('前の実行の blob を持つ project がある', () => {
      const root = makeProject(TABLE)
      const old = path.join(root, 'test-results/test-cli/blob/cli__vitest.config.ts/system.json')
      mkdirSync(path.dirname(old), { recursive: true })
      writeFileSync(old, '')
      return { project: root, stale: old }
    })
    const reporters = whenStepSync('blob の reporter を求める', () => blobReporter(path.join(project, 'cli/vitest.config.ts'), ENVIRONMENT, ['vitest', 'run', '--coverage']))
    thenStepSync('決まった場所の blob を返し、前の実行の blob を削除する', () => {
      expect(reporters).toEqual([['blob', { outputFile: path.join(project, 'test-results/test-cli/blob/cli__vitest.config.ts/component+system.json') }]])
      expect(existsSync(stale)).toBe(false)
    })
  })

  it.for([
    { name: 'テストレベルを選ばない', environment: { NX_TASK_TARGET_TARGET: 'test-cli' }, argv: ['--coverage'] },
    { name: 'nx の target の外で実行する', environment: { PECOT_TEST_LEVEL: 'component' }, argv: ['--coverage'] },
    { name: 'カバレッジを取らない', environment: ENVIRONMENT, argv: ['run'] },
    { name: 'カバレッジを false にする', environment: ENVIRONMENT, argv: ['--coverage.enabled=false'] },
  ])('$name と、blob を書かない', async ({ environment, argv }) => {
    await explains('カバレッジを合算するための blob の reporter を決める関数のテストです。テストレベル・nx の target・カバレッジの指定のどれかが欠けた実行の場合に、reporter を返さないことを確認します。')
    const project = givenStepSync('project がある', () => makeProject(TABLE))
    const reporters = whenStepSync('blob の reporter を求める', () => blobReporter(path.join(project, 'cli/vitest.config.ts'), environment, argv))
    thenStepSync('reporter を返さない', () => {
      expect(reporters).toEqual([])
    })
  })

  it('--coverage.enabled の書き方でも、blob を書く', async () => {
    await explains('カバレッジを合算するための blob の reporter を決める関数のテストです。`--coverage.enabled` でカバレッジを指定した場合にも、blob の reporter を返すことを確認します。')
    const project = givenStepSync('project がある', () => makeProject(TABLE))
    const reporters = whenStepSync('blob の reporter を求める', () => blobReporter(path.join(project, 'cli/vitest.config.ts'), ENVIRONMENT, ['--coverage.enabled']))
    thenStepSync('reporter を 1 つ返す', () => {
      expect(reporters).toHaveLength(1)
    })
  })

  it('project の外の設定を渡すと、例外を投げる', async () => {
    await explains('カバレッジを合算するための blob の reporter を決める関数のテストです。`project.json` を持つディレクトリの外の設定を渡した場合に、project が存在しないことを伝える例外を投げることを確認します。')
    const directory = givenStepSync('project.json を持たないディレクトリがある', () => {
      const root = mkdtempSync(path.join(tmpdir(), 'test-level-'))
      onTestFinished(() => {
        rmSync(root, { recursive: true, force: true })
      })
      return root
    })
    const outcome = whenStepSync('blob の reporter を求める', () => outcomeOf(() => blobReporter(path.join(directory, 'vitest.config.ts'), ENVIRONMENT, ['--coverage'])))
    thenStepSync('project が無いことを伝える例外を投げる', () => {
      expect(() => replay(outcome)).toThrow('project が無い')
    })
  })
})

describe('levelSetupFile', () => {
  it('テストから PECOT_TEST_LEVEL を消す setup のファイルを指す', async () => {
    await explains('vitest の `setupFiles` に追加するファイルのパスのテストです。パスのファイルが存在し、このテストの環境変数に `PECOT_TEST_LEVEL` が存在しないことを確認します。')
    const file = givenStepSync('vitest の設定が読み込む setup のファイルのパスがある', () => levelSetupFile)
    const hasFile = whenStepSync('setup のファイルの有無を読む', () => existsSync(file))
    thenStepSync('ファイルが存在し、環境変数に PECOT_TEST_LEVEL が無い', () => {
      expect(hasFile).toBe(true)
      expect(process.env['PECOT_TEST_LEVEL']).toBeUndefined()
    })
  })
})
