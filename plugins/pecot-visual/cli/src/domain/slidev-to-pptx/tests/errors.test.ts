/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { PipelineRuntimeError, PipelineTimeoutError } from '../errors.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('PipelineTimeoutError', () => {
  it('PipelineTimeoutError は、Error と PipelineTimeoutError のどちらの instanceof も真になる', async () => {
    await explains('タイムアウトを表す `PipelineTimeoutError` のテストです。インスタンスを作成した場合に、`Error` のインスタンスでもあり、`PipelineTimeoutError` のインスタンスでもあることを確認します。')
    givenStepSync('待ち時間が 1234 ミリ秒のタイムアウトの条件がある', () => 1234)
    const error = whenStepSync('タイムアウトのエラーを作る', () => new PipelineTimeoutError(1234, { elapsedMs: 1234 }))
    thenStepSync('Error と PipelineTimeoutError のどちらのインスタンスでもある', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(PipelineTimeoutError)
    })
  })

  it('idleTimeoutMs・elapsedMs・lastProgress を保持し、message に含める', async () => {
    await explains('タイムアウトを表す `PipelineTimeoutError` のテストです。3 つの値を渡した場合に、それぞれが保持され、`message` に同じ値を含む文が設定されることを確認します。')
    const options = givenStepSync('待ち時間・経過時間・最後の進捗の 3 つの値がある', () => ({ elapsedMs: 12_345, lastProgress: 'スライド #3 変換完了' }))
    const error = whenStepSync('3 つの値を渡してタイムアウトのエラーを作る', () => new PipelineTimeoutError(5000, options))
    thenStepSync('3 つの値を保持し、message に同じ値を含む', () => {
      expect(error.idleTimeoutMs).toBe(5000)
      expect(error.elapsedMs).toBe(12_345)
      expect(error.lastProgress).toBe('スライド #3 変換完了')
      expect(error.message).toBe('no progress for 5000ms (elapsed 12345ms, last progress: スライド #3 変換完了)')
      expect(error.name).toBe('PipelineTimeoutError')
    })
  })

  it('lastProgress を省略した場合は、スキャン開始前を表す文で message を作成する', async () => {
    await explains('タイムアウトを表す `PipelineTimeoutError` のテストです。`lastProgress` を省略した場合に、`lastProgress` が `undefined` になり、`message` にスキャン開始前を示す文が入ることを確認します。')
    const options = givenStepSync('最後の進捗を省略したタイムアウトの条件がある', () => ({ elapsedMs: 5000 }))
    const error = whenStepSync('最後の進捗を省略してタイムアウトのエラーを作る', () => new PipelineTimeoutError(5000, options))
    thenStepSync('最後の進捗は未設定で、message にスキャン開始前を示す文が入る', () => {
      expect(error.elapsedMs).toBe(5000)
      expect(error.lastProgress).toBeUndefined()
      expect(error.message).toBe('no progress for 5000ms (elapsed 5000ms, last progress: no progress (before the scan started))')
    })
  })

  it('options.errors を渡した場合は、errors として保持する', async () => {
    await explains('タイムアウトを表す `PipelineTimeoutError` のテストです。`options.errors` にエラーの一覧を渡した場合に、同じ内容が `errors` に保持されることを確認します。')
    const errors = givenStepSync('エラーの一覧がある', () => [{ level: 'slide', slideNumber: 2, message: 'worker-failed' }])
    const error = whenStepSync('errors を渡してタイムアウトのエラーを作る', () => new PipelineTimeoutError(5000, { elapsedMs: 5000, errors }))
    thenStepSync('渡した一覧が errors に保持される', () => {
      expect(error.errors).toStrictEqual(errors)
    })
  })

  it('options.errors を省略した場合は、errors が undefined になる', async () => {
    await explains('タイムアウトを表す `PipelineTimeoutError` のテストです。`options.errors` を渡さず `warnings` だけを渡した場合に、`errors` が `undefined` になることを確認します。')
    const warnings = givenStepSync('警告の一覧だけがある', () => ['w'])
    const error = whenStepSync('errors を渡さずにタイムアウトのエラーを作る', () => new PipelineTimeoutError(5000, { elapsedMs: 5000, warnings }))
    thenStepSync('errors が未設定になる', () => {
      expect(error.errors).toBeUndefined()
    })
  })
})

describe('PipelineRuntimeError', () => {
  it('PipelineRuntimeError は、Error と PipelineRuntimeError のどちらの instanceof も真になる', async () => {
    await explains('実行時のエラーを表す `PipelineRuntimeError` のテストです。インスタンスを作成した場合に、`Error` のインスタンスでもあり、`PipelineRuntimeError` のインスタンスでもあることを確認します。')
    const message = givenStepSync('エラーのメッセージ boom がある', () => 'boom')
    const error = whenStepSync('実行時のエラーを作る', () => new PipelineRuntimeError(message))
    thenStepSync('Error と PipelineRuntimeError のどちらのインスタンスでもある', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toBeInstanceOf(PipelineRuntimeError)
    })
  })

  it('message を保持し、name が PipelineRuntimeError になる', async () => {
    await explains('実行時のエラーを表す `PipelineRuntimeError` のテストです。メッセージを渡して作成した場合に、`message` がそのまま保持され、`name` が `PipelineRuntimeError` になることを確認します。')
    const message = givenStepSync('エラーのメッセージ something failed がある', () => 'something failed')
    const error = whenStepSync('メッセージを渡して実行時のエラーを作る', () => new PipelineRuntimeError(message))
    thenStepSync('message が保持され、name が PipelineRuntimeError になる', () => {
      expect(error.message).toBe('something failed')
      expect(error.name).toBe('PipelineRuntimeError')
    })
  })

  it('options.cause を渡した場合は、Error.cause に設定する', async () => {
    await explains('実行時のエラーを表す `PipelineRuntimeError` のテストです。`options.cause` に別の `Error` を渡した場合に、同じオブジェクトが `cause` に設定されることを確認します。')
    const cause = givenStepSync('原因を表す別の Error がある', () => new Error('root cause'))
    const error = whenStepSync('cause を渡して実行時のエラーを作る', () => new PipelineRuntimeError('wrap', { cause }))
    thenStepSync('同じオブジェクトが cause に設定される', () => {
      expect(error.cause).toBe(cause)
    })
  })

  it('options を省略した場合は、cause が undefined になる', async () => {
    await explains('実行時のエラーを表す `PipelineRuntimeError` のテストです。`options` を渡さずに作成した場合は、`cause` が `undefined` になることを確認します。')
    const message = givenStepSync('エラーのメッセージ no cause がある', () => 'no cause')
    const error = whenStepSync('options を渡さずに実行時のエラーを作る', () => new PipelineRuntimeError(message))
    thenStepSync('cause が未設定になる', () => {
      expect(error.cause).toBeUndefined()
    })
  })

  it('options.errors を渡した場合は、errors として保持する', async () => {
    await explains('実行時のエラーを表す `PipelineRuntimeError` のテストです。`options.errors` にエラーの一覧を渡した場合に、同じ内容が `errors` に保持されることを確認します。')
    const errors = givenStepSync('エラーの一覧がある', () => [
      { level: 'slide', slideNumber: 1, message: 'worker-failed' },
      { level: 'element', slideNumber: 1, selector: '.x', message: 'pr-fail' },
    ])
    const error = whenStepSync('errors を渡して実行時のエラーを作る', () => new PipelineRuntimeError('boom', { errors }))
    thenStepSync('渡した一覧が errors に保持される', () => {
      expect(error.errors).toStrictEqual(errors)
    })
  })

  it('options.errors を省略した場合は、errors が undefined になる', async () => {
    await explains('実行時のエラーを表す `PipelineRuntimeError` のテストです。`options.errors` を渡さず `warnings` だけを渡した場合に、`errors` が `undefined` になることを確認します。')
    const warnings = givenStepSync('警告の一覧だけがある', () => ['w'])
    const error = whenStepSync('errors を渡さずに実行時のエラーを作る', () => new PipelineRuntimeError('boom', { warnings }))
    thenStepSync('errors が未設定になる', () => {
      expect(error.errors).toBeUndefined()
    })
  })
})
