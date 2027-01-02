/**
@module-tag component-integration
*/
// GitHubClient の合成のテスト。各 API のクラスの操作が 1 つのクライアントで呼べることを確かめる。
import { describe, expect, it } from 'vitest'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'
import { GitHubClientBase } from '../client.js'
import { GitHubClient } from '../index.js'
import { IssuesApi } from '../issues.js'
import { ProjectsApi } from '../projects.js'
import { PullsApi } from '../pulls.js'
import { ReposApi } from '../repos.js'
import { ignoredDiagnostics } from '../../../../tests/_helpers/recording-diagnostics.js'
import { startClient, useFakeGithub } from './fake-client.js'

testFeature('WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT')

useFakeGithub()

describe('GitHubClient', () => {
  it('基底 → repos → projects → issues → pulls の順に継承し、全 API の操作を持つ', async () => {
    await explains('GitHub クライアントの合成のテストです。クライアントが、基底・repos・projects・issues・pulls の順に継承したクラスで、全 API の操作を関数として持つことを確認します。')
    const { client } = await givenStep('GitHub のクライアントがある', async () => await startClient([]))
    const names = givenStepSync('各 API の操作の名前がある', () => ['createIssue', 'getIssueSlim', 'getPullRequestForFinish', 'listProjectItems', 'getRepositoryId'])
    const members = whenStepSync('クライアントから各操作を取り出す', () => names.map((name): unknown => Reflect.get(client, name)))
    thenStepSync('全 API のクラスを継承し、全 API の操作を関数として持つ', () => {
      expect(client).toBeInstanceOf(PullsApi)
      expect(client).toBeInstanceOf(IssuesApi)
      expect(client).toBeInstanceOf(ProjectsApi)
      expect(client).toBeInstanceOf(ReposApi)
      expect(client).toBeInstanceOf(GitHubClientBase)
      for (const member of members) {
        expect(member).toBeTypeOf('function')
      }
    })
  })

  it('コンストラクタに host を渡すと、その host の API の URL になる（GitHubClientBase と同じ）', async () => {
    await explains('GitHub クライアントの合成のテストです。コンストラクタに `host` を渡した場合は、`GitHubClientBase` と同じ API の URL（`https://ghes.example.com/api/v3`）になることを確認します。')
    const options = givenStepSync('host ghes.example.com とトークンがある', () => ({ host: 'ghes.example.com', token: 't', diagnostics: ignoredDiagnostics }))
    const client = whenStepSync('host を指定してクライアントを作る', () => new GitHubClient(options))
    thenStepSync('host の API の URL を持つ', () => {
      expect(client.apiUrl).toBe('https://ghes.example.com/api/v3')
    })
  })
})
