/**
@module-tag component-integration
*/
// PATH を stub するため it.concurrent は使わない。ensureAwscli の memo は毎ケース捨てる。

/* eslint-disable security/detect-non-literal-fs-filename -- 扱うのは mkdtemp の戻り値だけ */

import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { beforeEach, describe, expect, it } from 'vitest'

import { compareStrings } from '../../../../tests/_helpers/compare-strings.js'
import { useFakeAws } from '../../../../tests/_helpers/fake-aws.js'
import { OUTPUT_LIMIT_BYTES, resetAwscliProbe } from '../../../infra/awscli.js'
import { allTools } from '../index.js'
import { useLoginRegistry } from '../../../../tests/_helpers/login-registry.js'
import { ABORTED_CONTEXT, dataOf, expectDeclared, sentenceOf, toolOf } from '../../../../tests/_helpers/sso-tools.js'
import { outputSchemaIssues } from '../../tests/_client.js'
import { useTemporaryDirectories } from '../../../../tests/_helpers/temporary-directory.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PT-MCP-AWS_SSO_LOGIN')

const fakeAws = useFakeAws()
const newRegistry = useLoginRegistry()
const makeFixtureDirectory = useTemporaryDirectories()

beforeEach(() => {
  resetAwscliProbe()
})

describe('aws_sso_login', () => {
  it('キャンセル済みの呼び出しでも、ログインの awscli のプロセスを終了しない', async () => {
    await explains('`aws_sso_login` のハンドラのテストです。中断済みの呼び出しの文脈で `aws_sso_login` を実行した場合は、状態が `pending` で認証コードと URL を含む結果になり、出力スキーマに適合することを確認します。')
    // 開始だけして後で確認するのが 2 段構成の趣旨。abort で子を畳むと、クライアントが
    // 応答を待たずに切った時点で認証フローごと消える。
    const { registry, tools } = givenStepSync('awscli のテストダブルとログインの登録簿がある', () => {
      fakeAws.install({ exitWhenFile: true })
      const registry = newRegistry()
      return { registry, tools: allTools({ loginRegistry: registry }) }
    })

    const result = await whenStep('キャンセル済みの文脈で aws_sso_login を呼び出す', async () => {
      return toolOf(tools, 'aws_sso_login').handler({}, ABORTED_CONTEXT)
    })

    thenStepSync('状態が pending で、認証コードと URL を含む結果になり、登録簿も pending になる', () => {
      expect(result.isError).toBeUndefined()
      expect(dataOf(result)).toMatchObject({
        state: 'pending',
        userCode: 'ABCD-EFGH',
        verificationUrlComplete: 'https://example.awsapps.com/start/#/device?user_code=ABCD-EFGH',
      })
      expect(registry.get()?.state).toBe('pending')
    })
    await thenStep('結果が出力スキーマに適合する', async () => {
      await expectDeclared(toolOf(tools, 'aws_sso_login'), result)
      expect(Object.keys(dataOf(result)).toSorted(compareStrings)).toEqual(['profile', 'state', 'userCode', 'verificationUrl', 'verificationUrlComplete'])
    })
  })

  it('成功の必須項目を欠いた結果は、outputSchema の検証で拒否する', async () => {
    await explains('`aws_sso_login` のハンドラのテストです。`aws_sso_login` の出力スキーマで、必須の項目を欠く結果は問題として検出されることを確認します。')
    const tools = givenStepSync('SSO のツールを組み立ててある', () => allTools({ loginRegistry: newRegistry() }))
    const login = toolOf(tools, 'aws_sso_login')

    const issues = await whenStep('必須の項目を欠く結果を出力スキーマで検証する', async () => ({
      loginComplete: await outputSchemaIssues(login, { state: 'pending', profile: '' }),
      loginWithoutProfile: await outputSchemaIssues(login, { state: 'pending' }),
      loginWithoutState: await outputSchemaIssues(login, { profile: 'dev' }),
    }))

    thenStepSync('必須の項目を欠く結果は問題として検出される', () => {
      expect(issues.loginComplete).toEqual([])
      expect(issues.loginWithoutProfile).not.toEqual([])
      expect(issues.loginWithoutState).not.toEqual([])
    })
  })

  it('案内の確定を待つ上限より先にログインの制限時間に達したときは、timed-out を返す', async () => {
    await explains('`aws_sso_login` のハンドラのテストです。ログインの制限時間を案内の待ち時間より短くした場合は、`timeout` の失敗になり、メッセージに `Call aws_sso_login again` を含むことを確認します。')
    // timeoutMs を promptTimeoutMs より短くし、loginTimer が先に締め切る形を作る（既定値では到達しない分岐）。
    // fixture 名は存在しないものにして、URL とコードが確定しない状態にする。
    const tools = givenStepSync('案内が確定しない awscli のテストダブルと制限時間の短い登録簿がある', () => {
      fakeAws.install({ fixture: 'sso-login.silent', hang: true })
      return allTools({ loginRegistry: newRegistry({ timeoutMs: 200, promptTimeoutMs: 5000 }) })
    })

    const result = await whenStep('aws_sso_login を呼び出す', async () => {
      return toolOf(tools, 'aws_sso_login').handler({}, ABORTED_CONTEXT)
    })

    await thenStep('timeout の失敗になり、メッセージに Call aws_sso_login again を含み、出力スキーマに適合する', async () => {
      expect(result.structuredContent).toMatchObject({
        kind: 'timeout',
      })
      expect(result.isError).toBe(true)
      expect(sentenceOf(result)).toContain('Call aws_sso_login again')
      await expectDeclared(toolOf(tools, 'aws_sso_login'), result)
    })
  })

  it('ログインの開始に失敗して出力が上限を超えたときは、切り詰めたことを detail に残す', async () => {
    await explains('`aws_sso_login` のハンドラのテストです。上限を超える標準エラー出力を出して失敗した場合に、`log` が上限のバイト数以内で、メッセージに `exceeded the limit` が含まれ、出力スキーマに適合することを確認します。')
    const tools = givenStepSync('上限を超える標準エラー出力を出して失敗する awscli のテストダブルがある', () => {
      const fixtureDirectory = makeFixtureDirectory('pecot-tools-sso-fail-limit-')
      writeFileSync(
        path.join(fixtureDirectory, 'sso-login.stderr'),
        'x'.repeat(OUTPUT_LIMIT_BYTES + 1024),
      )
      writeFileSync(path.join(fixtureDirectory, 'sso-login.exit'), '253\n')
      fakeAws.install({ fixtureDir: fixtureDirectory })
      return allTools({ loginRegistry: newRegistry() })
    })

    const result = await whenStep('aws_sso_login を呼び出す', async () => {
      return toolOf(tools, 'aws_sso_login').handler({}, ABORTED_CONTEXT)
    })

    await thenStep('log が上限のバイト数以内で、メッセージに exceeded the limit を含み、出力スキーマに適合する', async () => {
      expect(result.isError).toBe(true)
      const log = dataOf(result)['log']
      expect(typeof log).toBe('string')
      expect(Buffer.byteLength(String(log), 'utf8')).toBeLessThanOrEqual(OUTPUT_LIMIT_BYTES)
      expect(sentenceOf(result)).toContain('exceeded the limit')
      await expectDeclared(toolOf(tools, 'aws_sso_login'), result)
    })
  })
})
