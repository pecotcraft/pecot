#!/usr/bin/env node
// .feature の各 Scenario が、Then の step とテストレベルのタグを持ち、step を Given・When・Then の順に並べているかを確かめる。
// 要件とシナリオの識別子と、.feature のファイル名の重複も確かめる。
// 決まりは .claude/rules/test-features.md の「書き方」。step とテストレベルは、Cucumber.js が実行する単位の pickle で判定する。

import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator, PickleStepType } from "@cucumber/messages";
import { historyProblems, inspect, projectOf } from "../src/requirement-ids.mjs";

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

// 続けて並ぶ同じ種類を 1 つにまとめ、Then が無いか、Given・When・Then の順でなければ文言を返す。Given と When は省略できる。
const orderProblem = (kinds) => {
  if (!kinds.includes("Then")) return "missing Then step";
  const collapsed = kinds.filter((kind, index) => index === 0 || kinds[index - 1] !== kind);
  const expected = ORDER.filter((kind) => collapsed.includes(kind));
  if (collapsed.join() === expected.join()) return null;
  return `steps out of order: ${collapsed.join(", ")}; expected ${ORDER.join(", ")}`;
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
// 番号と .feature の名前の形は、要件の識別子とシナリオの識別子で同じにする
const ID_NUMBER = /^(?:\d{3}|[1-9]\d{3,})$/;
// 識別子を読む docs-site・test_report の正規表現と同じ文字
const ID_STEM = /^[\d_a-z-]+$/;
const FEATURE_FILE = /(^|\/)features\/.*\.feature$/;
const SKIPPED_DIRECTORIES = new Set([".git", "node_modules", ".nx", ".pnpm-store", "dist"]);

const isRequirement = (tag) => REQ_PREFIX.test(tag.name);

// シナリオの識別子。シナリオにだけ、@scenario-<.feature のファイル名>-<番号> を 1 つ付与できる
const SCENARIO_PREFIX = /^@scenario-/i;

const isScenarioId = (tag) => SCENARIO_PREFIX.test(tag.name);

// 場所は feature・rule・scenario・examples の AST のタグで見る。
const requirementProblems = (feature, path) => {
  const stem = basename(path, ".feature");
  const prefix = `@req-${stem}-`;
  const isId = (name) => name.startsWith(prefix) && ID_NUMBER.test(name.slice(prefix.length));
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
          if (!ID_STEM.test(stem)) problems.push([tag.location.line, "requirement id needs a .feature name of a-z, 0-9, _ and -"]);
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

// 識別子の有無と重複は、pickle ではなく AST の Scenario で判定する。Scenario Outline は、Examples の行ごとの pickle に同じタグがあるため
const scenarioIdProblems = (feature, path) => {
  const stem = basename(path, ".feature");
  const prefix = `@scenario-${stem}-`;
  const problems = [];
  const ids = new Map();
  const missing = [];
  const outside = (tags) => {
    for (const tag of tags.filter(isScenarioId)) problems.push([tag.location.line, "scenario id belongs on a Scenario"]);
  };
  const checkScenario = (scenario) => {
    const line = scenario.location.line;
    const tags = scenario.tags.filter(isScenarioId);
    for (const tag of tags) {
      const number = tag.name.startsWith(prefix) ? tag.name.slice(prefix.length) : "";
      if (!ID_STEM.test(stem)) problems.push([tag.location.line, "scenario id needs a .feature name of a-z, 0-9, _ and -"]);
      else if (ID_NUMBER.test(number)) ids.set(tag.name, [...(ids.get(tag.name) ?? []), line]);
      else problems.push([tag.location.line, `scenario id must be @scenario-${stem}-<number>`]);
    }
    if (tags.length > 1) problems.push([line, "scenario id must be 1 per Scenario"]);
    if (tags.length === 0) missing.push(line);
    for (const examples of scenario.examples) outside(examples.tags);
  };
  const visit = (children) => {
    for (const child of children) {
      if (child.rule) {
        outside(child.rule.tags);
        visit(child.rule.children);
      } else if (child.scenario) checkScenario(child.scenario);
    }
  };
  outside(feature.tags);
  visit(feature.children);
  for (const [id, lines] of ids) {
    for (const line of lines) {
      const other = lines.find((each) => each !== line);
      if (other !== undefined) problems.push([line, `scenario id '${id}' is also used at line ${other}`]);
    }
  }
  const last = Math.max(0, ...[...ids.keys()].map((id) => Number(id.slice(prefix.length))));
  for (const [index, line] of missing.entries()) {
    problems.push([line, `scenario has no id; add ${prefix}${String(last + 1 + index).padStart(3, "0")}`]);
  }
  return problems;
};

// 要件の識別子を、Rule の行と一緒に返す
const requirementIds = (feature, path) => {
  const { name } = projectOf(relative(root, resolve(path)));
  if (!name) return requirementProblems(feature, path).ids;
  return inspect(feature, path, name).targets.filter(({ kind, id }) => kind === "requirement" && id).map(({ id, idLine }) => ({ id, line: idLine }));
};

const identifierProblems = (feature, path) => {
  const { name, problem } = projectOf(relative(root, resolve(path)));
  if (problem) return [[1, problem]];
  if (name) {
    const found = inspect(feature, path, name);
    return [...found.problems, ...historyProblems(found, path, root)];
  }
  return [...requirementProblems(feature, path).problems, ...scenarioIdProblems(feature, path)];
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
const collectOccurrences = (allFiles, display) => {
  const occurrences = new Map();
  for (const file of allFiles) {
    const feature = parseFeature(file);
    if (!feature) continue;
    for (const { id, line } of requirementIds(feature, file)) {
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
  problems.push(...identifierProblems(feature, path));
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
  for (const tag of ["@github", "@aws"]) {
    if (tags.has(tag) && !tags.has("@system-integration")) problems.push([line, `${tag} is allowed only with @system-integration`]);
  }
  const kinds = [];
  for (const pickleStep of pickle.steps) {
    const step = steps.get(pickleStep.astNodeIds[0]);
    const label = `'${step.keyword.trim()} ${pickleStep.text}'`;
    // `*` と、その後の And・But は種類が決まらないので、直前の step の種類を引き継ぐ。Background の step も直前に含む
    const kind = KIND[pickleStep.type] ?? kinds.at(-1);
    if (!kind) {
      problems.push([step.location.line, `step ${label} has no Given, When or Then kind`]);
      continue;
    }
    kinds.push(kind);
    const docString = pickleStep.argument?.docString;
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
const allFeatureFiles = featureFiles(root).sort();
const occurrences = collectOccurrences(allFeatureFiles, display);

const duplicateProblems = (path) => {
  const feature = parseFeature(path);
  if (!feature) return [];
  const problems = [];
  for (const { id, line } of requirementIds(feature, path)) {
    const other = occurrences.get(id)?.find((each) => !(each.file === resolve(path) && each.line === line));
    if (other) problems.push([line, `requirement id '${id}' is also used at ${other.shown}:${other.line}`]);
  }
  return problems;
};

// シナリオの識別子と機能の識別子は、.feature のファイル名で決まる。ファイル名が重なると、識別子も重なる
const nameProblems = (path) => {
  const name = basename(path);
  return allFeatureFiles
    .filter((file) => basename(file) === name && resolve(file) !== resolve(path))
    .map((file) => [1, `.feature name '${name}' is also used at ${display(file)}`]);
};

let failed = false;
for (const path of files) {
  const found = [...check(path), ...duplicateProblems(path), ...nameProblems(path)].sort((a, b) => a[0] - b[0]);
  for (const [line, problem] of found) {
    failed = true;
    console.error(`error: ${path}:${line}: ${problem} ${CONVENTION}`);
  }
}
process.exit(failed ? 1 : 0);
