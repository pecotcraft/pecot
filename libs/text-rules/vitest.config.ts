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
    include: ['tests/**/*.test.ts'],
    passWithNoTests: selectedLevels() !== undefined,
    exclude: ['node_modules/**', 'dist/**', ...otherLevelFiles(import.meta.dirname)],
    // CI の 4 CPU の runner で、既定の 5 秒を超えたテストがあった（#131）。
    testTimeout: 30_000,
    setupFiles: [levelSetupFile, path.resolve(import.meta.dirname, '../interface-spec/src/vitest/unique-titles.ts')],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['index.ts', 'src/**/*.ts'],
      thresholds: levelThresholds({
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      }),
    },
  },
})
