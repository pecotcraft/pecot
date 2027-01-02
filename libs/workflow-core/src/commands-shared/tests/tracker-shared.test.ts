/**
@module-tag component
*/
import { describe, expect, it, vi } from 'vitest'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { TransportFailure } from '../../infra/github/client.js'
import { GitHubAPIError } from '../../infra/github/errors.js'
import { createOutput } from '../output.js'
import { apiErrorDetail, isBodyUnchanged, todayUtc, warnExtraTrackers } from '../tracker-shared.js'

testFeature('PA-ACTION-TRACKER_SYNC')

function warnings(trackerNumber: number | undefined, others: readonly number[]): string {
  const chunks: string[] = []
  const stderr = (text: string): void => {
    chunks.push(text)
  }
  warnExtraTrackers(createOutput(false, { stdout: vi.fn(), stderr }), trackerNumber === undefined ? undefined : { number: trackerNumber, body: '' }, others)
  return chunks.join('')
}

describe('warnExtraTrackers', () => {
  it('ほかに open の Tracker があると、使う番号と残す番号を警告する', async () => {
    await explains('open の Tracker が複数ある場合の警告文のテストです。使う番号（いちばん小さい番号）と、open のまま残す番号を並べた警告文を作成することを確認します。')
    const trackers = givenStepSync('使う Tracker の番号 3 と、ほかの open の Tracker の番号 5 と 8 がある', () => ({ used: 3, others: [5, 8] }))
    const text = whenStepSync('複数の Tracker の警告文を作成する', () => warnings(trackers.used, trackers.others))
    thenStepSync('使う番号 3 と、open のまま残す番号 5 と 8 を並べた警告文を返す', () => {
      expect(text).toBe('warning: multiple open Trackers; using #3 (lowest number) and leaving #5, #8 open\n')
    })
  })

  it('ほかに無いときと、Tracker が無いときは、何も出さない', async () => {
    await explains('open の Tracker が複数ある場合の警告文のテストです。ほかに open の Tracker が無い場合と、Tracker が存在しない場合に、何も出力しないことを確認します。')
    const cases = givenStepSync('ほかに open の Tracker が無い場合と、Tracker が存在しない場合がある', () => ({
      noOthers: { used: 3, others: [] },
      noTracker: { used: undefined, others: [5] },
    }))
    const texts = whenStepSync('それぞれの場合の警告文を作成する', () => ({
      noOthers: warnings(cases.noOthers.used, cases.noOthers.others),
      noTracker: warnings(cases.noTracker.used, cases.noTracker.others),
    }))
    thenStepSync('どちらの場合でも何も出力しない', () => {
      expect(texts.noOthers).toBe('')
      expect(texts.noTracker).toBe('')
    })
  })
})

describe('apiErrorDetail', () => {
  it('API のエラーと通信のエラーなら文を、ほかの例外なら undefined を返す', async () => {
    await explains('例外から API のエラーの文を取り出す `apiErrorDetail` のテストです。GitHub の API のエラーと通信のエラーでは文を返し、ほかの例外では `undefined` を返すことを確認します。')
    const errors = givenStepSync('API のエラーと、通信のエラーと、ほかの例外がある', () => ({
      api: new GitHubAPIError('not found'),
      transport: new TransportFailure('timed out'),
      other: new Error('other'),
    }))
    const details = whenStepSync('それぞれの例外からエラーの文を取り出す', () => ({
      api: apiErrorDetail(errors.api),
      transport: apiErrorDetail(errors.transport),
      other: apiErrorDetail(errors.other),
    }))
    thenStepSync('API のエラーと通信のエラーでは文を返し、ほかの例外では undefined を返す', () => {
      expect(details.api).toBe('not found')
      expect(details.transport).toBe('timed out')
      expect(details.other).toBeUndefined()
    })
  })
})

describe('isBodyUnchanged', () => {
  it('改行を LF にそろえて同じなら、変わっていないとみなす', async () => {
    await explains('Tracker の本文が変わったかを判定する `isBodyUnchanged` のテストです。改行を LF にそろえて同じ場合だけ変わっていないとみなし、本文が無い場合は変わったとみなすことを確認します。')
    const bodies = givenStepSync('改行だけ違う本文・内容の違う本文・空の本文がある', () => ({
      crlf: { current: 'a\nb', other: 'a\r\nb' },
      different: { current: 'a\nb', other: 'a\nc' },
      missing: { current: 'a', other: undefined },
    }))
    const results = whenStepSync('それぞれの本文が変わっていないかを判定する', () => ({
      crlf: isBodyUnchanged(bodies.crlf.current, bodies.crlf.other),
      different: isBodyUnchanged(bodies.different.current, bodies.different.other),
      missing: isBodyUnchanged(bodies.missing.current, bodies.missing.other),
    }))
    thenStepSync('改行をそろえて同じ場合だけ変わっていないとみなし、本文が無い場合は変わったとみなす', () => {
      expect(results.crlf).toBe(true)
      expect(results.different).toBe(false)
      expect(results.missing).toBe(false)
    })
  })
})

describe('todayUtc', () => {
  it('UTC の日付を YYYY-MM-DD で返す', async () => {
    await explains('Tracker に書く日付を作る `todayUtc` のテストです。タイムゾーンの付いた時刻を、UTC の日付の `YYYY-MM-DD` の形で返すことを確認します。')
    const now = givenStepSync('タイムゾーンが -05:00 で 2026-11-26 の 23:30 の時刻がある', () => new Date('2026-11-26T23:30:00-05:00'))
    const today = whenStepSync('UTC の日付を求める', () => todayUtc(now))
    thenStepSync('2026-11-27 を返す', () => {
      expect(today).toBe('2026-11-27')
    })
  })
})
