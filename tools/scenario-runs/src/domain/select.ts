import path from 'node:path'

import type { Kind, ScenarioProject } from './projects.js'
import { latestRecord } from './record.js'
import type { ScenarioRecord } from './record.js'

export type Reason = 'no-record' | 'unknown-files' | 'changed'

/**
.feature の中の 1 つの Scenario。line は Scenario の行で、cucumber-js に <feature>:<line> で渡す
*/
export interface ScenarioEntry {
  readonly feature: string
  /**
  シナリオの識別子。実行の記録と照合する
  */
  readonly id?: string | undefined
  readonly name: string
  readonly line: number
  readonly kind: Kind
}

export interface Selection extends ScenarioEntry {
  readonly reason: Reason
}

export interface SelectInput {
  readonly scenarios: readonly ScenarioEntry[]
  /**
  Scenario の記録を、パスの順に求める
  */
  readonly recordsOf: (entry: ScenarioEntry) => readonly ScenarioRecord[]
  /**
  作業ツリーのファイルの blob の SHA。無いパスは、ファイルが無い
  */
  readonly currentBlobs: ReadonlyMap<string, string>
}

export function location(entry: ScenarioEntry): string {
  return `${entry.feature}:${String(entry.line)}`
}

/**
記録の読み込まれたファイルが分かり、すべての blob の SHA が blobs と同じか
*/
export function isMatchingBlobs(record: ScenarioRecord, blobs: ReadonlyMap<string, string>): boolean {
  return record.read_files.known && record.read_files.files.every(file => blobs.get(file.path) === file.blob)
}

function reasonOf(records: readonly ScenarioRecord[], currentBlobs: ReadonlyMap<string, string>): Reason | undefined {
  const latest = latestRecord(records)
  if (latest === undefined) return 'no-record'
  if (records.some(record => isMatchingBlobs(record, currentBlobs))) return undefined
  return latest.read_files.known ? 'changed' : 'unknown-files'
}

/**
再実行する Scenario を、scenarios の順に返す。記録の無いものと、読み込んだファイルの変わったものを選ぶ
*/
export function selectScenarios(input: SelectInput): Selection[] {
  const selected: Selection[] = []
  for (const entry of input.scenarios) {
    const reason = reasonOf(input.recordsOf(entry), input.currentBlobs)
    if (reason !== undefined) selected.push({ ...entry, reason })
  }
  return selected
}

export interface SelectEvalInput {
  readonly scenarios: readonly ScenarioEntry[]
  readonly project: ScenarioProject
  /**
  main との分岐点から作業ツリーまでに変わったファイル（リポのルートからのパス）
  */
  readonly changedFiles: readonly string[]
  /**
  Scenario を含む .feature の `Feature:` の名前
  */
  readonly featureNameOf: (entry: ScenarioEntry) => string
  /**
  作業ツリーの、Scenario の記録のファイルのパス
  */
  readonly recordFilesOf: (entry: ScenarioEntry) => readonly string[]
  /**
  main との分岐点の commit にある記録のファイルのパス
  */
  readonly baseRecordFiles: ReadonlySet<string>
  readonly rerun: boolean
}

/**
@eval の Scenario のスキルのディレクトリ。`Feature:` の名前をスキルの名前とする。.feature のファイル名は、スキルの名前の接頭辞（w- など）を含まない
*/
function evalSkillDirectory(featureName: string, project: ScenarioProject): string {
  return path.posix.join(project.root, 'skills', featureName)
}

// 記録のファイルのパスで決める。記録の commit で決めると、main へ載せ直したときに書いた記録を見失う
function isRecordedOnBranch(files: readonly string[], baseFiles: ReadonlySet<string>): boolean {
  return files.some(file => !baseFiles.has(file))
}

/**
スキルのディレクトリが main から変わった @eval の Scenario を返す。このブランチで記録を書いたものは、rerun のときだけ選ぶ
*/
export function selectEvalScenarios(input: SelectEvalInput): Selection[] {
  return input.scenarios
    .filter(entry => entry.kind === 'eval')
    .filter((entry) => {
      const directory = `${evalSkillDirectory(input.featureNameOf(entry), input.project)}/`
      return input.changedFiles.some(file => file.startsWith(directory))
    })
    .filter(entry => input.rerun || !isRecordedOnBranch(input.recordFilesOf(entry), input.baseRecordFiles))
    .map((entry): Selection => ({ ...entry, reason: 'changed' }))
}
