import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { stage } from './world.ts'

function shown(world: HookWorld, texts: readonly string[]): void {
  const missing = texts.filter(text => !world.output.includes(text))
  assert.deepEqual(missing, [], world.output)
}

Given('開発者が、`@allure.title` の無いテストを `test_sample.py` に追加している', function (this: HookWorld) {
  stage(this, 'test_sample.py', 'def test_sample():\n    """説明です。"""\n    assert True\n')
})

Given('開発者が、Given と Then の step だけを記載したテストを `test_sample.py` に追加している', function (this: HookWorld) {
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
  stage(this, 'test_sample.py', `${lines.join('\n')}\n`)
})

Given('開発者が、`explains` を呼び出していない `@test` を `sample.bats` に追加している', function (this: HookWorld) {
  stage(this, 'sample.bats', '@test "sample" {\n  run true\n}\n')
})

Given('開発者が、Given と When の step だけを記載した `@test` を `sample.bats` に追加している', function (this: HookWorld) {
  stage(this, 'sample.bats', '@test "sample" {\n  explains "説明です。"\n  given_step "準備する"\n  when_step "実行する"\n}\n')
})

Then(/^「([^」]+)」と、テストの関数の名前が表示される$/, function (this: HookWorld, message: string) {
  shown(this, [`test_sample: ${message}`])
})

Then('`test_sample.py` と、テストの関数の名前が表示される', function (this: HookWorld) {
  shown(this, ['test_sample.py:4: test_sample: missing When step'])
})

Then('`sample.bats` と、テストのタイトルが表示される', function (this: HookWorld) {
  shown(this, ['sample.bats:1: sample: missing Then step'])
})
