import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";

import { onTestFinished, test } from "vitest";

import { explains } from "../../../libs/interface-spec/src/vitest/explains.js";
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from "../../../libs/interface-spec/src/vitest/step.js";

// src は CommonJS なので、Node の require で読む。
const require = createRequire(import.meta.url);
const { GROUP_PATHS, parseCommit, parseUvLock, resolveGroups, renderPlan, main } = require("../src/dependabot-plans");
const realCommits = require("./_fixtures/dependabot-real.json");
const squashCommits = require("./_fixtures/dependabot-squash.json");

const PRN = (commit) => Number(/\(#(\d+)\)\s*$/.exec(commit.subject)?.[1]);
const TOOLS_ROOT = path.resolve(import.meta.dirname, "../../..");
const DIST_DEPS = new Set(["commander", "eslint", "@eslint/markdown"]);

const dependabotBody = (name, version, type, from) =>
  [
    `Bumps [${name}](https://example.com/${name}) from ${from} to ${version}.`,
    "- [Release notes](https://example.com/releases)",
    "",
    "---",
    "updated-dependencies:",
    `- dependency-name: ${name}`,
    `  dependency-version: ${version}`,
    `  dependency-type: ${type}`,
    "  update-type: version-update:semver-minor",
    "...",
    "",
    "Signed-off-by: dependabot[bot] <support@github.com>",
  ].join("\n");

const emptyCtx = (overrides = {}) => ({
  directory: "/",
  uv: false,
  uvLock: null,
  declarations: {},
  lock: null,
  distDeps: DIST_DEPS,
  ...overrides,
});
const decl = (file, section, changed = true) => ({ path: file, section, changed });
const update = (name, type = "direct:production", version = "2.0.0") => ({ name, version, type, from: "1.0.0" });

// 呼び出しが投げた例外の文字列を返す。投げなければ null
const messageOf = (call) => {
  try {
    call();
  } catch (error) {
    return String(error);
  }
  return null;
};

test("単独の PR の本文から、directory・依存と旧版を読む", async () => {
  await explains("dependabot の commit を解析する `parseCommit` のテストです。単独の依存を更新する PR の場合に、directory と、依存名・新版・種類・旧版を読み取ることを確認します。");
  const { real } = givenStepSync("PR #5 の実物の commit がある", () => {
    const real = realCommits.find((commit) => commit.subject.endsWith("(#5)"));
    return { real };
  });
  const parsed = whenStepSync("parseCommit で本文を読む", () => parseCommit(real.subject, real.body));
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(parsed, {
      directory: "/plugins/pecot-tools",
      updates: [{ name: "commander", version: "15.0.0", type: "direct:production", from: "14.0.3" }],
    });
  });
});

test("group の PR の本文から、directory と複数の依存を読む", async () => {
  await explains("dependabot の commit を解析する `parseCommit` のテストです。複数の依存をまとめて更新する group の PR の場合に、directory と、すべての依存の名前・旧版・新版・種類を読み取ることを確認します。");
  const { real } = givenStepSync("PR #6 の実物の commit がある", () => {
    const real = realCommits.find((commit) => commit.subject.endsWith("(#6)"));
    return { real };
  });
  const parsed = whenStepSync("parseCommit で本文を読む", () => parseCommit(real.subject, real.body));
  thenStepSync("結果を比べる", () => {
    assert.equal(parsed.directory, "/plugins/pecot-workflow/cli");
    assert.deepEqual(
      parsed.updates.map((u) => [u.name, u.from, u.version, u.type]),
      [
        ["typer", "0.26.8", "0.27.3", "direct:production"],
        ["pydantic", "2.14.1", "2.14.2", "direct:production"],
        ["pytest", "9.1.1", "9.2.0", "direct:development"],
        ["ruff", "0.17.2", "0.17.3", "direct:development"],
        ["pytest-asyncio", "1.4.0", "1.4.1.post1", "direct:development"],
      ],
    );
  });
});

const squashOf = (pr) => squashCommits.find((commit) => commit.pr === pr);

// #120（単独）の実物。dependabot と runtime-lock の 2 commit の本文が連なる。
test("#113 の後の squash の本文（単独）を読む。directory が無ければ / とみなす", async () => {
  await explains("merge queue の squash の commit を解析する `parseCommit` のテストです。単独の PR（#120）の実物の場合に、directory が書かれていなくても `/` として扱い、依存を 1 件読み取ることを確認します。");
  const { real } = givenStepSync("PR #120 の squash の実物の commit がある", () => {
    const real = squashOf(120);
    return { real };
  });
  const parsed = whenStepSync("parseCommit で本文を読む", () => parseCommit(real.subject, real.body));
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(parsed, {
      directory: "/",
      updates: [{ name: "ajv", version: "8.20.0", type: "direct:production", from: "6.15.0" }],
    });
  });
});

// #151（group）の実物。依存名の引用符と、本文の in the / directory を読む。
test("#113 の後の squash の本文（group）を読む", async () => {
  await explains("merge queue の squash の commit を解析する `parseCommit` のテストです。group の PR（#151）の実物の場合に、引用符付きの依存名を含む 28 件の依存と、directory を読み取ることを確認します。");
  const { real } = givenStepSync("PR #151 の squash の実物の commit がある", () => {
    const real = squashOf(151);
    return { real };
  });
  const parsed = whenStepSync("parseCommit で本文を読む", () => parseCommit(real.subject, real.body));
  thenStepSync("結果を比べる", () => {
    assert.equal(parsed.directory, "/");
    assert.equal(parsed.updates.length, 28);
    assert.ok(parsed.updates.every((u) => u.from !== null && u.version !== ""));
    assert.deepEqual(parsed.updates.slice(0, 1).map((u) => u.name), [real.body.match(/dependency-name: "?([^"\n]+)/)[1]]);
  });
});

test("旧版が本文から読めないときは from を null にする", async () => {
  await explains("dependabot の commit を解析する `parseCommit` のテストです。本文から旧版を読み取れない場合に、`from` が `null` になることを確認します。");
  const { body } = givenStepSync("旧版を含まない dependabot の本文がある", () => {
    const body = "---\nupdated-dependencies:\n- dependency-name: foo\n  dependency-version: 2.0.0\n  dependency-type: direct:production\n...";
    return { body };
  });
  const parsed = whenStepSync("parseCommit で本文を読む", () => parseCommit("build: bump foo", body));
  thenStepSync("結果を比べる", () => {
    assert.equal(parsed.updates[0].from, null);
  });
});

test("updated-dependencies が読めない本文は throw する", async () => {
  await explains("dependabot の commit を解析する `parseCommit` のテストです。`updated-dependencies` を読み取れない本文の場合に、項目がない場合と項目を読み取れない場合を含め、それぞれ例外が発生することを確認します。");
  const bodies = givenStepSync("updated-dependencies を読めない 3 種類の本文がある", () => [
    "本文なし",
    "updated-dependencies:\n...",
    "updated-dependencies:\n- dependency-name: foo\n...",
  ]);
  const messages = whenStepSync("それぞれの本文で parseCommit を呼び出す", () => bodies.map((body) => messageOf(() => parseCommit("build: bump foo", body))));
  thenStepSync("本文ごとに、読めない箇所に応じた例外が発生する", () => {
    assert.match(messages[0], /updated-dependencies/);
    assert.match(messages[1], /項目がありません/);
    assert.match(messages[2], /項目が読めません/);
  });
});

test("dependencies の宣言は、group の path の前方一致で plan の対象にする", async () => {
  await explains("依存の宣言から plan の対象を決める `resolveGroups` のテストです。`dependencies` と `optionalDependencies` の宣言は、`package.json` のパスが group のパスで始まる場合に、その group を対象とすることを確認します。");
  const { ctx } = givenStepSync("dependencies と optionalDependencies の宣言を持つ依存の文脈がある", () => {
    const ctx = emptyCtx({
      declarations: {
        commander: [decl("plugins/pecot-tools/cli/package.json", "dependencies")],
        zod: [decl("libs/text-rules/package.json", "optionalDependencies")],
        "@actions/core": [decl("libs/actions/package.json", "dependencies")],
      },
    });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () =>
    ["commander", "zod", "@actions/core"].map((name) => resolveGroups(update(name), ctx)),
  );
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, [
      { groups: ["pecot-tools"], reason: null },
      { groups: ["text-rules"], reason: null },
      { groups: ["pecot-actions"], reason: null },
    ]);
  });
});

test("GROUP_PATHS は nx.json の release.groups のすべての group を持ち、パスが project の置き場所と合う", async () => {
  await explains("group とパスの対応表 `GROUP_PATHS` のテストです。`nx.json` の `release.groups` と同じ group を持ち、各パスの `project.json` の `name` がその group の `projects` に含まれることを確認します。");
  const groups = givenStepSync("nx.json の release.groups がある", () => JSON.parse(fs.readFileSync(path.join(TOOLS_ROOT, "nx.json"), "utf8")).release.groups);
  const entries = whenStepSync("GROUP_PATHS の各パスの project.json から name を読み出す", () =>
    Object.entries(GROUP_PATHS).map(([group, prefix]) => ({
      group,
      prefix,
      name: JSON.parse(fs.readFileSync(path.join(TOOLS_ROOT, prefix, "project.json"), "utf8")).name,
    })),
  );
  thenStepSync("対応表が nx.json の group をすべて持ち、各パスの project の name がその group の projects に含まれる", () => {
    assert.deepEqual(Object.keys(GROUP_PATHS).sort(), Object.keys(groups).sort());
    for (const { group, prefix, name } of entries) {
      assert.ok(groups[group].projects.includes(name), `${group}: ${prefix}project.json の name は ${name}`);
    }
  });
});

test("devDependencies だけの宣言は「開発用」で、pecot-visual は配布物の依存名なら対象にする", async () => {
  await explains("依存の宣言から plan の対象を決める `resolveGroups` のテストです。`devDependencies` だけの宣言は開発用として対象から外し、pecot-visual は配布物の依存名の場合だけ対象とすることを確認します。");
  const { ctx } = givenStepSync("devDependencies だけの宣言を持つ依存の文脈がある", () => {
    const ctx = emptyCtx({
      declarations: {
        vitest: [decl("plugins/pecot-tools/cli/package.json", "devDependencies")],
        eslint: [decl("plugins/pecot-visual/assets/slidev/package.json", "devDependencies")],
        knip: [decl("plugins/pecot-visual/cli/package.json", "devDependencies")],
      },
    });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () =>
    ["vitest", "eslint", "knip"].map((name) => resolveGroups(update(name), ctx)),
  );
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, [
      { groups: [], reason: "dev" },
      { groups: ["pecot-visual"], reason: null },
      { groups: [], reason: "dev" },
    ]);
  });
});

test("root と tests/ の下の宣言は、どの package にも当たらない", async () => {
  await explains("依存の宣言から plan の対象を決める `resolveGroups` のテストです。ルートの `package.json` と `tests/` 配下の宣言、および宣言のない依存は、どの package にも当たらないものとして扱うことを確認します。");
  const { ctx } = givenStepSync("ルートと tests/ の下だけの宣言を持つ依存の文脈がある", () => {
    const ctx = emptyCtx({
      declarations: {
        nx: [decl("package.json", "dependencies")],
        yaml: [decl("plugins/pecot-visual/cli/tests/fixtures/minimal-slidev/package.json", "dependencies")],
      },
    });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () =>
    ["nx", "yaml", "unknown"].map((name) => resolveGroups(update(name), ctx)),
  );
  thenStepSync("結果を比べる", () => {
    for (const result of resolved) {
      assert.deepEqual(result, { groups: [], reason: "none" });
    }
  });
});

test("版の割れた @types/node は、指定の変わった package だけに作る", async () => {
  await explains("依存の宣言から plan の対象を決める `resolveGroups` のテストです。版が package ごとに異なる `@types/node` の場合に、指定が変更された package だけを対象とすることを確認します。");
  const { ctx } = givenStepSync("版が package ごとに割れた @types/node の宣言を持つ文脈がある", () => {
    const ctx = emptyCtx({
      declarations: {
        "@types/node": [
          decl("plugins/pecot-tools/cli/package.json", "dependencies", true),
          decl("plugins/pecot-workflow/cli/package.json", "dependencies", false),
          decl("libs/text-rules/package.json", "dependencies", false),
        ],
      },
    });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () => resolveGroups(update("@types/node"), ctx));
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, { groups: ["pecot-tools"], reason: null });
  });
});

test("lock だけが変わったときは、宣言している package.json の全部を根拠にする", async () => {
  await explains("依存の宣言から plan の対象を決める `resolveGroups` のテストです。lock だけが変更された場合に、その依存を宣言しているすべての `package.json` の group を対象とすることを確認します。");
  const { ctx } = givenStepSync("lock だけが変わった依存の宣言を持つ文脈がある", () => {
    const ctx = emptyCtx({
      declarations: {
        yaml: [
          decl("plugins/pecot-tools/cli/package.json", "dependencies", false),
          decl("libs/text-rules/package.json", "dependencies", false),
        ],
      },
    });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () => resolveGroups(update("yaml"), ctx));
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved.groups.sort(), ["pecot-tools", "text-rules"]);
  });
});

test("uv は directory の group と YAML の dependency-type で決める", async () => {
  await explains("uv の依存から plan の対象を決める `resolveGroups` のテストです。directory に対応する group と依存の種類に応じて、対象になる場合、開発用として外れる場合、どの package にも当たらない場合に分かれることを確認します。");
  const { ctx } = givenStepSync("uv の directory が pecot-workflow を指す文脈がある", () => {
    const ctx = emptyCtx({ uv: true, directory: "/plugins/pecot-workflow/cli" });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () => [
    resolveGroups(update("typer"), ctx),
    resolveGroups(update("pytest", "direct:development"), ctx),
    resolveGroups(update("typer"), emptyCtx({ uv: true, directory: "/tools" })),
  ]);
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, [
      { groups: ["pecot-workflow"], reason: null },
      { groups: [], reason: "dev" },
      { groups: [], reason: "none" },
    ]);
  });
});

const UV_LOCK = `version = 1

[[package]]
name = "app"
version = "0.0.0"
source = { editable = "." }
dependencies = [
    { name = "gql", extra = ["httpx"] },
    { name = "typer" },
]

[package.dev-dependencies]
dev = [
    { name = "pytest" },
]

[package.optional-dependencies]
docs = [
    { name = "mkdocs" },
]

[[package]]
name = "gql"
version = "4.0.0"
source = { registry = "https://pypi.org/simple" }
dependencies = [
    { name = "graphql-core" },
]

[package.optional-dependencies]
httpx = [
    { name = "httpx", marker = "python_full_version < '3.11'" },
]

[[package]]
name = "typer"
version = "0.27.3"
source = { registry = "https://pypi.org/simple" }
dependencies = [
    { name = "click" },
]

[[package]]
name = "pytest"
version = "9.2.0"
source = { registry = "https://pypi.org/simple" }
dependencies = [
    { name = "pluggy" },
]

[[package]]
name = "mkdocs"
version = "1.0.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "httpx"
version = "0.28.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "graphql-core"
version = "3.2.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "click"
version = "8.3.0"
source = { registry = "https://pypi.org/simple" }

[[package]]
name = "pluggy"
version = "1.6.0"
source = { registry = "https://pypi.org/simple" }
`;

test("uv の indirect は、プロジェクトの本番の依存から届くときだけ作る。dev からだけなら「開発用」", async () => {
  await explains("uv の間接依存から plan の対象を決める `resolveGroups` のテストです。本番の依存から届く間接依存は対象とし、開発用の依存からだけ届く間接依存は開発用として外すことを確認します。");
  const lockText = givenStepSync("プロジェクトの本番・開発・任意の依存と間接依存を持つ uv.lock がある", () => UV_LOCK);
  const { projectNames, resolved } = whenStepSync("uv.lock を読み、間接依存ごとに resolveGroups で group を決める", () => {
    const uvLock = parseUvLock(lockText);
    const ctx = emptyCtx({ uv: true, directory: "/plugins/pecot-workflow/cli", uvLock });
    const resolve = (name, version) => resolveGroups(update(name, "indirect", version), ctx);
    return {
      projectNames: uvLock.packages.filter((pkg) => pkg.project).map((pkg) => pkg.name),
      resolved: [resolve("click", "8.3.0"), resolve("graphql-core", "3.2.0"), resolve("httpx", "0.28.0"), resolve("pluggy", "1.6.0"), resolve("mkdocs", "1.0.0"), resolve("click", "9.0.0")],
    };
  });
  thenStepSync("本番の依存から届く間接依存は pecot-workflow を対象にし、開発用からだけ届くものは開発用、届かないものはどの package にも当たらない", () => {
    assert.deepEqual(projectNames, ["app"]);
    assert.deepEqual(resolved, [
      { groups: ["pecot-workflow"], reason: null },
      { groups: ["pecot-workflow"], reason: null },
      { groups: ["pecot-workflow"], reason: null },
      { groups: [], reason: "dev" },
      { groups: [], reason: "dev" },
      { groups: [], reason: "none" },
    ]);
  });
});

test("uv の indirect で uv.lock を読めていないときは throw する", async () => {
  await explains("uv の間接依存から plan の対象を決める `resolveGroups` のテストです。`uv.lock` を読み込んでいない場合に、`uv.lock` に関する例外が発生することを確認します。");
  const { ctx } = givenStepSync("uv.lock を読み込んでいない uv の文脈がある", () => {
    const ctx = emptyCtx({ uv: true, directory: "/plugins/pecot-workflow/cli" });
    return { ctx };
  });
  const message = whenStepSync("uv.lock を読み込まずに resolveGroups を呼び出す", () => messageOf(() => resolveGroups(update("click", "indirect"), ctx)));
  thenStepSync("uv.lock に関する例外が発生する", () => {
    assert.match(message, /uv\.lock/);
  });
});

const lockOf = (importers, snapshots) => ({ importers, snapshots });
const dep = (version) => ({ version });

test("indirect は、group の本番の依存から辿って新版へ届くとき作る", async () => {
  await explains("pnpm の間接依存から plan の対象を決める `resolveGroups` のテストです。group の本番の依存を辿って新しい版へ届く場合は、届いたすべての group を対象とすることを確認します。");
  const { ctx } = givenStepSync("group の本番の依存から辿れる依存の lock を持つ文脈がある", () => {
    const lock = lockOf(
      { "plugins/pecot-tools/cli": { dependencies: { a: dep("1.0.0") } }, "libs/text-rules": { dependencies: { z: dep("1.0.0") } } },
      {
        "a@1.0.0": { dependencies: { b: "2.0.0(peer@1.0.0)" } },
        "b@2.0.0(peer@1.0.0)": { optionalDependencies: { c: "3.0.0" } },
        "c@3.0.0": {},
        "z@1.0.0": { dependencies: { c: "3.0.0" } },
      },
    );
    const ctx = emptyCtx({ lock });
    return { ctx };
  });
  const [c, b] = whenStepSync("resolveGroups で group を決める", () => [
    resolveGroups(update("c", "indirect", "3.0.0"), ctx),
    resolveGroups(update("b", "indirect", "2.0.0"), ctx),
  ]);
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(c.groups.sort(), ["pecot-tools", "text-rules"]);
    assert.deepEqual(b, { groups: ["pecot-tools"], reason: null });
  });
});

test("indirect が dev の依存からしか届かないときと、どこにも届かないときは作らない", async () => {
  await explains("pnpm の間接依存から plan の対象を決める `resolveGroups` のテストです。開発用の依存からだけ届く場合は開発用、どこにも届かない場合や lock がない場合はどの package にも当たらないものとして扱うことを確認します。");
  const { ctx } = givenStepSync("開発用の依存からだけ届く依存の lock を持つ文脈がある", () => {
    const lock = lockOf(
      { "plugins/pecot-tools/cli": { devDependencies: { vitest: dep("5.0.0") }, dependencies: { a: dep("1.0.0") } } },
      { "vitest@5.0.0": { dependencies: { d: "1.0.0" } }, "d@1.0.0": {}, "a@1.0.0": {}, "e@1.0.0": {} },
    );
    const ctx = emptyCtx({ lock });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () => [
    resolveGroups(update("d", "indirect", "1.0.0"), ctx),
    resolveGroups(update("e", "indirect", "1.0.0"), ctx),
    resolveGroups(update("d", "indirect", "1.0.0"), emptyCtx()),
  ]);
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, [
      { groups: [], reason: "dev" },
      { groups: [], reason: "none" },
      { groups: [], reason: "none" },
    ]);
  });
});

test("pecot-visual の配布物の dev 依存から届く indirect は作る", async () => {
  await explains("pnpm の間接依存から plan の対象を決める `resolveGroups` のテストです。pecot-visual の配布物の開発用の依存から届く間接依存は対象とし、配布物ではない依存から届くものは開発用として外すことを確認します。");
  const { ctx } = givenStepSync("pecot-visual の配布物の開発用の依存から届く依存の lock を持つ文脈がある", () => {
    const lock = lockOf(
      { "plugins/pecot-visual/assets/slidev": { devDependencies: { eslint: dep("10.0.0"), knip: dep("6.0.0") } } },
      { "eslint@10.0.0": { dependencies: { f: "1.0.0" } }, "f@1.0.0": {}, "knip@6.0.0": { dependencies: { g: "1.0.0" } }, "g@1.0.0": {} },
    );
    const ctx = emptyCtx({ lock });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () =>
    ["f", "g"].map((name) => resolveGroups(update(name, "indirect", "1.0.0"), ctx)),
  );
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, [
      { groups: ["pecot-visual"], reason: null },
      { groups: [], reason: "dev" },
    ]);
  });
});

test("actions の本番の依存から届く indirect は pecot-actions に作り、dev の依存からだけなら作らない", async () => {
  await explains("pnpm の間接依存から plan の対象を決める `resolveGroups` のテストです。lock の importer `libs/actions` の本番の依存から届く間接依存は pecot-actions を対象とし、開発用の依存からだけ届くものは開発用として外すことを確認します。");
  const { ctx } = givenStepSync("actions の本番の依存と開発用の依存から届く依存の lock を持つ文脈がある", () => {
    const lock = lockOf(
      { "libs/actions": { dependencies: { "@actions/core": dep("3.0.1") }, devDependencies: { rollup: dep("4.68.8") } } },
      {
        "@actions/core@3.0.1": { dependencies: { "@actions/http-client": "4.0.1" } },
        "@actions/http-client@4.0.1": { dependencies: { undici: "6.29.1" } },
        "undici@6.29.1": {},
        "rollup@4.68.8": { optionalDependencies: { fsevents: "2.3.3" } },
        "fsevents@2.3.3": {},
      },
    );
    const ctx = emptyCtx({ lock });
    return { ctx };
  });
  const resolved = whenStepSync("resolveGroups で group を決める", () => [
    resolveGroups(update("undici", "indirect", "6.29.1"), ctx),
    resolveGroups(update("fsevents", "indirect", "2.3.3"), ctx),
  ]);
  thenStepSync("結果を比べる", () => {
    assert.deepEqual(resolved, [
      { groups: ["pecot-actions"], reason: null },
      { groups: [], reason: "dev" },
    ]);
  });
});

test("1 件は「`名前` を 旧版 から 新版 に更新。」の 1 行で、(#N) は付けない", async () => {
  await explains("plan の本文を作成する `renderPlan` のテストです。依存が 1 件の場合に、旧版がある場合とない場合のそれぞれで、1 行の本文になり、PR 番号が付かないことを確認します。");
  const { withFromDeps, withoutFromDeps } = givenStepSync("旧版のある依存 1 件と、旧版の無い依存 1 件がある", () => ({
    withFromDeps: [{ name: "commander", from: "14.0.3", version: "15.0.0" }],
    withoutFromDeps: [{ name: "foo", from: null, version: "2.0.0" }],
  }));
  const [withFrom, withoutFrom] = whenStepSync("renderPlan で plan の本文を作る", () => [
    renderPlan("pecot-tools", withFromDeps),
    renderPlan("pecot-tools", withoutFromDeps),
  ]);
  thenStepSync("結果を比べる", () => {
    assert.equal(withFrom, "---\npecot-tools: patch\n---\n\n`commander` を 14.0.3 から 15.0.0 に更新。\n");
    assert.equal(withoutFrom, "---\npecot-tools: patch\n---\n\n`foo` を 2.0.0 に更新。\n");
  });
});

test("2 件は件数の行の後に 1 件 1 行で並べる", async () => {
  await explains("plan の本文を作成する `renderPlan` のテストです。依存が 2 件の場合に、件数の行の後に、1 件ずつ 1 行で並ぶことを確認します。");
  const deps = givenStepSync("依存が 2 件ある", () => [
    { name: "commander", from: "14.0.3", version: "15.0.0" },
    { name: "foo", from: null, version: "2.0.0" },
  ]);
  const text = whenStepSync("renderPlan で plan の本文を作る", () => renderPlan("pecot-tools", deps));
  thenStepSync("結果を比べる", () => {
    assert.equal(
      text,
      "---\npecot-tools: patch\n---\n\n依存パッケージを 2 件更新。\n`commander` を 14.0.3 から 15.0.0 に更新。\n`foo` を 2.0.0 に更新。\n",
    );
  });
});

test("3 件以上は 2 件まで載せ「ほか N 件」で締め、形式の上限に収める", async () => {
  await explains("plan の本文を作成する `renderPlan` のテストです。依存が 3 件以上の場合に、2 件までを載せて「ほか N 件」で締め、長い名前でも 1 行 100 字以内・全体 200 字以内に収まることを確認します。");
  const deps = givenStepSync("長い名前の依存が 12 件ある", () =>
    Array.from({ length: 12 }, (_, i) => ({
      name: `@long-scope/package-with-a-very-long-name-${i}`,
      from: "10.100.1000",
      version: "11.200.2000",
    })),
  );
  const { short, lines } = whenStepSync("renderPlan で 5 件と 12 件の plan の本文を作る", () => {
    return {
      short: renderPlan(
        "pecot-visual",
        ["a", "b", "c", "d", "e"].map((name) => ({ name, from: "1.0.0", version: "1.1.0" })),
      ),
      lines: renderPlan("pecot-visual", deps).split("---\n\n")[1].trimEnd().split("\n"),
    };
  });
  thenStepSync("結果を比べる", () => {
    assert.equal(
      short,
      "---\npecot-visual: patch\n---\n\n依存パッケージを 5 件更新。\n`a` を 1.0.0 から 1.1.0 に更新。\n`b` を 1.0.0 から 1.1.0 に更新、ほか 3 件。\n",
    );
    assert.ok(lines.length <= 3, lines.join("\n"));
    assert.ok(lines.every((line) => [...line].length <= 100), lines.join("\n"));
    assert.ok([...lines.join("")].length <= 200, lines.join("\n"));
    assert.equal(lines[0], "依存パッケージを 12 件更新。");
    const shown = lines.slice(1).length;
    assert.match(lines.at(-1), new RegExp(`、ほか ${12 - shown} 件。$`));
  });
});

// 結合のテスト。一時の git リポに commit を並べ、main() を通す。
function git(cwd, ...args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "dependabot[bot]",
      GIT_AUTHOR_EMAIL: "49699333+dependabot[bot]@users.noreply.github.com",
      GIT_COMMITTER_NAME: "dependabot[bot]",
      GIT_COMMITTER_EMAIL: "49699333+dependabot[bot]@users.noreply.github.com",
    },
  });
}

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dependabot-plans-test-"));
  git(dir, "init", "-q", "-b", "main");
  git(dir, "config", "commit.gpgsign", "false");
  git(dir, "config", "user.name", "dependabot[bot]");
  git(dir, "config", "user.email", "49699333+dependabot[bot]@users.noreply.github.com");
  return dir;
}

function writeFiles(dir, files) {
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
}

function commit(dir, files, message, extraArgs = []) {
  writeFiles(dir, files);
  git(dir, "add", "-A");
  const messageFile = path.join(dir, ".git", "COMMIT_MSG_TEST");
  fs.writeFileSync(messageFile, message);
  git(dir, "commit", "-q", "--allow-empty", "--cleanup=verbatim", "-F", messageFile, ...extraArgs);
  return git(dir, "rev-parse", "HEAD").trim();
}

async function run(dir, argv = []) {
  const lines = [];
  const errors = [];
  const code = await main({
    argv,
    repoDir: dir,
    toolsRoot: TOOLS_ROOT,
    loadDistDeps: () => DIST_DEPS,
    stdout: (line) => lines.push(line),
    stderr: (line) => errors.push(line),
  });
  return { code, lines, errors };
}

const plansIn = (dir) => {
  const plansDir = path.join(dir, ".nx/version-plans");
  return fs.existsSync(plansDir) ? fs.readdirSync(plansDir).sort() : [];
};
const summaryOf = (lines) => Object.fromEntries(lines.filter((line) => /^作った|^作らなかった/.test(line)).map((line) => {
  const [label, count] = line.split(": ");
  return [label, Number.parseInt(count, 10)];
}));
const pkg = (deps) => `${JSON.stringify(deps, null, 2)}\n`;
const toolsPackage = (version) => pkg({ name: "tools", dependencies: { commander: version } });

// 実物のリポの root には、ruff 用の pyproject.toml と uv.lock がある。
const ROOT_UV = { "pyproject.toml": "[project]\nname = 'root'\n", "uv.lock": "version = 1\n" };

const stripPr = (subject) => subject.replace(/ \(#\d+\)\s*$/, "");
const runPr = (dir, pr, base = "HEAD~1", extra = []) => run(dir, ["--pr", String(pr), "--base", base, ...extra]);

// 実物を 1 件ずつ commit し、そのつど --pr <番号> --base HEAD~1 で通す。件名の (#N) は取り除く。
async function replayRealCommits(dir, extra = []) {
  commit(dir, { ...ROOT_UV, "plugins/pecot-workflow/cli/pyproject.toml": "[project]\nname = 'x'\n" }, "chore: init");
  const results = [];
  for (const real of realCommits) {
    writeFiles(dir, Object.fromEntries(real.files.map((file) => [file.path, file.before])));
    git(dir, "add", "-A");
    if (git(dir, "status", "--porcelain").trim() !== "") commit(dir, {}, `chore: setup ${real.sha}`);
    commit(dir, Object.fromEntries(real.files.map((file) => [file.path, file.after])), `${stripPr(real.subject)}\n\n${real.body}\n`);
    results.push(await runPr(dir, PRN(real), "HEAD~1", extra));
  }
  return results;
}

const sumSummary = (results) =>
  results.reduce((total, { lines }) => {
    for (const [key, count] of Object.entries(summaryOf(lines))) total[key] = (total[key] ?? 0) + count;
    return total;
  }, {});

test("実物の 11 件から作るのは #5・#6・#10・#16 の 4 件で、作った plan が 2 つの確認を通る", async () => {
  await explains("実物の dependabot の commit 11 件を順に通す `main` のテストです。plan を作成するのは #5・#6・#10・#16 の 4 件で、作成した plan の本文と集計の行が期待どおりであることを確認します。");
  const { dir } = givenStepSync("dependabot の実物の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir };
  });
  const results = await whenStep("実物の commit を順に通す", () => replayRealCommits(dir));
  thenStepSync("作った plan と集計を比べる", () => {
    for (const result of results) assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), [
      "10-dependabot-deps.md",
      "16-dependabot-deps.md",
      "5-dependabot-deps.md",
      "6-dependabot-deps.md",
    ]);
    const read = (name) => fs.readFileSync(path.join(dir, ".nx/version-plans", name), "utf8");
    assert.equal(read("5-dependabot-deps.md"), "---\npecot-tools: patch\n---\n\n`commander` を 14.0.3 から 15.0.0 に更新。\n");
    assert.equal(read("10-dependabot-deps.md"), "---\npecot-workflow: patch\n---\n\n`commander` を 14.0.3 から 15.0.0 に更新。\n");
    assert.equal(read("16-dependabot-deps.md"), "---\npecot-visual: patch\n---\n\n`commander` を 14.0.3 から 15.0.0 に更新。\n");
    assert.equal(
      read("6-dependabot-deps.md"),
      "---\npecot-workflow: patch\n---\n\n依存パッケージを 2 件更新。\n`typer` を 0.26.8 から 0.27.3 に更新。\n`pydantic` を 2.14.1 から 2.14.2 に更新。\n",
    );
    assert.deepEqual(sumSummary(results), {
      "作った plan ファイル": 4,
      "作らなかった dependabot の PR（開発用）": 7,
      "作らなかった dependabot の PR（どの package にも当たらない）": 0,
      "作らなかった plan ファイル（既にある）": 0,
    });
  });
});

test("--dry-run は .nx/version-plans に書かず、パスと中身を出す", async () => {
  await explains("`--dry-run` を指定した `main` のテストです。実物の dependabot の commit を順に通した場合に、`.nx/version-plans` に書き込まず、plan のパスと本文を出力することを確認します。");
  const { dir } = givenStepSync("dependabot の実物の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir };
  });
  const results = await whenStep("実物の commit を順に通す", () => replayRealCommits(dir, ["--dry-run"]));
  thenStepSync("出力と集計を比べる", () => {
    for (const result of results) assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), []);
    const printed = results.flatMap(({ lines }) => lines).join("\n");
    assert.match(printed, /5-dependabot-deps\.md\n---\npecot-tools: patch/);
    assert.match(printed, /`commander` を 14\.0\.3 から 15\.0\.0 に更新。\n/);
    assert.doesNotMatch(printed, /\(#\d+\)/);
    assert.equal(sumSummary(results)["作った plan ファイル"], 4);
  });
});

test("誤った引数の組み合わせは、使い方を出してコード 2 で終わる", async () => {
  await explains("`main` の引数の検証のテストです。誤った引数の組み合わせの場合は使い方を出力して終了コード 2 で終了することを確認します。");
  const { dir, argvs } = givenStepSync("依存を宣言した初期 commit を持つ一時のリポと、不正な引数の組み合わせがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    const argvs = [
      ["--unknown"],
      ["--base"],
      ["--base", "HEAD"],
      ["--pr", "3"],
      ["--pr", "x1", "--base", "HEAD"],
      ["--pr", "3", "--base", "HEAD", "--check"],
      ["--check", "--base", "HEAD", "--dry-run"],
      ["--check"],
      ["--base", "--dry-run", "--pr", "3"],
      ["--pr", "3", "--base", "HEAD", "--head"],
      ["--pr", "3", "--base", "HEAD", "--head", "--dry-run"],
      ["--check", "--base", "HEAD", "--pr", "3"],
    ];
    return { dir, argvs };
  });
  const invalid = await whenStep("不正な引数の組み合わせで実行する", async () => {
    const results = [];
    for (const argv of argvs) results.push({ argv, result: await run(dir, argv) });
    return results;
  });
  thenStepSync("どの組み合わせも使い方を出して 2 で終わる", () => {
    for (const { argv, result } of invalid) {
      assert.equal(result.code, 2, argv.join(" "));
      assert.match(result.errors.join("\n"), /使い方: dependabot-plans\.js/);
    }
  });
});

test("読めない本文は、項目が読めない旨を出してコード 1 で終わる", async () => {
  await explains("`main` の本文の検証のテストです。依存の項目を読み取れない本文の場合は、読めない旨を出力して終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("依存を宣言した初期 commit と、項目の読めない本文の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, {}, "build: bump foo\n\nupdated-dependencies:\n- dependency-name: foo\n...\n");
    return { dir };
  });
  const broken = await whenStep("PR を通す", () => runPr(dir, 3));
  thenStepSync("項目が読めない旨を出して 1 で終わる", () => {
    assert.equal(broken.code, 1);
    assert.match(broken.errors.join("\n"), /項目が読めません/);
  });
});

test("件名に (#N) が無い commit からも、--pr の番号で plan を作る", async () => {
  await explains("`--pr` を指定した `main` のテストです。件名に `(#N)` がない commit の場合でも、`--pr` の番号を使って plan を作成することを確認します。");
  const { dir } = givenStepSync("件名に PR 番号を持たない dependabot の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, `build: bump commander in /plugins/pecot-tools\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`);
    return { dir };
  });
  const result = await whenStep("PR の番号を指定して実行する", () => runPr(dir, 12));
  thenStepSync("作られた plan を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), ["12-dependabot-deps.md"]);
    assert.equal(
      fs.readFileSync(path.join(dir, ".nx/version-plans/12-dependabot-deps.md"), "utf8"),
      "---\npecot-tools: patch\n---\n\n`commander` を 1.0.0 から 2.0.0 に更新。\n",
    );
  });
});

test("2 つの group に届く PR は、group ごとに別のファイルにする", async () => {
  await explains("複数の group に届く PR を扱う `main` のテストです。2 つの group に影響する PR の場合に、group ごとに別のファイルとして plan を作成することを確認します。");
  const { dir } = givenStepSync("2 つの group に届く dependabot の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(
      dir,
      {
        "plugins/pecot-tools/package.json": toolsPackage("^1.0.0"),
        "libs/text-rules/package.json": toolsPackage("^1.0.0"),
      },
      "chore: init",
    );
    commit(
      dir,
      {
        "plugins/pecot-tools/package.json": toolsPackage("^2.0.0"),
        "libs/text-rules/package.json": toolsPackage("^2.0.0"),
      },
      `build: bump commander in / (#30)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`,
    );

    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 30));
  thenStepSync("作られた plan を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), ["30-dependabot-deps-pecot-tools.md", "30-dependabot-deps-text-rules.md"]);
  });
});

test("--base が HEAD なら、対象の commit が無く plan を作らない", async () => {
  await explains("`--base` を指定した `main` のテストです。`--base` が `HEAD` の場合は対象の commit がなく、plan を作成しないことを確認します。");
  const { dir } = givenStepSync("更新の commit を 1 つ持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, `build: bump commander in / (#31)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`);
    return { dir };
  });
  const atHead = await whenStep("base を HEAD にして PR を通す", () => runPr(dir, 31, "HEAD"));
  thenStepSync("0 で終わり、plan を作らない", () => {
    assert.equal(atHead.code, 0);
    assert.deepEqual(plansIn(dir), []);
  });
});

test("--base が HEAD~1 なら、更新の commit から plan を作る", async () => {
  await explains("`--base` を指定した `main` のテストです。`--base` が `HEAD~1` の場合は、更新の commit から plan を作成することを確認します。");
  const { dir } = givenStepSync("更新の commit を 1 つ持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, `build: bump commander in / (#31)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`);
    return { dir };
  });
  const atPrevious = await whenStep("base を HEAD~1 にして PR を通す", () => runPr(dir, 31, "HEAD~1"));
  thenStepSync("0 で終わり、plan を 1 つ作る", () => {
    assert.equal(atPrevious.code, 0);
    assert.deepEqual(plansIn(dir), ["31-dependabot-deps.md"]);
  });
});

test("同じ名前の plan が既にあるときは上書きしない", async () => {
  await explains("既存の plan がある場合の `main` のテストです。同じ名前の plan がすでに存在する場合に、上書きせず、集計の「既にある」に数えることを確認します。");
  const { dir } = givenStepSync("同じ名前の plan が既にある一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(
      dir,
      {
        "plugins/pecot-tools/package.json": toolsPackage("^2.0.0"),
        ".nx/version-plans/50-dependabot-deps.md": "---\npecot-tools: minor\n---\n\n人が書いた本文。\n",
      },
      `build: bump commander in /plugins/pecot-tools (#50)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`,
    );
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 50));
  thenStepSync("既存の plan と集計を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.match(fs.readFileSync(path.join(dir, ".nx/version-plans/50-dependabot-deps.md"), "utf8"), /人が書いた本文/);
    assert.equal(summaryOf(result.lines)["作らなかった plan ファイル（既にある）"], 1);
  });
});

test("#113 の後の squash（#120・#151 の実物）から、root に uv.lock があっても group ごとの plan を作る", async () => {
  await explains("merge queue の squash の commit（#120・#151 の実物）を扱う `main` のテストです。ルートに `uv.lock` がある場合でも、group ごとの plan を作成することを確認します。");
  const { dir } = givenStepSync("root に uv.lock を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    return { dir };
  });
  const results = await whenStep("squash の commit を順に作り、PR を通す", async () => {
    const outcomes = [];
    for (const real of squashCommits) {
      commit(dir, { ...ROOT_UV, ...Object.fromEntries(real.files.map((file) => [file.path, file.before])) }, `chore: setup ${real.pr}`);
      commit(dir, Object.fromEntries(real.files.map((file) => [file.path, file.after])), `${stripPr(real.subject)}\n\n${real.body}\n`);
      outcomes.push(await runPr(dir, real.pr));
    }
    return outcomes;
  });
  thenStepSync("どの PR も 0 で終わり、group ごとの plan を作る", () => {
    for (const result of results) assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), [
      "120-dependabot-deps.md",
      "151-dependabot-deps-pecot-tools.md",
      "151-dependabot-deps-pecot-visual.md",
      "151-dependabot-deps-pecot-workflow.md",
      "151-dependabot-deps-text-rules.md",
    ]);
    assert.match(fs.readFileSync(path.join(dir, ".nx/version-plans/120-dependabot-deps.md"), "utf8"), /^pecot-visual: patch$/m);
  });
});

const actionsBody = [
  "Bumps [actions/checkout](https://github.com/actions/checkout) from 4.0.0 to 5.0.0.",
  "",
  "---",
  "updated-dependencies:",
  "- dependency-name: actions/checkout",
  "  dependency-version: 5.0.0",
  "  dependency-type: direct:production",
  "  update-type: version-update:semver-major",
  "...",
].join("\n");

test("github-actions の PR は plan を作らず、「どの package にも当たらない」に数える", async () => {
  await explains("github-actions の PR を扱う `main` のテストです。plan を作成せず、集計の「どの package にも当たらない」に数えることを確認します。");
  const { dir } = givenStepSync("github-actions の PR の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, { ".github/workflows/ci.yml": "name: x\n" }, `build(repo): bump actions/checkout from 4.0.0 to 5.0.0 in / (#60)\n\n${actionsBody}\n`);
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 60));
  thenStepSync("作られた plan と集計を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), []);
    const summary = summaryOf(result.lines);
    assert.equal(summary["作った plan ファイル"], 0);
    assert.equal(summary["作らなかった dependabot の PR（どの package にも当たらない）"], 1);
  });
});

const indirectBody = dependabotBody("c", "3.0.0", "indirect", "2.0.0");

test("lock が無い indirect は、sha を添えてコード 1 で終わる", async () => {
  await explains("間接依存の PR を扱う `main` のテストです。lock が存在しない場合に、commit の sha を添えた例外が発生し、終了コード 1 で終了することを確認します。");
  const { dir, sha } = givenStepSync("lock を持たず間接依存を更新した commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    const sha = commit(dir, {}, `build(repo): bump c in / (#61)\n\n${indirectBody}\n`);
    return { dir, sha };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 61));
  thenStepSync("lock が無い旨を sha つきで出して 1 で終わる", () => {
    assert.equal(result.code, 1);
    assert.match(result.errors.join("\n"), new RegExp(`${sha.slice(0, 7)}: pnpm-lock\\.yaml がありません`));
  });
});

test("parse できない lock の indirect は、原因を出してコード 1 で終わる", async () => {
  await explains("間接依存の PR を扱う `main` のテストです。lock の形式が不正で parse できない場合に、原因を出力して終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("parse できない lock と、間接依存を更新した commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, { "pnpm-lock.yaml": "importers: [\n" }, `build(repo): bump c in / (#61)\n\n${indirectBody}\n`);
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 61));
  thenStepSync("parse できない旨を出して 1 で終わる", () => {
    assert.equal(result.code, 1);
    assert.match(result.errors.join("\n"), /pnpm-lock\.yaml を parse できません/);
  });
});

test("importers が無い lock の indirect は、原因を出してコード 1 で終わる", async () => {
  await explains("間接依存の PR を扱う `main` のテストです。lock に `importers` がない場合に、原因を出力して終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("importers の無い lock と、間接依存を更新した commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(dir, { "pnpm-lock.yaml": "lockfileVersion: '9.0'\n" }, `build(repo): bump c in / (#61)\n\n${indirectBody}\n`);
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 61));
  thenStepSync("importers が無い旨を出して 1 で終わる", () => {
    assert.equal(result.code, 1);
    assert.match(result.errors.join("\n"), /importers がありません/);
  });
});

test("例外のときは、書いた plan を残さない", async () => {
  await explains("例外が発生した場合の `main` のテストです。複数の PR の途中で例外が発生した場合に、すでに書き込んだ plan を残さないことを確認します。");
  const { dir } = givenStepSync("途中で例外になる commit の列を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(
      dir,
      { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") },
      `build: bump commander in /plugins/pecot-tools (#62)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`,
    );
    commit(dir, {}, `build(repo): bump c in / (#63)\n\n${indirectBody}\n`);
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 62, "HEAD~2"));
  thenStepSync("終了コードと plan が無いことを比べる", () => {
    assert.equal(result.code, 1);
    assert.deepEqual(plansIn(dir), []);
  });
});

test("検証を通らない plan は消して、コード 1 で終わる", async () => {
  await explains("plan の検証のテストです。検証を通らない plan は削除し、終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("plan の 1 行の上限を 10 字にした環境と、更新の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(
      dir,
      { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") },
      `build: bump commander in /plugins/pecot-tools (#64)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`,
    );
    process.env.PECOT_PLAN_MAX_LINE_CHARS = "10";
    onTestFinished(() => delete process.env.PECOT_PLAN_MAX_LINE_CHARS);

    return { dir };
  });
  const result = await whenStep("検証で止まる plan を PR に通す", () => runPr(dir, 64));
  thenStepSync("plan を消した旨を出して 1 で終わり、plan を残さない", () => {
    assert.equal(result.code, 1);
    assert.deepEqual(plansIn(dir), []);
    assert.match(result.errors.join("\n"), /書いた plan は消しました/);
  });
});

test("--dry-run で検証を通らない plan は、.pecot/tmp に残した旨を出す", async () => {
  await explains("`--dry-run` の plan の検証のテストです。検証を通らない plan は `.pecot/tmp/dependabot-plans` に残した旨を出力し、終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("plan の 1 行の上限を 10 字にした環境と、更新の commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    commit(
      dir,
      { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") },
      `build: bump commander in /plugins/pecot-tools (#64)\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`,
    );
    process.env.PECOT_PLAN_MAX_LINE_CHARS = "10";
    onTestFinished(() => delete process.env.PECOT_PLAN_MAX_LINE_CHARS);

    return { dir };
  });
  const dry = await whenStep("検証で止まる plan を --dry-run で PR に通す", () => runPr(dir, 64, "HEAD~1", ["--dry-run"]));
  thenStepSync("残した旨を出して 1 で終わり、plan のファイルを残す", () => {
    assert.equal(dry.code, 1);
    assert.match(dry.errors.join("\n"), /\.pecot\/tmp\/dependabot-plans に残しました/);
    assert.ok(fs.existsSync(path.join(dir, ".pecot/tmp/dependabot-plans/64-dependabot-deps.md")));
  });
});

test("同じ PR の同じ group に届く 2 commit は、1 つの plan に集約する", async () => {
  await explains("同じ PR の同じ group に届く複数の commit を扱う `main` のテストです。3 件の commit の場合に、重複を除いて 1 つの plan に集約し、更新の行が順に並ぶことを確認します。");
  const { dir } = givenStepSync("同じ PR の同じ group に届く 2 つの commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
    const message = (version, from) => `build: bump commander in /plugins/pecot-tools\n\n${dependabotBody("commander", version, "direct:production", from)}\n`;
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, message("2.0.0", "1.0.0"));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, message("2.0.0", "1.0.0"));
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^3.0.0") }, message("3.0.0", "2.0.0"));
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 71, "HEAD~3"));
  thenStepSync("集約した plan を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), ["71-dependabot-deps.md"]);
    assert.match(
      fs.readFileSync(path.join(dir, ".nx/version-plans/71-dependabot-deps.md"), "utf8"),
      /`commander` を 1\.0\.0 から 2\.0\.0 に更新。\n`commander` を 2\.0\.0 から 3\.0\.0 に更新。/,
    );
    assert.equal(summaryOf(result.lines)["作らなかった plan ファイル（既にある）"], 0);
  });
});

test("同じ PR で別の group に届く 2 commit は、group ごとの名前で 1 つずつ作る", async () => {
  await explains("同じ PR で別の group に届く複数の commit を扱う `main` のテストです。2 件の commit の場合に、group ごとの名前で plan を 1 つずつ作成することを確認します。");
  const { dir } = givenStepSync("同じ PR で別の group に届く 2 つの commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(
      dir,
      {
        "plugins/pecot-tools/package.json": toolsPackage("^1.0.0"),
        "libs/text-rules/package.json": toolsPackage("^1.0.0"),
      },
      "chore: init",
    );
    const message = (directory) => `build: bump commander in ${directory}\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`;
    commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, message("/plugins/pecot-tools"));
    commit(dir, { "libs/text-rules/package.json": toolsPackage("^2.0.0") }, message("/libs/text-rules"));
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 72, "HEAD~2"));
  thenStepSync("作られた plan を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), ["72-dependabot-deps-pecot-tools.md", "72-dependabot-deps-text-rules.md"]);
  });
});

// --check は、PR が足した plan が、dependabot の commit の届く group を覆うかを見る。
async function checkRepo(plan) {
  const dir = makeRepo();
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^1.0.0") }, "chore: init");
  commit(dir, { "plugins/pecot-tools/package.json": toolsPackage("^2.0.0") }, `build: bump commander in /plugins/pecot-tools\n\n${dependabotBody("commander", "2.0.0", "direct:production", "1.0.0")}\n`);
  if (plan !== undefined) commit(dir, { ".nx/version-plans/9-dependabot-deps.md": plan }, "chore: plan");
  return dir;
}

test("--check: plan が足されていれば 0", async () => {
  await explains("`--check` のテストです。dependabot の commit が届く group を覆う plan が追加されている場合に、何も出力せず、終了コード 0 で終了することを確認します。");
  const { dir } = await givenStep("plan を足した commit を持つ一時のリポがある", async () => {
    const dir = await checkRepo("---\npecot-tools: patch\n---\n\n依存を更新した。\n");
    return { dir };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~2"]));
  thenStepSync("終了コードと出力を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(result.errors, []);
    assert.deepEqual(result.lines, []);
    assert.deepEqual(plansIn(dir), ["9-dependabot-deps.md"]);
  });
});

test("--check: plan が欠けていれば 1 で、sha と group 名を stderr に出す。plan は書かない", async () => {
  await explains("`--check` のテストです。plan が不足している場合に、commit の sha と group 名を標準エラーに出力して終了コード 1 で終了し、plan を書き込まないことを確認します。");
  const { dir, sha } = await givenStep("plan が欠けた一時のリポがある", async () => {
    const dir = await checkRepo();
    const sha = git(dir, "rev-parse", "--short=7", "HEAD").trim();
    return { dir, sha };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~1"]));
  thenStepSync("sha と group 名を出して 1 で終わり、plan を書かない", () => {
    assert.equal(result.code, 1);
    assert.equal(result.errors.join("\n"), `${sha}: pecot-tools の version plan がありません`);
    assert.deepEqual(plansIn(dir), []);
  });
});

test("--check: 別の group の plan しか無い範囲は、1 で終わる", async () => {
  await explains("`--check` のテストです。範囲に別の group の plan しかない場合は、対象の group の plan が欠けているとして終了コード 1 で終了することを確認します。");
  const { other } = await givenStep("別の group の plan だけを持つ一時のリポがある", async () => {
    const other = await checkRepo("---\ntext-rules: patch\n---\n\n依存を更新した。\n");
    return { other };
  });
  const otherResult = await whenStep("--check を実行する", () => run(other, ["--check", "--base", "HEAD~2"]));
  thenStepSync("1 で終わる", () => {
    assert.equal(otherResult.code, 1);
  });
});

test("--check: plan の要らない PR（開発用だけ・github-actions・dependabot の commit なし）は 0", async () => {
  await explains("`--check` のテストです。plan が不要な PR（開発用の依存だけ・github-actions・dependabot の commit がない場合）は、終了コード 0 で終了することを確認します。");
  const { dir } = givenStepSync("plan の要らない PR だけを持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "plugins/pecot-tools/package.json": pkg({ name: "tools", devDependencies: { vitest: "^1.0.0" } }) }, "chore: init");
    commit(
      dir,
      { "plugins/pecot-tools/package.json": pkg({ name: "tools", devDependencies: { vitest: "^2.0.0" } }) },
      `build: bump vitest in /plugins/pecot-tools\n\n${dependabotBody("vitest", "2.0.0", "direct:development", "1.0.0")}\n`,
    );
    commit(dir, { ".github/workflows/ci.yml": "name: x\n" }, `build(repo): bump actions/checkout from 4.0.0 to 5.0.0 in /\n\n${actionsBody}\n`);
    commit(dir, {}, "docs: note\n\nupdated-dependencies: の語に触れるだけです。\n");
    return { dir };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~3"]));
  thenStepSync("終了コードと出力を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(result.errors, []);
  });
});

test("updated-dependencies を文中で触れるだけの commit は、対象に選ばない", async () => {
  await explains("dependabot の commit の抽出のテストです。本文で `updated-dependencies` の語に触れるだけの commit は、対象に選ばず、終了コード 0 で終了することを確認します。");
  const { dir } = givenStepSync("updated-dependencies を文中で触れるだけの commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, {}, "chore: init");
    commit(dir, {}, "docs: note (#80)\n\nこの本文は updated-dependencies: の語に触れるだけです。\n");
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 80));
  thenStepSync("終了コードを比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
  });
});

test("--check: --head より先にしか plan が無ければ 1", async () => {
  await explains("`--check` と `--head` のテストです。`--head` で指定した範囲だけを対象とし、HEAD が先に進んで plan が追加されていても、指定した範囲に plan がなければ終了コード 1 になることを確認します。");
  const { dir } = await givenStep("plan が HEAD にだけある一時のリポがある", async () => {
    const dir = await checkRepo("---\npecot-tools: patch\n---\n\n依存を更新した。\n");
    return { dir };
  });
  const narrow = await whenStep("--head を HEAD~1 にして --check を実行する", () => run(dir, ["--check", "--base", "HEAD~2", "--head", "HEAD~1"]));
  thenStepSync("HEAD~1 までは plan が無いので 1 で終わる", () => {
    assert.equal(narrow.code, 1);
  });
});

test("--check: --head の範囲に plan があれば 0", async () => {
  await explains("`--check` と `--head` のテストです。`--head` で指定した範囲に plan がある場合は、終了コード 0 で終了することを確認します。");
  const { dir } = await givenStep("plan が HEAD にだけある一時のリポがある", async () => {
    const dir = await checkRepo("---\npecot-tools: patch\n---\n\n依存を更新した。\n");
    return { dir };
  });
  const wide = await whenStep("--head を HEAD にして --check を実行する", () => run(dir, ["--check", "--base", "HEAD~2", "--head", "HEAD"]));
  thenStepSync("HEAD までは plan があるので 0 で終わる", () => {
    assert.equal(wide.code, 0, wide.errors.join("\n"));
  });
});

test("--check: CRLF の frontmatter と、引用符付きのキーを読む。bump の種類は問わない", async () => {
  await explains("`--check` の plan の解析のテストです。改行が CRLF の frontmatter と、引用符付きのキーを読み取り、bump の種類にかかわらず終了コード 0 で終了することを確認します。");
  const { dir } = await givenStep("CRLF の frontmatter と引用符付きのキーを持つ plan を持つ一時のリポがある", async () => {
    const dir = await checkRepo('---\r\n"pecot-tools": minor\r\n---\r\n\r\n依存を更新した。\r\n');
    return { dir };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~2"]));
  thenStepSync("終了コードを比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
  });
});

// merge queue の squash は、依存の更新と plan が 1 commit に入り、本文に dependabot の本文が連なる。
async function squashCheckRepo(withPlan) {
  const dir = makeRepo();
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  const real = squashOf(120);
  commit(dir, { ...ROOT_UV, ...Object.fromEntries(real.files.map((file) => [file.path, file.before])) }, "chore: setup");
  const extra = withPlan ? { ".nx/version-plans/120-dependabot-deps.md": "---\npecot-visual: patch\n---\n\n依存を更新した。\n" } : {};
  commit(dir, { ...extra, ...Object.fromEntries(real.files.map((file) => [file.path, file.after])) }, `${stripPr(real.subject)}\n\n${real.body}\n`);
  return dir;
}

test("--check: merge queue の squash に plan が入っていれば 0", async () => {
  await explains("`--check` のテストです。依存の更新と plan が 1 つの commit に入る merge queue の squash の場合に、plan が含まれていれば終了コード 0 で終了することを確認します。");
  const { dir } = await givenStep("plan を含む merge queue の squash の一時のリポがある", async () => {
    const dir = await squashCheckRepo(true);
    return { dir };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~1"]));
  thenStepSync("終了コードを比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
  });
});

test("--check: merge queue の squash に plan が無ければ 1", async () => {
  await explains("`--check` のテストです。依存の更新だけが入る merge queue の squash の場合に、pecot-visual の plan が不足している旨を出力して終了コード 1 で終了することを確認します。");
  const { dir } = await givenStep("plan を含まない merge queue の squash の一時のリポがある", async () => {
    const dir = await squashCheckRepo(false);
    return { dir };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~1"]));
  thenStepSync("終了コードと例外の文言を比べる", () => {
    assert.equal(result.code, 1);
    assert.match(result.errors.join("\n"), /pecot-visual の version plan がありません/);
  });
});

// pecot-actions は依存を actions/<処理>/dist に同梱して commit する。
const actionsPackage = (core, rollup) =>
  pkg({ name: "@pecot/actions", dependencies: { "@actions/core": core }, devDependencies: { rollup } });

test("actions の dependencies を上げた commit から、pecot-actions の plan を作る", async () => {
  await explains("pecot-actions の依存を扱う `main` のテストです。`libs/actions/package.json` の `dependencies` を更新した commit で、`pecot-actions: patch` の plan を作成することを確認します。");
  const { dir } = givenStepSync("actions の dependencies を上げた commit を持つ一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "libs/actions/package.json": actionsPackage("^3.0.1", "^4.68.8") }, "chore: init");
    commit(
      dir,
      { "libs/actions/package.json": actionsPackage("^3.1.0", "^4.68.8") },
      `build(repo): bump @actions/core in / (#70)\n\n${dependabotBody("@actions/core", "3.1.0", "direct:production", "3.0.1")}\n`,
    );
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 70));
  thenStepSync("作られた plan を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.equal(
      fs.readFileSync(path.join(dir, ".nx/version-plans/70-dependabot-deps.md"), "utf8"),
      "---\npecot-actions: patch\n---\n\n`@actions/core` を 3.0.1 から 3.1.0 に更新。\n",
    );
  });
});

const rollupBumpRepo = (pr) => {
  const dir = makeRepo();
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  commit(dir, { "libs/actions/package.json": actionsPackage("^3.0.1", "^4.68.8"), "actions/x/dist/index.js": "a\n" }, "chore: init");
  commit(
    dir,
    { "libs/actions/package.json": actionsPackage("^3.0.1", "^4.69.0") },
    `build(repo): bump rollup in / (#${pr})\n\n${dependabotBody("rollup", "4.69.0", "direct:development", "4.68.8")}\n`,
  );
  return dir;
};

test("actions の devDependencies の更新は、dist が変わらなければ plan を作らない", async () => {
  await explains("dist を作り直さない PR を扱う `main` のテストです。`libs/actions/package.json` の `devDependencies` の更新で作業ツリーの dist が変わらない場合は、plan を作成しないことを確認します。");
  const { unchanged } = givenStepSync("dist の変わらないリポがある", () => {
    const unchanged = rollupBumpRepo(71);
    return { unchanged };
  });
  const devOnly = await whenStep("PR を通す", () => runPr(unchanged, 71));
  thenStepSync("plan を作らず、開発用として数える", () => {
    assert.equal(devOnly.code, 0, devOnly.errors.join("\n"));
    assert.deepEqual(plansIn(unchanged), []);
    assert.equal(summaryOf(devOnly.lines)["作らなかった dependabot の PR（開発用）"], 1);
  });
});

test("actions の devDependencies の更新は、dist が変わったら pecot-actions の plan を作る", async () => {
  await explains("dist を作り直した PR を扱う `main` のテストです。`devDependencies` の更新で作業ツリーの dist が変わった場合は、pecot-actions の plan を作成することを確認します。");
  const { rebuilt } = givenStepSync("dist の変わったリポがある", () => {
    const rebuilt = rollupBumpRepo(71);
    writeFiles(rebuilt, { "actions/x/dist/index.js": "b\n" });
    return { rebuilt };
  });
  const result = await whenStep("PR を通す", () => runPr(rebuilt, 71));
  thenStepSync("pecot-actions の plan を作り、開発用として数えない", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.equal(
      fs.readFileSync(path.join(rebuilt, ".nx/version-plans/71-dependabot-deps.md"), "utf8"),
      "---\npecot-actions: patch\n---\n\n`rollup` を 4.68.8 から 4.69.0 に更新。\n",
    );
    assert.equal(summaryOf(result.lines)["作らなかった dependabot の PR（開発用）"], 0);
  });
});

test("--check: 範囲で actions の dist が変わったのに pecot-actions の plan が無ければ 1", async () => {
  await explains("`--check` と dist のテストです。範囲の commit で `actions/*/dist` が変わったのに pecot-actions の plan がない場合は、不足を出力して終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("dist の変わった、plan の無い範囲を持つ一時のリポがある", () => {
    const dir = rollupBumpRepo(72);
    commit(dir, { "actions/x/dist/index.js": "b\n" }, "chore(repo): dist を作り直す");
    return { dir };
  });
  const missing = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~2"]));
  thenStepSync("不足を出力して 1 で終わる", () => {
    assert.equal(missing.code, 1);
    assert.match(missing.errors.join("\n"), /pecot-actions の version plan がありません（actions\/\*\/dist が変わっています）$/m);
  });
});

test("--check: 範囲で actions の dist が変わっても pecot-actions の plan があれば 0", async () => {
  await explains("`--check` と dist のテストです。範囲の commit で `actions/*/dist` が変わっても pecot-actions の plan がある場合は、終了コード 0 で終了することを確認します。");
  const { dir } = givenStepSync("dist が変わり plan を足した範囲を持つ一時のリポがある", () => {
    const dir = rollupBumpRepo(72);
    commit(dir, { "actions/x/dist/index.js": "b\n" }, "chore(repo): dist を作り直す");
    commit(dir, { ".nx/version-plans/72-dependabot-deps.md": "---\npecot-actions: patch\n---\n\n`rollup` を更新。\n" }, "chore(repo): plan");
    return { dir };
  });
  const covered = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~3"]));
  thenStepSync("0 で終わる", () => {
    assert.equal(covered.code, 0, covered.errors.join("\n"));
  });
});

test("dist が変わり actions に届く依存が無いときは、範囲の更新をすべて pecot-actions の plan に載せる", async () => {
  await explains("dist を作り直した PR を扱う `main` のテストです。actions に届く依存がない更新で dist が変わった場合に、範囲の更新を載せた pecot-actions の plan を作成し、作らなかった PR に数えないことを確認します。");
  const { dir } = givenStepSync("dist が変わり actions に届く依存が無い一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "package.json": pkg({ name: "root", devDependencies: { rollup: "^4.68.8" } }), "actions/x/dist/index.js": "a\n" }, "chore: init");
    commit(
      dir,
      { "package.json": pkg({ name: "root", devDependencies: { rollup: "^4.69.0" } }) },
      `build(repo): bump rollup in / (#73)\n\n${dependabotBody("rollup", "4.69.0", "direct:development", "4.68.8")}\n`,
    );
    writeFiles(dir, { "actions/x/dist/index.js": "b\n" });
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 73));
  thenStepSync("作られた plan と集計を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.equal(
      fs.readFileSync(path.join(dir, ".nx/version-plans/73-dependabot-deps.md"), "utf8"),
      "---\npecot-actions: patch\n---\n\n`rollup` を 4.68.8 から 4.69.0 に更新。\n",
    );
    const summary = summaryOf(result.lines);
    assert.equal(summary["作らなかった dependabot の PR（開発用）"], 0);
    assert.equal(summary["作らなかった dependabot の PR（どの package にも当たらない）"], 0);
  });
});

// PR 957 の dependabot の commit。github-actions の更新は、写しだけを上げる。
const PINS_SUBJECT = "build(repo): bump the github-actions-minor-patch group with 2 updates (#957)";
const PINS_BODY = [
  "Bumps the github-actions-minor-patch group with 2 updates: [actions/create-github-app-token](https://github.com/actions/create-github-app-token) and [anthropics/claude-code-action](https://github.com/anthropics/claude-code-action).",
  "",
  "",
  "Updates `actions/create-github-app-token` from 3.3.0 to 3.4.0",
  "- [Release notes](https://github.com/actions/create-github-app-token/releases)",
  "",
  "Updates `anthropics/claude-code-action` from 1.0.278 to 1.0.290",
  "- [Release notes](https://github.com/anthropics/claude-code-action/releases)",
  "",
  "---",
  "updated-dependencies:",
  "- dependency-name: actions/create-github-app-token",
  "  dependency-version: 3.4.0",
  "  dependency-type: direct:production",
  "  update-type: version-update:semver-minor",
  "  dependency-group: github-actions-minor-patch",
  "- dependency-name: anthropics/claude-code-action",
  "  dependency-version: 1.0.290",
  "  dependency-type: direct:production",
  "  update-type: version-update:semver-patch",
  "  dependency-group: github-actions-minor-patch",
  "...",
].join("\n");
const PINS_PLAN_BODY = [
  "依存パッケージを 2 件更新。",
  "`actions/create-github-app-token` を 3.3.0 から 3.4.0 に更新。",
  "`anthropics/claude-code-action` を 1.0.278 から 1.0.290 に更新。",
].join("\n");
const TEMPLATE_FILES = (version) => ({
  "actions/workflows/pecot-review.yml": `uses: anthropics/claude-code-action@${version}\n`,
  "plugins/pecot-workflow/cli/workflows/pecot-review.yml": `uses: anthropics/claude-code-action@${version}\n`,
});

function pinsRepo() {
  const dir = makeRepo();
  onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
  commit(dir, { ".github/workflows/pecot-review.yml": "uses: anthropics/claude-code-action@v1.0.278\n", ...TEMPLATE_FILES("v1.0.278") }, "chore: init");
  commit(dir, { ".github/workflows/pecot-review.yml": "uses: anthropics/claude-code-action@v1.0.290\n" }, `${stripPr(PINS_SUBJECT)}\n\n${PINS_BODY}\n`);
  return dir;
}

test("github-actions の PR でワークフローに版を書き写したら、pecot-actions と pecot-workflow の plan を作る", async () => {
  await explains("dependabot-commit.yml が写しの action の版をワークフローへ書き写した PR を扱う `main` のテストです。github-actions の更新で、作業ツリーの `actions/workflows` とプラグインの pecot-actions のワークフローの写しが変わったとします。その場合は、pecot-actions と pecot-workflow の plan を、範囲の更新を載せて作成することを確認します。");
  const { dir } = givenStepSync("ワークフローの版を書き写した github-actions の commit を持つ一時のリポがある", () => {
    const dir = pinsRepo();
    writeFiles(dir, TEMPLATE_FILES("v1.0.290"));
    return { dir };
  });
  const result = await whenStep("PR を通す", () => runPr(dir, 957));
  thenStepSync("作られた plan と集計を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(plansIn(dir), ["957-dependabot-deps-pecot-actions.md", "957-dependabot-deps-pecot-workflow.md"]);
    for (const group of ["pecot-actions", "pecot-workflow"]) {
      assert.equal(
        fs.readFileSync(path.join(dir, `.nx/version-plans/957-dependabot-deps-${group}.md`), "utf8"),
        `---\n${group}: patch\n---\n\n${PINS_PLAN_BODY}\n`,
      );
    }
    assert.equal(summaryOf(result.lines)["作らなかった dependabot の PR（どの package にも当たらない）"], 0);
  });
});

test("--check: ワークフローが変わった github-actions の範囲で、plan が無ければ 1", async () => {
  await explains("`--check` とワークフローのテストです。dependabot の github-actions の更新の範囲で、`actions/workflows` とプラグインの pecot-actions のワークフローの写しが変わったとします。pecot-actions と pecot-workflow の plan がない場合は、変わったパスを添えて終了コード 1 で終了することを確認します。");
  const { dir } = givenStepSync("ワークフローの版を書き写した範囲を持つ一時のリポがある", () => {
    const dir = pinsRepo();
    commit(dir, TEMPLATE_FILES("v1.0.290"), "chore(repo): ワークフローの版を書き写す");
    return { dir };
  });
  const missing = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~2"]));
  thenStepSync("変わったパスを添えて 1 で終わる", () => {
    assert.equal(missing.code, 1);
    const errors = missing.errors.join("\n");
    assert.match(errors, /pecot-actions の version plan がありません（actions\/workflows が変わっています）/);
    assert.match(errors, /pecot-workflow の version plan がありません（plugins\/pecot-workflow\/cli\/workflows が変わっています）/);
  });
});

test("--check: ワークフローが変わった github-actions の範囲でも、plan があれば 0", async () => {
  await explains("`--check` とワークフローのテストです。ワークフローの写しが変わった範囲でも、pecot-actions と pecot-workflow の plan がある場合は、終了コード 0 で終了することを確認します。");
  const { dir } = givenStepSync("ワークフローの版を書き写し、plan を足した範囲を持つ一時のリポがある", () => {
    const dir = pinsRepo();
    commit(dir, TEMPLATE_FILES("v1.0.290"), "chore(repo): ワークフローの版を書き写す");
    commit(
      dir,
      Object.fromEntries(["pecot-actions", "pecot-workflow"].map((group) => [`.nx/version-plans/957-dependabot-deps-${group}.md`, `---\n${group}: patch\n---\n\n${PINS_PLAN_BODY}\n`])),
      "chore(repo): plan",
    );
    return { dir };
  });
  const covered = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~3"]));
  thenStepSync("0 で終わる", () => {
    assert.equal(covered.code, 0, covered.errors.join("\n"));
  });
});

test("--check: dependabot の commit が無い範囲では、dist が変わっていても plan を求めない", async () => {
  await explains("`--check` と dist のテストです。範囲に dependabot の commit がない場合は、`actions/*/dist` が変わっていても plan を求めず、終了コード 0 で終了することを確認します。");
  const { dir } = givenStepSync("dependabot の commit を持たず dist が変わった一時のリポがある", () => {
    const dir = makeRepo();
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    commit(dir, { "actions/x/dist/index.js": "a\n" }, "chore: init");
    commit(dir, { "actions/x/dist/index.js": "b\n" }, "fix(actions): dist を作り直す");
    return { dir };
  });
  const result = await whenStep("--check を実行する", () => run(dir, ["--check", "--base", "HEAD~1"]));
  thenStepSync("終了コードと出力を比べる", () => {
    assert.equal(result.code, 0, result.errors.join("\n"));
    assert.deepEqual(result.errors, []);
  });
});
