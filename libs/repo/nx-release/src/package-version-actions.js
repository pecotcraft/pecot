// @ts-check
"use strict";

/**
 * package.json を manifest とする project 用の VersionActions。
 *
 * libs/ 配下のライブラリ（現在は text-rules）は、実体の package.json（libs/<name>/）の version を bump する。
 * project.json の `manifestRootsToUpdate` に `{projectRoot}` を列挙する。
 * 親クラスの init() が `validManifestFilenames=["package.json"]` を first-match で展開する。
 * 既定の versionActions（@nx/js）は root に入っていないため、PecotVersionActions を継承して使う。
 *
 * リグレッションテスト: `libs/repo/nx-release/tests/version-actions.test.mjs`。
 */

const { PecotVersionActions, afterAllProjectsVersioned } = require("./version-actions");

class PecotPackageVersionActions extends PecotVersionActions {
  /** @param {ConstructorParameters<typeof PecotVersionActions>} args */
  constructor(...args) {
    super(...args);
    this.validManifestFilenames = ["package.json"];
  }
}

module.exports = { PecotPackageVersionActions, afterAllProjectsVersioned, default: PecotPackageVersionActions };
