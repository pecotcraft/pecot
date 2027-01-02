/**
@module-tag component
*/
import assert from "node:assert/strict";
import { createRequire } from "node:module";

import { test } from "vitest";

import { explains } from "../../living-docs/src/vitest/explains.js";
import { testFeature } from "../../living-docs/src/vitest/test-feature.js";
import { givenStepSync, thenStepSync, whenStep } from "../../living-docs/src/vitest/step.js";

testFeature("CI-ALL-MIGRATION");

// src は CommonJS なので、Node の require で読む。
const require = createRequire(import.meta.url);
const { PecotActionsVersionActions } = require("../src/release/actions-version-actions.cjs");

const MANIFEST = "packages/pecot-actions/package.json";
const TEMPLATE = "packages/pecot-actions/workflows/pecot-board-sync.yml";
const COPY = "plugins/pecot-workflow/cli/workflows/pecot-board-sync.yml";

function makeActions() {
  const actions = Object.create(PecotActionsVersionActions.prototype);
  actions.manifestsToUpdate = [{ manifestPath: MANIFEST }];
  actions.projectGraphNode = { name: "pecot-actions", data: { root: "packages/pecot-actions" } };
  return actions;
}

// nx の Tree のうち read・write・exists・children だけを持つメモリ上の木
function makeTree(files) {
  const store = new Map(Object.entries(files));
  const childrenOf = (directory) => [...store.keys()]
    .filter((path) => path.startsWith(`${directory}/`))
    .map((path) => path.slice(directory.length + 1))
    .filter((rest) => !rest.includes("/"));
  return {
    read: (path) => (store.has(path) ? Buffer.from(store.get(path)) : null),
    write: (path, content) => store.set(path, content),
    exists: (path) => store.has(path) || childrenOf(path).length > 0,
    children: childrenOf,
    get: (path) => store.get(path),
  };
}

test("package.json の版を上げ、正と写しのワークフローの版の印を書き換える", async () => {
  await explains("actions の版を上げる `updateProjectVersion` のテストです。`package.json` の版を上げ、正のワークフローとプラグインの写しにある `pecot-actions/v<版>` の印を書き換え、README は書き換えないことを確認します。");
  const { uses, tree } = givenStepSync("版 1.0.0 の package.json と、同じ版の印を持つワークフロー・写し・README を持つ木がある", () => {
    const uses = (version) => `      - uses: pecotcraft/pecot/packages/pecot-actions/board-sync@pecot-actions/v${version}\n`;
    const tree = makeTree({
      [MANIFEST]: '{"name":"@pecot/pecot-actions","version":"1.0.0"}\n',
      [TEMPLATE]: uses("1.0.0"),
      [COPY]: uses("1.0.0"),
      "packages/pecot-actions/workflows/README.md": uses("1.0.0"),
    });
    return { uses, tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions().updateProjectVersion(tree, "1.1.0"));
  thenStepSync("書き換えたワークフローを比べる", () => {
    assert.deepEqual(JSON.parse(tree.get(MANIFEST)), { name: "@pecot/pecot-actions", version: "1.1.0" });
    assert.equal(tree.get(TEMPLATE), uses("1.1.0"));
    assert.equal(tree.get(COPY), uses("1.1.0"));
    assert.equal(tree.get("packages/pecot-actions/workflows/README.md"), uses("1.0.0"));
    assert.equal(logs.length, 3);
  });
});

test("前のパスで指す行は、版と一緒にパスも packages/pecot-actions/ に書き換える", async () => {
  await explains("actions の版を上げる `updateProjectVersion` のテストです。`actions/<処理>` で指す行の版とパスを一緒に書き換え、`packages/pecot-actions/<処理>` で指す行は版だけを書き換えることを確認します。");
  const tree = givenStepSync("前のパスと新しいパスの行を持つワークフローの木がある", () => makeTree({
    [MANIFEST]: '{"name":"@pecot/pecot-actions","version":"4.0.2"}\n',
    [TEMPLATE]: "uses: pecotcraft/pecot/actions/board-sync@pecot-actions/v4.0.2\nuses: pecotcraft/pecot/packages/pecot-actions/github-ops@pecot-actions/v4.0.2\n",
  }));
  await whenStep("版を上げる", () => makeActions().updateProjectVersion(tree, "5.0.0"));
  thenStepSync("書き換えたワークフローを比べる", () => {
    assert.equal(tree.get(TEMPLATE), "uses: pecotcraft/pecot/packages/pecot-actions/board-sync@pecot-actions/v5.0.0\nuses: pecotcraft/pecot/packages/pecot-actions/github-ops@pecot-actions/v5.0.0\n");
  });
});

test("前の版で始まる別の版の印は書き換えない", async () => {
  await explains("actions の版を上げる `updateProjectVersion` のテストです。`v1.0.1` から上げるときに、前の版で始まる別の版（`v1.0.10`）の印を書き換えないことを確認します。");
  const { text, tree } = givenStepSync("前の版で始まる別の版の印を持つワークフローの木がある", () => {
    const text = "uses: pecotcraft/pecot/actions/review-finish@pecot-actions/v1.0.10\n";
    const tree = makeTree({
      [MANIFEST]: '{"name":"@pecot/pecot-actions","version":"1.0.1"}\n',
      [TEMPLATE]: text,
    });
    return { text, tree };
  });
  await whenStep("版を上げる", () => makeActions().updateProjectVersion(tree, "1.0.2"));
  thenStepSync("ワークフローが変わらないことを比べる", () => {
    assert.equal(tree.get(TEMPLATE), text);
  });
});
