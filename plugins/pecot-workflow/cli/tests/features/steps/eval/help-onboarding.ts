/* eslint-disable security/detect-non-literal-fs-filename -- パスはこのディレクトリの隣の support/ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { defineEvalContext } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'
import type { EvalSetup } from '../../../../../../../libs/scenario-runs/src/cucumber/eval/context.js'

const SUPPORT = path.resolve(import.meta.dirname, '../../support')
const TEMPLATES = path.resolve(import.meta.dirname, '../../../../templates/workflow')

function scaffold(name: string): string {
  return readFileSync(path.join(SUPPORT, 'scaffold', `${name}.sh`), 'utf8')
}

// 共通の clone とボードの応答を置き、その上に Scenario だけの mocks を重ねる
function exampleApp(setup: EvalSetup, ...mocks: readonly string[]): void {
  setup.addScaffold('common', scaffold('common'))
  setup.addMocks(path.join(SUPPORT, 'mocks'))
  for (const directory of mocks) setup.addMocks(path.join(SUPPORT, directory))
}

defineEvalContext(/^Issue #7 が #12 のマージ待ちで Blocked にある$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-d-prereq'))
})

defineEvalContext(/^PR #21 が #7 を閉じてマージされた$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-d-merge'))
})

defineEvalContext(/^作業ディレクトリが example-app の clone の親のディレクトリで、ボードの MCP の応答を mocks で返す$/, (setup) => {
  setup.addScaffold('d-outside', `mkdir -p example-app\ncd example-app\n${scaffold('common')}\ncd ..\n`)
  setup.addMocks(path.join(SUPPORT, 'mocks'))
})

defineEvalContext(/^Issue #11 は閉じてあり、そのカードは Archived の列にあって一覧に出ない$/, (setup) => {
  setup.addMocks(path.join(SUPPORT, 'mocks-d-reopen'))
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、pecot の設定が無い$/, (setup) => {
  exampleApp(setup, 'mocks-d-onboarding')
  setup.addScaffold('d-no-config', scaffold('d-no-config'))
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、pecot の設定が無く、新しいボードを作る応答を mocks で返す$/, (setup) => {
  exampleApp(setup, 'mocks-d-onboarding', 'mocks-d-create')
  setup.addScaffold('d-no-config', scaffold('d-no-config'))
  setup.addScaffold('d-stale-templates', scaffold('d-stale-templates'))
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、pecot の設定が無く、兄弟のリポに同じプロジェクトの設定がある$/, (setup) => {
  exampleApp(setup, 'mocks-d-onboarding')
  setup.addScaffold('d-sibling', scaffold('d-sibling'))
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、ボードの設定にリポが登録されていない$/, (setup) => {
  exampleApp(setup, 'mocks-d-onboarding')
  setup.addScaffold('d-no-repo', scaffold('d-no-repo'))
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、ボードの設定にリポが登録されていて、自動レビューのワークフローが無い$/, (setup) => {
  exampleApp(setup, 'mocks-d-onboarding', 'mocks-d-commit')
})

defineEvalContext(/^作業ディレクトリが example-org\/example-app の clone で、npx で動く古い pecot-github-ops\.yml が main にある$/, (setup) => {
  exampleApp(setup, 'mocks-d-onboarding', 'mocks-d-commit')
  setup.addScaffold('d-stale-templates', scaffold('d-stale-templates'))
})

// 配布する最新の pecot-github-ops.yml を、main に置く
defineEvalContext(/^最新の pecot-github-ops\.yml が main にある$/, (setup) => {
  const template = readFileSync(path.join(TEMPLATES, 'pecot-github-ops.yml'), 'utf8')
  const script = [
    'mkdir -p .github/workflows',
    'cat > .github/workflows/pecot-github-ops.yml <<\'TEMPLATE_EOF\'',
    template.trimEnd(),
    'TEMPLATE_EOF',
    'git add --all',
    'git commit -q -m \'chore: pecot github-ops の雛形を置く\'',
    'git push -q origin main',
    '',
  ].join('\n')
  setup.addScaffold('d-current-github-ops', script)
})
