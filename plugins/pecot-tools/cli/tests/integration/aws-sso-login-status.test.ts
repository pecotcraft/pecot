/**
@module-tag component-integration
*/
// awscli のテストダブルを PATH の先頭に置き、MCP 越しに aws_sso_login_status を通す統合テスト。

import { describe, expect, it, vi } from 'vitest'

import { useFakeAws } from '../_helpers/fake-aws.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCallCount, useSsoSession } from '../_helpers/sso-session.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_SSO_LOGIN_STATUS')

/**
状態遷移を待つ上限。
*/
const TRANSITION_TIMEOUT_MS = 5000

const { call, callTool, connect } = useSsoSession()
const fakeAws = useFakeAws()

describe('aws_sso_login_status', () => {
  it('開始すると URL とコードを返し、承認後の状態確認で completed になる（承認前の状態確認が pending を返す）', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。ログインを開始して承認が済む前に `aws_sso_login_status` を呼び出した場合は、`pending` で承認前であることを示し、awscli を起動しないことを確認します。')
    const instance = await givenStep('ログインを開始済みで、承認を待つ awscli のテストダブルがある', async () => {
      const installed = fakeAws.install({ exitWhenFile: true })
      await connect()
      await call('aws_sso_login')
      return installed
    })

    const pending = await whenStep('aws_sso_login_status を呼ぶ', async () => callTool('aws_sso_login_status'))

    thenStepSync('pending で承認前であることを示し、awscli を起動しない', () => {
      expect(pending.structured).toMatchObject({ state: 'pending' })
      expect(pending.sentence).toContain('Not approved yet')
      // 状態確認は awscli を起こさない。
      expect(commandCallCount(instance)).toBe(1)
    })
  })

  it('開始すると URL とコードを返し、承認後の状態確認で completed になる（承認後の状態確認が completed を返す）', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。ログインを開始して承認が済んだ後に `aws_sso_login_status` を呼び出した場合は、`completed` の応答を返し、awscli を起動しないことを確認します。')
    const instance = await givenStep('ログインを開始して承認が済み、状態が completed に切り替わっている', async () => {
      const installed = fakeAws.install({ exitWhenFile: true })
      await connect()
      await call('aws_sso_login')
      installed.release()
      await vi.waitFor(async () => {
        expect(await call('aws_sso_login_status')).toMatchObject({ state: 'completed' })
      }, { timeout: TRANSITION_TIMEOUT_MS })
      return installed
    })

    const completed = await whenStep('aws_sso_login_status を呼ぶ', async () => callTool('aws_sso_login_status'))

    thenStepSync('completed の応答を返し、awscli を起動しない', () => {
      expect(completed.isError).toBe(false)
      expect(String(completed.structured['output'])).toContain('Successfully logged into Start URL')
      expect(commandCallCount(instance)).toBe(1)
    })
  })

  it('時間切れになったログインの状態確認は、timeout と再開始の案内を返す', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。制限時間を 1 秒にして開始し、`pending` のまま時間切れになった場合は、状態確認が `timed-out` と種類 `timeout` を返すことを確認します。')
    await givenStep('制限時間 1 秒でログインを開始し、状態が timed-out に切り替わっている', async () => {
      fakeAws.install({ exitWhenFile: true })
      await connect({ timeoutMs: 1000 })
      const started = await call('aws_sso_login')
      expect(started).toMatchObject({ state: 'pending' })
      await vi.waitFor(async () => {
        expect(await call('aws_sso_login_status')).toMatchObject({ state: 'timed-out' })
      }, { timeout: TRANSITION_TIMEOUT_MS })
    })

    const structured = await whenStep('aws_sso_login_status を呼ぶ', async () => call('aws_sso_login_status'))

    thenStepSync('timeout と再開始の案内を返す', () => {
      expect(structured).toMatchObject({ kind: 'timeout' })
      expect(String(structured['detail'])).toContain('Call aws_sso_login again')
    })
  })
})
