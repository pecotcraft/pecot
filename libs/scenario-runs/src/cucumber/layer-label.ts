import { Before } from '@cucumber/cucumber'
import { AllureCucumberTestRuntime } from 'allure-cucumberjs'

const LAYER_TAG = /^@(?:unit|integration|e2e)$/
const runtime = new AllureCucumberTestRuntime()

// allure-cucumberjs の formatOptions.labels はタグの名前（@ 付き）を値にするので、vitest・bats と同じ値（unit など）を付ける
Before({ name: '層のラベルを付ける' }, async ({ pickle }) => {
  const layer = pickle.tags.map(tag => tag.name).find(name => LAYER_TAG.test(name))
  if (layer !== undefined) await runtime.label('layer', layer.slice(1))
})
