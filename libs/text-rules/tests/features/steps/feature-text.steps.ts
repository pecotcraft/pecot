/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When, World, setDefaultTimeout, setWorldConstructor } from '@cucumber/cucumber'

import { lintAll, sentence } from '../../helpers/strings.js'
import type { Hit } from '../../helpers/strings.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../../..')
const LONG_SENTENCE = `${'あ'.repeat(101)}。`
// 違反の文をリテラルで書くと、このファイル自身が文の規則に止められるので、助詞を補間で組み立てる
const MO = 'も'
const DOUBLED_JOSHI = `Feature: 名前\n\n  Scenario: これ${MO}あれ${MO}同じ\n    Given 前提がある\n`
const FEATURE_PATH = 'plugins/pecot-workflow/cli/tests/features/sample.feature'

// フックは textlint を起動するので、既定の 5 秒では足りない
setDefaultTimeout(2 * 60 * 1000)

class FeatureTextWorld extends World {
  featureText = ''
  hits: readonly Hit[] = []
  error: unknown = undefined
  repository = ''
  remote = ''
  output = ''
  exitCode = 0
}

setWorldConstructor(FeatureTextWorld)

// rmSync はシンボリックリンクをたどらないので、リンク先のこのリポの libs/text-rules と node_modules は残る
After(function (this: FeatureTextWorld) {
  for (const directory of [this.repository, this.remote]) {
    if (directory !== '') rmSync(directory, { recursive: true, force: true })
  }
})

function git(cwd: string, ...arguments_: readonly string[]): string {
  const run = spawnSync('git', ['-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'core.hooksPath=/dev/null', ...arguments_], { cwd, encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  return run.stdout.trim()
}

// libs/text-rules と node_modules をこのリポへのリンクにした、main と feature のブランチを持つ一時のリポ
function pushRepository(): string {
  const repository = mkdtempSync(path.join(tmpdir(), 'text-rules-feature-'))
  git(repository, 'init', '-q', '-b', 'main')
  mkdirSync(path.join(repository, 'libs'))
  symlinkSync(path.join(REPO_ROOT, 'libs/text-rules'), path.join(repository, 'libs/text-rules'))
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(repository, 'node_modules'))
  writeFileSync(path.join(repository, '.git/info/exclude'), 'libs/\nnode_modules\n')
  copyFileSync(path.join(REPO_ROOT, '.textlintignore'), path.join(repository, '.textlintignore'))
  writeFileSync(path.join(repository, 'README.md'), '# 見出し\n')
  git(repository, 'add', '-A')
  git(repository, 'commit', '-q', '-m', 'chore: init')
  git(repository, 'update-ref', 'refs/remotes/origin/main', 'HEAD')
  git(repository, 'symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main')
  git(repository, 'checkout', '-q', '-b', 'feature')
  return repository
}

function writeDoubledJoshi(repository: string): void {
  const target = path.join(repository, FEATURE_PATH)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, DOUBLED_JOSHI)
}

// doc string の 1 行目を、このリポのスクリプトと、一時のリポの中の引数に分けて bash で動かす
function runHook(world: FeatureTextWorld, command: string): void {
  const [script = '', ...arguments_] = command.trim().split(/\s+/)
  const run = spawnSync('bash', [path.join(REPO_ROOT, script), ...arguments_], { cwd: world.repository, encoding: 'utf8' })
  world.output = `${run.stdout}${run.stderr}`
  world.exitCode = run.status ?? -1
}

Given('.feature の 3 行目の Scenario の名前に、助詞「も」を 2 回含む文がある', function (this: FeatureTextWorld) {
  this.featureText = DOUBLED_JOSHI
})

Given('.feature の Given の step に、101 字の文がある', function (this: FeatureTextWorld) {
  this.featureText = `Feature: 名前\n\n  Scenario: 短い名前\n    Given ${LONG_SENTENCE}\n`
})

Given('Feature の説明の行と、# で始まるコメントの行に、それぞれ違反がある', function (this: FeatureTextWorld) {
  this.featureText = `Feature: 名前\n  ${sentence}\n\n  # ${sentence}\n  Scenario: 短い名前\n    Given 前提がある\n`
})

Given('step の doc string に、101 字の文がある', function (this: FeatureTextWorld) {
  this.featureText = `Feature: 名前\n\n  Scenario: 短い名前\n    When 利用者が次の依頼を送る\n      """\n      ${LONG_SENTENCE}\n      """\n`
})

Given('step の表のセルに、101 字の文がある', function (this: FeatureTextWorld) {
  this.featureText = `Feature: 名前\n\n  Scenario: 短い名前\n    Given 次の値がある\n      | 値 |\n      | ${LONG_SENTENCE} |\n`
})

Given('Feature の行が無く、Scenario の行から始まる .feature がある', function (this: FeatureTextWorld) {
  this.featureText = 'Scenario: 短い名前\n  Given 前提がある\n'
})

Given('plugins\\/pecot-workflow\\/cli\\/tests\\/features\\/ の .feature の Scenario の名前に、助詞「も」を 2 回含む文がある', function (this: FeatureTextWorld) {
  this.repository = pushRepository()
  writeDoubledJoshi(this.repository)
})

Given('ブランチの commit に、違反のある .feature が含まれる', function (this: FeatureTextWorld) {
  this.repository = pushRepository()
  writeDoubledJoshi(this.repository)
  git(this.repository, 'add', '-A')
  git(this.repository, 'commit', '-q', '-m', 'test: add a feature')
})

When('その .feature を文の規則にかける', async function (this: FeatureTextWorld, file: string) {
  try {
    this.hits = await lintAll(this.featureText, path.extname(file.trim()))
  }
  catch (error) {
    this.error = error
  }
})

When('開発者が .githooks\\/pre-commit\\/check-text.sh にその .feature を渡して実行する', function (this: FeatureTextWorld, command: string) {
  runHook(this, command)
})

// 一時のリポの pre-push のフックから check-text-push.sh を起動し、push の範囲を git が stdin で渡す
When('開発者がそのブランチを push する', function (this: FeatureTextWorld, command: string) {
  this.remote = mkdtempSync(path.join(tmpdir(), 'text-rules-feature-remote-'))
  git(this.remote, 'init', '-q', '--bare')
  git(this.repository, 'remote', 'add', 'origin', this.remote)
  git(this.repository, 'push', '-q', 'origin', 'main')
  const hook = path.join(this.repository, '.git/hooks/pre-push')
  writeFileSync(hook, `#!/usr/bin/env bash\nexec bash '${path.join(REPO_ROOT, '.githooks/pre-push/check-text-push.sh')}' "$@"\n`, { mode: 0o755 })
  // CI と pre-commit の環境変数は push の範囲を上書きするので、子に渡さない
  const environment = Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'PECOT_VERSION_PLAN_BASE' && !name.startsWith('PRE_COMMIT_')))
  const [program = '', ...arguments_] = command.trim().split(/\s+/)
  const run = spawnSync(program, arguments_, { cwd: this.repository, encoding: 'utf8', env: environment })
  this.output = `${run.stdout}${run.stderr}`
  this.exitCode = run.status ?? -1
})

Then('3 行目の、2 つ目の「も」の桁で no-doubled-joshi の違反が報告される', function (this: FeatureTextWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits.filter(hit => hit.ruleId === 'no-doubled-joshi'), [{ ruleId: 'no-doubled-joshi', line: 3, column: 18 }])
})

Then('その step の行で sentence-length の違反が報告される', function (this: FeatureTextWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits.filter(hit => hit.ruleId === 'sentence-length').map(hit => hit.line), [4])
})

Then('2 つの行のそれぞれで違反が報告される', function (this: FeatureTextWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits.filter(hit => hit.ruleId === 'ja-no-redundant-expression').map(hit => [hit.line, hit.column]), [[2, 3], [4, 5]])
})

Then('違反は報告されない', function (this: FeatureTextWorld) {
  assert.equal(this.error, undefined)
  assert.deepEqual(this.hits, [])
})

Then('読めない行の番号と、パーサが示す理由を含むエラーが報告される', function (this: FeatureTextWorld) {
  assert.ok(this.error instanceof Error, 'the lint did not fail')
  assert.match(this.error.message, /\(1:1\): expected: .*got 'Scenario: 短い名前'/)
})

Then('終了コード {int} で終わる', function (this: FeatureTextWorld, code: number) {
  assert.equal(this.exitCode, code, this.output)
})

Then('違反した行が、no-doubled-joshi の規則名とともに出力される', function (this: FeatureTextWorld) {
  assert.ok(this.output.split('\n').some(line => line.startsWith(`${FEATURE_PATH}:3:`) && line.includes('no-doubled-joshi')), this.output)
})

Then('違反した行が出力される', function (this: FeatureTextWorld) {
  assert.ok(this.output.split('\n').some(line => line.startsWith(`${FEATURE_PATH}:3:`)), this.output)
})
