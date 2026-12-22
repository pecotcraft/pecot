/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { runProfile } from '../../src/infra/cucumber.js'
import type { ProfileRun } from '../../src/infra/cucumber.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// default は @eval の無い Scenario、eval は @eval の Scenario を実行する。step 定義は読み込まない
const CONFIG = `const profile = tags => ({ paths: [import.meta.dirname + '/*.feature'], tags, format: [] })
export default function () {
  return { default: profile('not @eval'), eval: profile('@eval') }
}
`
// a.feature は step 定義の無い step で失敗する。b.feature は step を持たないので通る
const UNDEFINED_STEP = '@system\nFeature: a\n\n  Scenario: 定義の無い step\n    Given 定義を持たない前提\n'
const NO_STEPS = '@system\nFeature: b\n\n  Scenario: step の無い場面\n'

// default は profile の tags にテストレベルの式を足し、eval は tags を持たない設定にテストレベルの式を広げる
const LEVEL_MODULE = pathToFileURL(path.resolve(import.meta.dirname, '../../src/cucumber/level.mjs')).href
const LEVEL_CONFIG = `import { levelTagsOption, withLevelTags } from '${LEVEL_MODULE}'
const paths = [import.meta.dirname + '/*.feature']
export default function () {
  return { default: { paths, tags: withLevelTags('not @eval'), format: [] }, eval: { paths, format: [], ...levelTagsOption() } }
}
`
const COMPONENT_NO_STEPS = '@component\nFeature: c\n\n  Scenario: step の無い場面\n'

// a.feature は @system で失敗し、c.feature は @component で通る
function levelFeatures(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-cucumber-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  writeFileSync(path.join(directory, 'cucumber.mjs'), LEVEL_CONFIG)
  writeFileSync(path.join(directory, 'a.feature'), UNDEFINED_STEP)
  writeFileSync(path.join(directory, 'c.feature'), COMPONENT_NO_STEPS)
  return directory
}

function runWithLevel(directory: string, profile: ProfileRun['profile'], level: string | undefined): number {
  vi.stubEnv('PECOT_TEST_LEVEL', level)
  try {
    return runProfile({ config: path.join(directory, 'cucumber.mjs'), profile, tags: 'not @eval', paths: [], cwd: directory })
  }
  finally {
    vi.unstubAllEnvs()
  }
}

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
})

describe('PECOT_TEST_LEVEL', () => {
  it('テストレベルを指定すると、そのテストレベルのタグを持つ Scenario だけを実行する', { timeout: 120_000 }, async () => {
    await explains('Cucumber の設定がテストレベルで Scenario を選ぶ処理のテストです。`PECOT_TEST_LEVEL` を指定した場合に、tags を持つ profile でも持たない profile でも、そのテストレベルのタグの Scenario だけを実行することを確認します。指定が無ければ、すべての Scenario を実行します。')
    const directory = givenStepSync('失敗する @system の Scenario と、通る @component の Scenario がある', () => levelFeatures())
    const runs = givenStepSync('profile とテストレベルの指定の 5 とおりの組がある', (): { profile: ProfileRun['profile'], level: string | undefined }[] => [
      { profile: 'default', level: 'component' },
      { profile: 'default', level: 'system,system-integration' },
      { profile: 'eval', level: 'component' },
      { profile: 'eval', level: 'system' },
      { profile: 'default', level: undefined },
    ])
    const codes = whenStepSync('それぞれを実行する', () => runs.map(run => runWithLevel(directory, run.profile, run.level)))
    thenStepSync('@system の Scenario を実行したときだけ 1 を返す', () => {
      expect(codes).toEqual([0, 1, 0, 1, 1])
    })
  })
})
