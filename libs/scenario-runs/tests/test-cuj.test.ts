/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { testCuj } from '../src/test-cuj.js'
import { explains } from './_helpers/explains.js'
import { temporaryRepository } from './_helpers/repository.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const TESTS = 'plugins/pecot-tools/cli/tests'
const GHERKIN = 'Feature: f\n\n  Scenario: s\n    Given g\n    When w\n    Then t\n'

// 引数と作業ディレクトリをログに書き、終了コード 5 で終わる偽の pnpm
const FAKE_PNPM = `#!/usr/bin/env node
require('node:fs').writeFileSync(process.env.FAKE_PNPM_LOG, JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() }))
process.exitCode = 5
`

function repositoryWithFakePnpm(features: readonly string[]): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  repository.write('README.md', 'x\n')
  for (const feature of features) repository.write(`${TESTS}/cuj/${feature}`, GHERKIN)
  repository.write('.bin/pnpm', FAKE_PNPM)
  chmodSync(path.join(repository.root, '.bin/pnpm'), 0o755)
  repository.commit('initial')
  vi.stubEnv('PATH', `${path.join(repository.root, '.bin')}${path.delimiter}${process.env['PATH'] ?? ''}`)
  vi.stubEnv('FAKE_PNPM_LOG', path.join(repository.root, 'pnpm.json'))
  return repository
}

function pnpmLog(repository: TemporaryRepository): unknown {
  return JSON.parse(readFileSync(path.join(repository.root, 'pnpm.json'), 'utf8'))
}

describe('testCuj', () => {
  it('再実行の対象の .feature だけを cucumber-js に渡し、その終了コードを返す', async () => {
    await explains('CUJ のテストの実行のテストです。記録の無い `.feature` がある場合に、プラグインの `cucumber.mjs` とその `.feature` を `cucumber-js` に渡し、その終了コードを返すことを確認します。')
    const repository = givenStepSync('記録の無い CUJ のテストが 2 つあり、偽の pnpm がある', () => repositoryWithFakePnpm(['b.feature', 'a.feature']))
    const code = whenStepSync('pecot-tools の CUJ のテストを実行する', () => testCuj(['--project', 'pecot-tools'], repository.root))
    thenStepSync('選んだ .feature を渡して終了コードを返す', () => {
      expect(code).toBe(5)
      expect(pnpmLog(repository)).toEqual({
        args: ['exec', 'cucumber-js', '--config', `${TESTS}/cuj/cucumber.mjs`, `${TESTS}/cuj/a.feature`, `${TESTS}/cuj/b.feature`],
        cwd: repository.git('rev-parse', '--show-toplevel').trim(),
      })
    })
  })

  it('再実行の対象が無いときは、cucumber-js を起動せずに 0 を返す', async () => {
    await explains('CUJ のテストの実行のテストです。CUJ のテストが無い場合に、`cucumber-js` を起動せず、対象が無いことを標準出力に書いて終了コード 0 を返すことを確認します。')
    const repository = givenStepSync('CUJ のテストが無く、偽の pnpm がある', () => repositoryWithFakePnpm([]))
    const result = whenStepSync('全件を実行する', () => {
      const written: string[] = []
      vi.spyOn(process.stdout, 'write').mockImplementation((...arguments_: readonly unknown[]) => {
        written.push(String(arguments_[0]))
        return true
      })
      return { code: testCuj(['--project', 'pecot-tools', '--all'], repository.root), written }
    })
    thenStepSync('対象が無いことを書いて 0 を返す', () => {
      expect(result).toEqual({ code: 0, written: ['pecot-tools: 再実行する CUJ のテストはありません\n'] })
    })
  })

  it('--all は記録に関わらず全件を渡す', async () => {
    await explains('CUJ のテストの実行のテストです。`--all` を付けた場合に、再実行の選択に関わらず、すべての `.feature` を `cucumber-js` に渡すことを確認します。')
    const repository = givenStepSync('CUJ のテストが 1 つあり、偽の pnpm がある', () => repositoryWithFakePnpm(['a.feature']))
    const code = whenStepSync('全件を実行する', () => testCuj(['--project', 'pecot-tools', '--all'], repository.root))
    thenStepSync('すべての .feature を渡す', () => {
      expect(code).toBe(5)
      expect(pnpmLog(repository)).toMatchObject({ args: ['exec', 'cucumber-js', '--config', `${TESTS}/cuj/cucumber.mjs`, `${TESTS}/cuj/a.feature`] })
    })
  })
})
