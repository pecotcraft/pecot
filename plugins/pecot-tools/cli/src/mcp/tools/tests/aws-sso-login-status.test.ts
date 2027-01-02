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
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PT-MCP-AWS_SSO_LOGIN_STATUS')

const fakeAws = useFakeAws()
const newRegistry = useLoginRegistry()
const makeFixtureDirectory = useTemporaryDirectories()

beforeEach(() => {
  resetAwscliProbe()
})

describe('aws_sso_login_status', () => {
  it('状態が pending のときの状態確認は、state、URL、コードだけを返す', async () => {
    await explains('`aws_sso_login_status` のハンドラのテストです。ログインの開始後に `aws_sso_login_status` を実行した場合は、結果が `state` や `userCode` など 4 つのキーだけを持つことを確認します。')
    const tools = givenStepSync('awscli のテストダブルとログインの登録簿がある', () => {
      fakeAws.install({ exitWhenFile: true })
      return allTools({ loginRegistry: newRegistry() })
    })

    await givenStep('aws_sso_login でログインを開始してある', async () => {
      await toolOf(tools, 'aws_sso_login').handler({}, ABORTED_CONTEXT)
    })
    const result = await whenStep('aws_sso_login_status で状態を確認する', async () => {
      return toolOf(tools, 'aws_sso_login_status').handler({}, ABORTED_CONTEXT)
    })

    await thenStep('結果が state・userCode・verificationUrl・verificationUrlComplete の 4 つのキーだけを持ち、出力スキーマに適合する', async () => {
      expect(result.isError).toBeUndefined()
      await expectDeclared(toolOf(tools, 'aws_sso_login_status'), result)
      expect(Object.keys(dataOf(result)).toSorted(compareStrings)).toEqual(['state', 'userCode', 'verificationUrl', 'verificationUrlComplete'])
    })
  })

  it('成功の必須項目を欠いた結果は、outputSchema の検証で拒否する', async () => {
    await explains('`aws_sso_login_status` のハンドラのテストです。`aws_sso_login_status` の出力スキーマで、必須の項目を欠く結果は問題として検出され、失敗の結果は適合することを確認します。')
    const tools = givenStepSync('SSO のツールを組み立ててある', () => allTools({ loginRegistry: newRegistry() }))
    const status = toolOf(tools, 'aws_sso_login_status')

    const issues = await whenStep('必須の項目を欠く結果と、失敗の結果を出力スキーマで検証する', async () => ({
      statusComplete: await outputSchemaIssues(status, { state: 'completed' }),
      statusWithoutState: await outputSchemaIssues(status, { userCode: 'ABCD-EFGH' }),
      statusFailure: await outputSchemaIssues(status, { kind: 'invalid-input', detail: 'd' }),
    }))

    thenStepSync('必須の項目を欠く結果は問題として検出され、失敗の結果は適合する', () => {
      expect(issues.statusComplete).toEqual([])
      expect(issues.statusWithoutState).not.toEqual([])
      expect(issues.statusFailure).toEqual([])
    })
  })

  it('ログインを開始していないときの状態確認の失敗も、宣言した型に適合する', async () => {
    await explains('`aws_sso_login_status` のハンドラのテストです。ログインを開始する前に `aws_sso_login_status` を実行した場合に、`isError` が真で、結果が出力スキーマに適合することを確認します。')
    const tools = givenStepSync('ログインを開始していない SSO のツールがある', () => allTools({ loginRegistry: newRegistry() }))

    const result = await whenStep('aws_sso_login_status を呼び出す', async () => {
      return toolOf(tools, 'aws_sso_login_status').handler({}, ABORTED_CONTEXT)
    })

    await thenStep('結果が失敗で、出力スキーマに適合する', async () => {
      expect(result.isError).toBe(true)
      await expectDeclared(toolOf(tools, 'aws_sso_login_status'), result)
    })
  })

  it('状態確認の output は、上限で切り詰め、切り詰めたことをメッセージに残す', async () => {
    await explains('`aws_sso_login_status` のハンドラのテストです。上限を超える出力を持つログインの状態確認を呼び出した場合は、`output` が上限のバイト数以内で、メッセージに `exceeded the limit` が含まれることを確認します。')
    const tools = givenStepSync('上限を超える出力を持つ awscli のテストダブルがある', () => {
      const fixtureDirectory = makeFixtureDirectory('pecot-tools-sso-limit-')
      // 上限を確実に超える出力。デバイスフローに入らず exit 0 で終わるので completed になる。
      writeFileSync(
        path.join(fixtureDirectory, 'sso-login.stdout'),
        'x'.repeat(OUTPUT_LIMIT_BYTES + 1024),
      )
      fakeAws.install({ fixtureDir: fixtureDirectory })
      return allTools({ loginRegistry: newRegistry() })
    })

    await givenStep('aws_sso_login でログインを開始してある', async () => {
      await toolOf(tools, 'aws_sso_login').handler({}, ABORTED_CONTEXT)
    })
    const result = await whenStep('aws_sso_login_status で状態を確認する', async () => {
      return toolOf(tools, 'aws_sso_login_status').handler({}, ABORTED_CONTEXT)
    })

    await thenStep('output が上限のバイト数以内で、メッセージに exceeded the limit を含み、出力スキーマに適合する', async () => {
      const output = dataOf(result)['output']
      expect(typeof output).toBe('string')
      expect(Buffer.byteLength(String(output), 'utf8')).toBeLessThanOrEqual(OUTPUT_LIMIT_BYTES)
      expect(result.isError).toBeUndefined()
      expect(sentenceOf(result)).toContain('exceeded the limit')
      await expectDeclared(toolOf(tools, 'aws_sso_login_status'), result)
    })
  })
})
