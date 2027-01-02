import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../../../tools/living-docs/src/vitest/allure-reporter.js'
import { testLevelTags } from '../../../tools/living-docs/src/vitest/test-levels.js'

export default defineConfig({
  test: {
    tags: testLevelTags,
    reporters: [
      ...configDefaults.reporters,
      'junit',
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(path.resolve(import.meta.dirname, '..')),
    ],
    outputFile: { junit: 'test-results/junit.xml' },
    setupFiles: [path.resolve(import.meta.dirname, '../../../tools/living-docs/src/vitest/unique-titles.ts')],
    include: ['src/**/tests/**/*.test.ts', 'tests/*.test.ts', 'tests/integration/**/*.test.ts', 'tests/interface/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**'],
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/tests/**'],
      thresholds: { lines: 90, branches: 90, functions: 90, statements: 90 },
    },
  },
})
