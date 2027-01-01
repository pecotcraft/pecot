/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { getWorstTestStepResult } from '@cucumber/messages'
import type { Envelope, TestStepResult } from '@cucumber/messages'

import { REPO_ROOT, runCommand, writeFixture } from './feature-run.js'
import type { FeatureRun } from './feature-run.js'

/**
シナリオの識別子から、実行の結果の状態
*/
export type ScenarioStatuses = ReadonlyMap<string, string>

/**
Cucumber Messages のファイルから、シナリオごとの状態を読む
*/
export function scenarioStatuses(file: string): ScenarioStatuses {
  if (!existsSync(file)) throw new Error(`Cucumber Messages のファイルがありません: ${file}`)
  // eslint-disable-next-line no-restricted-syntax -- cucumber-js の message の formatter が書いた行を読む
  const envelopes = readFileSync(file, 'utf8').split('\n').filter(line => line !== '').map(line => JSON.parse(line) as Envelope)
  const ids = new Map(envelopes.flatMap(({ pickle }) => pickle === undefined ? [] : [[pickle.id, pickle.tags.map(tag => tag.name).find(tag => tag.startsWith('@scenario-')) ?? pickle.name]]))
  const pickles = new Map(envelopes.flatMap(({ testCase }) => testCase === undefined ? [] : [[testCase.id, testCase.pickleId]]))
  const results = Map.groupBy(envelopes.flatMap(({ testStepFinished }) => testStepFinished === undefined ? [] : [testStepFinished]), finished => finished.testCaseStartedId)
  return new Map(envelopes.flatMap(({ testCaseStarted }) => {
    if (testCaseStarted === undefined) return []
    const steps: readonly TestStepResult[] = (results.get(testCaseStarted.id) ?? []).map(finished => finished.testStepResult)
    return [[ids.get(pickles.get(testCaseStarted.testCaseId) ?? '') ?? '', getWorstTestStepResult(steps).status]]
  }))
}

export interface SampleScenario {
  readonly id: string
  readonly result: '成功' | '失敗'
}

/**
決まった結果になるシナリオと、その step 定義を、試しの実行のディレクトリに書く
*/
export function writeSampleScenarios(run: FeatureRun, scenarios: readonly SampleScenario[]): void {
  writeFixture(run, scenarios.map(({ id, result }) => [`  @component ${id}`, `  Scenario: ${result}する例`, `    Then ${result}する`, ''].join('\n')))
  const steps = path.join(run.fixture, 'steps', 'assert')
  mkdirSync(steps, { recursive: true })
  writeFileSync(path.join(steps, 'sample.ts'), [
    'import { Then } from \'@cucumber/cucumber\'',
    '',
    'Then(\'成功する\', function () {})',
    'const fail = () => { throw new Error(\'失敗する例\') }',
    'Then(\'失敗する\', fail)',
    '',
  ].join('\n'))
}

/**
project.json の test-features のコマンドを、試しの実行のディレクトリを project のディレクトリにして実行する
*/
export function runFeaturesTarget(run: FeatureRun, projectFile: string): void {
  // eslint-disable-next-line no-restricted-syntax -- nx の project.json の形を仮定する
  const { targets } = JSON.parse(readFileSync(path.join(REPO_ROOT, projectFile), 'utf8')) as { readonly targets: Readonly<Record<string, { readonly options?: { readonly command?: string } }>> }
  const command = targets['test-features']?.options?.command
  if (command === undefined) throw new Error(`${projectFile} に test-features のコマンドがありません`)
  // cucumber-js のコマンドと、共通の step 定義と同じ @cucumber/cucumber を読み込むようにする
  const modules = path.join(run.runDirectory, 'node_modules')
  if (!existsSync(modules)) symlinkSync(path.join(REPO_ROOT, 'node_modules'), modules)
  const { output, exitCode } = runCommand(run, command, run.runDirectory)
  run.output = output
  run.exitCode = exitCode
}
