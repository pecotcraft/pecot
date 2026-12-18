// chromium 依存ツールの実行時ガード (src/mcp/tools/_shared.ts の ensureChromium) のコンポーネント統合テスト。
// 実取得は 120MB 級なので deps を差し替える（実ダウンロードは bootstrap CUJ の CUJ 13）。ツール側の接続は、Playwright の解決先を一時ディレクトリへ向けた既定 deps で観測する。

import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import {
  createChromiumCacheDirectory,
  removeChromiumCacheDirectory,
} from '../../../../tests/_helpers/chromium-cache.js'
import { LOCK_CONFLICT_EXIT_CODE } from '../../../infra/_shared/flock.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { verifies } from '../../../../tests/_helpers/verifies.js'
import { snapshotTree } from './tree-snapshot.js'
import type { ToolCallContext } from '../../server.js'
import { drawioCreateTool as drawioCreateDefinition, drawioExportTool as drawioExportDefinition } from '../drawio.js'
import { withOutputCheck } from './_output.js'
import { ensureChromium, type ChromiumDependencies } from '../_shared.js'
import { slideConvertTool as slideConvertDefinition } from '../slide.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

const drawioCreateTool = withOutputCheck(drawioCreateDefinition)
const drawioExportTool = withOutputCheck(drawioExportDefinition)

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const PLUGIN_ROOT = path.resolve(CLI_ROOT, '..')
const ICON_ROOT = path.join(PLUGIN_ROOT, 'assets', 'drawio-icons')
const MINIMAL_DRAWIO = path.join(CLI_ROOT, 'tests', 'fixtures', 'drawio', 'minimal.drawio')

const CALL: ToolCallContext = { signal: new AbortController().signal }

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function dataOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return structuredOf(result)
}

function sentenceOf(result: Readonly<Record<string, unknown>>): string {
  const content = result['content']
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : ''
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
ensureChromium に渡す差し替え deps。
installed は install() 呼び出しで書き換わる形にして「取得したから通った」を表現する。
*/
function fakeDependencies(options: Readonly<{
  installed: boolean
  autoInstall: boolean
  install?: () => Promise<SpawnResult>
}>): { deps: ChromiumDependencies, installCalls: () => number, installSignal: () => AbortSignal | undefined } {
  let isInstalled = options.installed
  let calls = 0
  let signal: AbortSignal | undefined
  const dependencies: ChromiumDependencies = {
    isInstalled: () => Promise.resolve(isInstalled),
    isAutoInstallEnabled: () => options.autoInstall,
    browsersRoot: () => '/fake/ms-playwright',
    // AbortSignal は EventTarget で addEventListener を呼ぶため readonly 化できない。
    // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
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

const cacheDirectories: string[] = []

/**
既定 deps のまま「取得済み / 未取得」を作る。
*/
function stubChromium(): string {
  const directory = createChromiumCacheDirectory(false)
  cacheDirectories.push(directory)
  return directory
}

const workDirectories: string[] = []

/**
ツールの出力先。chromium キャッシュとは無関係なので素の一時ディレクトリを使う。
*/
function createWorkDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecotv-chromium-guard-'))
  workDirectories.push(directory)
  return directory
}

beforeEach(() => {
  // ツール接続の観測に実ダウンロードを混ぜないよう、標準では opt-in を落としておく。
  vi.stubEnv('PECOTV_AUTO_INSTALL_BROWSER', '')
})

afterEach(() => {
  vi.unstubAllEnvs()
  for (const directory of cacheDirectories.splice(0)) removeChromiumCacheDirectory(directory)
  for (const directory of workDirectories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe('ensureChromium: 既定は取得せず runtime_setup ツールを案内する', () => {
  it('Chromium を取得済みの場合は、undefined を返し、実際の処理を止めない', async () => {
    await explains('Chromium の実行時ガード `ensureChromium` の、既定の設定のテストです。Chromium を取得済みの場合に `undefined` を返し、取得の処理を呼び出さないことを確認します。')
    const { deps, installCalls } = givenStepSync('取得済みで自動取得の無い依存のテストダブルを用意してある', () => fakeDependencies({ installed: true, autoInstall: false }))

    const rejected = await whenStep('取得済みの状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('戻り値が undefined で、取得を呼んでいない', () => {
      expect(rejected).toBeUndefined()
      expect(installCalls()).toBe(0)
    })
  })

  it('Chromium を取得していない場合は、取得を試みずに、失敗の結果を返す', async () => {
    await explains('Chromium を取得しておらず、自動取得も有効にしていない場合の `ensureChromium` のテストです。取得の処理を呼び出さず、`chromium-not-installed` の失敗の結果を返すことを確認します。')
    const { deps, installCalls } = givenStepSync('未取得で自動取得の無い依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, autoInstall: false }))

    const rejected = await whenStep('未取得の状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('取得を呼んでいない', () => {
      expect(installCalls(), 'モデルから呼ばれたツールは通知なしに 120MB を取得してはいけない').toBe(0)
    })
    thenStepSync('失敗の結果が chromium-not-installed の種類で、取得先と未取得を知らせる項目を持つ', () => {
      expect(rejected).toMatchObject({
        ok: false,
        kind: 'chromium-not-installed',
        data: { event: 'chromium.unavailable', expectedAt: '/fake/ms-playwright' },
      })
      expect(rejected?.data).not.toHaveProperty('reason')
    })
  })

  it('案内文に、不足しているもの、期待していた場所、実行すべき操作が含まれる', async () => {
    await explains('Chromium を取得していない場合の、案内文のテストです。Chromium が存在しないこと、期待していた場所、`runtime_setup` ツールの呼び出し、ダウンロードの量（`120MB`）、環境変数による自動取得の方法が含まれることを確認します。')
    const { deps } = givenStepSync('未取得で自動取得の無い依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, autoInstall: false }))

    const outcome = await whenStep('未取得の状態でensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))
    const detail = whenStepSync('結果から案内文を取り出す', () => String(outcome?.detail))

    thenStepSync('案内文が Chromium・取得先・runtime_setup の呼び出し・ダウンロード量・自動取得の設定を含み、setup.sh は案内しない', () => {
      expect(detail).toContain('Chromium')
      expect(detail).toContain('/fake/ms-playwright')
      expect(detail).toContain('call the `runtime_setup` tool')
      // 単体配布では存在しないため、setup.sh のパスを案内しない。
      expect(detail).not.toContain('setup.sh')
      // 許可判断ができるようダウンロード量を明記する。
      expect(detail).toContain('120MB')
      expect(detail).toContain('PECOTV_AUTO_INSTALL_BROWSER=1')
    })
  })

  it('取得先を特定できない場合も、案内文を作成できる', async () => {
    await explains('Chromium の取得先を特定できない場合の `ensureChromium` のテストです。期待していた場所が既定の Playwright のディレクトリと案内され、案内文に `undefined` が含まれないことを確認します。')
    // PLAYWRIGHT_BROWSERS_PATH=0 や HOME 無しでは場所が決まらない。undefined を
    // そのまま文言へ埋めると「undefined に見つかりません」になり、誘導として読めない。
    const { deps } = givenStepSync('未取得で自動取得の無い依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, autoInstall: false }))

    // eslint-disable-next-line unicorn/no-useless-undefined -- browsersRoot は場所を特定できないとき undefined を返す契約
    const rejected = await whenStep('取得先が特定できない状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', { ...deps, browsersRoot: () => undefined }))

    thenStepSync('期待する場所の案内に undefined が入らない', () => {
      expect(rejected?.data['expectedAt']).toBe('the default Playwright browsers directory')
      expect(String(rejected?.detail)).not.toContain('undefined')
    })
  })

  it('detail には、runtime_setup ツールの名前を含める', async () => {
    await explains('`slide_convert` のために `ensureChromium` を実行した場合のテストです。`detail` に、ツール名の `slide_convert` と、`runtime_setup` ツールの呼び出しの案内が含まれることを確認します。')
    const { deps } = givenStepSync('未取得で自動取得の無い依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, autoInstall: false }))

    const outcome = await whenStep('slide_convert のために ensureChromium を呼ぶ', async () => ensureChromium('slide_convert', deps))
    const detail = whenStepSync('結果から案内文を取り出す', () => outcome?.detail ?? '')

    thenStepSync('案内文に slide_convert と runtime_setup ツールの呼び出しが含まれる', () => {
      expect(detail).toContain('slide_convert')
      expect(detail).toContain('call the `runtime_setup` tool')
    })
  })
})

describe('ensureChromium: PECOTV_AUTO_INSTALL_BROWSER=1 で自動取得する', () => {
  it('Chromium を取得していない場合は取得し、成功すれば処理を続ける', async () => {
    await explains('自動取得を有効にして、Chromium を取得していない場合の `ensureChromium` のテストです。取得の処理を 1 回呼び出し、成功した場合に `undefined` を返すことを確認します。')
    const { deps, installCalls } = givenStepSync('未取得で自動取得のある依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, autoInstall: true }))

    const rejected = await whenStep('未取得の状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('取得を 1 回呼んで成功した', () => {
      expect(rejected).toBeUndefined()
      expect(installCalls()).toBe(1)
    })
  })

  it('取得済みの場合は、自動取得を有効にしていても、取得しない', async () => {
    await explains('自動取得を有効にして、Chromium を取得済みの場合の `ensureChromium` のテストです。取得の処理を呼び出さず、`undefined` を返すことを確認します。')
    const { deps, installCalls } = givenStepSync('取得済みで自動取得のある依存のテストダブルを用意してある', () => fakeDependencies({ installed: true, autoInstall: true }))

    const rejected = await whenStep('取得済みの状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('取得を呼んでいない', () => {
      expect(rejected).toBeUndefined()
      expect(installCalls()).toBe(0)
    })
  })

  it('取得が失敗した場合は、理由と復旧の手順を返す', async () => {
    await explains('自動取得が失敗する場合の `ensureChromium` のテストです。`chromium-install-failed` の失敗になり、プロキシの環境変数などの復旧手順が含まれ、`log` に標準出力と標準エラー出力が入ることを確認します。')
    const { deps } = givenStepSync('取得が終了コード 1 で失敗する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      autoInstall: true,
      install: () => Promise.resolve(spawnResult({
        exitCode: 1,
        stdout: 'Downloading Chromium 140.0 (playwright build v1217)',
        stderr: 'download failed',
      })),
    }))

    const rejected = await whenStep('取得が失敗する状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('chromium-install-failed の失敗で、案内文に HTTPS_PROXY と PLAYWRIGHT_DOWNLOAD_HOST の復旧手順が含まれる', () => {
      expect(rejected?.ok).toBe(false)
      expect(rejected?.kind).toBe('chromium-install-failed')
      const detail = String(rejected?.detail)
      expect(detail).toContain('HTTPS_PROXY')
      expect(detail).toContain('PLAYWRIGHT_DOWNLOAD_HOST')
    })
    thenStepSync('log に標準出力と標準エラー出力が入る', () => {
      // playwright install は失敗原因を stdout に書くこともあるため、両方が log に入る。
      expect(rejected?.data['log']).toBe('Downloading Chromium 140.0 (playwright build v1217)\ndownload failed')
    })
  })

  it('TLS の証明書の検証で失敗した場合は、NODE_EXTRA_CA_CERTS の確認を案内する', async () => {
    await explains('取得が TLS の証明書の検証で失敗した場合の `ensureChromium` のテストです。これまでの案内に加えて、`NODE_EXTRA_CA_CERTS` を確認する案内が含まれ、同梱の証明書には触れないことを確認します。')
    // SSL を中継するプロキシの CA が無いと TLS で落ちる。
    // pecot は証明書を同梱しないので、runtime_setup ツール側と同じ判定・同じ文言で NODE_EXTRA_CA_CERTS を案内する。
    const { deps } = givenStepSync('証明書の検証で失敗する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      autoInstall: true,
      install: () => Promise.resolve(spawnResult({
        exitCode: 1,
        stderr: 'Error: unable to get local issuer certificate',
      })),
    }))

    const outcome = await whenStep('証明書の検証に失敗する状態でensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))
    const detail = whenStepSync('結果から案内文を取り出す', () => String(outcome?.detail))

    thenStepSync('案内文が TLS の検証失敗と NODE_EXTRA_CA_CERTS を示し、既存の誘導を残し、同梱の証明書には触れない', () => {
      expect(detail, '既存の誘導は残す').toContain('PLAYWRIGHT_DOWNLOAD_HOST')
      expect(detail).toContain('TLS certificate verification failed')
      expect(detail).toContain('NODE_EXTRA_CA_CERTS')
      expect(detail, '同梱の証明書は無い').not.toContain('bundled')
    })
  })

  it('取得のコマンドを起動できなかった場合は、exit null と書かずに、起動できなかったことを返す', async () => {
    await explains('取得のコマンドを起動できず、終了コードが `null` になる場合の `ensureChromium` のテストです。`exit null` とは書かず、`could not start the download command` と案内することを確認します。')
    // playwright を解決できない / node を起動できないケース。SpawnResult は exitCode: null で表す。
    const { deps } = givenStepSync('取得のコマンドを起動できない依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      autoInstall: true,
      // eslint-disable-next-line unicorn/no-null -- 起動失敗は exitCode / signal とも null
      install: () => Promise.resolve(spawnResult({ exitCode: null, signal: null, stderr: 'ENOENT' })),
    }))

    const outcome = await whenStep('起動に失敗する状態でensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))
    const detail = whenStepSync('結果から案内文を取り出す', () => String(outcome?.detail))

    thenStepSync('案内文が exit null を含まず、取得のコマンドを起動できなかったことを示す', () => {
      expect(detail).not.toContain('exit null')
      expect(detail).toContain('could not start the download command')
    })
  })

  it('シグナルで終了した場合は、中断として返す', async () => {
    await explains('取得のコマンドが `SIGTERM` で終了した場合の `ensureChromium` のテストです。`exit null` とは書かず、`detail` にシグナルの名前が含まれることを確認します。')
    const { deps } = givenStepSync('SIGTERM で終了する依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      autoInstall: true,
      // eslint-disable-next-line unicorn/no-null -- シグナル終了は exitCode が null
      install: () => Promise.resolve(spawnResult({ exitCode: null, signal: 'SIGTERM' })),
    }))

    const outcome = await whenStep('シグナルで終了させて ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))
    const detail = whenStepSync('結果から案内文を取り出す', () => String(outcome?.detail))

    thenStepSync('案内文が exit null を含まず、SIGTERM を示す', () => {
      expect(detail).not.toContain('exit null')
      expect(detail).toContain('SIGTERM')
    })
  })

  it('ロックの待ち時間が上限を超えた場合は、別のプロセスが取得中であることを返す', async () => {
    await explains('取得のコマンドが、ロックの競合を示す終了コードで終了した場合の `ensureChromium` のテストです。別のプロセスがダウンロード中であることを示すメッセージが、`detail` に含まれることを確認します。')
    // flock(1) の -E で指定した exit code。取得コマンド自身の失敗と区別する。
    const { deps } = givenStepSync('ロックの競合の終了コードを返す依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      autoInstall: true,
      install: () => Promise.resolve(spawnResult({ exitCode: LOCK_CONFLICT_EXIT_CODE })),
    }))

    const rejected = await whenStep('ロックが競合する状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('案内文が、別のプロセスが取得中であることを示す', () => {
      expect(String(rejected?.detail)).toContain('another process is downloading chromium')
    })
  })

  it('呼び出し元の signal を、取得のコマンドへ渡す', async () => {
    await explains('`ensureChromium` に `signal` を渡して呼び出した場合のテストです。取得の処理が、渡した `signal` と同じものを受け取ることを確認します。')
    const { deps, installSignal } = givenStepSync('未取得で自動取得のある依存のテストダブルを用意してある', () => fakeDependencies({ installed: false, autoInstall: true }))
    const controller = new AbortController()

    await whenStep('signal を渡して ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps, controller.signal))

    thenStepSync('取得のコマンドへ渡された signal が、呼び出し元の signal と同じになる', () => {
      expect(installSignal()).toBe(controller.signal)
    })
  })

  it('タイムアウトした場合は、タイムアウトしたことを理由として返す', async () => {
    await explains('取得のコマンドがタイムアウトした場合の `ensureChromium` のテストです。`detail` に、ダウンロードがタイムアウトしたことを示すメッセージが含まれることを確認します。')
    const { deps } = givenStepSync('取得がタイムアウトする依存のテストダブルを用意してある', () => fakeDependencies({
      installed: false,
      autoInstall: true,
      install: () => Promise.resolve(spawnResult({ exitCode: 1, timedOut: true })),
    }))

    const rejected = await whenStep('取得がタイムアウトする状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', deps))

    thenStepSync('案内文が、取得がタイムアウトしたことを示す', () => {
      expect(String(rejected?.detail)).toContain('download timed out')
    })
  })

  it('終了コードが 0 でも、Chromium が配置されていない場合は、失敗として扱う', async () => {
    await explains('取得のコマンドは成功したが、Chromium が配置されていない場合の `ensureChromium` のテストです。`chromium-install-failed` の失敗になり、`detail` に期待していた場所が含まれることを確認します。')
    // 「取得コマンドは成功したが skip されただけ」を成功と取り違えないための分岐。
    const dependencies = givenStepSync('取得が成功しても配置されない依存のテストダブルを用意してある', (): ChromiumDependencies => ({
      isInstalled: () => Promise.resolve(false),
      isAutoInstallEnabled: () => true,
      browsersRoot: () => '/fake/ms-playwright',
      install: () => Promise.resolve(spawnResult()),
    }))

    const rejected = await whenStep('配置されない状態で ensureChromium を呼ぶ', async () => ensureChromium('drawio_export', dependencies))

    thenStepSync('失敗の種類が chromium-install-failed で、案内文に期待する場所が含まれる', () => {
      expect(rejected?.kind).toBe('chromium-install-failed')
      expect(String(rejected?.detail)).toContain('/fake/ms-playwright')
    })
  })
})

describe('chromium 未取得時のツール応答', () => {
  it('Chromium を取得していない場合は、drawio_export は実際の処理を呼び出さず、エラーを返す', async (context) => {
    await verifies(context, 'PV-DRAWIO-EXPORT-07')
    await explains('Chromium を取得していない状態で、`drawio_export` を呼び出した場合のテストです。`isError` が `true` で、`kind` が `chromium-not-installed` になり、出力先に何も書き出されないことを確認します。')
    const workDirectory = givenStepSync('Chromium の無い状態と空の出力先を用意してある', () => {
      stubChromium()
      return createWorkDirectory()
    })

    const result = await whenStep('SVG の出力先を指定して drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: MINIMAL_DRAWIO, icons_dir: ICON_ROOT, out_path: path.join(workDirectory, 'out.svg') },
      CALL,
    ))

    thenStepSync('エラーの結果が chromium-not-installed の種類で、文に runtime_setup ツールの呼び出しが案内されている', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('chromium-not-installed')
      expect(sentenceOf(result)).toContain('call the `runtime_setup` tool')
    })
    thenStepSync('出力先に何も書き出されていない', () => {
      expect(snapshotTree(workDirectory)).toEqual(new Map())
    })
  })

  it('Chromium を取得していなくても、print_hash を指定した drawio_export は成功する', async (context) => {
    await verifies(context, 'PV-DRAWIO-EXPORT-03')
    await explains('Chromium を取得していない状態で、`print_hash` を指定して `drawio_export` を呼び出した場合のテストです。エラーにならず、`drawio.export.hash` のイベントが返ることを確認します。')
    givenStepSync('Chromium の無い状態を用意してある', () => {
      stubChromium()
    })

    const result = await whenStep('print_hash を指定して drawio_export を呼ぶ', async () => drawioExportTool.handler(
      { input_path: MINIMAL_DRAWIO, icons_dir: ICON_ROOT, print_hash: true },
      CALL,
    ))

    thenStepSync('エラーが無く、ハッシュのイベントが返る', () => {
      expect(result.isError).toBeUndefined()
      expect(dataOf(result)['event']).toBe('drawio.export.hash')
    })
  })

  it('Chromium を取得していない場合は、slide_convert は実際の処理を呼び出さず、エラーを返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-07')
    await explains('Chromium を取得していない状態で、`slide_convert` を呼び出した場合のテストです。`isError` が `true` で、`kind` が `chromium-not-installed` になり、`runtime_setup` ツールの呼び出しを案内することを確認します。')
    givenStepSync('Chromium の無い状態を用意してある', () => {
      stubChromium()
    })

    const result = await whenStep('最小のデッキで slide_convert を呼ぶ', async () => withOutputCheck(slideConvertDefinition()).handler(
      { project_dir: path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev') },
      CALL,
    ))

    thenStepSync('エラーの結果が chromium-not-installed の種類で、文に runtime_setup ツールの呼び出しが案内されている', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('chromium-not-installed')
      expect(sentenceOf(result)).toContain('call the `runtime_setup` tool')
    })
  })

  it('Chromium を取得していない場合は、drawio_create は PNG を生成せず、表示用の HTML だけを書き出す', async (context) => {
    await verifies(context, 'PV-DRAWIO-CREATE-07')
    await explains('Chromium を取得していない状態で、PNG を生成する設定の `drawio_create` を呼び出した場合のテストです。エラーにならず、HTML を書き出し、`png` が `null` で `pngFailed` が `true` になり、警告と復旧手段を返すことを確認します。')
    // drawio_export / slide_convert と違い、chromium 無しでも表示用 HTML の生成は成立する。
    // CLI は PNG 失敗を警告に落として exit 3 を返すので、MCP もそこへ揃える。
    const outPath = givenStepSync('Chromium の無い状態と HTML の出力先を用意してある', () => {
      stubChromium()
      return path.join(createWorkDirectory(), 'out.drawio.html')
    })

    const degraded = await whenStep('png を指定して drawio_create を呼ぶ', async () => drawioCreateTool.handler(
      { input_path: MINIMAL_DRAWIO, out_path: outPath, png: true },
      CALL,
    ))

    thenStepSync('エラーが無く、HTML の出力先が返る', () => {
      expect(degraded.isError).toBeUndefined()
      expect(structuredOf(degraded)['file']).toBe(outPath)
    })
    thenStepSync('png が null で pngFailed が立ち、warnings に PNG の書き出しの失敗が入る', () => {
      // eslint-disable-next-line unicorn/no-null -- PNG 失敗時に png: null を返すことが CLI との契約
      expect(dataOf(degraded)).toMatchObject({ png: null, pngFailed: true })
      expect(dataOf(degraded)['warnings']).toEqual([expect.stringContaining('PNG export failed')])
    })
    thenStepSync('文に runtime_setup ツールの呼び出しが案内されている', () => {
      // 復旧手段は文に載せる (ツールの項目は CLI の PNG 失敗時と同形に保つ)。
      expect(sentenceOf(degraded)).toContain('call the `runtime_setup` tool')
    })
  })

  it('Chromium を取得していなくても、out_path を省略した drawio_create は URL を返す', async () => {
    await explains('Chromium を取得していない状態で、`out_path` を省略して `drawio_create` を呼び出した場合のテストです。エラーにならず、`drawio.url.done` のイベントが返ることを確認します。')
    givenStepSync('Chromium の無い状態を用意してある', () => {
      stubChromium()
    })

    const result = await whenStep('out_path を省略して drawio_create を呼ぶ', async () => drawioCreateTool.handler({ input_path: MINIMAL_DRAWIO }, CALL))

    thenStepSync('エラーが無く、URL のイベントが返る', () => {
      expect(result.isError).toBeUndefined()
      expect(dataOf(result)['event']).toBe('drawio.url.done')
    })
  })

  it('Chromium を取得していなくても、png を false にした drawio_create は表示用の HTML を書き出す', async (context) => {
    await verifies(context, 'PV-DRAWIO-CREATE-04')
    await explains('Chromium を取得していない状態で、`png` を `false` にして `drawio_create` を呼び出した場合のテストです。エラーにならず、指定した出力先に HTML が書き出されることを確認します。')
    const outPath = givenStepSync('Chromium の無い状態と HTML の出力先を用意してある', () => {
      stubChromium()
      return path.join(createWorkDirectory(), 'out.drawio.html')
    })

    const result = await whenStep('png を false にして drawio_create を呼ぶ', async () => drawioCreateTool.handler(
      { input_path: MINIMAL_DRAWIO, out_path: outPath, png: false },
      CALL,
    ))

    thenStepSync('エラーが無く、HTML の出力先が返る', () => {
      expect(result.isError).toBeUndefined()
      expect(structuredOf(result)['file']).toBe(outPath)
    })
  })
})
