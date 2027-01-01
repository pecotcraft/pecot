import path from 'node:path'

import { configDefaults, defineConfig } from 'vitest/config'

import { allureReporter } from '../../libs/repo/living-docs/src/vitest/allure-reporter.js'

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(import.meta.dirname),
    ],
    include: ['tests/**/*.test.ts'],
    exclude: ['node_modules/**'],
    setupFiles: [path.resolve(import.meta.dirname, '../../libs/repo/living-docs/src/vitest/unique-titles.ts')],
  },
})
