/**
@module-tag component-integration
*/
// @vitest-environment jsdom
/* eslint-disable unicorn/name-replacements -- jsdom + FakeBrowser/FakePage で convert 全体フローを検証 */
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { defaultExportToPptxOptions, timeouts } from '../../../domain/slidev-to-pptx/config.js'
import { convertSingleSlideWithRetry } from '../slide-worker.js'
import { FakeBrowser, FakePage } from './support/fake-playwright.js'
import { makeLogger } from './support/logger.js'
import { compareStrings } from '../../../domain/_shared/compare-strings.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

describe('convertSingleSlideWithRetry', () => {
  let outDir: string

  beforeAll(async () => {
    outDir = await mkdtemp(path.join(tmpdir(), 'pecotv-slide-worker-'))
  })

  afterAll(async () => {
    await rm(outDir, { recursive: true, force: true })
  })

  beforeEach(() => {
    document.body.innerHTML = '<div class="slidev-page" style="display:block"><span></span></div>'
    vi.stubGlobal('domToPptx', {
      exportToPptx: async () => new Blob([new Uint8Array([1, 2, 3])]),
    })
    // jsdom には document.getAnimations が未実装なので stub する
    document.getAnimations = (): Animation[] => []
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('history ルータの URL を、そのまま開く', async () => {
    await explains('1 つのステップを変換する `convertSingleSlideWithRetry` のテストです。`clicks` のクエリ付きの URL（history ルータ）がそのまま開かれ、結果に工程ごとの所要時間のキーが返ることを確認します。')
    const { page, browser } = givenStepSync('ページを 1 つ持つブラウザがある', () => {
      const page = new FakePage()
      return { page, browser: new FakeBrowser({ pages: [page] }) }
    })
    const result = await whenStep('history ルータの URL のステップを変換する', async () => await convertSingleSlideWithRetry(
      browser.asBrowser(),
      { slideNumber: 5, clickStep: 3, url: 'http://localhost:3002/5?clicks=3' },
      { slidePrefix: 'slide-', libPath: '/lib.js', exportOptions: defaultExportToPptxOptions },
      outDir,
      makeLogger(),
    ))
    thenStepSync('スライド番号が 5 で、clicks=3 付きの URL を開き、全工程の所要時間が記録されている', () => {
      expect(result.step.slideNumber).toBe(5)
      expect(page.gotoCalls[0]?.url).toBe('http://localhost:3002/5?clicks=3')
      // 工程別の所要を同じキーで返す (#1141)
      expect(Object.keys(result.phases ?? {}).toSorted(compareStrings)).toStrictEqual(
        ['convert', 'cssSettle', 'goto', 'iframeLoad', 'inject', 'newPage', 'prerender', 'restore', 'visible'],
      )
    })
  })

  it('hash ルータのフラグメント付きの URL も、そのまま開く', async () => {
    await explains('hash ルータの URL（`#/4?clicks=1`）を渡した場合に、その URL がそのままページで開かれることを確認します。')
    const { page, browser } = givenStepSync('ページを 1 つ持つブラウザがある', () => {
      const page = new FakePage()
      return { page, browser: new FakeBrowser({ pages: [page] }) }
    })
    await whenStep('hash ルータの URL のステップを変換する', async () => {
      await convertSingleSlideWithRetry(
        browser.asBrowser(),
        { slideNumber: 4, clickStep: 1, url: 'http://localhost:3002/#/4?clicks=1' },
        { slidePrefix: 'slide-', libPath: '/lib.js', exportOptions: defaultExportToPptxOptions },
        outDir,
        makeLogger(),
      )
    })
    thenStepSync('フラグメント付きの URL で開いている', () => {
      expect(page.gotoCalls[0]?.url).toBe('http://localhost:3002/#/4?clicks=1')
    })
  })

  it('clickStep が null の場合は、ステップの情報をそのまま結果に含める', async () => {
    await explains('クリック数が `null` のステップを変換した場合のテストです。結果に、渡したクリック数（`null`）がそのまま含まれることを確認します。')
    const browser1 = givenStepSync('ページを 1 つ持つブラウザがある', () => new FakeBrowser({ pages: [new FakePage()] }))
    const r1 = await whenStep('クリック数が null のステップを変換する', async () => await convertSingleSlideWithRetry(
      browser1.asBrowser(),
      { slideNumber: 5, clickStep: null, url: 'http://localhost:3002/5' },
      { slidePrefix: 'slide-', libPath: '/lib.js', exportOptions: defaultExportToPptxOptions },
      outDir,
      makeLogger(),
    ))
    thenStepSync('クリック数が null のまま結果に含まれ、所要時間が 0 以上になる', () => {
      expect(r1.step.clickStep).toBeNull()
      // clickStep null → stepIndex = 5*100 = 500
      expect(r1.elapsed).toBeGreaterThanOrEqual(0)
    })
  })

  it('clickStep が 3 の場合は、ステップの情報をそのまま結果に含める', async () => {
    await explains('クリック数が `3` のステップを変換した場合のテストです。結果に、渡したクリック数（`3`）がそのまま含まれることを確認します。')
    const browser2 = givenStepSync('ページを 1 つ持つブラウザがある', () => new FakeBrowser({ pages: [new FakePage()] }))
    const r2 = await whenStep('クリック数が 3 のステップを変換する', async () => await convertSingleSlideWithRetry(
      browser2.asBrowser(),
      { slideNumber: 5, clickStep: 3, url: 'http://localhost:3002/5?clicks=3' },
      { slidePrefix: 'slide-', libPath: '/lib.js', exportOptions: defaultExportToPptxOptions },
      outDir,
      makeLogger(),
    ))
    thenStepSync('クリック数が 3 のまま結果に含まれている', () => {
      expect(r2.step.clickStep).toBe(3)
    })
  })

  it('1 回目の変換に失敗しても、リトライして 2 回目で成功する', async () => {
    await explains('1 回目の変換が失敗する場合のテストです。待機時間を短縮してリトライし、2 回目で成功して結果を返し、`conversion failed (attempt 1/2)` を含む警告がログに出力されることを確認します。')
    // setTimeout を即時 resolve に差し替え (timeouts.slideRetryDelay = 2000ms を待たないため)
    const realSetTimeout = setTimeout
    givenStepSync('リトライ待ちが即時になっている', () => {
      vi.stubGlobal('setTimeout', (cb: () => void, ms?: number): ReturnType<typeof setTimeout> => {
        // リトライ待ちだけを即時にする（dom-to-pptx 注入の上限タイマー等は実時間のまま）
        if (ms !== timeouts.slideRetryDelay) return realSetTimeout(cb, ms)

        void Promise.try(cb)
        return 0 as unknown as ReturnType<typeof setTimeout>
      })
    })
    try {
      const { browser, logger } = givenStepSync('1 回目に失敗するページがある', () => {
        const page1 = new FakePage()
        page1.waitForFunctionThrows = true // 1 回目は失敗
        const page2 = new FakePage()
        return { browser: new FakeBrowser({ pages: [page1, page2] }), logger: makeLogger() }
      })
      const result = await whenStep('リトライ付きでステップを変換する', async () => await convertSingleSlideWithRetry(
        browser.asBrowser(),
        { slideNumber: 1, clickStep: null, url: 'http://localhost:3002/1' },
        { slidePrefix: 'slide-', libPath: '/lib.js', exportOptions: defaultExportToPptxOptions },
        outDir,
        logger,
      ))
      thenStepSync('スライド番号が 1 で、変換失敗の警告（attempt 1/2）が出ている', () => {
        expect(result.step.slideNumber).toBe(1)
        expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('conversion failed (attempt 1/2)'))
      })
    }
    finally {
      vi.unstubAllGlobals()
    }
  })

  it('すべてのリトライに失敗した場合は、最後のエラーで失敗する', async () => {
    await explains('1 回目と 2 回目のどちらも変換が失敗する場合のテストです。最後のエラー（`waitForFunction timed out`）の例外が発生することを確認します。')
    const realSetTimeout = setTimeout
    givenStepSync('リトライ待ちが即時になっている', () => {
      vi.stubGlobal('setTimeout', (cb: () => void, ms?: number): ReturnType<typeof setTimeout> => {
        // リトライ待ちだけを即時にする（dom-to-pptx 注入の上限タイマー等は実時間のまま）
        if (ms !== timeouts.slideRetryDelay) return realSetTimeout(cb, ms)

        void Promise.try(cb)
        return 0 as unknown as ReturnType<typeof setTimeout>
      })
    })
    try {
      const browser = givenStepSync('2 回とも失敗するページがある', () => {
        const page1 = new FakePage()
        page1.waitForFunctionThrows = true
        const page2 = new FakePage()
        page2.waitForFunctionThrows = true
        return new FakeBrowser({ pages: [page1, page2] })
      })
      const error = await whenStep('リトライ付きでステップを変換する', async () => await rejectionOf(convertSingleSlideWithRetry(
        browser.asBrowser(),
        { slideNumber: 9, clickStep: 2, url: 'http://localhost:3002/9?clicks=2' },
        { slidePrefix: 'slide-', libPath: '/lib.js', exportOptions: defaultExportToPptxOptions },
        outDir,
        makeLogger(),
      )))
      thenStepSync('最後のエラー（waitForFunction timed out）で失敗している', () => {
        expect(error).toEqual(expect.objectContaining({ message: expect.stringContaining('waitForFunction timed out') }))
      })
    }
    finally {
      vi.unstubAllGlobals()
    }
  })
})
