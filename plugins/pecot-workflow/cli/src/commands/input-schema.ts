// ツールの入力（zod）から JSON Schema を作り、定義書（generated.json）と同じ形にそろえる。
import { byName } from '@pecot/workflow-core/commands-shared/names.js'

export type JsonObject = Readonly<Record<string, unknown>>

export interface InputSchema {
  readonly type: 'object'
  readonly properties: Readonly<Record<string, JsonObject>>
  readonly required: readonly string[]
  readonly additionalProperties: false
}

/**
引数の中のキーの順。ここに無いキーは後ろに、名前の順で付ける
*/
const SCHEMA_KEY_ORDER = ['type', 'anyOf', 'items', 'properties', 'required', 'additionalProperties', 'enum', 'minimum', 'maximum', 'minItems', 'minLength', 'default', 'description']

/**
z.int() が付ける安全な整数の端
*/
const SAFE_INTEGER_EDGES = new Set([Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER])

/**
contracts の表に載せる type
*/
const TYPES = new Set(['string', 'integer', 'number', 'boolean', 'array', 'object', 'null'])

export function isRecord(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function keyRank(key: string): number {
  const index = SCHEMA_KEY_ORDER.indexOf(key)
  return index === -1 ? SCHEMA_KEY_ORDER.length : index
}

function sortedNames(names: unknown): unknown {
  return Array.isArray(names) && names.every(name => typeof name === 'string') ? names.toSorted(byName) : names
}

/**
入れ子のスキーマ（items・additionalProperties・anyOf の枝・properties の値）にも normalizeProperty を当てる。
properties と required は、最上位の normalizeInput と同じく名前の順にする
*/
function normalizeValue(key: string, value: unknown, where: string): unknown {
  if ((key === 'items' || key === 'additionalProperties') && isRecord(value)) return normalizeProperty(value, where)
  if (key === 'anyOf' && Array.isArray(value)) return value.map((branch: unknown) => normalizeProperty(isRecord(branch) ? branch : {}, where))
  if (key === 'properties' && isRecord(value)) {
    return Object.fromEntries(Object.entries(value).toSorted(([left], [right]) => byName(left, right)).map(([name, property]) => [name, normalizeProperty(isRecord(property) ? property : {}, where)]))
  }
  return key === 'required' ? sortedNames(value) : value
}

/**
引数 1 つの JSON Schema を、キーの順をそろえ、z.int() の端を外した形にする。
表に無いキーと type は、where を付けて例外で止める
*/
function normalizeProperty(schema: JsonObject, where: string): JsonObject {
  const entries = Object.entries(schema)
    .filter(([key, value]) => !(typeof value === 'number' && (key === 'minimum' || key === 'maximum') && SAFE_INTEGER_EDGES.has(value)))
    .map(([key, value]): [string, unknown] => {
      if (!SCHEMA_KEY_ORDER.includes(key)) throw new TypeError(`${where}: unsupported JSON Schema key ${key}`)
      if (key === 'type' && !(typeof value === 'string' && TYPES.has(value))) throw new TypeError(`${where}: unsupported type ${JSON.stringify(value)}`)
      return [key, normalizeValue(key, value, where)]
    })
    .toSorted(([left], [right]) => keyRank(left) - keyRank(right))
  return Object.fromEntries(entries)
}

/**
ツールが自分の入力として持つ共通の項目の印。ToolDefinition の同じ名前の項目
*/
export interface OwnedInputs {
  readonly hasOwnRepo: boolean
  readonly hasOwnDirectory: boolean
}

/**
共通の repo と directory を除いて、input を正規化する。どちらも defineTool が足したもので、ツール自身の入力ではない。
自分の入力として持つツール（hasOwnRepo・hasOwnDirectory）の項目は、ツール自身の入力なので残す
*/
export function normalizeInput(schema: JsonObject, tool: string, owned: OwnedInputs): InputSchema {
  const { properties, required } = schema
  const isKept = (name: string): boolean => (name !== 'repo' || owned.hasOwnRepo) && (name !== 'directory' || owned.hasOwnDirectory)
  const own = (isRecord(properties) ? Object.entries(properties) : []).filter(([name]) => isKept(name))
  const names = (Array.isArray(required) ? required.filter((name): name is string => typeof name === 'string') : []).filter(name => isKept(name))
  return {
    type: 'object',
    properties: Object.fromEntries(own.toSorted(([left], [right]) => byName(left, right)).map(([name, property]) => [name, normalizeProperty(isRecord(property) ? property : {}, `${tool}: ${name}`)])),
    required: names.toSorted(byName),
    additionalProperties: false,
  }
}
