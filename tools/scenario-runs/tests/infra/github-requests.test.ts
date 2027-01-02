/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { githubRequests } from '../../src/infra/github-requests.js'
import type { GithubRequests } from '../../src/infra/github-requests.js'
import { fakeGithub } from '../_helpers/fake-github.js'
import type { FakeGithub, Fault } from '../_helpers/fake-github.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

const REPOSITORY = 'pecotcraft/pecot-ci-tmp-1-1-1'
const BASE = `repos/${REPOSITORY}`
const CONTENT = Buffer.from('追加\n').toString('base64')

function noWait(): void {
  // テストでは待たない
}

function requestsOf(github: FakeGithub): GithubRequests {
  return githubRequests({ run: github.run, sleep: noWait })
}

interface Write {
  readonly name: string
  readonly sent: string
  readonly run: (requests: GithubRequests) => unknown
  readonly expected: unknown
}

const WRITES: readonly Write[] = [
  { name: 'タグの作成', sent: `POST ${BASE}/git/refs`, run: ({ request }) => request(`${BASE}/git/refs`, 'POST', { ref: 'refs/tags/v1', sha: 'main-sha' }), expected: { ref: 'refs/tags/v1', object: { sha: 'main-sha' } } },
  { name: 'Release の作成', sent: `POST ${BASE}/releases`, run: ({ request }) => request(`${BASE}/releases`, 'POST', { tag_name: 'v2', name: 'v2' }), expected: { id: 20, tag_name: 'v2' } },
  { name: 'PR の作成', sent: `POST ${BASE}/pulls`, run: ({ request }) => request(`${BASE}/pulls`, 'POST', { title: 'PR', head: 'cuj/1', base: 'main' }), expected: { number: 30, head: 'cuj/1' } },
  { name: 'ファイルの追加', sent: `PUT ${BASE}/contents/a/b.txt`, run: ({ request }) => request(`${BASE}/contents/a/b.txt`, 'PUT', { message: 'add', content: CONTENT, branch: 'cuj/1' }), expected: { commit: { sha: 'commit-1' } } },
  { name: 'リポジトリの作成', sent: 'POST orgs/pecotcraft/repos', run: ({ request }) => request('orgs/pecotcraft/repos', 'POST', { name: 'pecot-ci-tmp-1-1-9' }), expected: { full_name: 'pecotcraft/pecot-ci-tmp-1-1-9' } },
  { name: 'タグの削除', sent: `DELETE ${BASE}/git/refs/tags/old`, run: ({ request }) => request(`${BASE}/git/refs/tags/old`, 'DELETE'), expected: undefined },
  { name: 'ファイルの削除', sent: `DELETE ${BASE}/contents/old.txt`, run: ({ request }) => request(`${BASE}/contents/old.txt`, 'DELETE', { message: 'remove', sha: 'old', branch: 'main' }), expected: undefined },
  { name: 'secret の削除', sent: `DELETE ${BASE}/actions/secrets/KEY`, run: ({ request }) => request(`${BASE}/actions/secrets/KEY`, 'DELETE'), expected: undefined },
  { name: 'ファイルの添付', sent: `POST https://uploads.github.com/${BASE}/releases/10/assets?name=a.tgz`, run: ({ uploadAsset }) => uploadAsset(REPOSITORY, 10, 'a.tgz', 'dist/a.tgz'), expected: { id: 40, name: 'a.tgz', state: 'uploaded' } },
]

function sendWithFault(write: Write, fault: Fault): { readonly value: unknown, readonly github: FakeGithub } {
  const github = givenStepSync('GitHub のテストダブルがある', () => fakeGithub(new Map([[write.sent, [fault]]])))
  const value = whenStepSync('要求を送信する', () => write.run(requestsOf(github)))
  return { value, github }
}

describe('githubRequests', () => {
  it.each(WRITES)('$name に本文が空のエラーが 1 回返ると、再送して結果を返す', async (write) => {
    await explains('GitHub に要求を送信する関数のテストです。要求が処理されずに一時的なエラーが返った場合に、同じ要求を再送し、その結果を返すことを確認します。')
    const { value, github } = sendWithFault(write, { when: 'before', stderr: 'unexpected end of JSON input\n' })
    thenStepSync('2 回送信し、結果を返す', () => {
      expect(github.count(write.sent)).toBe(2)
      expect(value).toEqual(write.expected)
    })
  })

  it.each(WRITES)('$name の完了の後に 502 が返ると、再送せずに結果を返す', async (write) => {
    await explains('GitHub に要求を送信する関数のテストです。要求が処理された後にエラーが返った場合に、完了を GET で確認し、再送せずに結果を返すことを確認します。')
    const { value, github } = sendWithFault(write, { when: 'after', stderr: 'gh: Server Error (HTTP 502)\n' })
    thenStepSync('1 回だけ送信し、結果を返す', () => {
      expect(github.count(write.sent)).toBe(1)
      expect(value).toEqual(write.expected)
    })
  })

  it('タグの SHA が要求と異なると、完了と判定せずに失敗する', async () => {
    await explains('GitHub に要求を送信する関数のテストです。前の Scenario のタグが残っている場合に、同じ名前の古いタグを、作成したタグと判定しないことを確認します。')
    const github = givenStepSync('古い SHA のタグがあり、1 回目に 502 を返す GitHub のテストダブルがある', () => fakeGithub(new Map([[`POST ${BASE}/git/refs`, [{ when: 'before', stderr: 'gh: Server Error (HTTP 502)\n' }]]])))
    const message = whenStepSync('同じ名前のタグを作成する', () => thrownMessage(() => requestsOf(github).request(`${BASE}/git/refs`, 'POST', { ref: 'refs/tags/old', sha: 'main-sha' })))
    thenStepSync('重複のエラーを送出する', () => {
      expect(message).toContain('HTTP 422')
    })
  })

  it('添付の失敗で空のファイルが残ると、そのファイルを削除してから再送する', async () => {
    await explains('GitHub に要求を送信する関数のテストです。Release に `starter` の状態の空のファイルが残った場合に、削除してから添付し直すことを確認します。')
    const sent = `POST https://uploads.github.com/${BASE}/releases/10/assets?name=a.tgz`
    const github = givenStepSync('空のファイルを残して 502 を返す GitHub のテストダブルがある', () => fakeGithub(new Map([[sent, [{ when: 'starter', stderr: 'gh: Server Error (HTTP 502)\n' }]]])))
    const value = whenStepSync('ファイルを添付する', () => requestsOf(github).uploadAsset(REPOSITORY, 10, 'a.tgz', 'dist/a.tgz'))
    thenStepSync('空のファイルを 1 回削除し、添付したファイルを返す', () => {
      expect(value).toEqual({ id: 40, name: 'a.tgz', state: 'uploaded' })
      expect(github.count(`DELETE ${BASE}/releases/assets/39`)).toBe(1)
      expect(github.count(sent)).toBe(2)
    })
  })

  it('対象が存在しないと、undefined を返す', async () => {
    await explains('GitHub に要求を送信する関数のテストです。GitHub が 404 を返した場合に、再送せずに undefined を返すことを確認します。')
    const github = givenStepSync('GitHub のテストダブルがある', () => fakeGithub(new Map()))
    const value = whenStepSync('存在しない Release を読む', () => requestsOf(github).request(`${BASE}/releases/tags/none`))
    thenStepSync('1 回だけ送信し、undefined を返す', () => {
      expect(value).toBeUndefined()
      expect(github.count(`GET ${BASE}/releases/tags/none`)).toBe(1)
    })
  })

  it('失敗の文に、送信した本文とヘッダの値を含めない', async () => {
    await explains('GitHub に要求を送信する関数のテストです。要求が失敗した場合に、例外の文がメソッド・送信先・エラーだけを示し、トークンなどの値を含まないことを確認します。')
    const github = givenStepSync('GitHub のテストダブルがある', () => fakeGithub(new Map()))
    const message = whenStepSync('存在しない送信先に、ヘッダを付けて送信する', () => thrownMessage(() => requestsOf(github).gh(['api', '-H', 'Authorization: Bearer secret-token', '-X', 'POST', 'repos/none/none/pulls', '-f', 'title=secret-title'])))
    thenStepSync('送信先とエラーを示し、値を含まない', () => {
      expect(message).toBe('gh api POST repos/none/none/pulls: gh: Not Found (HTTP 404)')
    })
  })
})
