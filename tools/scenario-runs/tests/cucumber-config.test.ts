/**
@module-tag component-integration
*/
import { globSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from './_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-SCENARIO_RUN')

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')
const REPORTER = path.join(REPO_ROOT, 'tools/scenario-runs/src/cucumber/allure-reporter.mjs')

interface Profile {
  readonly format: readonly (string | readonly string[])[]
  readonly formatOptions: Readonly<Record<string, unknown>>
}

const configFiles = () => globSync(['.githooks/features/cucumber.mjs', '{libs,packages,tools,plugins}/*/features/cucumber.mjs'], { cwd: REPO_ROOT })

async function profilesOf(file: string): Promise<readonly Profile[]> {
  // eslint-disable-next-line no-restricted-syntax -- cucumber.mjs の default export の形を仮定する
  const { default: config } = await import(pathToFileURL(path.join(REPO_ROOT, file)).href) as { readonly default: Profile | (() => Readonly<Record<string, Profile>>) }
  return typeof config === 'function' ? Object.values(config()) : [config]
}

function isCloneable(value: unknown): boolean {
  try {
    structuredClone(value)
    return true
  }
  catch {
    return false
  }
}

describe('cucumber.mjs', () => {
  it('Allure の結果を書くすべての設定が、識別子を設定する reporter を使用する', async () => {
    await explains('各 project の `features/cucumber.mjs` のテストです。`resultsDir` を持つ profile のすべてが、`allure-reporter.mjs` を使用することを確認します。使用しない project では、名前を変更したシナリオの履歴が途切れます。')
    const files = givenStepSync('リポジトリに cucumber.mjs がある', configFiles)
    const missing = await whenStep('それぞれの設定を読み込み、reporter を使用しない設定を探す', async () => {
      const checked = await Promise.all(files.map(async (file) => {
        const profiles = await profilesOf(file)
        return profiles.every(({ format, formatOptions }) => formatOptions['resultsDir'] === undefined || format.some(entry => entry[0] === REPORTER)) ? [] : [file]
      }))
      return checked.flat()
    })
    thenStepSync('reporter を使用しない設定が無い', () => {
      expect(files.length).toBeGreaterThan(10)
      expect(missing).toEqual([])
    })
  })

  it('すべての設定の formatOptions を、並列の実行の worker に複製できる', async () => {
    await explains('各 project の `features/cucumber.mjs` のテストです。`formatOptions` のすべての値を複製できることを確認します。cucumber-js は、`parallel` を指定した実行で、設定を worker に複製します。関数を含む設定では、実行が `DataCloneError` で失敗します。')
    const files = givenStepSync('リポジトリに cucumber.mjs がある', configFiles)
    const failed = await whenStep('それぞれの設定を読み込み、複製できない設定を探す', async () => {
      const checked = await Promise.all(files.map(async (file) => {
        const profiles = await profilesOf(file)
        return profiles.every(({ formatOptions }) => isCloneable(formatOptions)) ? [] : [file]
      }))
      return checked.flat()
    })
    thenStepSync('複製できない設定が無い', () => {
      expect(failed).toEqual([])
    })
  })
})
