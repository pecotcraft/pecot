// app_create のコマンドだけを、infra のモジュールをテストダブルに替えて確かめる。止まる段階ごとの終了コードと結果、呼び直しの間のサーバの停止を見る
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { InputRequired } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandInputs, InputAnswer } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { registerHintCatalog } from '@pecot/workflow-core/commands-shared/hint-catalog.js'
import { AbortedError } from '@pecot/workflow-core/commands-shared/output.js'
import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import type { AppCallbackOutcome, AppCallbackServerOptions } from '../../infra/app-callback-server.js'
import type { RegisteredEntry, RegistrationPlan, RegistrationResult } from '../../infra/repository-settings.js'
import { APP_TOOLS } from '../app-create.js'
import { capture } from './support.js'

const doubles = vi.hoisted(() => ({
  readGhToken: vi.fn<() => Promise<string>>(),
  planRegistration: vi.fn<() => Promise<unknown>>(),
  registerKeys: vi.fn<() => Promise<unknown>>(),
  startAppCallbackServer: vi.fn<(options: unknown) => Promise<unknown>>(),
  convertManifestCode: vi.fn<() => Promise<unknown>>(),
}))

vi.mock('../../infra/repository-settings.js', () => ({
  planRegistration: doubles.planRegistration,
  registerKeys: doubles.registerKeys,
  readGhToken: doubles.readGhToken,
}))
vi.mock('../../infra/app-callback-server.js', () => ({ startAppCallbackServer: doubles.startAppCallbackServer }))
vi.mock('../../infra/app-conversion.js', () => ({ convertManifestCode: doubles.convertManifestCode }))

registerHintCatalog()

type Fields = Readonly<Record<string, unknown>>

const ORGANIZATION: Fields = { repos: ['acme/a', 'acme/b'], owner_type: 'organization' }
const USER: Fields = { repos: ['kohei/x'], owner_type: 'user' }
const ACCEPTED: InputAnswer = { kind: 'url', action: 'accept' }
const PLAN: RegistrationPlan = { kind: 'ready', targets: [{ target: 'organization', repositories: ['acme/b'] }, { target: 'repository', repositories: ['acme/a'] }] }
const APP = { slug: 'pecot-workflow-acme', htmlUrl: 'https://github.com/apps/pecot-workflow-acme', clientId: 'Iv23li', pem: 'secret-pem' }
const REGISTERED = { target: 'organization', repositories: ['acme/b'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'] } satisfies RegisteredEntry

const stop = vi.fn<() => Promise<void>>()

const waitForCode = vi.fn<() => Promise<AppCallbackOutcome>>()

beforeEach(() => {
  vi.resetAllMocks()
  doubles.readGhToken.mockResolvedValue('gho_faketoken')
  doubles.planRegistration.mockResolvedValue(PLAN)
  doubles.convertManifestCode.mockResolvedValue(APP)
  doubles.registerKeys.mockResolvedValue({ registered: [REGISTERED] } satisfies RegistrationResult)
  waitForCode.mockResolvedValue({ kind: 'code', code: 'temporary-code' })
  doubles.startAppCallbackServer.mockResolvedValue({ pageUrl: 'http://127.0.0.1:1/page', state: 'state', waitForCode, stop })
})

interface Observed {
  readonly code: number
  readonly kinds: readonly string[]
  readonly data: Fields
}

interface Round {
  readonly state?: string
  readonly answer?: InputAnswer
  readonly supportsUrl?: boolean
  readonly signal?: Readonly<AbortSignal>
}

async function call(arguments_: Fields, round: Readonly<Round> | undefined): Promise<Observed> {
  const [tool] = APP_TOOLS
  if (tool === undefined) throw new Error('app_create が APP_TOOLS に無い')
  const kinds: string[] = []
  let data: Fields = {}
  const inputs: CommandInputs | undefined = round === undefined
    ? undefined
    : { supportsUrl: round.supportsUrl ?? true, state: round.state, answer: () => round.answer ?? { kind: 'missing' } }
  const code = await tool.parse(arguments_).run({
    ...capture({ attach: false }),
    failureKind: (kind) => {
      kinds.push(kind)
    },
    data: (fields) => {
      data = { ...data, ...fields }
    },
    ...inputs !== undefined && { inputs },
    ...round?.signal !== undefined && { signal: round.signal },
  })
  return { code, kinds, data }
}

// 1 回目の呼び出し。投げられた InputRequired を返す
async function begin(arguments_: Fields): Promise<InputRequired> {
  try {
    await call(arguments_, {})
  }
  catch (error: unknown) {
    if (error instanceof InputRequired) return error
    throw error
  }
  throw new Error('InputRequired が投げられない')
}

function problemOf(observed: Observed): Fields {
  expect(observed.data['problems']).toHaveLength(1)
  // eslint-disable-next-line no-restricted-syntax -- 直前に 1 件の配列と確かめた problems を読むだけ
  return (observed.data['problems'] as readonly Fields[])[0] ?? {}
}

describe('app_create の 1 回目の呼び出し', () => {
  it.for([
    { name: '持ち主が違うリポ', repos: ['acme/a', 'other/b'], given: 'got acme/a, other/b' },
    { name: '空の repos', repos: [], given: 'none were given' },
  ])('$name だと、渡された値を示して終了コード 2 で止まる', async ({ name, repos, given }) => {
    await explains(`\`repos\` が誤っている場合のテストです。「${name}」で呼び出すと、渡された値を文に示し、終了コード 2 で止まることを確認します。`)
    const input = givenStepSync(`repos が${name}`, () => ({ ...ORGANIZATION, repos }))
    const observed = await whenStep('app_create を呼ぶ', async () => await call(input, {}))
    thenStepSync('invalid-repos と渡された値を返し、サーバを起動しない', () => {
      expect(observed).toMatchObject({ code: 2, kinds: ['invalid-input'] })
      expect(problemOf(observed)['code']).toBe('invalid-repos')
      expect(problemOf(observed)['message']).toContain(given)
      expect(doubles.startAppCallbackServer).not.toHaveBeenCalled()
    })
  })

  it.for([
    { name: '入力の要求に対応しない呼び出し元', round: undefined },
    { name: 'URL モードを宣言しないクライアント', round: { supportsUrl: false } },
  ])('$name には、登録先を読まずに elicitation-unsupported を返す', async ({ name, round }) => {
    await explains(`URL を提示できない場合のテストです。「${name}」から呼び出すと、GitHub を読む前に止まることを確認します。`)
    const caller = givenStepSync(`呼び出し元が${name}`, () => round)
    const observed = await whenStep('app_create を呼ぶ', async () => await call(ORGANIZATION, caller))
    thenStepSync('elicitation-unsupported を返し、登録先を計画しない', () => {
      expect(observed).toMatchObject({ code: 1, kinds: ['preflight-failed'] })
      expect(problemOf(observed)['code']).toBe('elicitation-unsupported')
      expect(doubles.planRegistration).not.toHaveBeenCalled()
    })
  })

  it('登録先の計画が問題を返すと、その code と文をそのまま返す', async () => {
    await explains('登録先の事前の確認で止まる場合のテストです。`planRegistration` が返した `code` と文を、そのまま結果に入れることを確認します。')
    await givenStep('計画が permission-missing を返す', async () => {
      doubles.planRegistration.mockResolvedValue({ kind: 'problem', code: 'permission-missing', message: 'ask an owner' } satisfies RegistrationPlan)
      await Promise.resolve()
    })
    const observed = await whenStep('app_create を呼ぶ', async () => await call(ORGANIZATION, {}))
    thenStepSync('同じ code と文を返す', () => {
      expect(observed.kinds).toEqual(['preflight-failed'])
      expect(problemOf(observed)).toEqual({ code: 'permission-missing', message: 'ask an owner' })
    })
  })

  it.for([
    { name: '組織', input: ORGANIZATION, registration: 'organization', url: 'https://github.com/organizations/acme/settings/apps/new', app: 'pecot-workflow-acme' },
    { name: '個人のアカウント', input: USER, registration: 'repository', url: 'https://github.com/settings/apps/new', app: 'pecot-workflow-kohei' },
    { name: '登録先と名前を指定した組織', input: { ...ORGANIZATION, registration: 'repository', name: 'acme-board' }, registration: 'repository', url: 'https://github.com/organizations/acme/settings/apps/new', app: 'acme-board' },
  ])('$name では、登録先の既定と作成画面を選んで、ページの URL を要求する', async ({ name, input, registration, url, app }) => {
    await explains(`作成画面の URL を提示する場合のテストです。「${name}」で呼び出すと、登録先の種類・作成画面の URL・App の名前を選び、ページの URL の入力を要求することを確認します。`)
    const arguments_ = givenStepSync(`App の持ち主が${name}`, () => input)
    const required = await whenStep('app_create を呼ぶ', async () => await begin(arguments_))
    thenStepSync('ページの URL を要求し、選んだ値をほかのモジュールに渡す', () => {
      const requests = Object.values(required.requests)
      expect(requests.map(request => request.url)).toEqual(['http://127.0.0.1:1/page'])
      expect(requests[0]?.message).toContain(`Create the GitHub App ${app} for`)
      expect(doubles.planRegistration).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ registration }))
      // eslint-disable-next-line no-restricted-syntax -- テストダブルが受けた引数の型を戻すだけ
      const options = doubles.startAppCallbackServer.mock.calls[0]?.[0] as AppCallbackServerOptions
      expect(options.createUrl).toBe(url)
      expect(options.manifest(4321).name).toBe(app)
    })
  })
})

describe('app_create の呼び直し', () => {
  it.for<{ readonly name: string, readonly outcome: AppCallbackOutcome, readonly input: Fields, readonly code: string, readonly settings: string }>([
    { name: '組織で 10 分が過ぎた', outcome: { kind: 'timeout' }, input: ORGANIZATION, code: 'timeout', settings: 'https://github.com/organizations/acme/settings/apps,' },
    { name: '個人のアカウントで 10 分が過ぎた', outcome: { kind: 'timeout' }, input: USER, code: 'timeout', settings: 'https://github.com/settings/apps,' },
    { name: 'state が一致しない', outcome: { kind: 'state-mismatch' }, input: ORGANIZATION, code: 'state-mismatch', settings: 'https://github.com/organizations/acme/settings/apps,' },
  ])('$name と、鍵を登録せずに、サーバを停止して $code を返す', async ({ name, outcome, input, code, settings }) => {
    await explains(`一時コードを受け取れない場合のテストです。「${name}」場合に、一時コードを交換せず、App を削除する設定画面を案内し、サーバを停止することを確認します。`)
    const { state } = await givenStep(`ページの URL を提示した後、${name}`, async () => {
      waitForCode.mockResolvedValue(outcome)
      return await begin(input)
    })
    const observed = await whenStep('同じ requestState で呼び直す', async () => await call(input, { state, answer: ACCEPTED }))
    thenStepSync(`${code} を返し、サーバを停止する`, () => {
      expect(observed.kinds).toEqual(['other'])
      expect(problemOf(observed)['code']).toBe(code)
      expect(problemOf(observed)['message']).toContain(settings)
      expect(doubles.convertManifestCode).not.toHaveBeenCalled()
      expect(stop).toHaveBeenCalledTimes(1)
    })
  })

  it.for<{ readonly name: string, readonly answer: InputAnswer }>([
    { name: '答えが無い', answer: { kind: 'missing' } },
    { name: '利用者が拒否した', answer: { kind: 'url', action: 'decline' } },
    { name: '利用者がダイアログを閉じた', answer: { kind: 'url', action: 'cancel' } },
  ])('$name と、サーバを停止して AbortedError を投げる', async ({ name, answer }) => {
    await explains(`利用者が URL を開かない場合のテストです。「${name}」場合に、一時コードを待たずに中止し、サーバを停止することを確認します。`)
    const { state } = await givenStep('ページの URL を提示した', async () => await begin(ORGANIZATION))
    const error = await whenStep('呼び直す', async () => {
      try {
        return await call(ORGANIZATION, { state, answer })
      }
      catch (error_: unknown) {
        return error_
      }
    })
    thenStepSync('中止し、サーバを停止する', () => {
      expect(error).toBeInstanceOf(AbortedError)
      expect(stop).toHaveBeenCalledTimes(1)
    })
  })

  it('覚えていない requestState では、サーバを待たずに timeout を返す', async () => {
    await explains('MCP のサーバを再起動した後の呼び直しのテストです。1 回目の呼び出しを覚えていない場合に、`timeout` を返すことを確認します。')
    const round = givenStepSync('1 回目の呼び出しを覚えていない requestState がある', () => ({ state: 'unknown', answer: ACCEPTED }))
    const observed = await whenStep('その requestState で呼ぶ', async () => await call(ORGANIZATION, round))
    thenStepSync('timeout を返す', () => {
      expect(problemOf(observed)['code']).toBe('timeout')
    })
  })

  it.for([
    { name: '待つ前', delayed: false },
    { name: '待っている間', delayed: true },
  ])('一時コードを$name に要求が取り消されると、サーバを停止して中止する', async ({ name, delayed }) => {
    await explains(`要求の取り消しのテストです。一時コードを${name}に取り消されると、リダイレクトを待ち続けずに止まることを確認します。`)
    const { state } = await givenStep('リダイレクトが届かない', async () => {
      waitForCode.mockReturnValue(Promise.withResolvers<AppCallbackOutcome>().promise)
      return await begin(ORGANIZATION)
    })
    const controller = new AbortController()
    const error = await whenStep('呼び直して、取り消す', async () => {
      if (!delayed) controller.abort('stopped')
      const pending = call(ORGANIZATION, { state, answer: ACCEPTED, signal: controller.signal })
      if (delayed) controller.abort('stopped')
      try {
        return await pending
      }
      catch (error_: unknown) {
        return error_
      }
    })
    thenStepSync('取り消しの失敗を投げ、サーバを停止する', () => {
      expect(String(error)).toContain('stopped')
      expect(stop).toHaveBeenCalledTimes(1)
    })
  })

  it('取り消されなければ、取り消せる要求でも App と登録した鍵を返す', async () => {
    await explains('成功した場合のテストです。取り消しを受け取れる要求で、App・インストールの URL・登録した鍵を返し、秘密鍵を結果に入れないことを確認します。')
    const { state } = await givenStep('ページの URL を提示した', async () => await begin(ORGANIZATION))
    const observed = await whenStep('呼び直す', async () => await call(ORGANIZATION, { state, answer: ACCEPTED, signal: new AbortController().signal }))
    thenStepSync('App と登録した鍵を返す', () => {
      expect(observed).toEqual({ code: 0, kinds: [], data: { app: { slug: APP.slug, html_url: APP.htmlUrl }, install_url: `${APP.htmlUrl}/installations/new`, registered: [REGISTERED], problems: [] } })
    })
  })

  it('一時コードの交換が GitHub の失敗になると、鍵を登録せずに conversion-failed を返す', async () => {
    await explains('一時コードの交換が失敗する場合のテストです。GitHub の失敗の文を結果に入れ、鍵を登録せずに止まることを確認します。')
    const { state } = await givenStep('一時コードの交換が 404 になる', async () => {
      doubles.convertManifestCode.mockRejectedValue(new GitHubAPIError('GitHub API error: 404'))
      return await begin(ORGANIZATION)
    })
    const observed = await whenStep('呼び直す', async () => await call(ORGANIZATION, { state, answer: ACCEPTED }))
    thenStepSync('conversion-failed と GitHub の失敗の文を返す', () => {
      expect(observed.kinds).toEqual(['github-api'])
      expect(problemOf(observed)['code']).toBe('conversion-failed')
      expect(problemOf(observed)['message']).toContain('GitHub API error: 404')
      expect(doubles.registerKeys).not.toHaveBeenCalled()
    })
  })

  it('一時コードの交換が想定外の例外になると、その例外をそのまま投げる', async () => {
    await explains('想定外の例外のテストです。GitHub の失敗ではない例外を `conversion-failed` に変えて隠さないことを確認します。')
    const { state } = await givenStep('一時コードの交換が TypeError を投げる', async () => {
      doubles.convertManifestCode.mockRejectedValue(new TypeError('unexpected'))
      return await begin(ORGANIZATION)
    })
    const error = await whenStep('呼び直す', async () => {
      try {
        return await call(ORGANIZATION, { state, answer: ACCEPTED })
      }
      catch (error_: unknown) {
        return error_
      }
    })
    thenStepSync('同じ例外を投げ、サーバを停止する', () => {
      expect(error).toEqual(new TypeError('unexpected'))
      expect(stop).toHaveBeenCalledTimes(1)
    })
  })

  it('鍵の登録が途中で失敗すると、残りの登録先だけを案内する', async () => {
    await explains('鍵の登録が途中で失敗する場合のテストです。登録できた組織を `registered` に入れ、残りのリポだけを登録し直す先として案内することを確認します。')
    const { state } = await givenStep('組織の後の、リポの登録が失敗する', async () => {
      doubles.registerKeys.mockResolvedValue({ registered: [REGISTERED], failure: 'HTTP 403' } satisfies RegistrationResult)
      return await begin(ORGANIZATION)
    })
    const observed = await whenStep('呼び直す', async () => await call(ORGANIZATION, { state, answer: ACCEPTED }))
    thenStepSync('register-failed と、残りのリポを返す', () => {
      expect(observed).toMatchObject({ kinds: ['partial-failure'], data: { registered: [REGISTERED] } })
      expect(problemOf(observed)['code']).toBe('register-failed')
      expect(problemOf(observed)['message']).toMatch(/HTTP 403.*in the repository acme\/a$/u)
    })
  })
})
