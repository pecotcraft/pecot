/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { installFakeExecutable } from '../../../../workflow-core/tests/_helpers/fake-executables.js'
import { createFeatureRun } from './feature-run.js'
import { installGit, REPO_ROOT, RUN_SCENARIOS, runCommand, runDeveloperCommand, writeFixture } from './world.js'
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

const LEVEL_TAGS: ReadonlyMap<string, string> = new Map([
  ['システムテスト', '@system'],
  ['システム統合テスト', '@system-integration'],
  ['コンポーネント統合テスト', '@component-integration'],
])

// World ごとの、テスト用の .feature に書くシナリオ
const scenarios = new WeakMap<FeatureRunWorld, string[]>()

Given(/^(失敗する)?(システムテスト|システム統合テスト|コンポーネント統合テスト)のシナリオが 1 つある$/u, function (this: FeatureRunWorld, failing: string | undefined, level: string) {
  const tag = LEVEL_TAGS.get(level)
  if (tag === undefined) throw new Error(`テストレベルのタグがありません: ${level}`)
  const added = [...scenarios.get(this) ?? [], scenario(tag, `${failing ?? ''}${level}の例`, failing === undefined ? 'echo ok' : 'exit 1')]
  scenarios.set(this, added)
  writeFixture(this, added, true)
})

When('開発者が、テスト環境につなぐ target を実行する', function (this: FeatureRunWorld) {
  installGit(this)
  runDeveloperCommand(this, RUN_SCENARIOS, REPO_ROOT)
})

const ONE_PASSED = '1 scenario (1 passed)'

Then('1 つのシナリオだけが実行される', function (this: FeatureRunWorld) {
  if (!this.output.includes(ONE_PASSED)) throw new Error(`1 つのシナリオだけがパスした出力ではありません:\n${this.output}`)
})

Then('2 つのシナリオが実行される', function (this: FeatureRunWorld) {
  if (!this.output.includes('2 scenarios (2 passed)')) throw new Error(`2 つのシナリオがパスした出力ではありません:\n${this.output}`)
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

interface FixtureCommand {
  readonly command: string
  readonly environment: Readonly<Record<string, string>>
}

// target の command のうち cucumber-js を起動する部分を取り出し、--config だけをテスト用の設定に替える。
// cucumber-js は --config の値を cwd に連結するので、FIXTURE_CONFIG は cwd からの相対パスにする
function withFixtureConfig(world: { readonly fixture: string }, target: TargetCommand): FixtureCommand {
  const cucumber = target.command.split('&&').find(part => part.includes('cucumber-js'))
  if (cucumber === undefined) throw new Error(`${target.project} の command に cucumber-js がありません: ${target.command}`)
  if (!/--config\s+\S+/u.test(cucumber)) throw new Error(`${target.project} の command に --config がありません: ${cucumber}`)
  return {
    command: cucumber.replace(/--config\s+\S+/u, () => '--config "$FIXTURE_CONFIG"').replace(/--format message:\S+/u, () => '--format "message:$FIXTURE_MESSAGES"').trim(),
    // project のディレクトリにある結果を上書きしないように、Cucumber Messages も試しの実行のディレクトリに書く
    environment: { FIXTURE_CONFIG: path.relative(target.cwd, path.join(world.fixture, 'cucumber.mjs')), FIXTURE_MESSAGES: path.join(world.fixture, 'messages.ndjson') },
  }
}

// テスト環境につなぐ target
const SANDBOX_TARGETS = ['test-features-github', 'test-features-aws']

When('開発者が、テスト環境につなぐ target がある ci 以外の各 project で、`test-features` を実行する', function (this: FeatureRunWorld) {
  const targets = featuresCommands(SANDBOX_TARGETS)
  if (targets.length === 0) throw new Error(`${SANDBOX_TARGETS.join('・')} のどれかと ${FEATURES_TARGET} のある project がありません`)
  this.targetRuns = targets.map((item) => {
    const { command, environment } = withFixtureConfig(this, item)
    const run = runCommand(this, command, item.cwd, environment)
    const variables = Object.entries(environment).map(([name, value]) => `${name}=${value}`).join('\n')
    this.attach(`${variables}\n$ ${command}\n${run.output}`, { mediaType: 'text/plain', fileName: `${item.project} の出力` })
    return { project: item.project, ...run }
  })
})

function requireEveryProject(world: FeatureRunWorld, isExpected: (run: FeatureRunWorld['targetRuns'][number]) => boolean): void {
  if (world.targetRuns.length === 0) throw new Error('test-features を実行した project がありません')
  const failed = world.targetRuns.filter(run => !isExpected(run))
  if (failed.length > 0) throw new Error(failed.map(run => `${run.project}（終了コード ${String(run.exitCode)}）:\n${run.output}`).join('\n'))
}

Then('どの project でも、1 つのシナリオだけが実行される', function (this: FeatureRunWorld) {
  requireEveryProject(this, run => run.output.includes(ONE_PASSED))
})

Then('どの project でも、実行が成功する', function (this: FeatureRunWorld) {
  requireEveryProject(this, run => run.exitCode === 0)
})

interface AllureLabel {
  readonly name: string
  readonly value: string
}

Then('シナリオの結果のテストレベルに、システムテストが記載される', function (this: FeatureRunWorld) {
  if (this.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${this.output}`)
  const files = readdirSync(this.results).filter(name => name.endsWith('-result.json'))
  if (files.length !== 1 || files[0] === undefined) throw new Error(`Allure の結果が 1 つではありません: ${files.join(', ')}`)
  // eslint-disable-next-line no-restricted-syntax -- Allure の結果のファイルの形を仮定する
  const result = JSON.parse(readFileSync(path.join(this.results, files[0]), 'utf8')) as { readonly labels: readonly AllureLabel[] }
  const layers = result.labels.filter(label => label.name === 'layer').map(label => label.value)
  if (layers.join(',') !== 'system') throw new Error(`layer のラベルが system ではありません: ${layers.join(', ')}`)
})

const CI_FEATURES = 'libs/repo/ci/features'
const WITH_GITHUB = 'GitHub のテスト環境につなぐ例'
const WITHOUT_GITHUB = 'GitHub のテスト環境につながない例'

// テスト用のシナリオが、自分の名前を記録するファイル
function executedLog(world: FeatureRunWorld): string {
  return path.join(world.runDirectory, 'executed.txt')
}

// ci のテスト用の .feature に、実行されると名前を記録するシナリオを足す
function addCiScenario(world: FeatureRunWorld, tags: string, name: string): void {
  // `@github` の共通の hook は、作業ブランチの名前を読み、テスト環境のリポを clone する
  mkdirSync(world.fakeBin, { recursive: true })
  installFakeExecutable(world.fakeBin, 'git', [
    'case "$*" in',
    '  "rev-parse --show-toplevel") pwd -P ;;',
    '  "branch --show-current") echo feat/sample/1 ;;',
    '  "clone --quiet "* | *" config "*) ;;',
    '  *) echo "git の呼び出しが想定と違います: $*" >&2; exit 97 ;;',
    'esac',
    '',
  ].join('\n'))
  const added = [...scenarios.get(world) ?? [], scenario(tags, name, `echo '${name}' >> '${executedLog(world)}'`)]
  scenarios.set(world, added)
  const ci = createFeatureRun(path.join(world.runDirectory, 'libs/repo/ci'))
  writeFixture(ci, added)
  // --project の target は、リポのルートからの libs/repo/features のパスで .feature を読む
  const shared = path.join(world.runDirectory, 'libs/repo/features')
  mkdirSync(shared, { recursive: true })
  copyFileSync(path.join(ci.fixture, 'sample.feature'), path.join(shared, 'sample.feature'))
}

Given('ci に、GitHub のテスト環境につなぐシステム統合テストのシナリオがある', function (this: FeatureRunWorld) {
  addCiScenario(this, '@system-integration @github', WITH_GITHUB)
})

Given('ci に、GitHub のテスト環境につながないシステム統合テストのシナリオがある', function (this: FeatureRunWorld) {
  addCiScenario(this, '@system-integration', WITHOUT_GITHUB)
})

// ci の target のコマンドを、.feature と設定のファイルだけテスト用のものに替えて実行する
function runCiTarget(world: FeatureRunWorld, target: string): void {
  // eslint-disable-next-line no-restricted-syntax -- nx の project.json の形を仮定する
  const json = JSON.parse(readFileSync(path.join(REPO_ROOT, 'libs/repo/ci/project.json'), 'utf8')) as { targets: Record<string, { options?: { command?: string, cwd?: string } } | undefined> }
  const options = Object.entries(json.targets).find(([name]) => name === target)?.[1]?.options
  if (options?.command === undefined) throw new Error(`ci に ${target} の target がありません`)
  const cwd = path.join(REPO_ROOT, options.cwd ?? '.')
  let run: ReturnType<typeof runCommand>
  if (options.command.includes('cucumber-js')) {
    const { command, environment } = withFixtureConfig({ fixture: path.join(world.runDirectory, CI_FEATURES) }, { project: CI, command: options.command, cwd })
    run = runCommand(world, command, cwd, environment)
  }
  else {
    run = runCommand(world, options.command.replace('node libs/', () => 'node "$REPOSITORY_ROOT"/libs/'), world.runDirectory)
  }
  world.output = run.output
  world.exitCode = run.exitCode
  world.attach(run.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
}

When('開発者が、ci のテスト環境につなぐ target を実行する', function (this: FeatureRunWorld) {
  runCiTarget(this, 'test-features-github')
})

When('開発者が、ci の `test-features` を実行する', function (this: FeatureRunWorld) {
  runCiTarget(this, FEATURES_TARGET)
})

function requireExecuted(world: FeatureRunWorld, expected: string): void {
  if (world.exitCode !== 0) throw new Error(`コマンドが失敗しました。出力:\n${world.output}`)
  const executed = existsSync(executedLog(world)) ? readFileSync(executedLog(world), 'utf8').trim() : ''
  if (executed !== expected) throw new Error(`実行された Scenario が違います: ${executed.replaceAll('\n', '・')}`)
}

Then('GitHub のテスト環境につなぐシナリオだけが実行される', function (this: FeatureRunWorld) {
  requireExecuted(this, WITH_GITHUB)
})

Then('GitHub のテスト環境につながないシナリオだけが実行される', function (this: FeatureRunWorld) {
  requireExecuted(this, WITHOUT_GITHUB)
})
