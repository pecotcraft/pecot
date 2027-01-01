/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの下の、シナリオと実行の記録 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import type { Pickle } from '@cucumber/messages'

import type { ScenarioDefinition, ScenarioStep } from '../domain/allure.js'
import { featuresDirectory, recordDirectory, recordPath, scenarioIdOf } from '../domain/projects.js'
import type { ScenarioProject } from '../domain/projects.js'
import { byCodePoint, parseRunRecord } from '../domain/record.js'
import type { RunRecord, ScenarioRecord } from '../domain/record.js'
import type { ScenarioEntry } from '../domain/select.js'
import { filesAtMainBase } from './git.js'

interface Tagged {
  readonly tags: readonly { readonly name: string }[]
}

function tagNames(...nodes: readonly Tagged[]): Set<string> {
  return new Set(nodes.flatMap(node => node.tags.map(tag => tag.name)))
}

/**
.feature の Scenario を、行の順に返す。Rule の下の Scenario も含め、タグは Feature・Rule から受け継ぐ
*/
export function featureScenarios(file: string, feature: string): (ScenarioEntry & { readonly tags: ReadonlySet<string> })[] {
  const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher())
  const document = parser.parse(readFileSync(file, 'utf8')).feature
  if (document === undefined) return []
  const entries: (ScenarioEntry & { readonly tags: ReadonlySet<string> })[] = []
  const add = (scenario: Tagged & { readonly name: string, readonly location: { readonly line: number } }, ...parents: readonly Tagged[]): void => {
    const tags = tagNames(...parents, scenario)
    entries.push({ feature, id: scenarioIdOf(tags), name: scenario.name, line: scenario.location.line, kind: tags.has('@eval') ? 'eval' : 'assert', tags })
  }
  for (const child of document.children) {
    if (child.scenario !== undefined) add(child.scenario, document)
    const { rule } = child
    if (rule === undefined) continue
    for (const ruleChild of rule.children) {
      if (ruleChild.scenario !== undefined) add(ruleChild.scenario, document, rule)
    }
  }
  return entries
}

// project の features/ の下の .feature を、リポのルートからのパスの順に返す
function featureFiles(repositoryRoot: string, project: ScenarioProject): { readonly absolute: string, readonly feature: string }[] {
  const directory = featuresDirectory(project)
  const absolute = path.join(repositoryRoot, directory)
  const names = existsSync(absolute) ? readdirSync(absolute, { recursive: true, encoding: 'utf8' }) : []
  return names
    .map(name => name.split(path.sep).join('/'))
    .filter(name => name.endsWith('.feature') && !name.split('/').includes('node_modules'))
    .toSorted(byCodePoint)
    .map(name => ({ absolute: path.join(absolute, name), feature: path.posix.join(directory, name) }))
}

/**
タグがシステムテストかシステム統合テストのテストレベルか。test-features.mjs が実行する Scenario を決める。tag があれば、そのタグのあるものだけにする
*/
export function isOutsideScenario(tags: ReadonlySet<string>, project: ScenarioProject, tag?: string): boolean {
  const outside = tag === undefined ? project.outsideTags : [tag]
  return (tags.has('@system') || tags.has('@system-integration')) && (outside === undefined || outside.some(name => tags.has(name)))
}

/**
project の features/ の下の .feature から、@system と @system-integration の Scenario を、パスと行の順に返す。tag があれば、そのタグのあるものだけにする
*/
export function listScenarios(repositoryRoot: string, project: ScenarioProject, tag?: string): ScenarioEntry[] {
  return featureFiles(repositoryRoot, project).flatMap(file => featureScenarios(file.absolute, file.feature)
    .filter(entry => isOutsideScenario(entry.tags, project, tag))
    .map(({ feature, id, name: scenario, line, kind }) => ({ feature, id, name: scenario, line, kind })))
}

const STEP_KEYWORDS = new Map<string, ScenarioStep['keyword']>([['Context', 'Given'], ['Action', 'When'], ['Outcome', 'Then']])

/**
project の @system と @system-integration の Scenario を、Cucumber.js が実行する単位（pickle）の step とともに返す。順はパスと行の順で、Background の step も含む
*/
export function scenarioDefinitions(repositoryRoot: string, project: ScenarioProject): ScenarioDefinition[] {
  return featureFiles(repositoryRoot, project).flatMap((file) => {
    const document = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher()).parse(readFileSync(file.absolute, 'utf8'))
    const featureName = document.feature?.name ?? ''
    const scenarioLines = new Map((document.feature?.children ?? [])
      .flatMap(child => [child.scenario, ...(child.rule?.children ?? []).map(ruleChild => ruleChild.scenario)])
      .filter(scenario => scenario !== undefined)
      .map(scenario => [scenario.id, scenario.location.line]))
    const ruleNames = new Map<number | undefined, string>()
    const rules = (document.feature?.children ?? []).flatMap(child => child.rule ?? [])
    for (const rule of rules) {
      for (const child of rule.children) ruleNames.set(child.scenario?.location.line, rule.name)
    }
    const entries = new Map(featureScenarios(file.absolute, file.feature).map(entry => [entry.line, entry]))
    // Scenario Outline は Examples の行ごとの pickle になる。記録は Scenario ごとに 1 つなので、最初の行の pickle だけを使う
    const firstPickles = new Map<number, Pickle>()
    for (const pickle of compile(document, file.feature, IdGenerator.incrementing())) {
      const line = scenarioLines.get(pickle.astNodeIds[0] ?? '')
      if (line !== undefined && !firstPickles.has(line)) firstPickles.set(line, pickle)
    }
    return [...firstPickles]
      .filter(([, pickle]) => isOutsideScenario(new Set(pickle.tags.map(tag => tag.name)), project))
      .map(([line, pickle]) => {
        const entry = entries.get(line)
        if (entry === undefined) throw new Error(`${file.feature} の ${String(line)} 行の Scenario が見つかりません`)
        let keyword: ScenarioStep['keyword'] = 'Given'
        const steps = pickle.steps.map((step) => {
          keyword = STEP_KEYWORDS.get(step.type ?? '') ?? keyword
          return { keyword, text: step.text }
        })
        return { feature: entry.feature, id: entry.id, name: entry.name, line: entry.line, kind: entry.kind, featureName, ruleName: ruleNames.get(line) ?? '', tags: pickle.tags.map(tag => tag.name), steps }
      })
  })
}

export interface RunRecordFile {
  /**
  リポのルートからのパス
  */
  readonly file: string
  readonly record: RunRecord
}

// ディレクトリの直下の .json の名前を、コードポイントの順に返す
function jsonNames(directory: string): string[] {
  return existsSync(directory)
    ? readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name.endsWith('.json'))
        .map(entry => entry.name)
        .toSorted(byCodePoint)
    : []
}

// runs/ の直下の .json は、1 つのファイルにまとめていた形の記録。読み飛ばすと記録を見失うので失敗にする
function rejectFlatRecords(repositoryRoot: string, runs: string): void {
  const [flat] = jsonNames(path.join(repositoryRoot, runs))
  if (flat !== undefined) throw new Error(`実行の記録を runs/ の直下に置けません。runs/<.feature の名前>/ の下の形にしてください: ${path.posix.join(runs, flat)}`)
}

function readRunRecord(repositoryRoot: string, file: string): RunRecordFile {
  return { file, record: parseRunRecord(readJsonFile(path.join(repositoryRoot, file)), file) }
}

/**
.feature の記録のファイルを、パスの順に読む
*/
export function readRunRecords(repositoryRoot: string, feature: string): RunRecordFile[] {
  const directory = recordDirectory(feature)
  rejectFlatRecords(repositoryRoot, path.posix.dirname(directory))
  return jsonNames(path.join(repositoryRoot, directory)).map(name => readRunRecord(repositoryRoot, path.posix.join(directory, name)))
}

/**
project の features/ の下のすべての記録のファイルを、パスの順に読む。feature は記録のディレクトリから決める
*/
export function readProjectRunRecords(repositoryRoot: string, project: ScenarioProject): (RunRecordFile & { readonly feature: string })[] {
  const features = featuresDirectory(project)
  const absolute = path.join(repositoryRoot, features)
  const names = existsSync(absolute) ? readdirSync(absolute, { recursive: true, encoding: 'utf8' }) : []
  const runs = names
    .map(name => path.posix.join(features, name.split(path.sep).join('/')))
    .filter(name => path.posix.basename(name) === 'runs' && !name.split('/').includes('node_modules'))
    .toSorted(byCodePoint)
  return runs.flatMap((directory) => {
    rejectFlatRecords(repositoryRoot, directory)
    return readdirSync(path.join(repositoryRoot, directory), { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
      .toSorted(byCodePoint)
      .flatMap((name) => {
        const feature = path.posix.join(path.posix.dirname(directory), `${name}.feature`)
        return readRunRecords(repositoryRoot, feature).map(found => ({ ...found, feature }))
      })
  })
}

/**
1 回の実行の記録のファイルを書き込み、同じ Scenario の記録のうち main との分岐点に無いものを削除する。
分岐点の記録を削除すると、ほかのブランチの記録とのマージが rename/rename のコンフリクトになる
*/
export function writeScenarioRecord(repositoryRoot: string, feature: string, id: string, record: ScenarioRecord): string {
  const file = recordPath(feature, id, record.executed_at, record.commit)
  const others = readRunRecords(repositoryRoot, feature).filter(found => found.record.scenario === id && found.file !== file)
  const base = others.length === 0 ? new Set<string>() : filesAtMainBase(repositoryRoot, [recordDirectory(feature)])
  const absolute = path.join(repositoryRoot, file)
  mkdirSync(path.dirname(absolute), { recursive: true })
  const content: RunRecord = { schema: 4, feature, scenario: id, ...record }
  writeFileSync(absolute, `${JSON.stringify(content, undefined, 2)}\n`)
  for (const other of others) {
    if (!base.has(other.file)) removeFile(repositoryRoot, other.file)
  }
  return file
}

export function isExistingFile(repositoryRoot: string, file: string): boolean {
  return existsSync(path.join(repositoryRoot, file))
}

export function removeFile(repositoryRoot: string, file: string): void {
  rmSync(path.join(repositoryRoot, file))
}

export function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  }
  catch (error) {
    throw new Error(`JSON のファイルを読めません: ${file}（${error instanceof Error ? error.message : String(error)}）`, { cause: error })
  }
}

/**
stream-json のファイルを行ごとに読む。空行は読まない
*/
export function readStream(file: string): unknown[] {
  const lines: unknown[] = []
  for (const [index, line] of readFileSync(file, 'utf8').split('\n').entries()) {
    if (line.trim() === '') continue
    try {
      lines.push(JSON.parse(line))
    }
    catch {
      throw new Error(`stream-json の ${String(index + 1)} 行目を JSON として読めません: ${file}`)
    }
  }
  return lines
}

/**
Allure の結果を <out>/<uuid>-result.json に書く
*/
export function writeAllureResult(out: string, result: { readonly uuid: string }): string {
  mkdirSync(out, { recursive: true })
  const file = path.join(out, `${result.uuid}-result.json`)
  writeFileSync(file, `${JSON.stringify(result)}\n`)
  return file
}
