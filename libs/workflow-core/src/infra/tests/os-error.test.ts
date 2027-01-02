/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { hasErrorCode, isFileNotFound, OsError, toOsError } from '../os-error.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PW-MCP-COMMON')

function systemError(code: string, message: string, extra: Readonly<Record<string, string>> = {}): Error {
  return Object.assign(new Error(message), { code }, extra)
}

describe('hasErrorCode', () => {
  it('code が E で始まる文字列の Error のとき true、それ以外は false を返す', async () => {
    await explains('システムエラーの判定（`hasErrorCode`）のテストです。`code` が `E` で始まる文字列を持つ `Error` の場合に `true` を返し、`MODULE_NOT_FOUND` や通常の `Error` などの場合に `false` を返すことを確認します。')
    const values = givenStepSync('code が ENOENT・ERR_FS_EISDIR・MODULE_NOT_FOUND のエラーと、通常のエラーと、エラーでない値がある', () => [
      systemError('ENOENT', 'x'),
      systemError('ERR_FS_EISDIR', 'x'),
      systemError('MODULE_NOT_FOUND', 'x'),
      new Error('x'),
      'ENOENT',
      { code: 'ENOENT' },
    ])
    const results = whenStepSync('それぞれの値がシステムエラーかを判定する', () => values.map(value => hasErrorCode(value)))
    thenStepSync('code が E で始まるエラーだけ true を返す', () => {
      expect(results).toEqual([true, true, false, false, false, false])
    })
  })
})

describe('isFileNotFound', () => {
  it('ENOENT のとき true、それ以外は false を返す', async () => {
    await explains('`isFileNotFound` のテストです。`code` が `ENOENT` の場合に `true` を返し、`EACCES` や `undefined` などの場合に `false` を返すことを確認します。')
    const values = givenStepSync('code が ENOENT・EACCES のエラーと、undefined がある', () => [
      systemError('ENOENT', 'x'),
      systemError('EACCES', 'x'),
      undefined,
    ])
    const results = whenStepSync('それぞれの値がファイル未存在のエラーかを判定する', () => values.map(value => isFileNotFound(value)))
    thenStepSync('ENOENT のエラーだけ true を返す', () => {
      expect(results).toEqual([true, false, false])
    })
  })
})

describe('toOsError', () => {
  it('システムエラーを、Python の OSError と同じ文の OsError に変換し、元の例外を cause に保持する', async () => {
    await explains('システムエラーを変換する `toOsError` のテストです。メッセージが Python の `OSError` と同じ形式になり、元の例外が `cause` に保持されることを確認します。')
    const source = givenStepSync('ファイル /x を開けなかった ENOENT のシステムエラーがある', () => systemError('ENOENT', 'ENOENT: no such file or directory, open \'/x\'', { path: '/x' }))
    const converted = whenStepSync('システムエラーを変換する', () => toOsError(source))
    thenStepSync('Python の OSError と同じ文のメッセージを持ち、元の例外を保持する OsError を返す', () => {
      expect(converted).toBeInstanceOf(OsError)
      expect(converted).toMatchObject({ message: '[Errno 2] No such file or directory: \'/x\'', code: 'ENOENT', path: '/x', cause: source })
    })
  })

  it('パスを 2 つ持つシステムエラーは、2 つのパスを -> でつないだ文にする', async () => {
    await explains('`toOsError` のテストです。`path` と `dest` を持つ `EEXIST` のエラーの場合に、メッセージが 2 つのパスを `->` でつないだ形式になることを確認します。')
    const source = givenStepSync('パスを 2 つ持つ EEXIST のシステムエラーがある', () => systemError('EEXIST', 'x', { path: 'a', dest: 'b' }))
    const converted = whenStepSync('パスを 2 つ持つエラーを変換する', () => toOsError(source))
    thenStepSync('2 つのパスを -> でつないだメッセージを返す', () => {
      expect(converted).toMatchObject({ message: '[Errno 17] File exists: \'a\' -> \'b\'' })
    })
  })

  it('errno の対応表に存在しない code の場合は、元の message をそのまま使う', async () => {
    await explains('`toOsError` のテストです。対応表に存在しない `ECONNRESET` のエラーの場合に、元の `message` がそのまま使われることを確認します。')
    const source = givenStepSync('対応表に無い ECONNRESET のシステムエラーがある', () => systemError('ECONNRESET', 'socket hang up'))
    const converted = whenStepSync('対応表に無い code のエラーを変換する', () => toOsError(source))
    thenStepSync('元のメッセージをそのまま使って返す', () => {
      expect(converted).toMatchObject({ message: 'socket hang up', code: 'ECONNRESET' })
    })
  })

  it('システムエラーでなければそのまま返す', async () => {
    await explains('`toOsError` のテストです。システムエラーではない `Error` や文字列の場合に、変換せずに入力をそのまま返すことを確認します。')
    const error = givenStepSync('システムエラーでない通常のエラーがある', () => new Error('x'))
    const results = whenStepSync('システムエラーでない値を変換する', () => [toOsError(error), toOsError('text')])
    thenStepSync('入力と同じ値をそのまま返す', () => {
      expect(results[0]).toBe(error)
      expect(results[1]).toBe('text')
    })
  })
})
