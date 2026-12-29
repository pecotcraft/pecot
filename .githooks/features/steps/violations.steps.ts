/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, git, REPOSITORY, runHook, stage, write } from './world.ts'

Given(/^開発者が、ルート直下に `([^`]+)` を追加している$/, function (this: HookWorld, file: string) {
  stage(this, file, '#!/bin/sh\n')
})

Given(/^開発者が、`([^`]+)` を追加している$/, function (this: HookWorld, file: string) {
  stage(this, file, '#!/bin/sh\n')
})

Given('開発者が、`git add -f tmp\\/memo.txt` を実行している', function (this: HookWorld) {
  createRepository(this, { '.gitignore': 'work/\ntmp/\n' })
  stage(this, 'tmp/memo.txt', 'memo\n')
})

Given(/^`([^`]+)` のディレクトリがある$/, function (this: HookWorld, directory: string) {
  createRepository(this)
  mkdirSync(path.join(this.repository, directory), { recursive: true })
  this.subject = path.dirname(path.join(this.repository, directory))
})

Given('Git が、そのディレクトリを追跡していない', function (this: HookWorld) {
  assert.equal(git(this, ['ls-files', this.subject]), '')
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
  createRepository(this)
  git(this, ['switch', '-q', 'main'])
  write(this, '.git/COMMIT_EDITMSG', 'feat: 変更\n')
})

Given(/^コミットメッセージの 1 行目が、`([^`]+)` になっている$/, function (this: HookWorld, title: string) {
  if (this.repository === '') createRepository(this)
  write(this, '.git/COMMIT_EDITMSG', `${title}\n`)
  this.subject = 'COMMIT_EDITMSG:1'
})

const COMMITS = [
  '開発者が `git commit` を実行する',
  '開発者が、リポジトリのルートで `git commit` を実行する',
  '開発者が、その `package.json` を変更して `git commit` を実行する',
]
for (const step of COMMITS) {
  When(step, function (this: HookWorld, command: string) {
    runHook(this, command)
  })
}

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

Then('commit が作成される', function (this: HookWorld) {
  assert.equal(this.status, 0, this.output)
})

function shown(world: HookWorld, texts: readonly string[]): void {
  const missing = texts.filter(text => !world.output.includes(text))
  assert.deepEqual(missing, [], world.output)
}

Then(/^「([^」]+)」と `([^`]+)` が表示される$/, function (this: HookWorld, message: string, value: string) {
  shown(this, [message, value])
})

Then(/^「([^」]+)」と表示される$/, function (this: HookWorld, message: string) {
  shown(this, [message])
})

Then(/^`([^`]+)` が表示される$/, function (this: HookWorld, value: string) {
  shown(this, [value])
})

Then('`release group [pecot-tools] のファイルを変更していますが` と表示される', function (this: HookWorld) {
  shown(this, ['release group [pecot-tools] のファイルを変更していますが'])
})

Then(/^「([^」]+)」と、ディレクトリのパスが表示される$/, function (this: HookWorld, message: string) {
  shown(this, [message, this.subject])
})
