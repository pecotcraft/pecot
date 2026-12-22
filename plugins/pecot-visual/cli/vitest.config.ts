import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../../../libs/interface-spec/src/vitest/allure-reporter.js'
import { blobReporter, levelSetupFile, levelThresholds, otherLevelFiles, selectedLevels } from '../../../libs/interface-spec/src/vitest/test-level.js'

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      'junit',
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET PECOT_REPORT_SITE_URL
      ...allureReporter(path.resolve(import.meta.dirname, '..')),
      ...blobReporter(import.meta.filename),
    ],
    outputFile: { junit: 'test-results/junit.xml' },
    setupFiles: [levelSetupFile, 'tests/_helpers/unset-plugin-data-environment.ts', path.resolve(import.meta.dirname, '../../../libs/interface-spec/src/vitest/unique-titles.ts')],
    include: [
      'src/**/tests/**/*.test.ts',
      'tests/*.test.ts',
      'tests/unit/**/*.test.ts',
      'tests/integration/**/*.test.ts',
      'tests/interface/**/*.test.ts',
    ],
    passWithNoTests: selectedLevels() !== undefined,
    exclude: [
      'tests/e2e/**',
      'node_modules/**',
      'dist/**',
      ...otherLevelFiles(import.meta.dirname),
    ],
    // per-test 上限。個別 test の最遅は、実 eslint を起動する tests/integration/commands/slide-lint.test.ts の 1 件。
    // coverage 有効時の計測は 1.0s。
    // 60s はそこから 2 桁分の余裕があり、遅マシンでの flake を招かずに hang を捕捉できる。
    testTimeout: 60_000,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/tests/**'],
      thresholds: levelThresholds({
        lines: 90,
        branches: 90,
        functions: 90,
        statements: 90,
      }),
    },
  },
})
