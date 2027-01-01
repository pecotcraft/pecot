/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished } from 'vitest'

import { installFakeResponses, printNul, unexpectedFakeCalls } from '../../../../workflow-core/tests/_helpers/fake-executables.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const COMMAND = path.resolve(import.meta.dirname, '../../bin/system-pickles.mjs')
const EXCLUDE = 'exclude-system-integration'
const ONLY = 'only-system-integration'

interface Target {
  readonly inputs?: readonly unknown[]
  readonly metadata?: Readonly<Record<string, unknown>>
  readonly options?: Readonly<Record<string, unknown>>
}

function feature(...tags: readonly string[]): string {
  const scenarios = tags.map((tag, index) => `  ${tag}\n  Scenario: 例 ${String(index)}\n    Given 前提\n    When 操作\n    Then 結果\n`)
  return `Feature: 試しの機能\n\n${scenarios.join('\n')}`
}

interface Suites {
  readonly targets: Readonly<Record<string, Target>>
  readonly features?: Readonly<Record<string, string>>
  // libs/repo/features/ の .feature
  readonly shared?: Readonly<Record<string, string>>
}

// project が 1 つのリポのディレクトリ。git は、ルートと project.json の一覧だけを答えるテストダブルに替える
function repositoryOf({ targets, features = {}, shared = {} }: Suites): string {
  const root = mkdtempSync(path.join(tmpdir(), 'system-pickles-'))
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true })
  })
  const files = {
    'libs/sample/project.json': JSON.stringify({ name: 'sample', targets }),
    ...Object.fromEntries(Object.entries(features).map(([name, text]) => [`libs/sample/features/${name}`, text])),
    ...Object.fromEntries(Object.entries(shared).map(([name, text]) => [`libs/repo/features/${name}`, text])),
  }
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), text)
  }
  const bin = path.join(root, 'bin')
  mkdirSync(bin)
  installFakeResponses(bin, 'git', [
    { pattern: '\'rev-parse --show-toplevel\'', body: 'pwd -P' },
    { pattern: '\'ls-files -z --\'*', body: printNul(['libs/sample/project.json']) },
  ])
  return root
}

function outputOf(command: string, root: string, targets: readonly string[]): unknown {
  const bin = path.join(root, 'bin')
  const done = spawnSync(process.execPath, [COMMAND, command, ...targets], { cwd: root, encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` } })
  expect(done.stderr).toBe('')
  expect(unexpectedFakeCalls(bin, 'git')).toEqual([])
  return JSON.parse(done.stdout)
}

function suitesOf(root: string, targets: readonly string[]): unknown {
  return outputOf('suites', root, targets)
}

const OUTSIDE = { inputs: [{ runtime: 'node libs/repo/scenario-runs/bin/system-pickles.mjs hash libs/sample/features @github' }] }

describe('suites', () => {
  it.for([
    { name: 'システム統合テストのファイルを宣言しない', metadata: {}, expected: [EXCLUDE] },
    { name: 'システム統合テストのファイルを宣言する', metadata: { systemIntegrationTests: ['libs/sample/tests/git.test.ts'] }, expected: [EXCLUDE, ONLY] },
  ])('テストスイートが、$name と、宣言に合わせた範囲を出力する', async ({ name, metadata, expected }) => {
    await explains(`テストスイートごとの範囲の一覧のテストです。vitest のテストスイートが「${name}」場合に、実行するテストがある範囲だけを出力することを確認します。`)
    const root = givenStepSync('vitest のテストスイートを持つ project がある', () => repositoryOf({ targets: { 'test-lib': { metadata } } }))
    const suites = whenStepSync('範囲の一覧を求める', () => suitesOf(root, ['test-lib', 'test-features']))
    thenStepSync('宣言に合わせた範囲を出力する', () => {
      expect(suites).toEqual({ 'sample:test-lib': expected })
    })
  })

  it.for([
    { name: 'システムテストだけ', tags: ['@system'], expected: [EXCLUDE] },
    { name: 'システム統合テストだけ', tags: ['@system-integration'], expected: [ONLY] },
    { name: 'システムテストとシステム統合テスト', tags: ['@system', '@system-integration'], expected: [EXCLUDE, ONLY] },
    { name: 'eval だけ', tags: ['@system @eval'], expected: [] },
  ])('test-features のシナリオが $name なら、シナリオのある範囲を出力する', async ({ name, tags, expected }) => {
    await explains(`テストスイートごとの範囲の一覧のテストです。\`test-features\` のシナリオが${name}の場合に、実行するシナリオがある範囲だけを出力することを確認します。`)
    const root = givenStepSync('.feature を持つ project がある', () => repositoryOf({ targets: { 'test-features': {} }, features: { 'sample.feature': feature(...tags) } }))
    const suites = whenStepSync('範囲の一覧を求める', () => suitesOf(root, ['test-features']))
    thenStepSync('シナリオのある範囲を出力する', () => {
      expect(suites).toEqual({ 'sample:test-features': expected })
    })
  })

  it('コマンドがタグで絞るテストスイートは、タグに当たるシナリオだけで範囲を決める', async () => {
    await explains('テストスイートごとの範囲の一覧のテストです。`test-features` は `--tags` の式で、テスト環境につなぐ target は入力のタグで絞る場合に、それぞれが実行するシナリオの範囲だけを出力することを確認します。')
    const root = givenStepSync('GitHub につなぐシナリオだけがシステム統合テストの project がある', () => repositoryOf({
      targets: { 'test-features': { options: { command: 'cucumber-js --tags \'not @github\'' } }, 'test-features-github': OUTSIDE },
      features: { 'sample.feature': feature('@system', '@system-integration @github') },
    }))
    const suites = whenStepSync('範囲の一覧を求める', () => suitesOf(root, ['test-features', 'test-features-github']))
    thenStepSync('target が実行するシナリオの範囲を出力する', () => {
      expect(suites).toEqual({ 'sample:test-features': [EXCLUDE], 'sample:test-features-github': [ONLY] })
    })
  })

  it('開発ツールの test-features は、inputs に書いた libs/repo/features/ の .feature のシナリオで範囲を決める', async () => {
    await explains('テストスイートごとの範囲の一覧のテストです。開発ツールの `.feature` は `libs/repo/features/` にあります。`inputs` に書いた `.feature` のシナリオだけで範囲を決めることを確認します。')
    const root = givenStepSync('開発ツールの 2 つの .feature のうち、1 つだけを inputs に書いた project がある', () => repositoryOf({
      targets: { 'test-features': { inputs: ['{projectRoot}/features/**/*', '{workspaceRoot}/libs/repo/features/repo-hook-*.feature'] } },
      features: { 'steps.ts': '' },
      shared: { 'repo-hook-sample.feature': feature('@system-integration'), 'repo-command-sample.feature': feature('@system') },
    }))
    const suites = whenStepSync('範囲の一覧を求める', () => suitesOf(root, ['test-features']))
    thenStepSync('inputs に書いた .feature のシナリオの範囲だけを出力する', () => {
      expect(suites).toEqual({ 'sample:test-features': [ONLY] })
    })
  })

  it('構文に誤りのある .feature があると、すべての範囲を出力する', async () => {
    await explains('テストスイートごとの範囲の一覧のテストです。Gherkin として読めない `.feature` がある場合に、テストの実行で誤りが見つかるよう、すべての範囲を出力することを確認します。')
    const root = givenStepSync('構文に誤りのある .feature を持つ project がある', () => repositoryOf({ targets: { 'test-features': {} }, features: { 'broken.feature': 'Feature: 試しの機能\n\n  Scenario: 例\n    Given 前提\n    step ではない行\n' } }))
    const suites = whenStepSync('範囲の一覧を求める', () => suitesOf(root, ['test-features']))
    thenStepSync('すべての範囲を出力する', () => {
      expect(suites).toEqual({ 'sample:test-features': [EXCLUDE, ONLY] })
    })
  })
})

describe('scenarios', () => {
  it('テスト環境につなぐ target が実行するシナリオのキーごとに、そのシナリオの Rule の文を出力する', async () => {
    await explains('今あるシナリオの一覧のテストです。Rule の中のシナリオと Scenario Outline には Rule の文を、Rule の外のシナリオには空の文字列を出力し、target が実行しないシナリオは出力しないことを確認します。')
    const root = givenStepSync('Rule の中と外にシナリオのある .feature を持つ project がある', () => repositoryOf({
      targets: { 'test-features-github': OUTSIDE },
      features: {
        'sample.feature': [
          'Feature: 試しの機能',
          '',
          '  @system @github',
          '  Scenario: Rule の外',
          '    Given 前提',
          '',
          '  Rule: 決まり',
          '',
          '    @system-integration @github',
          '    Scenario: Rule の中',
          '      Given 前提',
          '',
          '    @system @github',
          '    Scenario Outline: 値が <値> の例',
          '      Given <値> がある',
          '',
          '      Examples:',
          '        | 値 |',
          '        | 1  |',
          '',
          '    @component',
          '    Scenario: 実行しない',
          '      Given 前提',
          '',
        ].join('\n'),
      },
    }))
    const scenarios = whenStepSync('シナリオの一覧を求める', () => outputOf('scenarios', root, ['test-features-github']))
    thenStepSync('シナリオのキーごとに Rule の文を出力する', () => {
      expect(scenarios).toEqual({
        'sample:test-features-github': {
          'libs/sample/features/sample.feature#Rule の外': '',
          'libs/sample/features/sample.feature#Rule の中': '決まり',
          'libs/sample/features/sample.feature#値が 1 の例': '決まり',
        },
      })
    })
  })
})
