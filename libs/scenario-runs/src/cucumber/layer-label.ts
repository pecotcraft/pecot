import { Before } from '@cucumber/cucumber'
import { AllureCucumberTestRuntime } from 'allure-cucumberjs'

const TEST_LEVEL_TAG = /^@(?:component|component-integration|system-integration|system)$/
const runtime = new AllureCucumberTestRuntime()

// allure-cucumberjs の formatOptions.labels は、`@` 付きのタグの名前を値にする。vitest・bats と同じ値（component など）を付けるために、ここで付ける。
// allure-cucumberjs は Rule の文を記録しない。テストレポートの見出しに使用するので、story のラベルとして記録する。
Before({ name: 'テストレベルと Rule の文のラベルを付ける' }, async ({ pickle, gherkinDocument }) => {
  const level = pickle.tags.map(tag => tag.name).find(name => TEST_LEVEL_TAG.test(name))
  if (level !== undefined) await runtime.label('layer', level.slice(1))
  const rule = gherkinDocument.feature?.children
    .find(child => child.rule?.children.some(({ scenario }) => scenario !== undefined && pickle.astNodeIds.includes(scenario.id)))?.rule
  if (rule !== undefined) await runtime.label('story', rule.name)
})
