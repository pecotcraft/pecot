/**
@module-tag component-integration
*/
// ブラウザの準備の処理 (src/mcp/tools/_shared.ts の ensureChromium) のコンポーネント統合テスト。起動とダウンロードはテストダブルに差し替える。
// ツールへの接続は slide-convert.test.ts が見る。

import { describe, expect, it, vi } from 'vitest'

import { SoftwareUnavailableError } from '../../../domain/_shared/software-unavailable.js'
import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { ensureChromium, type ChromiumDependencies } from '../_shared.js'
import { BROWSERS_ROOT, EXECUTABLE_MISSING, fakeDependencies } from './_chromium.js'
import { spawnResult } from './_spawn-result.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

const LIBRARY_MISSING = 'chrome-headless-shell: error while loading shared libraries: libatk-1.0.so.0: cannot open shared object file'

async function unavailableOf(dependencies: Readonly<ChromiumDependencies>): Promise<SoftwareUnavailableError> {
  const error = await rejectionOf(ensureChromium('drawio_export', dependencies))
  if (!(error instanceof SoftwareUnavailableError)) throw new Error('SoftwareUnavailableError になっていません', { cause: error })
  return error
}

describe('ensureChromium', () => {
  it('ブラウザを起動できる場合は、ダウンロードしない', async () => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。ブラウザを起動できる場合に、ダウンロードも進捗の通知も行わないことを確認します。')
    const { deps, installSignals } = givenStepSync('ブラウザを起動できる', () => fakeDependencies())
    const reportProgress = vi.fn()

    await whenStep('ブラウザを準備する', async () => {
      await ensureChromium('drawio_export', deps, { reportProgress })
    })

    thenStepSync('ダウンロードと通知が無い', () => {
      expect(installSignals).toEqual([])
      expect(reportProgress).not.toHaveBeenCalled()
    })
  })

  it('ブラウザが無い場合は、進捗を通知してダウンロードし、処理を続ける', async () => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。起動できるブラウザが無い場合に、Chromium のダウンロードを 1 回実行し、呼び出し元の `signal` を渡し、進捗を通知することを確認します。')
    const { deps, installSignals } = givenStepSync('起動できるブラウザが無い', () => fakeDependencies({ failure: EXECUTABLE_MISSING }))
    const reportProgress = vi.fn()
    const { signal } = new AbortController()

    await whenStep('ブラウザを準備する', async () => {
      await ensureChromium('drawio_export', deps, { signal, reportProgress })
    })

    thenStepSync('ダウンロードを 1 回実行し、通知を 2 回送る', () => {
      expect(installSignals).toEqual([signal])
      expect(reportProgress.mock.calls).toEqual([['downloading Chromium'], ['running']])
    })
  })

  it.each<{ name: string, result: Partial<SpawnResult>, expected: readonly string[] }>([
    { name: '終了コード 1', result: { exitCode: 1, stdout: 'Downloading', stderr: 'download failed' }, expected: ['exited with 1', 'HTTPS_PROXY', 'PLAYWRIGHT_DOWNLOAD_HOST', 'Google Chrome or Microsoft Edge'] },
    { name: 'TLS の証明書の検証の失敗', result: { exitCode: 1, stderr: 'Error: unable to get local issuer certificate' }, expected: ['TLS certificate verification failed', 'NODE_EXTRA_CA_CERTS'] },
    { name: '時間切れ', result: { exitCode: 1, timedOut: true }, expected: ['timed out'] },
    // eslint-disable-next-line unicorn/no-null -- シグナル終了は exitCode が null
    { name: 'シグナルでの終了', result: { exitCode: null, signal: 'SIGTERM' }, expected: ['was interrupted by SIGTERM'] },
    // eslint-disable-next-line unicorn/no-null -- 起動の失敗は exitCode が null
    { name: 'コマンドの起動の失敗', result: { exitCode: null, stderr: 'ENOENT' }, expected: ['could not start', 'ENOENT'] },
  ])('ダウンロードが失敗した場合は、理由と対処の方法を返す: $name', async ({ result, expected }) => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。ダウンロードが失敗した場合に、`chromium-install-failed` のエラーになり、失敗の種類ごとの理由と対処の方法がメッセージに含まれることを確認します。')
    const { deps } = givenStepSync('ダウンロードが失敗する', () => fakeDependencies({ failure: EXECUTABLE_MISSING, installResult: spawnResult(result) }))

    const error = await whenStep('ブラウザを準備する', async () => await unavailableOf(deps))

    thenStepSync('失敗の種類、ダウンロード先、コマンドの出力、理由を持つ', () => {
      expect(error).toMatchObject({ kind: 'chromium-install-failed', event: 'chromium.unavailable', expectedAt: BROWSERS_ROOT, output: result })
      for (const text of expected) expect(error.message).toContain(text)
      expect(error.message).not.toContain('exit null')
    })
  })

  it('ダウンロードのコマンドが成功しても Chromium が無い場合は、失敗にする', async () => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。ダウンロードのコマンドが終了コード 0 で終わっても Chromium が無い場合に、`chromium-install-failed` のエラーになり、確認する場所を案内することを確認します。')
    const { deps } = givenStepSync('コマンドが成功しても Chromium が配置されない', () => fakeDependencies({ failure: EXECUTABLE_MISSING, afterInstall: EXECUTABLE_MISSING }))

    const error = await whenStep('ブラウザを準備する', async () => await unavailableOf(deps))

    thenStepSync('失敗の種類と案内を持つ', () => {
      expect(error.kind).toBe('chromium-install-failed')
      expect(error.message).toContain(BROWSERS_ROOT)
    })
  })

  it('ダウンロード先を特定できない場合も、undefined と書かない', async () => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。ダウンロード先を特定できない場合に、期待する場所が既定のディレクトリという文になり、`undefined` が含まれないことを確認します。')
    const { deps } = givenStepSync('ダウンロードが失敗する', () => fakeDependencies({ failure: EXECUTABLE_MISSING, installResult: spawnResult({ exitCode: 1 }) }))

    // eslint-disable-next-line unicorn/no-useless-undefined -- browsersRoot は場所を特定できないとき undefined を返す契約
    const error = await whenStep('ダウンロード先を特定できない状態で準備する', async () => await unavailableOf({ ...deps, browsersRoot: () => undefined }))

    thenStepSync('既定のディレクトリという文になる', () => {
      expect(error.expectedAt).toBe('the default Playwright browsers directory')
      expect(error.message).not.toContain('undefined')
    })
  })

  it('ダウンロードの後に OS のライブラリの不足で起動できない場合は、インストールのコマンドを案内する', async () => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。OS のライブラリの不足で起動できない場合の、エラーの種類と案内を確認します。案内には、不足するライブラリと `sudo` のコマンドが含まれます。')
    const { deps } = givenStepSync('ダウンロードの後の起動が libatk の不足で失敗する', () => fakeDependencies({ failure: EXECUTABLE_MISSING, afterInstall: LIBRARY_MISSING }))

    const error = await whenStep('ブラウザを準備する', async () => await unavailableOf(deps))

    thenStepSync('ライブラリの名前とコマンドが入る', () => {
      expect(error.kind).toBe('chromium-host-deps-missing')
      expect(error.message).toContain('libatk-1.0.so.0')
      expect(error.message).toContain('sudo apt-get install -y --no-install-recommends libatk1.0-0t64')
    })
  })

  it('ほかの理由で起動できない場合は、エラーにせず、ダウンロードもしない', async () => {
    await explains('ブラウザの準備の処理 `ensureChromium` のテストです。ブラウザはあるが別の理由で起動できない場合に、エラーにせず、描画の処理に進むことを確認します。')
    const { deps, installSignals } = givenStepSync('起動が別の理由で失敗する', () => fakeDependencies({ failure: 'browserType.launch: Target page, context or browser has been closed' }))

    await whenStep('ブラウザを準備する', async () => {
      await ensureChromium('drawio_export', deps)
    })

    thenStepSync('ダウンロードしない', () => {
      expect(installSignals).toEqual([])
    })
  })
})
