import { devNull } from 'node:os'
import path from 'node:path'

import { scenarioIdentityListener } from '../../scenario-runs/src/cucumber/scenario-identity-listener.mjs'
import { takeTestLevelTags } from '../../scenario-runs/src/cucumber/test-levels.mjs'

const shared = path.resolve(import.meta.dirname, '../../scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'layer-label.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  paths: [path.join(import.meta.dirname, '**/*.feature')],
  tags: takeTestLevelTags(),
  format: ['progress', ['allure-cucumberjs/reporter', devNull]],
  formatOptions: {
    resultsDir: path.resolve(import.meta.dirname, '../test-results/test-features-github/allure-results'),
    listeners: [scenarioIdentityListener],
  },
}
