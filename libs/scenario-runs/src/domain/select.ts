import type { RunRecord } from './record.js'

export type Reason = 'no-record' | 'unknown-files' | 'changed' | 'release'

export interface Selection {
  readonly scenario: string
  readonly reason: Reason
}

export interface SelectInput {
  readonly scenarios: readonly string[]
  readonly records: ReadonlyMap<string, RunRecord>
  /**
  作業ツリーのファイルの blob の SHA。無いパスは、ファイルが無い
  */
  readonly currentBlobs: ReadonlyMap<string, string>
  /**
  eval のリリースの前の選択。全件を選ぶ
  */
  readonly release: boolean
}

function reasonOf(record: RunRecord | undefined, currentBlobs: ReadonlyMap<string, string>): Reason | undefined {
  if (record === undefined) return 'no-record'
  if (!record.read_files.known) return 'unknown-files'
  const isChanged = record.read_files.files.some(file => currentBlobs.get(file.path) !== file.blob)
  return isChanged ? 'changed' : undefined
}

/**
再実行するシナリオを、scenarios の順に返す
*/
export function selectScenarios(input: SelectInput): Selection[] {
  if (input.release) return input.scenarios.map(scenario => ({ scenario, reason: 'release' }))
  const selected: Selection[] = []
  for (const scenario of input.scenarios) {
    const reason = reasonOf(input.records.get(scenario), input.currentBlobs)
    if (reason !== undefined) selected.push({ scenario, reason })
  }
  return selected
}
