// テスト用のリポの作り方を書くシナリオ（YAML）の型と読み込み。
// YAML は unknown として読み、型ガードで形を確かめる。形が崩れていれば読み込みの時点で落とす。
import { parse } from 'yaml'

import { isRecord } from './baseline.js'

/**
id の `<path>-<kind>` の kind
*/
export type Kind = 'ok' | 'usage' | 'state'
export const KINDS: readonly Kind[] = ['ok', 'usage', 'state']

/**
ファイルの中身。文字列か、symlink の指す先
*/
export type FileSpec = string | Readonly<{ symlink: string }>

export interface CommitSetup {
  readonly message: string
  readonly files: Readonly<Record<string, FileSpec>>
}

export interface BranchSetup {
  readonly name: string
  /**
  main から分けたブランチの上に積むコミット
  */
  readonly commits: readonly CommitSetup[]
}

export interface TagSetup {
  readonly name: string
  /**
  タグを付けるブランチ名。無ければ最終的な HEAD
  */
  readonly at: string | undefined
  readonly isPushed: boolean
}

export interface RepositorySetup {
  readonly owner: string
  readonly name: string
  readonly host: string
  /**
  最後に checkout しているブランチ
  */
  readonly branch: string
  /**
  初期コミットの上に積むコミット
  */
  readonly commits: readonly CommitSetup[]
  /**
  main から分けて origin へ push するブランチ。HEAD は branch のまま
  */
  readonly branches: readonly BranchSetup[]
  readonly tags: readonly TagSetup[]
  /**
  作業ツリーに置くだけのファイル（コミットしない）
  */
  readonly files: Readonly<Record<string, FileSpec>>
}

export interface Scenario {
  readonly id: string
  /**
  呼ぶツールの名前
  */
  readonly tool: string
  readonly arguments: Readonly<Record<string, unknown>>
  readonly setup: Readonly<{
    repo: RepositorySetup
    /**
    repo の中で実行するディレクトリ（repo ルートからの相対）。既定は repo ルート
    */
    cwd: string
    /**
    データ置き場（CLAUDE_PLUGIN_DATA）に置くファイル
    */
    data: Readonly<Record<string, FileSpec>>
    env: Readonly<Record<string, string>>
    /**
    gh stub が `gh auth token` で返すトークン。無ければ exit 1
    */
    ghToken: string | undefined
  }>
}

function fail(id: string, message: string): never {
  throw new TypeError(`scenario ${id}: ${message}`)
}

function optionalString(id: string, record: Readonly<Record<string, unknown>>, key: string, fallback: string): string {
  const value: unknown = Reflect.get(record, key)
  if (value === undefined) return fallback
  if (typeof value !== 'string') return fail(id, `${key} が文字列ではありません`)
  return value
}

function recordOf(id: string, value: unknown, label: string): Readonly<Record<string, unknown>> {
  if (value === undefined) return {}
  if (!isRecord(value)) return fail(id, `${label} がオブジェクトではありません`)
  return value
}

function assertKeys(id: string, record: Readonly<Record<string, unknown>>, allowed: readonly string[], label: string): void {
  const unknownKeys = Object.keys(record).filter(key => !allowed.includes(key))
  if (unknownKeys.length > 0) fail(id, `${label} に未知のキーがあります: ${unknownKeys.join(', ')}`)
}

function fileSpecs(id: string, value: unknown, label: string): Readonly<Record<string, FileSpec>> {
  const entries = Object.entries(recordOf(id, value, label)).map(([name, spec]): [string, FileSpec] => {
    if (typeof spec === 'string') return [name, spec]
    if (isRecord(spec) && typeof spec['symlink'] === 'string' && Object.keys(spec).length === 1) {
      return [name, { symlink: spec['symlink'] }]
    }
    return fail(id, `${label}.${name} は文字列か { symlink: <先> } にしてください`)
  })
  return Object.fromEntries(entries)
}

function stringRecord(id: string, value: unknown, label: string): Readonly<Record<string, string>> {
  const entries = Object.entries(recordOf(id, value, label)).map(([key, item]): [string, string] => {
    return typeof item === 'string' ? [key, item] : fail(id, `${label}.${key} が文字列ではありません`)
  })
  return Object.fromEntries(entries)
}

function commitSetups(id: string, value: unknown, label: string): readonly CommitSetup[] {
  if (value !== undefined && !Array.isArray(value)) fail(id, `${label} が配列ではありません`)
  const commits = (Array.isArray(value) ? value : []).map((item: unknown) => {
    const commit = recordOf(id, item, `${label}[]`)
    assertKeys(id, commit, ['message', 'files'], `${label}[]`)
    return {
      message: optionalString(id, commit, 'message', ''),
      files: fileSpecs(id, commit['files'], `${label}[].files`),
    }
  })
  if (commits.some(commit => commit.message === '')) fail(id, `${label}[].message が必要です`)
  return commits
}

function listOf(id: string, value: unknown, label: string): readonly unknown[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) return fail(id, `${label} が配列ではありません`)
  return value
}

function requiredName(id: string, record: Readonly<Record<string, unknown>>, label: string): string {
  const name = optionalString(id, record, 'name', '')
  if (name === '') fail(id, `${label}[].name が必要です`)
  return name
}

function branchSetups(id: string, value: unknown): readonly BranchSetup[] {
  return listOf(id, value, 'setup.repo.branches').map((item: unknown) => {
    if (typeof item === 'string') fail(id, 'setup.repo.branches[] は name と commits を持つオブジェクトにしてください')
    const branch = recordOf(id, item, 'setup.repo.branches[]')
    assertKeys(id, branch, ['name', 'commits'], 'setup.repo.branches[]')
    return {
      name: requiredName(id, branch, 'setup.repo.branches'),
      commits: commitSetups(id, branch['commits'], 'setup.repo.branches[].commits'),
    }
  })
}

function tagSetups(id: string, value: unknown): readonly TagSetup[] {
  return listOf(id, value, 'setup.repo.tags').map((item: unknown) => {
    const tag = recordOf(id, item, 'setup.repo.tags[]')
    assertKeys(id, tag, ['name', 'at', 'push'], 'setup.repo.tags[]')
    const push = tag['push']
    if (push !== undefined && typeof push !== 'boolean') fail(id, 'setup.repo.tags[].push が真偽値ではありません')
    return {
      name: requiredName(id, tag, 'setup.repo.tags'),
      at: tag['at'] === undefined ? undefined : optionalString(id, tag, 'at', ''),
      isPushed: push === true,
    }
  })
}

function repositorySetup(id: string, value: unknown): RepositorySetup {
  const repository = recordOf(id, value, 'setup.repo')
  assertKeys(id, repository, ['owner', 'name', 'host', 'branch', 'commits', 'branches', 'tags', 'files'], 'setup.repo')
  const commits = commitSetups(id, repository['commits'], 'setup.repo.commits')
  return {
    owner: optionalString(id, repository, 'owner', 'acme'),
    name: optionalString(id, repository, 'name', 'demo'),
    host: optionalString(id, repository, 'host', 'ghes.example.com'),
    branch: optionalString(id, repository, 'branch', 'main'),
    commits,
    branches: branchSetups(id, repository['branches']),
    tags: tagSetups(id, repository['tags']),
    files: fileSpecs(id, repository['files'], 'setup.repo.files'),
  }
}

/**
id から、ツール名（`_` を `-` にしたもの）の次に来る kind を取り出す。形が合わなければ undefined
*/
export function kindOf(scenario: Readonly<Pick<Scenario, 'id' | 'tool'>>): Kind | undefined {
  const prefix = `${scenario.tool.replaceAll('_', '-')}-`
  if (!scenario.id.startsWith(prefix)) return undefined
  const [kind] = scenario.id.slice(prefix.length).split('-', 1)
  return KINDS.find(candidate => candidate === kind)
}

export function parseScenario(id: string, text: string): Scenario {
  const root = recordOf(id, parse(text), 'ルート')
  assertKeys(id, root, ['id', 'tool', 'arguments', 'setup'], 'ルート')
  if (root['id'] !== id) fail(id, `id がファイル名と違います: ${String(root['id'])}`)
  const tool = optionalString(id, root, 'tool', '')
  if (tool === '') fail(id, 'tool が必要です')
  const setup = recordOf(id, root['setup'], 'setup')
  assertKeys(id, setup, ['repo', 'cwd', 'data', 'env', 'gh'], 'setup')
  const gh = recordOf(id, setup['gh'], 'setup.gh')
  assertKeys(id, gh, ['token'], 'setup.gh')
  const scenario: Scenario = {
    id,
    tool,
    arguments: recordOf(id, root['arguments'], 'arguments'),
    setup: {
      repo: repositorySetup(id, setup['repo']),
      cwd: optionalString(id, setup, 'cwd', '.'),
      data: fileSpecs(id, setup['data'], 'setup.data'),
      env: stringRecord(id, setup['env'], 'setup.env'),
      ghToken: gh['token'] === undefined ? undefined : optionalString(id, gh, 'token', ''),
    },
  }
  if (kindOf(scenario) === undefined) {
    fail(id, `id は <tool の _ を - にしたもの>-<${KINDS.join('|')}>[-<詳細>] にしてください`)
  }
  return scenario
}
