import { describe, expect, it } from 'vitest'

import { isServerError, retryOnServerError, retryOnServerErrorSync } from '../../src/infra/server-error.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

function noWait(): Promise<void> {
  return Promise.resolve()
}

function noWaitSync(): void {
  // テストでは待たない
}

async function rejectedMessage(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
  }
  catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
  throw new Error('例外が送出されませんでした')
}

describe('isServerError', () => {
  it.each([
    { case: 'gh の HTTP 502', error: Object.assign(new Error('Command failed: gh api'), { stderr: 'gh: Server Error (HTTP 502)' }), expected: true },
    { case: 'github-mcp-server の URL の後の 503', error: new Error('GET https://api.github.com/repos/a/b/issues/1: 503  []'), expected: true },
    { case: '502 Bad Gateway の文', error: new Error('502 Bad Gateway'), expected: true },
    { case: 'gh の HTTP 404', error: Object.assign(new Error('Command failed: gh api'), { stderr: 'gh: Not Found (HTTP 404)' }), expected: false },
    { case: '数字の 500 を含むだけの文', error: new Error('issue 500 is closed'), expected: false },
  ])('$case は $expected を返す', async ({ error, expected }) => {
    await explains('GitHub の 5xx の失敗かを判定する関数のテストです。gh と github-mcp-server が出す 5xx の文だけを 5xx と判定することを確認します。')
    const given = givenStepSync('失敗がある', () => error)
    const isServer = whenStepSync('isServerError を呼び出す', () => isServerError(given))
    thenStepSync('判定を返す', () => {
      expect(isServer).toBe(expected)
    })
  })
})

describe('retryOnServerError', () => {
  it('5xx の失敗の後に成功すると、待ってから呼び直した結果を返す', async () => {
    await explains('GitHub の 5xx で呼び直す関数のテストです。1 回目が 5xx で失敗した場合に、待ってから呼び直し、2 回目の結果を返すことを確認します。')
    const outcomes = givenStepSync('1 回目に 502 で失敗する処理がある', () => [Promise.reject(new Error('gh: Server Error (HTTP 502)')), Promise.resolve('ok')])
    const waits: number[] = []
    const value = await whenStep('retryOnServerError を呼び出す', () => retryOnServerError(async () => outcomes.shift() ?? 'none', async (milliseconds) => {
      waits.push(milliseconds)
      await noWait()
    }, [10, 20]))
    thenStepSync('1 回待って 2 回目の結果を返す', () => {
      expect(value).toBe('ok')
      expect(waits).toEqual([10])
    })
  })

  it('5xx でない失敗は、呼び直さずにそのまま投げる', async () => {
    await explains('GitHub の 5xx で呼び直す関数のテストです。5xx でない失敗の場合に、呼び直さずに同じ例外を送出することを確認します。')
    const calls: string[] = []
    const failure = givenStepSync('404 で失敗する処理がある', () => new Error('gh: Not Found (HTTP 404)'))
    const message = await whenStep('retryOnServerError を呼び出す', () => rejectedMessage(retryOnServerError(async () => {
      calls.push('run')
      await noWait()
      throw failure
    }, noWait, [10, 20])))
    thenStepSync('1 回だけ呼び、404 の例外を送出する', () => {
      expect(calls).toHaveLength(1)
      expect(message).toContain('HTTP 404')
    })
  })
})

describe('retryOnServerErrorSync', () => {
  it('5xx が続くと、待つ回数だけ呼び直してから最後の失敗を投げる', async () => {
    await explains('GitHub の 5xx で呼び直す関数の同期版のテストです。5xx が続く場合に、待つ回数だけ呼び直し、最後の失敗を送出することを確認します。')
    const calls: string[] = []
    const status = givenStepSync('いつも 503 で失敗する処理がある', () => 'HTTP 503')
    const message = whenStepSync('retryOnServerErrorSync を呼び出す', () => thrownMessage(() => retryOnServerErrorSync((): string => {
      calls.push('run')
      throw new Error(`gh: Server Error (${status}) ${String(calls.length)}`)
    }, noWaitSync, [10, 20])))
    thenStepSync('3 回呼び、3 回目の失敗を送出する', () => {
      expect(calls).toHaveLength(3)
      expect(message).toContain('(HTTP 503) 3')
    })
  })
})
