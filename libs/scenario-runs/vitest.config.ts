import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../interface-spec/src/vitest/allure-reporter.js'

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET PECOT_REPORT_SITE_URL
      ...allureReporter(import.meta.dirname),
    ],
    include: ['src/**/tests/**/*.test.ts', 'tests/**/*.test.ts'],
    exclude: ['node_modules/**'],
    setupFiles: [path.resolve(import.meta.dirname, '../interface-spec/src/vitest/unique-titles.ts')],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      // step 定義は test-features と、プラグインの test-features-* の cucumber-js が動かす
      exclude: ['src/**/tests/**', 'src/cucumber/**', 'src/cucumber-github/**'],
      thresholds: {
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      },
    },
  },
})
