/**
@module-tag component
*/
// ブラウザを起動する順番のコンポーネントテスト。
// playwright を mock し、実物のブラウザは起動しない。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

interface LaunchOptions {
  readonly headless: boolean
  readonly channel?: string
  readonly timeout?: number
}

const SHELL = 'headless-shell'
const BROWSER = { close: () => Promise.resolve() }

function missing(channel: string): Error {
  return new Error(`browserType.launch: Chromium distribution '${channel}' is not found at /opt/${channel}`)
}

/**
failures にあるブラウザの起動だけが失敗する `playwright` に差し替える。
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Error は可変
function mockLaunch(failures: Readonly<Record<string, Error>>) {
  const launch = vi.fn((options: LaunchOptions) => {
    const failure = failures[options.channel ?? SHELL]
    return failure === undefined ? Promise.resolve(BROWSER) : Promise.reject(failure)
  })
  vi.doMock('playwright', () => ({ chromium: { launch } }))
  return launch
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- vi.fn の戻り値は可変
function launched(launch: ReturnType<typeof mockLaunch>): readonly string[] {
  return launch.mock.calls.map(([options]) => options.channel ?? SHELL)
}

describe('launchChromium', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.doUnmock('playwright')
  })

  it('Chrome を起動できる場合は、Chrome を headless で起動する', async () => {
    await explains('ブラウザを起動する `launchChromium` のテストです。Chrome を起動できる場合に、`channel` が `chrome`、`headless` が `true` の起動だけを行い、起動したブラウザを返すことを確認します。')
    const launch = givenStepSync('どのブラウザも起動できる', () => mockLaunch({}))
    const { launchChromium } = await import('../launch.js')

    const browser = await whenStep('ブラウザを起動する', async () => await launchChromium())

    thenStepSync('Chrome だけを、時間の上限を付けて起動する', () => {
      expect(browser).toBe(BROWSER)
      expect(launch.mock.calls).toEqual([[{ headless: true, channel: 'chrome', timeout: 30_000 }]])
    })
  })

  it('Chrome と Edge を起動できない場合は、Playwright の headless shell を起動する', async () => {
    await explains('ブラウザを起動する `launchChromium` のテストです。Chrome と Edge がインストールされていない場合に、Chrome、Edge、headless shell の順に起動を試すことを確認します。')
    const launch = givenStepSync('Chrome と Edge がインストールされていない', () => mockLaunch({ chrome: missing('chrome'), msedge: missing('msedge') }))
    const { launchChromium } = await import('../launch.js')

    const browser = await whenStep('ブラウザを起動する', async () => await launchChromium())

    thenStepSync('3 つを順に試し、headless shell を返す', () => {
      expect(browser).toBe(BROWSER)
      expect(launched(launch)).toEqual(['chrome', 'msedge', SHELL])
    })
  })

  it('どのブラウザも起動できない場合は、headless shell の失敗を投げる', async () => {
    await explains('ブラウザを起動する `launchChromium` のテストです。すべてのブラウザの起動が失敗する場合に、headless shell の失敗のエラーがそのまま発生することを確認します。')
    const failure = new Error('browserType.launch: Executable doesn\'t exist at /x')
    givenStepSync('どのブラウザも起動できない', () => mockLaunch({ chrome: missing('chrome'), msedge: missing('msedge'), [SHELL]: failure }))
    const { launchChromium } = await import('../launch.js')

    const rejected = await whenStep('ブラウザを起動する', async () => await rejectionOf(launchChromium()))

    thenStepSync('headless shell の失敗になる', () => {
      expect(rejected).toBe(failure)
    })
  })

  it('インストール済みの Chrome の起動が失敗した場合は、次の呼び出しで Chrome を試さない', async () => {
    await explains('ブラウザを起動する `launchChromium` のテストです。組織のポリシーなどで Chrome の起動が時間切れになった場合は、2 回目の呼び出しで Chrome の起動を待たないことを確認します。')
    const launch = givenStepSync('Chrome の起動が時間切れになる', () => mockLaunch({ chrome: new Error('browserType.launch: Timeout 30000ms exceeded.') }))
    const { launchChromium } = await import('../launch.js')

    await whenStep('ブラウザを 2 回起動する', async () => {
      await launchChromium()
      await launchChromium()
    })

    thenStepSync('Chrome の起動は 1 回だけになる', () => {
      expect(launched(launch)).toEqual(['chrome', 'msedge', 'msedge'])
    })
  })

  it('インストールされていなかった Chrome は、次の呼び出しでもう一度試す', async () => {
    await explains('ブラウザを起動する `launchChromium` のテストです。Chrome がインストールされていない場合に、後からインストールされた Chrome を使えるように、次の呼び出しでも Chrome を試すことを確認します。')
    const launch = givenStepSync('Chrome がインストールされていない', () => mockLaunch({ chrome: missing('chrome') }))
    const { launchChromium } = await import('../launch.js')

    await whenStep('ブラウザを 2 回起動する', async () => {
      await launchChromium()
      await launchChromium()
    })

    thenStepSync('Chrome を 2 回とも試す', () => {
      expect(launched(launch)).toEqual(['chrome', 'msedge', 'chrome', 'msedge'])
    })
  })
})
