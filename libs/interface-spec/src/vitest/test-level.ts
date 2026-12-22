// PECOT_TEST_LEVEL のテストレベルのテストだけを実行するための、vitest の設定の部品（.claude/rules/test-levels.md）。
// interface-env: PECOT_TEST_LEVEL NX_TASK_TARGET_TARGET
import { readdirSync, rmSync } from 'node:fs'
import path from 'node:path'

import { findUp, layerOf, loadLayerTable } from './report-labels.js'

const TEST_FILE = /\.test\.(?:ts|mjs)$/u
const SKIPPED: ReadonlySet<string> = new Set(['node_modules', 'dist', 'coverage', 'test-results', '.venv'])

type BlobReporter = ['blob', { outputFile: string }]

// vitest の setupFiles に足す。テストに PECOT_TEST_LEVEL を見せない。
export const levelSetupFile = path.join(import.meta.dirname, 'hide-test-level.ts')

// 選んだテストレベルの集合。PECOT_TEST_LEVEL（`,` 区切り）が無いか空なら undefined で、すべてのテストレベルを実行する。
export function selectedLevels(environment: Readonly<NodeJS.ProcessEnv> = process.env): ReadonlySet<string> | undefined {
  const levels = (environment['PECOT_TEST_LEVEL'] ?? '').split(',').filter(level => level !== '')
  return levels.length === 0 ? undefined : new Set(levels)
}

function testFiles(directory: string): string[] {
  const files: string[] = []
  const entries = readdirSync(directory, { withFileTypes: true })
  for (const entry of entries) {
    const file = path.join(directory, entry.name)
    if (entry.isDirectory()) {
      if (!SKIPPED.has(entry.name)) files.push(...testFiles(file))
    }
    else if (TEST_FILE.test(entry.name)) {
      files.push(file)
    }
  }
  return files
}

function posix(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/')
}

// vitest の exclude に足す。root の下のテストのファイルのうち、選んだテストレベルでないものを、root からのパスで返す。
export function otherLevelFiles(root: string, environment: Readonly<NodeJS.ProcessEnv> = process.env): string[] {
  const levels = selectedLevels(environment)
  if (levels === undefined) return []
  const project = findUp(root, 'project.json')
  const table = project === undefined ? undefined : loadLayerTable(project)
  if (project === undefined || table === undefined) throw new Error(`${root} の project に test-levels.txt が無い`)
  return testFiles(root)
    .filter(file => !levels.has(layerOf(table, posix(project, file)) ?? ''))
    .map(file => posix(root, file))
}

// カバレッジの閾値。テストレベルを選んだ実行では判定せず、CI の coverage の job が、すべてのテストレベルの blob を合わせて判定する。
export function levelThresholds<T extends object>(thresholds: T, environment: Readonly<NodeJS.ProcessEnv> = process.env): Partial<T> {
  return selectedLevels(environment) === undefined ? thresholds : {}
}

// --coverage・--coverage.enabled・--coverage=true のどの書き方でも、カバレッジを取る実行とみなす。
function hasCoverage(argv: readonly string[]): boolean {
  return argv.some(argument => /^--coverage(?:$|[.=])/u.test(argument) && !argument.endsWith('=false'))
}

// テストレベルを選び、--coverage を付けた nx の実行で、カバレッジを合わせるための blob を残す。
// 置き場所は <project>/test-results/<target>/blob/<project からの設定のパスの / を __ にした名前>/<テストレベル>.json で、check-coverage.sh がここから設定を求める。
export function blobReporter(configFile: string, environment: Readonly<NodeJS.ProcessEnv> = process.env, argv: readonly string[] = process.argv): BlobReporter[] {
  const levels = selectedLevels(environment)
  const target = environment['NX_TASK_TARGET_TARGET']
  if (levels === undefined || target === undefined || target === '' || !hasCoverage(argv)) return []
  const project = findUp(path.dirname(configFile), 'project.json')
  if (project === undefined) throw new Error(`${configFile} の project が無い`)
  const directory = path.join(project, 'test-results', target, 'blob', posix(project, configFile).replaceAll('/', '__'))
  // 前の実行のほかのテストレベルの blob を、nx の outputs に残さない。
  rmSync(directory, { recursive: true, force: true })
  return [['blob', { outputFile: path.join(directory, `${[...levels].toSorted((a, b) => a.localeCompare(b)).join('+')}.json`) }]]
}
