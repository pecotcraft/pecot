// CI が PECOT_TEST_LEVELS で渡す範囲のテストレベルだけを実行するよう、vitest の設定のファイルとカバレッジの閾値を決める。
import { globSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { layerOf, loadLayerTable } from './report-labels.js'

const SYSTEM_INTEGRATION = 'system-integration'
const RANGES = ['exclude-system-integration', 'only-system-integration'] as const

export type TestLevelRange = typeof RANGES[number]

/**
PECOT_TEST_LEVELS の値を範囲にする。未設定と空文字は undefined で、すべてのテストレベルを実行する
*/
export function testLevelRange(value: string | undefined): TestLevelRange | undefined {
  if (value === undefined || value === '') return undefined
  const range = RANGES.find(name => name === value)
  if (range === undefined) throw new Error(`PECOT_TEST_LEVELS は ${RANGES.join(' か ')} にします: ${value}`)
  return range
}

export interface TestFiles {
  readonly include: string[]
  readonly exclude: string[]
}

interface TestPatterns {
  readonly include: readonly string[]
  readonly exclude: readonly string[]
}

/**
include のうち、範囲のテストレベルのファイルだけを残す。directory は include の基準、projectDirectory は test-levels.txt のあるディレクトリ
*/
export function selectTestFiles(files: TestPatterns, directory: string, projectDirectory: string, value = process.env['PECOT_TEST_LEVELS']): TestFiles {
  const range = testLevelRange(value)
  const [include, exclude] = [[...files.include], [...files.exclude]]
  if (range === undefined) return { include, exclude }
  const table = loadLayerTable(projectDirectory) ?? []
  const systemIntegration = globSync(include, { cwd: directory })
    .map(file => file.split(path.sep).join('/'))
    .filter(file => layerOf(table, path.relative(projectDirectory, path.join(directory, file)).split(path.sep).join('/')) === SYSTEM_INTEGRATION)
    .toSorted((left, right) => left.localeCompare(right))
  return range === 'only-system-integration'
    ? { include: systemIntegration, exclude }
    : { include, exclude: [...exclude, ...systemIntegration] }
}

/**
システム統合テストだけの実行では、カバレッジの閾値を確かめない。ほかのテストの分が欠けるため
*/
export function coverageThresholds<Thresholds extends object>(thresholds: Thresholds, value = process.env['PECOT_TEST_LEVELS']): { readonly thresholds?: Thresholds } {
  return testLevelRange(value) === 'only-system-integration' ? {} : { thresholds }
}
