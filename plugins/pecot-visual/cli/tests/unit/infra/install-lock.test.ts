/**
@module-tag component-integration
*/
// infra/_shared/install-lock.ts のコンポーネント統合テスト。一時ディレクトリに実物のロックを作る。

import { setTimeout as delay } from 'node:timers/promises'

import { describe, expect, it } from 'vitest'

import { withInstallLock } from '../../../src/infra/_shared/install-lock.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../_helpers/step.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

const temporaryRoot = useTemporaryDirectory('pecotv-install-lock-')
const RETRY_MS = 10

describe('withInstallLock', () => {
  it('同じディレクトリの処理を、重ねずに 1 つずつ実行する', async () => {
    await explains('インストールのロック `withInstallLock` のテストです。同じディレクトリに 2 つの処理を同時に始めた場合に、片方が終わってから、もう片方が始まることを確認します。')
    const { events, work } = givenStepSync('開始と終了を記録する処理がある', () => {
      const events: string[] = []
      const work = async (): Promise<void> => {
        events.push('start')
        await delay(50)
        events.push('end')
      }
      return { events, work }
    })

    await whenStep('2 つの処理を同時に始める', async () => {
      await Promise.all([
        withInstallLock(temporaryRoot(), work, undefined, RETRY_MS),
        withInstallLock(temporaryRoot(), work, undefined, RETRY_MS),
      ])
    })

    thenStepSync('開始と終了が交互に並ぶ', () => {
      expect(events).toEqual(['start', 'end', 'start', 'end'])
    })
  })

  it('処理が失敗しても、ロックを解放する', async () => {
    await explains('インストールのロック `withInstallLock` のテストです。処理が例外を投げた場合に、その例外が伝わり、次の処理がロックを取得できることを確認します。')
    const failure = givenStepSync('失敗する処理がある', () => new Error('install failed'))

    const [rejected, next] = await whenStep('失敗する処理の後に、成功する処理を実行する', async () => [
      await rejectionOf(withInstallLock(temporaryRoot(), () => Promise.reject(failure))),
      await withInstallLock(temporaryRoot(), () => Promise.resolve('done')),
    ])

    thenStepSync('失敗が伝わり、次の処理が成功する', () => {
      expect(rejected).toBe(failure)
      expect(next).toBe('done')
    })
  })

  it('ロックを待つ間に取り消された場合は、処理を実行しない', async () => {
    await explains('インストールのロック `withInstallLock` のテストです。ほかの処理がロックを保持している間に `signal` が中断された場合は、`AbortError` になり、処理を実行しないことを確認します。')
    const { held, release } = givenStepSync('ロックを保持し続ける処理がある', () => {
      const gate = Promise.withResolvers<undefined>()
      const started = Promise.withResolvers<undefined>()
      const running = withInstallLock(temporaryRoot(), async () => {
        started.resolve(undefined)
        await gate.promise
      })
      return {
        held: started.promise,
        release: async () => {
          gate.resolve(undefined)
          await running
        },
      }
    })
    let hasRun = false

    const rejected = await whenStep('待つ間に中断する signal を渡して呼ぶ', async () => {
      await held
      const waiting = await rejectionOf(withInstallLock(temporaryRoot(), () => {
        hasRun = true
        return Promise.resolve()
      }, AbortSignal.timeout(50), RETRY_MS))
      await release()
      return waiting
    })

    thenStepSync('中断のエラーになり、処理を実行していない', () => {
      expect(rejected).toMatchObject({ name: 'AbortError' })
      expect(hasRun).toBe(false)
    })
  })
})
