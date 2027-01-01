import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then } from '@cucumber/cucumber'

import { lineOf, ruleLines, scenarioLineNumbers, shownAtLines, STEPS } from './feature-document.ts'
import type { HookWorld } from './world.ts'
import { createRepository, git, literal, shown, stage, useCommitHook, write } from './world.ts'

const DIRECTORY = 'libs/repo/features'
const RELEASE = `${DIRECTORY}/repo-workflow-release.feature`
const FIRST = '@REPO-WORKFLOW-RELEASE-001'
const SECOND = '@REPO-WORKFLOW-RELEASE-002'
const THIRD = '@REPO-WORKFLOW-RELEASE-003'

interface RequirementExample {
  // 空文字なら、識別子の無い要件にする
  readonly tag: string
  // 要件の下のシナリオの識別子。空文字なら、識別子の無いシナリオにする
  readonly scenarios: readonly string[]
}

function scenarioBlocks(tags: readonly string[], title: string): string[] {
  return tags.flatMap((tag, index) => [
    `    @component-integration ${tag}`.trimEnd(),
    `    Scenario: ${title}の例 ${String(index + 1)}`,
    ...STEPS,
    '',
  ])
}

function releaseFeature(requirements: readonly RequirementExample[], outside: readonly string[] = []): string {
  const rules = requirements.flatMap(({ tag, scenarios }, index) => {
    const title = `リリースの要件 ${String(index + 1)}`
    return ruleLines(tag === '' ? [] : [tag], title, scenarioBlocks(scenarios, title))
  })
  return `${['Feature: リリース', '', ...scenarioBlocks(outside, '要件に属していないシナリオ'), ...rules].join('\n')}\n`
}

// 要件ごとに、番号が 001 のシナリオを 1 つ持つ
function complete(...tags: readonly string[]): RequirementExample[] {
  return tags.map(tag => ({ tag, scenarios: [`${tag}-001`] }))
}

// main に .feature を commit する
function commitToMain(world: HookWorld, content: string): void {
  if (world.repository === '') {
    createRepository(world, { [RELEASE]: content })
    return
  }
  git(world, ['switch', '-q', 'main'])
  write(world, RELEASE, content)
  git(world, ['commit', '-q', '-a', '-m', 'main'])
  git(world, ['update-ref', 'refs/remotes/origin/main', 'main'])
  git(world, ['switch', '-q', '-C', 'topic'])
}

// .feature をステージし、commit で check-features がそのファイルを確認するようにする
function stageFeature(world: HookWorld, file: string, content: string): void {
  stage(world, file, content)
  world.subject = file
  useCommitHook(world, '.githooks/pre-commit/check-features.mjs', file)
}

Given(/^`repo-workflow-release\.feature` に、`(@[\w-]+)` を付与した要件が追加されている$/u, function (this: HookWorld, tag: string) {
  stageFeature(this, RELEASE, releaseFeature([...complete(FIRST, SECOND), { tag, scenarios: [] }]))
})

Given(/^`libs\/repo` に、`([\w-]+\.feature)` が追加されている$/u, function (this: HookWorld, name: string) {
  stageFeature(this, `${DIRECTORY}/${name}`, releaseFeature([{ tag: '', scenarios: [] }]))
})

Given(literal('`.claude/skills/features/` に、`repo-skill-release.feature` が追加されている'), function (this: HookWorld) {
  stageFeature(this, '.claude/skills/features/repo-skill-release.feature', releaseFeature([{ tag: '@REPO-SKILL-RELEASE-001', scenarios: [] }]))
})

Given('`repo-workflow-release.feature` に、番号が 001 と 002 の要件がある', function (this: HookWorld) {
  commitToMain(this, releaseFeature(complete(FIRST, SECOND)))
})

Given('`repo-workflow-release.feature` に、識別子の無い要件が追加されている', function (this: HookWorld) {
  stageFeature(this, RELEASE, releaseFeature([...complete(FIRST, SECOND), { tag: '', scenarios: [] }]))
})

Given('`repo-workflow-release.feature` に、要件 `@REPO-WORKFLOW-RELEASE-001` がある', function (this: HookWorld) {
  commitToMain(this, releaseFeature(complete(FIRST)))
})

Given('その要件のシナリオに、`@REPO-WORKFLOW-RELEASE-002-001` を付与している', function (this: HookWorld) {
  stageFeature(this, RELEASE, releaseFeature([{ tag: FIRST, scenarios: [`${SECOND}-001`] }]))
})

Given('要件 `@REPO-WORKFLOW-RELEASE-001` に、番号が 001 と 002 のシナリオがある', function (this: HookWorld) {
  commitToMain(this, releaseFeature([{ tag: FIRST, scenarios: [`${FIRST}-001`, `${FIRST}-002`] }]))
})

Given('その要件に、識別子の無いシナリオが追加されている', function (this: HookWorld) {
  stageFeature(this, RELEASE, releaseFeature([{ tag: FIRST, scenarios: [`${FIRST}-001`, `${FIRST}-002`, ''] }]))
})

Given('`repo-workflow-release.feature` の要件の外に、シナリオが追加されている', function (this: HookWorld) {
  stageFeature(this, RELEASE, releaseFeature([], [`${FIRST}-001`]))
})

Given('以前にマージされた PR で、`repo-workflow-release.feature` の最後の要件 `@REPO-WORKFLOW-RELEASE-003` が削除されている', function (this: HookWorld) {
  commitToMain(this, releaseFeature(complete(FIRST, SECOND, THIRD)))
  commitToMain(this, releaseFeature(complete(FIRST, SECOND)))
})

Given('以前にマージされた PR で、要件 `@REPO-WORKFLOW-RELEASE-001` の最後のシナリオ `@REPO-WORKFLOW-RELEASE-001-002` が削除されている', function (this: HookWorld) {
  commitToMain(this, releaseFeature([{ tag: FIRST, scenarios: [`${FIRST}-001`, `${FIRST}-002`] }]))
  commitToMain(this, releaseFeature(complete(FIRST)))
})

Given('その要件に、`@REPO-WORKFLOW-RELEASE-001-002` を付与したシナリオが追加されている', function (this: HookWorld) {
  stageFeature(this, RELEASE, releaseFeature([{ tag: FIRST, scenarios: [`${FIRST}-001`, `${FIRST}-002`] }]))
})

Given('リポジトリに、main の最近の履歴だけがある', function (this: HookWorld) {
  commitToMain(this, releaseFeature(complete(FIRST)))
  commitToMain(this, releaseFeature(complete(FIRST, SECOND)))
  const clone = path.join(this.directory, 'clone')
  git(this, ['clone', '-q', '--depth', '1', '--branch', 'main', pathToFileURL(this.repository).href, clone])
  this.repository = clone
  git(this, ['switch', '-q', '-c', 'topic'])
})

Given('`repo-workflow-release.feature` に、新しい番号の要件が追加されている', function (this: HookWorld) {
  stageFeature(this, RELEASE, releaseFeature(complete(FIRST, SECOND, THIRD)))
})

Then(/^`(@[\w-]+)` の行に、正しい形の `@REPO-WORKFLOW-RELEASE-<番号>` が表示される$/u, function (this: HookWorld, tag: string) {
  shownAtLines(this, [lineOf(this, tag)], 'requirement id must be @REPO-WORKFLOW-RELEASE-<number>')
})

Then('`@REPO-WORKFLOW-RELEASE-002-001` の行に、正しい形の `@REPO-WORKFLOW-RELEASE-001-<番号>` が表示される', function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, `${SECOND}-001`)], 'scenario id must be @REPO-WORKFLOW-RELEASE-001-<number>')
})

Then(literal('`link-check.feature` のパスの行に、正しい形の `repo-<適用する範囲>-<機能>.feature` が表示される'), function (this: HookWorld) {
  shownAtLines(this, [1], '.feature name must be repo-<scope>-<function>.feature')
})

Then(literal('`repo-yml-release.feature` のパスの行に、使用できる種類の一覧が表示される'), function (this: HookWorld) {
  shownAtLines(this, [1], '.feature name has an unknown scope \'yml\'; use one of skill, workflow, hook, command, screen, function, all')
})

Then(literal('`repo-skill-release.feature` のパスの行に、配置先の `libs/repo/features/` が表示される'), function (this: HookWorld) {
  shownAtLines(this, [1], '.feature of REPO must be in libs/repo/features/')
})

Then('追加した要件に付与できる識別子として、`@REPO-WORKFLOW-RELEASE-003` が表示される', function (this: HookWorld) {
  shown(this, [`requirement has no id; add ${THIRD}`])
})

Then('追加したシナリオに付与できる識別子として、`@REPO-WORKFLOW-RELEASE-001-003` が表示される', function (this: HookWorld) {
  shownAtLines(this, scenarioLineNumbers(this).slice(-1), `scenario has no id; add ${FIRST}-003`)
})

Then('追加したシナリオの行に、シナリオが要件に属していないことが表示される', function (this: HookWorld) {
  shownAtLines(this, scenarioLineNumbers(this), 'scenario must be under a Rule')
})

Then('追加した要件に付与できる識別子として、`@REPO-WORKFLOW-RELEASE-004` が表示される', function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, THIRD)], `requirement id '${THIRD}' was deleted from main; use @REPO-WORKFLOW-RELEASE-004`)
})

Then('追加したシナリオに付与できる識別子として、`@REPO-WORKFLOW-RELEASE-001-003` が、削除済みの識別子の行に表示される', function (this: HookWorld) {
  shownAtLines(this, [lineOf(this, `${FIRST}-002`)], `scenario id '${FIRST}-002' was deleted from main; use ${FIRST}-003`)
})

Then('main の履歴をすべて取得するコマンドが表示される', function (this: HookWorld) {
  shown(this, ['git fetch --unshallow origin +refs/heads/main:refs/remotes/origin/main'])
})
