import { randomUUID } from 'node:crypto'

import { allureResult, isLevelSelected } from './domain/allure.js'
import type { EvalOutcome } from './domain/eval-output.js'
import { evalResult, evalSummary } from './domain/eval-case.js'
import type { Kind, ScenarioProject } from './domain/projects.js'
import { featureProject, featuresDirectory, isRunRecord, recordPath } from './domain/projects.js'
import { readFiles, requiredProjects } from './domain/read-files.js'
import type { ReadFiles, ReadFilesInput } from './domain/read-files.js'
import { buildRecord, byCodePoint, parseRecord, scenarioRecord } from './domain/record.js'
import type { EvalSummary, FeatureRecord, Result, ScenarioRecord } from './domain/record.js'
import { selectEvalScenarios, selectScenarios } from './domain/select.js'
import type { Selection } from './domain/select.js'
import { listScenarios, readRecord, readStream, scenarioDefinitions, writeAllureResult, writeScenarioRecord } from './infra/files.js'
import { fileAtMainBase, filesChangedFromMain, filesDifferingFromHead, headBlobs, headCommit, repositoryFiles, workingTreeBlobs } from './infra/git.js'
import { buildTargetInputs } from './infra/nx.js'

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

/**
再実行の残った @eval の Scenario を選ぶ。@eval の無い Scenario は CI が実行するので選ばない
*/
export function selectCommand(repositoryRoot: string, projects: readonly ScenarioProject[]): Selection[] {
  const scenarios = projects.flatMap(project => listScenarios(repositoryRoot, project)).filter(entry => entry.kind === 'eval')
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
project の @eval の Scenario ごとに、実行の記録を Allure の結果にして out に書き、書いた数を返す。@eval の無い Scenario は CI が実行するので書かない。@eval の Scenario が 1 つも無ければ失敗する。level は PECOT_TEST_LEVEL の値で、そのテストレベルの Scenario だけを書く
*/
export function allureCommand(repositoryRoot: string, project: ScenarioProject, out: string, now: number = Date.now(), level?: string): number {
  const recordOf = recordReader(repositoryRoot)
  const scenarios = scenarioDefinitions(repositoryRoot, project).filter(scenario => scenario.kind === 'eval')
  if (scenarios.length === 0) {
    throw new Error(`${project.project} に @eval の Scenario が無いので、Allure の結果を書けません。@eval の Scenario を追加するか、test-features-records を project.json と report-lanes.json から削除してください`)
  }
  const selected = scenarios.filter(scenario => isLevelSelected(scenario.tags, level))
  for (const scenario of selected) {
    writeAllureResult(out, allureResult({ project: project.project, scenario, record: recordOf(scenario.feature, scenario.name), uuid: randomUUID(), now }))
  }
  return selected.length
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
    ? readFilesOfRuns(input.repositoryRoot, streams.map(stream => ({ feature: input.feature, featuresDirectory: featuresDirectory(project), repoFiles: trackedFiles, stream })))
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
