// ボードの一覧の応答を変換し、判定の入力にする。
//
// 入力は GitHub の GraphQL 応答（JSON）をそのまま受ける。
// 入力の読み取りでは、キーが無いことと null を同じ「無い」として扱う。
// transformItems の出力では、無い値を JSON_NULL にする。Python の CLI の JSON と同じ null が出る。

import { JSON_NULL } from './json-null.js'
import { isJsonObject, jsonField } from './json.js'
import type { JsonObject } from './json.js'
import { isJsonArray, pythonRepr } from './python-format.js'
import type { JsonValue } from './python-format.js'

/**
transformItems の出力
*/
export interface BoardItem {
  readonly id?: JsonValue | undefined
  readonly workflow?: string | null | undefined
  /**
  pecot-lane の値。値が無いか、ボードに pecot-lane が無ければ null
  */
  readonly lane?: string | null | undefined
  readonly title?: JsonValue | undefined
  readonly updatedAt?: JsonValue | undefined
  readonly content: {
    readonly number?: JsonValue | undefined
    readonly state?: JsonValue | undefined
    readonly url?: JsonValue | undefined
    readonly labels?: readonly string[] | undefined
    readonly repository?: string | undefined
  }
}

/**
一覧の応答から読む、着手の判定の軽い入力。JSON の出力には出さない
*/
export interface BoardProgress {
  readonly issueType: string | undefined
  readonly subIssues: number
  /**
  親の Issue。無ければ undefined
  */
  readonly parent: { readonly repository: string, readonly number: number } | undefined
  /**
  前提の件数。応答に無ければ undefined
  */
  readonly blockedBy: number | undefined
  /**
  Status の値（札）
  */
  readonly label: string | undefined
}

// 辞書の値を取る（辞書でなければ undefined）。null は無いものとして扱う
function member(value: JsonValue | undefined, key: string): JsonValue | undefined {
  return jsonField(value, key) ?? undefined
}

// `nodes` の配列を取る（無ければ空）
function nodesMember(value: JsonValue | undefined): readonly JsonValue[] {
  const found = member(value, 'nodes')
  return isJsonArray(found) ? found : []
}

function stringMember(value: JsonValue | undefined, key: string): string {
  const found = member(value, key)
  return typeof found === 'string' ? found : ''
}

// Python の真偽判定で偽になる値（null・false・0・空文字・空の配列・空の辞書）
function isEmptyValue(value: JsonValue | undefined): boolean {
  if (value === undefined || value === null || value === false || value === 0 || value === '') return true
  if (Array.isArray(value)) return value.length === 0
  return isJsonObject(value) && Object.keys(value).length === 0
}

// fieldValues のうち、フィールドが条件に合う最初のノード
function findFieldValue(item: JsonValue | undefined, isTarget: (field: JsonValue | undefined) => boolean): JsonValue | undefined {
  return nodesMember(member(item, 'fieldValues')).find(node => !isEmptyValue(node) && isTarget(member(node, 'field')))
}

function valueName(node: JsonValue | undefined): string | undefined {
  const name = member(node, 'name')
  return typeof name === 'string' ? name : undefined
}

/**
GraphQL の戻り値から、名前の合う単一選択のフィールドの値を抽出する。
フィールド名は大文字小文字を区別しない。見つからなければ undefined
*/
export function extractFieldValueByName(item: JsonObject, fieldName: string): string | undefined {
  return valueName(findFieldValue(item, field => stringMember(field, 'name').toLowerCase() === fieldName.toLowerCase()))
}

/**
GraphQL の戻り値から、ID の合う単一選択のフィールドの値を抽出する。見つからなければ undefined
*/
export function extractFieldValueById(item: JsonValue | undefined, fieldId: string): string | undefined {
  return valueName(findFieldValue(item, field => stringMember(field, 'id') === fieldId))
}

/**
ID の合うフィールドの、ボード上の今の名前。どの Item にも値が無ければ undefined
*/
export function fieldNameById(items: readonly JsonValue[], fieldId: string): string | undefined {
  for (const item of items) {
    const name = stringMember(member(findFieldValue(item, field => stringMember(field, 'id') === fieldId), 'field'), 'name')
    if (name !== '') return name
  }
  return undefined
}

/**
names のうち、どれかの Item に値があるフィールドの名前（names の順）
*/
export function fieldNamesWithValues(items: readonly JsonValue[], names: readonly string[]): readonly string[] {
  return names.filter(name => items.some(item => findFieldValue(item, field => stringMember(field, 'name') === name) !== undefined))
}

// ラベルを抽出する（名前があり、空でないものだけ）
function extractLabels(content: JsonValue | undefined): readonly string[] {
  const labels: string[] = []
  const nodes = nodesMember(member(content, 'labels'))
  for (const node of nodes) {
    const name = isEmptyValue(node) ? undefined : member(node, 'name')
    if (typeof name === 'string' && name !== '') labels.push(name)
  }
  return labels
}

// リポジトリ情報を `owner/name` にする（どちらかが欠ければ空文字）
function extractRepository(content: JsonValue | undefined): string {
  const repository = member(content, 'repository')
  const owner = stringMember(member(repository, 'owner'), 'login')
  const name = stringMember(repository, 'name')
  return owner === '' || name === '' ? '' : `${owner}/${name}`
}

// キーが無いとき空文字になる値を取る
function memberOrEmpty(value: JsonValue | undefined, key: string): JsonValue {
  return member(value, key) ?? ''
}

/**
GraphQL の戻り値をフォーマット用の形式に変換する。
Draft Issue など content が無いアイテムは除く
*/
export function transformItems(rawItems: readonly JsonObject[], workflowFieldId: string): readonly BoardItem[] {
  const transformed: BoardItem[] = []
  for (const item of rawItems) {
    const content = member(item, 'content')
    if (isEmptyValue(content)) continue
    transformed.push({
      id: memberOrEmpty(item, 'id'),
      workflow: extractFieldValueById(item, workflowFieldId) ?? JSON_NULL,
      lane: valueName(member(item, 'lane')) ?? JSON_NULL,
      title: memberOrEmpty(content, 'title'),
      updatedAt: memberOrEmpty(item, 'updatedAt'),
      content: {
        number: member(content, 'number') ?? JSON_NULL,
        state: member(content, 'state') ?? JSON_NULL,
        url: member(content, 'url') ?? JSON_NULL,
        labels: extractLabels(content),
        repository: extractRepository(content),
      },
    })
  }
  return transformed
}

function countMember(value: JsonValue | undefined, key: string): number | undefined {
  const found = member(member(value, key), 'totalCount')
  return typeof found === 'number' ? found : undefined
}

function parentOf(content: JsonValue | undefined): BoardProgress['parent'] {
  const parent = member(content, 'parent')
  const repository = extractRepository(parent)
  const number = member(parent, 'number')
  return repository === '' || typeof number !== 'number' ? undefined : { repository, number }
}

/**
一覧の応答から、Issue ごとの着手の判定の入力を取る。キーは boardItemKey と同じ。Issue 以外と、番号の無いものは含めない
*/
export function readBoardProgress(rawItems: readonly JsonObject[], labelFieldName: string): ReadonlyMap<string, BoardProgress> {
  const progress = new Map<string, BoardProgress>()
  for (const item of rawItems) {
    const content = member(item, 'content')
    if (isEmptyValue(content) || member(content, 'blockedBy') === undefined) continue
    const key = boardItemKey({ content: { number: member(content, 'number'), repository: extractRepository(content) } })
    if (key === undefined) continue
    const issueType = member(member(content, 'issueType'), 'name')
    const blockedBy = member(member(content, 'blockedBy'), 'totalCount')
    progress.set(key, {
      issueType: typeof issueType === 'string' ? issueType : undefined,
      subIssues: countMember(content, 'subIssues') ?? 0,
      parent: parentOf(content),
      blockedBy: typeof blockedBy === 'number' ? blockedBy : undefined,
      label: extractFieldValueByName(item, labelFieldName),
    })
  }
  return progress
}

// キーに使う文字列（文字列はそのまま、他の値は Python の str と同じ書き方）
function displayText(value: JsonValue): string {
  return typeof value === 'string' ? value : pythonRepr(value)
}

/**
アイテムごとの判定の表を引くキー。`owner/repo#N` の小文字で、issueReferenceKey と同じ形になる。
リポジトリか番号が欠けたアイテムは undefined
*/
export function boardItemKey(item: BoardItem): string | undefined {
  const { number } = item.content
  const repository = item.content.repository ?? ''
  return repository === '' || number === undefined || number === null ? undefined : `${repository}#${displayText(number)}`.toLowerCase()
}
