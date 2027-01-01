/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { commitFile, DOUBLES, git, REPOSITORY } from './world.ts'

function repository(world: CiWorld): string {
  return path.join(world.directory, 'repository')
}

function lines(file: string): string[] {
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(line => line !== '') : []
}

// --- pecot-rc.sh ---

Given('開発者が、リポジトリのサブディレクトリにいる', function (this: CiWorld) {
  const root = repository(this)
  git(this.directory, ['init', '-q', '-b', 'main', root])
  mkdirSync(path.join(root, 'plugins'))
  mkdirSync(path.join(root, '.devcontainer'))
  copyFileSync(path.join(REPOSITORY, '.devcontainer/pecot-rc.sh'), path.join(root, '.devcontainer/pecot-rc.sh'))
  // claude は、引数と環境変数を記録するテストダブルにする
  const bin = this.subdirectory('tools')
  symlinkSync(path.join(DOUBLES, 'record-call.sh'), path.join(bin, 'claude'))
  this.prependPath(bin)
})

When('開発者が、作業ツリーのプラグインを読み込む Claude Code を起動する', function (this: CiWorld) {
  this.run('bash', ['../.devcontainer/pecot-rc.sh'], path.join(repository(this), 'plugins'), { RECORD_CALL_LOG: path.join(this.directory, 'calls.log') })
})

function claude(world: CiWorld): string {
  return lines(path.join(world.directory, 'calls.log')).join('\n')
}

Then('Claude Code の remote-control が起動する', function (this: CiWorld) {
  assert.match(claude(this), /^claude remote-control /, this.last.stderr)
})

Then('permission mode に `auto` が指定される', function (this: CiWorld) {
  assert.match(claude(this), /^claude remote-control --permission-mode auto \[cwd=/, this.last.stderr)
})

Then('作業ツリーの pecot-w・pecot-t・pecot-v が読み込まれる', function (this: CiWorld) {
  const plugins = ['pecot-workflow', 'pecot-tools', 'pecot-visual'].map(name => path.join(repository(this), 'plugins', name))
  assert.ok(claude(this).endsWith(`[plugins=${plugins.join(':')}]`), claude(this))
})

// --- Claude Code が作成した worktree ---

function worktree(world: CiWorld): string {
  return path.join(repository(world), '.claude/worktrees/sample')
}

// `setup.sh` の実行を 1 行ずつ記録するファイル
function executions(world: CiWorld): string[] {
  return lines(path.join(world.directory, 'setup.log'))
}

// `setup.sh` のあるリポジトリに、Claude Code が作成する場所の worktree を追加する
function createWorktree(world: CiWorld, body: string): void {
  const root = repository(world)
  git(world.directory, ['init', '-q', '-b', 'main', root])
  commitFile(root, 'setup.sh', `echo run >> "${path.join(world.directory, 'setup.log')}"\n${body}\n`, 'main')
  git(root, ['worktree', 'add', '-q', '-b', 'sample', worktree(world)])
}

// SessionStart の hook の入力を標準入力に指定して、スクリプトを実行する
function startSession(world: CiWorld): void {
  const done = spawnSync('bash', [path.join(REPOSITORY, 'libs/repo/ci/bin/claude-worktree-setup.sh')], {
    cwd: worktree(world),
    encoding: 'utf8',
    input: JSON.stringify({ source: 'startup', cwd: worktree(world) }),
    env: { ...process.env, ...world.environment },
  })
  world.runs.push({ status: done.status ?? -1, stdout: done.stdout, stderr: done.stderr })
}

Given('worktree の前のセッションの開始のときに、依存の導入が成功した', function (this: CiWorld) {
  createWorktree(this, 'exit 0')
  startSession(this)
  assert.deepEqual(executions(this), ['run'])
})

Given('worktree の依存の導入が、制限の時間内に終了しない', function (this: CiWorld) {
  createWorktree(this, 'sleep 30')
  this.environment['PECOT_WORKTREE_SETUP_LIMIT'] = '1'
})

When('開発者が、その worktree でセッションを開始する', function (this: CiWorld) {
  startSession(this)
})

Then('依存の導入が実行されない', function (this: CiWorld) {
  // 記録は、前のセッションの 1 行だけ
  assert.deepEqual({ status: this.last.status, executions: executions(this) }, { status: 0, executions: ['run'] })
})

Then('依存の導入の時間切れの警告が、セッションのコンテキストに追加される', function (this: CiWorld) {
  assert.match(this.last.stdout, /^warning: the worktree setup command timed out after 1 seconds: bash setup\.sh$/m)
})

Then('次のセッションの開始のときに、依存の導入が実行される', function (this: CiWorld) {
  startSession(this)
  assert.deepEqual(executions(this), ['run', 'run'])
})
