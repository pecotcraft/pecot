import { readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { evalResult, evalSummary, graderFile } from '../../src/domain/eval-case.js'
import type { Outcome } from '../../src/domain/eval-case.js'
import type { EvalOutcome } from '../../src/domain/eval-output.js'
import type { EvalSummary, Result } from '../../src/domain/record.js'
import { copyPlugin } from '../../src/infra/copy-plugin.js'
import { pluginEvalArguments } from '../../src/infra/plugin-eval.js'
import { AT_10, AT_11, commitAll, commitRecord, createSkillRepository, evalRunRecord, git, PR_SKILL, WORKFLOW_FEATURES, write } from './run-records.js'
import { runCommand } from './world.js'
import type { FeatureRunWorld } from './world.js'

interface EvalState {
  outcome?: EvalOutcome
  arguments_: readonly string[]
  result?: Result
  summary?: EvalSummary
}

const states = new WeakMap<FeatureRunWorld, EvalState>()

function stateOf(world: FeatureRunWorld): EvalState {
  const found = states.get(world)
  if (found !== undefined) return found
  const created: EvalState = { arguments_: [] }
  states.set(world, created)
  return created
}

function hasPair(arguments_: readonly string[], option: string, value: string): boolean {
  const index = arguments_.indexOf(option)
  return index !== -1 && arguments_[index + 1] === value
}

function expectPairs(world: FeatureRunWorld, pairs: readonly (readonly [string, string])[]): void {
  const { arguments_ } = stateOf(world)
  const missing = pairs.filter(([option, value]) => !hasPair(arguments_, option, value))
  if (missing.length > 0) throw new Error(`引数に ${missing.map(([option, value]) => `${option} ${value}`).join('・')} がありません: ${arguments_.join(' ')}`)
}

Given('@eval の Scenario が 1 つ選ばれる', function (this: FeatureRunWorld) {
  stateOf(this)
})

Given('`claude plugin eval` が 3 回のうち 2 回の合格を返す', function (this: FeatureRunWorld) {
  stateOf(this).outcome = { runs: 3, passRate: 2 / 3, tracePaths: [undefined, undefined, undefined], startedAt: '2026-12-14T00:00:00.000Z' }
})

// claude plugin eval の結果があれば、その結果を記録にする。無ければ claude plugin eval に渡す引数を求める
When('開発者が次のコマンドで w-pr の @eval を判定する', function (this: FeatureRunWorld, block: string) {
  if (!/^pnpm exec nx run [\w-]+:test-features-eval -- \S+\.feature:\d+$/u.test(block.trim())) throw new Error(`pnpm exec nx run <p>:test-features-eval -- <feature>:<line> ではありません: ${block}`)
  const state = stateOf(this)
  if (state.outcome !== undefined) {
    state.result = evalResult(state.outcome)
    // eslint-disable-next-line unicorn/no-null -- 前の記録が無いときは JSON の null（data-model）
    state.summary = evalSummary(state.outcome, null)
    return
  }
  state.arguments_ = pluginEvalArguments({
    pluginCopy: '/run/pecot-workflow',
    evalDirectory: 'scenario-eval',
    caseName: 'w-pr',
    allowedTools: [],
    scaffold: false,
    output: '/run/eval.json',
    cwd: '/run',
  })
})

Then('`claude plugin eval` の引数に `--model claude-sonnet-5-5` と `--judge-model claude-sonnet-5-5` がある', function (this: FeatureRunWorld) {
  expectPairs(this, [['--model', 'claude-sonnet-5-5'], ['--judge-model', 'claude-sonnet-5-5']])
})

Then('`claude plugin eval` の引数に `--ablation none`・`--runs 3`・`--threshold 1` がある', function (this: FeatureRunWorld) {
  expectPairs(this, [['--ablation', 'none'], ['--runs', '3'], ['--threshold', '1']])
})

Then('`claude plugin eval` の引数に `--max-cost-usd 5` がある', function (this: FeatureRunWorld) {
  expectPairs(this, [['--max-cost-usd', '5']])
})

Then('記録の結果が failed になる', function (this: FeatureRunWorld) {
  const { result } = stateOf(this)
  if (result !== 'failed') throw new Error(`記録の結果が failed ではありません: ${String(result)}`)
})

Then('記録に `without_plugin_pass_rate` の欄が無い', function (this: FeatureRunWorld) {
  const { summary } = stateOf(this)
  if (summary === undefined) throw new Error('記録の eval の欄がありません')
  if (Object.hasOwn(summary, 'without_plugin_pass_rate')) throw new Error(`記録に without_plugin_pass_rate があります: ${JSON.stringify(summary)}`)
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

Given('main から作成した 2 つのブランチが、どちらも w-pr のスキルを変更し、w-pr の @eval の記録を commit している', function (this: FeatureRunWorld) {
  const repository = mergeRepository(this)
  createSkillRepository(repository)
  commitRecord(repository, evalRunRecord({ commit: '1'.repeat(40), executedAt: '2026-12-01T00:00:00.000Z', files: readFilesOf('a') }))
  git(repository, 'update-ref', 'refs/remotes/origin/main', 'main')
  const records = [
    evalRunRecord({ commit: '2'.repeat(40), executedAt: AT_10, files: readFilesOf('b') }),
    evalRunRecord({ commit: '3'.repeat(40), executedAt: AT_11, files: readFilesOf('c') }),
  ]
  for (const [index, branch] of BRANCHES.entries()) {
    const record = records.at(index)
    if (record === undefined) throw new Error(`${branch} の記録がありません`)
    git(repository, 'switch', '--quiet', '--create', branch, 'main')
    write(path.join(repository, 'plugins/pecot-workflow/skills/w-pr/references', `${branch}.md`), `${branch}\n`)
    commitAll(repository, `${branch} skill`)
    commitRecord(repository, record)
  }
})

Given('1 つ目のブランチが main にマージされている', function (this: FeatureRunWorld) {
  const repository = mergeRepository(this)
  git(repository, 'switch', '--quiet', 'main')
  git(repository, 'merge', '--quiet', '--no-ff', '--no-edit', BRANCHES[0])
  git(repository, 'update-ref', 'refs/remotes/origin/main', 'main')
})

When('開発者が 2 つ目のブランチで次のコマンドを実行する', function (this: FeatureRunWorld, command: string) {
  const repository = mergeRepository(this)
  git(repository, 'switch', '--quiet', BRANCHES[1])
  const run = runCommand(this, command, repository)
  this.output = run.output
  this.exitCode = run.exitCode
  this.attach(this.output, { mediaType: 'text/plain', fileName: 'コマンドの出力' })
})

Then('`features\\/runs\\/` の下のファイルはコンフリクトしない', function (this: FeatureRunWorld) {
  const unmerged = git(mergeRepository(this), 'diff', '--name-only', '--diff-filter=U', '--', `${WORKFLOW_FEATURES}/runs`)
  if (unmerged !== '' || this.exitCode !== 0) {
    throw new Error(`コンフリクトしました（終了コード ${String(this.exitCode)}）:\n${unmerged}${this.output}`)
  }
})

interface CaseState {
  outcome?: Outcome
  grader?: string
  repository?: string
  copy?: string
}

const caseStates = new WeakMap<FeatureRunWorld, CaseState>()

function caseOf(world: FeatureRunWorld): CaseState {
  const found = caseStates.get(world)
  if (found !== undefined) return found
  const created: CaseState = {}
  caseStates.set(world, created)
  return created
}

const CHANGED_SKILL = '作業ツリーで変更したスキル\n'

function expectGrader(world: FeatureRunWorld, parts: readonly string[]): void {
  const { grader } = caseOf(world)
  const missing = parts.filter(part => grader?.includes(part) !== true)
  if (missing.length > 0) throw new Error(`採点の定義に ${missing.join('・')} がありません:\n${String(grader)}`)
}

Given(/^eval のシナリオの Then に「(.+)」と記載している$/u, function (this: FeatureRunWorld, text: string) {
  caseOf(this).outcome = { text }
})

Given('eval のシナリオの Then に、正規表現 `Closes #7` の採点の定義を付けている', function (this: FeatureRunWorld) {
  caseOf(this).outcome = { text: 'PR の本文が Issue を閉じる', docString: ['---', 'type: regex', 'pattern: "Closes #7"', '---', ''].join('\n') }
})

Given('作業ツリーで、w-pr の SKILL.md を、コミットせずに変更している', function (this: FeatureRunWorld) {
  const repository = path.join(this.runDirectory, 'plugin-repository')
  createSkillRepository(repository)
  write(path.join(repository, 'plugins/pecot-workflow/.claude-plugin/plugin.json'), '{"name":"pecot-w"}\n')
  commitAll(repository, 'plugin')
  write(path.join(repository, PR_SKILL), CHANGED_SKILL)
  caseOf(this).repository = repository
})

// doc string のコマンドの代わりに、コマンドが Then から採点の定義を作成する処理を実行する
When('開発者が次のコマンドで eval を実行し、採点の基準を求める', function (this: FeatureRunWorld, command: string) {
  if (!command.includes('test-features.mjs --eval')) throw new Error(`eval のコマンドではありません: ${command}`)
  const state = caseOf(this)
  if (state.outcome === undefined) throw new Error('先に、eval のシナリオの Then を用意してください')
  state.grader = graderFile(state.outcome, { name: 'w-pr', request: 'PR を作ってください', givens: [], outcomes: [state.outcome], scaffolds: [], mocks: [] })
})

// doc string のコマンドの代わりに、コマンドが claude plugin eval に渡すプラグインを用意する処理を実行する
When('開発者が次のコマンドで w-pr の eval を実行し、プラグインを読み込む', function (this: FeatureRunWorld, command: string) {
  if (!command.includes(':test-features-eval')) throw new Error(`eval のコマンドではありません: ${command}`)
  const state = caseOf(this)
  if (state.repository === undefined) throw new Error('先に、作業ツリーのプラグインを用意してください')
  state.copy = copyPlugin({ repoRoot: state.repository, name: 'pecot-workflow', runDirectory: path.join(this.runDirectory, 'run') })
})

Then('採点の基準は、Skill ツールで w-pr を呼び出したかを確かめる機械の採点になる', function (this: FeatureRunWorld) {
  expectGrader(this, ['type: "tool_used"', 'tool: "Skill"', 'w-pr'])
})

Then('採点の基準は、Then に付けた正規表現の採点になる', function (this: FeatureRunWorld) {
  expectGrader(this, ['type: regex', 'pattern: "Closes #7"'])
})

Then('採点の基準は、Then の文を基準にしたモデルの採点になる', function (this: FeatureRunWorld) {
  expectGrader(this, ['type: "llm"', '返信に、PR の URL と、CI を待つことが書かれている'])
})

Then('`claude plugin eval` に渡すプラグインの SKILL.md が、作業ツリーの内容と一致する', function (this: FeatureRunWorld) {
  const { copy } = caseOf(this)
  if (copy === undefined) throw new Error('プラグインが用意されていません')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ
  const text = readFileSync(path.join(copy, 'skills/w-pr/SKILL.md'), 'utf8')
  if (text !== CHANGED_SKILL) throw new Error(`プラグインの SKILL.md が作業ツリーと違います:\n${text}`)
})
