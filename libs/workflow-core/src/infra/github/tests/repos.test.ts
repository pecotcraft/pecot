/**
@module-tag component-integration
*/
// ReposApi のテスト。GitHub はサーバのテストダブル（tests/fake-github）にする。
// 対応する Python のテストは cli/tests/core/test_github.py（対応表は .pecot/work/1315/test-map-D2.md）。
// 要求の本文・変数は、cli/core/github/repos.py を読んで写した。
import { describe, expect, it } from 'vitest'

import { JSON_NULL } from '../../../domain/json-null.js'
import { GitHubAPIError, GitHubNotFoundError, RateLimitStop } from '../errors.js'
import { failure, graphqlData, graphqlError, graphqlRequests, notCompleted, restRequests, restResponse, startClient, useFakeGithub } from './fake-client.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStep, replayAsync, settledOf, thenStep, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PA-ACTION-GITHUB_OPS')

useFakeGithub()

describe('getRepositoryId', () => {
  it('リポジトリの owner と name を変数として送信し、リポジトリの Node ID を返す', async () => {
    await explains('リポジトリの Node ID を取得する `getRepositoryId` のテストです。owner と name を GraphQL の変数として送信し、応答の `R_repo` を返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('GetRepositoryId', { repository: { id: 'R_repo' } })])
      return { client, server }
    })
    const result = await whenStep('リポジトリの ID を取得する', async () => await client.getRepositoryId('owner', 'repo'))
    await thenStep('リポジトリの Node ID を返す', () => {
      expect(result).toBe('R_repo')
      expect(graphqlRequests(server)).toEqual([{ operation: 'GetRepositoryId', variables: { owner: 'owner', name: 'repo' } }])
    })
  })

  it('リポジトリが存在しない場合は、GitHubNotFoundError を発生させる', async () => {
    await explains('`getRepositoryId` のテストです。応答のリポジトリが `null` の場合に、`repository not found: owner/nonexistent` を持つ `GitHubNotFoundError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetRepositoryId', { repository: JSON_NULL })])
      return { client }
    })
    const outcome = await whenStep('リポジトリの ID を取得しようとする', async () => await settledOf(async () => await client.getRepositoryId('owner', 'nonexistent')))
    await thenStep('GitHubNotFoundError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubNotFoundError, 'repository not found: owner/nonexistent'))
    })
  })
})

describe('getBranchSha', () => {
  it('ブランチの ref を取得すると、object.sha を返す', async () => {
    await explains('ブランチの先頭の SHA を取得する `getBranchSha` のテストです。応答の `object.sha` を返し、`/repos/owner/repo/git/ref/heads/develop` を 1 回だけ要求することを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/ref/heads/develop', { status: 200, body: { ref: 'refs/heads/develop', object: { sha: 'abc123def456', type: 'commit' } } }),
      ])
      return { client, server }
    })
    const result = await whenStep('ブランチの先頭の SHA を取得する', async () => await client.getBranchSha('owner', 'repo', 'develop'))
    await thenStep('object.sha を返す', () => {
      expect(result).toBe('abc123def456')
      expect(restRequests(server).map(({ method, path }) => [method, path])).toEqual([['GET', '/repos/owner/repo/git/ref/heads/develop']])
    })
  })

  it('スラッシュを含むブランチ名は、そのままパスに含める', async () => {
    await explains('`getBranchSha` のテストです。`feat/issue-1` のようにスラッシュを含むブランチ名の場合に、スラッシュを変換せず、そのままパスに含めて要求することを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/ref/heads/feat/issue-1', { status: 200, body: { object: { sha: 'f00' } } }),
      ])
      return { client, server }
    })
    const result = await whenStep('ブランチの先頭の SHA を取得する', async () => await client.getBranchSha('owner', 'repo', 'feat/issue-1'))
    await thenStep('そのままパスに含める', () => {
      expect(result).toBe('f00')
      expect(restRequests(server).map(({ path }) => path)).toEqual(['/repos/owner/repo/git/ref/heads/feat/issue-1'])
    })
  })

  it('404 が返ると、URL を含む GitHubNotFoundError を発生させる', async () => {
    await explains('`getBranchSha` のテストです。存在しないブランチを指定して 404 が返った場合に、要求した URL を含む `GitHubNotFoundError` が発生し、ステータスコードが 404 であることを確認します。')
    const { client, server } = await givenStep('ステータス 404 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/ref/heads/nonexistent', { status: 404, body: { message: 'Not Found' } }),
      ])
      return { client, server }
    })
    const outcome = await whenStep('ブランチの先頭の SHA を取得しようとする', async () => await settledOf(async () => await client.getBranchSha('owner', 'repo', 'nonexistent')))
    await thenStep('URL を含む GitHubNotFoundError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(
        failure(GitHubNotFoundError, `resource not found: ${server.url}/repos/owner/repo/git/ref/heads/nonexistent`, { statusCode: 404 }),
      )
    })
  })
})

describe('listWorkflowRunConclusions', () => {
  it('head_sha で絞った run の id と conclusion を返し、未完了の run の conclusion は空文字にする', async () => {
    await explains('ワークフローの実行結果を取得する `listWorkflowRunConclusions` のテストです。`head_sha` で絞り込んだ run の `id` と `conclusion` を返し、未完了の run の `conclusion` は空文字になることを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/actions/runs', { status: 200, body: { total_count: 2, workflow_runs: [{ id: 1, conclusion: 'success' }, { id: 2 }] } }),
      ])
      return { client, server }
    })
    const result = await whenStep('ワークフローの実行結果を取得する', async () => await client.listWorkflowRunConclusions('owner', 'repo', 'abc'))
    await thenStep('未完了の run の conclusion は空文字にする', () => {
      expect(result).toEqual([{ id: 1, conclusion: 'success' }, { id: 2, conclusion: '' }])
      expect(restRequests(server).map(({ method, path, query }) => [method, path, query])).toEqual([['GET', '/repos/owner/repo/actions/runs', { head_sha: 'abc', per_page: '100' }]])
    })
  })
})

describe('getMergeBase', () => {
  it('compare の base...head を per_page=1 で取得し、merge_base_commit の SHA を返す', async () => {
    await explains('`getMergeBase` のテストです。`main...feat/x/1` の比較結果を `per_page=1` で要求し、`merge_base_commit.sha` を返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/compare/main...feat/x/1', { status: 200, body: { merge_base_commit: { sha: 'base123' } } }),
      ])
      return { client, server }
    })
    const result = await whenStep('merge base の SHA を取得する', async () => await client.getMergeBase('owner', 'repo', 'main', 'feat/x/1'))
    await thenStep('merge_base_commit の SHA を返す', () => {
      expect(result).toBe('base123')
      expect(restRequests(server).map(({ method, path, query }) => [method, path, query])).toEqual([['GET', '/repos/owner/repo/compare/main...feat/x/1', { per_page: '1' }]])
    })
  })
})

describe('createLinkedBranch', () => {
  const created = { createLinkedBranch: { linkedBranch: { ref: { name: 'feat/test-branch', prefix: 'refs/heads/' } } } }

  it('repositoryId を省略すると、input に issueId・oid・name だけを送信する', async () => {
    await explains('リンクしたブランチを作成する `createLinkedBranch` のテストです。`repositoryId` を省略した場合に、GraphQL の `input` に `issueId`・`oid`・`name` だけを送信し、作成したブランチ名を返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('CreateLinkedBranch', created)])
      return { client, server }
    })
    const result = await whenStep('リンクしたブランチを作成する', async () => await client.createLinkedBranch('I_kwDOtest123', 'abc123def456', 'feat/test-branch', notCompleted))
    await thenStep('input に issueId・oid・name だけを送信する', () => {
      expect(result).toBe('feat/test-branch')
      expect(graphqlRequests(server)).toEqual([{
        operation: 'CreateLinkedBranch',
        variables: { input: { issueId: 'I_kwDOtest123', oid: 'abc123def456', name: 'feat/test-branch' } },
      }])
    })
  })

  it('repositoryId を指定すると、input に含めて送信する', async () => {
    await explains('`createLinkedBranch` のテストです。`repositoryId` を指定した場合に、GraphQL の `input` に `repositoryId` を含めて送信することを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('CreateLinkedBranch', created)])
      return { client, server }
    })
    await whenStep('リンクしたブランチを作成する', async () => {
      await client.createLinkedBranch('I_1', 'abc', 'feat/cross-repo-branch', notCompleted, 'R_kwDOrepo456')
    })
    await thenStep('input に含めて送信する', () => {
      expect(graphqlRequests(server)).toEqual([{
        operation: 'CreateLinkedBranch',
        variables: { input: { issueId: 'I_1', oid: 'abc', name: 'feat/cross-repo-branch', repositoryId: 'R_kwDOrepo456' } },
      }])
    })
  })

  it('repositoryId が空文字の場合は、input に含めない', async () => {
    await explains('`createLinkedBranch` のテストです。`repositoryId` が空文字の場合に、GraphQL の `input` に `repositoryId` を含めないことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('CreateLinkedBranch', created)])
      return { client, server }
    })
    await whenStep('リンクしたブランチを作成する', async () => {
      await client.createLinkedBranch('I_1', 'abc', 'n', notCompleted, '')
    })
    await thenStep('input に含めない', () => {
      expect(graphqlRequests(server)).toEqual([{ operation: 'CreateLinkedBranch', variables: { input: { issueId: 'I_1', oid: 'abc', name: 'n' } } }])
    })
  })

  const nullBranch = graphqlData('CreateLinkedBranch', { createLinkedBranch: { linkedBranch: JSON_NULL } })

  it('linkedBranch が null で同じ名前のブランチがあると、そのことと直し方を持つ GitHubAPIError を発生させる', async () => {
    await explains('`createLinkedBranch` のテストです。`linkedBranch` が `null` で作り先のリポに同じ名前のブランチが存在する場合に、リポ名と別の名前を使う直し方をエラーに表示することを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([nullBranch, graphqlData('GetBranchRefByNode', { node: { repository: { nameWithOwner: 'owner/repo', ref: { name: 'feat/x/1' } } } })])
      return { client, server }
    })
    const outcome = await whenStep('リンクしたブランチを作成しようとする', async () => await settledOf(async () => await client.createLinkedBranch('I_1', 'abc', 'feat/x/1', notCompleted)))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub did not create the linked branch: a branch named feat/x/1 already exists in owner/repo. Use another branch name, or delete that branch if nothing uses it'))
    })
    await thenStep('2 回目の GraphQL 要求で issueId と refs/heads/ 付きの名前を送る', () => {
      expect(graphqlRequests(server)[1]).toEqual({ operation: 'GetBranchRefByNode', variables: { id: 'I_1', qualifiedName: 'refs/heads/feat/x/1' } })
    })
  })

  it('linkedBranch が null で同じ名前のブランチが無いと、確かめる所を持つ GitHubAPIError を発生させる', async () => {
    await explains('`createLinkedBranch` のテストです。`linkedBranch` が `null` で同じ名前のブランチが存在しない場合に、ブランチの一覧とトークンの権限を確認するよう表示することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([nullBranch, graphqlData('GetBranchRefByNode', { node: { repository: { nameWithOwner: 'owner/repo', ref: JSON_NULL } } })])
      return { client }
    })
    const outcome = await whenStep('リンクしたブランチを作成しようとする', async () => await settledOf(async () => await client.createLinkedBranch('I_1', 'abc', 'n', notCompleted)))
    await thenStep('確かめる所を持つ GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub did not create the linked branch n and gave no reason: check the branches of owner/repo for the same name, and that the token can write its contents'))
    })
  })

  it('linkedBranch が null で repositoryId を指定していると、そのリポを読んで理由を書く', async () => {
    await explains('`createLinkedBranch` のテストです。`repositoryId` を指定して `linkedBranch` が `null` の場合に、`repositoryId` のリポを読み、その名前で理由を表示することを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([nullBranch, graphqlData('GetBranchRefByNode', { node: { nameWithOwner: 'owner/other', ref: { name: 'n' } } })])
      return { client, server }
    })
    const outcome = await whenStep('リンクしたブランチを作成しようとする', async () => await settledOf(async () => await client.createLinkedBranch('I_1', 'abc', 'n', notCompleted, 'R_other')))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub did not create the linked branch: a branch named n already exists in owner/other. Use another branch name, or delete that branch if nothing uses it'))
    })
    await thenStep('2 回目の GraphQL 要求でリポジトリの ID と refs/heads/ 付きの名前を送る', () => {
      expect(graphqlRequests(server)[1]).toEqual({ operation: 'GetBranchRefByNode', variables: { id: 'R_other', qualifiedName: 'refs/heads/n' } })
    })
  })

  it.each([
    ['作り先の Node が読めない', graphqlData('GetBranchRefByNode', { node: JSON_NULL })],
    ['作り先を読む query が失敗する', graphqlError('GetBranchRefByNode', 'Could not resolve to a node')],
  ])('linkedBranch が null で「%s」と、リポ名の無い確かめる所の文で GitHubAPIError を発生させる', async (_label, rule) => {
    await explains(`\`createLinkedBranch\` のテストです。\`linkedBranch\` が \`null\` で「${_label}」場合に、リポ名の無い確認先の文をエラーに表示することを確認します。`)
    const { client } = await givenStep('linkedBranch が null の応答と作り先の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([nullBranch, rule])
      return { client }
    })
    const outcome = await whenStep('リンクしたブランチを作成しようとする', async () => await settledOf(async () => await client.createLinkedBranch('I_1', 'abc', 'n', notCompleted)))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub did not create the linked branch n and gave no reason: check the branches of the repository for the same name, and that the token can write its contents'))
    })
  })

  it('GitHub が errors を返してブランチの作成を断ると、GraphQL query error の GitHubAPIError を発生させる', async () => {
    await explains('`createLinkedBranch` のテストです。GraphQL が errors を返してブランチの作成を断った場合に、`GraphQL query error` で始まるメッセージの `GitHubAPIError` が発生することを確認します。')
    const { client, message } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlError('CreateLinkedBranch', 'A branch named \'feat/existing-branch\' already exists')])
      // errors[0] は辞書なので、gql は Python の str(dict) の文にする
      const message = 'GraphQL query error: {\'message\': "A branch named \'feat/existing-branch\' already exists"}'
      return { client, message }
    })
    const outcome = await whenStep('リンクしたブランチを作成しようとする', async () => await settledOf(async () => await client.createLinkedBranch('I_1', 'abc', 'feat/existing-branch', notCompleted)))
    await thenStep('GraphQL query error の GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, message))
    })
  })
})

describe('deleteBranch', () => {
  it('204 が返ると、何も返さずに終了する', async () => {
    await explains('ブランチを削除する `deleteBranch` のテストです。204 が返った場合に、何も返さず、`DELETE /repos/owner/repo/git/refs/heads/feat/test-branch` を要求することを確認します。')
    const { client, server } = await givenStep('ステータス 204 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('DELETE', '/repos/owner/repo/git/refs/heads/feat/test-branch', { status: 204, text: '' })])
      return { client, server }
    })
    await whenStep('ブランチを削除する', async () => {
      await client.deleteBranch('owner', 'repo', 'feat/test-branch')
    })
    await thenStep('何も返さずに終了する', () => {
      expect(restRequests(server).map(({ method, path }) => [method, path])).toEqual([['DELETE', '/repos/owner/repo/git/refs/heads/feat/test-branch']])
    })
  })

  it('存在しない ref を削除して 422 が返ると、GitHubAPIError を発生させる', async () => {
    await explains('`deleteBranch` のテストです。存在しない ref で 422 が返った場合に、ステータスコードと応答本文を持つ `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 422 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('DELETE', '/repos/owner/repo/git/refs/heads/nonexistent', { status: 422, text: 'Reference does not exist' })])
      return { client }
    })
    const outcome = await whenStep('ブランチを削除しようとする', async () => await settledOf(async () => {
      await client.deleteBranch('owner', 'repo', 'nonexistent')
    }))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub API error: 422', { statusCode: 422, responseBody: 'Reference does not exist' }))
    })
  })

  it('保護されたブランチを削除して 403 が返ると、access denied の GitHubAPIError を発生させる', async () => {
    await explains('`deleteBranch` のテストです。保護されたブランチで 403 が返った場合に、`access denied` を持つ `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('DELETE', '/repos/owner/repo/git/refs/heads/main', { status: 403, text: 'Cannot delete a protected branch' })])
      return { client }
    })
    const outcome = await whenStep('ブランチを削除しようとする', async () => await settledOf(async () => {
      await client.deleteBranch('owner', 'repo', 'main')
    }))
    await thenStep('access denied の GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'access denied', { statusCode: 403, responseBody: 'Cannot delete a protected branch' }))
    })
  })
})

describe('listBranchesWithPrefix', () => {
  it('名前が prefix で始まるブランチを、refs/heads/ を外した名前と先頭の SHA にして返す', async () => {
    await explains('前方一致でブランチを読む `listBranchesWithPrefix` のテストです。`git/matching-refs/heads/pecot-attach/` を要求し、各 ref を `refs/heads/` を外した名前と SHA にして返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/matching-refs/heads/pecot-attach/', { status: 200, body: [{ ref: 'refs/heads/pecot-attach/a1', object: { sha: 'sha-a', type: 'commit' } }, { ref: 'refs/heads/pecot-attach/b2', object: { sha: 'sha-b', type: 'commit' } }] }),
      ])
      return { client, server }
    })
    const result = await whenStep('前方一致でブランチの一覧を取得する', async () => await client.listBranchesWithPrefix('owner', 'repo', 'pecot-attach/'))
    await thenStep('refs/heads/ を外した名前と先頭の SHA にして返す', () => {
      expect(result).toEqual([{ name: 'pecot-attach/a1', sha: 'sha-a' }, { name: 'pecot-attach/b2', sha: 'sha-b' }])
      expect(restRequests(server).map(({ method, path }) => [method, path])).toEqual([['GET', '/repos/owner/repo/git/matching-refs/heads/pecot-attach/']])
    })
  })
})

describe('getCommitDate', () => {
  it('commit の committer の日時を、応答の文字列のまま返す', async () => {
    await explains('commit の日時を読む `getCommitDate` のテストです。`git/commits/<SHA>` の応答の `committer.date` を、そのまま返すことを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/commits/abc123', { status: 200, body: { sha: 'abc123', author: { date: '2026-11-01T00:00:00Z' }, committer: { date: '2026-11-27T09:30:00Z' } } }),
      ])
      return { client }
    })
    const result = await whenStep('commit の日時を取得する', async () => await client.getCommitDate('owner', 'repo', 'abc123'))
    await thenStep('応答の文字列のまま返す', () => {
      expect(result).toBe('2026-11-27T09:30:00Z')
    })
  })
})

describe('getTreeEntries', () => {
  it('tree の直下の項目の名前・種類・mode・SHA を返す', async () => {
    await explains('tree の直下を読む `getTreeEntries` のテストです。`git/trees/<SHA>` の応答の `tree` の各項目を、名前・種類・mode・SHA にして返すことを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/trees/abc123', { status: 200, body: { sha: 'tree1', truncated: false, tree: [{ path: 'shot.png', mode: '100644', type: 'blob', sha: 'b1', size: 5 }, { path: 'nested', mode: '040000', type: 'tree', sha: 't2' }] } }),
      ])
      return { client }
    })
    const result = await whenStep('tree の直下の項目を取得する', async () => await client.getTreeEntries('owner', 'repo', 'abc123'))
    await thenStep('blob と tree を path・type・mode・sha の形で返す', () => {
      expect(result).toEqual([
        { path: 'shot.png', type: 'blob', mode: '100644', sha: 'b1' },
        { path: 'nested', type: 'tree', mode: '040000', sha: 't2' },
      ])
    })
  })
})

describe('getBlobBytes', () => {
  it('base64 の blob を、改行を含んでいてもバイト列に戻して返す', async () => {
    await explains('blob を読む `getBlobBytes` のテストです。応答の `content` が改行を含む base64 の場合に、元のバイト列に戻して返すことを確認します。')
    const bytes = Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0xFF])
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const encoded = bytes.toString('base64')
      const { client } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/blobs/b1', { status: 200, body: { sha: 'b1', size: bytes.length, encoding: 'base64', content: `${encoded.slice(0, 8)}\n${encoded.slice(8)}\n` } }),
      ])
      return { client }
    })
    const result = await whenStep('blob のバイト列を取得する', async () => await client.getBlobBytes('owner', 'repo', 'b1'))
    await thenStep('改行を含んでいてもバイト列に戻して返す', () => {
      expect(result).toEqual(bytes)
    })
  })

  it('encoding が base64 でない blob は、GitHubAPIError を発生させる', async () => {
    await explains('`getBlobBytes` のテストです。応答の `encoding` が存在しない場合は、中身を読まずに `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        restResponse('GET', '/repos/owner/repo/git/blobs/b1', { status: 200, body: { sha: 'b1', content: 'text' } }),
      ])
      return { client }
    })
    const outcome = await whenStep('blob のバイト列を取得しようとする', async () => await settledOf(async () => await client.getBlobBytes('owner', 'repo', 'b1')))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'blob b1 is not base64 (encoding: none)'))
    })
  })
})

describe('renderMarkdown', () => {
  it('Markdown を gfm と owner/repo の context で送り、応答の HTML をそのまま返す', async () => {
    await explains('Markdown を描く `renderMarkdown` のテストです。`POST /markdown` に `text`・`mode: gfm`・`context: owner/repo` を送り、`text/html` の応答の本文をそのまま返すことを確認します。')
    const html = '<p>See <a href="https://github.com/owner/repo/issues/1">#1</a></p>\n'
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('POST', '/markdown', { status: 200, text: html, headers: { 'Content-Type': 'text/html;charset=utf-8' } })])
      return { client, server }
    })
    const result = await whenStep('Markdown を HTML に変換する', async () => await client.renderMarkdown('owner', 'repo', 'See #1'))
    await thenStep('応答の HTML をそのまま返す', () => {
      expect(result).toBe(html)
      expect(restRequests(server).map(({ method, path, body }) => [method, path, body])).toEqual([['POST', '/markdown', { text: 'See #1', mode: 'gfm', context: 'owner/repo' }]])
    })
  })

  it('403 が返ると、access denied の GitHubAPIError を発生させる', async () => {
    await explains('`renderMarkdown` のテストです。`POST /markdown` が 403 で断られた場合に、ステータスコードを持つ `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('POST', '/markdown', { status: 403, text: 'Forbidden' })])
      return { client }
    })
    const outcome = await whenStep('Markdown を HTML に変換しようとする', async () => await settledOf(async () => await client.renderMarkdown('owner', 'repo', '# t')))
    await thenStep('access denied の GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'access denied', { statusCode: 403, responseBody: 'Forbidden' }))
    })
  })
})

describe('commitFiles', () => {
  const parent = 'p'.repeat(40)
  const commitRules = (referenceStatus: number): ReturnType<typeof restResponse>[] => [
    restResponse('GET', `/repos/owner/repo/git/commits/${parent}`, { status: 200, body: { sha: parent, tree: { sha: 'tree-base' } } }),
    restResponse('POST', '/repos/owner/repo/git/trees', { status: 201, body: { sha: 'tree-new', tree: [] } }),
    restResponse('POST', '/repos/owner/repo/git/commits', { status: 201, body: { sha: 'commit-new' } }),
    restResponse('PATCH', '/repos/owner/repo/git/refs/heads/pecot-render/abc', referenceStatus === 200 ? { status: 200, body: { ref: 'refs/heads/pecot-render/abc', object: { sha: 'commit-new' } } } : { status: referenceStatus, text: 'Update is not a fast forward' }),
  ]

  it('parent の tree へファイルを足した commit を作り、force を付けずにブランチを進めて、その SHA を返す', async () => {
    await explains('ファイルを commit する `commitFiles` のテストです。parent の commit から tree を読み、その tree を `base_tree` にしてファイルを足し、parent を親にした commit を作ります。ブランチの ref を `force: false` で進め、新しい commit の SHA を返すことを確認します。')
    const { client, server } = await givenStep('ref と commit を作成できる GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient(commitRules(200))
      return { client, server }
    })
    const result = await whenStep('ファイルを commit する', async () => await client.commitFiles('owner', 'repo', 'pecot-render/abc', parent, [{ path: 'a.html', content: '<p>a</p>\n' }, { path: 'b.html', content: '<p>b</p>\n' }], 'markdown-render abc [skip ci]'))
    await thenStep('新しく作ったコミットの SHA を返す', () => {
      expect(result).toBe('commit-new')
    })
    await thenStep('parent の読み出し・tree の作成・commit の作成・force なしの ref 更新の順に要求を送る', () => {
      expect(restRequests(server).map(({ method, path, body }) => [method, path, body])).toEqual([
        ['GET', `/repos/owner/repo/git/commits/${parent}`, undefined],
        ['POST', '/repos/owner/repo/git/trees', { base_tree: 'tree-base', tree: [{ path: 'a.html', mode: '100644', type: 'blob', content: '<p>a</p>\n' }, { path: 'b.html', mode: '100644', type: 'blob', content: '<p>b</p>\n' }] }],
        ['POST', '/repos/owner/repo/git/commits', { message: 'markdown-render abc [skip ci]', tree: 'tree-new', parents: [parent] }],
        ['PATCH', '/repos/owner/repo/git/refs/heads/pecot-render/abc', { sha: 'commit-new', force: false }],
      ])
    })
  })

  it('ブランチが parent から動いていて ref の更新が 422 で断られると、GitHubAPIError を発生させる', async () => {
    await explains('`commitFiles` のテストです。ref の更新が fast forward でないとして 422 で断られた場合に、ステータスコードと応答本文を持つ `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ref の更新が 422 で断られる GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient(commitRules(422))
      return { client }
    })
    const outcome = await whenStep('ファイルを commit しようとする', async () => await settledOf(async () => await client.commitFiles('owner', 'repo', 'pecot-render/abc', parent, [{ path: 'a.html', content: '<p>a</p>\n' }], 'm')))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub API error: 422', { statusCode: 422, responseBody: 'Update is not a fast forward' }))
    })
  })
})

describe('listOpenDependabotAlerts', () => {
  it('1 ページで終わる場合は、state=open・per_page=100 で 1 回だけ取得する', async () => {
    await explains('オープンな Dependabot alert を取得する `listOpenDependabotAlerts` のテストです。応答が 1 ページで終わる場合に、`state=open`・`per_page=100` で 1 回だけ要求し、alert をすべて返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo/dependabot/alerts', { status: 200, body: [{ number: 1 }, { number: 2 }] })])
      return { client, server }
    })
    const result = await whenStep('Dependabot の未解決の alert を取得する', async () => await client.listOpenDependabotAlerts('owner', 'repo'))
    await thenStep('state=open・per_page=100 で 1 回だけ取得する', () => {
      expect(result).toEqual([{ number: 1 }, { number: 2 }])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ per_page: '100', state: 'open' }])
    })
  })

  it('2 ページ目は、Link ヘッダの next に書かれた絶対 URL を、パラメーターを付けずに取得する', async () => {
    await explains('`listOpenDependabotAlerts` のテストです。`Link` ヘッダに `next` がある場合に、その絶対 URL をパラメーターなしで取得し、2 ページ分の alert を結合して返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/dependabot/alerts', {
          status: 200,
          body: [{ number: 1 }],
          headers: { link: '<{{GITHUB_API}}/repos/owner/repo/dependabot/alerts?after=abc>; rel="next"' },
        }),
        restResponse('GET', '/repos/owner/repo/dependabot/alerts', { status: 200, body: [{ number: 2 }] }),
      ])
      return { client, server }
    })
    const result = await whenStep('Dependabot の未解決の alert を取得する', async () => await client.listOpenDependabotAlerts('owner', 'repo'))
    await thenStep('パラメーターを付けずに取得する', () => {
      expect(result).toEqual([{ number: 1 }, { number: 2 }])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ per_page: '100', state: 'open' }, { after: 'abc' }])
    })
  })

  it('403 が返ると、ステータスコードと本文を持つ GitHubAPIError を発生させる', async () => {
    await explains('`listOpenDependabotAlerts` のテストです。Dependabot alert が無効なリポジトリで 403 が返った場合に、ステータスコードと応答本文を保持する `GitHubAPIError` が発生することを確認します。')
    const { body, client } = await givenStep('ステータス 403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const body = '{"message":"Dependabot alerts are disabled for this repository."}'
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/dependabot/alerts', { status: 403, text: body })])
      return { body, client }
    })
    const outcome = await whenStep('Dependabot の未解決の alert を取得しようとする', async () => await settledOf(async () => await client.listOpenDependabotAlerts('owner', 'repo')))
    await thenStep('ステータスコードと本文を持つ GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'access denied', { statusCode: 403, responseBody: body }))
    })
  })

  it('レート制限による 403 が返ると、RateLimitStop を発生させる', async () => {
    await explains('`listOpenDependabotAlerts` のテストです。レート制限による 403 が返った場合に、`RateLimitStop` が発生することを確認します。')
    const { client } = await givenStep('ステータス 403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/dependabot/alerts', { status: 403, text: 'API rate limit exceeded' })])
      return { client }
    })
    const outcome = await whenStep('Dependabot の未解決の alert を取得しようとする', async () => await settledOf(async () => await client.listOpenDependabotAlerts('owner', 'repo')))
    await thenStep('RateLimitStop を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(RateLimitStop)
    })
  })
})

describe('listOpenCodeScanningAlerts', () => {
  it('state=open・per_page=100 で取得し、ref は付けない', async () => {
    await explains('オープンな code scanning の alert を取得する `listOpenCodeScanningAlerts` のテストです。`state=open`・`per_page=100` で要求し、`ref` を付けないことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo/code-scanning/alerts', { status: 200, body: [{ number: 3 }] })])
      return { client, server }
    })
    const result = await whenStep('code scanning の未解決の alert を取得する', async () => await client.listOpenCodeScanningAlerts('owner', 'repo'))
    await thenStep('alert の一覧を返し、ref を付けずに取得する', () => {
      expect(result).toEqual([{ number: 3 }])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ per_page: '100', state: 'open' }])
    })
  })

  it('2 ページ目は、Link ヘッダの next を、パラメーターを付けずに取得する', async () => {
    await explains('`listOpenCodeScanningAlerts` のテストです。`Link` ヘッダに `next` がある場合に、その URL をパラメーターなしで取得し、2 ページ分の alert を結合して返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/code-scanning/alerts', { status: 200, body: [{ number: 1 }], headers: { link: '<{{GITHUB_API}}/repos/owner/repo/code-scanning/alerts?after=x>; rel="next"' } }),
        restResponse('GET', '/repos/owner/repo/code-scanning/alerts', { status: 200, body: [{ number: 2 }] }),
      ])
      return { client, server }
    })
    const result = await whenStep('code scanning の未解決の alert を取得する', async () => await client.listOpenCodeScanningAlerts('owner', 'repo'))
    await thenStep('パラメーターを付けずに取得する', () => {
      expect(result).toEqual([{ number: 1 }, { number: 2 }])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ per_page: '100', state: 'open' }, { after: 'x' }])
    })
  })

  it('404 が返ると、ステータスコードと本文を持つ GitHubNotFoundError を発生させる', async () => {
    await explains('`listOpenCodeScanningAlerts` のテストです。解析が存在しないリポジトリで 404 が返った場合に、ステータスコードと応答本文を保持する `GitHubNotFoundError` が発生することを確認します。')
    const { body, client } = await givenStep('ステータス 404 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const body = '{"message":"no analysis found"}'
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/code-scanning/alerts', { status: 404, text: body })])
      return { body, client }
    })
    const outcome = await whenStep('code scanning の未解決の alert を取得しようとする', async () => await settledOf(async () => await client.listOpenCodeScanningAlerts('owner', 'repo')))
    await thenStep('ステータスコードと本文を持つ GitHubNotFoundError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject({ name: 'GitHubNotFoundError', statusCode: 404, responseBody: body })
    })
  })
})

describe('listOpenSecretScanningAlerts', () => {
  it('hide_secret=true を必ず付けて取得する', async () => {
    await explains('オープンな secret scanning の alert を取得する `listOpenSecretScanningAlerts` のテストです。`hide_secret=true` を必ず付けて要求し、alert を返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo/secret-scanning/alerts', { status: 200, body: [{ number: 7 }] })])
      return { client, server }
    })
    const result = await whenStep('secret scanning の未解決の alert を取得する', async () => await client.listOpenSecretScanningAlerts('owner', 'repo'))
    await thenStep('番号 7 のプルリクエストを返し、state=open・per_page=100・hide_secret=true で取得する', () => {
      expect(result).toEqual([{ number: 7 }])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ hide_secret: 'true', per_page: '100', state: 'open' }])
    })
  })

  it('404 が返ると、GitHubNotFoundError を発生させる', async () => {
    await explains('`listOpenSecretScanningAlerts` のテストです。404 が返った場合に、`GitHubNotFoundError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 404 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/secret-scanning/alerts', { status: 404, text: 'Not Found' })])
      return { client }
    })
    const outcome = await whenStep('secret scanning の未解決の alert を取得しようとする', async () => await settledOf(async () => await client.listOpenSecretScanningAlerts('owner', 'repo')))
    await thenStep('GitHubNotFoundError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubNotFoundError)
    })
  })
})

describe('getSecretScanningStatus', () => {
  it.each(['enabled', 'disabled'])('secret_scanning.status が %s の場合は、その値を返す', async (status) => {
    await explains(`secret scanning の状態を取得する \`getSecretScanningStatus\` のテストです。\`security_and_analysis.secret_scanning.status\` が \`${status}\` の場合に、その値を返すことを確認します。`)
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: { security_and_analysis: { secret_scanning: { status } } } })])
      return { client, server }
    })
    const result = await whenStep('secret scanning の状態を取得する', async () => await client.getSecretScanningStatus('owner', 'repo'))
    await thenStep('応答のステータスを返し、リポジトリの取得だけを 1 回行う', () => {
      expect(result).toBe(status)
      expect(restRequests(server).map(({ path }) => path)).toEqual(['/repos/owner/repo'])
    })
  })

  it.each([
    ['security_and_analysis が無い', {}],
    ['secret_scanning が無い', { security_and_analysis: {} }],
    ['status が文字列でない', { security_and_analysis: { secret_scanning: { status: 1 } } }],
  ])('応答で「%s」の場合は、undefined を返す', async (_name, body) => {
    await explains(`\`getSecretScanningStatus\` のテストです。応答で「${_name}」の場合に、状態を読み取れないものとして \`undefined\` を返すことを確認します。`)
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body })])
      return { client }
    })
    const result = await whenStep('secret scanning の状態を取得する', async () => await client.getSecretScanningStatus('owner', 'repo'))
    await thenStep('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('リポジトリが存在しない場合は、GitHubNotFoundError を発生させる', async () => {
    await explains('`getSecretScanningStatus` のテストです。存在しないリポジトリで 404 が返った場合に、`GitHubNotFoundError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 404 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 404, text: 'Not Found' })])
      return { client }
    })
    const outcome = await whenStep('secret scanning の状態を取得しようとする', async () => await settledOf(async () => await client.getSecretScanningStatus('owner', 'repo')))
    await thenStep('GitHubNotFoundError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubNotFoundError)
    })
  })
})

describe('listOpenDependabotAlerts の next', () => {
  it('next が API と異なるホストの場合は、辿らずに GitHubAPIError を発生させ、要求は 1 回だけにする', async () => {
    await explains('`listOpenDependabotAlerts` のテストです。`Link` ヘッダの `next` が API とは異なるホストを指す場合に、その URL を取得せず `GitHubAPIError` が発生し、要求が 1 回だけであることを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/dependabot/alerts', {
          status: 200,
          body: [{ number: 1 }],
          headers: { link: '<http://evil.example/x?after=abc>; rel="next"' },
        }),
      ])
      return { client, server }
    })
    const outcome = await whenStep('Dependabot の未解決の alert を取得しようとする', async () => await settledOf(async () => await client.listOpenDependabotAlerts('owner', 'repo')))
    await thenStep('要求は 1 回だけにする', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(
        failure(GitHubAPIError, 'refusing to follow a URL on a different host than the API: http://evil.example/x?after=abc'),
      )
      expect(restRequests(server)).toHaveLength(1)
    })
  })

  it('429 が返ると、RateLimitStop を発生させる', async () => {
    await explains('`listOpenDependabotAlerts` のテストです。429 が返った場合に、`RateLimitStop` が発生することを確認します。')
    const { client } = await givenStep('ステータス 429 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/dependabot/alerts', { status: 429, text: 'slow' })])
      return { client }
    })
    const outcome = await whenStep('Dependabot の未解決の alert を取得しようとする', async () => await settledOf(async () => await client.listOpenDependabotAlerts('owner', 'repo')))
    await thenStep('RateLimitStop を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(RateLimitStop)
    })
  })
})

describe('URL のパスの符号化', () => {
  it('ブランチ名を、セグメントごとに URL エンコードし、スラッシュはそのまま残す', async () => {
    await explains('URL のパスのエンコードのテストです。`feat/a b#c` のように記号を含むブランチ名の場合に、空白と `#` をパーセントエンコードし、スラッシュは変換しないことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo/git/ref/heads/feat/a%20b%23c', { status: 200, body: { object: { sha: 's' } } })])
      return { client, server }
    })
    const result = await whenStep('ブランチの先頭の SHA を取得する', async () => await client.getBranchSha('owner', 'repo', 'feat/a b#c'))
    await thenStep('スラッシュはそのまま残す', () => {
      expect(result).toBe('s')
      expect(restRequests(server).map(({ path }) => path)).toEqual(['/repos/owner/repo/git/ref/heads/feat/a%20b%23c'])
    })
  })

  it('リポジトリ名に URL の予約文字を含む場合は、エンコードして要求する', async () => {
    await explains('URL のパスのエンコードのテストです。リポジトリ名が `a?b` のように予約文字を含む場合に、`?` を `%3F` にエンコードして要求することを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/a%3Fb/git/ref/heads/main', { status: 200, body: { object: { sha: 's' } } })])
      return { client, server }
    })
    const result = await whenStep('ブランチの先頭の SHA を取得する', async () => await client.getBranchSha('owner', 'a?b', 'main'))
    await thenStep('エンコードして要求する', () => {
      expect(result).toBe('s')
      expect(restRequests(server).map(request => request.path)).toEqual(['/repos/owner/a%3Fb/git/ref/heads/main'])
    })
  })

  it.each(['.', '..'])('リポジトリ名 %j は、パスを辿る意味になるので、要求せずに GitHubAPIError を発生させる', async (repository) => {
    await explains(`URL のパスのエンコードのテストです。リポジトリ名が \`${repository}\` の場合に、パスの移動と解釈されるため、要求せずに \`GitHubAPIError\` が発生することを確認します。`)
    const { client, server } = await givenStep('応答を用意しない GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([])
      return { client, server }
    })
    const outcome = await whenStep('ブランチの先頭の SHA を取得しようとする', async () => await settledOf(async () => await client.getBranchSha('owner', repository, 'main')))
    await thenStep('URL のパスに使えない名前の GitHubAPIError を発生させ、要求は送らない', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, `name not usable in a URL path: ${repository}`))
      expect(restRequests(server)).toEqual([])
    })
  })

  it('ブランチ名の記号はエンコードし、.. のセグメントは GitHubAPIError を発生させる', async () => {
    await explains('URL のパスのエンコードのテストです。`!`・`\'`・`(`・`)`・`*` を含むブランチ名はエンコードして要求し、`..` のセグメントを含む名前の場合は `GitHubAPIError` が発生することを確認します。')
    const { path, client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const path = '/repos/owner/repo/git/ref/heads/a%21%27%28%29%2A'
      const { client, server } = await startClient([restResponse('GET', path, { status: 200, body: { object: { sha: 's' } } })])
      return { path, client, server }
    })
    await whenStep('ブランチの先頭の SHA を取得する', async () => {
      await client.getBranchSha('owner', 'repo', 'a!\'()*')
    })
    const outcome = await whenStep('ブランチの先頭の SHA を取得しようとする', async () => await settledOf(async () => await client.getBranchSha('owner', 'repo', 'x/../y')))
    await thenStep('.. のセグメントは GitHubAPIError を発生させる', async () => {
      expect(restRequests(server).map(request => request.path)).toEqual([path])
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'name not usable in a URL path: ..'))
    })
  })
})

describe('isDependabotAlertsEnabled', () => {
  it.each([[204, true], [404, false]])('ステータスが %i の場合は、Dependabot alert の有効状態として %s を返す', async (status, expected) => {
    await explains(`Dependabot alert の有効状態を確認する \`isDependabotAlertsEnabled\` のテストです。ステータスが ${String(status)} の場合に、\`${String(expected)}\` を返すことを確認します。`)
    const { client, server } = await givenStep('ステータス 204 または 404 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo/vulnerability-alerts', { status, text: '' })])
      return { client, server }
    })
    const isEnabled = await whenStep('Dependabot alerts が有効かを調べる', async () => await client.isDependabotAlertsEnabled('owner', 'repo'))
    await thenStep('有効かどうかの状態を返し、vulnerability-alerts を 1 回だけ取得する', () => {
      expect(isEnabled).toBe(expected)
      expect(restRequests(server).map(({ path, query }) => [path, query])).toEqual([['/repos/owner/repo/vulnerability-alerts', {}]])
    })
  })

  it('403 が返ると、ステータスコードを持つ例外を発生させる', async () => {
    await explains('`isDependabotAlertsEnabled` のテストです。403 が返った場合に、ステータスコード 403 を持つ例外が発生することを確認します。')
    const { client } = await givenStep('ステータス 403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/vulnerability-alerts', { status: 403, text: 'forbidden' })])
      return { client }
    })
    const outcome = await whenStep('Dependabot alerts が有効かを調べようとする', async () => await settledOf(async () => await client.isDependabotAlertsEnabled('owner', 'repo')))
    await thenStep('ステータスコードを持つ例外を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject({ statusCode: 403 })
    })
  })

  it('204 と 404 以外の成功（200）が返っても、例外を発生させる', async () => {
    await explains('`isDependabotAlertsEnabled` のテストです。204 と 404 以外の成功のステータス（200）が返った場合に、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/vulnerability-alerts', { status: 200, text: '' })])
      return { client }
    })
    const outcome = await whenStep('Dependabot alerts が有効かを調べようとする', async () => await settledOf(async () => await client.isDependabotAlertsEnabled('owner', 'repo')))
    await thenStep('ステータス 200 を持つ GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'GitHub API error: 200', { statusCode: 200 }))
    })
  })
})

describe('getRepositoryInstallation', () => {
  it('インストールの id と、permissions のうち値が文字列のものを返す', async () => {
    await explains('App のインストールを取得する `getRepositoryInstallation` のテストです。`GET /repos/{owner}/{repo}/installation` の応答から、`id` と、`permissions` のうち値が文字列の権限を返すことを確認します。')
    const { client } = await givenStep('インストールを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/installation', { status: 200, body: { id: 1, permissions: { contents: 'write', metadata: 'read', other: 1 } } })])
      return { client }
    })
    const result = await whenStep('インストールを取得する', async () => await client.getRepositoryInstallation('owner', 'repo'))
    await thenStep('id と、値が文字列の権限だけを返す', () => {
      expect(result).toEqual({ id: 1, permissions: { contents: 'write', metadata: 'read' } })
    })
  })
})

describe('listActionsSecretNames', () => {
  it('応答の secrets から名前だけを取り出し、per_page=100 でページをたどって返す', async () => {
    await explains('Actions の secret の名前を取得する `listActionsSecretNames` のテストです。リポジトリの単位で `per_page=100` を指定し、`Link` ヘッダをたどって、2 ページ分の名前だけを返すことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        restResponse('GET', '/repos/owner/repo/actions/secrets', {
          status: 200,
          body: { total_count: 2, secrets: [{ name: 'A', created_at: 'x' }] },
          headers: { link: '<{{GITHUB_API}}/repos/owner/repo/actions/secrets?page=2>; rel="next"' },
        }),
        restResponse('GET', '/repos/owner/repo/actions/secrets', { status: 200, body: { total_count: 2, secrets: [{ name: 'B' }] } }),
      ])
      return { client, server }
    })
    const result = await whenStep('Actions の secret の名前を取得する', async () => await client.listActionsSecretNames('owner', 'repo', 'repository'))
    await thenStep('per_page=100 でページをたどって返す', () => {
      expect(result).toEqual(['A', 'B'])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ per_page: '100' }, { page: '2' }])
    })
  })

  it('organization の単位では、リポジトリに適用される organization の secret を取得する', async () => {
    await explains('`listActionsSecretNames` のテストです。`organization` の単位を指定した場合に、`organization-secrets` から名前（`ORG`）を取得することを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/actions/organization-secrets', { status: 200, body: { total_count: 1, secrets: [{ name: 'ORG' }] } })])
      return { client }
    })
    const result = await whenStep('Actions の secret の名前を取得する', async () => await client.listActionsSecretNames('owner', 'repo', 'organization'))
    await thenStep('リポジトリに適用される organization の secret を取得する', () => {
      expect(result).toEqual(['ORG'])
    })
  })

  it('403 と 404 が返ると、読み取れないものとして undefined を返す', async () => {
    await explains('`listActionsSecretNames` のテストです。リポジトリの 403 と organization の 404 の場合に、どちらも `undefined` を返すことを確認します。')
    const { client } = await givenStep('ステータス 403・404 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        restResponse('GET', '/repos/owner/repo/actions/secrets', { status: 403, text: '{"message":"Resource not accessible by integration"}' }),
        restResponse('GET', '/repos/owner/repo/actions/organization-secrets', { status: 404, text: '{"message":"Not Found"}' }),
      ])
      return { client }
    })
    const results = await whenStep('リポジトリと organization の secret の名前を取得する', async () => [
      await client.listActionsSecretNames('owner', 'repo', 'repository'),
      await client.listActionsSecretNames('owner', 'repo', 'organization'),
    ])
    await thenStep('読み取れないものとして undefined を返す', () => {
      expect(results).toEqual([undefined, undefined])
    })
  })

  it('レート制限による 403 が返ると、RateLimitStop を発生させる', async () => {
    await explains('`listActionsSecretNames` のテストです。レート制限による 403 が返った場合に、`undefined` を返さず `RateLimitStop` が発生することを確認します。')
    const { client } = await givenStep('ステータス 403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/actions/secrets', { status: 403, text: 'API rate limit exceeded' })])
      return { client }
    })
    const outcome = await whenStep('Actions の secret の名前を取得しようとする', async () => await settledOf(async () => await client.listActionsSecretNames('owner', 'repo', 'repository')))
    await thenStep('RateLimitStop を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(RateLimitStop)
    })
  })
})

describe('listActionsVariableNames', () => {
  it('応答の variables から名前だけを per_page=30 で取得し、値は返さない', async () => {
    await explains('Actions の変数の名前を取得する `listActionsVariableNames` のテストです。`per_page=30` で要求し、変数の名前（`V`）だけを返して、値を含めないことを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo/actions/variables', { status: 200, body: { total_count: 1, variables: [{ name: 'V', value: 'secret-ish' }] } })])
      return { client, server }
    })
    const result = await whenStep('Actions の変数の名前を取得する', async () => await client.listActionsVariableNames('owner', 'repo', 'repository'))
    await thenStep('変数の名前だけを返し、per_page=30 で取得する', () => {
      expect(result).toEqual(['V'])
      expect(restRequests(server).map(({ query }) => query)).toEqual([{ per_page: '30' }])
    })
  })

  it('organization の単位では、リポジトリに適用される organization の変数を取得する', async () => {
    await explains('`listActionsVariableNames` のテストです。`organization` の単位を指定した場合に、`organization-variables` から名前（`OV`）を取得することを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo/actions/organization-variables', { status: 200, body: { total_count: 1, variables: [{ name: 'OV', value: 'x' }] } })])
      return { client }
    })
    const result = await whenStep('Actions の変数の名前を取得する', async () => await client.listActionsVariableNames('owner', 'repo', 'organization'))
    await thenStep('リポジトリに適用される organization の変数を取得する', () => {
      expect(result).toEqual(['OV'])
    })
  })
})

describe('getRepositoryOwnerType', () => {
  it('リポジトリの owner.type を返す', async () => {
    await explains('リポジトリの所有者の種類を取得する `getRepositoryOwnerType` のテストです。応答の `owner.type`（`Organization`）を返すことを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: { owner: { type: 'Organization' } } })])
      return { client }
    })
    const result = await whenStep('リポジトリの所有者の種類を取得する', async () => await client.getRepositoryOwnerType('owner', 'repo'))
    await thenStep('オーナーの種別 Organization を返す', () => {
      expect(result).toBe('Organization')
    })
  })

  it('owner.type が存在しない場合は、undefined を返す', async () => {
    await explains('`getRepositoryOwnerType` のテストです。応答の `owner.type` が存在しない場合は、`undefined` を返すことを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: {} })])
      return { client }
    })
    const result = await whenStep('リポジトリの所有者の種類を取得する', async () => await client.getRepositoryOwnerType('owner', 'repo'))
    await thenStep('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })
})

describe('getRepositorySettings', () => {
  it('delete_branch_on_merge・default_branch・owner.type がある場合は、その値を返す', async () => {
    await explains('リポジトリの設定を取得する `getRepositorySettings` のテストです。応答に 3 つの項目がそろっている場合に、値をそのまま返し、`/repos/owner/repo` を 1 回だけ要求することを確認します。')
    const { client, server } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: { default_branch: 'main', delete_branch_on_merge: true, owner: { type: 'Organization' } } })])
      return { client, server }
    })
    const result = await whenStep('リポジトリの設定を取得する', async () => await client.getRepositorySettings('owner', 'repo'))
    await thenStep('deleteBranchOnMerge・defaultBranch・ownerType を返し、リポジトリの取得を 1 回だけ行う', () => {
      expect(result).toEqual({ deleteBranchOnMerge: true, defaultBranch: 'main', ownerType: 'Organization' })
      expect(restRequests(server).map(({ path }) => path)).toEqual(['/repos/owner/repo'])
    })
  })

  it('delete_branch_on_merge と owner.type が無い場合は、その 2 項目を undefined にする', async () => {
    await explains('`getRepositorySettings` のテストです。応答に `delete_branch_on_merge` と `owner.type` が無い場合に、2 項目が `undefined` になり、`default_branch` は返ることを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: { default_branch: 'trunk' } })])
      return { client }
    })
    const result = await whenStep('リポジトリの設定を取得する', async () => await client.getRepositorySettings('owner', 'repo'))
    await thenStep('その 2 項目を undefined にする', () => {
      expect(result).toEqual({ deleteBranchOnMerge: undefined, defaultBranch: 'trunk', ownerType: undefined })
    })
  })

  it('delete_branch_on_merge が boolean でない場合は、undefined にする', async () => {
    await explains('`getRepositorySettings` のテストです。`delete_branch_on_merge` が文字列で返った場合に、boolean として読まず `undefined` にすることを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: { default_branch: 'main', delete_branch_on_merge: 'true' } })])
      return { client }
    })
    const settings = await whenStep('リポジトリの設定を取得する', async () => await client.getRepositorySettings('owner', 'repo'))
    await thenStep('deleteBranchOnMerge を undefined にする', () => {
      expect(settings.deleteBranchOnMerge).toBeUndefined()
    })
  })

  it('default_branch が無い場合は、GitHubAPIError を発生させる', async () => {
    await explains('`getRepositorySettings` のテストです。応答に `default_branch` が無い場合に、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([restResponse('GET', '/repos/owner/repo', { status: 200, body: { name: 'repo' } })])
      return { client }
    })
    const outcome = await whenStep('リポジトリの設定を取得しようとする', async () => await settledOf(async () => await client.getRepositorySettings('owner', 'repo')))
    await thenStep('GitHubAPIError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubAPIError)
    })
  })
})

function resource(remaining: number, reset: number): { readonly remaining: number, readonly reset: number } {
  return { remaining, reset }
}

describe('getRateLimitReset', () => {
  it.each([
    { name: 'REST API の残りが 0', core: resource(0, 100), graphql: resource(1, 200), reset: 100_000 },
    { name: 'GraphQL API の残りが 0', core: resource(1, 300), graphql: resource(0, 200), reset: 200_000 },
    { name: '両方の残りが 0', core: resource(0, 300), graphql: resource(0, 200), reset: 300_000 },
    { name: '両方に残りがある', core: resource(1, 300), graphql: resource(1, 200), reset: undefined },
  ])('$name のとき、解除の時刻を決める', async ({ core, graphql, reset }) => {
    await explains('レート制限が解除される時刻を読む `getRateLimitReset` のテストです。残りが 0 の API の `reset` をミリ秒で返し、両方が 0 なら遅いほうを返すことを確認します。残りがあれば `undefined` を返します。')
    const { client } = await givenStep('レート制限の残りを返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([restResponse('GET', '/rate_limit', { status: 200, body: { resources: { core, graphql } } })]))
    const result = await whenStep('解除の時刻を取得する', async () => await client.getRateLimitReset())
    await thenStep('残りが 0 の API の解除の時刻を返す', () => {
      expect(result).toBe(reset)
    })
  })

  it('レート制限が無効の GHES が 404 を返すと、undefined を返す', async () => {
    await explains('`getRateLimitReset` のテストです。レート制限が無効の GitHub Enterprise Server が 404 を返す場合に、例外を発生させず `undefined` を返すことを確認します。')
    const { client } = await givenStep('404 を返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([restResponse('GET', '/rate_limit', { status: 404, body: { message: 'Rate limiting is not enabled.' } })]))
    const result = await whenStep('解除の時刻を取得する', async () => await client.getRateLimitReset())
    await thenStep('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })
})
