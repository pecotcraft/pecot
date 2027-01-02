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
    exclude: ['node_modules/**'],
    setupFiles: [path.resolve(import.meta.dirname, '../../tools/living-docs/src/vitest/unique-titles.ts')],
  },
})
