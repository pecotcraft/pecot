/**
@module-tag component
*/
import { expect, it } from "vitest";

import { explains } from "../../living-docs/src/vitest/explains.js";
import { testFeature } from "../../living-docs/src/vitest/test-feature.js";
import { givenStepSync, thenStepSync, whenStepSync } from "../../living-docs/src/vitest/step.js";
import { splitLanes } from "../src/ci-lanes.mjs";

testFeature("CI-ALL-TEST");

const NORMAL = "p:test-lib";
const LOCAL = "p:test-lib (追加)";
const GITHUB = "p:test-features-github (追加)";
const AWS = "p:test-features-aws (追加)";

const lanes = [{ lane: NORMAL, name: NORMAL }];
const added = [LOCAL, GITHUB, AWS].map((name) => ({ lane: name.split(" ")[0], name, added: "", count: 1 }));
const names = (entries) => entries.map(({ name }) => name);

it.for([
  { name: "同じリポの PR", run: { isQueue: false, isFork: false, isPrRunFound: false }, expected: { test_: [NORMAL, LOCAL], system_: [GITHUB], aws_: [] } },
  { name: "fork の PR", run: { isQueue: false, isFork: true, isPrRunFound: false }, expected: { test_: [NORMAL, LOCAL], system_: [], aws_: [] } },
  { name: "PR の CI を特定できたマージキュー", run: { isQueue: true, isFork: false, isPrRunFound: true }, expected: { test_: [NORMAL], system_: [], aws_: [AWS] } },
  { name: "PR の CI を特定できないマージキュー", run: { isQueue: true, isFork: false, isPrRunFound: false }, expected: { test_: [NORMAL, LOCAL], system_: [GITHUB], aws_: [AWS] } },
])("$name では、追加したシステム統合テストを、実行できる job だけに振り分ける", async ({ name, run, expected }) => {
  await explains(`テストスイートを CI の job に振り分ける処理のテストです。実行が${name}の場合に、GitHub と AWS に接続するテストの job と、全体の一覧が期待どおりになることを確認します。`);
  const input = givenStepSync("接続先の異なる 3 つのテストを追加した変更がある", () => ({ lanes, added }));
  const groups = whenStepSync("job に振り分ける", () => splitLanes({ ...input, ...run }));
  thenStepSync("実行できる job だけに振り分け、全体の一覧にも同じテストを含める", () => {
    expect({ test_: names(groups.test_), system_: names(groups.system_), aws_: names(groups.aws_) }).toEqual(expected);
    expect(names(groups[""])).toEqual(Object.values(expected).flat());
  });
});

it("通常のテストスイートにはシステム統合テスト以外の範囲を、追加したテストにはシステム統合テストだけの範囲を設定する", async () => {
  await explains("テストスイートを CI の job に振り分ける処理のテストです。1 つの job の一覧に両方の要素がある場合に、要素ごとに実行するテストレベルの範囲が設定されることを確認します。");
  const input = givenStepSync("鍵の要らないテストを追加した変更がある", () => ({ lanes, added: added.slice(0, 1) }));
  const { test_: tests } = whenStepSync("PR の実行として、job に振り分ける", () => splitLanes({ ...input, isQueue: false, isFork: false, isPrRunFound: false }));
  thenStepSync("要素ごとに範囲が設定される", () => {
    expect(tests.map(({ name, levels }) => [name, levels])).toEqual([[NORMAL, "exclude-system-integration"], [LOCAL, "only-system-integration"]]);
  });
});
