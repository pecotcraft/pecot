/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { evalResult, evalSummary } from '../../src/domain/eval-case.js'
import { evalOutcome } from '../../src/domain/eval-output.js'
import type { EvalSummary, Result } from '../../src/domain/record.js'
import { copyPlugin } from '../../src/infra/copy-plugin.js'
import { runPluginEval } from '../../src/infra/plugin-eval.js'
import type { FeatureRunWorld } from './world.js'

/**
claude のテストダブルが記録した、評価の起動の内容
*/
export interface EvalLog {
  readonly arguments: readonly string[]
  readonly tmpdir: string
  readonly tmpdirExists: boolean
  readonly pathHead: string
  readonly hasGh: boolean
  // 評価の中で gh api を実行した結果。応答を用意していなければ実行しない
  readonly ghOutput: string | null
  readonly ghMocksFixture: string | null
  // 渡されたプラグインの w-pr の SKILL.md
  readonly skill: string | null
}

/**
w-pr の eval の実行の、用意した状態と結果
*/
export interface EvalRun {
  readonly home: string
  // XDG_CACHE_HOME。undefined なら設定しない
  xdgCacheHome?: string
  // 応答のディレクトリ
  ghMocks?: string
  // 評価の回ごとの合否
  passes: readonly boolean[]
  // プラグインを変更したリポ
  repository?: string
  log?: EvalLog
  result?: Result
  summary?: EvalSummary
}

const runs = new WeakMap<FeatureRunWorld, EvalRun>()

export function evalRunOf(world: FeatureRunWorld): EvalRun {
  const found = runs.get(world)
  if (found !== undefined) return found
  const created: EvalRun = { home: path.join(world.runDirectory, 'home'), passes: [true, true, true] }
  mkdirSync(created.home, { recursive: true })
  runs.set(world, created)
  return created
}

export function hasEvalRun(world: FeatureRunWorld): boolean {
  return runs.has(world)
}

export function evalLogOf(world: FeatureRunWorld): EvalLog {
  const { log } = evalRunOf(world)
  if (log === undefined) throw new Error('claude が起動されていません')
  return log
}

const EVAL_CASE = 'w-pr'

/**
評価の中の gh api が取得する PR
*/
export const EVAL_PULL = 'repos/example-org/example-app/pulls/21'

// 起動された内容を logFile に書き、評価の結果を --json のファイルに書く claude のテストダブル
function fakeClaude(logFile: string, passes: readonly boolean[]): string {
  return `#!/usr/bin/env node
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const arguments_ = process.argv.slice(2)
const readIfExists = file => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null
const pathHead = (process.env.PATH ?? '').split(path.delimiter)[0]
const mocks = process.env.EVAL_GH_MOCKS
let ghOutput = null
if (mocks !== undefined) {
  try {
    ghOutput = execFileSync('gh', ['api', '--hostname', 'github.com', ${JSON.stringify(EVAL_PULL)}], { encoding: 'utf8' })
  }
  catch (error) {
    ghOutput = String(error.stderr ?? error.message)
  }
}
fs.writeFileSync(${JSON.stringify(logFile)}, JSON.stringify({
  arguments: arguments_,
  tmpdir: process.env.TMPDIR,
  tmpdirExists: fs.existsSync(process.env.TMPDIR),
  pathHead,
  hasGh: fs.existsSync(path.join(pathHead, 'gh')),
  ghOutput,
  ghMocksFixture: mocks === undefined ? null : readIfExists(path.join(mocks, 'fixtures', 'gh-api', ${JSON.stringify(`${EVAL_PULL}.json`)})),
  skill: readIfExists(path.join(arguments_[2], 'skills', 'w-pr', 'SKILL.md')),
}))
const runs = ${JSON.stringify(passes)}.map(passed => ({ score: passed ? 1 : 0, passed, error: null, graders: [{ name: 'then-1', passed }] }))
const score = runs.filter(run => run.passed).length / runs.length
fs.writeFileSync(arguments_[arguments_.indexOf('--json') + 1], JSON.stringify({
  partial: false,
  startedAt: '2026-12-14T00:00:00.000Z',
  cases: [{ name: arguments_[arguments_.indexOf('--case') + 1], arms: { with: runs }, aggregates: { score } }],
}))
`
}

function isEvalLog(value: unknown): value is EvalLog {
  return typeof value === 'object' && value !== null
    && 'arguments' in value && Array.isArray(value.arguments)
    && 'tmpdir' in value && typeof value.tmpdir === 'string'
    && 'pathHead' in value && typeof value.pathHead === 'string'
}

function withEnvironment(changes: Readonly<Record<string, string | undefined>>, run: () => void): void {
  const saved: Record<string, string | undefined> = Object.fromEntries(Object.keys(changes).map(key => [key, Reflect.get<NodeJS.ProcessEnv, string>(process.env, key)]))
  const apply = (values: Readonly<Record<string, string | undefined>>): void => {
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined) Reflect.deleteProperty(process.env, key)
      else Reflect.set(process.env, key, value)
    }
  }
  apply(changes)
  try {
    run()
  }
  finally {
    apply(saved)
  }
}

/**
実物の gh の代わりに PATH の後ろに置き、呼び出されたら記録する実行ファイルのディレクトリを作る
*/
export function realGhStandIn(world: FeatureRunWorld): string {
  const directory = path.join(world.runDirectory, 'real-gh')
  mkdirSync(directory, { recursive: true })
  const log = path.join(directory, 'called')
  writeFileSync(path.join(directory, 'gh'), `#!/usr/bin/env bash\necho "$@" >> ${JSON.stringify(log)}\nexit 0\n`)
  chmodSync(path.join(directory, 'gh'), 0o755)
  return directory
}

export function isRealGhCalled(world: FeatureRunWorld): boolean {
  return existsSync(path.join(world.runDirectory, 'real-gh', 'called'))
}

/**
test-features-eval が w-pr の eval で呼び出す処理を、claude のテストダブルにつないで実行する
*/
export function runPrEval(world: FeatureRunWorld): void {
  const state = evalRunOf(world)
  const logFile = path.join(world.runDirectory, 'claude-log.json')
  const output = path.join(world.runDirectory, 'eval.json')
  mkdirSync(world.fakeBin, { recursive: true })
  writeFileSync(path.join(world.fakeBin, 'claude'), fakeClaude(logFile, state.passes))
  chmodSync(path.join(world.fakeBin, 'claude'), 0o755)
  const pluginCopy = state.repository === undefined
    ? '/run/pecot-workflow'
    : copyPlugin({ repoRoot: state.repository, name: 'pecot-workflow', runDirectory: path.join(world.runDirectory, 'run') })
  withEnvironment({
    HOME: state.home,
    XDG_CACHE_HOME: state.xdgCacheHome,
    TMPDIR: '/tmp',
    PATH: [world.fakeBin, ...state.ghMocks === undefined ? [] : [realGhStandIn(world)], process.env['PATH'] ?? ''].join(path.delimiter),
  }, () => {
    runPluginEval({
      pluginCopy,
      evalDirectory: 'scenario-eval',
      caseName: EVAL_CASE,
      allowedTools: [],
      scaffold: false,
      output,
      cwd: world.runDirectory,
      ...state.ghMocks !== undefined && { ghMocks: state.ghMocks },
    }, () => {
      const outcome = evalOutcome(JSON.parse(readFileSync(output, 'utf8')), EVAL_CASE)
      state.result = evalResult(outcome)
      // eslint-disable-next-line unicorn/no-null -- 前の記録が無いときは JSON の null（data-model）
      state.summary = evalSummary(outcome, null)
    })
  })
  const parsed: unknown = JSON.parse(readFileSync(logFile, 'utf8'))
  if (!isEvalLog(parsed)) throw new TypeError(`claude のテストダブルのログの形ではありません: ${logFile}`)
  state.log = parsed
  world.attach(JSON.stringify(parsed, undefined, 2), { mediaType: 'application/json', fileName: '評価の起動の内容' })
}
