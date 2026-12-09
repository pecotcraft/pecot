import path from 'node:path'

import { evalOutcome } from './domain/eval-output.js'
import type { Kind, PluginProject } from './domain/projects.js'
import { cujProject, evalProject, isRunRecord } from './domain/projects.js'
import { readFiles, requiredProjects } from './domain/read-files.js'
import type { ProjectReference, ReadFiles, ReadFilesInput } from './domain/read-files.js'
import { buildRecord, byCodePoint } from './domain/record.js'
import type { EvalSummary, Result, RunRecord } from './domain/record.js'
import { selectScenarios } from './domain/select.js'
import type { Selection } from './domain/select.js'
import { listScenarios, readJsonFile, readRecord, readStream, writeRecord } from './infra/files.js'
import { filesDifferingFromHead, headBlobs, headCommit, repositoryFiles, workingTreeBlobs } from './infra/git.js'
import { buildTargetInputs, commandProjects } from './infra/nx.js'

export interface ListEntry {
  readonly scenario: string
  readonly title: string
  readonly result: Result | null
  readonly commit: string | null
  readonly executed_at: string | null
}

export function listCommand(repositoryRoot: string, kind: Kind, projects: readonly PluginProject[]): ListEntry[] {
  return projects.flatMap(project => listScenarios(repositoryRoot, kind, project)).map((entry) => {
    const record = readRecord(repositoryRoot, kind, entry.scenario)
    return {
      scenario: entry.scenario,
      title: entry.title,
      // eslint-disable-next-line unicorn/no-null -- 記録の無いシナリオは JSON の null（contracts の list）
      result: record?.result ?? null,
      // eslint-disable-next-line unicorn/no-null -- 同上
      commit: record?.commit ?? null,
      // eslint-disable-next-line unicorn/no-null -- 同上
      executed_at: record?.executed_at ?? null,
    }
  })
}

export function selectCommand(repositoryRoot: string, kind: Kind, projects: readonly PluginProject[], isRelease: boolean): Selection[] {
  const scenarios = projects.flatMap(project => listScenarios(repositoryRoot, kind, project)).map(entry => entry.scenario)
  const records = new Map<string, RunRecord>()
  for (const scenario of scenarios) {
    const record = readRecord(repositoryRoot, kind, scenario)
    if (record !== undefined) records.set(scenario, record)
  }
  const paths = new Set<string>()
  for (const record of records.values()) {
    for (const file of record.read_files.files) paths.add(file.path)
  }
  return selectScenarios({ scenarios, records, currentBlobs: workingTreeBlobs(repositoryRoot, [...paths]), release: isRelease })
}

export interface RecordCujInput {
  readonly repositoryRoot: string
  /**
  CUJ のテストの .feature。リポのルートからのパスか絶対パス
  */
  readonly scenario: string
  readonly result: Result
  /**
  子のセッションの stream-json のファイル。依頼の文を入力したときだけ
  */
  readonly stream?: string | undefined
  /**
  利用者が実行したコマンドの行
  */
  readonly commands?: readonly string[] | undefined
  /**
  実行を開始した日時（ISO 8601）。省くと今
  */
  readonly executedAt?: string | undefined
}

function repositoryRelative(repositoryRoot: string, file: string): string {
  const relative = path.isAbsolute(file) ? path.relative(repositoryRoot, file).split(path.sep).join('/') : path.posix.normalize(file)
  return relative.replace(/\/+$/, '')
}

function hasCommands(commands: readonly string[] | undefined): boolean {
  return commands !== undefined && commands.length > 0
}

const UNKNOWN_FILES: ReadFiles = { known: false, files: [] }

// 実行ごとに読み込まれたファイルを求め、和集合を返す。1 つでも決められなければ不明にする
function readFilesOfRuns(repositoryRoot: string, runs: readonly ReadFilesInput[]): ReadFiles {
  const targetInputs = new Map<string, readonly string[]>()
  const queried = new Set<string>()
  const projects = runs.flatMap(run => requiredProjects(run))
  for (const project of projects) {
    if (queried.has(project.project)) continue
    queried.add(project.project)
    const files = buildTargetInputs(repositoryRoot, project.project)
    if (files !== undefined) targetInputs.set(project.project, files)
  }
  const reads = runs.map(run => readFiles({ ...run, targetInputs }))
  return reads.length === 0 || reads.some(read => !read.known)
    ? UNKNOWN_FILES
    : { known: true, files: [...new Set(reads.flatMap(read => read.files))].toSorted(byCodePoint) }
}

interface SaveInput {
  readonly repositoryRoot: string
  readonly kind: Kind
  readonly scenario: string
  readonly result: Result
  readonly executedAt: string
  readonly readFiles: ReadFiles
  readonly eval: EvalSummary | null
}

// 読み込まれたファイルのどれかが作業ツリーで HEAD から変わっていれば中止する
function saveRecord(input: SaveInput): RunRecord {
  const differing = filesDifferingFromHead(input.repositoryRoot, input.readFiles.files.filter(file => !isRunRecord(file)))
  if (differing.length > 0) {
    throw new Error(`作業ツリーで HEAD と違うファイルがあるので記録しません。commit してから実行し直してください: ${differing.join(', ')}`)
  }
  const record = buildRecord({
    kind: input.kind,
    scenario: input.scenario,
    result: input.result,
    commit: headCommit(input.repositoryRoot),
    executedAt: input.executedAt,
    readFiles: input.readFiles,
    blobs: headBlobs(input.repositoryRoot),
    eval: input.eval,
  })
  writeRecord(input.repositoryRoot, record)
  return record
}

/**
CUJ のテストの実行を、<tests>/cuj/runs/<名前>.json に記録する。読み込まれたファイルのどれかが作業ツリーで HEAD から変わっていれば中止する
*/
export function recordCuj(input: RecordCujInput): RunRecord {
  const scenario = repositoryRelative(input.repositoryRoot, input.scenario)
  cujProject(scenario)
  const run: ReadFilesInput = {
    kind: 'cuj',
    scenario,
    repoFiles: repositoryFiles(input.repositoryRoot),
    stream: input.stream === undefined ? undefined : readStream(input.stream),
    commands: input.commands,
    commandProjects: hasCommands(input.commands) ? commandProjects(input.repositoryRoot) : new Map<string, ProjectReference>(),
  }
  return saveRecord({
    repositoryRoot: input.repositoryRoot,
    kind: 'cuj',
    scenario,
    result: input.result,
    executedAt: input.executedAt ?? new Date().toISOString(),
    readFiles: readFilesOfRuns(input.repositoryRoot, [run]),
    // eslint-disable-next-line unicorn/no-null -- CUJ の記録の eval は JSON の null（data-model）
    eval: null,
  })
}

export interface RecordEvalInput {
  readonly repositoryRoot: string
  /**
  eval のケースのディレクトリ。リポのルートからのパスか絶対パス
  */
  readonly scenario: string
  /**
  claude plugin eval --json の出力のファイル
  */
  readonly output: string
  readonly threshold: number
  /**
  実行を開始した日時（ISO 8601）。省くと出力の startedAt
  */
  readonly executedAt?: string | undefined
}

function streamOf(trace: string | undefined): readonly unknown[] | undefined {
  if (trace === undefined) return undefined
  try {
    return readStream(trace)
  }
  catch {
    return undefined
  }
}

/**
eval のケースの実行を、<tests>/evals/runs/<ケース>.json に記録する。trace を読めなければ、読み込まれたファイルを不明にする
*/
export function recordEval(input: RecordEvalInput): RunRecord {
  const scenario = repositoryRelative(input.repositoryRoot, input.scenario)
  evalProject(scenario)
  if (!Number.isFinite(input.threshold) || input.threshold < 0 || input.threshold > 1) {
    throw new Error(`閾値は 0 以上 1 以下の数です: ${String(input.threshold)}`)
  }
  const outcome = evalOutcome(readJsonFile(input.output), scenario)
  const trackedFiles = repositoryFiles(input.repositoryRoot)
  const streams = outcome.tracePaths.map(trace => streamOf(trace))
  const read = streams.every(stream => stream !== undefined)
    ? readFilesOfRuns(input.repositoryRoot, streams.map(stream => ({ kind: 'eval', scenario, repoFiles: trackedFiles, stream })))
    : UNKNOWN_FILES
  return saveRecord({
    repositoryRoot: input.repositoryRoot,
    kind: 'eval',
    scenario,
    result: outcome.passRate >= input.threshold ? 'passed' : 'failed',
    executedAt: input.executedAt ?? outcome.startedAt,
    readFiles: read,
    eval: {
      runs: outcome.runs,
      pass_rate: outcome.passRate,
      threshold: input.threshold,
      without_plugin_pass_rate: outcome.withoutPluginPassRate,
      // eslint-disable-next-line unicorn/no-null -- 前の記録が無いときは JSON の null（data-model）
      previous_pass_rate: readRecord(input.repositoryRoot, 'eval', scenario)?.eval?.pass_rate ?? null,
    },
  })
}
