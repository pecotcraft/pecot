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
  const loaded: unknown = await import(pathToFileURL(path.join(REPO_ROOT, 'libs/repo/scenario-runs/src/system-pickles.mjs')).href)
  if (!isSystemPickles(loaded)) throw new Error('system-pickles.mjs に changedScenarioNames と hashOf がありません')
  return loaded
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
    'Feature: 例の機能',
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

Given('開発者が、PR のブランチで、Rule の文だけを変更している', function (this: FeatureRunWorld) {
  setVersions(this, ORIGINAL, { ...ORIGINAL, rule: '変更後の Rule' })
})

Given('開発者が、PR のブランチで、テスト環境につなぐ target が実行しないシナリオだけを変更している', function (this: FeatureRunWorld) {
  const base = { ...ORIGINAL, hasIntegration: false }
  setVersions(this, base, { ...base, evalStep: '変更後の採点の結果が出る' })
})

const TWO: FeatureText = { ...ORIGINAL, secondStep: '2 つ目の結果が出る' }

Given('`.feature` に、テスト環境につなぐ target が実行するシナリオが 2 つある', function (this: FeatureRunWorld) {
  setVersions(this, TWO, TWO)
})

Given('開発者が、PR のブランチで、そのうち 1 つのシナリオの step を変更している', function (this: FeatureRunWorld) {
  setVersions(this, TWO, { ...TWO, secondStep: '変更後の 2 つ目の結果が出る' })
})

// push で起動する CI が、変更したシナリオを求める処理を実行する
When('開発者が、変更を PR に push する', async function (this: FeatureRunWorld) {
  const { changedScenarioNames } = await loadSystemPickles()
  const state = stateOf(this)
  state.changed = changedScenarioNames(state.base, state.head)
})

Then('実行の対象になるシナリオが、1 つも無い', function (this: FeatureRunWorld) {
  const { changed } = stateOf(this)
  if (changed?.length !== 0) throw new Error(`実行の対象になるシナリオがあります: ${String(changed)}`)
})

Then('変更したシナリオだけが、実行の対象になる', function (this: FeatureRunWorld) {
  const { changed } = stateOf(this)
  if (changed?.join('\n') !== 'テスト環境につなぐ 2 つ目の例') throw new Error(`実行の対象になるシナリオが違います: ${String(changed)}`)
})

async function writeAndHash(world: FeatureRunWorld, text: FeatureText): Promise<void> {
  const { hashOf } = await loadSystemPickles()
  mkdirSync(world.fixture, { recursive: true })
  writeFileSync(path.join(world.fixture, 'sample.feature'), featureText(text))
  stateOf(world).hashes.push(hashOf(world.fixture))
}

Given('PR の CI で、テスト環境につなぐ target が成功している', async function (this: FeatureRunWorld) {
  await writeAndHash(this, ORIGINAL)
})

When('開発者が、Rule の文と eval のシナリオだけを変更して、PR に push する', async function (this: FeatureRunWorld) {
  await writeAndHash(this, { ...ORIGINAL, rule: '変更後の Rule', evalStep: '変更後の採点の結果が出る' })
})

const CHANGED_STEP: FeatureText = { ...ORIGINAL, integrationStep: '変更後の結果が出る' }

When('開発者が、テスト環境につなぐ target が実行するシナリオの step を変更して、PR に push する', async function (this: FeatureRunWorld) {
  await writeAndHash(this, CHANGED_STEP)
})

Given('その後に、開発者が、テスト環境につなぐ target が実行するシナリオの step を変更している', async function (this: FeatureRunWorld) {
  await writeAndHash(this, CHANGED_STEP)
})

// nx は、入力のハッシュが前の実行と同じときに、前回の結果を使用する
Then('前回の結果が使用される', function (this: FeatureRunWorld) {
  const [before, after] = stateOf(this).hashes
  if (before === undefined || before !== after) throw new Error(`ハッシュが変わりました: ${String(before)} → ${String(after)}`)
})

Then('前回の結果が使用されない', function (this: FeatureRunWorld) {
  const [before, after] = stateOf(this).hashes
  if (before === undefined || after === undefined || before === after) throw new Error(`ハッシュが変わっていません: ${String(before)}`)
})

// 入力のハッシュが前回と異なると、nx は target のコマンドを実行する。CI が確認に使用する環境変数を渡して、そのコマンドを実行する
When('CI が、テスト環境を確保する前に、前回の結果を使用できるかを確認する', function (this: FeatureRunWorld) {
  const result = spawnSync('node', ['libs/repo/scenario-runs/bin/test-features.mjs', '--project', 'pecot-workflow'], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: { ...process.env, PECOT_TEST_FEATURES_CACHE_ONLY: '1' },
  })
  const state = stateOf(this)
  state.status = result.status ?? undefined
  state.stderr = result.stderr
})

Then('シナリオが実行されない', function (this: FeatureRunWorld) {
  const { stderr } = stateOf(this)
  if (!stderr.includes('Scenario を実行せずに終了します')) throw new Error(`シナリオを実行しない旨の出力がありません: ${stderr}`)
})

// CI のワークフローが、前回の結果を使用できないことと読む終了コード
const CACHE_MISS = 75

Then('前回の結果を使用できないことが、CI に返る', function (this: FeatureRunWorld) {
  const { status, stderr } = stateOf(this)
  if (status !== CACHE_MISS) throw new Error(`終了コードが ${String(status)} です: ${stderr}`)
})
