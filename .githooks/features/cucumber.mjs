import { devNull } from 'node:os'
import path from 'node:path'

import { takeTestLevelTags } from '../../libs/repo/scenario-runs/src/cucumber/test-levels.mjs'

const shared = path.resolve(import.meta.dirname, '../../libs/repo/scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'layer-label.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  paths: [path.resolve(import.meta.dirname, '../../libs/repo/features/repo-hook-*.feature')],
  tags: takeTestLevelTags(),
  format: ['progress', [path.join(shared, 'allure-reporter.mjs'), devNull]],
  formatOptions: {
    resultsDir: path.resolve(import.meta.dirname, '../test-results/test-features/allure-results'),
  },
}
