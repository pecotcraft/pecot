import path from 'node:path'

import type { Kind, ScenarioProject } from './projects.js'
import type { ScenarioRecord } from './record.js'

export type Reason = 'no-record' | 'unknown-files' | 'changed'

/**
.feature の中の 1 つの Scenario。line は Scenario の行で、cucumber-js に <feature>:<line> で渡す
*/
export interface ScenarioEntry {
  readonly feature: string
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
  .feature のパスと Scenario の名前から、その記録を求める
  */
  readonly recordOf: (feature: string, name: string) => ScenarioRecord | undefined
  /**
  作業ツリーのファイルの blob の SHA。無いパスは、ファイルが無い
  */
  readonly currentBlobs: ReadonlyMap<string, string>
}

export function location(entry: ScenarioEntry): string {
  return `${entry.feature}:${String(entry.line)}`
}

function reasonOf(record: ScenarioRecord | undefined, currentBlobs: ReadonlyMap<string, string>): Reason | undefined {
  if (record === undefined) return 'no-record'
  if (!record.read_files.known) return 'unknown-files'
  const isChanged = record.read_files.files.some(file => currentBlobs.get(file.path) !== file.blob)
  return isChanged ? 'changed' : undefined
}

/**
再実行する Scenario を、scenarios の順に返す。記録の無いものと、読み込んだファイルの変わったものを選ぶ
*/
export function selectScenarios(input: SelectInput): Selection[] {
  const selected: Selection[] = []
  for (const entry of input.scenarios) {
    const reason = reasonOf(input.recordOf(entry.feature, entry.name), input.currentBlobs)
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
  readonly recordOf: (feature: string, name: string) => ScenarioRecord | undefined
  /**
  main との分岐点の記録
  */
  readonly baseRecordOf: (feature: string, name: string) => ScenarioRecord | undefined
  readonly rerun: boolean
}

/**
@eval の Scenario のスキルのディレクトリ。.feature の名前をスキルの名前とする
*/
export function evalSkillDirectory(entry: ScenarioEntry, project: ScenarioProject): string {
  return path.posix.join(project.root, 'skills', path.posix.basename(entry.feature, '.feature'))
}

/**
今の記録が main との分岐点の記録と違えば、このブランチで書いた記録とする。
記録の commit で決めると、main に載せ直して commit の SHA が変わったときに、書いた記録を見失う
*/
function isRecordedOnBranch(record: ScenarioRecord | undefined, base: ScenarioRecord | undefined): boolean {
  return record !== undefined && (record.executed_at !== base?.executed_at || record.commit !== base.commit)
}

/**
スキルのディレクトリが main から変わった @eval の Scenario を返す。このブランチで記録を書いたものは、rerun のときだけ選ぶ
*/
export function selectEvalScenarios(input: SelectEvalInput): Selection[] {
  return input.scenarios
    .filter(entry => entry.kind === 'eval')
    .filter((entry) => {
      const directory = `${evalSkillDirectory(entry, input.project)}/`
      return input.changedFiles.some(file => file.startsWith(directory))
    })
    .filter(entry => input.rerun || !isRecordedOnBranch(input.recordOf(entry.feature, entry.name), input.baseRecordOf(entry.feature, entry.name)))
    .map((entry): Selection => ({ ...entry, reason: 'changed' }))
}
