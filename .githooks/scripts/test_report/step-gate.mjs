import { defineConfig } from "allure";

// 名前の付いた step を持たない passed のテストで、レーンを落とす quality gate（.claude/rules/test-conventions.md の「step」）。
// allure-vitest が expect() から作る step は名前を持たないものとして数えない。添付も steps に type: "attachment" で入る。
const MATCHER_STEP = "expect(";

const hasNamedStep = (steps) =>
  steps.some(
    (step) =>
      step.type === "step" &&
      (!step.name.startsWith(MATCHER_STEP) || hasNamedStep(step.steps ?? [])),
  );

// parametrize の行は fullName が同じなので、値を添えて見分ける。
const title = (tr) => {
  const name = tr.fullName ?? tr.name;
  const values = (tr.parameters ?? []).map((parameter) => `${parameter.name}=${parameter.value}`);
  return values.length > 0 ? `${name} [${values.join(", ")}]` : name;
};

const namedStepsRule = {
  rule: "namedSteps",
  message: ({ actual }) =>
    [
      `名前の付いた step を持たない passed のテストが ${actual.length} 件あります（.claude/rules/test-conventions.md の「step」）`,
      ...actual.map((name) => `   ${name}`),
    ].join("\n"),
  successMessage: () => "passed のテストは、どれも名前の付いた step を持ちます",
  // 渡された結果だけで決める。最後の検証には state が渡らない。
  validate: async ({ trs }) => {
    const missing = trs.filter((tr) => !hasNamedStep(tr.steps ?? []));
    return {
      success: missing.length === 0,
      actual: missing.map(title).sort(),
      testResults: missing.map((tr) => tr.id),
    };
  },
};

// Given・When・Then の step を確かめる project。テストを書き直した project から足す（.claude/rules/test-conventions.md の「シナリオの書式」）。
const SCENARIO_PROJECTS = new Set(["text-rules", "ja-writing", "workflow-core", "interface-spec", "pecot-actions", "nx-release", "pecot-tools", "pecot-coordinator", "scenario-runs", "pecot-visual", "pecot-workflow"]);
const SCENARIO_KINDS = ["Given", "When", "Then"];
const SCENARIO_CONVENTION = '(see "シナリオの書式" in .claude/rules/test-conventions.md)';

const projectOf = (tr) => (tr.labels ?? []).find((label) => label.name === "project")?.value;

const missingKinds = (steps) =>
  SCENARIO_KINDS.filter(
    (kind) => !steps.some((step) => step.type === "step" && step.name.startsWith(`${kind}: `)),
  );

const scenarioStepsRule = {
  rule: "scenarioSteps",
  message: ({ actual }) =>
    [
      `${actual.length} passed test(s) lack top-level Given, When and Then steps ${SCENARIO_CONVENTION}`,
      ...actual.map((line) => `   ${line}`),
    ].join("\n"),
  successMessage: () => "every passed test has top-level Given, When and Then steps",
  validate: async ({ trs }) => {
    const missing = trs
      .map((tr) => ({ tr, kinds: missingKinds(tr.steps ?? []) }))
      .filter(({ kinds }) => kinds.length > 0);
    return {
      success: missing.length === 0,
      actual: missing.map(({ tr, kinds }) => `${title(tr)}: missing ${kinds.join(", ")}`).sort(),
      testResults: missing.map(({ tr }) => tr.id),
    };
  },
};

// allure quality-gate は結果を output に書く。step-gate.sh が一時ディレクトリを渡す。
const output = process.env.PECOT_STEP_GATE_OUTPUT;

export default defineConfig({
  ...(output ? { output } : {}),
  qualityGate: {
    // 落ちたテストと skip は、最初の step の前で止まることがあり、欠けと見分けられない。
    rules: [
      { namedSteps: true, filter: (tr) => tr.status === "passed" },
      { id: "scenario", scenarioSteps: true, filter: (tr) => tr.status === "passed" && SCENARIO_PROJECTS.has(projectOf(tr)) },
    ],
    use: [namedStepsRule, scenarioStepsRule],
  },
});
