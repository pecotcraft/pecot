// テストの結果の layer を、テストのファイルの @module-tag から（test-levels.md）、feature を、testFeature の呼び出しから読む。ほかの階層と重大度は、テストレポートを作成するときに hierarchy.py が付ける。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { TestResult } from 'allure-js-commons'
import { getProjectRoot } from 'allure-js-commons/sdk/reporter'
import type { LifecycleListener } from 'allure-js-commons/sdk/reporter'

// vitest がタグを読み取る正規表現と同じ形
const MODULE_TAG = /(?:\/\/|\*)\s*@module-tag\s+(?<level>[\w\-/]+)\b/u
const FEATURE_CALL = /^testFeature\((?<quote>['"])(?<id>.*?)\k<quote>\)/mu

// テストのファイルの中身。ファイルが無ければ空文字
function read(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

// テストのファイルのタグが指定するテストレベル。タグが無ければ undefined
export function layerOf(file: string): string | undefined {
  return MODULE_TAG.exec(read(file))?.groups?.['level']
}

// テストのファイルが testFeature で指定した機能の識別子。指定が無ければ undefined
export function featureOf(file: string): string | undefined {
  return FEATURE_CALL.exec(read(file))?.groups?.['id']
}

// allure-vitest の reporter の listeners に渡す。layer か feature の無い結果に、書き出す直前に足す。
export function reportLabelsListener(): LifecycleListener {
  type FileLabels = readonly (readonly [name: 'layer' | 'feature', value: string | undefined])[]
  const known = new Map<string, FileLabels>()
  const labelsOf = (file: string): FileLabels => {
    const labels = known.get(file) ?? [['layer', layerOf(file)], ['feature', featureOf(file)]]
    known.set(file, labels)
    return labels
  }
  return {
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 渡された結果を書き換える
    beforeTestResultWrite: (result: TestResult) => {
      const suite = result.labels.find(label => label.name === 'parentSuite')?.value
      if (suite === undefined) return
      // allure-vitest は parentSuite を、getProjectRoot() からのテストのファイルのパスで作る。
      const labels = labelsOf(path.resolve(getProjectRoot(), suite))
      for (const [name, value] of labels) {
        if (value !== undefined && result.labels.every(label => label.name !== name)) result.labels.push({ name, value })
      }
    },
  }
}
