// @ts-check
"use strict";

const { execFileSync } = require("node:child_process");
const path = require("node:path");

const SCENARIO_RUNS = path.join(__dirname, "../../scenario-runs/bin/scenario-runs.mjs");

/**
 * nx release の版上げの後に呼ばれ、`@eval` の実行の記録を整理して、削除したファイルを release の commit に含めさせる。
 * versionActions のモジュールごとに 1 回呼ばれるので、2 回目からは削除するものが無い。
 * @type {import("nx/src/command-line/release/version/version-actions").AfterAllProjectsVersioned}
 */
async function afterAllProjectsVersioned(cwd, { dryRun }) {
  if (dryRun) return { changedFiles: [], deletedFiles: [] };
  const output = execFileSync(process.execPath, [SCENARIO_RUNS, "prune"], { cwd, encoding: "utf8" });
  const { deleted } = JSON.parse(output);
  return { changedFiles: [], deletedFiles: deleted };
}

module.exports = { afterAllProjectsVersioned };
