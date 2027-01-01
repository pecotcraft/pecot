import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../../../libs/repo/living-docs/src/vitest/allure-reporter.js'
import { coverageThresholds, selectTestFiles } from '../../../libs/repo/living-docs/src/vitest/test-levels.js'
import { readBaseline } from './tests/parity/baseline.js'

// 行カバレッジは、移行前の Python の CLI の値を下回らせない。
const MINIMUM_LINE_COVERAGE = Math.max(readBaseline().cli.lineCoverage, 90)

// include / exclude は各 project にだけ書く。
// root に書くと、インラインの project が継承して配列を連結するため。
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'cli',
          ...selectTestFiles({
            include: ['src/**/tests/**/*.test.ts', 'tests/*.test.ts', 'tests/output/**/*.test.ts', 'tests/parity/**/*.test.ts', 'tests/fake-github/**/*.test.ts', 'tests/interface/**/*.test.ts', 'tests/mcp/**/*.test.ts', 'tests/sandbox/**/*.test.ts'],
            exclude: ['node_modules/**', 'dist/**'],
          }, import.meta.dirname, path.resolve(import.meta.dirname, '..')),
          env: { PECOT_TEST_LEVELS: '' },
          setupFiles: [path.resolve(import.meta.dirname, '../../../libs/repo/living-docs/src/vitest/unique-titles.ts')],
        },
      },
      {
        test: {
          name: 'hooks',
          include: ['tests/hooks/**/*.test.ts'],
          exclude: ['node_modules/**', 'dist/**'],
          // 子の shell を起動するので長めにする。$key の題を 40 字で切らない（JUnit の name を重ねないため）。
          testTimeout: 30_000,
          setupFiles: ['tests/hooks/_helpers/setup.ts', path.resolve(import.meta.dirname, '../../../libs/repo/living-docs/src/vitest/unique-titles.ts')],
          taskTitleValueFormatTruncate: 0,
        },
      },
      {
        test: {
          name: 'skills',
          include: ['tests/skills/**/*.test.ts'],
          exclude: ['node_modules/**', 'dist/**'],
          setupFiles: [path.resolve(import.meta.dirname, '../../../libs/repo/living-docs/src/vitest/unique-titles.ts')],
        },
      },
    ],
    reporters: [
      ...configDefaults.reporters,
      'junit',
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(path.resolve(import.meta.dirname, '..')),
    ],
    outputFile: { junit: 'test-results/junit.xml' },
    coverage: {
      provider: 'v8',
      reporter: ['text'],
      include: ['src/**/*.ts'],
      exclude: ['src/**/tests/**'],
      // 他の閾値は pecot-tools と同じ 90。
      ...coverageThresholds({ lines: MINIMUM_LINE_COVERAGE, branches: 90, functions: 90, statements: 90 }),
    },
  },
})
