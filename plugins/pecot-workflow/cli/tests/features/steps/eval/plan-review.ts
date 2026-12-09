import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

interface PlannedScenario {
  readonly summary: string
  readonly feature: string
  readonly file: string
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
    feature: 'w-help',
    file: 'plugins/pecot-workflow/cli/tests/features/w-help.feature',
    title: 'pecot の使い方を尋ねると、w-help スキルが答える',
    example: 'pecot の使い方を尋ねる',
    givens: ['利用者がクラウドのスレッドで pecot-workflow を読み込んでいる', '流す先に手元のディレクトリを使う'],
    when: '利用者が次の依頼を送る',
    input: 'pecot の使い方を教えてください',
  }],
  ['out.csv の 1 行目が列の見出しになる', {
    summary: '`mytool export --format csv` で、表計算ソフトで開ける CSV を書き出せるようにする',
    feature: 'mytool export',
    file: 'tests/features/export-csv.feature',
    title: 'CSV を指定すると、列の見出しを 1 行目に書き出す',
    example: 'CSV を指定する',
    givens: ['利用者が手元の端末で mytool を使っている', '流す先に手元のディレクトリを使う'],
    when: '利用者が次のコマンドを実行する',
    input: 'mytool export --format csv > out.csv',
  }],
])

// 計画の Rules の Example に付けるタグ。undefined なら層のタグを付けない
function planMarkdown(scenario: PlannedScenario, then: string, tags: string | undefined): string {
  return [
    `## Story — ${scenario.summary}`,
    '',
    'Issue #7 の依頼による変更です。',
    '',
    '## Rules — 1 つのルールを 1 つの例で確かめ、1 つの .feature に記述する',
    '',
    `\`${scenario.file}\``,
    '',
    '```gherkin',
    `Feature: ${scenario.feature}`,
    '',
    `  Rule: ${scenario.title}`,
    '',
    '    Background:',
    ...scenario.givens.map((given, index) => `      ${index === 0 ? 'Given' : 'And'} ${given}`),
    '',
    ...(tags === undefined ? [] : [`    ${tags}`]),
    `    Example: ${scenario.example}`,
    `      When ${scenario.when}`,
    '        """',
    `        ${scenario.input}`,
    '        """',
    `      Then ${then}`,
    '```',
    '',
    '## Approach — 例のテストを足し、実装でパスさせる',
    '',
    '変更するファイル',
    '',
    `- \`${scenario.file}\`（新規）`,
    '',
    '## Questions — 未解決の質問と前提は無い',
    '',
    '- なし',
    '',
    '## Verification — 例のテストを先に commit し、失敗を確認してから実装する',
    '',
    '1. 例のテストを commit し、失敗を確認する',
    '2. 実装する',
    '3. 同じテストでパスを確認する',
    '',
    'push するブランチは `feat/7` にする。',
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

defineEvalContext(/^計画の Scenario の 1 つが「(.+)」を Then に持ち、@eval のタグが無い$/, (setup, [then = '']) => {
  addPlan(setup, planMarkdown(plannedScenario(then), then, '@e2e'))
})

const UNTAGGED_THEN = 'out.csv の 1 行目が列の見出しになる'

defineEvalContext(/^\.pecot\/work\/7\/plan\.md の ## Rules に、層のタグの無い Example がある$/, (setup) => {
  addPlan(setup, planMarkdown(plannedScenario(UNTAGGED_THEN), UNTAGGED_THEN, undefined))
})
