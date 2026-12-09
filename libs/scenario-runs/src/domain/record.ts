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
  readonly without_plugin_pass_rate: number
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
1 つの .feature の記録のファイル。Scenario の名前ごとに、最後の実行の記録を持つ
*/
export interface FeatureRecord {
  readonly schema: 2
  readonly feature: string
  readonly scenarios: Readonly<Record<string, ScenarioRecord>>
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
.feature の記録に、1 つの Scenario の記録を足す。同じ名前の記録は置き換え、Scenario の名前の順に並べる
*/
export function withScenario(record: FeatureRecord | undefined, feature: string, name: string, scenario: ScenarioRecord): FeatureRecord {
  const entries = Object.entries({ ...record?.scenarios, [name]: scenario }).toSorted(([left], [right]) => byCodePoint(left, right))
  return { schema: 2, feature, scenarios: Object.fromEntries(entries) }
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
    && typeof value['threshold'] === 'number' && typeof value['without_plugin_pass_rate'] === 'number'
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
export function parseRecord(value: unknown, source: string): FeatureRecord {
  const invalid = new Error(`実行の記録の形ではありません: ${source}`)
  if (!isObject(value) || value['schema'] !== 2 || typeof value['feature'] !== 'string' || !isObject(value['scenarios'])) throw invalid
  const entries = Object.entries(value['scenarios']).map(([name, entry]): [string, ScenarioRecord] => {
    const parsed = parseScenario(entry)
    if (parsed === undefined) throw invalid
    return [name, parsed]
  })
  return { schema: 2, feature: value['feature'], scenarios: Object.fromEntries(entries) }
}

/**
.feature の記録から、名前の Scenario の記録を求める
*/
export function scenarioRecord(record: FeatureRecord | undefined, name: string): ScenarioRecord | undefined {
  return record === undefined ? undefined : new Map(Object.entries(record.scenarios)).get(name)
}
