/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { validateS3ListUri } from '../s3-input.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PT-MCP-AWS_S3_LS')

// 結果を URI で引けるようにし、落ちたときの差分に URI を出す。
function validateEach(uris: readonly string[]): Record<string, unknown> {
  return Object.fromEntries(uris.map(uri => [uri, validateS3ListUri(uri)]))
}

function expectEach(uris: readonly string[], expected: unknown): Record<string, unknown> {
  return Object.fromEntries(uris.map(uri => [uri, expected]))
}

describe('validateS3ListUri', () => {
  it('S3 の URI にバケット名だけの場合も prefix を含む場合も、受け付ける', async () => {
    await explains('S3 の一覧の対象を検証する `validateS3ListUri` のテストです。`s3://example-bucket` のようにバケット名だけの URI と、prefix やオブジェクトのキーを含む URI の両方で、エラーを返さないことを確認します。')
    const uris = givenStepSync('バケット名だけの URI と、prefix やキーを含む URI がある', () => ['s3://example-bucket', 's3://example-bucket/prefix/', 's3://example-bucket/prefix/report.json'])
    const results = whenStepSync('それぞれの URI を検証する', () => validateEach(uris))
    thenStepSync('どの URI もエラーを返さない', () => {
      expect(results).toEqual(expectEach(uris, undefined))
    })
  })

  it('バケット名のない s3:// も、バケット一覧の指定として受け付ける', async () => {
    await explains('S3 の一覧の対象を検証する `validateS3ListUri` のテストです。バケット名を含まない `s3://` を渡した場合に、バケット一覧の指定として扱い、エラーを返さないことを確認します。')
    const uri = givenStepSync('バケット名を含まない URI がある', () => 's3://')
    const result = whenStepSync('URI を検証する', () => validateS3ListUri(uri))
    thenStepSync('エラーを返さない', () => {
      expect(result).toBeUndefined()
    })
  })

  it('s3 以外のスキームの URI とローカルパスは、s3:// の形式を示すエラーで拒否する', async () => {
    await explains('S3 の一覧の対象を検証する `validateS3ListUri` のテストです。`/var/data` や `https://example.com/` のように `s3://` で始まらない値を渡した場合に、`s3://` を含むエラーメッセージを返すことを確認します。')
    const uris = givenStepSync('s3:// で始まらない値が 3 つある', () => ['/var/data', 'https://example.com/', 'example-bucket'])
    const results = whenStepSync('それぞれの値を検証する', () => validateEach(uris))
    thenStepSync('どの値も s3:// を含むエラーメッセージを返す', () => {
      expect(results).toEqual(expectEach(uris, expect.stringContaining('s3://')))
    })
  })
})
