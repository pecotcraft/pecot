import { randomUUID } from 'node:crypto'
import path from 'node:path'

import { allureResult } from './domain/allure.js'
import type { EvalOutcome } from './domain/eval-output.js'
import { evalResult, evalSummary } from './domain/eval-case.js'
import type { Kind, ScenarioProject } from './domain/projects.js'
import { featureProject, featuresDirectory, isRunRecord, recordDirectory, SCENARIO_PROJECTS } from './domain/projects.js'
import { readFiles, requiredProjects } from './domain/read-files.js'
import type { ReadFiles, ReadFilesInput } from './domain/read-files.js'
import { buildRecord, byCodePoint, latestRecord } from './domain/record.js'
import type { EvalSummary, Result, ScenarioRecord } from './domain/record.js'
import { isMatchingBlobs, selectEvalScenarios, selectScenarios } from './domain/select.js'
import type { ScenarioEntry, Selection } from './domain/select.js'
import { featureScenarios, listScenarios, readProjectRunRecords, readRunRecords, readStream, removeFile, scenarioDefinitions, writeAllureResult, writeScenarioRecord, isExistingFile } from './infra/files.js'
import type { RunRecordFile } from './infra/files.js'
import { filesAtMainBase, filesChangedFromMain, filesDifferingFromHead, headBlobs, headCommit, repositoryFiles, workingTreeBlobs } from './infra/git.js'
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
function recordReader(repositoryRoot: string): (scenario: Pick<ScenarioEntry, 'feature' | 'id'>) => RunRecordFile[] {
  const cache = new Map<string, RunRecordFile[]>()
  return ({ feature, id }) => {
    let records = cache.get(feature)
    if (records === undefined) {
      records = readRunRecords(repositoryRoot, feature)
      cache.set(feature, records)
    }
    return records.filter(found => found.record.scenario === id)
  }
}

export function listCommand(repositoryRoot: string, projects: readonly ScenarioProject[]): ListEntry[] {
  const recordsOf = recordReader(repositoryRoot)
  return projects.flatMap(project => listScenarios(repositoryRoot, project)).map((entry) => {
    const record = latestRecord(recordsOf(entry).map(found => found.record))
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
  const read = recordReader(repositoryRoot)
  const recordsOf = (entry: ScenarioEntry): ScenarioRecord[] => read(entry).map(found => found.record)
  const paths = new Set<string>()
  for (const entry of scenarios) {
    for (const record of recordsOf(entry)) {
      for (const file of record.read_files.files) paths.add(file.path)
    }
  }
  return selectScenarios({ scenarios, recordsOf, currentBlobs: workingTreeBlobs(repositoryRoot, [...paths]) })
}

/**
スキルのディレクトリが main から変わった @eval の Scenario を選ぶ。このブランチで記録を書いたものは、rerun のときだけ選ぶ
*/
export function selectEvalCommand(repositoryRoot: string, project: ScenarioProject, isRerun: boolean): Selection[] {
  const scenarios = listScenarios(repositoryRoot, project)
  const featureNames = new Map(scenarioDefinitions(repositoryRoot, project).map(({ feature, featureName }) => [feature, featureName]))
  const recordsOf = recordReader(repositoryRoot)
  const directories = [...new Set(scenarios.map(entry => recordDirectory(entry.feature)))]
  return selectEvalScenarios({
    scenarios,
    project,
    changedFiles: filesChangedFromMain(repositoryRoot),
    featureNameOf: ({ feature }) => featureNames.get(feature) ?? '',
    recordFilesOf: entry => recordsOf(entry).map(found => found.file),
    baseRecordFiles: directories.length === 0 ? new Set() : filesAtMainBase(repositoryRoot, directories),
    rerun: isRerun,
  })
}

/**
project の @eval の Scenario ごとに、実行の記録を Allure の結果にして out に書き、書いた数を返す。@eval の無い Scenario は CI が実行するので書かない。@eval の Scenario が 1 つも無ければ失敗する
*/
export function allureCommand(repositoryRoot: string, project: ScenarioProject, out: string, now: number = Date.now()): number {
  const recordsOf = recordReader(repositoryRoot)
  const scenarios = scenarioDefinitions(repositoryRoot, project).filter(scenario => scenario.kind === 'eval')
  if (scenarios.length === 0) {
    throw new Error(`${project.project} に @eval の Scenario が無いので、Allure の結果を書けません。@eval の Scenario を追加するか、eval-records を project.json と report-lanes.json から削除してください`)
  }
  for (const scenario of scenarios) {
    const records = recordsOf(scenario).map(found => found.record)
    writeAllureResult(out, allureResult({ project: project.project, scenario, record: latestRecord(records), uuid: randomUUID(), now }))
  }
  return scenarios.length
}

// Scenario ごとに 1 つ残す。今のファイルと一致する記録があればその中の、無ければ全体の、最後に実行した記録
function keptRecord(records: readonly RunRecordFile[], blobs: ReadonlyMap<string, string>): string | undefined {
  const matching = records.filter(found => isMatchingBlobs(found.record, blobs))
  const latest = latestRecord((matching.length > 0 ? matching : records).map(found => found.record))
  return records.find(found => found.record === latest)?.file
}

/**
Scenario ごとに 1 つを残して記録を削除し、削除したパスを返す。Scenario の無くなった記録はすべて削除する。
リリースは版のファイルを書き換えた後に呼ぶので、作業ツリーではなく HEAD の blob と比べる
*/
export function pruneCommand(repositoryRoot: string): string[] {
  const blobs = headBlobs(repositoryRoot)
  const ids = new Map<string, Set<string | undefined>>()
  const idsOf = (feature: string): Set<string | undefined> => {
    let found = ids.get(feature)
    if (found === undefined) {
      const scenarios = isExistingFile(repositoryRoot, feature) ? featureScenarios(path.join(repositoryRoot, feature), feature) : []
      found = new Set(scenarios.map(entry => entry.id))
      ids.set(feature, found)
    }
    return found
  }
  const groups = Map.groupBy(
    SCENARIO_PROJECTS.flatMap(project => readProjectRunRecords(repositoryRoot, project)),
    found => JSON.stringify([found.feature, found.record.scenario]),
  )
  const deleted: string[] = []
  for (const records of groups.values()) {
    const [first] = records
    const kept = first !== undefined && idsOf(first.feature).has(first.record.scenario) ? keptRecord(records, blobs) : undefined
    deleted.push(...records.map(found => found.file).filter(file => file !== kept))
  }
  for (const file of deleted) removeFile(repositoryRoot, file)
  return deleted.toSorted(byCodePoint)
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
  readonly id: string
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
  writeScenarioRecord(input.repositoryRoot, input.feature, input.id, record)
  return record
}

export interface RecordEvalInput {
  readonly repositoryRoot: string
  readonly feature: string
  /**
  シナリオの識別子
  */
  readonly id: string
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
@eval の Scenario の実行を、<features>/runs/<名前>/ の下の 1 つのファイルに記録する。trace を読めなければ、読み込まれたファイルを不明にする
*/
export function recordEval(input: RecordEvalInput): ScenarioRecord | undefined {
  const project = featureProject(input.feature)
  if (project === undefined) return undefined
  const trackedFiles = repositoryFiles(input.repositoryRoot)
  const streams = input.outcome.tracePaths.map(trace => streamOf(trace))
  const read = streams.length > 0 && streams.every(stream => stream !== undefined)
    ? readFilesOfRuns(input.repositoryRoot, streams.map(stream => ({ feature: input.feature, featuresDirectory: featuresDirectory(project), repoFiles: trackedFiles, stream })))
    : UNKNOWN_FILES
  const previous = latestRecord(recordReader(input.repositoryRoot)(input).map(found => found.record))
  return saveRecord({
    repositoryRoot: input.repositoryRoot,
    feature: input.feature,
    id: input.id,
    kind: 'eval',
    result: evalResult(input.outcome),
    executedAt: input.executedAt,
    readFiles: read,
    // eslint-disable-next-line unicorn/no-null -- 前の記録が無いときは JSON の null（data-model）
    eval: evalSummary(input.outcome, previous?.eval?.pass_rate ?? null),
  })
}
