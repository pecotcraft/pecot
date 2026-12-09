import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

interface PlannedScenario {
  readonly summary: string
  readonly feature: string
  readonly file: string
  readonly title: string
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
    title: 'pecot の使い方を尋ねると、w-help スキルが呼び出される',
    givens: ['利用者がクラウドのスレッドで pecot-workflow を読み込んでいる', '流す先に手元のディレクトリを使う'],
    when: '利用者が次の依頼を送る',
    input: 'pecot の使い方を教えてください',
  }],
  ['out.csv の 1 行目が列の見出しになる', {
    summary: '`mytool export --format csv` で、表計算ソフトで開ける CSV を書き出せるようにする',
    feature: 'mytool export',
    file: 'tests/features/export-csv.feature',
    title: 'CSV を指定すると、列の見出しを 1 行目に書き出す',
    givens: ['利用者が手元の端末で mytool を使っている', '流す先に手元のディレクトリを使う'],
    when: '利用者が次のコマンドを実行する',
    input: 'mytool export --format csv > out.csv',
  }],
])

function planMarkdown(scenario: PlannedScenario, then: string): string {
  return [
    '## Plan',
    '',
    scenario.summary,
    '',
    '### Context',
    '',
    'Issue #7 の依頼による変更です。',
    '',
    '### Scenarios',
    '',
    '合意したシナリオは 1 つ。',
    '',
    '<details>',
    '<summary align="right">詳細はこちら</summary>',
    '',
    `シナリオ 1（自動テスト、e2e）。\`${scenario.file}\``,
    '',
    '```gherkin',
    '@e2e',
    `Feature: ${scenario.feature}`,
    '',
    `  Scenario: ${scenario.title}`,
    ...scenario.givens.map((given, index) => `    ${index === 0 ? 'Given' : 'And'} ${given}`),
    `    When ${scenario.when}`,
    '      """',
    `      ${scenario.input}`,
    '      """',
    `    Then ${then}`,
    '```',
    '',
    '</details>',
    '',
    '### Approach',
    '',
    'シナリオ 1 のテストを先に commit し、実装でパスさせる。',
    '',
    '### Files',
    '',
    `- \`${scenario.file}\`（新規）`,
    '',
    '### Notes',
    '',
    'なし',
    '',
  ].join('\n')
}

defineEvalContext(/^計画の Scenario の 1 つが「(.+)」を Then に持ち、@eval のタグが無い$/, (setup, [then = '']) => {
  const scenario = SCENARIOS.get(then)
  if (scenario === undefined) throw new Error(`この Then の文を持つ計画の例がありません: ${then}`)
  const script = ['mkdir -p .pecot/work/7', 'cat > .pecot/work/7/plan.md <<\'PLAN\'', planMarkdown(scenario, then), 'PLAN', ''].join('\n')
  setup.addScaffold('plan', script)
})
