/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの下の、シナリオと実行の記録 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, compile, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import type { Pickle } from '@cucumber/messages'

import type { ScenarioDefinition, ScenarioStep } from '../domain/allure.js'
import { featuresDirectory, recordPath } from '../domain/projects.js'
import type { ScenarioProject } from '../domain/projects.js'
import { byCodePoint, parseRecord, withScenario } from '../domain/record.js'
import type { FeatureRecord, ScenarioRecord } from '../domain/record.js'
import type { ScenarioEntry } from '../domain/select.js'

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
    entries.push({ feature, name: scenario.name, line: scenario.location.line, kind: tags.has('@eval') ? 'eval' : 'assert', tags })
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

// project の <tests>/features/ の下の .feature を、リポのルートからのパスの順に返す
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
タグがシステムテストかシステム統合テストのテストレベルか。test-features-system が実行する Scenario を決める
*/
export function isSystemLevel(tags: ReadonlySet<string>): boolean {
  return tags.has('@system') || tags.has('@system-integration')
}

/**
project の <tests>/features/ の下の .feature から、@system と @system-integration の Scenario を、パスと行の順に返す
*/
export function listScenarios(repositoryRoot: string, project: ScenarioProject): ScenarioEntry[] {
  return featureFiles(repositoryRoot, project).flatMap(file => featureScenarios(file.absolute, file.feature)
    .filter(entry => isSystemLevel(entry.tags))
    .map(({ feature, name: scenario, line, kind }) => ({ feature, name: scenario, line, kind })))
}

const STEP_KEYWORDS = new Map<string, ScenarioStep['keyword']>([['Context', 'Given'], ['Action', 'When'], ['Outcome', 'Then']])

project の @system と @system-integration の Scenario を、Cucumber.js が実行する単位（pickle）の step とともに返す。順はパスと行の順で、Background の step も含む
project の @system と @system-integration の Scenario を、Cucumber.js が実行する単位（pickle）の step とともに、パスと行の順に返す。Background の step も含む
*/
export function scenarioDefinitions(repositoryRoot: string, project: ScenarioProject): ScenarioDefinition[] {
  return featureFiles(repositoryRoot, project).flatMap((file) => {
    const document = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher()).parse(readFileSync(file.absolute, 'utf8'))
    const featureName = document.feature?.name ?? ''
    const scenarioLines = new Map((document.feature?.children ?? [])
      .flatMap(child => [child.scenario, ...(child.rule?.children ?? []).map(ruleChild => ruleChild.scenario)])
      .filter(scenario => scenario !== undefined)
      .map(scenario => [scenario.id, scenario.location.line]))
    const entries = new Map(featureScenarios(file.absolute, file.feature).map(entry => [entry.line, entry]))
    // Scenario Outline は Examples の行ごとの pickle になる。記録は Scenario ごとに 1 つなので、最初の行の pickle だけを使う
    const firstPickles = new Map<number, Pickle>()
    for (const pickle of compile(document, file.feature, IdGenerator.incrementing())) {
      const line = scenarioLines.get(pickle.astNodeIds[0] ?? '')
      if (line !== undefined && !firstPickles.has(line)) firstPickles.set(line, pickle)
    }
    return [...firstPickles]
      .filter(([, pickle]) => isSystemLevel(new Set(pickle.tags.map(tag => tag.name))))
      .map(([line, pickle]) => {
        const entry = entries.get(line)
        if (entry === undefined) throw new Error(`${file.feature} の ${String(line)} 行の Scenario が見つかりません`)
        let keyword: ScenarioStep['keyword'] = 'Given'
        const steps = pickle.steps.map((step) => {
          keyword = STEP_KEYWORDS.get(step.type ?? '') ?? keyword
          return { keyword, text: step.text }
        })
        return { feature: entry.feature, name: entry.name, line: entry.line, kind: entry.kind, featureName, tags: pickle.tags.map(tag => tag.name), steps }
      })
  })
}

export function readRecord(repositoryRoot: string, feature: string): FeatureRecord | undefined {
  const file = recordPath(feature)
  const absolute = path.join(repositoryRoot, file)
  return existsSync(absolute) ? parseRecord(JSON.parse(readFileSync(absolute, 'utf8')), file) : undefined
}

/**
.feature の記録のファイルに、1 つの Scenario の記録を書き込む。ほかの Scenario の記録は残す
*/
export function writeScenarioRecord(repositoryRoot: string, feature: string, name: string, record: ScenarioRecord): string {
  const file = recordPath(feature)
  const absolute = path.join(repositoryRoot, file)
  mkdirSync(path.dirname(absolute), { recursive: true })
  const updated = withScenario(readRecord(repositoryRoot, feature), feature, name, record)
  writeFileSync(absolute, `${JSON.stringify(updated, undefined, 2)}\n`)
  return file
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
