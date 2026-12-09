import { devNull } from 'node:os'
import path from 'node:path'

const results = path.resolve(import.meta.dirname, '../../../test-results/test-cuj/allure-results')
const shared = path.resolve(import.meta.dirname, '../../../../../libs/scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'index.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  // 標準出力は progress が使う。allure の reporter は結果を resultsDir に書き、標準出力には何も書かない
  format: ['progress', ['allure-cucumberjs/reporter', devNull]],
  formatOptions: {
    resultsDir: results,
  },
}
