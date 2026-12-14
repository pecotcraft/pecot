import type { Kind } from './projects.js'
import type { ScenarioRecord } from './record.js'

export type Reason = 'no-record' | 'unknown-files' | 'changed' | 'release'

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
  /**
  リリースの前の選択。@eval の Scenario を含めて全件を選ぶ
  */
  readonly release?: boolean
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
再実行する Scenario を、scenarios の順に返す。@eval の Scenario は release のときだけ選ぶ
*/
export function selectScenarios(input: SelectInput): Selection[] {
  if (input.release) return input.scenarios.map(entry => ({ ...entry, reason: 'release' }))
  const selected: Selection[] = []
  for (const entry of input.scenarios) {
    if (entry.kind === 'eval') continue
    const reason = reasonOf(input.recordOf(entry.feature, entry.name), input.currentBlobs)
    if (reason !== undefined) selected.push({ ...entry, reason })
  }
  return selected
}
