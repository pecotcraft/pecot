/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

import { PecotError } from '../../../domain/errors.js'
import { asNotFoundError, GitHubAPIError, GitHubAuthError, GitHubNotFoundError, isClosedByAnotherRequest } from '../errors.js'

testFeature('WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT')

describe('GitHubAPIError', () => {
  it('基本的なエラーは状態コードと本文を持たない', async () => {
    await explains('GitHub API のエラー型のテストです。基本のエラーが、メッセージを持ち、状態コードと本文を持たないことを確認します。')
    const message = givenStepSync('メッセージ「テストエラー」がある', () => 'テストエラー')
    const error = whenStepSync('メッセージだけを指定して GitHub API のエラーを作る', () => new GitHubAPIError(message))
    thenStepSync('メッセージを持ち、状態コードと本文を持たない', () => {
      expect(error.message).toBe('テストエラー')
      expect(error.statusCode).toBeUndefined()
      expect(error.responseBody).toBeUndefined()
      expect(String(error)).toBe('GitHubAPIError: テストエラー')
    })
  })

  it('状態コードと本文を指定すると、それらを保持する', async () => {
    await explains('GitHub API のエラー型のテストです。状態コードと本文を指定した場合に、それらを保持することを確認します。')
    const options = givenStepSync('状態コード 500 と本文がある', () => ({ statusCode: 500, responseBody: '{"error": "test"}' }))
    const error = whenStepSync('状態コードと本文を指定して GitHub API のエラーを作る', () => new GitHubAPIError('エラー', options))
    thenStepSync('状態コードと本文を保持する', () => {
      expect(error.statusCode).toBe(500)
      expect(error.responseBody).toBe('{"error": "test"}')
    })
  })

  it('元の例外を指定すると、cause として保持する', async () => {
    await explains('GitHub API のエラー型のテストです。元の例外を指定した場合に、`cause` として保持することを確認します。')
    const cause = givenStepSync('元の例外がある', () => new Error('元'))
    const error = whenStepSync('元の例外を指定して GitHub API のエラーを作る', () => new GitHubAPIError('エラー', { cause }))
    thenStepSync('元の例外を cause として保持する', () => {
      expect(error.cause).toBe(cause)
    })
  })

  it('PecotError を継承する', async () => {
    await explains('GitHub API のエラー型のテストです。`PecotError` を継承していることを確認します。')
    const message = givenStepSync('メッセージ x がある', () => 'x')
    const error = whenStepSync('GitHub API のエラーを作る', () => new GitHubAPIError(message))
    thenStepSync('PecotError を継承する', () => {
      expect(error).toBeInstanceOf(PecotError)
    })
  })
})

describe('継承', () => {
  it.each<[string, GitHubAPIError]>([
    ['GitHubAuthError', new GitHubAuthError('認証エラー')],
    ['GitHubNotFoundError', new GitHubNotFoundError('リソースが見つかりません')],
  ])('%s は GitHubAPIError を継承し、クラス名を name に持つ', async (name, errorToCheck) => {
    await explains('認証・未検出のエラー型のテストです。どちらも `GitHubAPIError` を継承し、クラス名を `name` に持つことを確認します。')
    const error = givenStepSync(`${name} のエラーがある`, () => errorToCheck)
    const actual = whenStepSync('エラーのクラス名を読み出す', () => error.name)
    thenStepSync('GitHubAPIError を継承し、クラス名を name に持つ', () => {
      expect(error).toBeInstanceOf(GitHubAPIError)
      expect(actual).toBe(name)
    })
  })
})

describe('isClosedByAnotherRequest', () => {
  it.each([
    [422, 'Issue was closed by another request', true],
    [422, 'other', false],
    [404, 'closed by another request', false],
    [422, undefined, false],
  ])('状態 %s・本文 %j の場合は、%s を返す', async (statusCode, responseBody, expected) => {
    await explains('別の要求で閉じられたエラーを判定する関数のテストです。状態コードが 422 で本文に `closed by another request` を含む場合だけ `true` を返し、それ以外は `false` を返すことを確認します。')
    const error = givenStepSync(`状態コード ${String(statusCode)} と本文 ${JSON.stringify(responseBody)} を持つエラーがある`, () => new GitHubAPIError('m', { statusCode, responseBody }))
    const isMatched = whenStepSync('別の要求で閉じられたエラーかどうかを判定する', () => isClosedByAnotherRequest(error))
    thenStepSync(`${String(expected)} を返す`, () => {
      expect(isMatched).toBe(expected)
    })
  })
})

describe('asNotFoundError', () => {
  it('GraphQL の type が NOT_FOUND の GitHubAPIError は、同じ文の GitHubNotFoundError に変換する', async () => {
    await explains('GraphQL のエラーを変換する関数のテストです。`type` が `NOT_FOUND` の `GitHubAPIError` を、同じメッセージの `GitHubNotFoundError` に変換することを確認します。')
    const error = givenStepSync('GraphQL の type が NOT_FOUND のエラーがある', () => new GitHubAPIError('GraphQL query error: x', { errorType: 'NOT_FOUND' }))
    const converted = whenStepSync('エラーを未検出のエラーに変換する', () => asNotFoundError(error))
    thenStepSync('同じメッセージの未検出のエラーを返す', () => {
      expect(converted).toBeInstanceOf(GitHubNotFoundError)
      expect(converted).toMatchObject({ message: 'GraphQL query error: x', errorType: 'NOT_FOUND' })
    })
  })

  it.for([
    { name: 'type が別', error: new GitHubAPIError('e', { errorType: 'FORBIDDEN' }) },
    { name: 'type が無い', error: new GitHubAPIError('e') },
    { name: 'GitHubAPIError でない', error: new PecotError('e') },
  ])('$name の例外は、そのまま返す', async ({ name, error: errorToConvert }) => {
    await explains('GraphQL のエラーを変換する関数のテストです。`type` が別の値の場合や存在しない場合、`GitHubAPIError` でない例外の場合に、変換せずにそのまま返すことを確認します。')
    const error = givenStepSync(`${name} の例外がある`, () => errorToConvert)
    const converted = whenStepSync('例外を未検出のエラーに変換する', () => asNotFoundError(error))
    thenStepSync('同じ例外をそのまま返す', () => {
      expect(converted).toBe(error)
    })
  })
})
