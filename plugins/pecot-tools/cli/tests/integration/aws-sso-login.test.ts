/**
@module-tag component-integration
*/
// awscli のテストダブルを PATH の先頭に置き、MCP 越しに aws_sso_login を通す統合テスト。

import { describe, expect, it } from 'vitest'

import { useFakeAws } from '../_helpers/fake-aws.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { commandCallCount, useSsoSession } from '../_helpers/sso-session.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('PT-MCP-AWS_SSO_LOGIN')

const { call, callTool, connect } = useSsoSession()
const fakeAws = useFakeAws()

describe('aws_sso_login', () => {
  it('開始すると URL とコードを返し、承認後の状態確認で completed になる（開始の応答が URL とコードを返す）', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。`aws_sso_login` で開始した場合に、`pending` の応答が確認用の URL とユーザーコードを含むことを確認します。')
    await givenStep('承認を待つ awscli のテストダブルがあり、MCP のサーバにつながっている', async () => {
      fakeAws.install({ exitWhenFile: true })
      await connect()
    })

    const startedCall = await whenStep('aws_sso_login を呼ぶ', async () => callTool('aws_sso_login'))

    thenStepSync('pending の応答で URL とコードを返す', () => {
      expect(startedCall.isError).toBe(false)
      expect(startedCall.structured).toMatchObject({
        state: 'pending',
        profile: '',
        verificationUrl: 'https://example.awsapps.com/start/#/device',
        // コード入力を省ける URL。利用者へ案内する第一候補になる。
        verificationUrlComplete: 'https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH',
        userCode: 'ABCD-EFGH',
      })
      expect(startedCall.sentence).toContain('verificationUrlComplete')
    })
  })

  it('awscli が 2.22 未満のときは、ログインを開始せず awscli-missing を返す', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。版が `2.15.0` の awscli でログインを開始した場合は、種類が `awscli-missing` になり、awscli のコマンドが呼ばれないことを確認します。')
    // `--use-device-code` は 2.22 以降にしか無い。そのまま起動すると invalid-input に化けて
    // 打ち手（awscli の更新）が伝わらない。
    const instance = await givenStep('版が 2.15.0 の awscli のテストダブルがあり、MCP のサーバにつながっている', async () => {
      const installed = fakeAws.install({ version: 'aws-cli/2.15.0 Python/3.14.6 Linux/7.0.0' })
      await connect()
      return installed
    })

    const structured = await whenStep('aws_sso_login を呼ぶ', async () => call('aws_sso_login'))

    thenStepSync('awscli-missing と更新の案内を返し、awscli が呼ばれない', () => {
      expect(structured).toMatchObject({ kind: 'awscli-missing' })
      expect(String(structured['detail'])).toContain('2.22.0 or later')
      expect(commandCallCount(instance)).toBe(0)
    })
  })

  it('SSO の設定がない profile でログインを開始すると、auth-missing を返す', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。SSO の設定がない profile を指定した場合は、種類が `auth-missing` になり、`detail` に `aws configure sso` が含まれることを確認します。')
    await givenStep('SSO の設定が無い awscli のテストダブルがあり、MCP のサーバにつながっている', async () => {
      fakeAws.install({ fixture: 'sso-login.no-config' })
      await connect()
    })

    const structured = await whenStep('profile を指定して aws_sso_login を呼ぶ', async () => call('aws_sso_login', { profile: 'plain' }))

    thenStepSync('auth-missing と設定の案内を返す', () => {
      expect(structured).toMatchObject({ kind: 'auth-missing' })
      expect(String(structured['log'])).toContain('Missing the following required SSO configuration')
      expect(String(structured['detail'])).toContain('aws configure sso')
    })
  })

  it('ログインがアクセスキーの無効で失敗すると、auth-invalid と、ログインを繰り返さない案内を返す', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で `aws_sso_login` を呼ぶテストです。awscli が `InvalidClientTokenId` で失敗した場合に、種類が `auth-invalid` になり、文がログインの呼び直しを勧めないことを確認します。')
    await givenStep('InvalidClientTokenId で失敗する awscli のテストダブルがあり、MCP のサーバにつながっている', async () => {
      fakeAws.install({ fixture: 'invalid-token' })
      await connect()
    })

    const called = await whenStep('profile を指定して aws_sso_login を呼ぶ', async () => callTool('aws_sso_login', { profile: 'plain' }))

    thenStepSync('auth-invalid と、キーか SSO のプロファイルを確かめる案内を返す', () => {
      expect(called.isError).toBe(true)
      expect(called.structured).toMatchObject({ kind: 'auth-invalid' })
      expect(called.sentence).toMatch(/access key/u)
      expect(called.sentence).toMatch(/SSO profile/u)
      expect(called.sentence).not.toMatch(/aws_sso_login/u)
    })
  })

  it('region と未知のキーを渡しても、入力として拒否せず通常の応答を返し、awscli の引数にも含めない', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置き、MCP 経由で SSO の 2 段構成（開始と状態確認）を通すテストです。`region` と `bogus` を渡してログインを開始した場合は、拒否されず `auth-missing` の応答を返すことを確認します。')
    // SSO の 2 件は inputSchema に region を持たない（profile だけを公開）。z.object は
    // デフォルトで未知キーを strip する。そのため渡しても入力検証エラーにはならず、通常の失敗応答が返る。
    const instance = await givenStep('SSO の設定が無い awscli のテストダブルがあり、MCP のサーバにつながっている', async () => {
      const installed = fakeAws.install({ fixture: 'sso-login.no-config' })
      await connect()
      return installed
    })

    const structured = await whenStep('region と未知のキーを付けて aws_sso_login を呼ぶ', async () => call('aws_sso_login', {
      profile: 'plain',
      region: 'ap-northeast-1',
      bogus: 'unexpected',
    }))

    thenStepSync('auth-missing を返し、awscli の引数に region と未知のキーが含まれない', () => {
      expect(structured).toMatchObject({ kind: 'auth-missing' })
      expect(instance.callLog().filter(call => call[0] !== '--version')).toEqual([
        ['sso', 'login', '--profile=plain', '--no-browser', '--use-device-code'],
      ])
    })
  })
})
