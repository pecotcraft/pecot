import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

interface PlannedScenario {
  readonly summary: string
  readonly title: string
  readonly example: string
  readonly givens: readonly string[]
  readonly when: string
  readonly input: string
}

// 計画に書く Scenario の、Then の文ごとの例。Then の文に合わない Given・When を組み合わせないように、文ごとに決める
const SCENARIOS: ReadonlyMap<string, PlannedScenario> = new Map([
  ['子のセッションが w-help スキルを呼び出す', {
    summary: 'pecot の使い方を尋ねると、w-help スキルが答えるようにする',
    title: 'pecot の使い方を尋ねると、w-help スキルが答える',
    example: 'pecot の使い方を尋ねる',
    givens: ['利用者がクラウドのスレッドで pecot-workflow を読み込んでいる'],
    when: '利用者が次の依頼を送る',
    input: 'pecot の使い方を教えてください',
  }],
  ['out.csv の 1 行目が列の見出しになる', {
    summary: '`mytool export --format csv` で、表計算ソフトで開ける CSV を書き出せるようにする',
    title: 'CSV を指定すると、列の見出しを 1 行目に書き出す',
    example: 'CSV を指定する',
    givens: ['一覧に行が 1 つ以上ある'],
    when: '利用者が次のコマンドを実行する',
    input: 'mytool export --format csv > out.csv',
  }],
])

// level は Example の名前の後ろに書くテストレベル。undefined ならテストレベルを書かない
function planMarkdown(scenario: PlannedScenario, then: string, level: string | undefined): string {
  return [
    '## Story',
    '',
    `Issue #7 で、${scenario.summary}。`,
    '',
    '## Rules',
    '',
    `### Rule 1. ${scenario.title}`,
    '',
    `#### Example: ${scenario.example}${level === undefined ? '' : `（テストレベル: ${level}）`}`,
    '',
    '- **Given**',
    ...scenario.givens.map(given => `  - ${given}`),
    '- **When**',
    `  - ${scenario.when}`,
    '',
    '    ```text',
    `    ${scenario.input}`,
    '    ```',
    '',
    '- **Then**',
    `  - ${then}`,
    '',
    '## Questions',
    '',
    'なし',
    '',
  ].join('\n')
}

function addPlan(setup: EvalSetup, markdown: string): void {
  const script = ['mkdir -p .pecot/work/7', 'cat > .pecot/work/7/plan.md <<\'PLAN\'', markdown, 'PLAN', ''].join('\n')
  setup.addScaffold('plan', script)
}

function plannedScenario(then: string): PlannedScenario {
  const scenario = SCENARIOS.get(then)
  if (scenario === undefined) throw new Error(`この Then の文を持つ計画の例がありません: ${then}`)
  return scenario
}

defineEvalContext(/^計画の Example の 1 つが「(.+)」を Then に持ち、eval で判定する記載が無い$/, (setup, [then = '']) => {
  addPlan(setup, planMarkdown(plannedScenario(then), then, 'システムテスト'))
})

const UNTAGGED_THEN = 'out.csv の 1 行目が列の見出しになる'

defineEvalContext(/^\.pecot\/work\/7\/plan\.md の ## Rules に、テストレベルの無い Example がある$/, (setup) => {
  addPlan(setup, planMarkdown(plannedScenario(UNTAGGED_THEN), UNTAGGED_THEN, undefined))
})

defineEvalContext(/^\.pecot\/work\/7\/plan\.md の ## Rules に、テストレベルが e2e の Example がある$/, (setup) => {
  addPlan(setup, planMarkdown(plannedScenario(UNTAGGED_THEN), UNTAGGED_THEN, 'e2e'))
})
