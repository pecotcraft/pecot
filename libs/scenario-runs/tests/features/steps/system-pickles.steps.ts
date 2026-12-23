/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import { REPO_ROOT } from './world.js'
import type { FeatureRunWorld } from './world.js'

interface SystemPickles {
  readonly changedScenarioNames: (before: string | undefined, after: string | undefined) => string[] | undefined
  readonly hashOf: (directory: string) => string
}

function isSystemPickles(value: unknown): value is SystemPickles {
  return typeof value === 'object' && value !== null && 'changedScenarioNames' in value && 'hashOf' in value
}

// tsx の無い job でも実行する素の .mjs なので、型の無いモジュールとして読み込む
async function loadSystemPickles(): Promise<SystemPickles> {
  const loaded: unknown = await import(pathToFileURL(path.join(REPO_ROOT, 'libs/scenario-runs/src/system-pickles.mjs')).href)
  if (!isSystemPickles(loaded)) throw new Error('system-pickles.mjs に changedScenarioNames と hashOf がありません')
  return loaded
}

function requirePush(command: string): void {
  if (command.trim() !== 'git push') throw new Error(`git push ではありません: ${command}`)
}

interface Versions {
  base: string
  head: string
  changed: string[] | undefined
  hashes: string[]
  status: number | undefined
  stderr: string
}

const states = new WeakMap<FeatureRunWorld, Versions>()

function stateOf(world: FeatureRunWorld): Versions {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: Versions = { base: '', head: '', changed: undefined, hashes: [], status: undefined, stderr: '' }
  states.set(world, created)
  return created
}

interface FeatureText {
  readonly rule: string
  readonly integrationStep: string
  readonly secondStep?: string
  readonly evalStep: string
  readonly hasIntegration: boolean
}

const ORIGINAL: FeatureText = { rule: '変更前の Rule', integrationStep: '結果が出る', evalStep: '採点の結果が出る', hasIntegration: true }

function scenarioLines(tags: string, name: string, then: string): string[] {
  return [
    `    ${tags}`,
    `    Scenario: ${name}`,
    '      Given 前提がある',
    '      When 利用者が次のコマンドを実行する',
    '        """',
    '        echo ok',
    '        """',
    `      Then ${then}`,
    '',
  ]
}

function featureText(text: FeatureText): string {
  return [
    'Feature: 試しの機能',
    '',
    `  Rule: ${text.rule}`,
    '',
    ...(text.hasIntegration ? scenarioLines('@system-integration', 'テスト環境につなぐ例', text.integrationStep) : []),
    ...(text.secondStep === undefined ? [] : scenarioLines('@system-integration', 'テスト環境につなぐ 2 つ目の例', text.secondStep)),
    ...scenarioLines('@system @eval', '採点する例', text.evalStep),
    ...scenarioLines('@component', '関数の例', text.evalStep),
  ].join('\n')
}

function setVersions(world: FeatureRunWorld, base: FeatureText, head: FeatureText): void {
  const state = stateOf(world)
  state.base = featureText(base)
  state.head = featureText(head)
}

Given('開発者が、PR のブランチで、test-features-github が実行する Scenario を含む .feature の、Rule: の文だけを変更している', function (this: FeatureRunWorld) {
  setVersions(this, ORIGINAL, { ...ORIGINAL, rule: '変更後の Rule' })
})

Given('開発者が、PR のブランチで、test-features-github が実行する Scenario を 1 つも含まない .feature の step を変更している', function (this: FeatureRunWorld) {
  const base = { ...ORIGINAL, hasIntegration: false }
  setVersions(this, base, { ...base, evalStep: '変更後の採点の結果が出る' })
})

const TWO: FeatureText = { ...ORIGINAL, secondStep: '2 つ目の結果が出る' }

Given('test-features-github が実行する Scenario を 2 つ含む .feature がある', function (this: FeatureRunWorld) {
  setVersions(this, TWO, TWO)
})

Given('開発者が、PR のブランチで、そのうち 1 つの Scenario の step を変更している', function (this: FeatureRunWorld) {
  setVersions(this, TWO, { ...TWO, secondStep: '変更後の 2 つ目の結果が出る' })
})

When('開発者が次のコマンドで PR に push し、CI が変更された Scenario を求める', async function (this: FeatureRunWorld, command: string) {
  requirePush(command)
  const { changedScenarioNames } = await loadSystemPickles()
  const state = stateOf(this)
  state.changed = changedScenarioNames(state.base, state.head)
})

Then('変更された Scenario は 0 個になり、テスト環境のテストは実行されない', function (this: FeatureRunWorld) {
  const { changed } = stateOf(this)
  if (changed?.length !== 0) throw new Error(`変更された Scenario があります: ${String(changed)}`)
})

Then('変更された Scenario は、step を変更した 1 つだけになる', function (this: FeatureRunWorld) {
  const { changed } = stateOf(this)
  if (changed?.join('\n') !== 'テスト環境につなぐ 2 つ目の例') throw new Error(`変更された Scenario が違います: ${String(changed)}`)
})

async function writeAndHash(world: FeatureRunWorld, text: FeatureText): Promise<void> {
  const { hashOf } = await loadSystemPickles()
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'sample.feature'), featureText(text))
  stateOf(world).hashes.push(hashOf(world.fixture))
}

Given('PR の CI で、test-features-github が成功している', async function (this: FeatureRunWorld) {
  await writeAndHash(this, ORIGINAL)
})

When('開発者が、Rule: の文と @eval の Scenario の step だけを変更した commit を、次のコマンドで PR に push する', async function (this: FeatureRunWorld, command: string) {
  requirePush(command)
  await writeAndHash(this, { ...ORIGINAL, rule: '変更後の Rule', evalStep: '変更後の採点の結果が出る' })
})

When('開発者が、実行する Scenario の step を変更した commit を、次のコマンドで PR に push する', async function (this: FeatureRunWorld, command: string) {
  requirePush(command)
  await writeAndHash(this, { ...ORIGINAL, integrationStep: '変更後の結果が出る' })
})

Then('test-features-github の入力のハッシュは、前回と同じになる', function (this: FeatureRunWorld) {
  const [before, after] = stateOf(this).hashes
  if (before === undefined || before !== after) throw new Error(`ハッシュが変わりました: ${String(before)} → ${String(after)}`)
})

Then('test-features-github の入力のハッシュは、前回と異なる', function (this: FeatureRunWorld) {
  const [before, after] = stateOf(this).hashes
  if (before === undefined || after === undefined || before === after) throw new Error(`ハッシュが変わっていません: ${String(before)}`)
})

const CACHE_ONLY_COMMAND = 'PECOT_TEST_FEATURES_CACHE_ONLY=1 node libs/scenario-runs/bin/test-features.mjs --project pecot-workflow'

Given('PR の CI で、test-features-github の入力が前回と異なる', function (this: FeatureRunWorld) {
  stateOf(this).status = undefined
})

When('CI が、テスト環境を確保する前に、次のコマンドを実行する', function (this: FeatureRunWorld, command: string) {
  if (command.trim() !== CACHE_ONLY_COMMAND) throw new Error(`想定のコマンドではありません: ${command}`)
  const result = spawnSync('node', ['libs/scenario-runs/bin/test-features.mjs', '--project', 'pecot-workflow'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, PECOT_TEST_FEATURES_CACHE_ONLY: '1' },
  })
  const state = stateOf(this)
  state.status = result.status ?? undefined
  state.stderr = result.stderr
})

Then('コマンドは Scenario を実行せず、終了コード 75 で終了する', function (this: FeatureRunWorld) {
  const { status, stderr } = stateOf(this)
  if (status !== 75) throw new Error(`終了コードが ${String(status)} です: ${stderr}`)
  if (!stderr.includes('Scenario を実行せずに終了します')) throw new Error(`Scenario を実行しない旨の出力がありません: ${stderr}`)
})
