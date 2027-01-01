// @ts-check
"use strict";

/**
 * packages/pecot-actions/ の VersionActions。package.json の version を上げ、ワークフローが指す `@pecot-actions/v<版>` を新しい版に書き換える。
 * 前のパス（actions/<処理>）で指す行は、パスも packages/pecot-actions/<処理> に書き換える。書き換えた後の版には、前のパスが無い。
 * ワークフローは 2 か所にある。正は packages/pecot-actions/workflows/、プラグインが配る写しは plugins/pecot-workflow/cli/workflows/。
 *
 * リグレッションテスト: `tools/nx-release/tests/actions-version-actions.test.mjs`。
 */

const { PecotPackageVersionActions, afterAllProjectsVersioned } = require("./package-version-actions");

/** @typedef {import("@nx/devkit").Tree} Tree */

const TEMPLATE_DIRECTORIES = ["packages/pecot-actions/workflows", "plugins/pecot-workflow/cli/workflows"];

/**
 * @param {string} version
 * @returns {string}
 */
function escapeVersion(version) {
  return version.replaceAll(".", "\\.");
}

/**
 * ワークフローの版の印を from から to に書き換え、ログの行を返す。
 * @param {Tree} tree
 * @param {string} from
 * @param {string} to
 * @returns {string[]}
 */
function rewriteTemplates(tree, from, to) {
  const pattern = new RegExp(`((?:packages/pecot-)?actions/[a-z-]+)?@pecot-actions/v${escapeVersion(from)}(?![0-9A-Za-z.-])`, "g");
  const logs = [];
  for (const directory of TEMPLATE_DIRECTORIES) {
    if (!tree.exists(directory)) continue;
    for (const name of tree.children(directory).filter((child) => child.endsWith(".yml")).sort()) {
      const file = `${directory}/${name}`;
      const original = tree.read(file)?.toString() ?? "";
      const updated = original.replace(pattern, (_match, /** @type {string | undefined} */ action) => `${action?.replace(/^actions\//, "packages/pecot-actions/") ?? ""}@pecot-actions/v${to}`);
      if (updated === original) continue;
      tree.write(file, updated);
      logs.push(`Updated ${file} to @pecot-actions/v${to}`);
    }
  }
  return logs;
}

class PecotActionsVersionActions extends PecotPackageVersionActions {
  /**
   * @param {Tree} tree
   * @param {string} newVersion
   */
  async updateProjectVersion(tree, newVersion) {
    const { currentVersion } = await this.readCurrentVersionFromSourceManifest(tree);
    const logs = await super.updateProjectVersion(tree, newVersion);
    return [...logs, ...rewriteTemplates(tree, currentVersion, newVersion)];
  }
}

module.exports = { PecotActionsVersionActions, rewriteTemplates, afterAllProjectsVersioned, default: PecotActionsVersionActions };
