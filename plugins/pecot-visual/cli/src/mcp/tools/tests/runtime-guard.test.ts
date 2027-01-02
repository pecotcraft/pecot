/**
@module-tag component-integration
*/
// 実行時依存の準備の処理 (ensureRuntimeDependencies) のコンポーネント統合テスト。npm install はテストダブルに差し替える。
// ツールへの接続は、各ツールのテストが見る。

import { describe, expect, it, vi } from 'vitest'

import { SoftwareUnavailableError } from '../../../domain/_shared/software-unavailable.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import { ensureRuntimeDependencies } from '../_shared.js'
import { fakeRuntime, NPM_FAILURE, RUNTIME_ROOT } from './_runtime.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

describe('ensureRuntimeDependencies', () => {
  it('インストール済みの場合は、何もしない', async () => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。実行時依存がインストール済みの場合に、`npm install` を実行しないことを確認します。')
    const { deps, install } = givenStepSync('インストール済みの実行時依存がある', () => fakeRuntime({ installed: true }))

    await whenStep('実行時依存を準備する', async () => {
      await ensureRuntimeDependencies('slide_convert', deps)
    })

    thenStepSync('インストールしない', () => {
      expect(install).not.toHaveBeenCalled()
    })
  })

  it('インストールされていない場合は、進捗を通知してインストールする', async () => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。実行時依存がインストールされていない場合に、呼び出し元の `signal` を渡して `npm install` を実行し、進捗を通知することを確認します。')
    const { deps, install } = givenStepSync('実行時依存がインストールされていない', () => fakeRuntime())
    const reportProgress = vi.fn<(message: string) => void>()
    const { signal } = new AbortController()

    await whenStep('実行時依存を準備する', async () => {
      await ensureRuntimeDependencies('slide_convert', deps, { signal, reportProgress })
    })

    thenStepSync('1 回インストールし、開始と再開を通知する', () => {
      expect(install.mock.calls).toEqual([[signal]])
      expect(reportProgress.mock.calls.map(([message]) => message)).toEqual([
        expect.stringContaining('installing runtime dependencies'),
        'running',
      ])
    })
  })

  it.each([
    { name: 'npm install が失敗する', options: { result: NPM_FAILURE }, expected: 'HTTPS_PROXY' },
    { name: '成功してもパッケージを解決できない', options: { isResolvable: false }, expected: 'delete that directory' },
  ])('準備できない場合は、理由と対処の方法を返す: $name', async ({ options, expected }) => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。インストールできない場合に、`runtime-install-failed` のエラーになり、対処の方法がメッセージに含まれることを確認します。')
    const { deps } = givenStepSync('インストールしても実行時依存を使えない', () => fakeRuntime(options))

    const error = await whenStep('実行時依存を準備する', async () => await rejectionOf(ensureRuntimeDependencies('slide_convert', deps)))

    thenStepSync('失敗の種類、インストール先、対処の方法を持つ', () => {
      expect(error).toBeInstanceOf(SoftwareUnavailableError)
      expect(error).toMatchObject({ kind: 'runtime-install-failed', event: 'runtime-dependencies.unavailable', expectedAt: RUNTIME_ROOT })
      expect(String(error)).toContain(expected)
    })
  })

  it('インストール先を特定できない場合は、データディレクトリの中の場所として示す', async () => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。インストール先を特定できない場合に、期待する場所が `<data-dir>/mcp-dist` になることを確認します。')
    const { deps } = givenStepSync('インストールが失敗する', () => fakeRuntime({ result: NPM_FAILURE }))

    // eslint-disable-next-line unicorn/no-useless-undefined -- root は場所を特定できないとき undefined を返す契約
    const error = await whenStep('インストール先を特定できない状態で準備する', async () => await rejectionOf(ensureRuntimeDependencies('slide_convert', { ...deps, root: () => undefined })))

    thenStepSync('期待する場所を文で示す', () => {
      expect(error).toMatchObject({ expectedAt: '<data-dir>/mcp-dist' })
    })
  })
})
