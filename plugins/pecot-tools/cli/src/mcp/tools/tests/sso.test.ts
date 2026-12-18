// SSO ツール層のコンポーネント統合テスト。ハンドラを直接呼び、レジストリ越しの応答の作りを見る。
//
// PATH を stub するため it.concurrent は使わない。ensureAwscli の memo は毎ケース捨てる。

/* eslint-disable security/detect-non-literal-fs-filename -- 扱うのは mkdtemp の戻り値だけ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の mutable な型を使う */

import { writeFileSync } from 'node:fs'
import path from 'node:path'

import { beforeEach, describe, expect, it } from 'vitest'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { compareStrings } from '../../../../tests/_helpers/compare-strings.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { useFakeAws } from '../../../../tests/_helpers/fake-aws.js'
import { OUTPUT_LIMIT_BYTES, resetAwscliProbe } from '../../../infra/awscli.js'
import type { ToolCallContext, ToolDefinition } from '../../server.js'
import { outputSchemaIssues } from '../../tests/_client.js'
import { ssoTools } from '../sso.js'
import { useLoginRegistry } from '../../../../tests/_helpers/login-registry.js'
import { useTemporaryDirectories } from '../../../../tests/_helpers/temporary-directory.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

/**
キャンセル済みの tools/call を模した呼び出し文脈。

SSO のハンドラは呼び出し文脈を使わない（2 段構成なので abort で子を落とさない）。
それでも SDK は 2 引数で呼ぶため、テストも同じ形で呼んで挙動を固定する。
*/
const ABORTED_CONTEXT: ToolCallContext = { signal: AbortSignal.abort() }

const fakeAws = useFakeAws()
const newRegistry = useLoginRegistry()
const makeFixtureDirectory = useTemporaryDirectories()

beforeEach(() => {
  resetAwscliProbe()
})

function toolOf(tools: readonly ToolDefinition[], name: string): ToolDefinition {
  const found = tools.find(tool => tool.name === name)
  if (found === undefined) throw new Error(`${name} が組み立てられていない`)
  return found
}

function dataOf(result: Readonly<CallToolResult>): Record<string, unknown> {
  const structured = result.structuredContent
  if (!isRecord(structured)) throw new Error('structuredContent が無い')
  return structured
}

/**
structuredContent をツールの outputSchema で parse する。SDK は失敗の結果を検証しないので、失敗もここで見る。
*/
async function expectDeclared(tool: ToolDefinition, result: Readonly<CallToolResult>): Promise<void> {
  expect(await outputSchemaIssues(tool, result.structuredContent)).toEqual([])
}

/**
content の 1 つ目の text（成功の文か失敗の detail）。
*/
function sentenceOf(result: Readonly<CallToolResult>): string {
  const [first] = result.content
  return first?.type === 'text' ? first.text : ''
}

describe('ssoTools', () => {
  it('キャンセル済みの呼び出しでも、ログインの awscli のプロセスを終了しない', async () => {
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。中断済みの呼び出しの文脈で `aws_sso_login` を実行した場合は、状態が `pending` で認証コードと URL を含む結果になり、出力スキーマに適合することを確認します。')
    // 開始だけして後で確認するのが 2 段構成の趣旨。abort で子を畳むと、クライアントが
    // 応答を待たずに切った時点で認証フローごと消える。
    const { registry, tools } = givenStepSync('awscli のテストダブルとログインの登録簿がある', () => {
      fakeAws.install({ exitWhenFile: true })
      const registry = newRegistry()
      return { registry, tools: ssoTools({ loginRegistry: registry }) }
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

  it('状態が pending のときの状態確認は、state、URL、コードだけを返す', async () => {
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。ログインの開始後に `aws_sso_login_status` を実行した場合は、結果が `state` や `userCode` など 4 つのキーだけを持つことを確認します。')
    const tools = givenStepSync('awscli のテストダブルとログインの登録簿がある', () => {
      fakeAws.install({ exitWhenFile: true })
      return ssoTools({ loginRegistry: newRegistry() })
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
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。`aws_sso_login` と `aws_sso_login_status` の出力スキーマで、必須の項目を欠く結果は問題として検出され、失敗の結果は適合することを確認します。')
    const tools = givenStepSync('SSO のツールを組み立ててある', () => ssoTools({ loginRegistry: newRegistry() }))
    const login = toolOf(tools, 'aws_sso_login')
    const status = toolOf(tools, 'aws_sso_login_status')

    const issues = await whenStep('必須の項目を欠く結果と、失敗の結果を出力スキーマで検証する', async () => ({
      loginComplete: await outputSchemaIssues(login, { state: 'pending', profile: '' }),
      loginWithoutProfile: await outputSchemaIssues(login, { state: 'pending' }),
      loginWithoutState: await outputSchemaIssues(login, { profile: 'dev' }),
      statusComplete: await outputSchemaIssues(status, { state: 'completed' }),
      statusWithoutState: await outputSchemaIssues(status, { userCode: 'ABCD-EFGH' }),
      statusFailure: await outputSchemaIssues(status, { kind: 'invalid-input', detail: 'd' }),
    }))

    thenStepSync('必須の項目を欠く結果は問題として検出され、失敗の結果は適合する', () => {
      expect(issues.loginComplete).toEqual([])
      expect(issues.loginWithoutProfile).not.toEqual([])
      expect(issues.loginWithoutState).not.toEqual([])
      expect(issues.statusComplete).toEqual([])
      expect(issues.statusWithoutState).not.toEqual([])
      expect(issues.statusFailure).toEqual([])
    })
  })

  it('ログインを開始していないときの状態確認の失敗も、宣言した型に適合する', async () => {
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。ログインを開始する前に `aws_sso_login_status` を実行した場合に、`isError` が真で、結果が出力スキーマに適合することを確認します。')
    const tools = givenStepSync('ログインを開始していない SSO のツールがある', () => ssoTools({ loginRegistry: newRegistry() }))

    const result = await whenStep('aws_sso_login_status を呼び出す', async () => {
      return toolOf(tools, 'aws_sso_login_status').handler({}, ABORTED_CONTEXT)
    })

    await thenStep('結果が失敗で、出力スキーマに適合する', async () => {
      expect(result.isError).toBe(true)
      await expectDeclared(toolOf(tools, 'aws_sso_login_status'), result)
    })
  })

  it('状態確認の output は、上限で切り詰め、切り詰めたことをメッセージに残す', async () => {
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。上限を超える出力を持つログインの状態確認を呼び出した場合は、`output` が上限のバイト数以内で、メッセージに `exceeded the limit` が含まれることを確認します。')
    const tools = givenStepSync('上限を超える出力を持つ awscli のテストダブルがある', () => {
      const fixtureDirectory = makeFixtureDirectory('pecot-tools-sso-limit-')
      // 上限を確実に超える出力。デバイスフローに入らず exit 0 で終わるので completed になる。
      writeFileSync(
        path.join(fixtureDirectory, 'sso-login.stdout'),
        'x'.repeat(OUTPUT_LIMIT_BYTES + 1024),
      )
      fakeAws.install({ fixtureDir: fixtureDirectory })
      return ssoTools({ loginRegistry: newRegistry() })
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

  it('案内の確定を待つ上限より先にログインの制限時間に達したときは、timed-out を返す', async () => {
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。ログインの制限時間を案内の待ち時間より短くした場合は、`timeout` の失敗になり、メッセージに `Call aws_sso_login again` を含むことを確認します。')
    // 既定値（promptTimeoutMs 30 秒 < timeoutMs 10 分）では到達しない分岐。timeoutMs を
    // promptTimeoutMs より短く注入して、loginTimer が先に締め切る形を作る。fixture 名は
    // 存在しないものにして URL / コードが確定しない（= login-registry.test.ts の
    // sso-login.silent と同じ手法）状態を作る。
    const tools = givenStepSync('案内が確定しない awscli のテストダブルと制限時間の短い登録簿がある', () => {
      fakeAws.install({ fixture: 'sso-login.silent', hang: true })
      return ssoTools({ loginRegistry: newRegistry({ timeoutMs: 200, promptTimeoutMs: 5000 }) })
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
    await explains('SSO のツール（`aws_sso_login` と `aws_sso_login_status`）のハンドラのテストです。上限を超える標準エラー出力を出して失敗した場合に、`log` が上限のバイト数以内で、メッセージに `exceeded the limit` が含まれ、出力スキーマに適合することを確認します。')
    const tools = givenStepSync('上限を超える標準エラー出力を出して失敗する awscli のテストダブルがある', () => {
      const fixtureDirectory = makeFixtureDirectory('pecot-tools-sso-fail-limit-')
      writeFileSync(
        path.join(fixtureDirectory, 'sso-login.stderr'),
        'x'.repeat(OUTPUT_LIMIT_BYTES + 1024),
      )
      writeFileSync(path.join(fixtureDirectory, 'sso-login.exit'), '253\n')
      fakeAws.install({ fixtureDir: fixtureDirectory })
      return ssoTools({ loginRegistry: newRegistry() })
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
