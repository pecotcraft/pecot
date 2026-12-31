import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../living-docs/src/vitest/allure-reporter.js'
import { coverageThresholds, selectTestFiles } from '../living-docs/src/vitest/test-levels.js'

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(import.meta.dirname),
    ],
    ...selectTestFiles({ include: ['src/**/tests/**/*.test.ts', 'tests/**/*.test.ts'], exclude: ['node_modules/**'] }, import.meta.dirname, import.meta.dirname),
    env: { PECOT_TEST_LEVELS: '' },
    setupFiles: [path.resolve(import.meta.dirname, '../living-docs/src/vitest/unique-titles.ts')],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      // step 定義は test-features と、プラグインの test-features-* の cucumber-js が動かす
      exclude: ['src/**/tests/**', 'src/cucumber/**', 'src/cucumber-github/**'],
      ...coverageThresholds({ lines: 90, branches: 90, functions: 90, statements: 90 }),
    },
  },
})
