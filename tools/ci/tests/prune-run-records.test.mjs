/**
@module-tag system-integration
*/
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../living-docs/src/vitest/step.js'

testFeature('CI-ALL-MIGRATION')

const require = createRequire(import.meta.url)
const MODULES = ['version-actions.cjs', 'package-version-actions.cjs', 'actions-version-actions.cjs']
const RECORD = 'plugins/pecot-workflow/features/runs/gone/20261201T000000000Z-ccccccc-001.json'

// Scenario の無くなった記録を commit した一時の git のリポ
function repositoryWithOrphan() {
  const root = mkdtempSync(path.join(tmpdir(), 'ci-prune-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args) => execFileSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root })
  git('init', '--quiet', '--initial-branch=main')
  mkdirSync(path.dirname(path.join(root, RECORD)), { recursive: true })
  writeFileSync(path.join(root, RECORD), JSON.stringify({ schema: 4, feature: 'f', scenario: '@scenario-gone-001', kind: 'eval', result: 'passed', commit: 'c', executed_at: 't', read_files: { known: true, files: [] }, eval: null }))
  git('add', '--all')
  git('commit', '--quiet', '--message', 'record')
  return root
}

describe('afterAllProjectsVersioned', () => {
  it.each(MODULES)('%s は、記録を削除して削除したファイルを返し、2 回目は何も返さない', async (name) => {
    await explains('版上げの後の処理のテストです。Scenario の無くなった実行の記録がある場合に削除してパスを返し、同じ処理をもう一度呼んでも失敗しないことを確認します。')
    const { afterAllProjectsVersioned } = require(`../src/release/${name}`)
    const root = givenStepSync('Scenario の無くなった記録を commit したリポがある', () => repositoryWithOrphan())
    const results = await whenStep('2 回呼ぶ', async () => [
      await afterAllProjectsVersioned(root, { dryRun: false }),
      await afterAllProjectsVersioned(root, { dryRun: false }),
    ])
    thenStepSync('1 回目だけが削除したファイルを返す', () => {
      expect(results).toEqual([{ changedFiles: [], deletedFiles: [RECORD] }, { changedFiles: [], deletedFiles: [] }])
      expect(existsSync(path.join(root, RECORD))).toBe(false)
    })
  })

  it('dry-run では記録を削除しない', async () => {
    await explains('版上げの後の処理のテストです。dry-run の場合に記録を削除せず、削除したファイルを空で返すことを確認します。')
    const { afterAllProjectsVersioned } = require('../src/release/version-actions.cjs')
    const root = givenStepSync('Scenario の無くなった記録を commit したリポがある', () => repositoryWithOrphan())
    const result = await whenStep('dry-run で呼ぶ', () => afterAllProjectsVersioned(root, { dryRun: true }))
    thenStepSync('記録が残る', () => {
      expect(result).toEqual({ changedFiles: [], deletedFiles: [] })
      expect(existsSync(path.join(root, RECORD))).toBe(true)
    })
  })
})
