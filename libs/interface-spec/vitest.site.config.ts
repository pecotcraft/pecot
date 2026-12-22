import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from './src/vitest/allure-reporter.js'
import { levelSetupFile, otherLevelFiles, selectedLevels } from './src/vitest/test-level.js'

// test-site のテストスイート。ビルドした定義書のサイトを Chromium で開き、見た目の崩れを測る。
export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET PECOT_REPORT_SITE_URL
      ...allureReporter(import.meta.dirname),
    ],
    include: ['tests/site/**/*.test.ts'],
    exclude: [...configDefaults.exclude, ...otherLevelFiles(import.meta.dirname)],
    passWithNoTests: selectedLevels() !== undefined,
    setupFiles: [levelSetupFile, 'src/vitest/unique-titles.ts'],
    testTimeout: 120_000,
    hookTimeout: 300_000,
  },
})
