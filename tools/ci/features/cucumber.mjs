import { devNull } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { takeTestLevelTags } from '../../scenario-runs/src/cucumber/test-levels.mjs'

// テスト環境につなぐ target は 2 つあり、nx が実行中の target の名前を渡す
const target = process.env['NX_TASK_TARGET_TARGET'] ?? 'test-features-github'
const shared = path.resolve(import.meta.dirname, '../../scenario-runs/src/cucumber')

export default {
  import: [
    path.join(shared, 'tsx-register.mjs'),
    path.join(shared, 'layer-label.ts'),
    path.join(import.meta.dirname, 'steps/**/*.ts'),
  ],
  paths: [path.join(import.meta.dirname, '**/*.feature')],
  tags: takeTestLevelTags(),
  format: ['progress', [path.join(shared, 'allure-reporter.mjs'), devNull]],
  formatOptions: {
    resultsDir: path.resolve(import.meta.dirname, '../test-results', target, 'allure-results'),
  },
}
