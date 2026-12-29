import assert from 'node:assert/strict'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, literal, stage } from './world.ts'

const TOOLS = 'plugins/pecot-visual/cli/src/mcp/tools'
const TEST = `${TOOLS}/tests/server.test.ts`

function definition(name: string): string {
  return `export const ${name} = { name: '${name}', config: {}, handler: () => undefined }\n`
}

function shown(world: HookWorld, texts: readonly string[]): void {
  const missing = texts.filter(text => !world.output.includes(text))
  assert.deepEqual(missing, [], world.output)
}

Given(literal('`plugins/pecot-visual/cli/src/mcp/tools/slide-lint.ts` に、`slide_lint` の定義がある'), function (this: HookWorld) {
  this.subject = `${TOOLS}/slide-lint.ts`
  createRepository(this, { [this.subject]: definition('slide_lint') })
})

Given('開発者が、同じファイルに `slide_fix` の定義を追加している', function (this: HookWorld) {
  stage(this, this.subject, definition('slide_lint') + definition('slide_fix'))
})

Given('プラグインに、ツールの定義が 3 つある', function (this: HookWorld) {
  const names = ['slide_create', 'slide_dev', 'slide_lint']
  createRepository(this, Object.fromEntries(names.map(name => [`${TOOLS}/${name.replace('_', '-')}.ts`, definition(name)])))
})

Given(literal('開発者が、プラグインのテストに `expect(tools).toHaveLength(2)` を追加している'), function (this: HookWorld) {
  this.subject = `${TEST}:2`
  stage(this, TEST, 'it(\'ツールの一覧を返す\', () => {\n  expect(tools).toHaveLength(2)\n})\n')
})

Given('開発者が、プラグインのテストに「3 個のツールを返す」という名前のテストを追加している', function (this: HookWorld) {
  this.subject = `${TEST}:1`
  stage(this, TEST, 'it(\'3 個のツールを返す\', () => {})\n')
})

Then(/^「([^」]+)」が表示される$/, function (this: HookWorld, message: string) {
  shown(this, [message])
})

Then('ファイルのパスと、`slide_lint` と `slide_fix` が表示される', function (this: HookWorld) {
  shown(this, [`${this.subject}: slide_lint, slide_fix`])
})

Then(/^テストのファイルのパスと行の番号と、`([^`]+)` が表示される$/, function (this: HookWorld, value: string) {
  shown(this, [`${this.subject}: ${value}`])
})

Then(/^テストのファイルのパスと行の番号と、「([^」]+)」が表示される$/, function (this: HookWorld, value: string) {
  shown(this, [`${this.subject}: ${value}`])
})
