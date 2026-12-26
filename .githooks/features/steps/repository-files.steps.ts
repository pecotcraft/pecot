/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, git, literal, REPOSITORY, stage, write } from './world.ts'

const PLAN = '.nx/version-plans/1641-sample.md'

function shown(world: HookWorld, texts: readonly string[]): void {
  const missing = texts.filter(text => !world.output.includes(text))
  assert.deepEqual(missing, [], world.output)
}

Given('開発者が、本文に `## 変更` の行のある version plan を追加している', function (this: HookWorld) {
  stage(this, PLAN, '---\npecot-tools: patch\n---\n\n## 変更\n説明する。\n')
})

Given('開発者が、frontmatter のキーが `pecot-unknown` の version plan を追加している', function (this: HookWorld) {
  stage(this, PLAN, '---\npecot-unknown: patch\n---\n\n説明する。\n')
})

Given(literal('`plugins/pecot-tools/CHANGELOG.md` が、改行で終了していない'), function (this: HookWorld) {
  const changelog = { file: 'plugins/pecot-tools/CHANGELOG.md' }
  createRepository(this, {
    'nx.json': JSON.stringify({ release: { groups: { 'pecot-tools': { projects: ['pecot-tools'], changelog } } } }),
    'plugins/pecot-tools/CHANGELOG.md': '# Changelog',
  })
  this.subject = changelog.file
})

Then(/^「([^」]+)」と、CHANGELOG のパスが表示される$/, function (this: HookWorld, message: string) {
  shown(this, [message, this.subject])
})

Given(literal('`plugins/pecot-tools/package.json` の `engines.node` が、`>=24` になっている'), function (this: HookWorld) {
  createRepository(this)
  stage(this, 'plugins/pecot-tools/package.json', '{"name": "sample", "engines": {"node": ">=24"}}\n')
})

Given(literal('開発者が、`engines.node` の無い `libs/sample/package.json` を追加している'), function (this: HookWorld) {
  stage(this, 'libs/sample/package.json', '{"name": "sample"}\n')
})

Then('`engines.node drift detected` と、hook に定義した値と `>=24` が表示される', function (this: HookWorld) {
  const hook = readFileSync(path.join(REPOSITORY, '.githooks/pre-commit/check-engines-node-drift.sh'), 'utf8')
  const expected = /^EXPECTED_ENGINES_NODE="(.+)"$/m.exec(hook)?.[1] ?? ''
  shown(this, ['engines.node drift detected', `expected "${expected}", got ">=24"`])
})

Given('開発者が、pecot-visual の SKILL.md に `uv run tool.py` の行を追加している', function (this: HookWorld) {
  this.subject = 'plugins/pecot-visual/skills/v-sample/SKILL.md'
  stage(this, this.subject, '# v-sample\n\nuv run tool.py\n')
})

Then(/^「([^」]+)」と、ファイルと行の番号が表示される$/, function (this: HookWorld, message: string) {
  shown(this, [message, `${this.subject}:3:`])
})

Given(literal('開発者が、`plugins/pecot-workflow/hooks/` の直下のスクリプトに `for f in *; do` の行を追加している'), function (this: HookWorld) {
  this.subject = 'plugins/pecot-workflow/hooks/session-start.sh'
  stage(this, this.subject, '#!/bin/bash\nset -euo pipefail\nfor f in *; do\n')
})

Then('`VIOLATION:` とスクリプトのパスと、追加した行が表示される', function (this: HookWorld) {
  shown(this, [`VIOLATION: ${this.subject}`, 'L3: for f in *; do'])
})

const ENV_SOURCES = ['plugins', 'libs', 'actions', '.githooks', 'nx.json']

Given(literal('ブランチが、`process.env.PECOT_SAMPLE_FLAG` を使用する処理を `plugins/pecot-tools/cli/src/` に追加している'), function (this: HookWorld) {
  // hook は、hook のあるリポジトリを読む。このリポの追跡するファイルの写しで、リポジトリを作成する
  createRepository(this)
  const files = execFileSync('git', ['ls-files', '-z', '--', ...ENV_SOURCES], { cwd: REPOSITORY, maxBuffer: 64 * 1024 * 1024 })
  const archive = execFileSync('tar', ['--null', '--ignore-failed-read', '-T', '-', '-cf', '-'], { cwd: REPOSITORY, input: files, maxBuffer: 256 * 1024 * 1024 })
  execFileSync('tar', ['-xf', '-', '-C', this.repository], { input: archive })
  write(this, 'plugins/pecot-tools/cli/src/sample-flag.ts', 'export const flag = process.env.PECOT_SAMPLE_FLAG\n')
  git(this, ['add', '-A'])
  git(this, ['commit', '-q', '-m', 'feat: flag'])
  this.hooks = this.repository
})

Given('`nx.json` の `inputs` にも、免除の一覧にも、`PECOT_SAMPLE_FLAG` が無い', function (this: HookWorld) {
  const sources = ['nx.json', '.githooks/tests/test_nx_env_inputs.py'].map(file => readFileSync(path.join(this.repository, file), 'utf8'))
  assert.deepEqual(sources.map(source => source.includes('PECOT_SAMPLE_FLAG')), [false, false])
})
