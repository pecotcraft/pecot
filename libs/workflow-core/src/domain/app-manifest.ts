// 利用者が作成する GitHub App の manifest の組み立てと、インストールの権限の不足の判定。

import { compareStrings } from './python-format.js'

export type AppPermissionLevel = 'read' | 'write' | 'admin'

/**
GitHub App の manifest。項目の名前は GitHub の manifest の項目に合わせる
*/
export interface AppManifest {
  readonly name: string
  readonly url: string
  readonly redirect_url: string
  readonly public: boolean
  readonly default_permissions: Readonly<Record<string, AppPermissionLevel>>
}

export interface AppManifestOptions {
  readonly owner: string
  /**
  コールバックを受ける 127.0.0.1 のポート
  */
  readonly port: number
  /**
  省略すると pecot-<owner>
  */
  readonly name?: string
}

/**
manifest の権限に対して、インストールに無いか段階が弱い権限 1 つ
*/
export interface AppPermissionShortage {
  readonly name: string
  readonly required: AppPermissionLevel
  /**
  インストールの値。権限が無ければ undefined
  */
  readonly granted: string | undefined
}

const LEVEL_RANK: ReadonlyMap<string, number> = new Map([['read', 1], ['write', 2], ['admin', 3]])

function rankOf(level: string | undefined): number {
  return level === undefined ? 0 : LEVEL_RANK.get(level) ?? 0
}

/**
同梱の manifest の名前とリダイレクト先を、利用者ごとの値に置き換える
*/
export function buildAppManifest(template: AppManifest, options: AppManifestOptions): AppManifest {
  return {
    ...template,
    name: options.name ?? `pecot-${options.owner}`,
    redirect_url: `http://127.0.0.1:${String(options.port)}/callback`,
  }
}

/**
インストールの permissions のうち、manifest の権限に足りないものを名前の順に返す
*/
export function missingAppPermissions(
  granted: Readonly<Record<string, string>>,
  required: Readonly<Record<string, AppPermissionLevel>>,
): readonly AppPermissionShortage[] {
  const grantedLevels = new Map(Object.entries(granted))
  return Object.entries(required)
    .map(([name, level]) => ({ name, required: level, granted: grantedLevels.get(name) }))
    .filter(shortage => rankOf(shortage.granted) < rankOf(shortage.required))
    .toSorted((a, b) => compareStrings(a.name, b.name))
}
