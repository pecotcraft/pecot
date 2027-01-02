import { Given, When } from '@cucumber/cucumber'

import { ruleLines } from './feature-document.ts'
import type { HookWorld } from './world.ts'
import { commitWithHook, literal, stage } from './world.ts'

const FILE = 'plugins/pecot-visual/features/pv-mcp-slide-lint.feature'

// テストレベルのタグが 1 つあるシナリオを 1 つ持つ .feature を、ステージする
function stageScenario(world: HookWorld, steps: readonly string[]): void {
  const scenario = ['    @system @PV-MCP-SLIDE_LINT-001-001', '    Scenario: 例', ...steps.map(step => `      ${step}`)]
  const lines = ['Feature: 買い物', '', ...ruleLines(['@PV-MCP-SLIDE_LINT-001'], '買い物の要件', scenario)]
  stage(world, FILE, `${lines.join('\n')}\n`)
}

function stageOrder(world: HookWorld, when: string): void {
  stageScenario(world, ['Given 購入者が本を注文している', `When ${when}`, 'Then 注文が取り消される'])
}

Given(literal('`.feature` のシナリオに、テストレベルのタグと、Given・When・Then がある'), function (this: HookWorld) {
  stageOrder(this, '購入者が操作する')
})

Given(/^そのシナリオの When に、「(.+)」とだけ記載している$/u, function (this: HookWorld, when: string) {
  stageOrder(this, when)
})

Given(literal('`.feature` のシナリオの Given の後に、買い物かごの商品を `*` で列挙した step が 2 つある'), function (this: HookWorld) {
  stageScenario(this, [
    'Given 購入者が買い物をしている',
    '* 買い物かごに卵が入っている',
    '* 買い物かごに牛乳が入っている',
    'When 購入者が買い物かごを確認する',
    'Then 商品が 2 つ表示される',
  ])
})

Given(/^`\.feature` に、(Given|When) の「(.+)」と、Then の「(.+)」だけのシナリオがある$/u, function (this: HookWorld, keyword: string, first: string, then: string) {
  stageScenario(this, [`${keyword} ${first}`, `Then ${then}`])
})

When(literal('開発者が、その `.feature` を commit する'), function (this: HookWorld) {
  commitWithHook(this, '.githooks/pre-commit/check-features.mjs')
})
