import { globSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from './_helpers/step.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../..')

interface Profile {
  readonly formatOptions?: { readonly resultsDir?: string, readonly listeners?: readonly { readonly beforeTestResultWrite?: unknown }[] }
}

describe('cucumber.mjs', () => {
  it('Allure の結果を書くすべての設定が、シナリオの識別子の listener を持つ', async () => {
    await explains('各 project の `features/cucumber.mjs` のテストです。`resultsDir` を持つ profile のすべてに、結果に識別子を設定する listener があることを確認します。listener が無い project では、名前を変更したシナリオの履歴が途切れます。')
    const files = givenStepSync('リポジトリに cucumber.mjs がある', () => globSync(['.githooks/features/cucumber.mjs', '{libs,plugins}/*/features/cucumber.mjs'], { cwd: REPO_ROOT }))
    const missing = await whenStep('それぞれの設定を読み込み、listener の無い設定を探す', async () => {
      const checked = await Promise.all(files.map(async (file) => {
        // eslint-disable-next-line no-restricted-syntax -- cucumber.mjs の default export の形を仮定する
        const { default: config } = await import(pathToFileURL(path.join(REPO_ROOT, file)).href) as { readonly default: Profile | (() => Readonly<Record<string, Profile>>) }
        const profiles = typeof config === 'function' ? Object.values(config()) : [config]
        return profiles.every(({ formatOptions }) => formatOptions?.resultsDir === undefined || formatOptions.listeners?.some(listener => listener.beforeTestResultWrite !== undefined) === true) ? [] : [file]
      }))
      return checked.flat()
    })
    thenStepSync('listener の無い設定が無い', () => {
      expect(files.length).toBeGreaterThan(10)
      expect(missing).toEqual([])
    })
  })
})
