/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { installFakeExecutable } from '../../../workflow-core/tests/_helpers/fake-executables.js'
import { createFeatureRun } from './feature-run.js'
import { installGit, REPO_ROOT, runCommand, writeFixture } from './world.js'
import type { FeatureRunWorld } from './world.js'

// 実行する Scenario。共通の step 定義の When だけを持つ
function scenario(tags: string, name: string, command: string): string {
  return [
    `  ${tags}`,
    `  Scenario: ${name}`,
    '    When 利用者が次のコマンドを実行する',
    '      """',
    `      ${command}`,
    '      """',
    '',
  ].join('\n')
}

Given('タグ @system の Scenario と、失敗する @component-integration の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  installGit(this)
  writeFixture(this, [
    scenario('@system', 'システムテストの例', 'echo ok'),
    scenario('@component-integration', '失敗するコンポーネント統合テストの例', 'exit 1'),
  ])
})

Given('タグ @component-integration の Scenario と、失敗する @system の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [
    scenario('@component-integration', 'コンポーネント統合テストの例', 'echo ok'),
    scenario('@system', '失敗するシステムテストの例', 'exit 1'),
  ])
})

Given('タグ @component-integration の Scenario と、失敗する @system-integration の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  writeFixture(this, [
    scenario('@component-integration', 'コンポーネント統合テストの例', 'echo ok'),
    scenario('@system-integration', '失敗するシステム統合テストの例', 'exit 1'),
  ])
})

Given('タグ @system の Scenario と、タグ @system-integration の Scenario が 1 つずつある', function (this: FeatureRunWorld) {
  installGit(this)
  writeFixture(this, [
    scenario('@system', 'システムテストの例', 'echo ok'),
    scenario('@system-integration', 'システム統合テストの例', 'echo ok'),
  ])
})

Given('タグ @system の Scenario があり、Allure の結果を書く設定がある', function (this: FeatureRunWorld) {
  writeFixture(this, [scenario('@system', 'システムテストの例', 'echo ok')], true)
})

Then('1 つの Scenario だけが実行され、パスする', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  if (!this.output.includes('1 scenario (1 passed)')) throw new Error(`1 つの Scenario だけがパスした出力ではありません:\n${this.output}`)
})

Then('2 つの Scenario が実行され、パスする', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  if (!this.output.includes('2 scenarios (2 passed)')) throw new Error(`2 つの Scenario がパスした出力ではありません:\n${this.output}`)
})

interface TargetCommand {
  readonly project: string
  readonly command: string
  readonly cwd: string
}

const FEATURES_TARGET = 'test-features'
// GitHub につながない @system の Scenario も test-features で実行する project
const CI = 'ci'

// ci 以外の project.json のうち、sandboxTargets のどれかを持つものから、test-features の command と cwd を集める
function featuresCommands(sandboxTargets: readonly string[]): readonly TargetCommand[] {
  const listed = spawnSync('git', ['ls-files', '*project.json'], { cwd: REPO_ROOT, encoding: 'utf8' })
  const found: TargetCommand[] = []
  for (const file of listed.stdout.split('\n')) {
    if (file === '') continue
    // eslint-disable-next-line no-restricted-syntax -- nx の project.json の形を仮定する
    const json = JSON.parse(readFileSync(path.join(REPO_ROOT, file), 'utf8')) as { name?: string, targets?: Record<string, { options?: { command?: string, cwd?: string } } | undefined> }
    if (json.name === CI) continue
    const targets = Object.entries(json.targets ?? {})
    if (targets.every(([name]) => !sandboxTargets.includes(name))) continue
    const options = targets.find(([name]) => name === FEATURES_TARGET)?.[1]?.options
    if (options?.command !== undefined) found.push({ project: json.name ?? path.dirname(file), command: options.command, cwd: path.join(REPO_ROOT, options.cwd ?? '.') })
  }
  return found
}

// target の command のうち cucumber-js を起動する部分を取り出し、--config だけを試しの設定に替える
function withFixtureConfig(world: { readonly fixture: string }, target: TargetCommand): string {
  const cucumber = target.command.split('&&').find(part => part.includes('cucumber-js'))
  if (cucumber === undefined) throw new Error(`${target.project} の command に cucumber-js がありません: ${target.command}`)
  if (!/--config\s+\S+/u.test(cucumber)) throw new Error(`${target.project} の command に --config がありません: ${cucumber}`)
  const config = path.relative(target.cwd, path.join(world.fixture, 'cucumber.mjs'))
  return cucumber.replace(/--config\s+\S+/u, () => `--config '${config}'`).trim()
}

When('開発者が、次の target のどれかを持つ、ci 以外の各 project で、test-features のコマンドを設定のファイルだけ試しのものに替えて実行する', function (this: FeatureRunWorld, names: string) {
  const sandboxTargets = names.split('\n').map(name => name.trim()).filter(name => name !== '')
  const targets = featuresCommands(sandboxTargets)
  if (targets.length === 0) throw new Error(`${sandboxTargets.join('・')} のどれかと ${FEATURES_TARGET} を持つ project がありません`)
  this.targetRuns = targets.map((item) => {
    const command = withFixtureConfig(this, item)
    const run = runCommand(this, command, item.cwd)
    this.attach(`$ ${command}\n${run.output}`, { mediaType: 'text/plain', fileName: `${item.project} の出力` })
    return { project: item.project, ...run }
  })
})

Then('どの project でも、1 つの Scenario だけが実行され、パスする', function (this: FeatureRunWorld) {
  const failed = this.targetRuns.filter(run => run.exitCode !== 0 || !run.output.includes('1 scenario (1 passed)'))
  if (failed.length > 0) throw new Error(failed.map(run => `${run.project}（終了コード ${String(run.exitCode)}）:\n${run.output}`).join('\n'))
})

interface AllureLabel {
  readonly name: string
  readonly value: string
}

Then('Allure の結果の layer のラベルが system になる', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  const files = readdirSync(this.results).filter(name => name.endsWith('-result.json'))
  if (files.length !== 1 || files[0] === undefined) throw new Error(`Allure の結果が 1 つではありません: ${files.join(', ')}`)
  // eslint-disable-next-line no-restricted-syntax -- Allure の結果のファイルの形を仮定する
  const result = JSON.parse(readFileSync(path.join(this.results, files[0]), 'utf8')) as { readonly labels: readonly AllureLabel[] }
  const layers = result.labels.filter(label => label.name === 'layer').map(label => label.value)
  if (layers.join(',') !== 'system') throw new Error(`layer のラベルが system ではありません: ${layers.join(', ')}`)
})

const CI_FEATURES = 'libs/ci/features'
const WITH_GITHUB = '@github のある Scenario'
const WITHOUT_GITHUB = '@github の無い Scenario'

// 試しの Scenario が、自分の名前を記録するファイル
function executedLog(world: FeatureRunWorld): string {
  return path.join(world.runDirectory, 'executed.txt')
}

Given('ci に、`@github` のある `@system-integration` の Scenario と、`@github` の無い `@system-integration` の Scenario がある', function (this: FeatureRunWorld) {
  // `@github` の共通の hook は、作業ブランチの名前を読み、テスト環境のリポを clone する
  mkdirSync(this.fakeBin, { recursive: true })
  installFakeExecutable(this.fakeBin, 'git', [
    'case "$*" in',
    '  "rev-parse --show-toplevel") pwd -P ;;',
    '  "branch --show-current") echo feat/sample/1 ;;',
    '  "clone --quiet "* | *" config "*) ;;',
    '  *) echo "git の呼び出しが想定と違います: $*" >&2; exit 97 ;;',
    'esac',
    '',
  ].join('\n'))
  const record = (name: string): string => `echo '${name}' >> '${executedLog(this)}'`
  // --project の target は、リポのルートからの features のパスで .feature を読む
  writeFixture(createFeatureRun(path.join(this.runDirectory, 'libs/ci')), [
    scenario('@system-integration @github', WITH_GITHUB, record(WITH_GITHUB)),
    scenario('@system-integration', WITHOUT_GITHUB, record(WITHOUT_GITHUB)),
  ])
})

When('開発者が、次のコマンドの target を、.feature と設定のファイルだけ試しのものに替えて実行する', function (this: FeatureRunWorld, block: string) {
  const target = /^pnpm exec nx run ci:([\w-]+)$/u.exec(block.trim())?.[1]
  // eslint-disable-next-line no-restricted-syntax -- nx の project.json の形を仮定する
  const json = JSON.parse(readFileSync(path.join(REPO_ROOT, 'libs/ci/project.json'), 'utf8')) as { targets: Record<string, { options?: { command?: string, cwd?: string } } | undefined> }
  const options = Object.entries(json.targets).find(([name]) => name === target)?.[1]?.options
  if (options?.command === undefined) throw new Error(`ci に target がありません: ${block}`)
  const cwd = path.join(REPO_ROOT, options.cwd ?? '.')
  const run = options.command.includes('cucumber-js')
    ? runCommand(this, withFixtureConfig({ fixture: path.join(this.runDirectory, CI_FEATURES) }, { project: CI, command: options.command, cwd }), cwd)
    : runCommand(this, options.command.replace('node libs/', () => `node ${REPO_ROOT}/libs/`), this.runDirectory)
  this.output = run.output
  this.exitCode = run.exitCode
  this.attach(run.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

function requireExecuted(world: FeatureRunWorld, expected: string): void {
  if (world.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${world.output}`)
  const executed = existsSync(executedLog(world)) ? readFileSync(executedLog(world), 'utf8').trim() : ''
  if (executed !== expected) throw new Error(`実行された Scenario が違います: ${executed.replaceAll('\n', '・')}`)
}

Then('`@github` のある Scenario だけが実行される', function (this: FeatureRunWorld) {
  requireExecuted(this, WITH_GITHUB)
})

Then('`@github` の無い Scenario だけが実行される', function (this: FeatureRunWorld) {
  requireExecuted(this, WITHOUT_GITHUB)
})
