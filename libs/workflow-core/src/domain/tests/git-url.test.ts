/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { parseRemoteUrl, RemoteUrlFormatError } from '../git-url.js'

testFeature('WORKFLOW_CORE-API-ISSUE_REFERENCE')

const parseWithSecret = (): unknown => parseRemoteUrl('https://user:ghp_secret@github.com/owner')

describe('parseRemoteUrl', () => {
  it.each([
    ['https://github.com/owner/repo.git', 'github.com', 'owner', 'repo'],
    ['https://github.com/owner/repo', 'github.com', 'owner', 'repo'],
    ['http://ghe.example/owner/repo.git', 'ghe.example', 'owner', 'repo'],
    ['git@ghes.example.com:owner/repo.git', 'ghes.example.com', 'owner', 'repo'],
    ['git@github.com:owner/repo', 'github.com', 'owner', 'repo'],
    ['https://github.com/o/foo.github.io.git', 'github.com', 'o', 'foo.github.io'],
    ['git@github.com:o/foo.github.io', 'github.com', 'o', 'foo.github.io'],
    ['  https://github.com/owner/repo.git\n', 'github.com', 'owner', 'repo'],
    ['ssh://git@ghes.example.com/acme-labs/aist-plugin.git', 'ghes.example.com', 'acme-labs', 'aist-plugin'],
    ['ssh://git@github.com:22/owner/repo.git', 'github.com', 'owner', 'repo'],
    ['ssh://github.com/owner/repo', 'github.com', 'owner', 'repo'],
    ['ssh://git@github.com/owner/repo.git/', 'github.com', 'owner', 'repo'],
    ['ssh://git@github.com/owner/repo/', 'github.com', 'owner', 'repo'],
    ['ssh://git@github.com/o/foo.github.io.git', 'github.com', 'o', 'foo.github.io'],
    ['user@ghe.example:o/r.git', 'ghe.example', 'o', 'r'],
    ['gh-alias:pecotcraft/pecot.git', 'gh-alias', 'pecotcraft', 'pecot'],
    ['git@github.com:/o/r.git', 'github.com', 'o', 'r'],
    ['gh-alias:/o/r', 'gh-alias', 'o', 'r'],
    ['git://github.com/pecotcraft/pecot.git', 'github.com', 'pecotcraft', 'pecot'],
    ['git://host:9418/o/r', 'host', 'o', 'r'],
    ['https://github.com/pecotcraft/pecot/', 'github.com', 'pecotcraft', 'pecot'],
    ['https://ghe.example:8443/o/r.git', 'ghe.example', 'o', 'r'],
    ['ftp://host/o/r.git', 'host', 'o', 'r'],
  ])('%j を渡すと、host・owner・repository に分けて返す', async (url, host, owner, repository) => {
    await explains(`Git のリモート URL を分解する、\`parseRemoteUrl\` のテストです。\`${JSON.stringify(url)}\` を渡した場合に、host・owner・repository に分けた結果を返すことを確認します。`)
    const input = givenStepSync(`リモート URL ${JSON.stringify(url)} がある`, () => url)
    const parsed = whenStepSync('リモート URL を分解する', () => parseRemoteUrl(input))
    thenStepSync('host・owner・repository に分けた結果を返す', () => {
      expect(parsed).toEqual({ host, owner, repository })
    })
  })

  it.each([
    'invalid-url',
    '/local/bare/repo',
    'https://github.com/owner',
    '',
    'ssh://git@github.com/owner',
    'ssh://git@github.com/a/b/c',
    'ssh://git@github.com:abc/owner/repo.git',
    'ftp://o/r',
    'https://o/r',
    'file:///srv/git/o/r.git',
    'ssh://git@github.com/~user/repo.git',
    'github.com/o:r',
    'https://github.com/a/b/c',
    'git@github.com:~user/repo.git',
    'git://host/~user/repo',
    'C:/o/r.git',
    'ssh://git@github.com:２２/o/r.git',
  ])('%j を渡すと、形式が不正として例外が発生する', async (url) => {
    await explains(`Git のリモート URL を分解する、\`parseRemoteUrl\` のテストです。形式が不正な \`${JSON.stringify(url)}\` を渡した場合に、\`RemoteUrlFormatError\` の例外が発生することを確認します。`)
    const input = givenStepSync(`不正な形式のリモート URL ${JSON.stringify(url)} がある`, () => url)
    const outcome = whenStepSync('リモート URL を分解する', () => outcomeOf(() => parseRemoteUrl(input)))
    thenStepSync('RemoteUrlFormatError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(RemoteUrlFormatError)
      expect(() => replay(outcome)).toThrow(/^unexpected remote URL format: /u)
    })
  })

  it('https の URL に userinfo がある場合は、host に含めない', async () => {
    await explains('Git のリモート URL を分解する、`parseRemoteUrl` のテストです。`https` の URL にユーザー名やトークンが含まれる場合に、host にそれらを含めず分解することを確認します。')
    const urls = givenStepSync('ユーザー名とトークンを含む https の URL と、トークンだけを含む https の URL がある', () => [
      'https://user:ghp_secret@ghes.example.com/owner/repo.git',
      'https://token@github.com/owner/repo',
    ])
    const parsed = whenStepSync('それぞれの URL を分解する', () => urls.map(url => parseRemoteUrl(url)))
    thenStepSync('userinfo を含めず、host・owner・repository に分けた結果を返す', () => {
      expect(parsed[0]).toEqual({ host: 'ghes.example.com', owner: 'owner', repository: 'repo' })
      expect(parsed[1]).toEqual({ host: 'github.com', owner: 'owner', repository: 'repo' })
    })
  })

  it('エラー文には userinfo（トークン）を表示しない', async () => {
    await explains('Git のリモート URL を分解する、`parseRemoteUrl` のテストです。形式が不正でトークンを含む URL を渡した場合に、例外のメッセージにトークンが含まれないことを確認します。')
    const parse = givenStepSync('形式が不正で、トークンを含む URL を分解する処理がある', () => parseWithSecret)
    const outcome = whenStepSync('URL を分解する', () => outcomeOf(parse))
    thenStepSync('トークンを含まないメッセージで、RemoteUrlFormatError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(RemoteUrlFormatError)
      expect(() => replay(outcome)).toThrow('unexpected remote URL format: https://github.com/owner')
      expect(() => replay(outcome)).toThrow(/^(?!.*ghp_secret)/su)
    })
  })

  it('エラー文には、前後の空白を除いた URL を含める（Python と同じ）', async () => {
    await explains('Git のリモート URL を分解する、`parseRemoteUrl` のテストです。前後に空白がある不正な URL を渡した場合に、例外のメッセージに空白を除いた URL が含まれることを確認します。')
    const input = givenStepSync('前後に空白を持つ不正な URL がある', () => '  foo  ')
    const outcome = whenStepSync('URL を分解する', () => outcomeOf(() => parseRemoteUrl(input)))
    thenStepSync('空白を除いた URL を含むメッセージで、例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('unexpected remote URL format: foo')
    })
  })
})
