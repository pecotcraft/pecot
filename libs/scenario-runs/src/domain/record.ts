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

export interface RunRecord {
  readonly schema: 1
  readonly kind: Kind
  readonly scenario: string
  readonly result: Result
  readonly commit: string
  readonly executed_at: string
  readonly read_files: {
    readonly known: boolean
    readonly files: readonly RecordedFile[]
  }
  readonly eval: EvalSummary | null
}

export interface BuildRecordInput {
  readonly kind: Kind
  readonly scenario: string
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

export function buildRecord(input: BuildRecordInput): RunRecord {
  const paths = input.readFiles.known ? [...new Set(input.readFiles.files)].toSorted(byCodePoint) : []
  const files = paths.map((file) => {
    const blob = input.blobs.get(file)
    if (blob === undefined) throw new Error(`blob の SHA がありません: ${file}`)
    return { path: file, blob }
  })
  return {
    schema: 1,
    kind: input.kind,
    scenario: input.scenario,
    result: input.result,
    commit: input.commit,
    executed_at: input.executedAt,
    read_files: { known: input.readFiles.known, files },
    // eslint-disable-next-line unicorn/no-null -- CUJ の記録の eval は JSON の null（data-model）
    eval: input.eval ?? null,
  }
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

function isReadFiles(value: unknown): value is RunRecord['read_files'] {
  return isObject(value) && typeof value['known'] === 'boolean' && Array.isArray(value['files']) && value['files'].every(file => isRecordedFile(file))
}

/**
記録のファイルの JSON を読む。data-model の「実行の記録」の形でなければ、source を添えて例外にする
*/
export function parseRecord(value: unknown, source: string): RunRecord {
  if (
    !isObject(value)
    || value['schema'] !== 1
    || (value['kind'] !== 'cuj' && value['kind'] !== 'eval')
    || typeof value['scenario'] !== 'string'
    || (value['result'] !== 'passed' && value['result'] !== 'failed')
    || typeof value['commit'] !== 'string'
    || typeof value['executed_at'] !== 'string'
    || !isReadFiles(value['read_files'])
    || (value['eval'] !== null && !isEvalSummary(value['eval']))
  ) {
    throw new Error(`実行の記録の形ではありません: ${source}`)
  }
  return {
    schema: 1,
    kind: value['kind'],
    scenario: value['scenario'],
    result: value['result'],
    commit: value['commit'],
    executed_at: value['executed_at'],
    read_files: value['read_files'],
    eval: value['eval'],
  }
}
