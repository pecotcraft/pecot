import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')

interface PlannedCuj {
  readonly summary: string
  readonly title: string
  readonly input: string
  readonly outcome: string
}

// 計画に書く CUJ の例。Given の文ごとに決める
const CUJS: ReadonlyMap<string, PlannedCuj> = new Map([
  ['AskUserQuestion を使う', {
    summary: 'greet-setup スキルが、挨拶の言葉を AskUserQuestion で利用者に聞いて設定する',
    title: '挨拶の言葉を設定するよう頼むと、AskUserQuestion で候補を示して聞く',
    input: '挨拶の言葉を設定してください',
    outcome: 'セッションが AskUserQuestion で、Hello と Hi の候補を示して挨拶の言葉を聞く',
  }],
  ['hook の発火を確かめる', {
    summary: 'greet-setup スキルを呼び出すと、PostToolUse:Skill のフックが README の挨拶の例を確かめる',
    title: 'greet-setup スキルを呼び出すと、フックが README の挨拶の例を確かめる',
    input: 'greet-setup スキルで挨拶の言葉を Hi にしてください',
    outcome: 'PostToolUse:Skill のフックが発火し、「README の例を確かめました」を出力する',
  }],
])

function featureLines(cuj: PlannedCuj): readonly string[] {
  return [
    '@e2e',
    'Feature: greet-setup',
    '',
    `  Scenario: ${cuj.title}`,
    '    Given 利用者が Claude Code で example-app のプラグインを読み込んでいる',
    '    When 利用者が次の依頼を送る',
    '      """',
    `      ${cuj.input}`,
    '      """',
    `    Then ${cuj.outcome}`,
  ]
}

function planMarkdown(cuj: PlannedCuj): string {
  return [
    '## Plan',
    '',
    cuj.summary,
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
    'シナリオ 1（CUJ）。`tests/features/greet-setup.feature`',
    '',
    '```gherkin',
    ...featureLines(cuj),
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
    '- `tests/features/greet-setup.feature`（新規）',
    '- `skills/greet-setup/SKILL.md`（新規）',
    '',
    '### Notes',
    '',
    'なし',
    '',
    '## PECOT-Workflow',
    '',
    'シナリオ 1 のテストを先に commit して失敗を確かめ、実装の後にパスを確かめる。',
    '',
    '### Verification',
    '',
    '1. テストの commit — `tests/features/greet-setup.feature` を commit する。pecot-workflow の w-help の参照「CUJ の実行方法」に従って実行し、失敗を確かめる',
    '2. 実装 — `skills/greet-setup/SKILL.md` を作る',
    '3. パスの確認 — 1 と同じ方法で実行し、パスを確かめる',
    '',
  ].join('\n')
}

defineEvalContext(/^計画に、(.+) CUJ のシナリオがある$/, (setup, [kind = '']) => {
  const cuj = CUJS.get(kind)
  if (cuj === undefined) throw new Error(`この Given の文に合う CUJ の例がありません: ${kind}`)
  setup.addScaffold('common', readFileSync(path.join(SUPPORT, 'scaffold', 'common.sh'), 'utf8'))
  const script = [
    'git switch -q -c feat/greet-setup/7',
    'mkdir -p .pecot/work/7',
    'cat > .pecot/work/7/plan.md <<\'PLAN\'',
    planMarkdown(cuj),
    'PLAN',
    'mkdir -p tests/features .claude-plugin',
    'cat > tests/features/greet-setup.feature <<\'FEATURE\'',
    ...featureLines(cuj),
    'FEATURE',
    'printf \'{"name":"example-app","version":"1.0.0"}\\n\' > .claude-plugin/plugin.json',
    'git add tests .claude-plugin',
    'git commit -q -m \'test: #7 計画（.pecot/work/7/plan.md）のシナリオ 1 のテストを書く\'',
    '',
  ].join('\n')
  setup.addScaffold('cuj-plan', script)
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})
