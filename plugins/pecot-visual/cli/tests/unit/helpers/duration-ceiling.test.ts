// e2e の ceiling に掛ける倍率（tests/_helpers/duration-ceiling.ts）の契約。

import { afterEach, describe, expect, it, vi } from 'vitest'

import { durationCeilingMs } from '../../_helpers/duration-ceiling.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

// 同期の操作が投げた例外を返す。投げなければ undefined を返す。
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

describe('durationCeilingMs', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('環境変数が設定されていなければ、倍率を 1 倍にする', async () => {
    await explains('e2e の時間の上限に掛ける倍率を求める `durationCeilingMs` のテストです。`PECOTV_E2E_CEILING_SCALE` が設定されていない場合に、渡した 45000 ミリ秒をそのまま返すことを確認します。')
    givenStepSync('倍率の環境変数 PECOTV_E2E_CEILING_SCALE が未設定になっている', () => {
      vi.stubEnv('PECOTV_E2E_CEILING_SCALE', undefined)
    })
    const ceiling = whenStepSync('45000 ミリ秒の上限を求める', () => durationCeilingMs(45_000))
    thenStepSync('上限が 45000 ミリ秒のまま変わらない', () => {
      expect(ceiling).toBe(45_000)
    })
  })

  it('環境変数が空文字なら、倍率を 1 倍にする', async () => {
    await explains('e2e の時間の上限に掛ける倍率を求める `durationCeilingMs` のテストです。`PECOTV_E2E_CEILING_SCALE` が空文字の場合に、渡した 45000 ミリ秒をそのまま返すことを確認します。')
    givenStepSync('倍率の環境変数 PECOTV_E2E_CEILING_SCALE が空文字に設定されている', () => {
      vi.stubEnv('PECOTV_E2E_CEILING_SCALE', '')
    })
    const ceiling = whenStepSync('45000 ミリ秒の上限を求める', () => durationCeilingMs(45_000))
    thenStepSync('上限が 45000 ミリ秒のまま変わらない', () => {
      expect(ceiling).toBe(45_000)
    })
  })

  it('環境変数に 3 を指定すると、倍率を 3 倍にする', async () => {
    await explains('e2e の時間の上限に掛ける倍率を求める `durationCeilingMs` のテストです。`PECOTV_E2E_CEILING_SCALE` が `3` の場合に、45000 ミリ秒を 3 倍の 135000 ミリ秒にして返すことを確認します。')
    givenStepSync('倍率の環境変数 PECOTV_E2E_CEILING_SCALE が 3 に設定されている', () => {
      vi.stubEnv('PECOTV_E2E_CEILING_SCALE', '3')
    })
    const ceiling = whenStepSync('45000 ミリ秒の上限を求める', () => durationCeilingMs(45_000))
    thenStepSync('上限が 3 倍の 135000 ミリ秒になる', () => {
      expect(ceiling).toBe(135_000)
    })
  })

  it('環境変数に下限の 1 と上限の 4 を指定した場合は、どちらも受け付ける', async () => {
    await explains('e2e の時間の上限に掛ける倍率を求める `durationCeilingMs` のテストです。`PECOTV_E2E_CEILING_SCALE` が `1` の場合は 9000 ミリ秒を 9000 ミリ秒のまま、`4` の場合は 130000 ミリ秒を 520000 ミリ秒にして返すことを確認します。')
    const scales = givenStepSync('倍率の下限 1 と上限 4 がある', () => ({ lower: '1', upper: '4' }))
    const { lower, upper } = whenStepSync('下限と上限のそれぞれの倍率で、上限を求める', () => {
      vi.stubEnv('PECOTV_E2E_CEILING_SCALE', scales.lower)
      const lowerCeiling = durationCeilingMs(9000)
      vi.stubEnv('PECOTV_E2E_CEILING_SCALE', scales.upper)
      return { lower: lowerCeiling, upper: durationCeilingMs(130_000) }
    })
    thenStepSync('下限の倍率は 9000 ミリ秒のまま、上限の倍率は 520000 ミリ秒になる', () => {
      expect(lower).toBe(9000)
      expect(upper).toBe(520_000)
    })
  })

  it.each(['0.5', '4.1', 'abc', 'Infinity'])('環境変数に範囲外の値（%s）を指定すると、変数名と値を含むメッセージで例外が発生する', async (value) => {
    await explains('e2e の時間の上限に掛ける倍率を求める `durationCeilingMs` のテストです。`PECOTV_E2E_CEILING_SCALE` に 1 以上 4 以下でない値を指定した場合に、変数名と値、`1 以上 4 以下` を含むメッセージで例外が発生することを確認します。')
    givenStepSync('倍率の環境変数 PECOTV_E2E_CEILING_SCALE が範囲外の値に設定されている', () => {
      vi.stubEnv('PECOTV_E2E_CEILING_SCALE', value)
    })
    const error = whenStepSync('1000 ミリ秒の上限を求める', () => thrownBy(() => durationCeilingMs(1000)))
    thenStepSync('変数名と値、許容する範囲を含むメッセージで例外が発生する', () => {
      expect(error).toHaveProperty('message', expect.stringContaining(`PECOTV_E2E_CEILING_SCALE="${value}"`))
      expect(error).toHaveProperty('message', expect.stringContaining('1 以上 4 以下'))
    })
  })
})
