import { Before } from '@cucumber/cucumber'
import { AllureCucumberTestRuntime } from 'allure-cucumberjs'

const TEST_LEVEL_TAG = /^@(?:component|component-integration|system-integration|system)$/
const runtime = new AllureCucumberTestRuntime()

// allure-cucumberjs の formatOptions.labels は、`@` 付きのタグの名前を値にする。vitest・bats と同じ値（component など）を付けるために、ここで付ける。
Before({ name: 'テストレベルのラベルを付ける' }, async ({ pickle }) => {
  const level = pickle.tags.map(tag => tag.name).find(name => TEST_LEVEL_TAG.test(name))
  if (level !== undefined) await runtime.label('layer', level.slice(1))
})
