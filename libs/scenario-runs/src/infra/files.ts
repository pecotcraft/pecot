/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの下の、シナリオと実行の記録 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'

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

/**
project の <tests>/features/ の下の .feature から、@system の Scenario を、パスと行の順に返す
*/
export function listScenarios(repositoryRoot: string, project: ScenarioProject): ScenarioEntry[] {
  const directory = featuresDirectory(project)
  const absolute = path.join(repositoryRoot, directory)
  if (!existsSync(absolute)) return []
  const features = readdirSync(absolute, { recursive: true, encoding: 'utf8' })
    .map(name => name.split(path.sep).join('/'))
    .filter(name => name.endsWith('.feature') && !name.split('/').includes('node_modules'))
    .toSorted(byCodePoint)
  return features.flatMap(name => featureScenarios(path.join(absolute, name), path.posix.join(directory, name))
    .filter(entry => entry.tags.has('@system'))
    .map(({ feature, name: scenario, line, kind }) => ({ feature, name: scenario, line, kind })))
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
