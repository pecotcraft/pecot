import { devNull } from 'node:os'
import path from 'node:path'

import { takeTestLevelTags } from '../../scenario-runs/src/cucumber/test-levels.mjs'

const shared = path.resolve(import.meta.dirname, '../../scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'layer-label.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  paths: ['repo-screen-*.feature', 'repo-command-interface-spec.feature'].map(name => path.resolve(import.meta.dirname, '../../repo/features', name)),
  tags: takeTestLevelTags(),
  format: ['progress', [path.join(shared, 'allure-reporter.mjs'), devNull]],
  formatOptions: {
    resultsDir: path.resolve(import.meta.dirname, '../test-results/test-features/allure-results'),
  },
}
