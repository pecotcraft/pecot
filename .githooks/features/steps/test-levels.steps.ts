import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, git, shownAtSubject, stage, useCommitHook } from './world.ts'

const HOOK = '.githooks/pre-commit/check-test-levels.py'
const LEVELS = 'component, component-integration, system, system-integration'
const DIRECTORY = 'tools/sample/tests'
// Then が表示を確認する、Given ごとの違反の内容
const messages = new WeakMap<HookWorld, string>()

// テストのファイルを実行する target の設定がある project に、テストのファイルを追加する
function stageTest(world: HookWorld, name: string, content: string, message: string): void {
  createRepository(world, { 'tools/sample/project.json': '{"name": "sample", "targets": {"test-lib": {}}}\n' })
  world.subject = `error: ${DIRECTORY}/${name}`
  messages.set(world, message)
  stage(world, world.subject.replace('error: ', ''), content)
  useCommitHook(world, HOOK)
}

// vitest は、文字列の中のタグも読み取る。このファイルのタグと区別できるように、タグの名前を分割して記載する
const vitest = (level: string): string => `/**\n@module-${'tag'} ${level}\n*/\n`
const VITEST_BODY = 'import { it } from \'vitest\'\n\nit(\'合計を返す\', () => {})\n'

Given('開発者が、タグでテストレベルを指定していない vitest のテストのファイルを追加している', function (this: HookWorld) {
  stageTest(this, 'sample.test.ts', VITEST_BODY, `test level is not specified; use one of ${LEVELS}`)
})

Given('開発者が、テストレベルのタグが `e2e` の bats のテストのファイルを追加している', function (this: HookWorld) {
  stageTest(this, 'sample.bats', '# bats file_tags=e2e\n\n@test "sample" {\n  run true\n}\n', `test level 'e2e' is not one of ${LEVELS}`)
})

Given('開発者が、コンポーネントテストとシステムテストの 2 つのタグがある pytest のテストのファイルを追加している', function (this: HookWorld) {
  const marks = 'pytestmark = [pytest.mark.component, pytest.mark.system]'
  stageTest(this, 'test_sample.py', `import pytest\n\n${marks}\n`, '2 test levels are specified: component, system')
})

Given('開発者が、タグでシステム統合テストを指定した vitest のテストのファイルを追加している', function (this: HookWorld) {
  const message = 'system integration test is not listed in metadata.systemIntegrationTests of any target'
  stageTest(this, 'sample.test.ts', vitest('system-integration') + VITEST_BODY, message)
})

Given('どの target の設定にも、そのファイルの記載が無い', function (this: HookWorld) {
  const projects = git(this, ['ls-files', '*project.json']).split('\n').map(file => git(this, ['show', `:${file}`]))
  assert.ok(projects.length > 0 && projects.every(config => !config.includes('systemIntegrationTests')))
})

for (const step of [
  '使用できる 4 つのテストレベルが表示される',
  '指定された 2 つのテストレベルが表示される',
  'target の設定への記載の不足が表示される',
]) {
  Then(step, function (this: HookWorld) {
    shownAtSubject(this, messages.get(this) ?? '')
  })
}
