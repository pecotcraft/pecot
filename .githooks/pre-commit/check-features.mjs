#!/usr/bin/env node
// .feature の各 Scenario が、Given・When・Then の step（When は doc string 付き）とテストレベルのタグを持つかを確かめる。
// 決まりは .claude/rules/test-features.md の「書き方」。Cucumber.js が実行する単位の pickle で判定する。

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator, PickleStepType } from "@cucumber/messages";

const CONVENTION = '(see "書き方" in .claude/rules/test-features.md)';
const KIND = {
  [PickleStepType.CONTEXT]: "Given",
  [PickleStepType.ACTION]: "When",
  [PickleStepType.OUTCOME]: "Then",
};
const ORDER = ["Given", "When", "Then"];
const TEST_LEVELS = ["@component", "@component-integration", "@system-integration", "@system"];
// 子のエージェントの判断で決まる結果を 1 回の assert で判定させないため、@eval の無い Scenario では使わせない。
const CLOUD_GIVEN = /^利用者がクラウドのスレッドで .+ を読み込んでいる$/;
// コマンドの語として現れる claude・copilot。前置き（pnpm exec・env・timeout など）とパスを許し、
// エージェントを起動しない claude のサブコマンド（plugin・mcp など）を除く
const COMMAND_START = String.raw`(?:^|[;&|(\x60'"]|\$\()\s*`;
const COMMAND_PREFIX = String.raw`(?:(?:pnpm\s+exec|npx|exec|nohup|time|env|timeout\s+\S+|bash\s+-c|sh\s+-c|[A-Za-z_]\w*=\S*)\s+['"]?)*`;
const AGENT_NAME = String.raw`(?:\S*\/)?(?:claude(?!\s+(?:plugin|mcp|config|update|doctor|install|auth|setup-token)(?:\s|$))|copilot)`;
const AGENT_COMMAND = new RegExp(`${COMMAND_START}${COMMAND_PREFIX}${AGENT_NAME}(?=[\\s'"\x60)]|$)`);

const joined = (names) =>
  names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

// 続けて並ぶ同じ種類を 1 つにまとめ、Given・When・Then でなければ文言を返す。
const orderProblem = (kinds) => {
  const collapsed = kinds.filter((kind, index) => index === 0 || kinds[index - 1] !== kind);
  if (collapsed.join() === ORDER.join()) return null;
  const missing = ORDER.filter((kind) => !collapsed.includes(kind));
  if (missing.length === 0) {
    return `steps out of order: ${collapsed.join(", ")}; expected ${ORDER.join(", ")}`;
  }
  return `missing ${joined(missing)} step${missing.length > 1 ? "s" : ""}`;
};

// pickle の step から、Background・Rule の中も含めた元の step（keyword と行）を引く。
const astSteps = (feature) => {
  const steps = new Map();
  const visit = (children) => {
    for (const child of children) {
      const container = child.background ?? child.scenario;
      for (const step of container?.steps ?? []) steps.set(step.id, step);
      if (child.rule) visit(child.rule.children);
    }
  };
  visit(feature.children);
  return steps;
};

const parse = (source, uri) => {
  const newId = IdGenerator.uuid();
  const parser = new Parser(new AstBuilder(newId), new GherkinClassicTokenMatcher());
  const document = parser.parse(source);
  return { document, pickles: compile(document, uri, newId) };
};

// 要件の識別子（contracts/requirement-tag.md）。Rule にだけ、リポで一意の @req-<.feature のファイル名>-<番号> を 1 つ付与できる
const REQ_PREFIX = /^@req-/i;
const REQ_NUMBER = /^(?:\d{3}|[1-9]\d{3,})$/;
// 識別子を読む docs-site・test_report の正規表現と同じ文字
const REQ_STEM = /^[\d_a-z-]+$/;
const FEATURE_FILE = /(^|\/)features\/.*\.feature$/;
const SKIPPED_DIRECTORIES = new Set([".git", "node_modules", ".nx", ".pnpm-store", "dist"]);

const isRequirement = (tag) => REQ_PREFIX.test(tag.name);

// 場所は feature・rule・scenario・examples の AST のタグで見る。
const requirementProblems = (feature, path) => {
  const stem = basename(path, ".feature");
  const prefix = `@req-${stem}-`;
  const isId = (name) => name.startsWith(prefix) && REQ_NUMBER.test(name.slice(prefix.length));
  const problems = [];
  const ids = [];
  const outside = (tags) => {
    for (const tag of tags.filter(isRequirement)) problems.push([tag.location.line, "requirement id belongs on a Rule"]);
  };
  const visit = (children) => {
    for (const child of children) {
      if (child.rule) {
        const tags = child.rule.tags.filter(isRequirement);
        for (const tag of tags) {
          if (!REQ_STEM.test(stem)) problems.push([tag.location.line, "requirement id needs a .feature name of a-z, 0-9, _ and -"]);
          else if (isId(tag.name)) ids.push({ id: tag.name, line: tag.location.line });
          else problems.push([tag.location.line, `requirement id must be @req-${stem}-<number>`]);
        }
        if (tags.length > 1) problems.push([child.rule.location.line, "requirement id must be 1 per Rule"]);
        visit(child.rule.children);
      } else if (child.scenario) {
        outside(child.scenario.tags);
        for (const examples of child.scenario.examples) outside(examples.tags);
      }
    }
  };
  outside(feature.tags);
  visit(feature.children);
  return { problems, ids };
};

const parseFeature = (path) => {
  try {
    return parse(readFileSync(path, "utf8"), path).document.feature;
  } catch {
    return undefined;
  }
};

const walk = (directory) =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return SKIPPED_DIRECTORIES.has(entry.name) ? [] : walk(join(directory, entry.name));
    return entry.name.endsWith(".feature") ? [join(directory, entry.name)] : [];
  });

// root の下の features の .feature。git 管理下なら git ls-files、そうでなければ走査する
const featureFiles = (root) => {
  let listed;
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    if (resolve(top) === resolve(root)) {
      listed = execFileSync("git", ["ls-files", "--", "*.feature"], { cwd: root, encoding: "utf8" })
        .split("\n")
        .filter(Boolean)
        .map((file) => resolve(root, file));
    }
  } catch {
    listed = undefined;
  }
  const files = listed ?? walk(root);
  return files.filter((file) => FEATURE_FILE.test(relative(root, file)));
};

const parseOptions = (argv) => {
  const files = [];
  let root;
  for (let index = 0; index < argv.length; index++) {
    if (argv[index] === "--root") root = argv[++index];
    else files.push(argv[index]);
  }
  return { files, root };
};

const defaultRoot = () => {
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return process.cwd();
  }
};

// 識別子を持つすべての Rule の場所。キーは識別子
const collectOccurrences = (root, display) => {
  const occurrences = new Map();
  for (const file of featureFiles(root).sort()) {
    const feature = parseFeature(file);
    if (!feature) continue;
    for (const { id, line } of requirementProblems(feature, file).ids) {
      if (!occurrences.has(id)) occurrences.set(id, []);
      occurrences.get(id).push({ file: resolve(file), line, shown: display(file) });
    }
  }
  return occurrences;
};

const check = (path) => {
  let parsed;
  try {
    parsed = parse(readFileSync(path, "utf8"), path);
  } catch (error) {
    const errors = error.errors ?? [error];
    if (errors.some((each) => !each.location)) throw error;
    return errors.map((each) => [each.location.line, `cannot parse: ${each.message}`]);
  }
  const { feature } = parsed.document;
  if (!feature) return [[1, "no Feature"]];
  // シナリオのテストを作成しない Rule は、`Rule:` の行だけを書く（feature-files.md の「計画の Rule を写す」）。
  // 説明文だけの .feature も書ける。サイトのページに説明文を表示するため（test-features.md）。
  const isDescriptionOnly = feature.description.trim() !== "" && feature.children.length === 0;
  if (parsed.pickles.length === 0 && !isDescriptionOnly && !feature.children.some((child) => child.rule)) {
    return [[feature.location.line, "found 0 scenarios; write a Scenario"]];
  }
  const steps = astSteps(feature);
  const problems = [];
  const names = new Map();
  for (const pickle of parsed.pickles) problems.push(...checkPickle(pickle, steps, names));
  problems.push(...requirementProblems(feature, path).problems);
  return problems;
};

const checkPickle = (pickle, steps, names) => {
  const problems = [];
  const line = pickle.location.line;
  if (names.has(pickle.name)) {
    problems.push([line, `scenario name '${pickle.name}' is already used at line ${names.get(pickle.name)}`]);
  } else {
    names.set(pickle.name, line);
  }
  const tags = new Set(pickle.tags.map((tag) => tag.name));
  const levels = TEST_LEVELS.filter((level) => tags.has(level));
  if (levels.length !== 1) {
    const found = levels.length === 0 ? "none" : levels.join(", ");
    problems.push([line, `scenario needs exactly 1 test level tag of ${TEST_LEVELS.join(", ")}; found ${found}`]);
  }
  if (tags.has("@eval") && !tags.has("@system")) problems.push([line, "@eval is allowed only with @system"]);
  if (tags.has("@github") && !tags.has("@system-integration")) problems.push([line, "@github is allowed only with @system-integration"]);
  const kinds = [];
  for (const pickleStep of pickle.steps) {
    const step = steps.get(pickleStep.astNodeIds[0]);
    const label = `'${step.keyword.trim()} ${pickleStep.text}'`;
    const kind = KIND[pickleStep.type];
    if (!kind) {
      problems.push([step.location.line, `step ${label} has no Given, When or Then kind`]);
      continue;
    }
    kinds.push(kind);
    const docString = pickleStep.argument?.docString;
    if (kind === "When" && !docString) {
      problems.push([step.location.line, `When step ${label} has no doc string`]);
    }
    if (tags.has("@eval")) continue;
    if (kind === "Given" && CLOUD_GIVEN.test(pickleStep.text)) {
      problems.push([step.location.line, `step ${label} loads a child agent; tag the scenario @eval`]);
    }
    if (kind === "When" && docString?.content.split("\n").some((row) => AGENT_COMMAND.test(row))) {
      problems.push([step.location.line, `When step ${label} starts a child agent; tag the scenario @eval`]);
    }
  }
  const found = orderProblem(kinds);
  if (found) problems.unshift([line, found]);
  return problems;
};

const { files, root: rootOption } = parseOptions(process.argv.slice(2));
const root = rootOption === undefined ? defaultRoot() : resolve(rootOption);
const display = (file) => (rootOption === undefined ? relative(process.cwd(), file) : join(rootOption, relative(root, file)));
const occurrences = collectOccurrences(root, display);

const duplicateProblems = (path) => {
  const feature = parseFeature(path);
  if (!feature) return [];
  const problems = [];
  for (const { id, line } of requirementProblems(feature, path).ids) {
    const other = occurrences.get(id)?.find((each) => !(each.file === resolve(path) && each.line === line));
    if (other) problems.push([line, `requirement id '${id}' is also used at ${other.shown}:${other.line}`]);
  }
  return problems;
};

let failed = false;
for (const path of files) {
  const found = [...check(path), ...duplicateProblems(path)].sort((a, b) => a[0] - b[0]);
  for (const [line, problem] of found) {
    failed = true;
    console.error(`error: ${path}:${line}: ${problem} ${CONVENTION}`);
  }
}
process.exit(failed ? 1 : 0);
