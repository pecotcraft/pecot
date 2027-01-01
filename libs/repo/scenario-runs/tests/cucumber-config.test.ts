import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from './_helpers/step.js'

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
const REPORTER = path.join(REPO_ROOT, 'libs/repo/scenario-runs/src/cucumber/allure-reporter.mjs')

interface Profile {
  readonly format: readonly (string | readonly string[])[]
  readonly formatOptions: Readonly<Record<string, unknown>>
  readonly paths?: readonly string[]
}

const SHARED_FEATURES = 'libs/repo/features'
const WORKSPACE = '{workspaceRoot}/'

interface ToolConfig {
  readonly file: string
  // cucumber.mjs の paths に一致する、libs/repo/features/ の .feature
  readonly executed: readonly string[]
  // project.json の test-features の inputs に一致する、libs/repo/features/ の .feature
  readonly inputs: readonly string[]
}

const configFiles = () => globSync(['.githooks/features/cucumber.mjs', '{libs,libs/repo,plugins}/*/features/cucumber.mjs'], { cwd: REPO_ROOT })

async function profilesOf(file: string): Promise<readonly Profile[]> {
  // eslint-disable-next-line no-restricted-syntax -- cucumber.mjs の default export の形を仮定する
  const { default: config } = await import(pathToFileURL(path.join(REPO_ROOT, file)).href) as { readonly default: Profile | (() => Readonly<Record<string, Profile>>) }
  return typeof config === 'function' ? Object.values(config()) : [config]
}

const sharedFeatures = (patterns: readonly string[]) => globSync([...patterns], { cwd: REPO_ROOT }).map(file => path.relative(REPO_ROOT, path.resolve(REPO_ROOT, file))).filter(file => path.dirname(file) === SHARED_FEATURES).toSorted((a, b) => a.localeCompare(b))

// libs/repo/features/ の .feature を実行する設定
async function toolConfigs(files: readonly string[]): Promise<readonly ToolConfig[]> {
  const configs = await Promise.all(files.map(async (file) => {
    const profiles = await profilesOf(file)
    const executed = sharedFeatures(profiles.flatMap(({ paths = [] }) => paths))
    const project = path.join(REPO_ROOT, path.dirname(path.dirname(file)), 'project.json')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- このリポのファイルを読む
    const definition = readFileSync(project, 'utf8')
    // eslint-disable-next-line no-restricted-syntax -- このリポの project.json の形を仮定する
    const { targets } = JSON.parse(definition) as { readonly targets: Readonly<Record<string, { readonly inputs?: readonly unknown[] } | undefined>> }
    const inputs = (targets['test-features']?.inputs ?? []).filter(input => typeof input === 'string' && input.startsWith(`${WORKSPACE}${SHARED_FEATURES}/`))
    return { file, executed, inputs: sharedFeatures(inputs.map(input => String(input).slice(WORKSPACE.length))) }
  }))
  return configs.filter(({ executed, inputs }) => executed.length > 0 || inputs.length > 0)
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

  it('シナリオのある開発ツールの .feature を、1 つの project だけが実行する', async () => {
    await explains('開発ツールの `.feature` を実行する設定のテストです。`libs/repo/features/` のシナリオのあるすべての `.feature` を、1 つの project の `cucumber.mjs` だけが指定することを確認します。指定の無い `.feature` のシナリオは、実行されません。')
    const features = givenStepSync('libs/repo/features/ に、シナリオのある .feature がある', () =>
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- このリポの .feature
      sharedFeatures([`${SHARED_FEATURES}/*.feature`]).filter(file => /^\s*Scenario(?: Outline)?:/mv.test(readFileSync(path.join(REPO_ROOT, file), 'utf8'))))
    const executed = await whenStep('それぞれの設定が実行する .feature を集める', async () => {
      const configs = await toolConfigs(configFiles())
      return configs.flatMap(config => config.executed).toSorted((a, b) => a.localeCompare(b))
    })
    thenStepSync('実行する .feature が、シナリオのある .feature と一致する', () => {
      expect(features.length).toBeGreaterThan(10)
      expect(executed).toEqual(features)
    })
  })

  it('開発ツールの project の test-features の inputs が、実行する .feature と一致する', async () => {
    await explains('開発ツールの `.feature` を実行する project の、nx の入力のテストです。`test-features` の `inputs` と `cucumber.mjs` が、`libs/repo/features/` の同じ `.feature` を指定することを確認します。`inputs` に無い `.feature` を変更しても、CI はシナリオを実行しません。')
    const files = givenStepSync('リポジトリに cucumber.mjs がある', configFiles)
    const configs = await whenStep('実行する .feature と inputs の .feature を集める', () => toolConfigs(files))
    thenStepSync('どの project でも、2 つが一致する', () => {
      expect(configs.map(({ file, inputs }) => ({ file, features: inputs }))).toEqual(configs.map(({ file, executed }) => ({ file, features: executed })))
    })
  })
})
