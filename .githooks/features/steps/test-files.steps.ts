import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, git, shown, shownAtSubject, stage, useCommitHook } from './world.ts'

const BATS = 'sample.bats'
const PYTEST = 'test_sample.py'
const VITEST = 'plugins/pecot-workflow/cli/tests/sample.test.ts'
const FEATURE_HOOK = '.githooks/pre-commit/check-test-feature.mjs'
const RELEASE = 'CI-WORKFLOW-RELEASE'
const RELEASES = 'CI-WORKFLOW-RELEASES'
const ISSUE_CHECK = 'PW-MCP-ISSUE_CHECK'
const PR_CHECK = 'PW-MCP-PR_CHECK'

// 機能の .feature と同じ場所のファイルを追跡するリポジトリに、機能を指定したテストのファイルを追加する
function stageTest(world: HookWorld, features: readonly string[]): void {
  createRepository(world, {
    'tools/ci/features/ci-workflow-release.feature': `@${RELEASE}-001\n`,
    'plugins/pecot-workflow/features/pw-mcp-issue-check.feature': `@${ISSUE_CHECK}-001\n`,
    'plugins/pecot-workflow/features/pw-mcp-pr-check.feature': `@${PR_CHECK}-001\n`,
  })
  const calls = features.map(feature => `testFeature('${feature}')\n`)
  stage(world, VITEST, `import { it } from 'vitest'\n\n${calls.join('')}\nit('合計を返す', () => {})\n`)
  useCommitHook(world, FEATURE_HOOK)
}

Given('開発者が、`@allure.title` の無い pytest のテストを追加している', function (this: HookWorld) {
  const message = '文字列を渡す @allure.title（題）が無い'
  this.subject = 'test_sample'
  this.lines.set(message, `${this.subject}: ${message}`)
  stage(this, PYTEST, 'def test_sample():\n    """説明です。"""\n    assert True\n')
  useCommitHook(this, '.githooks/pre-commit/check-pytest-titles.py', PYTEST)
})

Given('開発者が、Given と Then の step だけを記載した pytest のテストを追加している', function (this: HookWorld) {
  const lines = [
    'from scenario import given_step, then_step',
    '',
    '',
    'def test_sample():',
    '    with given_step("準備する"):',
    '        value = 1',
    '    with then_step("確認する"):',
    '        assert value == 1',
  ]
  this.subject = `${PYTEST}:4: test_sample`
  stage(this, PYTEST, `${lines.join('\n')}\n`)
  useCommitHook(this, '.githooks/pre-commit/check-pytest-scenarios.py', PYTEST)
})

Given('開発者が、`explains` を呼び出していない bats のテストを追加している', function (this: HookWorld) {
  stage(this, BATS, '@test "sample" {\n  run true\n}\n')
  useCommitHook(this, '.githooks/pre-commit/check-bats-explains.py', BATS)
})

Given('開発者が、Given と When の step だけを記載した bats のテストを追加している', function (this: HookWorld) {
  this.subject = `${BATS}:1: sample`
  stage(this, BATS, '@test "sample" {\n  explains "説明です。"\n  given_step "準備する"\n  when_step "実行する"\n}\n')
  useCommitHook(this, '.githooks/pre-commit/check-bats-scenarios.py', BATS)
})

Then(/^(When|Then) の step の不足が表示される$/, function (this: HookWorld, keyword: string) {
  shownAtSubject(this, `missing ${keyword} step`)
})

Given('開発者が、機能の指定が無いテストのファイルを追加している', function (this: HookWorld) {
  stageTest(this, [])
})

Then('ファイルのパスと、機能の指定の不足が表示される', function (this: HookWorld) {
  shown(this, [`${VITEST}: 機能の指定がありません`])
})

Given('開発者が、機能 `PW-MCP-ISSUE_CHECK` と `PW-MCP-PR_CHECK` を指定したテストのファイルを追加している', function (this: HookWorld) {
  stageTest(this, [ISSUE_CHECK, PR_CHECK])
})

Then('ファイルのパスと、2 つの機能の識別子が表示される', function (this: HookWorld) {
  shown(this, [`${VITEST}: 機能の指定が 2 つ以上あります: ${ISSUE_CHECK}, ${PR_CHECK}`])
})

Given('開発者が、`.feature` の無い機能 `CI-WORKFLOW-RELEASES` を指定したテストのファイルを追加している', function (this: HookWorld) {
  stageTest(this, [RELEASES])
})

Given('テストのファイルが、機能 `CI-WORKFLOW-RELEASE` を指定している', function (this: HookWorld) {
  stageTest(this, [RELEASE])
  git(this, ['commit', '-q', '-m', 'テストを追加する'])
})

Given('開発者が、その機能の `.feature` を削除している', function (this: HookWorld) {
  git(this, ['rm', '-q', 'tools/ci/features/ci-workflow-release.feature'])
})

Then(/^(?:テストの)?ファイルのパスと、`(CI-WORKFLOW-RELEASES?)` が表示される$/, function (this: HookWorld, feature: string) {
  shown(this, [`${VITEST}: 機能 ${feature} の .feature がありません`])
})
