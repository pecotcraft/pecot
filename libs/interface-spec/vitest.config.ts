import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from './src/vitest/allure-reporter.js'
import { blobReporter, levelSetupFile, levelThresholds, otherLevelFiles, selectedLevels } from './src/vitest/test-level.js'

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
    exclude: ['node_modules/**', 'tests/fixtures/**', 'tests/site/**', ...otherLevelFiles(import.meta.dirname)],
    setupFiles: [levelSetupFile, 'src/vitest/unique-titles.ts'],
    // CI の 4 CPU の runner で、既定の 5 秒を超えたテストがあった（#131）。
    testTimeout: 30_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      thresholds: levelThresholds({
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      }),
    },
  },
})
