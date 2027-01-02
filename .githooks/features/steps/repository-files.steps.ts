/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, git, literal, REPOSITORY, shown, stage, useCommitHook, write } from './world.ts'

const PLAN = '.nx/version-plans/1641-sample.md'
const PLAN_HOOK = '.githooks/pre-commit/check-version-plan-format.sh'
const ENGINES_HOOK = '.githooks/pre-commit/check-engines-node-drift.sh'
const LOOP = 'for f in *; do'

Given('開発者が、本文に見出しのある version plan を追加している', function (this: HookWorld) {
  stage(this, PLAN, '---\npecot-tools: patch\n---\n\n## 変更\n説明する。\n')
  useCommitHook(this, PLAN_HOOK, PLAN)
})

Given('開発者が、frontmatter のキーが `pecot-unknown` の version plan を追加している', function (this: HookWorld) {
  stage(this, PLAN, '---\npecot-unknown: patch\n---\n\n説明する。\n')
  useCommitHook(this, PLAN_HOOK, PLAN)
})

Given('pecot-tools の CHANGELOG の末尾が、改行ではない', function (this: HookWorld) {
  const changelog = { file: 'plugins/pecot-tools/CHANGELOG.md' }
  createRepository(this, {
    'nx.json': JSON.stringify({ release: { groups: { 'pecot-tools': { projects: ['pecot-tools'], changelog } } } }),
    [changelog.file]: '# Changelog',
  })
  this.subject = changelog.file
  useCommitHook(this, '.githooks/pre-commit/check-release-group-changelog.sh')
})

Given('pecot-tools の `package.json` の `engines.node` が、`>=24` になっている', function (this: HookWorld) {
  this.subject = 'plugins/pecot-tools/package.json'
  stage(this, this.subject, '{"name": "sample", "engines": {"node": ">=24"}}\n')
  useCommitHook(this, ENGINES_HOOK)
})

Given('開発者が、`engines.node` の無い `package.json` を追加している', function (this: HookWorld) {
  this.subject = 'libs/sample/package.json'
  stage(this, this.subject, '{"name": "sample"}\n')
  useCommitHook(this, ENGINES_HOOK)
})

// hook に定義した、すべての package.json で一致させる値
function expectedEnginesNode(): string {
  const hook = readFileSync(path.join(REPOSITORY, ENGINES_HOOK), 'utf8')
  return /^EXPECTED_ENGINES_NODE="(.+)"$/m.exec(hook)?.[1] ?? ''
}

Then('すべての `package.json` で一致させる値が表示される', function (this: HookWorld) {
  shown(this, ['engines.node drift detected', `${this.subject}: expected "${expectedEnginesNode()}"`])
})

Then('pecot-tools の値の `>=24` が表示される', function (this: HookWorld) {
  shown(this, [`${this.subject}: expected "${expectedEnginesNode()}", got ">=24"`])
})

Then('`engines.node` の無い `package.json` のパスが表示される', function (this: HookWorld) {
  shown(this, [`${this.subject}: missing engines.node`])
})

Given('開発者が、pecot-visual の SKILL.md に `uv run` の表記を追加している', function (this: HookWorld) {
  const file = 'plugins/pecot-visual/skills/v-sample/SKILL.md'
  this.subject = `${file}:3:`
  stage(this, file, '# v-sample\n\nuv run tool.py\n')
  useCommitHook(this, '.githooks/pre-commit/check-skill-doc-direct-call.sh')
})

Given(literal('開発者が、pecot-workflow の `hooks/` の直下のスクリプトに、繰り返しの処理を追加している'), function (this: HookWorld) {
  this.subject = 'plugins/pecot-workflow/hooks/session-start.sh'
  stage(this, this.subject, `#!/bin/bash\nset -euo pipefail\n${LOOP}\n`)
  useCommitHook(this, '.githooks/pre-commit/check-entry-point-logic.sh', this.subject)
})

Then('違反したスクリプトのパスが表示される', function (this: HookWorld) {
  shown(this, [`VIOLATION: ${this.subject}`])
})

Then('追加した行が表示される', function (this: HookWorld) {
  shown(this, [`L3: ${LOOP}`])
})

const ENV_SOURCES = ['plugins', 'packages', 'libs', 'tools', '.githooks', 'nx.json']

const FLAG_DIRECTORIES = new Map([['pecot-tools', 'plugins/pecot-tools/cli/src'], ['`packages/pecot-actions/`', 'packages/pecot-actions/src']])

Given(/^ブランチで、環境変数 `PECOT_SAMPLE_FLAG` を使用する処理を (\S+) に追加している$/, function (this: HookWorld, place: string) {
  const directory = FLAG_DIRECTORIES.get(place)
  assert.ok(directory !== undefined, `処理を追加する場所が定義されていない: ${place}`)
  // hook は、hook のあるリポジトリを読む。このリポの追跡するファイルの写しで、リポジトリを作成する
  createRepository(this)
  const files = execFileSync('git', ['ls-files', '-z', '--', ...ENV_SOURCES], { cwd: REPOSITORY, maxBuffer: 64 * 1024 * 1024 })
  const archive = execFileSync('tar', ['--null', '--ignore-failed-read', '-T', '-', '-cf', '-'], { cwd: REPOSITORY, input: files, maxBuffer: 256 * 1024 * 1024 })
  execFileSync('tar', ['-xf', '-', '-C', this.repository], { input: archive })
  write(this, `${directory}/sample-flag.ts`, 'export const flag = process.env.PECOT_SAMPLE_FLAG\n')
  git(this, ['add', '-A'])
  git(this, ['commit', '-q', '-m', 'feat: flag'])
  this.hooks = this.repository
  this.pushHook = '.githooks/pre-push/check-nx-env-inputs.sh'
})

// 免除の一覧と、免除の理由があるファイル
const EXEMPTIONS = '.githooks/tests/test_nx_env_inputs.py'

// 環境変数の宣言が無いことを確認するファイル
const DECLARATIONS = [
  { step: 'nx の `inputs` に、`PECOT_SAMPLE_FLAG` の宣言が無い', file: 'nx.json' },
  { step: '免除の一覧に、`PECOT_SAMPLE_FLAG` が無い', file: EXEMPTIONS },
]
for (const { step, file } of DECLARATIONS) {
  Given(step, function (this: HookWorld) {
    assert.ok(!readFileSync(path.join(this.repository, file), 'utf8').includes('PECOT_SAMPLE_FLAG'), file)
  })
}

Given('免除の一覧に、`PECOT_SAMPLE_FLAG` と、免除の理由がある', function (this: HookWorld) {
  const opening = '_EXEMPT: dict[str, str] = {\n'
  const source = readFileSync(path.join(this.repository, EXEMPTIONS), 'utf8')
  assert.ok(source.includes(opening), EXEMPTIONS)
  write(this, EXEMPTIONS, source.replace(opening, () => `${opening}    "PECOT_SAMPLE_FLAG": "値が変わっても、テストの結果は変わらない",\n`))
  git(this, ['commit', '-q', '-a', '-m', 'test: exempt the flag'])
})
