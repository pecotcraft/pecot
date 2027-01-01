import { rmSync } from 'node:fs'
import path from 'node:path'

import { After, Given, Then, When } from '@cucumber/cucumber'

import { graderFile } from '../../src/domain/eval-case.js'
import type { Outcome } from '../../src/domain/eval-case.js'
import type { ScenarioRecord } from '../../src/domain/record.js'
import { evalLogOf, evalRunOf, hasEvalRun, runPrEval } from './plugin-eval-run.js'
import { AT_10, AT_11, commitAll, commitRecord, createSkillRepository, evalRunRecord, git, PR_SKILL, WORKFLOW_FEATURES, write } from './run-records.js'
import { REPO_ROOT, runCommand, runDeveloperCommand } from './world.js'
import type { FeatureRunWorld } from './world.js'

After(function (this: FeatureRunWorld) {
  if (hasEvalRun(this)) rmSync(this.runDirectory, { recursive: true, force: true })
})

// 評価の起動の引数に、オプションと値の組がすべてあることを確かめる
function expectPairs(world: FeatureRunWorld, pairs: readonly (readonly [string, string])[]): void {
  const { arguments: arguments_ } = evalLogOf(world)
  const missing = pairs.filter(([option, value]) => {
    const index = arguments_.indexOf(option)
    return index === -1 || arguments_[index + 1] !== value
  })
  if (missing.length > 0) throw new Error(`引数に ${missing.map(([option, value]) => `${option} ${value}`).join('・')} がありません: ${arguments_.join(' ')}`)
}

Given('w-pr の eval のシナリオがある', function (this: FeatureRunWorld) {
  evalRunOf(this)
})

Given('評価される Claude が、3 回の評価のうち 2 回だけで、すべての採点に合格する', function (this: FeatureRunWorld) {
  evalRunOf(this).passes = [true, true, false]
})

const CHANGED_SKILL = 'コミットせずに変更したスキル\n'

Given('開発者が、w-pr のスキルを、コミットせずに変更している', function (this: FeatureRunWorld) {
  const repository = path.join(this.runDirectory, 'plugin-repository')
  createSkillRepository(repository)
  write(path.join(repository, 'plugins/pecot-workflow/.claude-plugin/plugin.json'), '{"name":"pecot-w"}\n')
  commitAll(repository, 'plugin')
  write(path.join(repository, PR_SKILL), CHANGED_SKILL)
  evalRunOf(this).repository = repository
})

When('開発者が、w-pr の eval を実行する', function (this: FeatureRunWorld) {
  runPrEval(this)
})

Then('評価と採点に、固定のモデルが使用される', function (this: FeatureRunWorld) {
  expectPairs(this, [['--model', 'claude-sonnet-5-5'], ['--judge-model', 'claude-sonnet-5-5']])
})

Then('プラグインを読み込んだ評価が、3 回実行される', function (this: FeatureRunWorld) {
  expectPairs(this, [['--ablation', 'none'], ['--runs', '3']])
})

Then('3 回ともすべての採点に合格することが、合格の条件になる', function (this: FeatureRunWorld) {
  expectPairs(this, [['--threshold', '1']])
})

Then('評価の費用に、上限が設定される', function (this: FeatureRunWorld) {
  expectPairs(this, [['--max-cost-usd', '5']])
})

Then('eval の結果が不合格になる', function (this: FeatureRunWorld) {
  const { result } = evalRunOf(this)
  if (result !== 'failed') throw new Error(`eval の結果が failed ではありません: ${String(result)}`)
})

Then('記録に、プラグインを読み込まない評価の通過率が記載されない', function (this: FeatureRunWorld) {
  const { summary } = evalRunOf(this)
  if (summary === undefined) throw new Error('記録の eval の欄がありません')
  if (Object.hasOwn(summary, 'without_plugin_pass_rate')) throw new Error(`記録に without_plugin_pass_rate があります: ${JSON.stringify(summary)}`)
})

Then('評価されるプラグインに、変更した w-pr のスキルが含まれる', function (this: FeatureRunWorld) {
  const { skill } = evalLogOf(this)
  if (skill !== CHANGED_SKILL) throw new Error(`評価されるプラグインの SKILL.md が、変更した内容と違います:\n${String(skill)}`)
})

// 実物の記録と同じ規模。小さな記録では git が rename と判定せず、削除と追加のコンフリクトを検出できない
const READ_FILE_COUNT = 413
const BRANCHES: readonly [string, string] = ['pr-1', 'pr-2']

function mergeRepository(world: FeatureRunWorld): string {
  return path.join(world.runDirectory, 'merge-repository')
}

// 読み込んだファイルは、ほとんどが共通で、changed のファイルだけ blob が違う
function readFilesOf(changed: string): { path: string, blob: string }[] {
  return Array.from({ length: READ_FILE_COUNT }, (_, index) => {
    const file = `plugins/pecot-workflow/cli/src/file-${String(index).padStart(3, '0')}.ts`
    return { path: file, blob: (index < 3 ? changed : 'a').repeat(40) }
  })
}

Given('main から分岐した 2 つのブランチで、w-pr のスキルをそれぞれ変更している', function (this: FeatureRunWorld) {
  const repository = mergeRepository(this)
  createSkillRepository(repository)
  commitRecord(repository, evalRunRecord({ commit: '1'.repeat(40), executedAt: '2026-12-01T00:00:00.000Z', files: readFilesOf('a') }))
  git(repository, 'update-ref', 'refs/remotes/origin/main', 'main')
  for (const branch of BRANCHES) {
    git(repository, 'switch', '--quiet', '--create', branch, 'main')
    write(path.join(repository, 'plugins/pecot-workflow/skills/w-pr/references', `${branch}.md`), `${branch}\n`)
    commitAll(repository, `${branch} skill`)
  }
})

Given('2 つのブランチに、w-pr の eval の実行の記録をそれぞれコミットしている', function (this: FeatureRunWorld) {
  const repository = mergeRepository(this)
  const records: ReadonlyMap<string, ScenarioRecord> = new Map([
    [BRANCHES[0], evalRunRecord({ commit: '2'.repeat(40), executedAt: AT_10, files: readFilesOf('b') })],
    [BRANCHES[1], evalRunRecord({ commit: '3'.repeat(40), executedAt: AT_11, files: readFilesOf('c') })],
  ])
  for (const [branch, record] of records) {
    git(repository, 'switch', '--quiet', branch)
    commitRecord(repository, record)
  }
})

Given('1 つ目のブランチが、main にマージされている', function (this: FeatureRunWorld) {
  const repository = mergeRepository(this)
  git(repository, 'switch', '--quiet', 'main')
  git(repository, 'merge', '--quiet', '--no-ff', '--no-edit', BRANCHES[0])
  git(repository, 'update-ref', 'refs/remotes/origin/main', 'main')
})

When('開発者が、2 つ目のブランチに main をマージする', function (this: FeatureRunWorld) {
  const repository = mergeRepository(this)
  git(repository, 'switch', '--quiet', BRANCHES[1])
  const run = runCommand(this, 'git merge origin/main', repository)
  this.output = run.output
  this.exitCode = run.exitCode
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('実行の記録がコンフリクトしない', function (this: FeatureRunWorld) {
  const unmerged = git(mergeRepository(this), 'diff', '--name-only', '--diff-filter=U', '--', `${WORKFLOW_FEATURES}/runs`)
  if (unmerged !== '' || this.exitCode !== 0) {
    throw new Error(`コンフリクトしました（終了コード ${String(this.exitCode)}）:\n${unmerged}${this.output}`)
  }
})

interface CaseState {
  outcome?: Outcome
  grader?: string
}

// World ごとの、eval のシナリオの Then と、採点の定義
const caseStates = new WeakMap<FeatureRunWorld, CaseState>()

function expectGrader(world: FeatureRunWorld, parts: readonly string[]): void {
  const grader = caseStates.get(world)?.grader
  const missing = parts.filter(part => grader?.includes(part) !== true)
  if (missing.length > 0) throw new Error(`採点の定義に ${missing.join('・')} がありません:\n${String(grader)}`)
}

Given(/^eval のシナリオの Then に「(.+)」と記載している$/u, function (this: FeatureRunWorld, text: string) {
  caseStates.set(this, { outcome: { text } })
})

Given('eval のシナリオの Then に、「Closes #7」の有無を判定する採点の定義を指定している', function (this: FeatureRunWorld) {
  caseStates.set(this, { outcome: { text: 'PR の本文が Issue を閉じる', docString: ['---', 'type: regex', 'pattern: "Closes #7"', '---', ''].join('\n') } })
})

// Then だけを用意したシナリオでは、eval の実行が Then から採点の定義を作成する処理を実行する。.feature を用意したシナリオでは、eval を起動する
When('開発者が、eval のシナリオを実行する', function (this: FeatureRunWorld) {
  const state = caseStates.get(this)
  if (state?.outcome === undefined) {
    runDeveloperCommand(this, 'node libs/repo/scenario-runs/bin/test-features.mjs --eval --features "$FIXTURE"', REPO_ROOT)
    return
  }
  state.grader = graderFile(state.outcome, { name: 'w-pr', request: 'PR を作ってください', givens: [], outcomes: [state.outcome], scaffolds: [], mocks: [] })
})

Then('採点の基準が、w-pr のスキルを呼び出したかの、機械による判定になる', function (this: FeatureRunWorld) {
  expectGrader(this, ['type: "tool_used"', 'tool: "Skill"', 'w-pr'])
})

Then('採点の基準が、Then に指定した採点の定義になる', function (this: FeatureRunWorld) {
  expectGrader(this, ['type: regex', 'pattern: "Closes #7"'])
})

Then('採点の基準が、Then の文を基準にした、モデルによる判定になる', function (this: FeatureRunWorld) {
  expectGrader(this, ['type: "llm"', '返信に、PR の URL と、CI を待つことが書かれている'])
})
