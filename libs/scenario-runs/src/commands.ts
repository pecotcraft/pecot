import { randomUUID } from 'node:crypto'

import { allureResult } from './domain/allure.js'
import type { EvalOutcome } from './domain/eval-output.js'
import { evalResult, evalSummary } from './domain/eval-case.js'
import type { Kind, ScenarioProject } from './domain/projects.js'
import { featureProject, featuresDirectory, isRunRecord, recordPath } from './domain/projects.js'
import { readFiles, requiredProjects } from './domain/read-files.js'
import type { ProjectReference, ReadFiles, ReadFilesInput } from './domain/read-files.js'
import { buildRecord, byCodePoint, parseRecord, scenarioRecord } from './domain/record.js'
import type { EvalSummary, FeatureRecord, Result, ScenarioRecord } from './domain/record.js'
import { selectEvalScenarios, selectScenarios } from './domain/select.js'
import type { Selection } from './domain/select.js'
import { listScenarios, readRecord, readStream, scenarioDefinitions, writeAllureResult, writeScenarioRecord } from './infra/files.js'
import { fileAtMainBase, filesChangedFromMain, filesDifferingFromHead, headBlobs, headCommit, repositoryFiles, workingTreeBlobs } from './infra/git.js'
import { buildTargetInputs, commandProjects } from './infra/nx.js'

export interface ListEntry {
  readonly feature: string
  readonly name: string
  readonly line: number
  readonly kind: Kind
  readonly result: Result | null
  readonly commit: string | null
  readonly executed_at: string | null
}

// 同じ .feature の記録を、Scenario ごとに読み直さない
function recordReader(repositoryRoot: string): (feature: string, name: string) => ScenarioRecord | undefined {
  const cache = new Map<string, FeatureRecord | undefined>()
  return (feature, name) => {
    if (!cache.has(feature)) cache.set(feature, readRecord(repositoryRoot, feature))
    return scenarioRecord(cache.get(feature), name)
  }
}

// main との分岐点の記録を、.feature ごとに 1 度だけ読む
function baseRecordReader(repositoryRoot: string): (feature: string, name: string) => ScenarioRecord | undefined {
  const cache = new Map<string, FeatureRecord | undefined>()
  return (feature, name) => {
    if (!cache.has(feature)) {
      const file = recordPath(feature)
      const content = fileAtMainBase(repositoryRoot, file)
      cache.set(feature, content === undefined ? undefined : parseRecord(JSON.parse(content), file))
    }
    return scenarioRecord(cache.get(feature), name)
  }
}

export function listCommand(repositoryRoot: string, projects: readonly ScenarioProject[]): ListEntry[] {
  const recordOf = recordReader(repositoryRoot)
  return projects.flatMap(project => listScenarios(repositoryRoot, project)).map((entry) => {
    const record = recordOf(entry.feature, entry.name)
    return {
      ...entry,
      // eslint-disable-next-line unicorn/no-null -- 記録の無い Scenario は JSON の null（contracts の list）
      result: record?.result ?? null,
      // eslint-disable-next-line unicorn/no-null -- 同上
      commit: record?.commit ?? null,
      // eslint-disable-next-line unicorn/no-null -- 同上
      executed_at: record?.executed_at ?? null,
    }
  })
}

export function selectCommand(repositoryRoot: string, projects: readonly ScenarioProject[]): Selection[] {
  const scenarios = projects.flatMap(project => listScenarios(repositoryRoot, project))
  const recordOf = recordReader(repositoryRoot)
  const paths = new Set<string>()
  for (const entry of scenarios) {
    const files = recordOf(entry.feature, entry.name)?.read_files.files ?? []
    for (const file of files) paths.add(file.path)
  }
  return selectScenarios({ scenarios, recordOf, currentBlobs: workingTreeBlobs(repositoryRoot, [...paths]) })
}

/**
スキルのディレクトリが main から変わった @eval の Scenario を選ぶ。このブランチで記録を書いたものは、rerun のときだけ選ぶ
*/
export function selectEvalCommand(repositoryRoot: string, project: ScenarioProject, isRerun: boolean): Selection[] {
  return selectEvalScenarios({
    scenarios: listScenarios(repositoryRoot, project),
    project,
    changedFiles: filesChangedFromMain(repositoryRoot),
    recordOf: recordReader(repositoryRoot),
    baseRecordOf: baseRecordReader(repositoryRoot),
    rerun: isRerun,
  })
}

/**
project の @system と @system-integration の Scenario ごとに、実行の記録を Allure の結果にして out に書き、書いた数を返す
*/
export function allureCommand(repositoryRoot: string, project: ScenarioProject, out: string, now: number = Date.now()): number {
  const recordOf = recordReader(repositoryRoot)
  const scenarios = scenarioDefinitions(repositoryRoot, project)
  for (const scenario of scenarios) {
    writeAllureResult(out, allureResult({ project: project.project, scenario, record: recordOf(scenario.feature, scenario.name), uuid: randomUUID(), now }))
  }
  return scenarios.length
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
  readonly feature: string
  readonly name: string
  readonly kind: Kind
  readonly result: Result
  readonly executedAt: string
  readonly readFiles: ReadFiles
  readonly eval: EvalSummary | null
}

// 読み込まれたファイルのどれかが作業ツリーで HEAD から変わっていれば中止する
function saveRecord(input: SaveInput): ScenarioRecord {
  const differing = filesDifferingFromHead(input.repositoryRoot, input.readFiles.files.filter(file => !isRunRecord(file)))
  if (differing.length > 0) {
    throw new Error(`作業ツリーで HEAD と違うファイルがあるので記録しません。commit してから実行し直してください: ${differing.join(', ')}`)
  }
  const record = buildRecord({
    kind: input.kind,
    result: input.result,
    commit: headCommit(input.repositoryRoot),
    executedAt: input.executedAt,
    readFiles: input.readFiles,
    blobs: headBlobs(input.repositoryRoot),
    eval: input.eval,
  })
  writeScenarioRecord(input.repositoryRoot, input.feature, input.name, record)
  return record
}

export interface RecordAssertInput {
  readonly repositoryRoot: string
  /**
  .feature の、リポのルートからのパス
  */
  readonly feature: string
  /**
  Scenario の名前。記録の鍵
  */
  readonly name: string
  readonly result: Result
  /**
  利用者が実行したコマンドの行
  */
  readonly commands: readonly string[]
  /**
  実行を開始した日時（ISO 8601）
  */
  readonly executedAt: string
}

/**
@eval の無い Scenario の実行を、<features>/runs/<名前>.json に記録する。project の features/ の外の .feature は記録せず undefined を返す
*/
export function recordAssert(input: RecordAssertInput): ScenarioRecord | undefined {
  const project = featureProject(input.feature)
  if (project === undefined) return undefined
  const run: ReadFilesInput = {
    kind: 'assert',
    feature: input.feature,
    featuresDirectory: featuresDirectory(project),
    repoFiles: repositoryFiles(input.repositoryRoot),
    commands: input.commands,
    commandProjects: hasCommands(input.commands) ? commandProjects(input.repositoryRoot) : new Map<string, ProjectReference>(),
  }
  return saveRecord({
    repositoryRoot: input.repositoryRoot,
    feature: input.feature,
    name: input.name,
    kind: 'assert',
    result: input.result,
    executedAt: input.executedAt,
    readFiles: readFilesOfRuns(input.repositoryRoot, [run]),
    // eslint-disable-next-line unicorn/no-null -- assert の記録の eval は JSON の null（data-model）
    eval: null,
  })
}

export interface RecordEvalInput {
  readonly repositoryRoot: string
  readonly feature: string
  readonly name: string
  /**
  claude plugin eval --json の出力から読んだ、ケースの結果
  */
  readonly outcome: EvalOutcome
  readonly executedAt: string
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
@eval の Scenario の実行を、<features>/runs/<名前>.json に記録する。trace を読めなければ、読み込まれたファイルを不明にする
*/
export function recordEval(input: RecordEvalInput): ScenarioRecord | undefined {
  const project = featureProject(input.feature)
  if (project === undefined) return undefined
  const trackedFiles = repositoryFiles(input.repositoryRoot)
  const streams = input.outcome.tracePaths.map(trace => streamOf(trace))
  const read = streams.length > 0 && streams.every(stream => stream !== undefined)
    ? readFilesOfRuns(input.repositoryRoot, streams.map(stream => ({ kind: 'eval', feature: input.feature, featuresDirectory: featuresDirectory(project), repoFiles: trackedFiles, stream })))
    : UNKNOWN_FILES
  const previous = scenarioRecord(readRecord(input.repositoryRoot, input.feature), input.name)
  return saveRecord({
    repositoryRoot: input.repositoryRoot,
    feature: input.feature,
    name: input.name,
    kind: 'eval',
    result: evalResult(input.outcome),
    executedAt: input.executedAt,
    readFiles: read,
    // eslint-disable-next-line unicorn/no-null -- 前の記録が無いときは JSON の null（data-model）
    eval: evalSummary(input.outcome, previous?.eval?.pass_rate ?? null),
  })
}
