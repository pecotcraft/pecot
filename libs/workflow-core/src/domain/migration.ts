// 旧い形（進行の欄の名前は pecot-workflow-<suffix>、設定ファイルの名前は <host>_<owner>_<slug>_<suffix>.json）から移す予定を決める。
import { LEGACY_WORKFLOW_FIELD_PREFIX, WORKFLOW_FIELD_NAME, projectConfigFileName } from './config.js'
import { compareStrings } from './python-format.js'

/**
進行の欄の扱い。use は使うフィールドの名前（create なら作る名前）。legacy は残っている旧い名前のフィールド
*/
export type WorkflowFieldPlan
  = | { readonly kind: 'current', readonly use: string }
    | { readonly kind: 'rename', readonly use: string, readonly from: string }
    | { readonly kind: 'both', readonly use: string, readonly legacy: string }
    | { readonly kind: 'create', readonly use: string }

export function isLegacyWorkflowFieldName(name: string): boolean {
  return name.startsWith(LEGACY_WORKFLOW_FIELD_PREFIX) && name.length > LEGACY_WORKFLOW_FIELD_PREFIX.length
}

/**
フィールドの名前の一覧から、進行の欄の扱いを決める。旧い名前が複数あれば最初のものを使う
*/
export function planWorkflowField(fieldNames: readonly string[]): WorkflowFieldPlan {
  const hasCurrent = fieldNames.includes(WORKFLOW_FIELD_NAME)
  const legacy = fieldNames.find(name => isLegacyWorkflowFieldName(name))
  if (hasCurrent) return legacy === undefined ? { kind: 'current', use: WORKFLOW_FIELD_NAME } : { kind: 'both', use: WORKFLOW_FIELD_NAME, legacy }
  return legacy === undefined ? { kind: 'create', use: WORKFLOW_FIELD_NAME } : { kind: 'rename', use: WORKFLOW_FIELD_NAME, from: legacy }
}

/**
設定ファイルの名前と、中身が指すボード
*/
export interface ConfigFileEntry {
  readonly fileName: string
  readonly host: string
  readonly owner: string
  readonly number: number
}

export interface BoardIdentity {
  readonly host: string
  readonly owner: string
  readonly number: number
}

/**
to は、ボードの設定ファイルの名前。existing は今あるそのボードの設定ファイル（名前順）、conflict は to の名前で別のボードを指すファイル
*/
export interface ConfigMovePlan {
  readonly to: string
  readonly existing: readonly string[]
  readonly conflict: ConfigFileEntry | undefined
}

/**
ボードの設定ファイルを、今あるファイルから探す。GitHub のホストと所有者の名前は、大文字と小文字を区別しない
*/
export function planConfigMove(target: Readonly<BoardIdentity>, files: readonly ConfigFileEntry[]): ConfigMovePlan {
  const to = projectConfigFileName(target.host, target.owner, target.number)
  const existing = files
    .filter(file => isSameBoard(file, target))
    .map(file => file.fileName)
    .toSorted(compareStrings)
  return { to, existing, conflict: files.find(file => file.fileName === to && !isSameBoard(file, target)) }
}

function isSameBoard(left: Readonly<BoardIdentity>, right: Readonly<BoardIdentity>): boolean {
  return left.number === right.number && left.host.toLowerCase() === right.host.toLowerCase() && left.owner.toLowerCase() === right.owner.toLowerCase()
}
