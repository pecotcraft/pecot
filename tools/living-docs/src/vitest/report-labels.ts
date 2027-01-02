// テストの結果の layer を、テストのファイルの場所で決め（test-levels.md）、feature を、テストのファイルの testFeature の呼び出しから読む。ほかの階層と重大度は、テストレポートを作成するときに hierarchy.py が付ける。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { TestResult } from 'allure-js-commons'
import { getProjectRoot } from 'allure-js-commons/sdk/reporter'
import type { LifecycleListener } from 'allure-js-commons/sdk/reporter'

// start から上へたどり、fileName を持つ最初のディレクトリを返す。
export function findUp(start: string, fileName: string): string | undefined {
  let directory = path.resolve(start)
  for (;;) {
    if (existsSync(path.join(directory, fileName))) return directory
    const parent = path.dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

// test-levels.txt の 1 行。path は project の root からのパスで、/ で終わればディレクトリ。
export interface LayerRule {
  readonly layer: string
  readonly path: string
}

// project の root の test-levels.txt を読む（.claude/rules/test-levels.md の「test-levels.txt」）。ファイルが無ければ undefined。
export function loadLayerTable(projectDirectory: string): readonly LayerRule[] | undefined {
  const file = path.join(projectDirectory, 'test-levels.txt')
  return existsSync(file)
    ? readFileSync(file, 'utf8').split('\n')
        .map(line => line.trim())
        .filter(line => line !== '' && !line.startsWith('#'))
        .map(line => line.split(/\s+/u))
        .filter((fields): fields is [string, string] => fields.length === 2)
        .map(([layer, rulePath]) => ({ layer, path: rulePath }))
    : undefined
}

// 当たる規則のうち、パスの長いもののテストレベル。relativePath は project の root からの POSIX のパス。
export function layerOf(table: readonly LayerRule[], relativePath: string): string | undefined {
  let best: LayerRule | undefined
  for (const rule of table) {
    const isHit = relativePath === rule.path || (rule.path.endsWith('/') && relativePath.startsWith(rule.path))
    if (isHit && (best === undefined || rule.path.length > best.path.length)) best = rule
  }
  return best?.layer
}

const FEATURE_CALL = /^testFeature\((?<quote>['"])(?<id>.*?)\k<quote>\)/mu

// テストのファイルが testFeature で指定した機能の識別子。指定かファイルが無ければ undefined。
export function featureOf(file: string): string | undefined {
  return existsSync(file) ? FEATURE_CALL.exec(readFileSync(file, 'utf8'))?.groups?.['id'] : undefined
}

// allure-vitest の reporter の listeners に渡す。layer か feature の無い結果に、書き出す直前に足す。
export function reportLabelsListener(
  loadLayers: (projectDirectory: string) => readonly LayerRule[] | undefined = loadLayerTable,
): LifecycleListener {
  const projects = new Map<string, string | undefined>()
  const layerTables = new Map<string, readonly LayerRule[] | undefined>()
  const features = new Map<string, string | undefined>()
  const projectOf = (directory: string): string | undefined => {
    if (!projects.has(directory)) projects.set(directory, findUp(directory, 'project.json'))
    return projects.get(directory)
  }
  const layer = (file: string): string | undefined => {
    const project = projectOf(path.dirname(file))
    if (project === undefined) return undefined
    if (!layerTables.has(project)) layerTables.set(project, loadLayers(project))
    const rules = layerTables.get(project)
    return rules === undefined ? undefined : layerOf(rules, path.relative(project, file).split(path.sep).join('/'))
  }
  const feature = (file: string): string | undefined => {
    if (!features.has(file)) features.set(file, featureOf(file))
    return features.get(file)
  }
  return {
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 渡された結果を書き換える
    beforeTestResultWrite: (result: TestResult) => {
      const suite = result.labels.find(label => label.name === 'parentSuite')?.value
      if (suite === undefined) return
      // allure-vitest は parentSuite を、getProjectRoot() からのテストのファイルのパスで作る。
      const file = path.resolve(getProjectRoot(), suite)
      for (const [name, read] of [['layer', layer], ['feature', feature]] as const) {
        const value = result.labels.some(label => label.name === name) ? undefined : read(file)
        if (value !== undefined) result.labels.push({ name, value })
      }
    },
  }
}
