/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { runProfile } from '../../src/infra/cucumber.js'
import type { ProfileRun } from '../../src/infra/cucumber.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// default は @eval の無い Scenario、eval は @eval の Scenario を流す。step 定義は読み込まない
const CONFIG = `const profile = tags => ({ paths: [import.meta.dirname + '/*.feature'], tags, format: [] })
export default function () {
  return { default: profile('not @eval'), eval: profile('@eval') }
}
`
// a.feature は step 定義の無い step で失敗する。b.feature は step を持たないので通る
const UNDEFINED_STEP = '@e2e\nFeature: a\n\n  Scenario: 定義の無い step\n    Given 定義を持たない前提\n'
const NO_STEPS = '@e2e\nFeature: b\n\n  Scenario: step の無い場面\n'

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
  it('profile の paths で流し、Scenario を指定すると paths を置き換え、tags を profile の tags に合わせる', { timeout: 60_000 }, async () => {
    await explains('cucumber-js の profile の実行のテストです。別の node のプロセスで cucumber.mjs の profile を流し、paths が空なら profile の paths のすべてを流すことを確認します。`<feature>:<line>` を渡せばその Scenario だけを流します。tags は profile の tags と合わせて絞ります。')
    const directory = givenStepSync('定義の無い step の Scenario と、step の無い Scenario がある', () => features())
    const runs = givenStepSync('4 とおりの実行がある', (): ProfileRun[] => [
      { config: path.join(directory, 'cucumber.mjs'), profile: 'default', tags: '@e2e', paths: [], cwd: directory },
      { config: 'cucumber.mjs', profile: 'default', tags: '@e2e', paths: ['b.feature:4'], cwd: directory },
      { config: path.join(directory, 'cucumber.mjs'), profile: 'default', tags: 'not @e2e', paths: [], cwd: directory },
      { config: path.join(directory, 'cucumber.mjs'), profile: 'eval', tags: '@e2e', paths: [], cwd: tmpdir() },
    ])
    const codes = whenStepSync('それぞれを流す', () => runs.map(run => runProfile(run)))
    thenStepSync('定義の無い step を流したときだけ 1 を返す', () => {
      expect(codes).toEqual([1, 0, 0, 0])
    })
  })
})
