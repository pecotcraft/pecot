/**
@module-tag component-integration
*/
// manifest の一時コードの交換を、GitHub のテストダブルのサーバへ実際に送って確かめる。
import { afterEach, describe, expect, it } from 'vitest'

import { GitHubAPIError, GitHubNotFoundError } from '@pecot/workflow-core/infra/github/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { startFakeGithub } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, ResponseRule } from '../../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { ignoredDiagnostics } from '../../../../../../libs/workflow-core/tests/_helpers/recording-diagnostics.js'
import { replayAsync, settledOf } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, thenStep, whenStep } from '../../../tests/_helpers/step.js'
import { convertManifestCode } from '../app-conversion.js'

testFeature('PW-MCP-APP_CREATE')

useIsolatedEnvironment()

const CODE = 'temporary-code'
const PRIVATE_KEY = '-----BEGIN RSA PRIVATE KEY-----\nMIIEtestkey\n-----END RSA PRIVATE KEY-----\n'
const CONVERTED = { id: 7, slug: 'pecot-workflow-acme', html_url: 'https://github.com/apps/pecot-workflow-acme', client_id: 'Iv23liClientId', client_secret: 'client-secret', webhook_secret: 'webhook-secret', pem: PRIVATE_KEY, owner: { login: 'acme', type: 'Organization' } }

const opened: FakeGithub[] = []

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (github) => {
    await github.close()
  }))
})

async function clientFor(status: number, body: unknown): Promise<{ readonly github: FakeGithub, readonly client: GitHubClient }> {
  const rule: ResponseRule = { match: { method: 'POST', path: `/app-manifests/${CODE}/conversions` }, respond: { status, body }, times: 1 }
  const github = await startFakeGithub([rule])
  opened.push(github)
  setEnvironment({ PECOT_GITHUB_API_URL: github.url })
  return { github, client: new GitHubClient({ token: 'gho_faketoken', diagnostics: ignoredDiagnostics }) }
}

describe('convertManifestCode', () => {
  it('交換が成功すると、App の slug・設定画面の URL・Client ID・owner・秘密鍵を返す', async () => {
    await explains('一時コードの交換のテストです。`POST /app-manifests/{code}/conversions` を 1 回送信することを確認します。応答の `slug`・`html_url`・`client_id`・`owner.login`・`pem` だけを返すことも確認します。')
    const { github, client } = await givenStep('交換の応答を返す GitHub のテストダブルがある', async () => await clientFor(201, CONVERTED))
    const converted = await whenStep('一時コードを交換する', async () => await convertManifestCode(client, CODE))
    await thenStep('App の情報と秘密鍵を返し、交換の要求を 1 回送る', () => {
      expect(converted).toEqual({ slug: 'pecot-workflow-acme', htmlUrl: 'https://github.com/apps/pecot-workflow-acme', clientId: 'Iv23liClientId', owner: 'acme', pem: PRIVATE_KEY })
      expect(github.requests().map(request => request.type === 'rest' ? `${request.method} ${request.path}` : request.type)).toEqual([`POST /app-manifests/${CODE}/conversions`])
    })
  })

  it('交換の応答が 404 だと、GitHubNotFoundError を投げる', async () => {
    await explains('期限切れなどで交換が失敗した場合のテストです。応答の状態コードが 404 のときに、`handleHttpError` と同じ `GitHubNotFoundError` を投げることを確認します。')
    const { client } = await givenStep('交換に 404 を返す GitHub のテストダブルがある', async () => await clientFor(404, { message: 'Not Found' }))
    const outcome = await whenStep('一時コードを交換する', async () => await settledOf(async () => await convertManifestCode(client, CODE)))
    await thenStep('GitHubNotFoundError を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubNotFoundError)
    })
  })

  it('応答に秘密鍵が無いと、項目の名前を示す GitHubAPIError を投げる', async () => {
    await explains('交換の応答の項目が不足している場合のテストです。`pem` の無い応答に、`malformed GitHub response: pem` の `GitHubAPIError` を投げることを確認します。')
    const { client } = await givenStep('pem の無い応答を返す GitHub のテストダブルがある', async () => await clientFor(201, { ...CONVERTED, pem: undefined }))
    const outcome = await whenStep('一時コードを交換する', async () => await settledOf(async () => await convertManifestCode(client, CODE)))
    await thenStep('項目の名前を示す GitHubAPIError を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(new GitHubAPIError('malformed GitHub response: pem'))
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubAPIError)
    })
  })

  it('応答が JSON でないと、本文を含まない GitHubAPIError を投げる', async () => {
    await explains('交換の応答の本文が JSON として読めない場合のテストです。秘密鍵が入りうる本文を例外の文に含めず、`GitHubAPIError` を投げることを確認します。')
    const { github, client } = await givenStep('秘密鍵を含み JSON として読めない本文を返す GitHub のテストダブルがある', async () => {
      const github_ = await startFakeGithub([{ match: { method: 'POST', path: `/app-manifests/${CODE}/conversions` }, respond: { status: 201, text: `{"pem": "${PRIVATE_KEY}` }, times: 1 }])
      opened.push(github_)
      setEnvironment({ PECOT_GITHUB_API_URL: github_.url })
      return { github: github_, client: new GitHubClient({ token: 'gho_faketoken', diagnostics: ignoredDiagnostics }) }
    })
    const outcome = await whenStep('一時コードを交換する', async () => await settledOf(async () => await convertManifestCode(client, CODE)))
    await thenStep('本文を含まない GitHubAPIError を投げる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(new GitHubAPIError('malformed GitHub response: the manifest conversion is not JSON'))
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubAPIError)
      expect(github.problems()).toEqual([])
    })
  })
})
