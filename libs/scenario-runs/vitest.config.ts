import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../interface-spec/src/vitest/allure-reporter.js'
import { blobReporter, levelSetupFile, levelThresholds, otherLevelFiles, selectedLevels } from '../interface-spec/src/vitest/test-level.js'

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET PECOT_REPORT_SITE_URL
      ...allureReporter(import.meta.dirname),
      ...blobReporter(import.meta.filename),
    ],
    include: ['src/**/tests/**/*.test.ts', 'tests/**/*.test.ts'],
    passWithNoTests: selectedLevels() !== undefined,
    exclude: ['node_modules/**', ...otherLevelFiles(import.meta.dirname)],
    setupFiles: [levelSetupFile, path.resolve(import.meta.dirname, '../interface-spec/src/vitest/unique-titles.ts')],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      // step 定義は test-features・test-features-system の cucumber-js が動かす
      exclude: ['src/**/tests/**', 'src/cucumber/**'],
      thresholds: levelThresholds({
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      }),
    },
  },
})
