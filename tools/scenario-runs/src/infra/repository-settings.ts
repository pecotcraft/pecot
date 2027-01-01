// リポジトリの設定の読み取りと、操作の前後の設定の比較。システム統合テストの実行中に変わる pecot の main は読み取らない
import { isDeepStrictEqual } from 'node:util'

import type { GithubRequests } from './github-requests.js'

type Json = Readonly<Record<string, unknown>>

/**
設定の項目の名前と値
*/
export type RepositorySettings = ReadonlyMap<string, unknown>

// 更新日時や Issue の件数は、操作が設定を変更しなくても変わるので、比較する項目を指定する
const REPOSITORY_ITEMS: readonly string[] = [
  'default_branch',
  'visibility',
  'archived',
  'has_issues',
  'has_projects',
  'has_wiki',
  'has_discussions',
  'has_pages',
  'allow_squash_merge',
  'allow_merge_commit',
  'allow_rebase_merge',
  'allow_auto_merge',
  'allow_update_branch',
  'delete_branch_on_merge',
  'squash_merge_commit_title',
  'squash_merge_commit_message',
  'merge_commit_title',
  'merge_commit_message',
]
const RULESET_ITEMS: readonly string[] = ['name', 'target', 'enforcement', 'bypass_actors', 'conditions', 'rules']
// conditions などは、権限があっても応答に無いことがある
const RULESET_REQUIRED_ITEMS: readonly string[] = ['bypass_actors']
const DIRECTORIES: readonly string[] = ['.github/workflows', '.pecot/config/projects']

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function listOf(value: unknown, endpoint: string): readonly Json[] {
  if (!Array.isArray(value)) throw new TypeError(`${endpoint} の応答が一覧でありません: ${JSON.stringify(value)}`)
  return value.filter(entry => isRecord(entry))
}

interface Items {
  readonly names: readonly string[]
  // 権限が不足すると返らない項目
  readonly required: readonly string[]
}

// トークンの権限が不足すると、GitHub は項目を返さない。前後の両方に無い項目を、変更が無いと判定しない
function itemsOf(value: unknown, { names, required }: Items, endpoint: string): readonly (readonly [string, unknown])[] {
  const entries = new Map(isRecord(value) ? Object.entries(value) : [])
  const missing = required.filter(name => entries.get(name) === undefined || entries.get(name) === null)
  if (missing.length > 0) throw new Error(`${endpoint} の応答に ${missing.join('・')} がありません。トークンの権限が不足している可能性があります`)
  return names.map(name => [name, entries.get(name)])
}

/**
リポジトリの設定・ruleset・main のワークフローと pecot の設定ファイルの SHA を読み取る
*/
export function readRepositorySettings({ request }: Pick<GithubRequests, 'request'>, repository: string): RepositorySettings {
  const base = `repos/${repository}`
  const settings = new Map<string, unknown>(itemsOf(request(base), { names: REPOSITORY_ITEMS, required: REPOSITORY_ITEMS }, base))
  // 組織の ruleset は、このリポジトリの設定でないので読み取らない
  const list = `${base}/rulesets?includes_parents=false&per_page=100`
  const rulesets = listOf(request(list), list)
  for (const { id } of rulesets) {
    const endpoint = `${base}/rulesets/${String(id)}`
    const ruleset = Object.fromEntries(itemsOf(request(endpoint), { names: RULESET_ITEMS, required: RULESET_REQUIRED_ITEMS }, endpoint))
    settings.set(`ruleset ${String(ruleset['name'])}`, ruleset)
  }
  for (const directory of DIRECTORIES) {
    const endpoint = `${base}/contents/${directory}?ref=main`
    // ディレクトリが無いと 404 が返る
    const files = listOf(request(endpoint) ?? [], endpoint)
    for (const file of files) settings.set(String(file['path']), file['sha'])
  }
  return settings
}

function valueText(settings: RepositorySettings, name: string): string {
  return settings.has(name) ? JSON.stringify(settings.get(name)) : '無し'
}

/**
操作の前後の設定が同じであることを確認する。異なる項目があるか、操作の前の設定が無ければ、例外を送出する
*/
export function requireSameSettings(before: RepositorySettings | undefined, after: RepositorySettings): void {
  if (before === undefined) throw new Error('操作の前の設定が読み取られていません')
  const names = new Set([...before.keys(), ...after.keys()])
  const different = [...names].filter(name => before.has(name) !== after.has(name) || !isDeepStrictEqual(before.get(name), after.get(name)))
  if (different.length === 0) return
  const lines = different.map(name => `${name}: 前 ${valueText(before, name)}、後 ${valueText(after, name)}`)
  throw new Error(`操作の前後で、リポジトリの設定が変わりました:\n${lines.join('\n')}`)
}
