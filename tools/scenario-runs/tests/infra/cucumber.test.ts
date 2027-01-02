/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { runProfile } from '../../src/infra/cucumber.js'
import type { ProfileRun } from '../../src/infra/cucumber.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

// default は @eval の無い Scenario、eval は @eval の Scenario を実行する。step 定義は読み込まない
const CONFIG = `const profile = tags => ({ paths: [import.meta.dirname + '/*.feature'], tags, format: [] })
export default function () {
  return { default: profile('not @eval'), eval: profile('@eval') }
}
`
// a.feature は step 定義の無い step で失敗する。b.feature は step を持たないので通る
const UNDEFINED_STEP = '@system\nFeature: a\n\n  Scenario: 定義の無い step\n    Given 定義を持たない前提\n'
const NO_STEPS = '@system\nFeature: b\n\n  Scenario: step の無い場面\n'

function features(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-cucumber-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  writeFileSync(path.join(directory, 'cucumber.mjs'), CONFIG)
  writeFileSync(path.join(directory, 'a.feature'), UNDEFINED_STEP)
  writeFileSync(path.join(directory, 'b.feature'), NO_STEPS)
  return directory
}

describe('runProfile', () => {
  it('profile の paths で実行し、Scenario を指定すると paths を置き換え、tags を profile の tags に合わせる', { timeout: 60_000 }, async () => {
    await explains('cucumber-js の profile の実行のテストです。別の node のプロセスで cucumber.mjs の profile を実行し、paths が空なら profile の paths のすべてを実行することを確認します。`<feature>:<line>` を渡せばその Scenario だけを実行します。tags は profile の tags と合わせて絞ります。')
    const directory = givenStepSync('定義の無い step の Scenario と、step の無い Scenario がある', () => features())
    const runs = givenStepSync('4 とおりの実行がある', (): ProfileRun[] => [
      { config: path.join(directory, 'cucumber.mjs'), profile: 'default', tags: '@system', paths: [], cwd: directory },
      { config: 'cucumber.mjs', profile: 'default', tags: '@system', paths: ['b.feature:4'], cwd: directory },
      { config: path.join(directory, 'cucumber.mjs'), profile: 'default', tags: 'not @system', paths: [], cwd: directory },
      { config: path.join(directory, 'cucumber.mjs'), profile: 'eval', tags: '@system', paths: [], cwd: tmpdir() },
    ])
    const codes = whenStepSync('それぞれを実行する', () => runs.map(run => runProfile(run)))
    thenStepSync('定義の無い step を実行したときだけ 1 を返す', () => {
      expect(codes).toEqual([1, 0, 0, 0])
    })
  })

  it('default の profile だけが、Allure の結果の隣に Cucumber Messages を書く', { timeout: 60_000 }, async () => {
    await explains('Cucumber Messages の出力先のテストです。default の profile を実行すると、`resultsDir` の隣に、実行した Scenario の結果のファイルが作成されることを確認します。eval の profile の実行では、ファイルが作成されないことも確認します。')
    const { target, evalTarget } = givenStepSync('cucumber.mjs が 2 つある', () => ({ target: features(), evalTarget: features() }))
    givenStepSync('resultsDir は、cucumber.mjs のディレクトリの下にある', () => {
      for (const directory of [target, evalTarget]) writeFileSync(path.join(directory, 'cucumber.mjs'), CONFIG.replace('format: []', () => 'format: [], formatOptions: { resultsDir: import.meta.dirname + \'/results/allure-results\' }'))
    })
    whenStepSync('一方は default の profile を、他方は eval の profile を実行する', () => {
      runProfile({ config: 'cucumber.mjs', profile: 'default', tags: '@system', paths: ['b.feature:4'], cwd: target })
      runProfile({ config: 'cucumber.mjs', profile: 'eval', tags: '@system', paths: [], cwd: evalTarget })
    })
    thenStepSync('default の profile の結果だけが書かれる', () => {
      const messages = 'results/cucumber-messages/messages.ndjson'
      expect(readFileSync(path.join(target, messages), 'utf8')).toContain('"testCaseFinished"')
      expect(existsSync(path.join(evalTarget, messages))).toBe(false)
    })
  })
})
