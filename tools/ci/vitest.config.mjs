import path from "node:path";

import { configDefaults, defineConfig } from "vitest/config";

import { allureReporter } from "../living-docs/src/vitest/allure-reporter.js";
import { testLevelTags } from "../living-docs/src/vitest/test-levels.js";

export default defineConfig({
  test: {
    tags: testLevelTags,
    reporters: [
      ...configDefaults.reporters,
      // interface-env: NX_TASK_TARGET_PROJECT NX_TASK_TARGET_TARGET
      ...allureReporter(import.meta.dirname),
    ],
    include: ["tests/*.test.mjs"],
    env: { PECOT_TEST_LEVELS: "", PECOT_ADDED_TESTS: "" },
    setupFiles: [path.resolve(import.meta.dirname, "../living-docs/src/vitest/unique-titles.ts")],
    // git と子プロセスを動かすテストがある。cli の設定と同じ上限にする。
    testTimeout: 60_000,
  },
});
