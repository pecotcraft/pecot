/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { After, setDefaultTimeout, Status } from '@cucumber/cucumber'

import { recordEval } from '../../commands.js'
import { allowedTools, EVAL_THRESHOLD, evalCaseFiles, executionLimits } from '../../domain/eval-case.js'
import { evalOutcome } from '../../domain/eval-output.js'
import { scenarioIdOf } from '../../domain/projects.js'
import type { HistorySkill } from '../../domain/eval-case.js'
import type { EvalOutcome } from '../../domain/eval-output.js'
import { readJsonFile } from '../../infra/files.js'
import { runPluginEval } from '../../infra/plugin-eval.js'
import { REPO_ROOT, repositoryFeature } from '../run-directory.js'
import type { EvalWorld } from './world.js'

// claude plugin eval は 3 回の実行と採点で数十分を要する
setDefaultTimeout(120 * 60 * 1000)

const EVAL_DIRECTORY = 'scenario-eval'

// 前のやりとりで読み込むスキルの本文は、子が読み込むプラグインの写しから取る
function historySkills(world: EvalWorld, pluginPath: string): Map<string, HistorySkill> {
  const skills = new Map<string, HistorySkill>()
  for (const turn of world.history) {
    if (turn.skill === undefined) continue
    const directory = path.join(pluginPath, 'skills', turn.skill.name.split(':').at(-1) ?? '')
    const text = readFileSync(path.join(directory, 'SKILL.md'), 'utf8')
    skills.set(turn.skill.name, { directory, body: text.replace(/^---\n[\s\S]*?\n---\n/, '').trimStart() })
  }
  return skills
}

function writeCase(world: EvalWorld, plugin: { readonly name: string, readonly path: string }, caseName: string): void {
  const evalDirectory = path.join(plugin.path, EVAL_DIRECTORY)
  const files = evalCaseFiles({
    name: caseName,
    request: world.request ?? '',
    givens: world.givens,
    outcomes: world.outcomes,
    scaffolds: world.scaffolds,
    mocks: world.mocks,
    systemPrompts: world.systemPrompts,
    limits: executionLimits(plugin.name),
    history: world.history,
    historySkills: historySkills(world, plugin.path),
  })
  for (const [file, content] of files) {
    const target = path.join(evalDirectory, caseName, file)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
  mkdirSync(path.join(evalDirectory, 'mocks'), { recursive: true })
  for (const directory of world.mockDirectories) cpSync(directory, path.join(evalDirectory, 'mocks'), { recursive: true })
}

After({ name: 'claude plugin eval で判定する', tags: '@eval' }, function (this: EvalWorld, { pickle, result }) {
  // step で失敗した Scenario は、ケースの材料がそろっていない
  if (result?.status !== Status.PASSED) return
  const [plugin, ...others] = this.pluginCopies
  if (plugin === undefined || others.length > 0) throw new Error('@eval の Scenario は、プラグインを読み込む Given を 1 つ持ちます')
  if (this.request === undefined) throw new Error('@eval の Scenario には、依頼の文のある When が要ります')
  if (this.outcomes.length === 0) throw new Error('@eval の Scenario には、採点の基準の Then が要ります')
  const id = scenarioIdOf(pickle.tags.map(tag => tag.name))
  if (id === undefined) throw new Error('@eval の Scenario には、シナリオの識別子のタグが要ります')
  const caseName = path.basename(pickle.uri, '.feature')
  writeCase(this, plugin, caseName)
  const output = path.join(this.runDirectory, 'eval.json')
  let outcome: EvalOutcome | undefined
  runPluginEval({
    pluginCopy: plugin.path,
    evalDirectory: EVAL_DIRECTORY,
    caseName,
    allowedTools: allowedTools(plugin.name),
    scaffold: this.scaffolds.length > 0,
    output,
    cwd: this.runDirectory,
    ghMocks: path.join(plugin.path, EVAL_DIRECTORY, 'mocks', 'github'),
  }, (status) => {
    if (!existsSync(output)) throw new Error(`claude plugin eval が --json の出力を書いていません（終了コード ${String(status)}）`)
    outcome = evalOutcome(readJsonFile(output), caseName)
    // 子の TMPDIR は消えるので、調べ直せるように trace を実行のディレクトリに残す
    mkdirSync(path.join(this.runDirectory, 'traces'), { recursive: true })
    for (const [index, trace] of outcome.tracePaths.entries()) {
      if (trace !== undefined && existsSync(trace)) cpSync(trace, path.join(this.runDirectory, 'traces', `with-${String(index + 1)}.jsonl`))
    }
    const feature = repositoryFeature(pickle.uri)
    const record = feature === undefined
      ? undefined
      : recordEval({ repositoryRoot: REPO_ROOT, feature, id, outcome, executedAt: this.startedAt })
    if (record !== undefined) this.attach(JSON.stringify(record, undefined, 2), { mediaType: 'application/json', fileName: '実行の記録' })
  })
  if (outcome === undefined) throw new Error('claude plugin eval の出力を読めませんでした')
  if (outcome.passRate < EVAL_THRESHOLD) {
    throw new Error(`score ${String(outcome.passRate)}・閾値 ${String(EVAL_THRESHOLD)} に届きません`)
  }
})
