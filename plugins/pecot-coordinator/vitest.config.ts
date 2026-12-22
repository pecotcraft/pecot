import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../../libs/interface-spec/src/vitest/allure-reporter.js'
import { levelSetupFile, otherLevelFiles, selectedLevels } from '../../libs/interface-spec/src/vitest/test-level.js'

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET PECOT_REPORT_SITE_URL
      ...allureReporter(import.meta.dirname),
    ],
    include: ['tests/**/*.test.ts'],
    passWithNoTests: selectedLevels() !== undefined,
    exclude: ['node_modules/**', ...otherLevelFiles(import.meta.dirname)],
    setupFiles: [levelSetupFile, path.resolve(import.meta.dirname, '../../libs/interface-spec/src/vitest/unique-titles.ts')],
  },
})
