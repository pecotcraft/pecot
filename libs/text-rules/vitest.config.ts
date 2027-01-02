import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../../tools/living-docs/src/vitest/allure-reporter.js'
import { testLevelTags } from '../../tools/living-docs/src/vitest/test-levels.js'

export default defineConfig({
  test: {
    tags: testLevelTags,
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(import.meta.dirname),
    ],
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**'],
    // CI の 4 CPU の runner で、既定の 5 秒を超えたテストがあった（#131）。
    testTimeout: 30_000,
    setupFiles: [path.resolve(import.meta.dirname, '../../tools/living-docs/src/vitest/unique-titles.ts')],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['index.ts', 'src/**/*.ts'],
      thresholds: {
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      },
    },
  },
})
