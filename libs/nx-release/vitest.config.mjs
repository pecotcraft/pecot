import path from "node:path";

import { configDefaults, defineConfig } from "vitest/config";

import { allureReporter } from "../../libs/living-docs/src/vitest/allure-reporter.js";
import { selectTestFiles } from "../../libs/living-docs/src/vitest/test-levels.js";

export default defineConfig({
  test: {
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(import.meta.dirname),
    ],
    ...selectTestFiles({ include: ["tests/*.test.mjs"], exclude: configDefaults.exclude }, import.meta.dirname, import.meta.dirname),
    env: { PECOT_TEST_LEVELS: "" },
    setupFiles: [path.resolve(import.meta.dirname, "../../libs/living-docs/src/vitest/unique-titles.ts")],
    // git と子プロセスを動かすテストがある。cli の設定と同じ上限にする。
    testTimeout: 60_000,
  },
});
