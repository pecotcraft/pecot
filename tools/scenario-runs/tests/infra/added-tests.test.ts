/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished } from 'vitest'

import { installFakeResponses, printNul, shellQuote, unexpectedFakeCalls } from '../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('CI-ALL-TEST')

const COMMAND = path.resolve(import.meta.dirname, '../../bin/system-pickles.mjs')
const FEATURE = 'libs/sample/features/sample.feature'
const VITEST = 'libs/sample/tests/git.test.ts'
const BATS = 'libs/sample/tests/git.bats'
const OUTSIDE = { inputs: [{ runtime: 'node tools/scenario-runs/bin/system-pickles.mjs hash libs/sample/features @github' }] }
const TARGETS = {
  'test-features': { options: { command: 'cucumber-js --tags \'not @github\'' } },
  'test-features-github': OUTSIDE,
  'test-lib': { metadata: { systemIntegrationTests: [VITEST] } },
  'test-hooks': { metadata: { systemIntegrationTests: [BATS] } },
}

type Files = Readonly<Record<string, string>>

// 先頭の行の @module-tag は、vitest がこのファイルのタグとして読み取るので、連結して作成する
function vitestSource(level: string, ...lines: readonly string[]): string {
  return ['/**', ['@module', `tag ${level}`].join('-'), '*/', ...lines, ''].join('\n')
}

function vitestCase(name: string): string {
  return `it('${name}', () => {})`
}

function batsSource(tags: string, ...names: readonly string[]): string {
  return [`# bats file_tags=feature:SAMPLE,${tags}`, ...names.map(name => `@test "${name}" {\n    true\n}`), ''].join('\n')
}

function scenario(tags: string, name: string): string {
  return `  ${tags}\n  Scenario: ${name}\n    Given 前提\n`
}

function featureSource(...scenarios: readonly string[]): string {
  return `Feature: 試しの機能\n\n${scenarios.join('\n')}`
}

// git は、変更したファイルの一覧と、base と head の本文を答えるテストダブルに替える。base は、渡した commit との merge-base にする
function repositoryOf(base: Files, head: Files): string {
  const root = mkdtempSync(path.join(tmpdir(), 'added-tests-'))
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true })
  })
  mkdirSync(path.join(root, 'libs/sample'), { recursive: true })
  writeFileSync(path.join(root, 'libs/sample/project.json'), JSON.stringify({ name: 'sample', targets: TARGETS }))
  const bin = path.join(root, 'bin')
  mkdirSync(bin)
  const changed = new Set([...Object.keys(base), ...Object.keys(head)])
  const shown = ([commit, files]: readonly [string, Files]) => Object.entries(files).map(([file, text]) => ({ pattern: shellQuote(`show ${commit}:${file}`), body: `printf '%s' ${shellQuote(text)}` }))
  installFakeResponses(bin, 'git', [
    { pattern: '\'rev-parse --show-toplevel\'', body: 'pwd -P' },
    { pattern: '\'ls-files -z --\'*', body: printNul(['libs/sample/project.json']) },
    { pattern: '\'merge-base main head\'', body: 'echo base' },
    { pattern: '\'diff --name-only --no-renames -z base head\'', body: printNul([...changed]) },
    ...shown(['base', base]),
    ...shown(['head', head]),
    { pattern: '\'show \'*', body: 'exit 128' },
  ])
  return root
}

function runAdded(root: string) {
  const bin = path.join(root, 'bin')
  const done = spawnSync(process.execPath, [COMMAND, 'added', 'main', 'head', ...Object.keys(TARGETS)], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` } })
  expect(unexpectedFakeCalls(bin, 'git')).toEqual([])
  return done
}

function addedOf(root: string): unknown {
  const done = runAdded(root)
  expect(done.stderr).toBe('')
  return JSON.parse(done.stdout)
}

describe('added', () => {
  it('追加したシステム統合テストのシナリオを、実行するテストスイートごとに出力する', async () => {
    await explains('追加したシナリオの判定のテストです。テスト環境につなぐテストスイートにはシナリオのキーを、ほかのテストスイートには識別子を出力し、システムテストと eval のシナリオは出力しないことを確認します。')
    const old = scenario('@system-integration @SAMPLE-MCP-GIT-001-001', '前からある例')
    const root = givenStepSync('4 種類のシナリオを追加した変更がある', () => repositoryOf(
      { [FEATURE]: featureSource(old) },
      { [FEATURE]: featureSource(
        old,
        scenario('@system-integration @SAMPLE-MCP-GIT-001-002', 'git の例'),
        scenario('@system-integration @github @SAMPLE-MCP-GIT-001-003', 'GitHub の例'),
        scenario('@system @SAMPLE-MCP-GIT-001-004', 'システムテストの例'),
        scenario('@system-integration @eval @SAMPLE-MCP-GIT-001-005', 'eval の例'),
      ) },
    ))
    const added = whenStepSync('追加したテストを求める', () => addedOf(root))
    thenStepSync('テストスイートごとの指定と件数を出力する', () => {
      expect(added).toEqual({
        'sample:test-features': { scenarios: [], added: ['@SAMPLE-MCP-GIT-001-002'], count: 1 },
        'sample:test-features-github': { scenarios: [`${FEATURE}#GitHub の例`], added: [], count: 1 },
      })
    })
  })

  it('Scenario Outline を追加すると、行ごとのキーと、1 件の件数を出力する', async () => {
    await explains('追加したシナリオの件数のテストです。`Examples` が 2 行ある場合に、2 行のキーを出力し、件数は識別子の数の 1 件になることを確認します。')
    const outline = '  @system-integration @github @SAMPLE-MCP-GIT-001-001\n  Scenario Outline: <値> の例\n    Given 前提\n\n    Examples:\n      | 値 |\n      | 1 |\n      | 2 |\n'
    const root = givenStepSync('2 行の Scenario Outline を追加した変更がある', () => repositoryOf({}, { [FEATURE]: featureSource(outline) }))
    const added = whenStepSync('追加したテストを求める', () => addedOf(root))
    thenStepSync('2 つのキーと、1 件の件数を出力する', () => {
      expect(added).toEqual({ 'sample:test-features-github': { scenarios: [`${FEATURE}#1 の例`, `${FEATURE}#2 の例`], added: [], count: 1 } })
    })
  })

  it.for([
    { name: '名前を変更した', after: scenario('@system-integration @SAMPLE-MCP-GIT-001-001', '新しい名前') },
    { name: '識別子を変更した', after: scenario('@system-integration @SAMPLE-MCP-GIT-002-001', '例') },
    { name: 'step を変更した', after: '  @system-integration @SAMPLE-MCP-GIT-001-001\n  Scenario: 例\n    Given 別の前提\n' },
  ])('シナリオの $name だけの変更では、何も出力しない', async ({ name, after }) => {
    await explains(`追加したシナリオの判定のテストです。前からあるシナリオの${name}場合に、追加と判定しないことを確認します。`)
    const root = givenStepSync(`シナリオの${name}変更がある`, () => repositoryOf(
      { [FEATURE]: featureSource(scenario('@system-integration @SAMPLE-MCP-GIT-001-001', '例')) },
      { [FEATURE]: featureSource(after) },
    ))
    const added = whenStepSync('追加したテストを求める', () => addedOf(root))
    thenStepSync('追加したテストが無い', () => {
      expect(added).toEqual({})
    })
  })

  it('test-features が実行するシナリオに識別子が無いと、シナリオの名前を示して失敗する', async () => {
    await explains('追加したシナリオの判定のテストです。識別子が無いとシナリオを選択できないため、対象のシナリオを示して失敗することを確認します。')
    const root = givenStepSync('識別子の無いシナリオを追加した変更がある', () => repositoryOf({}, { [FEATURE]: featureSource(scenario('@system-integration', '例')) }))
    const done = whenStepSync('追加したテストを求める', () => runAdded(root))
    thenStepSync('シナリオの名前を示して失敗する', () => {
      expect(done.status).not.toBe(0)
      expect(done.stderr).toContain(`シナリオの識別子がありません: ${FEATURE}#例`)
    })
  })

  it('vitest と bats のシステム統合テストのファイルに追加したテストだけを、行と名前で出力する', async () => {
    await explains('追加したテストの判定のテストです。前からあるテスト・飛ばすテスト・`testFeature` の呼び出しを除き、vitest ではファイルと行を、bats ではファイルと名前を出力することを確認します。')
    const head = ['testFeature(\'SAMPLE\')', vitestCase('前からある例'), 'describe(\'git\', () => {', `  ${vitestCase('追加した例')}`, '  it.for([1, 2])(\'%s の例\', () => {})', '  it.skip(\'飛ばす例\', () => {})', '})']
    const root = givenStepSync('vitest と bats のテストを追加した変更がある', () => repositoryOf(
      { [VITEST]: vitestSource('system-integration', vitestCase('前からある例')), [BATS]: batsSource('system-integration', '前からある例') },
      { [VITEST]: vitestSource('system-integration', ...head), [BATS]: batsSource('system-integration', '前からある例', '追加した (例)') },
    ))
    const added = whenStepSync('追加したテストを求める', () => addedOf(root))
    thenStepSync('追加したテストの指定と件数を出力する', () => {
      expect(added).toEqual({
        'sample:test-lib': { scenarios: [], added: [`${VITEST}:7`, `${VITEST}:8`], count: 2 },
        'sample:test-hooks': { scenarios: [], added: [`${BATS}#追加した (例)`], count: 1 },
      })
    })
  })

  it('システム統合テストではないファイルのテストと、別のファイルに移動したテストは出力しない', async () => {
    await explains('追加したテストの判定のテストです。コンポーネントテストのファイルに追加したテストと、名前を変えずに別のファイルへ移動したテストを、追加と判定しないことを確認します。')
    const root = givenStepSync('コンポーネントテストの追加と、テストの移動をした変更がある', () => repositoryOf(
      { 'libs/sample/tests/old.test.ts': vitestSource('system-integration', vitestCase('移動する例')) },
      { [VITEST]: vitestSource('system-integration', vitestCase('移動する例')), 'libs/sample/tests/part.test.ts': vitestSource('component', vitestCase('部品の例')), [BATS]: batsSource('component', '部品の例') },
    ))
    const added = whenStepSync('追加したテストを求める', () => addedOf(root))
    thenStepSync('追加したテストが無い', () => {
      expect(added).toEqual({})
    })
  })

  it('bats のシステム統合テストのファイルに @test 以外の書き方のテストがあると、ファイルを示して失敗する', async () => {
    await explains('追加したテストの判定のテストです。`bats_test_function` のテストは名前を静的に求められないため、対象のファイルを示して失敗することを確認します。')
    const root = givenStepSync('bats_test_function を呼び出す bats のファイルを追加した変更がある', () => repositoryOf({}, { [BATS]: `${batsSource('system-integration', '例')}bats_test_function --description "例" -- run_case\n` }))
    const done = whenStepSync('追加したテストを求める', () => runAdded(root))
    thenStepSync('ファイルを示して失敗する', () => {
      expect(done.status).not.toBe(0)
      expect(done.stderr).toContain(`システム統合テストは @test で記載します: ${BATS}`)
    })
  })
})
