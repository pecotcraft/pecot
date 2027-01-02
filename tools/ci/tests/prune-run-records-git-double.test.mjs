/**
@module-tag component-integration
*/
// 実行の記録の整理を、git のテストダブルで確かめる。実物の git とのやり取りは prune-run-records.test.mjs が確かめる
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished } from 'vitest'

import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../living-docs/src/vitest/step.js'
import { installFakeResponses, printNul, unexpectedFakeCalls } from '../../../libs/workflow-core/tests/_helpers/fake-executables.js'

testFeature('CI-ALL-MIGRATION')

const require = createRequire(import.meta.url)
const MODULES = ['version-actions.cjs', 'package-version-actions.cjs', 'actions-version-actions.cjs']
const RECORD = 'plugins/pecot-workflow/features/runs/gone/20261201T000000000Z-ccccccc-001.json'

// Scenario の無くなった記録のあるディレクトリ。git は、ルートと HEAD のファイルの一覧だけを答える
function directoryWithOrphan() {
  const root = mkdtempSync(path.join(tmpdir(), 'ci-prune-'))
  const before = process.env.PATH
  onTestFinished(() => {
    process.env.PATH = before
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(path.dirname(path.join(root, RECORD)), { recursive: true })
  writeFileSync(path.join(root, RECORD), JSON.stringify({ schema: 4, feature: 'f', scenario: '@scenario-gone-001', kind: 'eval', result: 'passed', commit: 'c', executed_at: 't', read_files: { known: true, files: [] }, eval: null }))
  const bin = path.join(root, 'bin')
  mkdirSync(bin)
  installFakeResponses(bin, 'git', [
    { pattern: "'rev-parse --show-toplevel'", body: 'pwd -P' },
    { pattern: "'ls-tree -r -z HEAD'", body: printNul([`100644 blob ${'a'.repeat(40)}\t${RECORD}`]) },
  ])
  process.env.PATH = `${bin}${path.delimiter}${before}`
  return { root, bin }
}

describe('afterAllProjectsVersioned と git のテストダブル', () => {
  it.each(MODULES)('%s は、Scenario の無くなった記録を削除し、削除したファイルを 1 回だけ返す', async (name) => {
    await explains('バージョンの更新の後の処理のテストです。`.feature` に無い Scenario の記録がある場合に、記録を削除してパスを返すことを確認します。もう一度呼び出すと、削除するものが無いので空で返します。')
    const { afterAllProjectsVersioned } = require(`../src/release/${name}`)
    const { root, bin } = givenStepSync('Scenario の無くなった記録と、git のテストダブルがある', () => directoryWithOrphan())
    const results = await whenStep('2 回呼び出す', async () => [
      await afterAllProjectsVersioned(root, { dryRun: false }),
      await afterAllProjectsVersioned(root, { dryRun: false }),
    ])
    thenStepSync('1 回目だけが削除したファイルを返す', () => {
      expect(results).toEqual([{ changedFiles: [], deletedFiles: [RECORD] }, { changedFiles: [], deletedFiles: [] }])
      expect(existsSync(path.join(root, RECORD))).toBe(false)
      expect(unexpectedFakeCalls(bin, 'git')).toEqual([])
    })
  })

  it('dry-run を指定すると、記録を削除せず、git も起動しない', async () => {
    await explains('バージョンの更新の後の処理のテストです。dry-run の場合に、git を起動せず、記録を残したまま空の結果を返すことを確認します。')
    const { afterAllProjectsVersioned } = require('../src/release/version-actions.cjs')
    const { root, bin } = givenStepSync('Scenario の無くなった記録と、git のテストダブルがある', () => directoryWithOrphan())
    const result = await whenStep('dry-run で呼び出す', () => afterAllProjectsVersioned(root, { dryRun: true }))
    thenStepSync('記録が残り、git を起動していない', () => {
      expect(result).toEqual({ changedFiles: [], deletedFiles: [] })
      expect(existsSync(path.join(root, RECORD))).toBe(true)
      expect(existsSync(path.join(bin, 'git.calls'))).toBe(false)
    })
  })
})
