/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの下の、シナリオと実行の記録 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'

import type { Kind, PluginProject } from '../domain/projects.js'
import { recordPath } from '../domain/projects.js'
import { byCodePoint, parseRecord } from '../domain/record.js'
import type { RunRecord } from '../domain/record.js'

export interface ScenarioEntry {
  readonly scenario: string
  readonly title: string
}

function featureTitle(file: string): string {
  const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher())
  const feature = parser.parse(readFileSync(file, 'utf8')).feature
  const scenario = feature?.children.find(child => child.scenario !== undefined)?.scenario
  return scenario?.name ?? feature?.name ?? ''
}

/**
CUJ のテスト（<tests>/cuj/*.feature）か eval のケース（<tests>/evals/<ケース>/prompt.md）を、パスの順に返す
*/
export function listScenarios(repositoryRoot: string, kind: Kind, project: PluginProject): ScenarioEntry[] {
  const directory = path.posix.join(project.tests, kind === 'cuj' ? 'cuj' : 'evals')
  const absolute = path.join(repositoryRoot, directory)
  if (!existsSync(absolute)) return []
  const entries = readdirSync(absolute, { withFileTypes: true })
  const scenarios: ScenarioEntry[] = []
  for (const entry of entries) {
    const scenario = path.posix.join(directory, entry.name)
    if (kind === 'cuj' && entry.isFile() && entry.name.endsWith('.feature')) {
      scenarios.push({ scenario, title: featureTitle(path.join(absolute, entry.name)) })
    }
    else if (kind === 'eval' && entry.isDirectory() && existsSync(path.join(absolute, entry.name, 'prompt.md'))) {
      scenarios.push({ scenario, title: entry.name })
    }
  }
  return scenarios.toSorted((left, right) => byCodePoint(left.scenario, right.scenario))
}

export function readRecord(repositoryRoot: string, kind: Kind, scenario: string): RunRecord | undefined {
  const file = recordPath(kind, scenario)
  const absolute = path.join(repositoryRoot, file)
  return existsSync(absolute) ? parseRecord(JSON.parse(readFileSync(absolute, 'utf8')), file) : undefined
}

export function writeRecord(repositoryRoot: string, record: RunRecord): string {
  const file = recordPath(record.kind, record.scenario)
  const absolute = path.join(repositoryRoot, file)
  mkdirSync(path.dirname(absolute), { recursive: true })
  writeFileSync(absolute, `${JSON.stringify(record, undefined, 2)}\n`)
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
