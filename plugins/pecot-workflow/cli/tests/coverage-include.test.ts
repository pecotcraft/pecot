/**
@module-tag component
*/
// vitest 5 は coverage.include が実在ファイルに当たらないと、閾値を判定せずに成功する。
// include の空振りで、行カバレッジの閾値が判定されないまま通るのを、ここで止める。
import { globSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'
import config from '../vitest.config.js'
import { readBaseline } from './parity/baseline.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const cliRoot = path.resolve(import.meta.dirname, '..')

describe('coverage', () => {
  const coverage = config.test?.coverage

  it('include の各パターンが、tests 以外の実在ファイルに当たる', async () => {
    await explains('vitest のカバレッジの設定のテストです。`include` の各パターンが、`tests` 以外の実在するファイルに当たることを確認します。')
    const include = givenStepSync('カバレッジの include のパターンがある', () => coverage?.include ?? [])
    const unmatched = whenStepSync('当たるファイルが無いパターンを集める', () => {
      return {
        count: include.length,
        unmatched: include.filter(
          // 当たるファイルが 0 件の場合も、every は真になり unmatched に入る。
          pattern => globSync(pattern, { cwd: cliRoot }).every(file => file.includes('/tests/')),
        ),
      }
    })
    thenStepSync('パターンが 1 つ以上あり、当たらないパターンが無い', () => {
      expect(unmatched.count).toBeGreaterThan(0)
      expect(unmatched.unmatched).toEqual([])
    })
  })

  it('cli project の include が、tests/mcp/ の実在するテストに当たる', async () => {
    await explains('vitest のカバレッジの設定のテストです。`cli` project の `include` が、`tests/mcp/` の実在するテストのファイルに当たることを確認します。')
    const include = givenStepSync('cli project の include がある', () => {
      const project = config.test?.projects?.find(entry => typeof entry === 'object' && 'test' in entry && entry.test.name === 'cli')
      return typeof project === 'object' && 'test' in project ? project.test.include ?? [] : []
    })
    const matched = whenStepSync('include に当たる tests/mcp/ のファイルを集める', () => {
      return include.flatMap(pattern => globSync(pattern, { cwd: cliRoot })).filter(file => file.startsWith('tests/mcp/'))
    })
    thenStepSync('tools-list.test.ts と resources.test.ts を含む', () => {
      expect(matched).toContain('tests/mcp/tools-list.test.ts')
      expect(matched).toContain('tests/mcp/resources.test.ts')
    })
  })

  it('skills project の include が、tests/skills/ の実在するテストに当たる', async () => {
    await explains('vitest のカバレッジの設定のテストです。`skills` project の `include` が、`tests/skills/` の実在するテストのファイルに当たることを確認します。')
    const include = givenStepSync('skills project の include がある', () => {
      const project = config.test?.projects?.find(entry => typeof entry === 'object' && 'test' in entry && entry.test.name === 'skills')
      return typeof project === 'object' && 'test' in project ? project.test.include ?? [] : []
    })
    const matched = whenStepSync('include に当たるファイルを集める', () => include.flatMap(pattern => globSync(pattern, { cwd: cliRoot })))
    thenStepSync('skills の tool-names.test.ts を含む', () => {
      expect(matched).toContain('tests/skills/tool-names.test.ts')
    })
  })

  it('lines の閾値は baseline の行カバレッジと 90 の大きいほう', async () => {
    await explains('vitest のカバレッジの設定のテストです。行カバレッジの閾値が、`baseline` の行カバレッジと 90 のうち大きいほうの値になっていることを確認します。')
    const baseline = givenStepSync('baseline に cli の行カバレッジがある', () => readBaseline().cli.lineCoverage)
    const threshold = whenStepSync('カバレッジの設定から lines の閾値を読む', () => coverage?.thresholds?.lines)
    thenStepSync('lines の閾値が baseline の行カバレッジと 90 の大きいほうになっている', () => {
      expect(threshold).toBe(Math.max(baseline, 90))
    })
  })
})
