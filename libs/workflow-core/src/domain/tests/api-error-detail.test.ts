/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { describeApiError } from '../api-error-detail.js'

testFeature('WORKFLOW_CORE-LIBRARY-GITHUB_CLIENT')

describe('describeApiError', () => {
  it('レスポンスの本文が存在しない場合は、message をそのまま返す', async () => {
    await explains('API のエラーの説明を作成する関数（`describeApiError`）のテストです。レスポンスの本文が存在しない場合や `undefined` の場合に、`message` をそのまま返すことを確認します。')
    const errors = givenStepSync('レスポンスの本文を持たないエラーと、本文が undefined のエラーがある', () => [
      { message: 'GitHub API error: 500' },
      { message: 'GitHub API error: 500', responseBody: undefined },
    ])
    const results = whenStepSync('それぞれのエラーの説明を作る', () => errors.map(error => describeApiError(error)))
    thenStepSync('どちらも message をそのまま返す', () => {
      expect(results).toEqual(['GitHub API error: 500', 'GitHub API error: 500'])
    })
  })

  it('レスポンスの本文が JSON でない場合は、message をそのまま返す', async () => {
    await explains('レスポンスの本文が HTML など JSON ではない場合のテストです。本文を使わず、`message` をそのまま返すことを確認します。')
    const error = givenStepSync('本文が HTML のエラーがある', () => ({ message: 'GitHub API error: 502', responseBody: '<html>bad gateway</html>' }))
    const result = whenStepSync('エラーの説明を作る', () => describeApiError(error))
    thenStepSync('message をそのまま返す', () => {
      expect(result).toBe('GitHub API error: 502')
    })
  })

  it('レスポンスの本文に message がある場合は、エラーの message の後ろに追加する', async () => {
    await explains('レスポンスの本文が JSON で `message` を持つ場合のテストです。エラーの `message` の後ろに、本文の `message` を空白で区切って追加することを確認します。')
    const error = givenStepSync('本文が message を持つ JSON のエラーがある', () => ({ message: 'access denied', responseBody: '{"message":"Forbidden"}' }))
    const result = whenStepSync('エラーの説明を作る', () => describeApiError(error))
    thenStepSync('エラーの message の後ろに本文の message を追加して返す', () => {
      expect(result).toBe('access denied Forbidden')
    })
  })

  it('errors[].message も追加し、前後の空白を取り除く', async () => {
    await explains('レスポンスの本文が `message` と `errors` の配列を持つ場合のテストです。それぞれの `message` を前後の空白を取り除いて順に追加し、`message` を持たない要素は無視することを確認します。')
    const body = givenStepSync('message と errors の配列を持つ JSON の本文がある', () => '{"message":" Validation Failed ","errors":[{"message":"first"},{"code":"x"},{"message":"second "}]}')
    const result = whenStepSync('エラーの説明を作る', () => describeApiError({ message: 'GitHub API error: 422', responseBody: body }))
    thenStepSync('空白を取り除いた message を順に追加して返す', () => {
      expect(result).toBe('GitHub API error: 422 Validation Failed first second')
    })
  })

  it('本文の message が空白だけの場合は、何も追加しない', async () => {
    await explains('本文の `message` が空白だけの場合のテストです。何も追加せず、エラーの `message` をそのまま返すことを確認します。')
    const error = givenStepSync('本文の message が空白だけのエラーがある', () => ({ message: 'x', responseBody: '{"message":"  "}' }))
    const result = whenStepSync('エラーの説明を作る', () => describeApiError(error))
    thenStepSync('何も追加せず message をそのまま返す', () => {
      expect(result).toBe('x')
    })
  })
})
