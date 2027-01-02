/**
@module-tag component
*/
/* eslint-disable unicorn/no-null -- SlideStep.clickStep は未指定を null で表すため、期待結果も null で書く */
import { describe, expect, it } from 'vitest'

import { buildPrintUrl, buildSlideUrl, parseSlideUrl } from '../slide-url.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('buildSlideUrl', () => {
  it('history ルータの場合は、パスにスライド番号を置いた URL を作成する', async () => {
    await explains('スライドの URL を作成する `buildSlideUrl` のテストです。`hash: false` でスライド番号 5 を指定した場合に、`http://localhost:3002/5` が返ることを確認します。')
    const baseUrl = givenStepSync('ベース URL とスライド番号 5 がある', () => 'http://localhost:3002')
    const actual = whenStepSync('history ルータの URL を作る', () => buildSlideUrl(baseUrl, 5, { hash: false }))
    thenStepSync('パスにスライド番号を置いた URL が返る', () => {
      expect(actual).toBe('http://localhost:3002/5')
    })
  })

  it('history ルータの場合は、clicks をクエリに含めた URL を作成する', async () => {
    await explains('スライドの URL を作成する `buildSlideUrl` のテストです。`hash: false` で `clicks: 2` を指定した場合に、`?clicks=2` が付いた URL を返すことを確認します。')
    const baseUrl = givenStepSync('ベース URL・スライド番号 5・clicks 2 がある', () => 'http://localhost:3002')
    const actual = whenStepSync('clicks 付きの history ルータの URL を作る', () => buildSlideUrl(baseUrl, 5, { hash: false, clicks: 2 }))
    thenStepSync('clicks をクエリに含めた URL が返る', () => {
      expect(actual).toBe('http://localhost:3002/5?clicks=2')
    })
  })

  it('hash ルータの場合は、フラグメントにスライド番号を置いた URL を作成する', async () => {
    await explains('スライドの URL を作成する `buildSlideUrl` のテストです。`hash: true` でスライド番号 5 を指定した場合に、`http://localhost:3002/#/5` が返ることを確認します。')
    const baseUrl = givenStepSync('ベース URL とスライド番号 5 がある', () => 'http://localhost:3002')
    const actual = whenStepSync('hash ルータの URL を作る', () => buildSlideUrl(baseUrl, 5, { hash: true }))
    thenStepSync('フラグメントにスライド番号を置いた URL が返る', () => {
      expect(actual).toBe('http://localhost:3002/#/5')
    })
  })

  it('hash ルータの場合は、clicks をフラグメント内のクエリに含めた URL を作成する', async () => {
    await explains('スライドの URL を作成する `buildSlideUrl` のテストです。`hash: true` で `clicks: 1` を指定した場合に、`#/4?clicks=1` の形の URL を返すことを確認します。')
    const baseUrl = givenStepSync('ベース URL・スライド番号 4・clicks 1 がある', () => 'http://localhost:3002')
    const actual = whenStepSync('clicks 付きの hash ルータの URL を作る', () => buildSlideUrl(baseUrl, 4, { hash: true, clicks: 1 }))
    thenStepSync('フラグメント内のクエリに clicks を含めた URL が返る', () => {
      expect(actual).toBe('http://localhost:3002/#/4?clicks=1')
    })
  })

  it('clicks が 0 の場合も、クエリに含める（省略するのは clicks を指定しない場合だけ）', async () => {
    await explains('スライドの URL を作成する `buildSlideUrl` のテストです。`clicks: 0` を指定した場合に、`?clicks=0` が省略されずに URL へ含まれることを確認します。')
    const baseUrl = givenStepSync('ベース URL・スライド番号 4・clicks 0 がある', () => 'http://localhost:3002')
    const actual = whenStepSync('clicks が 0 の hash ルータの URL を作る', () => buildSlideUrl(baseUrl, 4, { hash: true, clicks: 0 }))
    thenStepSync('clicks=0 が省略されない URL が返る', () => {
      expect(actual).toBe('http://localhost:3002/#/4?clicks=0')
    })
  })

  it('baseUrl の末尾にスラッシュがある場合も、スラッシュが重ならない URL を作成する', async () => {
    await explains('スライドの URL を作成する `buildSlideUrl` のテストです。`http://localhost:3002/` を渡した場合に、`hash` の有無にかかわらず、スラッシュが重ならない URL を返すことを確認します。')
    const baseUrl = givenStepSync('末尾にスラッシュのあるベース URL とスライド番号 5 がある', () => 'http://localhost:3002/')
    const actual0 = whenStepSync('hash ルータの URL を作る', () => buildSlideUrl(baseUrl, 5, { hash: true }))
    const actual1 = whenStepSync('history ルータの URL を作る', () => buildSlideUrl(baseUrl, 5, { hash: false }))
    thenStepSync('どちらも、スラッシュの重ならない URL が返る', () => {
      expect(actual0).toBe('http://localhost:3002/#/5')
      expect(actual1).toBe('http://localhost:3002/5')
    })
  })
})

describe('parseSlideUrl', () => {
  it('ルートのパスの URL は、スライド番号 1・clickStep が null として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`http://localhost:3002/` を渡した場合に、`slideNumber` が 1 で、`clickStep` が `null` になることを確認します。')
    const url = givenStepSync('ルートのパスの URL がある', () => 'http://localhost:3002/')
    const actual = whenStepSync('ルートのパスの URL を解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 1 で、clickStep が null になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 1,
        clickStep: null,
        url: 'http://localhost:3002/',
      })
    })
  })

  it('パスが数値の URL は、その数値をスライド番号として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`http://localhost:3002/5` を渡した場合に、`slideNumber` が 5 で、`clickStep` が `null` になることを確認します。')
    const url = givenStepSync('パスが数値 5 の URL がある', () => 'http://localhost:3002/5')
    const actual = whenStepSync('数値のパスの URL を解析する', () => parseSlideUrl(url))
    thenStepSync('パスの数値がスライド番号になり、clickStep が null になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 5,
        clickStep: null,
        url: 'http://localhost:3002/5',
      })
    })
  })

  it('クエリに clicks=N がある URL は、N を clickStep として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/5?clicks=3` を渡した場合に、`slideNumber` が 5 で、`clickStep` が 3 になることを確認します。')
    const url = givenStepSync('クエリに clicks=3 を持つ URL がある', () => 'http://localhost:3002/5?clicks=3')
    const actual = whenStepSync('clicks=3 付きの URL を解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 5 で、clickStep が 3 になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 5,
        clickStep: 3,
        url: 'http://localhost:3002/5?clicks=3',
      })
    })
  })

  it('パスが数値でない URL は、スライド番号 1 として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/foo` のように数値でないパスを渡した場合に、`slideNumber` が 1 になることを確認します。')
    const url = givenStepSync('パスに数値以外を含む URL がある', () => 'http://localhost:3002/foo')
    const result = whenStepSync('数値でないパスの URL を解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 1 になる', () => {
      expect(result.slideNumber).toBe(1)
    })
  })

  it('hash ルータの `#/N` は、N をスライド番号として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/#/5` を渡した場合に、`slideNumber` が 5 で、`clickStep` が `null` になることを確認します。')
    const url = givenStepSync('hash ルータの #/5 の URL がある', () => 'http://localhost:3002/#/5')
    const actual = whenStepSync('hash ルータの #/5 を解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 5 で、clickStep が null になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 5,
        clickStep: null,
        url: 'http://localhost:3002/#/5',
      })
    })
  })

  it('hash ルータの clicks は、フラグメント内のクエリから取得する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/#/4?clicks=1` を渡した場合に、`slideNumber` が 4 で、`clickStep` が 1 になることを確認します。')
    // pathname / searchParams だけを見ると、slide=1 / click=null に潰れる。
    // すると全ステップの stepIndex が衝突する（#971 で起きた不具合）。
    const url = givenStepSync('フラグメント内のクエリに clicks=1 がある hash ルータの URL がある', () => 'http://localhost:3002/#/4?clicks=1')
    const actual = whenStepSync('hash ルータの clicks 付きの URL を解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 4 で、clickStep が 1 になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 4,
        clickStep: 1,
        url: 'http://localhost:3002/#/4?clicks=1',
      })
    })
  })

  it('hash ルータのルート（`#/`）は、スライド番号 1・clickStep が null として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/#/` を渡した場合に、`slideNumber` が 1 で、`clickStep` が `null` になることを確認します。')
    const url = givenStepSync('hash ルータのルートの URL がある', () => 'http://localhost:3002/#/')
    const actual = whenStepSync('hash ルータのルートを解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 1 で、clickStep が null になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 1,
        clickStep: null,
        url: 'http://localhost:3002/#/',
      })
    })
  })

  it('clicks が数値でない場合は、未指定と同じ null として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`clicks=abc` を渡した場合に、`NaN` ではなく `clickStep` が `null` になることを確認します。')
    // NaN を通すと stepIndex が NaN になり `slide-NaN.pptx` を書き出す。
    const url = givenStepSync('clicks が数値でない URL がある', () => 'http://localhost:3002/#/4?clicks=abc')
    const actual = whenStepSync('数値でない clicks の URL を解析する', () => parseSlideUrl(url).clickStep)
    thenStepSync('clickStep が null になる', () => {
      expect(actual).toBeNull()
    })
  })

  it('clicks が空の場合も、null として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`clicks=` のように値が空の場合に、`clickStep` が `null` になることを確認します。')
    const url = givenStepSync('clicks の値が空の URL がある', () => 'http://localhost:3002/#/4?clicks=')
    const actual = whenStepSync('空の clicks の URL を解析する', () => parseSlideUrl(url).clickStep)
    thenStepSync('clickStep が null になる', () => {
      expect(actual).toBeNull()
    })
  })

  it('複数桁のスライド番号と clicks も、解析できる', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/#/12?clicks=3` を渡した場合に、`slideNumber` が 12 で、`clickStep` が 3 になることを確認します。')
    const url = givenStepSync('スライド番号が複数桁で clicks もある URL がある', () => 'http://localhost:3002/#/12?clicks=3')
    const actual = whenStepSync('複数桁の URL を解析する', () => parseSlideUrl(url))
    thenStepSync('スライド番号が 12 で、clickStep が 3 になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 12,
        clickStep: 3,
        url: 'http://localhost:3002/#/12?clicks=3',
      })
    })
  })

  it('clicks が負の値の場合も、そのまま解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`clicks=-1` を渡した場合に、`clickStep` が -1 になることを確認します。')
    const url = givenStepSync('clicks が負の値の URL がある', () => 'http://localhost:3002/#/4?clicks=-1')
    const actual = whenStepSync('負の clicks の URL を解析する', () => parseSlideUrl(url).clickStep)
    thenStepSync('clickStep が -1 になる', () => {
      expect(actual).toBe(-1)
    })
  })

  it('`#/0` の URL は、スライド番号 1 として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。スライド番号が 0 の `/#/0` を渡した場合に、`slideNumber` が 1 になることを確認します。')
    // Slidev のスライド番号は 1 始まりで 0 は存在しない。パース結果 0 をそのまま通すと
    // stepIndex が 0 になり、ルート (`#/`) のステップと衝突する。
    const url = givenStepSync('スライド番号が 0 の URL がある', () => 'http://localhost:3002/#/0')
    const actual = whenStepSync('#/0 の URL を解析する', () => parseSlideUrl(url).slideNumber)
    thenStepSync('スライド番号が 1 になる', () => {
      expect(actual).toBe(1)
    })
  })

  it('`#/` で始まらないフラグメントは、history ルータの URL として解析する', async () => {
    await explains('スライドの URL を解析する `parseSlideUrl` のテストです。`/7?clicks=1#note` を渡した場合に、`slideNumber` が 7 で、`clickStep` が 1 になることを確認します。')
    const url = givenStepSync('#/ で始まらないフラグメントを持つ URL がある', () => 'http://localhost:3002/7?clicks=1#note')
    const actual = whenStepSync('#/ で始まらないフラグメントの URL を解析する', () => parseSlideUrl(url))
    thenStepSync('history ルータの URL として解析され、スライド番号が 7、clickStep が 1 になる', () => {
      expect(actual).toStrictEqual({
        slideNumber: 7,
        clickStep: 1,
        url: 'http://localhost:3002/7?clicks=1#note',
      })
    })
  })
})

describe('buildPrintUrl', () => {
  it('history ルータの場合は、/print に print=clicks を付け、range は付けない', async () => {
    await explains('印刷用の URL を作成する `buildPrintUrl` のテストです。`hash: false` の場合に、`/print?print=clicks` が返り、`range` が含まれないことを確認します。')
    const baseUrl = givenStepSync('ベース URL がある', () => 'http://localhost:3002')
    const actual = whenStepSync('history ルータの印刷用 URL を作る', () => buildPrintUrl(baseUrl, { hash: false }))
    thenStepSync('/print に print=clicks が付き、range は付かない URL を返す', () => {
      expect(actual).toBe('http://localhost:3002/print?print=clicks')
    })
  })

  it('hash ルータの場合は、print=clicks をフラグメントの前に置く', async () => {
    await explains('印刷用の URL を作成する `buildPrintUrl` のテストです。`hash: true` の場合に、`/?print=clicks#/print` のようにクエリがフラグメントの前に置かれることを確認します。')
    const baseUrl = givenStepSync('ベース URL がある', () => 'http://localhost:3002')
    const actual = whenStepSync('hash ルータの印刷用 URL を作る', () => buildPrintUrl(baseUrl, { hash: true }))
    thenStepSync('print=clicks がフラグメントの前に置かれた URL が返る', () => {
      expect(actual).toBe('http://localhost:3002/?print=clicks#/print')
    })
  })

  it('baseUrl の末尾にスラッシュがある場合も、スラッシュが重ならない URL を作成する', async () => {
    await explains('印刷用の URL を作成する `buildPrintUrl` のテストです。末尾にスラッシュのある `baseUrl` を渡した場合に、`hash` の有無にかかわらず、スラッシュが重ならない URL を返すことを確認します。')
    const baseUrls = givenStepSync('末尾にスラッシュのあるベース URL が 2 つある', () => ({ single: 'http://localhost:3002/', double: 'http://localhost:3002//' }))
    const actual0 = whenStepSync('history ルータの印刷用 URL を作る', () => buildPrintUrl(baseUrls.single, { hash: false }))
    const actual1 = whenStepSync('hash ルータの印刷用 URL を作る', () => buildPrintUrl(baseUrls.double, { hash: true }))
    thenStepSync('どちらも、スラッシュの重ならない印刷用 URL が返る', () => {
      expect(actual0).toBe('http://localhost:3002/print?print=clicks')
      expect(actual1).toBe('http://localhost:3002/?print=clicks#/print')
    })
  })
})
