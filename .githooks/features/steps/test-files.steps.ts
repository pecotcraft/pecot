import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { shownAtSubject, stage, useCommitHook } from './world.ts'

const BATS = 'sample.bats'
const PYTEST = 'test_sample.py'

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
