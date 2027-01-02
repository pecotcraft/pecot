import { defineConfig } from "allure";

// 履歴のパスは CLI の引数で渡せないので、generate.py が --history のときだけ環境変数で渡す。
const historyPath = process.env.PECOT_REPORT_HISTORY;

// generate.py が手元でない実行で渡す、テストスイートごとの「コミット 試した run の URL」（Config.variables）。
function readVariables(text) {
  if (text === undefined) return undefined;
  const value = JSON.parse(text);
  const isRecord =
    value !== null &&
    typeof value === "object" &&
    !Array.isArray(value) &&
    Object.values(value).every((v) => typeof v === "string");
  if (!isRecord) {
    throw new Error("PECOT_REPORT_VARIABLES が、値が文字列のオブジェクトではありません");
  }
  return value;
}

const variables = readVariables(process.env.PECOT_REPORT_VARIABLES);

// @allurereport/charts-api の defaultChartsConfig の写し。charts を書くと既定のグラフが消えるので、テストピラミッドの段と、安定性のグラフの集計のラベルだけを変える
const charts = [
  { type: "currentStatus", title: "Current status" },
  { type: "statusDynamics", title: "Status dynamics" },
  {
    type: "testResultSeverities",
    title: "Test results by severities",
    levels: ["blocker", "critical", "normal", "minor", "trivial"],
    statuses: ["passed", "failed", "broken", "skipped", "unknown"],
    includeUnset: true,
  },
  { type: "statusTransitions", title: "Status transitions" },
  { type: "testBaseGrowthDynamics", title: "Test base growth dynamics" },
  { type: "coverageDiff", title: "Coverage diff map" },
  { type: "successRateDistribution", title: "Success rate distribution" },
  { type: "problemsDistribution", by: "environment", title: "Problems distribution by environment" },
  // generate.py が付ける、製品の名前と識別子を含むラベルで集計する。
  // label-name: は、任意のラベルを指定する書き方です。
  // 出典: @allurereport/charts-api 3.33.0 の dist/types.d.ts の StabilityDistributionChartOptions
  ...[["features", "label-name:chartFeature"], ["epics", "epic"], ["stories", "label-name:chartStory"]].map(([name, groupBy]) => ({
    type: "stabilityDistribution",
    title: `Stability distribution by ${name}`,
    skipStatuses: ["skipped", "unknown"],
    threshold: 90,
    groupBy,
  })),
  { type: "durations", title: "Durations histogram", groupBy: "none" },
  { type: "durations", title: "Durations by layer histogram", groupBy: "layer" },
  { type: "durationDynamics", title: "Durations dynamics" },
  { type: "statusAgePyramid", title: "Status age pyramid" },
  // ISTQB のテストレベル。先頭が下の段になる
  { type: "testingPyramid", title: "Testing pyramid", layers: ["component", "component-integration", "system", "system-integration"] },
];

export default defineConfig({
  name: "pecot テストレポート",
  plugins: {
    awesome: {
      options: {
        // 製品・「共通」か「機能別」・種類・機能・「カスタマーテスト」か「プログラマーテスト」。その下は、シナリオでは要件とシナリオ、ほかのテストではテストレベルになる。
        // 値は hierarchy.py が決める。ラベルの無い段は省かれる
        groupBy: ["epic", "section", "scope", "feature", "group", "story", "scenario", "level"],
        defaultSortBy: "name,asc",
        reportLanguage: "ja",
        charts,
      },
    },
  },
  historyLimit: 10,
  flakyDetection: { includePassedTests: true },
  // 結果は、最初に合った規則の分類だけに入る。2・3 がすべての failed・broken を取るので、既定の英語の分類は出ない
  categories: {
    rules: [
      {
        id: "flaky",
        name: "不安定なテスト",
        matchers: { statuses: ["failed", "broken"], flaky: true },
        groupBy: [{ label: "epic" }, "severity"],
      },
      {
        id: "product-errors",
        name: "製品の不具合",
        matchers: { statuses: ["failed"] },
        groupBy: [{ label: "epic" }, "severity"],
      },
      {
        id: "test-errors",
        name: "テストの不具合",
        matchers: { statuses: ["broken"] },
        groupBy: [{ label: "epic" }, "severity"],
      },
    ],
  },
  ...(historyPath ? { historyPath } : {}),
  ...(variables ? { variables } : {}),
});
