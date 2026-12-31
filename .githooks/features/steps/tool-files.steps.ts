import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, literal, shownAtSubject, stage, useCommitHook } from './world.ts'

const HOOK = '.githooks/pre-commit/check-tool-files.mjs'
const TOOLS = 'plugins/pecot-visual/cli/src/mcp/tools'
const TEST = `${TOOLS}/tests/server.test.ts`
const COUNT = 'expect(tools).toHaveLength(2)'

function definition(name: string): string {
  return `export const ${name} = { name: '${name}', config: {}, handler: () => undefined }\n`
}

Given(literal('pecot-visual に、`slide_lint` を定義するファイルがある'), function (this: HookWorld) {
  this.subject = `${TOOLS}/slide-lint.ts`
  createRepository(this, { [this.subject]: definition('slide_lint') })
})

Given('開発者が、同じファイルに `slide_fix` の定義を追加している', function (this: HookWorld) {
  stage(this, this.subject, definition('slide_lint') + definition('slide_fix'))
  useCommitHook(this, HOOK)
})

Given('プラグインに、ツールの定義が 3 つある', function (this: HookWorld) {
  const names = ['slide_create', 'slide_dev', 'slide_lint']
  createRepository(this, Object.fromEntries(names.map(name => [`${TOOLS}/${name.replace('_', '-')}.ts`, definition(name)])))
})

Given('開発者が、ツールの件数を 2 と比較するテストを、プラグインに追加している', function (this: HookWorld) {
  this.subject = `${TEST}:2`
  stage(this, TEST, `it('ツールの一覧を返す', () => {\n  ${COUNT}\n})\n`)
  useCommitHook(this, HOOK)
})

Given('開発者が、「3 個のツールを返す」という名前のテストを、プラグインに追加している', function (this: HookWorld) {
  const count = '3 個のツール'
  this.subject = `${TEST}:1`
  this.lines.set(count, `${this.subject}: ${count}`)
  stage(this, TEST, `it('${count}を返す', () => {})\n`)
  useCommitHook(this, HOOK)
})

Then('そのファイルのツールの `slide_lint` と `slide_fix` が表示される', function (this: HookWorld) {
  shownAtSubject(this, 'slide_lint, slide_fix')
})

Then('件数を比較する式が表示される', function (this: HookWorld) {
  shownAtSubject(this, COUNT)
})
