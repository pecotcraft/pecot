import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { test } from "vitest";

import { explains } from "../../../libs/interface-spec/src/vitest/explains.js";
import { givenStepSync, thenStepSync, whenStep } from "../../../libs/interface-spec/src/vitest/step.js";

// src は CommonJS なので、Node の require で読む。
const require = createRequire(import.meta.url);
const { PecotVersionActions } = require("../src/version-actions");
const { PecotPackageVersionActions } = require("../src/package-version-actions");

// 親クラスの init() を通さず、manifestsToUpdate と projectGraphNode だけを持つ
// インスタンスを作る（本番では init() がこの 2 つを埋める）。
function makeActions(manifestPaths, name = "pecot-workflow") {
  const actions = Object.create(PecotVersionActions.prototype);
  actions.manifestsToUpdate = manifestPaths.map((manifestPath) => ({ manifestPath }));
  actions.projectGraphNode = { name, data: { root: `plugins/${name}` } };
  return actions;
}

// nx の Tree のうち exists / read / write だけを持つメモリ上の木。
function makeTree(files) {
  const store = new Map(Object.entries(files));
  return {
    exists: (path) => store.has(path),
    read: (path) => (store.has(path) ? Buffer.from(store.get(path)) : null),
    write: (path, content) => store.set(path, content),
    get: (path) => store.get(path),
  };
}

const CLAUDE = "plugins/pecot-workflow/.claude-plugin/plugin.json";

test("先頭の plugin.json から現在の version を読む", async () => {
  await explains("先頭の `plugin.json` から現在の版を読み取る `readCurrentVersionFromSourceManifest` のテストです。先頭の `plugin.json` の `version` を、現在の版とそのパスとして返すことを確認します。");
  const { tree } = givenStepSync("plugin.json に版 1.29.3 を持つ木がある", () => {
    const tree = makeTree({ [CLAUDE]: '{"name":"pecot-w","version":"1.29.3"}\n' });
    return { tree };
  });
  const result = await whenStep("現在の版を読む", () => makeActions([CLAUDE]).readCurrentVersionFromSourceManifest(tree));
  thenStepSync("読んだ版とパスを比べる", () => {
    assert.deepEqual(result, { currentVersion: "1.29.3", manifestPath: CLAUDE });
  });
});

test("version が空なら throw する", async () => {
  await explains("`plugin.json` から現在の版を読み取る `readCurrentVersionFromSourceManifest` のテストです。`version` が空文字列の場合に、`version` フィールドに関する例外が発生することを確認します。");
  const { tree } = givenStepSync("version が空の plugin.json を持つ木がある", () => {
    const tree = makeTree({ [CLAUDE]: '{"name":"pecot-w","version":""}\n' });
    return { tree };
  });
  const error = await whenStep("現在の版を読む", () => makeActions([CLAUDE]).readCurrentVersionFromSourceManifest(tree).then(() => null, (e) => e));
  thenStepSync("例外の文言を比べる", () => {
    assert.match(String(error), /version フィールド/);
  });
});

test("manifestsToUpdate が空なら throw する", async () => {
  await explains("`plugin.json` から現在の版を読み取る `readCurrentVersionFromSourceManifest` のテストです。`manifestsToUpdate` が空の場合に、その旨の例外が発生することを確認します。");
  const actions = givenStepSync("manifestsToUpdate が空の更新対象がある", () => makeActions([]));
  const error = await whenStep("現在の版を読む", () => actions.readCurrentVersionFromSourceManifest(makeTree({})).then(() => null, (e) => e));
  thenStepSync("例外の文言を比べる", () => {
    assert.match(String(error), /manifestsToUpdate が空/);
  });
});

test("plugin.json の version を書き換え、他のフィールドを保つ", async () => {
  await explains("版を更新する `updateProjectVersion` のテストです。`plugin.json` の `version` が更新され、`description` など他のフィールドが保たれることを確認します。");
  const { tree } = givenStepSync("plugin.json に版 1.29.3 を持つ木がある", () => {
    const tree = makeTree({ [CLAUDE]: '{"name":"pecot-w","version":"1.29.3","description":"workflow"}\n' });
    return { tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions([CLAUDE]).updateProjectVersion(tree, "2.0.0"));
  thenStepSync("書き換えた plugin.json とログを比べる", () => {
    assert.deepEqual(logs, [`Updated ${CLAUDE} to 2.0.0`]);
    assert.deepEqual(JSON.parse(tree.get(CLAUDE)), { name: "pecot-w", version: "2.0.0", description: "workflow" });
  });
});

test.for([
  { label: "末尾に改行がある", original: '{"version":"1.0.0"}\n', ending: "}\n" },
  { label: "末尾に改行が無い", original: '{"version":"1.0.0"}', ending: "}" },
])("$label manifest を書き換えると、末尾の形を元の manifest に合わせる", async ({ original, ending }) => {
  await explains("版を更新する `updateProjectVersion` のテストです。`plugin.json` の末尾の改行の有無が、更新後も元の形のまま保たれることを確認します。");
  const tree = givenStepSync("plugin.json を持つ木がある", () => makeTree({ [CLAUDE]: original }));
  await whenStep("版を上げる", () => makeActions([CLAUDE]).updateProjectVersion(tree, "1.1.0"));
  thenStepSync("末尾の形を比べる", () => {
    assert.equal(tree.get(CLAUDE), `{\n  "version": "1.1.0"\n${ending}`);
  });
});

test("manifest を読めなければ throw する", async () => {
  await explains("版を更新する `updateProjectVersion` のテストです。`plugin.json` が存在しない場合に、読み取れない旨の例外が発生することを確認します。");
  const tree = givenStepSync("plugin.json の無い木がある", () => makeTree({}));
  const error = await whenStep("版を上げる", () => makeActions([CLAUDE]).updateProjectVersion(tree, "1.1.0").then(() => null, (e) => e));
  thenStepSync("例外の文言を比べる", () => {
    assert.match(String(error), /manifest を読めません/);
  });
});

// --- MCP の登録（.mcp.json）の npm の版 ---

const TOOLS_CLAUDE = "plugins/pecot-tools/.claude-plugin/plugin.json";
const TOOLS_MCP = "plugins/pecot-tools/.mcp.json";
const TOOLS_MCP_BEFORE = `{
  "mcpServers": {
    "pecot-tools": {
      "command": "npx",
      "args": [
        "--prefix=\${CLAUDE_PLUGIN_DATA}",
        "-y",
        "@pecot/tools-mcp@3.1.0"
      ]
    }
  }
}
`;

test(".mcp.json の @pecot/<名前>-mcp の版だけを書き換え、整形を保つ", async () => {
  await explains("MCP の登録ファイルの版を更新する `updateProjectVersion` のテストです。`.mcp.json` の `@pecot/<名前>-mcp` の版だけが書き換わり、整形が保たれ、更新のログが 2 件出力されることを確認します。");
  const { tree } = givenStepSync(".mcp.json に旧版の npm の指定を持つ木がある", () => {
    const tree = makeTree({
      [TOOLS_CLAUDE]: '{"name":"pecot-t","version":"3.1.0"}\n',
      [TOOLS_MCP]: TOOLS_MCP_BEFORE,
    });
    return { tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions([TOOLS_CLAUDE], "pecot-tools").updateProjectVersion(tree, "4.0.0-rc.0"));
  thenStepSync("書き換えた登録ファイルとログを比べる", () => {
    assert.equal(tree.get(TOOLS_MCP), TOOLS_MCP_BEFORE.replace("@pecot/tools-mcp@3.1.0", "@pecot/tools-mcp@4.0.0-rc.0"));
    assert.deepEqual(logs, [
      `Updated ${TOOLS_CLAUDE} to 4.0.0-rc.0`,
      `Updated ${TOOLS_MCP} to 4.0.0-rc.0`,
    ]);
  });
});

const WORKFLOW_CLAUDE = "plugins/pecot-workflow/.claude-plugin/plugin.json";
const WORKFLOW_MCP = "plugins/pecot-workflow/.mcp.json";
const WORKFLOW_MCP_BEFORE = `{
  "mcpServers": {
    "pecot-workflow": {
      "command": "npx",
      "args": ["--prefix=\${CLAUDE_PLUGIN_DATA}", "-y", "@pecot/workflow-mcp@10.1.0"]
    },
    "pecot-workflow-playwright": {
      "command": "npx",
      "args": ["--prefix=\${CLAUDE_PLUGIN_DATA}", "-y", "@playwright/mcp@0.0.83", "--headless"]
    }
  }
}
`;

test("pecot-workflow の .mcp.json は @pecot/workflow-mcp の版だけを書き換え、playwright の版は変えない", async () => {
  await explains("pecot-workflow の MCP の登録ファイルの版を更新する `updateProjectVersion` のテストです。`.mcp.json` の `@pecot/workflow-mcp` の版だけが書き換わり、`@playwright/mcp` の版は変わらないことを確認します。");
  const { tree } = givenStepSync("pecot-workflow の .mcp.json に旧版の npm の指定を持つ木がある", () => {
    const tree = makeTree({
      [WORKFLOW_CLAUDE]: '{"name":"pecot-w","version":"10.1.0"}\n',
      [WORKFLOW_MCP]: WORKFLOW_MCP_BEFORE,
    });
    return { tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions([WORKFLOW_CLAUDE]).updateProjectVersion(tree, "11.0.0"));
  thenStepSync("書き換えた登録ファイルとログを比べる", () => {
    assert.equal(tree.get(WORKFLOW_MCP), WORKFLOW_MCP_BEFORE.replace("@pecot/workflow-mcp@10.1.0", "@pecot/workflow-mcp@11.0.0"));
    assert.deepEqual(logs, [
      `Updated ${WORKFLOW_CLAUDE} to 11.0.0`,
      `Updated ${WORKFLOW_MCP} to 11.0.0`,
    ]);
  });
});

test("ほかの project の npm の指定は書き換えない", async () => {
  await explains("MCP の登録ファイルの版を更新する `updateProjectVersion` のテストです。ほかのプロジェクトの `@pecot/tools-mcp` の指定を含む `.mcp.json` が、そのまま変更されないことを確認します。");
  const { visualMcp, visualClaude, tree } = givenStepSync("ほかの project の npm の指定だけを持つ pecot-visual の木がある", () => {
    const visualMcp = `{"mcpServers":{"pecot-visual-playwright":{"command":"npx","args":["-y","@playwright/mcp@0.0.83","@pecot/tools-mcp@3.1.0"]}}}\n`;
    const visualClaude = "plugins/pecot-visual/.claude-plugin/plugin.json";
    const tree = makeTree({
      [visualClaude]: '{"name":"pecot-v","version":"0.67.0"}\n',
      "plugins/pecot-visual/.mcp.json": visualMcp,
    });
    return { visualMcp, visualClaude, tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions([visualClaude], "pecot-visual").updateProjectVersion(tree, "0.68.0"));
  thenStepSync("登録ファイルが変わらないことを比べる", () => {
    assert.equal(tree.get("plugins/pecot-visual/.mcp.json"), visualMcp);
    assert.deepEqual(logs, [`Updated ${visualClaude} to 0.68.0`]);
  });
});

test("pecot-visual の @pecot/visual-mcp の版だけを書き換え、@playwright/mcp の版は残す", async () => {
  await explains("MCP の登録ファイルの版を更新する `updateProjectVersion` のテストです。pecot-visual の `.mcp.json` で、`@pecot/visual-mcp` の版だけが書き換わり、`@playwright/mcp` の版が保たれることを確認します。");
  const { visualClaude, visualMcpBefore, tree } = givenStepSync("pecot-visual の .mcp.json に旧版の npm の指定を持つ木がある", () => {
    const visualClaude = "plugins/pecot-visual/.claude-plugin/plugin.json";
    const visualMcpBefore = `{"mcpServers":{"pecot-visual":{"command":"npx","args":["--prefix=\${CLAUDE_PLUGIN_DATA}","-y","@pecot/visual-mcp@3.1.0"]},"pecot-visual-playwright":{"command":"npx","args":["--prefix=\${CLAUDE_PLUGIN_DATA}","-y","@playwright/mcp@0.0.83"]}}}\n`;
    const tree = makeTree({
      [visualClaude]: '{"name":"pecot-v","version":"3.1.0"}\n',
      "plugins/pecot-visual/.mcp.json": visualMcpBefore,
    });
    return { visualClaude, visualMcpBefore, tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions([visualClaude], "pecot-visual").updateProjectVersion(tree, "4.0.0"));
  thenStepSync("書き換えた登録ファイルとログを比べる", () => {
    assert.equal(
      tree.get("plugins/pecot-visual/.mcp.json"),
      visualMcpBefore.replace("@pecot/visual-mcp@3.1.0", "@pecot/visual-mcp@4.0.0"),
    );
    assert.deepEqual(logs, [`Updated ${visualClaude} to 4.0.0`, "Updated plugins/pecot-visual/.mcp.json to 4.0.0"]);
  });
});

test(".mcp.json が無ければ何もしない", async () => {
  await explains("MCP の登録ファイルの版を更新する `updateProjectVersion` のテストです。`.mcp.json` が存在しない場合に、ファイルを作成せず、`plugin.json` の更新のログだけを出力することを確認します。");
  const { tree } = givenStepSync(".mcp.json の無い木がある", () => {
    const tree = makeTree({ [TOOLS_CLAUDE]: '{"name":"pecot-t","version":"3.1.0"}\n' });
    return { tree };
  });
  const logs = await whenStep("版を上げる", () => makeActions([TOOLS_CLAUDE], "pecot-tools").updateProjectVersion(tree, "4.0.0"));
  thenStepSync("ファイルが作られないことを比べる", () => {
    assert.equal(tree.exists(TOOLS_MCP), false);
    assert.deepEqual(logs, [`Updated ${TOOLS_CLAUDE} to 4.0.0`]);
  });
});

// --- 実 project.json から init() 経由で manifest を展開する ---

const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

// 実ファイルに委ねる最小の Tree。init() は exists しか使わない。
const fsTree = {
  exists: (p) => fs.existsSync(path.join(REPO_ROOT, p)),
  read: (p) => fs.readFileSync(path.join(REPO_ROOT, p)),
};

// nx が project.json から作る finalConfigForProject のうち init() が読む部分。
function readProject(root) {
  const projectJson = JSON.parse(
    fs.readFileSync(path.join(REPO_ROOT, root, "project.json"), "utf8"),
  );
  return {
    projectGraphNode: { name: projectJson.name, data: { root } },
    finalConfigForProject: {
      manifestRootsToUpdate: [...projectJson.release.version.manifestRootsToUpdate],
    },
  };
}

const EXPECTED_MANIFESTS = {
  "pecot-workflow": ["plugins/pecot-workflow/.claude-plugin/plugin.json"],
  "pecot-visual": ["plugins/pecot-visual/.claude-plugin/plugin.json"],
  "pecot-tools": ["plugins/pecot-tools/.claude-plugin/plugin.json"],
  "pecot-coordinator": ["plugins/pecot-coordinator/.claude-plugin/plugin.json"],
};

for (const [dir, expected] of Object.entries(EXPECTED_MANIFESTS)) {
  test(`${dir}: init() が project.json の manifestRootsToUpdate を実在する plugin.json に展開する`, async () => {
    await explains(`${dir} のプロジェクト設定から \`plugin.json\` を求める \`init\` のテストです。\`project.json\` の \`manifestRootsToUpdate\` が実在する \`.claude-plugin/plugin.json\` に展開され、版を読み取れることを確認します。`);
    const { actions } = givenStepSync("プラグインの project.json から作った更新対象がある", () => {
      const { projectGraphNode, finalConfigForProject } = readProject(`plugins/${dir}`);
      const actions = new PecotVersionActions({}, projectGraphNode, finalConfigForProject);
      return { actions };
    });
    const { currentVersion } = await whenStep("manifest を展開し、現在の版を読む", async () => {
      await actions.init(fsTree);
      return await actions.readCurrentVersionFromSourceManifest(fsTree);
    });
    thenStepSync("展開した manifest は実在する plugin.json で、すべて現在の版と同じ版を持つ", () => {
      assert.deepEqual(actions.validManifestFilenames, ["plugin.json"]);
      assert.deepEqual(
        actions.manifestsToUpdate.map((m) => m.manifestPath),
        expected,
      );
      for (const { manifestPath } of actions.manifestsToUpdate) {
        assert.ok(fsTree.exists(manifestPath), `${manifestPath} が存在しない`);
      }
      assert.match(currentVersion, /^\d+\.\d+\.\d+/);
      // 展開した manifest はすべて同じ版（bump の前提）。
      for (const { manifestPath } of actions.manifestsToUpdate) {
        assert.equal(JSON.parse(fsTree.read(manifestPath).toString()).version, currentVersion, manifestPath);
      }
    });
  });
}

// --- package.json を manifest とする project（libs/text-rules） ---

const LIB_MANIFESTS = ["libs/text-rules/package.json"];

test("libs/text-rules: init() が実体の package.json に展開する", async () => {
  await explains("`libs/text-rules` の `init` のテストです。`manifestRootsToUpdate` が実体の `package.json` に展開され、現在の版を読み取れることを確認します。");
  const { actions } = givenStepSync("libs/text-rules の project.json から作った更新対象がある", () => {
    const { projectGraphNode, finalConfigForProject } = readProject("libs/text-rules");
    const actions = new PecotPackageVersionActions({}, projectGraphNode, finalConfigForProject);
    return { actions };
  });
  const { currentVersion } = await whenStep("manifest を展開し、現在の版を読む", async () => {
    await actions.init(fsTree);
    return await actions.readCurrentVersionFromSourceManifest(fsTree);
  });
  thenStepSync("展開した manifest は実体の package.json で、すべて現在の版と同じ版を持つ", () => {
    assert.deepEqual(actions.validManifestFilenames, ["package.json"]);
    assert.deepEqual(
      actions.manifestsToUpdate.map((m) => m.manifestPath),
      LIB_MANIFESTS,
    );
    assert.match(currentVersion, /^\d+\.\d+\.\d+/);
    for (const { manifestPath } of actions.manifestsToUpdate) {
      assert.equal(JSON.parse(fsTree.read(manifestPath).toString()).version, currentVersion, manifestPath);
    }
  });
});

test("libs/text-rules: package.json の version を書き換え、他のフィールドを保つ", async () => {
  await explains("`libs/text-rules` の版を更新する `updateProjectVersion` のテストです。`package.json` の `version` が更新され、`name` や `type` など他のフィールドが保たれることを確認します。");
  const { tree, actions } = givenStepSync("libs/text-rules の package.json に旧版を持つ木がある", () => {
    const tree = makeTree({
      "libs/text-rules/package.json": '{"name":"@pecot/text-rules-src","version":"0.0.0","type":"module"}\n',
    });
    const actions = Object.create(PecotPackageVersionActions.prototype);
    actions.manifestsToUpdate = LIB_MANIFESTS.map((manifestPath) => ({ manifestPath }));
    actions.projectGraphNode = { name: "text-rules", data: { root: "libs/text-rules" } };
    return { tree, actions };
  });
  const logs = await whenStep("版を上げる", () => actions.updateProjectVersion(tree, "0.1.0"));
  thenStepSync("書き換えた package.json を比べる", () => {
    assert.equal(logs.length, 1);
    assert.deepEqual(JSON.parse(tree.get("libs/text-rules/package.json")), {
      name: "@pecot/text-rules-src",
      version: "0.1.0",
      type: "module",
    });
  });
});

// --- release の依存（readDependencies） ---

const { PecotActionsVersionActions } = require("../src/actions-version-actions");

const PROJECT_GRAPH = {
  dependencies: {
    "pecot-actions": [
      { source: "pecot-actions", target: "workflow-core", type: "implicit" },
      { source: "pecot-actions", target: "pecot", type: "static" },
    ],
  },
};

test.for([
  { name: "PecotVersionActions", Actions: PecotVersionActions },
  { name: "PecotPackageVersionActions", Actions: PecotPackageVersionActions },
  { name: "PecotActionsVersionActions", Actions: PecotActionsVersionActions },
])("$name は、implicit と static の辺をどちらも release の依存として返す", async ({ Actions }) => {
  await explains("release の依存を読み取る `readDependencies` のテストです。nx の標準の実装が除外する `implicit` の辺も、`static` の辺と同じく依存として返すことを確認します。");
  const { actions } = givenStepSync("依存の辺を持つ project graph と更新対象がある", () => {
    const actions = Object.create(Actions.prototype);
    actions.projectGraphNode = { name: "pecot-actions", data: { root: "libs/actions" } };
    return { actions };
  });
  const dependencies = await whenStep("release の依存を読む", () => actions.readDependencies(makeTree({}), PROJECT_GRAPH));
  thenStepSync("依存を比べる", () => {
    assert.deepEqual(dependencies, PROJECT_GRAPH.dependencies["pecot-actions"]);
  });
});

test("project graph に依存の辺が無い project では、空の配列を返す", async () => {
  await explains("release の依存を読み取る `readDependencies` のテストです。project graph に依存の項目が存在しない場合に、空の配列を返すことを確認します。");
  const { actions } = givenStepSync("依存の辺を持たない project の更新対象がある", () => {
    const actions = makeActions([], "pecot-tools");
    return { actions };
  });
  const dependencies = await whenStep("release の依存を読む", () => actions.readDependencies(makeTree({}), PROJECT_GRAPH));
  thenStepSync("依存が空であることを比べる", () => {
    assert.deepEqual(dependencies, []);
  });
});
