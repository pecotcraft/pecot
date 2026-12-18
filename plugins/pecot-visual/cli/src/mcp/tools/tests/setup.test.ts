// runtime_setup ツールのハンドラのコンポーネントテスト。tools/list 側の契約は src/mcp/tests/contract.test.ts が持ち、ここは応答の中身だけを見る。
// 実取得は chromium が 120MB 級、実行時依存が 600MB 級なので deps を差し替える（実ダウンロードは bootstrap CUJ の CUJ 13）。

// SDK の CallToolResult は mutable メンバを持つ。
// そのため prefer-readonly-parameter-types は本ファイル全体で外す (src/mcp/tools/tests/slide.test.ts と同じ扱い)。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */
import { describe, expect, it } from 'vitest'

import type { CallToolResult } from '@modelcontextprotocol/server'
import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import { LOCK_CONFLICT_EXIT_CODE } from '../../../infra/_shared/flock.js'
import type { RuntimeInstallResult } from '../../../infra/_shared/runtime-install.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { verifies } from '../../../../tests/_helpers/verifies.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import type { ToolCallContext } from '../../server.js'
import { setupTool } from '../setup.js'
import { withOutputCheck } from './_output.js'
import type { ChromiumDependencies, RuntimeDependencies } from '../_shared.js'
import type { HostDependencies } from '../../../infra/playwright/host-dependencies.js'

const CALL: ToolCallContext = { signal: new AbortController().signal }

const BROWSERS_ROOT = '/fake/ms-playwright'
const RUNTIME_ROOT = '/fake/pecotv-runtime'

function structuredOf(result: Readonly<CallToolResult>): Record<string, unknown> {
  const structured = result.structuredContent
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function dataOf(result: Readonly<CallToolResult>): Record<string, unknown> {
  return structuredOf(result)
}

function sentenceOf(result: { readonly content?: unknown }): string {
  const content: unknown = result.content
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : ''
}

/**
structuredContent 直下の系統別サマリ (runtime / chromium)。
*/
function stageOf(result: Readonly<CallToolResult>, stage: 'runtime' | 'chromium' | 'hostDeps'): Record<string, unknown> {
  // eslint-disable-next-line security/detect-object-injection -- stage は本ファイル内の literal union
  const section = dataOf(result)[stage]
  if (!isRecord(section)) throw new Error(`${stage} が返っていません`)
  return section
}

function spawnResult(overrides: Partial<SpawnResult> = {}): SpawnResult {
  return {
    exitCode: 0,
    // eslint-disable-next-line unicorn/no-null -- SpawnResult の signal は null を取る契約
    signal: null,
    stdout: '',
    stderr: '',
    timedOut: false,
    ...overrides,
  }
}

/**
install() が成功したら取得済みに変わる deps。呼び出し回数と渡された signal も記録する。
*/
function fakeDependencies(options: Readonly<{
  installed: boolean
  install?: () => Promise<SpawnResult>
  browsersRoot?: () => string | undefined
}>): { deps: ChromiumDependencies, installCalls: () => number, installSignal: () => AbortSignal | undefined } {
  let isInstalled = options.installed
  let calls = 0
  let signal: AbortSignal | undefined
  const dependencies: ChromiumDependencies = {
    isInstalled: () => Promise.resolve(isInstalled),
    // runtime_setup は明示的な呼び出しなので opt-in の有無に関わらず取得する。
    isAutoInstallEnabled: () => false,
    browsersRoot: options.browsersRoot ?? (() => BROWSERS_ROOT),
    install: async (received?: AbortSignal) => {
      calls += 1
      signal = received
      const result = await (options.install?.() ?? Promise.resolve(spawnResult()))
      if (result.exitCode === 0) isInstalled = true
      return result
    },
  }
  return { deps: dependencies, installCalls: () => calls, installSignal: () => signal }
}

/**
実行時依存側の差し替え deps。既定は「取得済み」で chromium 側の観測を邪魔しない。
*/
function fakeRuntimeDependencies(options: Readonly<{
  installed?: boolean
  install?: () => Promise<RuntimeInstallResult>
  root?: () => string | undefined
}> = {}): { deps: RuntimeDependencies, installCalls: () => number, installSignal: () => AbortSignal | undefined } {
  let isInstalled = options.installed ?? true
  let calls = 0
  let signal: AbortSignal | undefined
  const dependencies: RuntimeDependencies = {
    isInstalled: () => isInstalled,
    root: options.root ?? (() => RUNTIME_ROOT),
    install: async (received?: AbortSignal) => {
      calls += 1
      signal = received
      const result = await (options.install?.() ?? Promise.resolve(spawnResult()))
      if (result.exitCode === 0) isInstalled = true
      return result
    },
  }
  return { deps: dependencies, installCalls: () => calls, installSignal: () => signal }
}

/**
OS ライブラリ確認の差し替え deps。既定は「起動できる」で chromium 側の観測を邪魔しない。
probes を順に返し、最後の値を繰り返す。記録の回数も数える。
*/
function fakeHostDependencies(options: Readonly<{
  probes?: readonly (string | undefined)[]
  sudoExitCode?: number
}> = {}): { deps: HostDependencies, records: () => string[], probeCalls: () => number, signals: () => (AbortSignal | undefined)[] } {
  const probes = [...(options.probes ?? [undefined])]
  const records: string[] = []
  const signals: (AbortSignal | undefined)[] = []
  let probeCalls = 0
  const dependencies: HostDependencies = {
    platform: 'linux',
    isRoot: false,
    probe: () => {
      probeCalls += 1
      return Promise.resolve(probes.length > 1 ? probes.shift() : probes[0])
    },
    run: (command, arguments_, _timeoutMs, signal) => {
      signals.push(signal)
      if (arguments_.includes('--dry-run')) {
        return Promise.resolve(spawnResult({ stdout: 'Missing system dependencies (1):\n  libatk1.0-0t64\n' }))
      }
      if (command === 'sudo' && arguments_.join(' ') === '-n true') {
        return Promise.resolve(spawnResult({ exitCode: options.sudoExitCode ?? 0 }))
      }
      return Promise.resolve(spawnResult())
    },
    playwrightCli: () => '/pw/cli.js',
    nodePath: '/node',
    record: (status) => {
      records.push(status)
    },
    notify: () => {
      // MCP のルートでは通知しない (stdout は JSON-RPC 専有)
    },
  }
  return { deps: dependencies, records: () => records, probeCalls: () => probeCalls, signals: () => signals }
}

const LIBATK_FAILURE = 'browserType.launch: closed\n[err] /x/chrome: error while loading shared libraries: libatk-1.0.so.0: cannot open shared object file'

async function callSetup(
  dependencies: Readonly<ChromiumDependencies>,
  runtimeDependencies: Readonly<RuntimeDependencies> = fakeRuntimeDependencies().deps,
  hostDependencies: Readonly<HostDependencies> = fakeHostDependencies().deps,
): Promise<CallToolResult> {
  return await withOutputCheck(setupTool(() => dependencies, () => runtimeDependencies, () => hostDependencies)).handler({}, CALL)
}

/**
runtime_setup の応答 data から `detail` を文字列で取り出す。
*/
async function setupDetail(...callArguments: Parameters<typeof callSetup>): Promise<string> {
  return String(dataOf(await callSetup(...callArguments))['detail'])
}

describe('runtime_setup: chromium', () => {
  it('未取得なら取得して成功を返す', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-03')
    await explains('`runtime_setup` ツールの Chromium の取得のテストです。Chromium が取得されていない場合に、取得コマンドを 1 回実行し、`setup.done` と取得先の場所を含む成功の結果を返すことを確認します。')
    const { deps, installCalls } = givenStepSync('Chromium が未取得の依存のテストダブルを用意してある', () => fakeDependencies({ installed: false }))

    const result = await whenStep('runtime_setup を呼ぶ', async () => callSetup(deps))

    thenStepSync('エラーが無く、取得コマンドを 1 回呼んだ', () => {
      expect(result.isError).toBeUndefined()
      expect(installCalls()).toBe(1)
      expect(structuredOf(result)).not.toHaveProperty('kind')
    })
    thenStepSync('setup.done の結果で、Chromium の段が取得済みかつダウンロード済みで、取得先を location で返す', () => {
      // 置いた実体の場所は chromium.location で返す。
      expect(dataOf(result)['event']).toBe('setup.done')
      expect(stageOf(result, 'chromium')).toMatchObject({
        installed: true,
        downloaded: true,
        location: BROWSERS_ROOT,
      })
      expect(stageOf(result, 'chromium')['durationMs']).toEqual(expect.any(Number))
    })
  })

  it('取得済みでも取得コマンドは実行し、ダウンロードなしとして返す', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-04')
    await explains('`runtime_setup` ツールの Chromium の取得のテストです。Chromium が取得済みの場合も取得コマンドを起動し、ダウンロードなしの `setup.skipped` の結果を返すことを確認します。')
    // 早期 return はしない。判定が「取得済み」でも、ダウンロード途中で必要リビジョンだけ未取得のように実体が欠けていることがある。
    // 取得済みなら Playwright 側が skip するので、実行してよい。
    const { deps, installCalls } = givenStepSync('Chromium が取得済みの依存のテストダブルを用意してある', () => fakeDependencies({ installed: true }))

    const result = await whenStep('取得済みの状態で runtime_setup を呼ぶ', async () => callSetup(deps))

    thenStepSync('取得コマンドを 1 回呼んだ', () => {
      expect(result.isError).toBeUndefined()
      expect(installCalls()).toBe(1)
    })
    thenStepSync('setup.skipped の結果で、段が取得済みで、ダウンロードはしていない', () => {
      expect(dataOf(result)['event']).toBe('setup.skipped')
      expect(stageOf(result, 'chromium')).toMatchObject({ installed: true, downloaded: false })
    })
  })

  it('呼び出し元の signal を取得コマンドへ渡す', async () => {
    await explains('`runtime_setup` ツールの中断の扱いのテストです。呼び出し元の `signal` を、Chromium と実行時依存の両方の取得コマンドへ渡すことを確認します。')
    // 接続していないと、クライアントがリクエストを打ち切っても子プロセスが動き続け、
    // 取得ロックを保持したままになる。
    const { deps, installSignal, runtime } = givenStepSync('Chromium と実行時依存が未取得の依存のテストダブルを用意してある', () => ({
      ...fakeDependencies({ installed: false }),
      runtime: fakeRuntimeDependencies({ installed: false }),
    }))

    await whenStep('runtime_setup を呼ぶ', async () => callSetup(deps, runtime.deps))

    thenStepSync('Chromium と実行時依存の取得コマンドが、どちらも呼び出し元の signal を受け取っている', () => {
      expect(installSignal()).toBe(CALL.signal)
      expect(runtime.installSignal(), '実行時依存の取得も同じ signal で打ち切れる').toBe(CALL.signal)
    })
  })

  it('成功のときは、取得コマンドの出力を結果に載せない', async () => {
    await explains('`runtime_setup` ツールの成功時の結果の形のテストです。取得コマンドが標準出力と標準エラー出力を出した場合でも、結果に `stdout`・`stderr`・`log` などの項目を含めないことを確認します。')
    const { deps } = givenStepSync('出力を書いて成功する取得コマンドの依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({ stdout: 'Downloading Chromium', stderr: 'note' })),
    }))

    const structured = await whenStep('runtime_setup を呼んで結果の項目を取り出す', async () => structuredOf(await callSetup(deps)))

    thenStepSync('出力に関する項目が結果に無い', () => {
      expect(structured).not.toHaveProperty('kind')
      for (const key of ['ok', 'exitCode', 'artifacts', 'data', 'message', 'log', 'stdout', 'stderr']) expect(structured).not.toHaveProperty(key)
    })
  })

  it('取得が失敗したら isError で原因と復旧手順を返す', async () => {
    await explains('`runtime_setup` ツールの Chromium の取得に失敗した場合のテストです。取得コマンドが終了コード 1 で終了した場合に、`chromium-install-failed` のエラーと、プロキシ設定などの復旧手順を返すことを確認します。')
    const { deps } = givenStepSync('取得コマンドが接続拒否で失敗する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({ exitCode: 1, stderr: 'ECONNREFUSED' })),
    }))

    const result = await whenStep('取得が失敗する状態で runtime_setup を呼ぶ', async () => callSetup(deps))
    const structured = structuredOf(result)

    thenStepSync('chromium-install-failed の setup.error が返り、reason は無く、Chromium の段が未取得になる', () => {
      expect(result.isError).toBe(true)
      expect(structured).toMatchObject({ event: 'setup.error', kind: 'chromium-install-failed' })
      expect(structured).not.toHaveProperty('reason')
      expect(stageOf(result, 'chromium')['installed']).toBe(false)
    })
    thenStepSync('detail に HTTPS_PROXY と PLAYWRIGHT_DOWNLOAD_HOST の復旧手順が入り、log に標準エラー出力が入り、stderr の項目は無い', () => {
      const detail = String(dataOf(result)['detail'])
      expect(detail).toContain('HTTPS_PROXY')
      expect(detail).toContain('PLAYWRIGHT_DOWNLOAD_HOST')
      expect(dataOf(result)['log']).toBe('ECONNREFUSED')
      expect(structured).not.toHaveProperty('stderr')
    })
  })

  it('Chromium の取得がタイムアウトすると、理由に download timed out を含める', async () => {
    await explains('`runtime_setup` ツールの Chromium の取得に失敗した場合のテストです。取得コマンドがタイムアウトした場合に、エラーの `detail` に `download timed out` が含まれることを確認します。')
    const { deps } = givenStepSync('取得コマンドがタイムアウトする依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({ exitCode: 1, timedOut: true })),
    }))

    const detail = await whenStep('タイムアウトする状態で runtime_setup の detail を取り出す', async () => setupDetail(deps))

    thenStepSync('detail が、取得がタイムアウトしたことを示す', () => {
      expect(detail).toContain('download timed out')
    })
  })

  it('exit 0 でも実体が置かれていなければ失敗として扱う', async () => {
    await explains('`runtime_setup` ツールの Chromium の取得後の確認のテストです。取得コマンドが終了コード 0 で終了しても、実体が置かれていない場合に、エラーを返し、`detail` に取得先の場所を含めることを確認します。')
    const dependencies = givenStepSync('取得が成功しても配置されない依存のテストダブルを用意してある', (): ChromiumDependencies => ({
      isInstalled: () => Promise.resolve(false),
      isAutoInstallEnabled: () => false,
      browsersRoot: () => BROWSERS_ROOT,
      install: () => Promise.resolve(spawnResult()),
    }))

    const result = await whenStep('配置されない状態で runtime_setup を呼ぶ', async () => callSetup(dependencies))

    thenStepSync('エラーが返り、detail に取得先が含まれる', () => {
      expect(result.isError).toBe(true)
      expect(String(dataOf(result)['detail'])).toContain(BROWSERS_ROOT)
    })
  })

  it('browsers root を特定できなくても例外を出さずに返す', async () => {
    await explains('`runtime_setup` ツールの Chromium の取得先を特定できない場合のテストです。取得先を特定できなくても、例外を発生させず、`location` を含まない成功の結果を返すことを確認します。')
    // PLAYWRIGHT_BROWSERS_PATH=0 のように場所を特定できない環境。
    // eslint-disable-next-line unicorn/no-useless-undefined -- browsersRoot は場所を特定できないとき undefined を返す契約
    const { deps } = givenStepSync('取得先を特定できない依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, browsersRoot: () => undefined }))

    const result = await whenStep('取得先が特定できない状態で runtime_setup を呼ぶ', async () => callSetup(deps))

    thenStepSync('エラーが無く、location が無い', () => {
      expect(result.isError).toBeUndefined()
      expect(stageOf(result, 'chromium')).not.toHaveProperty('location')
    })
  })
})

describe('runtime_setup: 実行時依存 (永続層)', () => {
  it('未取得なら npm install を実行し、取得先を runtime.location に載せる', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-01')
    await explains('`runtime_setup` ツールの実行時依存の取得のテストです。実行時依存が取得されていない場合に、`npm install` を 1 回実行し、`setup.done` と取得先の場所を `runtime.location` に含む結果を返すことを確認します。')
    const runtime = givenStepSync('実行時依存が未取得の依存のテストダブルを用意してある', () => fakeRuntimeDependencies({ installed: false }))

    const result = await whenStep('実行時依存が未取得の状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('エラーが無く、install を 1 回呼んだ', () => {
      expect(result.isError).toBeUndefined()
      expect(runtime.installCalls()).toBe(1)
    })
    thenStepSync('setup.done の結果で、実行時依存の段が取得済みかつダウンロード済みで、取得先を返す', () => {
      expect(dataOf(result)['event']).toBe('setup.done')
      expect(stageOf(result, 'runtime')).toMatchObject({
        installed: true,
        downloaded: true,
        location: RUNTIME_ROOT,
      })
    })
  })

  it('取得済みなら install を呼ばない', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-02')
    await explains('`runtime_setup` ツールの実行時依存の取得のテストです。実行時依存が取得済みの場合に、`install` を呼ばず、`setup.skipped` の結果を返すことを確認します。')

    await verifies(context, 'PV-RUNTIME-SETUP-04')
    // chromium と違い install は 600MB 級の依存解決を毎回やり直すため、取得済みなら飛ばす。
    // プラグインルートは常にこのルートを通る (実行時依存が同梱されている)。
    const runtime = givenStepSync('実行時依存が取得済みの依存のテストダブルを用意してある', () => fakeRuntimeDependencies({ installed: true }))

    const result = await whenStep('実行時依存が取得済みの状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('install を呼んでいない', () => {
      expect(runtime.installCalls()).toBe(0)
    })
    thenStepSync('setup.skipped の結果で、段が取得済みで、ダウンロードはしていない', () => {
      expect(dataOf(result)['event']).toBe('setup.skipped')
      expect(stageOf(result, 'runtime')).toMatchObject({ installed: true, downloaded: false })
    })
  })

  it('2 回続けて呼んでも 2 回目は取得しない (再入可能)', async () => {
    await explains('`runtime_setup` ツールを続けて呼び出すテストです。1 回目で取得が完了した場合に、2 回目の呼び出しでは取得せず、ダウンロードなしの結果を返すことを確認します。')
    const { runtime, tool } = givenStepSync('両方が未取得の依存のテストダブルで runtime_setup を組み立ててある', () => {
      const runtime = fakeRuntimeDependencies({ installed: false })
      const chromium = fakeDependencies({ installed: false })
      const hostDependencies = fakeHostDependencies().deps
      return { runtime, tool: withOutputCheck(setupTool(() => chromium.deps, () => runtime.deps, () => hostDependencies)) }
    })

    await whenStep('1 回目の runtime_setup を呼ぶ', async () => tool.handler({}, CALL))
    const second = await whenStep('2 回目の runtime_setup を呼ぶ', async () => tool.handler({}, CALL))

    thenStepSync('install が 1 回だけで、2 回目がダウンロードなしになる', () => {
      expect(runtime.installCalls(), '1 回目の取得で解決できるようになるため 2 回目は動かない').toBe(1)
      expect(stageOf(second, 'runtime')).toMatchObject({ installed: true, downloaded: false })
    })
  })

  it('取得に失敗したら runtime-install-failed として返し、chromium は続行する', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-05')
    await explains('`runtime_setup` ツールの実行時依存の取得に失敗した場合のテストです。`runtime-install-failed` のエラーと終了コードを返し、Chromium の取得は続行して成功することを確認します。')
    const { runtime, chromium } = givenStepSync('実行時依存だけが失敗する依存のテストダブルを用意してある', () => ({
      runtime: fakeRuntimeDependencies({
        installed: false,
        install: () => Promise.resolve(spawnResult({ exitCode: 1, stderr: 'ERR_PNPM' })),
      }),
      chromium: fakeDependencies({ installed: false }),
    }))

    const result = await whenStep('実行時依存が失敗する状態で runtime_setup を呼ぶ', async () => callSetup(chromium.deps, runtime.deps))

    thenStepSync('runtime-install-failed の setup.error が返り、detail に終了コード 1 が、log に標準エラー出力が入る', () => {
      expect(result.isError).toBe(true)
      expect(dataOf(result)).toMatchObject({ event: 'setup.error', kind: 'runtime-install-failed' })
      expect(String(dataOf(result)['detail'])).toContain('exited with 1')
      expect(dataOf(result)['log']).toBe('ERR_PNPM')
    })
    thenStepSync('Chromium の取得が続行して成功した', () => {
      // npm が破損している環境で chromium 取得まで巻き添えにしない。
      expect(chromium.installCalls()).toBe(1)
      expect(stageOf(result, 'chromium')['installed']).toBe(true)
      expect(stageOf(result, 'chromium')['location'], 'chromium 側は取得できた').toBe(BROWSERS_ROOT)
    })
  })

  it('npm を起動できない場合も理由付きで返す', async () => {
    await explains('`runtime_setup` ツールの実行時依存の取得に失敗した場合のテストです。`npm` を起動できなかった場合に、`could not start npm` を含む理由を返すことを確認します。')
    const runtime = givenStepSync('npm を起動できない依存のテストダブルを用意してある', () => fakeRuntimeDependencies({
      installed: false,
      // eslint-disable-next-line unicorn/no-null -- 起動失敗は exitCode: null で表す
      install: () => Promise.resolve(spawnResult({ exitCode: null, stderr: 'spawn npm ENOENT' })),
    }))

    const result = await whenStep('npm を起動できない状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('detail が、npm を起動できなかったことを示す', () => {
      expect(String(dataOf(result)['detail'])).toContain('could not start npm')
    })
  })

  it('exit 0 でも解決できなければ失敗として扱う', async () => {
    await explains('`runtime_setup` ツールの実行時依存の取得後の確認のテストです。取得コマンドが終了コード 0 で終了しても、依存を解決できない場合に、エラーを返し、`detail` に取得先の場所を含めることを確認します。')
    const runtime = givenStepSync('install が成功しても解決できない依存のテストダブルを用意してある', (): RuntimeDependencies => ({
      isInstalled: () => false,
      root: () => RUNTIME_ROOT,
      install: () => Promise.resolve(spawnResult()),
    }))

    const result = await whenStep('解決できない状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, runtime))

    thenStepSync('エラーが返り、detail に取得先が含まれる', () => {
      expect(result.isError).toBe(true)
      expect(String(dataOf(result)['detail'])).toContain(RUNTIME_ROOT)
    })
  })

  it('タイムアウトと中断は原因を区別して返す', async () => {
    await explains('`runtime_setup` ツールの実行時依存の取得に失敗した場合のテストです。タイムアウトの場合は `download timed out`、シグナルで中断した場合は `SIGTERM` を、それぞれ `detail` に含めることを確認します。')
    const { timedOut, aborted } = givenStepSync('タイムアウトする依存と SIGTERM で終わる依存を用意してある', () => ({
      timedOut: fakeRuntimeDependencies({
        installed: false,
        install: () => Promise.resolve(spawnResult({ exitCode: 1, timedOut: true })),
      }),
      aborted: fakeRuntimeDependencies({
        installed: false,
        // eslint-disable-next-line unicorn/no-null -- 起動失敗は exitCode: null で表す
        install: () => Promise.resolve(spawnResult({ exitCode: null, signal: 'SIGTERM' })),
      }),
    }))

    const timedOutDetail = await whenStep('タイムアウトする状態で runtime_setup の detail を取り出す', async () => setupDetail(fakeDependencies({ installed: true }).deps, timedOut.deps))
    const abortedDetail = await whenStep('SIGTERM で中断する状態で runtime_setup の detail を取り出す', async () => setupDetail(fakeDependencies({ installed: true }).deps, aborted.deps))

    thenStepSync('タイムアウトの detail が取得のタイムアウトを示し、中断の detail が SIGTERM を示す', () => {
      expect(timedOutDetail).toContain('download timed out')
      expect(abortedDetail).toContain('SIGTERM')
    })
  })

  it('取得先を特定できなくても例外を出さずに返す', async () => {
    await explains('`runtime_setup` ツールの実行時依存の取得先を特定できない場合のテストです。`HOME` が未設定などで取得先を特定できなくても、例外を発生させず、`location` を含まない成功の結果を返すことを確認します。')
    // HOME が無い環境では永続層の場所を決められない。
    const runtime = givenStepSync('取得先を特定できない実行時依存の依存のテストダブルを用意してある', () => fakeRuntimeDependencies({
      installed: false,
      // eslint-disable-next-line unicorn/no-useless-undefined -- root は場所を特定できないとき undefined を返す契約
      root: () => undefined,
    }))

    const result = await whenStep('取得先が特定できない状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('エラーが無く、location が無い', () => {
      expect(result.isError).toBeUndefined()
      expect(stageOf(result, 'runtime')).not.toHaveProperty('location')
    })
  })

  it('ロック待ちの上限超過は「別プロセスが取得中」として返す', async () => {
    await explains('`runtime_setup` ツールの取得のロックのテストです。ロックの待ち時間が上限を超えた場合に、取得の失敗とは別に、別のプロセスが取得中であることを `detail` で伝えることを確認します。')
    // 取得失敗と区別できないと、待てば済む状況で利用者が原因究明に入る。
    const runtime = givenStepSync('ロックの競合の終了コードを返す依存のテストダブルを用意してある', () => fakeRuntimeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({ exitCode: LOCK_CONFLICT_EXIT_CODE })),
    }))

    const result = await whenStep('ロックが競合する状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('detail が、別のプロセスが実行時依存を取得中であることを示す', () => {
      expect(String(dataOf(result)['detail'])).toContain('another process is downloading runtime dependencies')
    })
  })
})

/**
実行時依存と chromium の両方が失敗する runtime_setup 呼び出し。
*/
function bothFailingDependencies(): { readonly chromium: ChromiumDependencies, readonly runtime: ReturnType<typeof fakeRuntimeDependencies> } {
  const runtime = fakeRuntimeDependencies({
    installed: false,
    install: () => Promise.resolve(spawnResult({ exitCode: 1, stdout: 'npm-out', stderr: 'ERR_NPM' })),
  })
  const chromium: ChromiumDependencies = {
    isInstalled: () => Promise.resolve(false),
    isAutoInstallEnabled: () => false,
    browsersRoot: () => BROWSERS_ROOT,
    install: () => Promise.resolve(spawnResult({ exitCode: 1, stdout: 'pw-out', stderr: 'ECONNREFUSED' })),
  }
  return { chromium, runtime }
}

describe('runtime_setup: TLS 証明書の検証で落ちた場合', () => {
  // SSL を中継するプロキシの CA が無いと TLS で落ちる。利用者が見るのは README ではなく runtime_setup の戻り値なので、
  // stderr が TLS の証明書検証の失敗を示すときだけ detail に分けの 1 文を足す。

  const TLS_HINT = 'NODE_EXTRA_CA_CERTS'

  it('実行時依存側: npm の検証コードを含む失敗には誘導が付く', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-07')
    await explains('実行時依存の取得で TLS 証明書の検証に失敗した場合の、`runtime_setup` ツールのテストです。標準エラー出力に npm の検証エラーのコードが含まれる場合に、既存の理由に加えて `NODE_EXTRA_CA_CERTS` の案内を返すことを確認します。')
    const runtime = givenStepSync('npm が証明書の検証コードで失敗する依存のテストダブルを用意してある', () => fakeRuntimeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({
        exitCode: 1,
        stderr: 'npm error code UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
      })),
    }))

    const detail = await whenStep('証明書の検証に失敗する状態で runtime_setup の detail を取り出す', async () => setupDetail(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('detail に既存の理由と TLS の証明書の案内が含まれ、同梱の証明書には触れない', () => {
      expect(detail, '既存の理由は残す').toContain('npm install exited with 1')
      expect(detail).toContain('TLS certificate verification failed')
      expect(detail).toContain(TLS_HINT)
      expect(detail, '同梱の証明書は無い').not.toContain('bundled')
    })
  })

  it('実行時依存側: TLS と無関係な失敗には誘導が付かない', async () => {
    await explains('実行時依存の取得で TLS 証明書と無関係な失敗をした場合の、`runtime_setup` ツールのテストです。接続拒否などの失敗では、`detail` に `NODE_EXTRA_CA_CERTS` の案内を含めないことを確認します。')
    const runtime = givenStepSync('npm が接続拒否で失敗する依存のテストダブルを用意してある', () => fakeRuntimeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({ exitCode: 1, stderr: 'npm error code ECONNREFUSED' })),
    }))

    const detail = await whenStep('接続拒否の状態で runtime_setup の detail を取り出す', async () => setupDetail(fakeDependencies({ installed: true }).deps, runtime.deps))

    thenStepSync('既存の理由だけで TLS の案内が無い', () => {
      expect(detail).toContain('npm install exited with 1')
      expect(detail).not.toContain(TLS_HINT)
    })
  })

  it('chromium 側: playwright の文言を含む失敗には同じ誘導が付く', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-07')
    await explains('Chromium の取得で TLS 証明書の検証に失敗した場合の、`runtime_setup` ツールのテストです。標準エラー出力に Playwright の検証エラーの文言が含まれる場合に、既存の理由に加えて `NODE_EXTRA_CA_CERTS` の案内を返すことを確認します。')
    const { deps } = givenStepSync('Playwright が証明書の検証で失敗する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({
        exitCode: 1,
        stderr: 'Error: unable to verify the first certificate',
      })),
    }))

    const detail = await whenStep('証明書の検証に失敗する状態で runtime_setup の detail を取り出す', async () => setupDetail(deps))

    thenStepSync('detail に既存の誘導と TLS の証明書の案内が含まれる', () => {
      expect(detail, '既存の理由は残す').toContain('PLAYWRIGHT_DOWNLOAD_HOST')
      expect(detail).toContain('TLS certificate verification failed')
      expect(detail).toContain(TLS_HINT)
    })
  })

  it('chromium 側: TLS と無関係な失敗には誘導が付かない', async () => {
    await explains('Chromium の取得で TLS 証明書と無関係な失敗をした場合の、`runtime_setup` ツールのテストです。接続拒否などの失敗では、`detail` に `NODE_EXTRA_CA_CERTS` の案内を含めないことを確認します。')
    const { deps } = givenStepSync('Playwright が接続拒否で失敗する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({ exitCode: 1, stderr: 'ECONNREFUSED' })),
    }))

    const detail = await whenStep('接続拒否の状態で runtime_setup の detail を取り出す', async () => setupDetail(deps))

    thenStepSync('既存の理由だけで TLS の案内が無い', () => {
      expect(detail).toContain('PLAYWRIGHT_DOWNLOAD_HOST')
      expect(detail).not.toContain(TLS_HINT)
    })
  })

  it('取得先 URL に cert の語が含まれるだけでは誘導が付かない', async () => {
    await explains('TLS 証明書の案内を付ける条件のテストです。標準エラー出力の取得先 URL に `certs` の語が含まれるだけで、検証の失敗ではない場合に、`NODE_EXTRA_CA_CERTS` の案内を含めないことを確認します。')
    // `CERT` だけのような広い一致にすると、無関係な失敗まで TLS の問題に見せてしまう。
    const { deps } = givenStepSync('URL に certs を含む 404 で失敗する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      install: () => Promise.resolve(spawnResult({
        exitCode: 1,
        stderr: 'GET https://example.invalid/certs/chromium.zip failed: 404',
      })),
    }))

    const detail = await whenStep('404 の状態で runtime_setup の detail を取り出す', async () => setupDetail(deps))

    thenStepSync('TLS の案内が無い', () => {
      expect(detail).not.toContain(TLS_HINT)
    })
  })
})

describe('runtime_setup: 両系統が失敗した場合', () => {
  // ネットワーク断・プロキシ誤設定では両方が落ちる。片方の理由しか message に載らないと、
  // 利用者は <系統>.detail を読み比べないと全体像が分からない。

  it('message と detail に両方の理由を載せる', async () => {
    await explains('実行時依存と Chromium の両方の取得に失敗した場合の、`runtime_setup` ツールのテストです。エラーの `detail` と本文の両方に、実行時依存と Chromium それぞれの失敗の理由が含まれることを確認します。')
    const failing = givenStepSync('実行時依存と Chromium の取得がどちらも失敗する依存のテストダブルがある', () => bothFailingDependencies())
    const result = await whenStep('両系統が失敗する状態で runtime_setup を呼ぶ', async () => callSetup(failing.chromium, failing.runtime.deps))

    thenStepSync('detail に両方の理由が入る', () => {
      expect(result.isError).toBe(true)
      const detail = String(dataOf(result)['detail'])
      expect(detail, '実行時依存側の理由').toContain('npm install exited with 1')
      expect(detail, 'chromium 側の理由').toContain('PLAYWRIGHT_DOWNLOAD_HOST')
    })
    thenStepSync('本文に両系統の名前が入る', () => {
      const message = sentenceOf(result)
      expect(message).toContain('runtime dependencies')
      expect(message).toContain('Playwright Chromium')
    })
  })

  it('両系統が失敗すると、kind は最初の失敗の系統を指し、失敗した系統は各段の installed で読め、reason を返さない', async () => {
    await explains('実行時依存と Chromium の両方の取得に失敗した場合の、結果の形のテストです。`kind` が最初に失敗した実行時依存を指し、各段の `installed` が `false` で、`reason` を含まないことを確認します。')
    const failing = givenStepSync('実行時依存と Chromium の取得がどちらも失敗する依存のテストダブルがある', () => bothFailingDependencies())
    const structured = await whenStep('両系統が失敗する状態で runtime_setup を呼んで結果の項目を取り出す', async () => structuredOf(await callSetup(failing.chromium, failing.runtime.deps)))

    thenStepSync('kind が最初に失敗した runtime-install-failed を指し、両段が未取得で、reason は無い', () => {
      expect(structured['kind']).toBe('runtime-install-failed')
      expect(structured).toMatchObject({ runtime: { installed: false }, chromium: { installed: false } })
      expect(structured).not.toHaveProperty('reason')
    })
  })

  it('両系統が失敗したら、両系統の stdout と stderr を log に残す', async () => {
    await explains('実行時依存と Chromium の両方の取得に失敗した場合の、`log` のテストです。両方の標準出力と標準エラー出力が、`log` にまとめて含まれることを確認します。')
    const failing = givenStepSync('実行時依存と Chromium の取得がどちらも失敗する依存のテストダブルがある', () => bothFailingDependencies())
    const log = await whenStep('両系統が失敗する状態で runtime_setup を呼んで log を取り出す', async () => String(dataOf(await callSetup(failing.chromium, failing.runtime.deps))['log']))

    thenStepSync('log に両系統の標準出力と標準エラー出力が入る', () => {
      expect(log).toContain('ERR_NPM')
      expect(log).toContain('ECONNREFUSED')
      expect(log).toContain('npm-out')
      expect(log).toContain('pw-out')
    })
  })

  it('両系統の取得に失敗すると、実行時依存と Chromium のどちらも installed が false になる', async () => {
    await explains('実行時依存と Chromium の両方の取得に失敗した場合の、各段の状態のテストです。実行時依存と Chromium のどちらの `installed` も `false` になることを確認します。')
    const failing = givenStepSync('実行時依存と Chromium の取得がどちらも失敗する依存のテストダブルがある', () => bothFailingDependencies())
    const result = await whenStep('両系統が失敗する状態で runtime_setup を呼ぶ', async () => callSetup(failing.chromium, failing.runtime.deps))

    thenStepSync('実行時依存と Chromium の installed が false になる', () => {
      expect(stageOf(result, 'runtime')['installed']).toBe(false)
      expect(stageOf(result, 'chromium')['installed']).toBe(false)
    })
  })
})

describe('runtime_setup: Chromium の OS ライブラリ', () => {
  it('起動できれば何も入れずに成功を返し、確認に通ったことを記録する', async () => {
    await explains('`runtime_setup` ツールの Chromium の OS ライブラリの確認のテストです。Chromium を起動できる場合に、何も導入せず、確認に通ったことを `ok` として記録し、成功の結果を返すことを確認します。')
    const host = givenStepSync('Chromium を起動できる OS の依存のテストダブルを用意してある', () => fakeHostDependencies())

    const result = await whenStep('起動できる状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('成功で何も導入していない', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(stageOf(result, 'hostDeps')).toMatchObject({ installed: true, downloaded: false })
    })
    thenStepSync('確認に通ったことが ok として記録されている', () => {
      expect(host.records()).toEqual(['ok'])
    })
  })

  it('足りなければ入れて成功を返し、入れたパッケージを message に載せる', async () => {
    await explains('`runtime_setup` ツールの Chromium の OS ライブラリの導入のテストです。OS ライブラリが不足している場合に、導入して成功の結果を返し、導入したパッケージ名を本文に含めることを確認します。')
    const host = givenStepSync('libatk が足りず導入後に起動できる依存のテストダブルを用意してある', () => fakeHostDependencies({ probes: [LIBATK_FAILURE, undefined] }))

    const result = await whenStep('OS ライブラリが足りない状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('成功の結果が kind を持たず、OS ライブラリの導入と導入したパッケージ名を文に示し、hostDeps の段が導入済みになる', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(sentenceOf(result)).toContain('OS libraries required to launch Chromium installed')
      expect(sentenceOf(result)).toContain('libatk1.0-0t64')
      expect(stageOf(result, 'hostDeps')).toMatchObject({ installed: true, downloaded: true })
    })
    thenStepSync('確認に通ったことが ok として記録されている', () => {
      expect(host.records()).toEqual(['ok'])
    })
  })

  it('OS ライブラリだけを入れた回は setup.skipped ではなく setup.done にする', async () => {
    await explains('`runtime_setup` ツールの結果のイベントのテストです。OS ライブラリだけを導入した場合に、`setup.skipped` ではなく `setup.done` の結果を返すことを確認します。')
    const host = givenStepSync('libatk が足りず導入後に起動できる依存のテストダブルを用意してある', () => fakeHostDependencies({ probes: [LIBATK_FAILURE, undefined] }))

    const result = await whenStep('OS ライブラリだけを導入する状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('event が setup.done になる', () => {
      expect(dataOf(result)['event']).toBe('setup.done')
    })
  })

  it('OS ライブラリの段にも call.signal を渡す', async () => {
    await explains('`runtime_setup` ツールの Chromium の OS ライブラリの導入のテストです。OS ライブラリを導入する各処理へも、呼び出し元の `signal` を渡すことを確認します。')
    const host = givenStepSync('libatk が足りず導入後に起動できる依存のテストダブルを用意してある', () => fakeHostDependencies({ probes: [LIBATK_FAILURE, undefined] }))

    await whenStep('OS ライブラリを導入する状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('導入の各処理が呼び出し元の signal を受け取った', () => {
      expect(host.signals().length).toBeGreaterThan(0)
      expect(host.signals().every(signal => signal === CALL.signal)).toBe(true)
    })
  })

  it('sudo を使えなければ chromium-host-deps-missing として入れるコマンドを返す', async (context) => {
    await verifies(context, 'PV-RUNTIME-SETUP-06')
    await explains('`runtime_setup` ツールの Chromium の OS ライブラリの導入のテストです。`sudo` を使えない場合に、`chromium-host-deps-missing` のエラーと、導入するコマンドを案内する本文を 1 回だけ返すことを確認します。')
    const host = givenStepSync('libatk が足りず sudo を使えない依存のテストダブルを用意してある', () => fakeHostDependencies({ probes: [LIBATK_FAILURE], sudoExitCode: 1 }))

    const result = await whenStep('sudo を使えない状態で runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('chromium-host-deps-missing のエラーが返り、hostDeps の段が未導入になる', () => {
      expect(structuredOf(result)['kind']).toBe('chromium-host-deps-missing')
      expect(stageOf(result, 'hostDeps')['installed']).toBe(false)
    })
    thenStepSync('導入コマンドの案内が前置きなしで 1 回だけになる', () => {
      expect(sentenceOf(result)).toContain('sudo apt-get install -y --no-install-recommends libatk1.0-0t64')
      expect(sentenceOf(result), '取得の失敗ではなく不足として、前置きなしで 1 回だけ案内する')
        .toMatch(/^OS libraries required to launch Chromium are missing \(libatk-1\.0\.so\.0\); (?!.*OS libraries required)/)
      expect(sentenceOf(result)).not.toContain('download failed for')
    })
    thenStepSync('不足したことが missing として記録されている', () => {
      expect(host.records()).toEqual(['missing'])
    })
  })

  it('起動の失敗が OS ライブラリ以外なら担当外として通し、理由を message と失敗の記録に残す', async () => {
    await explains('`runtime_setup` ツールの Chromium の起動の確認のテストです。起動の失敗が OS ライブラリ以外の原因の場合に、このツールの対象外として成功の結果を返し、理由を本文と `launch-failed` の記録に残すことを確認します。')
    const host = givenStepSync('起動が crashed で失敗する依存のテストダブルを用意してある', () => fakeHostDependencies({ probes: ['browserType.launch: crashed'] }))

    const result = await whenStep('OS ライブラリ以外の理由で起動に失敗させて runtime_setup を呼ぶ', async () => callSetup(fakeDependencies({ installed: true }).deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('成功の結果に起動失敗の理由が残る', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(String(stageOf(result, 'hostDeps')['detail'])).toContain('browserType.launch: crashed')
      expect(sentenceOf(result)).toContain('browserType.launch: crashed')
    })
    thenStepSync('起動に失敗したことが launch-failed として記録されている', () => {
      expect(host.records()).toEqual(['launch-failed'])
    })
  })

  it('Chromium の取得に失敗したら OS ライブラリの確認はしない', async () => {
    await explains('`runtime_setup` ツールの処理の順序のテストです。Chromium の取得に失敗した場合は、OS ライブラリを確認せず、結果に `hostDeps` を含めないことを確認します。')
    const { host, chromium } = givenStepSync('Chromium の取得が失敗する依存のテストダブルを用意してある', () => ({
      host: fakeHostDependencies(),
      chromium: fakeDependencies({ installed: false, install: () => Promise.resolve(spawnResult({ exitCode: 1 })) }),
    }))

    const result = await whenStep('Chromium の取得が失敗する状態で runtime_setup を呼ぶ', async () => callSetup(chromium.deps, fakeRuntimeDependencies().deps, host.deps))

    thenStepSync('取得失敗のエラーで hostDeps が無い', () => {
      expect(dataOf(result)['kind']).toBe('chromium-install-failed')
      expect(dataOf(result)['hostDeps']).toBeUndefined()
    })
    thenStepSync('OS ライブラリの確認を呼んでいない', () => {
      expect(host.probeCalls()).toBe(0)
    })
  })
})
