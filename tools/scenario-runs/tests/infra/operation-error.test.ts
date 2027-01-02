/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { repeatOnTemporaryError, toolErrorOf } from '../../src/infra/operation-error.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-ALL-RELIABILITY')

const LIMIT = 1000
const TEMPORARY = 'pr-attach stopped: github-api: GitHub API error: 502 (https://github.com/a/b/actions/runs/1)'

interface Calls {
  readonly timeouts: number[]
  readonly call: (timeout: number) => Promise<string | undefined>
  readonly now: () => number
}

// 呼び出すたびに elapsed だけ時刻を進め、errors の順にエラーの文を返す
function callsOf(errors: readonly (string | undefined)[], elapsed = 100): Calls {
  const timeouts: number[] = []
  let time = 0
  return {
    timeouts,
    now: () => time,
    call: (timeout) => {
      const error = errors.at(timeouts.length)
      timeouts.push(timeout)
      time += elapsed
      return Promise.resolve(error)
    },
  }
}

describe('repeatOnTemporaryError', () => {
  it.each([
    { case: '一時的なエラーが 1 回', errors: [TEMPORARY, undefined], timeouts: [1000, 900], expected: undefined },
    { case: '一時的なエラーが 3 回', errors: [TEMPORARY, TEMPORARY, TEMPORARY], timeouts: [1000, 900, 800], expected: TEMPORARY },
    { case: '一時的でないエラーが 1 回', errors: ['render.md is not UTF-8'], timeouts: [1000], expected: 'render.md is not UTF-8' },
    { case: '成功が 1 回', errors: [undefined], timeouts: [1000], expected: undefined },
  ])('$case 返る呼び出しを、残りの時間で 2 回まで繰り返す', async ({ errors, timeouts, expected }) => {
    await explains('ツールの呼び出しを繰り返す関数のテストです。一時的なエラーのときだけ、全体の上限から経過した時間を引いた期限で呼び出すことを確認します。')
    const calls = givenStepSync('結果の決まった呼び出しがある', () => callsOf(errors))
    const result = await whenStep('repeatOnTemporaryError を呼び出す', () => repeatOnTemporaryError(calls.call, error => error, LIMIT, calls.now))
    thenStepSync('決まった回数だけ呼び出し、最後の結果を返す', () => {
      expect(calls.timeouts).toEqual(timeouts)
      expect(result).toBe(expected)
    })
  })

  it('一時的なエラーが返ったときに上限の時間を過ぎていると、呼び出さずにエラーを返す', async () => {
    await explains('ツールの呼び出しを繰り返す関数のテストです。期限の無い呼び出しを開始せず、最後のエラーを返すことを確認します。')
    const calls = givenStepSync('1 回で上限の時間を過ぎる呼び出しがある', () => callsOf([TEMPORARY, undefined], LIMIT))
    const result = await whenStep('repeatOnTemporaryError を呼び出す', () => repeatOnTemporaryError(calls.call, error => error, LIMIT, calls.now))
    thenStepSync('1 回だけ呼び出し、エラーを返す', () => {
      expect(calls.timeouts).toEqual([LIMIT])
      expect(result).toBe(TEMPORARY)
    })
  })
})

describe('toolErrorOf', () => {
  it.each([
    { case: 'エラーの結果', result: { isError: true, content: [{ text: 'pr-attach stopped' }, { text: 'HTTP 502' }, {}] }, expected: 'pr-attach stopped\nHTTP 502\n' },
    { case: '本文の無いエラーの結果', result: { isError: true }, expected: '' },
    { case: '成功の結果', result: { content: [{ text: 'HTTP 502' }] }, expected: undefined },
  ])('$case から、エラーの文だけを取り出す', async ({ result, expected }) => {
    await explains('MCP ツールの結果を読む関数のテストです。エラーの結果の本文だけをつなげ、成功の結果ではエラーの文を返さないことを確認します。')
    const given = givenStepSync('ツールの結果がある', () => result)
    const error = await whenStep('toolErrorOf を呼び出す', () => toolErrorOf(given))
    thenStepSync('エラーの文を返す', () => {
      expect(error).toBe(expected)
    })
  })
})
