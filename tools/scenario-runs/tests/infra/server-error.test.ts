/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { isServerError, retryOnServerError, retryOnServerErrorSync } from '../../src/infra/server-error.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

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
    { case: 'gh が本文の JSON を読み取れない失敗', error: Object.assign(new Error('Command failed: gh api'), { stderr: 'unexpected end of JSON input\n' }), expected: true },
    { case: 'gh が途中で切れた本文を受け取った失敗', error: new Error('gh api POST releases: unexpected EOF'), expected: true },
    { case: 'gh の名前解決の失敗', error: new Error('error connecting to api.github.com'), expected: true },
    { case: 'Get の接続の失敗', error: new Error('Get "https://api.github.com/repos/a/b": EOF'), expected: true },
    { case: 'Post の接続の失敗', error: new Error('gh api POST releases: Post "https://uploads.github.com/repos/a/b/releases/1/assets?name=c": read: connection reset by peer'), expected: true },
    { case: 'Put の接続の失敗', error: new Error('Put "https://api.github.com/repos/a/b/contents/c": EOF'), expected: true },
    { case: 'Patch の接続の失敗', error: new Error('Patch "https://api.github.com/repos/a/b/pulls/1": EOF'), expected: true },
    { case: 'Delete の接続の失敗', error: new Error('Delete "https://api.github.com/repos/a/b": EOF'), expected: true },
    { case: 'GraphQL の一時的なエラー', error: new Error('failed to add a project item: Something went wrong while executing your query on 2026-12-31T16:09:38Z.'), expected: true },
    { case: '公式の MCP が、ボードに Issue のカードが無いときに返すエラー', error: new Error('{"error":"item_not_in_project","name":"a/b#12"}'), expected: true },
    { case: '公式の MCP が、ボードに選択肢が無いときに返すエラー', error: new Error('{"error":"option_not_found","name":"Archived"}'), expected: false },
    { case: 'GraphQL の対象が無いエラー', error: new Error('Could not resolve to a node with the global id of \'PVT_1\'.'), expected: false },
    { case: 'gh の HTTP 422', error: new Error('gh: Validation Failed (HTTP 422)'), expected: false },
    { case: 'gh の HTTP 404', error: Object.assign(new Error('Command failed: gh api'), { stderr: 'gh: Not Found (HTTP 404)' }), expected: false },
    { case: '数字の 500 を含むだけの文', error: new Error('issue 500 is closed'), expected: false },
  ])('$case は $expected を返す', async ({ error, expected }) => {
    await explains('GitHub の一時的なエラーかを判定する関数のテストです。5xx・途中で切れた本文・接続の失敗・GraphQL の処理の失敗と、ボードに Issue のカードが無いエラーだけを、一時的なエラーと判定することを確認します。')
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

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 呼び出しを記録する
function failing(calls: string[], message: string): () => string {
  return () => {
    calls.push('run')
    throw new Error(message)
  }
}

describe('retryOnServerError の完了の確認', () => {
  it('要求が完了した後に 5xx で失敗すると、呼び直さずに、確認した結果を返す', async () => {
    await explains('GitHub の一時的なエラーで呼び直す関数のテストです。要求の完了を確認できた場合に、呼び直さず、確認した結果を返すことを確認します。')
    const calls: string[] = []
    const run = givenStepSync('完了した後に 502 で失敗する処理がある', () => failing(calls, 'gh: Server Error (HTTP 502)'))
    const value = await whenStep('retryOnServerError を呼び出す', () => retryOnServerError(async () => {
      await Promise.resolve()
      return run()
    }, noWait, [10, 20], () => ({ value: 'created' })))
    thenStepSync('1 回だけ呼び、確認した結果を返す', () => {
      expect(value).toBe('created')
      expect(calls).toHaveLength(1)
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

  it('要求が完了した後に 5xx で失敗すると、呼び直さずに、確認した結果を返す', async () => {
    await explains('GitHub の一時的なエラーで呼び直す関数の同期版のテストです。要求の完了を確認できた場合に、呼び直さず、確認した結果を返すことを確認します。')
    const calls: string[] = []
    const run = givenStepSync('完了した後に 502 で失敗する処理がある', () => failing(calls, 'gh: Server Error (HTTP 502)'))
    const value = whenStepSync('retryOnServerErrorSync を呼び出す', () => retryOnServerErrorSync(run, noWaitSync, [10, 20], () => ({ value: 'created' })))
    thenStepSync('1 回だけ呼び、確認した結果を返す', () => {
      expect(value).toBe('created')
      expect(calls).toHaveLength(1)
    })
  })

  it('待つ間に要求の完了を確認できると、呼び直さずに、確認した結果を返す', async () => {
    await explains('GitHub の一時的なエラーで呼び直す関数の同期版のテストです。作成したものが遅れて表示される場合に、呼び直しの直前の確認で完了と判定することを確認します。')
    const calls: string[] = []
    const confirmations = givenStepSync('2 回目の確認で完了と分かる要求がある', () => [undefined, { value: 'created' }])
    const value = whenStepSync('retryOnServerErrorSync を呼び出す', () => retryOnServerErrorSync((): string => {
      calls.push('run')
      throw new Error('gh: Server Error (HTTP 502)')
    }, noWaitSync, [10, 20], () => confirmations.shift()))
    thenStepSync('1 回だけ呼び、確認した結果を返す', () => {
      expect(value).toBe('created')
      expect(calls).toHaveLength(1)
    })
  })

  it('呼び直した要求が 422 で失敗し、要求が完了していると、確認した結果を返す', async () => {
    await explains('GitHub の一時的なエラーで呼び直す関数の同期版のテストです。呼び直した要求で重複のエラーが返った場合に、完了を確認し、その結果を返すことを確認します。')
    const errors = givenStepSync('502 の次に 422 で失敗する処理がある', () => ['gh: Server Error (HTTP 502)', 'gh: Validation Failed (HTTP 422)'])
    const confirmations: ({ value: string } | undefined)[] = [undefined, undefined, { value: 'created' }]
    const value = whenStepSync('retryOnServerErrorSync を呼び出す', () => retryOnServerErrorSync((): string => {
      throw new Error(errors.shift())
    }, noWaitSync, [10, 20], () => confirmations.shift()))
    thenStepSync('確認した結果を返す', () => {
      expect(value).toBe('created')
      expect(errors).toEqual([])
    })
  })

  it('最初の要求が 422 で失敗すると、完了を確認せずに失敗を投げる', async () => {
    await explains('GitHub の一時的なエラーで呼び直す関数の同期版のテストです。最初の要求で一時的でないエラーが返った場合に、前からあるものを完了と判定しないことを確認します。')
    const confirmations: string[] = []
    const run = givenStepSync('422 で失敗する処理がある', () => failing([], 'gh: Validation Failed (HTTP 422)'))
    const message = whenStepSync('retryOnServerErrorSync を呼び出す', () => thrownMessage(() => retryOnServerErrorSync(run, noWaitSync, [10, 20], () => {
      confirmations.push('confirm')
      return { value: 'existing' }
    })))
    thenStepSync('確認せずに、最初の失敗を送出する', () => {
      expect(message).toBe('gh: Validation Failed (HTTP 422)')
      expect(confirmations).toEqual([])
    })
  })

  it('完了の確認が失敗すると、呼び直し、最後に元の要求の失敗を投げる', async () => {
    await explains('GitHub の一時的なエラーで呼び直す関数の同期版のテストです。完了の確認も失敗する場合に、呼び直しを続け、確認ではなく元の要求の失敗を送出することを確認します。')
    const calls: string[] = []
    const run = givenStepSync('いつも 503 で失敗する処理がある', () => failing(calls, 'gh: Server Error (HTTP 503)'))
    const message = whenStepSync('retryOnServerErrorSync を呼び出す', () => thrownMessage(() => retryOnServerErrorSync(run, noWaitSync, [10, 20], () => {
      throw new Error('確認の失敗')
    })))
    thenStepSync('3 回呼び、元の要求の失敗を送出する', () => {
      expect(message).toBe('gh: Server Error (HTTP 503)')
      expect(calls).toHaveLength(3)
    })
  })
})
