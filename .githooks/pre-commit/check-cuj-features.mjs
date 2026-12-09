#!/usr/bin/env node
// CUJ のテストの .feature が、1 つの Scenario と Given・When・Then の step（When は doc string 付き）を持つかを確かめる。
// 決まりは .claude/rules/test-conventions.md の「CUJ のテストの書式」。Cucumber.js が実行する単位の pickle で判定する。

import { readFileSync } from "node:fs";
import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from "@cucumber/gherkin";
import { IdGenerator, PickleStepType } from "@cucumber/messages";

const CONVENTION = '(see "CUJ のテストの書式" in .claude/rules/test-conventions.md)';
const KIND = {
  [PickleStepType.CONTEXT]: "Given",
  [PickleStepType.ACTION]: "When",
  [PickleStepType.OUTCOME]: "Then",
};
const ORDER = ["Given", "When", "Then"];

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
  if (parsed.pickles.length !== 1) {
    const found = `found ${parsed.pickles.length} scenarios; write exactly 1 Scenario`;
    return [[feature.location.line, `${found} (each Examples row of a Scenario Outline counts as one)`]];
  }
  const [pickle] = parsed.pickles;
  const steps = astSteps(feature);
  const problems = [];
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
    if (kind === "When" && !pickleStep.argument?.docString) {
      problems.push([step.location.line, `When step ${label} has no doc string`]);
    }
  }
  const found = orderProblem(kinds);
  if (found) problems.unshift([pickle.location.line, found]);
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
