/* eslint-disable security/detect-non-literal-fs-filename -- パスはプロジェクトルート配下の設定ディレクトリと、呼び出し側が渡す設定ファイル */
// プロジェクト設定（`.pecot/config/projects/*.json`）の読み書き。モデルと判定は domain/config.ts にある。

import { existsSync, mkdirSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { hinted, inputHint, placeholder } from '../domain/command-hint.js'
import type { HintedText } from '../domain/command-hint.js'
import { ConfigError, findRepository, parseProjectConfig, serializeProjectConfig } from '../domain/config.js'
import type { ProjectConfig } from '../domain/config.js'
import { InvalidValueError } from '../domain/errors.js'
import type { ConfigFileEntry } from '../domain/migration.js'
import { parseJsonText } from '../domain/json.js'
import { isSameRepository, splitOwnerRepository } from '../domain/repository-resolver.js'
import type { RepositoryReference } from '../domain/repository-resolver.js'
import { compareStrings, pythonStrip, ValidationFailure } from '../domain/python-format.js'
import { isFileNotFound } from './os-error.js'
import { CONFIG_DIR, projectRoot, resolveRealPath } from './paths.js'
import { readTextFile } from './text-file.js'

/**
設定ディレクトリ（`{プロジェクトルート}/.pecot/config`）
*/
export function configDirectory(): string {
  return path.join(projectRoot(), CONFIG_DIR)
}

/**
プロジェクト設定ディレクトリ（`.pecot/config/projects`）
*/
export function projectsDirectory(): string {
  return path.join(configDirectory(), 'projects')
}

// 設定の値から、読んだファイルの実パスを引く。書き込みの失敗の案内（project activate <名前>）に使う
const SOURCE_PATHS = new WeakMap<ProjectConfig, string>()

/**
loadConfig で読んだ設定のファイルの実パス。ファイルから読んでいない設定は undefined
*/
export function configSourcePath(config: ProjectConfig): string | undefined {
  return SOURCE_PATHS.get(config)
}

/**
JSON ファイルから設定を読む。無ければ ConfigError、JSON の構文や形が不正なら `invalid config file: {パス}: {詳細}` の ConfigError。
詳細は、形の不正なら `場所: 本文` を `; ` でつないだもの（Python と同じ）、構文の不正なら JSON パーサーの文（Python の JSONDecodeError の文とは違う）
*/
export function loadConfig(file: string): ProjectConfig {
  if (!existsSync(file)) throw new ConfigError(`config file not found: ${file}`)
  try {
    const config = parseProjectConfig(parseJsonText(readTextFile(file)))
    SOURCE_PATHS.set(config, resolveRealPath(file))
    return config
  }
  catch (error: unknown) {
    if (error instanceof ValidationFailure) {
      const detail = error.issues.map(issue => `${issue.location.map(String).join('.')}: ${issue.message}`).join('; ')
      throw new ConfigError(`invalid config file: ${file}: ${detail}`, { cause: error })
    }
    if (error instanceof InvalidValueError) throw new ConfigError(`invalid config file: ${file}: ${error.message}`, { cause: error })
    throw error
  }
}

/**
設定を JSON ファイルに保存する。親ディレクトリが無ければ作る
*/
export function saveConfig(config: ProjectConfig, file: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, serializeProjectConfig(config))
}

/**
.active ファイルが指すアクティブ設定のパス。中身は .active のあるディレクトリ基準の相対パス（絶対パスも可）。
設定されていない・指す先が無いときは undefined
*/
export function getActiveConfigPath(): string | undefined {
  return activeConfigPathIn(projectsDirectory())
}

function activeConfigPathIn(directory: string): string | undefined {
  const activeFile = path.join(directory, '.active')
  if (!existsSync(activeFile)) return undefined
  const raw = pythonStrip(readTextFile(activeFile))
  if (raw === '') return undefined
  const configPath = resolveRealPath(path.resolve(path.dirname(activeFile), raw))
  return existsSync(configPath) ? configPath : undefined
}

export function loadActiveConfig(): ProjectConfig | undefined {
  const configPath = getActiveConfigPath()
  return configPath === undefined ? undefined : loadConfig(configPath)
}

/**
projects/ にある設定の名前（拡張子 .json を除く。名前順）。ディレクトリが無ければ空
*/
export function listProjectConfigNames(): readonly string[] {
  return configNamesIn(projectsDirectory())
}

function configNamesIn(directory: string): readonly string[] {
  try {
    return readdirSync(directory).filter(name => name.endsWith('.json')).map(name => name.slice(0, -'.json'.length)).toSorted(compareStrings)
  }
  catch (error: unknown) {
    if (isFileNotFound(error)) return []
    throw error
  }
}

/**
projects/ にある設定ファイルの名前と、中身が指すボード（名前順）。読み取れないファイルがあれば ConfigError
*/
export function listProjectConfigEntries(): readonly ConfigFileEntry[] {
  return listProjectConfigNames().map((name) => {
    const fileName = `${name}.json`
    const config = loadConfig(path.join(projectsDirectory(), fileName))
    return { fileName, host: config.host, owner: config.owner, number: config.project.number }
  })
}

/**
設定ファイルの名前を変える
*/
export function renameConfig(from: string, to: string): void {
  renameSync(from, to)
}

/**
アクティブ設定を設定する。.active には .active のあるディレクトリ基準の相対パスを書く。ファイルが無ければ ConfigError
*/
export function setActiveConfig(file: string): void {
  if (!existsSync(file)) throw new ConfigError(`config file not found: ${file}`)
  const activeFile = path.join(projectsDirectory(), '.active')
  mkdirSync(path.dirname(activeFile), { recursive: true })
  const relative = path.relative(path.resolve(path.dirname(activeFile)), path.resolve(file))
  writeFileSync(activeFile, `${relative}\n`)
}

/**
設定と、その名前・実パス。name は projects/ の中なら拡張子を除いたファイル名、外ならパス（project activate に渡せる形）
*/
export interface FoundConfig {
  readonly name: string
  readonly path: string
  readonly config: ProjectConfig
}

/**
project activate に渡せる設定の名前。projects/ の中なら拡張子を除いたファイル名、外ならパスそのもの
*/
export function projectNameOf(configPath: string): string {
  return configNameIn(projectsDirectory(), configPath)
}

function configNameIn(directory: string, configPath: string): string {
  return path.dirname(configPath) === resolveRealPath(directory) ? path.basename(configPath, '.json') : configPath
}

function foundAt(directory: string, file: string): FoundConfig {
  const config = loadConfig(file)
  const realPath = configSourcePath(config) ?? resolveRealPath(file)
  return { name: configNameIn(directory, realPath), path: realPath, config }
}

/**
projects/ の設定を名前で読む。`.json` は省ける。その名前の設定が無ければ undefined
*/
export function loadNamedConfig(name: string): FoundConfig | undefined {
  return namedConfigIn(projectsDirectory(), name)
}

function namedConfigIn(directory: string, name: string): FoundConfig | undefined {
  // 一覧は projects/ の *.json の名前なので、一致すれば ../ などの外のパスにならない
  const bare = name.endsWith('.json') ? name.slice(0, -'.json'.length) : name
  return configNamesIn(directory).includes(bare) ? foundAt(directory, path.join(directory, `${bare}.json`)) : undefined
}

/**
設定が対象のリポを含むか。repositories にあるか、aggregation_repo と一致すれば含む（aggregation_repo は repositories に無くてよい）
*/
export function hasRepository(config: ProjectConfig, target: Readonly<RepositoryReference>): boolean {
  const aggregation = splitOwnerRepository(config.aggregation_repo ?? '')
  return findRepository(config, target.owner, target.repository) !== undefined || (aggregation !== undefined && isSameRepository(aggregation, target))
}

/**
対象のリポを含む設定（projects/ の *.json と、.active の指す設定）。名前順。形の誤った設定は、関係が無くても ConfigError
*/
export function findConfigsForRepository(target: Readonly<RepositoryReference>): readonly FoundConfig[] {
  return configsForRepositoryIn(projectsDirectory(), target)
}

/**
すべての設定（projects/ の *.json を名前順に、続けて .active の指す projects/ の外の設定）。形の誤った設定があれば ConfigError
*/
export function listAllConfigs(): readonly FoundConfig[] {
  return allConfigsIn(projectsDirectory())
}

function allConfigsIn(directory: string): readonly FoundConfig[] {
  const all = configNamesIn(directory).map(name => foundAt(directory, path.join(directory, `${name}.json`)))
  const active = activeConfigPathIn(directory)
  if (active !== undefined && all.every(found => found.path !== active)) all.push(foundAt(directory, active))
  return all
}

function configsForRepositoryIn(directory: string, target: Readonly<RepositoryReference>): readonly FoundConfig[] {
  return allConfigsIn(directory).filter(found => hasRepository(found.config, target))
}

export type ConfigLookup
  = | { readonly kind: 'found', readonly found: FoundConfig }
    | { readonly kind: 'none' }
    | { readonly kind: 'ambiguous', readonly candidates: readonly FoundConfig[] }
    | { readonly kind: 'unknown-project', readonly project: string }
    | { readonly kind: 'not-in-project', readonly found: FoundConfig }

/**
対象のリポから設定を決める。project を渡せばその名前の設定、無ければ対象のリポを含む設定。
候補が 2 つ以上なら、.active の指す設定が候補にあればそれを使う
*/
export function findConfigFor(target: Readonly<RepositoryReference>, project?: string): ConfigLookup {
  return configLookupIn(projectsDirectory(), target, project)
}

function configLookupIn(directory: string, target: Readonly<RepositoryReference>, project: string | undefined): ConfigLookup {
  if (project !== undefined) {
    const named = namedConfigIn(directory, project)
    if (named === undefined) return { kind: 'unknown-project', project }
    return hasRepository(named.config, target) ? { kind: 'found', found: named } : { kind: 'not-in-project', found: named }
  }
  const candidates = configsForRepositoryIn(directory, target)
  const [only] = candidates
  if (only === undefined) return { kind: 'none' }
  if (candidates.length === 1) return { kind: 'found', found: only }
  const active = activeConfigPathIn(directory)
  const chosen = candidates.find(found => found.path === active)
  return chosen === undefined ? { kind: 'ambiguous', candidates } : { kind: 'found', found: chosen }
}

function availableLine(names: readonly string[]): string {
  return `available: ${names.length === 0 ? '(none)' : names.join(', ')}`
}

/**
findConfigFor が設定を選べなかったときの文と失敗の名前。commandPath は `project` の入力の案内に使う
*/
export function configLookupFailure(lookup: Exclude<ConfigLookup, { readonly kind: 'found' }>, target: Readonly<RepositoryReference>, commandPath: readonly string[]): { readonly message: string | HintedText, readonly kind: 'no-active-project' | 'project-not-found' | 'repo-not-in-project' } {
  const repository = `${target.owner}/${target.repository}`
  switch (lookup.kind) {
    case 'none': {
      return { message: `${repository} is not in any project config\n${availableLine(listProjectConfigNames())}`, kind: 'repo-not-in-project' }
    }
    case 'ambiguous': {
      return { message: ambiguousMessage(`${repository} is in ${String(lookup.candidates.length)} project configs`, lookup.candidates.map(found => found.name), commandPath), kind: 'no-active-project' }
    }
    case 'unknown-project': {
      return { message: unknownProjectMessage(lookup.project), kind: 'project-not-found' }
    }
    case 'not-in-project': {
      return { message: `${repository} is not in project config ${lookup.found.name}`, kind: 'repo-not-in-project' }
    }
  }
}

/**
設定ファイルの repositories に追加する項目の案内
*/
export function repositoryEntryHint(target: Readonly<RepositoryReference>): string {
  return `an entry with "owner": "${target.owner}", "name": "${target.repository}" and "develop_branch" to repositories`
}

/**
対象のリポをどの設定も含まないときの、登録の案内。projects/ のすべての設定ファイルの絶対パスを添える
*/
export function registrationHint(target: Readonly<RepositoryReference>): string {
  const directory = projectsDirectory()
  const files = listProjectConfigNames().map(name => path.join(directory, `${name}.json`))
  return `add ${repositoryEntryHint(target)} of the config file of its board: ${files.join(', ')}`
}

/**
設定が 2 つ以上あって選べないときの文。`project` の入力の案内と候補の名前を添える
*/
export function ambiguousMessage(headline: string, names: readonly string[], commandPath: readonly string[]): HintedText {
  return hinted`${headline}\nchoose one with ${inputHint(commandPath, 'project', placeholder('NAME'))}\n${availableLine(names)}`
}

/**
`project` の名前の設定が無いときの文
*/
export function unknownProjectMessage(project: string): string {
  return `project config not found: ${project}\n${availableLine(listProjectConfigNames())}`
}
