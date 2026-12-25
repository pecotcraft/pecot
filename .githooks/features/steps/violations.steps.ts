/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { REPOSITORY } from './world.ts'

// 呼び出し元のリポと利用者の git の設定を読まない環境
function environment(): NodeJS.ProcessEnv {
  // pre-commit と CI が渡す push の範囲の変数も、hook に渡さない
  const dropped = ['GIT_', 'PRE_COMMIT_', 'PECOT_VERSION_PLAN_']
  const kept = Object.entries(process.env).filter(([name]) => dropped.every(prefix => !name.startsWith(prefix)))
  return {
    ...Object.fromEntries(kept),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    NX_DAEMON: 'false',
  }
}

function git(world: HookWorld, arguments_: readonly string[]): string {
  return execFileSync('git', arguments_, { cwd: world.repository, encoding: 'utf8', env: environment() }).trim()
}

function write(world: HookWorld, file: string, content: string): void {
  const target = path.join(world.repository, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, content)
}

// main に commit が 1 件あるリポジトリを作成し、ブランチ `topic` に切り替える
function createRepository(world: HookWorld, files: Readonly<Record<string, string>>): void {
  world.repository = path.join(world.directory, 'repository')
  mkdirSync(world.repository)
  git(world, ['init', '-q', '-b', 'main'])
  const all = Object.entries({ 'README.md': '# fixture\n', ...files })
  for (const [file, content] of all) write(world, file, content)
  git(world, ['add', '-A'])
  git(world, ['commit', '-q', '-m', 'main'])
  git(world, ['update-ref', 'refs/remotes/origin/main', 'main'])
  git(world, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'])
  git(world, ['switch', '-q', '-c', 'topic'])
}

// doc string の hook を、git が渡す入力（引数と標準入力）で実行する
function runHook(world: HookWorld, command: string, input = ''): void {
  const [hook = '', ...arguments_] = command.trim().split(' ')
  const run = spawnSync('bash', [path.join(REPOSITORY, hook), ...arguments_], { cwd: world.repository, encoding: 'utf8', env: environment(), input })
  world.status = run.status ?? -1
  world.output = run.stdout + run.stderr
}

Given('開発者が、ルート直下に `tools\\/run.sh` を追加している', function (this: HookWorld) {
  createRepository(this, {})
  write(this, 'tools/run.sh', '#!/bin/sh\n')
  git(this, ['add', 'tools/run.sh'])
})

Given('ブランチが、`plugins\\/pecot-tools\\/cli\\/src\\/` のファイルを変更している', function (this: HookWorld) {
  // release group `pecot-tools` を持つ nx のリポジトリ。nx は、このリポの実物を使用する
  const group = { projects: ['pecot-tools'], projectsRelationship: 'fixed' }
  createRepository(this, {
    'nx.json': JSON.stringify({ release: { groups: { 'pecot-tools': group }, versionPlans: true } }),
    'package.json': '{"name": "version-plan-fixture", "private": true}\n',
    'plugins/pecot-tools/project.json': '{"name": "pecot-tools"}\n',
    '.gitignore': 'node_modules\n.nx/\n.pecot/\n',
  })
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(this.repository, 'node_modules'))
  write(this, 'plugins/pecot-tools/cli/src/tool.ts', 'export {}\n')
  git(this, ['add', '-A'])
  git(this, ['commit', '-q', '-m', 'feat: tool'])
})

Given('ブランチに、version plan のファイルが無い', function (this: HookWorld) {
  assert.equal(git(this, ['ls-files', '.nx/version-plans']), '')
})

Given('開発者が、main のブランチにいる', function (this: HookWorld) {
  createRepository(this, {})
  git(this, ['switch', '-q', 'main'])
  write(this, '.git/COMMIT_EDITMSG', 'feat: 変更\n')
})

When('開発者が `git commit` を実行する', function (this: HookWorld, command: string) {
  runHook(this, command)
})

When('開発者が `git push` を実行する', function (this: HookWorld, command: string) {
  // git が pre-push の hook の標準入力に渡す、push する ref の行
  const head = git(this, ['rev-parse', 'HEAD'])
  runHook(this, command, `refs/heads/topic ${head} refs/heads/topic ${'0'.repeat(40)}\n`)
})

for (const step of ['commit が中止される', 'push が中止される']) {
  Then(step, function (this: HookWorld) {
    assert.equal(this.status, 1, this.output)
  })
}

Then('「ルート直下に、許可の一覧に無いディレクトリがあります」と `tools\\/` が表示される', function (this: HookWorld) {
  const shown = ['ERROR: ルート直下に、許可の一覧に無いディレクトリがあります', '  - tools/'].map(line => this.output.split('\n').includes(line))
  assert.deepEqual(shown, [true, true], this.output)
})

Then('`release group [pecot-tools] のファイルを変更していますが` と表示される', function (this: HookWorld) {
  assert.ok(this.output.includes('release group [pecot-tools] のファイルを変更していますが'), this.output)
})

Then('「main ブランチへの直接コミットは禁止されています」と表示される', function (this: HookWorld) {
  assert.ok(this.output.includes('エラー: main ブランチへの直接コミットは禁止されています'), this.output)
})
