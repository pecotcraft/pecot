import { devNull } from 'node:os'
import path from 'node:path'

import { levelTagsOption } from '../../../scenario-runs/src/cucumber/level.mjs'

const shared = path.resolve(import.meta.dirname, '../../../scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'layer-label.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  paths: [path.join(import.meta.dirname, '**/*.feature')],
  ...levelTagsOption(),
  format: ['progress', ['allure-cucumberjs/reporter', devNull]],
  formatOptions: {
    resultsDir: path.resolve(import.meta.dirname, '../../test-results/test-features/allure-results'),
  },
}
