import path from 'node:path'

const shared = path.resolve(import.meta.dirname, '../../../../../libs/scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'index.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  format: ['progress', 'allure-cucumberjs/reporter'],
  formatOptions: {
    resultsDir: path.resolve(import.meta.dirname, '../../../test-results/test-cuj/allure-results'),
  },
}
