/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { commit, createRepository, git, literal, push, REPOSITORY, shown, stage, useCommitHook, useMessageHook, write } from './world.ts'

const DIRECT_COMMIT = '.githooks/commit-msg/check-direct-commit.sh'

Given(/^開発者が、ルート直下に `([^`]+)` のディレクトリを追加している$/, function (this: HookWorld, directory: string) {
  this.subject = directory
  stage(this, `${directory}run.sh`, '#!/bin/sh\n')
  useCommitHook(this, '.githooks/pre-commit/check-root-entries.sh')
})

// `scripts` という名前のディレクトリを追加する場所
const PARENTS = new Map([['ci の project', 'libs/repo/ci'], ['Spec Kit の `.specify/`', '.specify']])

Given(/^開発者が、(ci の project|Spec Kit の `\.specify\/`) に `scripts` という名前のディレクトリを追加している$/, function (this: HookWorld, place: string) {
  this.subject = `${PARENTS.get(place) ?? ''}/scripts/`
  stage(this, `${this.subject}run.sh`, '#!/bin/sh\n')
  useCommitHook(this, '.githooks/pre-commit/check-project-layout.sh')
})

Given(/^`(libs\/repo\/link-check|\.claude\/skills)\/` に、`project\.json` が追加されている$/, function (this: HookWorld, directory: string) {
  this.subject = `${directory}/project.json`
  stage(this, this.subject, '{"name": "sample"}\n')
  useCommitHook(this, '.githooks/pre-commit/check-project-layout.sh')
})

Given(literal('開発者が、ルート直下の `tmp/` のファイルを `git add -f` で追加している'), function (this: HookWorld) {
  this.subject = 'tmp/memo.txt'
  createRepository(this, { '.gitignore': 'work/\ntmp/\n' })
  stage(this, this.subject, 'memo\n')
  useCommitHook(this, '.githooks/pre-commit/check-forbidden-dirs.sh')
})

function createPecotDirectory(world: HookWorld, parent: string): void {
  createRepository(world)
  world.subject = path.join(world.repository, parent, '.pecot')
  mkdirSync(path.join(world.subject, 'work'), { recursive: true })
  useCommitHook(world, '.githooks/pre-commit/check-misplaced-pecot.sh')
}

Given(literal('pecot-tools のディレクトリに、`.pecot/` がある'), function (this: HookWorld) {
  createPecotDirectory(this, 'plugins/pecot-tools')
})

Given(literal('Git が、その `.pecot/` を追跡していない'), function (this: HookWorld) {
  assert.equal(git(this, ['ls-files', this.subject]), '')
})

Given(literal('Claude Code が作成した worktree のルートに、`.pecot/` がある'), function (this: HookWorld) {
  createPecotDirectory(this, '.claude/worktrees/sample')
})

Given('ブランチで、pecot-tools のコードを変更している', function (this: HookWorld) {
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
  this.pushHook = '.githooks/pre-push/check-version-plan-required.sh'
})

Given('ブランチに、version plan が無い', function (this: HookWorld) {
  assert.equal(git(this, ['ls-files', '.nx/version-plans']), '')
})

Given('開発者が、main のブランチにいる', function (this: HookWorld) {
  createRepository(this)
  git(this, ['switch', '-q', 'main'])
  useMessageHook(this, DIRECT_COMMIT, 'feat: 変更')
})

Given(literal('コミットメッセージが、`chore(release)` で始まっている'), function (this: HookWorld) {
  useMessageHook(this, DIRECT_COMMIT, 'chore(release): publish')
})

Given(/^コミットメッセージが、`([^`]+)` になっている$/, function (this: HookWorld, title: string) {
  useMessageHook(this, 'gitlint', title)
})

const COMMITS = [
  '開発者が commit する',
  '開発者が、リポジトリのルートで commit する',
  '開発者が、プラグインのスキルを変更して commit する',
  '開発者が、その SKILL.md を commit する',
  '開発者が、その test-levels.txt を commit する',
  '開発者が、`project.json` を commit する',
]
for (const step of COMMITS) {
  When(step, function (this: HookWorld) {
    commit(this)
  })
}

When('開発者が、ブランチを push する', function (this: HookWorld) {
  push(this)
})

for (const step of ['commit が中止される', 'push が中止される']) {
  Then(step, function (this: HookWorld) {
    assert.equal(this.status, 1, this.output)
  })
}

Then('commit が作成される', function (this: HookWorld) {
  assert.equal(this.status, 0, this.output)
})

Then('違反が 1 件も表示されない', function (this: HookWorld) {
  assert.equal(this.output.trim(), '')
})

// Given が用意した位置の表示を確認する step
const PLACES = [
  '違反の位置が表示される',
  '違反した行の位置が表示される',
  '違反したファイルのパスが表示される',
  '違反したファイルのパスと行の番号が表示される',
  '違反したテストの名前が表示される',
  '違反したテストのファイルと名前が表示される',
  '追加したファイルのパスが表示される',
  '追加したディレクトリのパスが表示される',
  'その CHANGELOG のパスが表示される',
  'その `.pecot/` のパスが表示される',
  '`.claude/skills/project.json` のパスが表示される',
]
for (const step of PLACES) {
  Then(literal(step), function (this: HookWorld) {
    assert.ok(this.subject !== '' && this.output.includes(this.subject), this.output)
  })
}

Then(/^「([^」]+)」が表示される$/, function (this: HookWorld, message: string) {
  shown(this, [this.lines.get(message) ?? message])
})

Then(literal('`project.json` を配置できる場所として、`libs/repo/<名前>/` が表示される'), function (this: HookWorld) {
  shown(this, ['libs/repo/<名前>/'])
})

Then('`PECOT_SAMPLE_FLAG` が表示される', function (this: HookWorld) {
  shown(this, ['PECOT_SAMPLE_FLAG'])
})
