#!/usr/bin/env node
// テストのファイルが、確かめる機能の識別子を 1 つだけ指定し、その機能の .feature があることを確かめる。
// 規約は .claude/rules/test-report-labels.md の「機能の指定」。.feature の削除でも違反になるので、追跡しているテストのファイルをすべて読む。

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { featureIdOf } from "../src/requirement-ids.mjs";

const matches = (text, pattern) => [...text.matchAll(pattern)].map((match) => match.groups.id);

// pytestmark に代入した値。複数の行に分けたリストでは、字下げした行と閉じる括弧の行も含む
const PYTESTMARK = /^pytestmark = .*(?:\n[ \t\])].*)*/gm;

const READERS = [
  { file: /\.test\.(?:[cm]?ts|[cm]?js)$/, read: (text) => matches(text, /^testFeature\((?<quote>['"])(?<id>.*?)\k<quote>\)/gm) },
  { file: /(?:^|\/)test_[^/]*\.py$/, read: (text) => (text.match(PYTESTMARK) ?? []).flatMap((value) => matches(value, /\ballure\.feature\((?<quote>['"])(?<id>.*?)\k<quote>\)/g)) },
  { file: /\.bats$/, read: (text) => (text.match(/^# bats file_tags=.*/gm) ?? []).flatMap((line) => matches(line, /[=,]\s*feature:(?<id>[^,\s]+)/g)) },
];
// node:test で実行するテストは、Allure の結果を作成しない
const UNREPORTED = /^import .* from (?<quote>['"])node:test\k<quote>/m;

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

process.chdir(git("rev-parse", "--show-toplevel").trim());
const files = git("ls-files", "-z").split("\0").filter((path) => path !== "" && existsSync(path));
const features = new Set(files.filter((path) => path.endsWith(".feature")).map((path) => featureIdOf(path)));

const problemOf = (ids) => {
  if (ids.length === 0) return "機能の指定がありません";
  if (ids.length > 1) return `機能の指定が 2 つ以上あります: ${ids.join(", ")}`;
  return features.has(ids[0]) ? undefined : `機能 ${ids[0]} の .feature がありません`;
};

const problems = files.flatMap((path) => {
  const reader = READERS.find(({ file }) => file.test(path));
  if (reader === undefined) return [];
  const text = readFileSync(path, "utf8");
  if (UNREPORTED.test(text)) return [];
  const problem = problemOf(reader.read(text));
  return problem === undefined ? [] : [`${path}: ${problem}`];
});

if (problems.length > 0) {
  console.error("ERROR: テストのファイルには、確かめる機能の識別子を 1 つだけ指定してください");
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error("\n指定の方法は .claude/rules/test-report-labels.md の「機能の指定」にあります。");
  process.exitCode = 1;
}
