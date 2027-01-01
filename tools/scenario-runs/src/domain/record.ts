import type { Kind } from './projects.js'
import type { ReadFiles } from './read-files.js'

export type Result = 'passed' | 'failed'

export interface RecordedFile {
  readonly path: string
  readonly blob: string
}

export interface EvalSummary {
  readonly runs: number
  readonly pass_rate: number
  readonly threshold: number
  readonly previous_pass_rate: number | null
}

/**
1 つの Scenario の実行の記録
*/
export interface ScenarioRecord {
  readonly kind: Kind
  readonly result: Result
  readonly commit: string
  readonly executed_at: string
  readonly read_files: {
    readonly known: boolean
    readonly files: readonly RecordedFile[]
  }
  readonly eval: EvalSummary | null
}

/**
記録のファイル。1 つの Scenario の 1 回の実行を持つ
*/
export interface RunRecord extends ScenarioRecord {
  readonly schema: 4
  readonly feature: string
  /**
  シナリオの識別子（@scenario-<.feature の名前>-<番号> か、@<project の名前>-<適用する範囲>-<機能>-<要件の番号>-<番号>）
  */
  readonly scenario: string
}

export interface BuildRecordInput {
  readonly kind: Kind
  readonly result: Result
  readonly commit: string
  readonly executedAt: string
  readonly readFiles: ReadFiles
  readonly blobs: ReadonlyMap<string, string>
  readonly eval?: EvalSummary | null
}

// localeCompare は環境で順が変わるので、コードポイントの順で並べる
export function byCodePoint(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

export function buildRecord(input: BuildRecordInput): ScenarioRecord {
  const paths = input.readFiles.known ? [...new Set(input.readFiles.files)].toSorted(byCodePoint) : []
  const files = paths.map((file) => {
    const blob = input.blobs.get(file)
    if (blob === undefined) throw new Error(`blob の SHA がありません: ${file}`)
    return { path: file, blob }
  })
  return {
    kind: input.kind,
    result: input.result,
    commit: input.commit,
    executed_at: input.executedAt,
    read_files: { known: input.readFiles.known, files },
    // eslint-disable-next-line unicorn/no-null -- assert の記録の eval は JSON の null（data-model）
    eval: input.eval ?? null,
  }
}

/**
記録をパスの順に並べて渡すと、最後に実行した記録を返す。実行の日時が同じなら、後のパスの記録を返す
*/
export function latestRecord<T extends ScenarioRecord>(records: readonly T[]): T | undefined {
  let latest: T | undefined
  for (const record of records) {
    if (latest === undefined || record.executed_at >= latest.executed_at) latest = record
  }
  return latest
}

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRecordedFile(value: unknown): value is RecordedFile {
  return isObject(value) && typeof value['path'] === 'string' && typeof value['blob'] === 'string'
}

function isEvalSummary(value: unknown): value is EvalSummary {
  if (!isObject(value)) return false
  const isNumbers = typeof value['runs'] === 'number' && typeof value['pass_rate'] === 'number'
    && typeof value['threshold'] === 'number'
  const previous = value['previous_pass_rate']
  return isNumbers && (previous === null || typeof previous === 'number')
}

function isReadFiles(value: unknown): value is ScenarioRecord['read_files'] {
  return isObject(value) && typeof value['known'] === 'boolean' && Array.isArray(value['files']) && value['files'].every(file => isRecordedFile(file))
}

function parseScenario(value: unknown): ScenarioRecord | undefined {
  if (
    !isObject(value)
    || (value['kind'] !== 'assert' && value['kind'] !== 'eval')
    || (value['result'] !== 'passed' && value['result'] !== 'failed')
    || typeof value['commit'] !== 'string'
    || typeof value['executed_at'] !== 'string'
    || !isReadFiles(value['read_files'])
    || (value['eval'] !== null && !isEvalSummary(value['eval']))
  ) {
    return undefined
  }
  return {
    kind: value['kind'],
    result: value['result'],
    commit: value['commit'],
    executed_at: value['executed_at'],
    read_files: value['read_files'],
    eval: value['eval'],
  }
}

/**
記録のファイルの JSON を読む。data-model の「実行の記録」の形でなければ、source を添えて例外にする
*/
export function parseRunRecord(value: unknown, source: string): RunRecord {
  const invalid = new Error(`実行の記録の形ではありません: ${source}`)
  if (isObject(value) && value['schema'] === 3) {
    throw new Error(`実行の記録の schema が 3 です。scenario の値をシナリオの識別子に、記録のファイル名の末尾を識別子の番号に、schema の値を 4 に変更してください: ${source}`)
  }
  if (!isObject(value) || value['schema'] !== 4 || typeof value['feature'] !== 'string' || typeof value['scenario'] !== 'string') throw invalid
  const parsed = parseScenario(value)
  if (parsed === undefined) throw invalid
  return { schema: 4, feature: value['feature'], scenario: value['scenario'], ...parsed }
}
