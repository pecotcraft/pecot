#!/usr/bin/env node
// .feature の各 Scenario が、Given・When・Then の step（When は doc string 付き）とテストレベルのタグを持つかを確かめる。
// 決まりは .claude/rules/test-conventions.md の「シナリオの書式（Gherkin）」。Cucumber.js が実行する単位の pickle で判定する。

import { readFileSync } from "node:fs";
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator, PickleStepType } from "@cucumber/messages";

const CONVENTION = '(see "シナリオの書式（Gherkin）" in .claude/rules/test-conventions.md)';
const KIND = {
  [PickleStepType.CONTEXT]: "Given",
  [PickleStepType.ACTION]: "When",
  [PickleStepType.OUTCOME]: "Then",
};
const ORDER = ["Given", "When", "Then"];
const TEST_LEVELS = ["@component", "@component-integration", "@system-integration", "@system"];
// 子のエージェントの判断で決まる結果を 1 回の assert で判定させないため、@eval の無い Scenario では使わせない。
// Then がすべて起動の時点で決まる観測（system/init・SessionStart のフック）なら、エージェントの判断に依らないので止めない
const CLOUD_GIVEN = /^利用者がクラウドのスレッドで .+ を読み込んでいる$/;
const LAUNCH_THEN = /system\/init|SessionStart のフック/;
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
  if (parsed.pickles.length === 0) return [[feature.location.line, "found 0 scenarios; write a Scenario"]];
  const steps = astSteps(feature);
  const problems = [];
  const names = new Map();
  for (const pickle of parsed.pickles) problems.push(...checkPickle(pickle, steps, names));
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
  const outcomes = pickle.steps.filter((pickleStep) => pickleStep.type === PickleStepType.OUTCOME);
  const decidedAtLaunch = outcomes.length > 0 && outcomes.every((pickleStep) => LAUNCH_THEN.test(pickleStep.text));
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
    if (tags.has("@eval") || decidedAtLaunch) continue;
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

let failed = false;
for (const path of process.argv.slice(2)) {
  for (const [line, problem] of check(path)) {
    failed = true;
    console.error(`error: ${path}:${line}: ${problem} ${CONVENTION}`);
  }
}
process.exit(failed ? 1 : 0);
