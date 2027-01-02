/**
@module-tag component
*/
// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import { buildOnlySteps, scanSlideSteps } from '../scanner.js'
import { FakePage } from './support/fake-playwright.js'
import { makeLogger } from './support/logger.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_CONVERT')

const HISTORY = { hash: false } as const
const HASH = { hash: true } as const

/**
build 済み Slidev アプリ相当の DOM を作る。FakePage の string evaluate は jsdom の
document をそのまま使うため、readSlidevHasNextFn が実際にこの構造を辿る。
*/
function installSlidevContext(hasNext: boolean): void {
  document.body.innerHTML = '<div id="app"></div>'
  const app = document.querySelector('#app')
  if (!app) throw new Error('#app の生成に失敗')
  Object.assign(app, { __vue_app__: { _context: { provides: { '$$slidev-context': { nav: { hasNext } } } } } })
}

beforeEach(() => {
  document.body.replaceChildren()
})

describe('scanSlideSteps', () => {
  it('nav.hasNext が false の場合は、ArrowRight を押さずに走査を終了する', async () => {
    await explains('スライドのステップを走査する `scanSlideSteps` のテストです。Slidev の `nav.hasNext` が `false` の場合に、`ArrowRight` を押さずに 1 ステップで終了し、終了の理由（`hasNext=false`）がログに出力されることを確認します。')
    const { page, logger } = givenStepSync('hasNext が false の Slidev の DOM とページがある', () => {
      installSlidevContext(false)
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2']
      return { page, logger: makeLogger() }
    })
    const steps = await whenStep('スライドのステップを走査する', async () => await scanSlideSteps(page.asPage(), 10, logger))
    thenStepSync('キーが押されず、ステップが 1 件で、終了理由がログに出ている', () => {
      expect(page.keyboardPresses).toStrictEqual([])
      expect(steps).toHaveLength(1)
      // 正常終端も verbose に残す（走査の早期終了を後から追える一次情報）
      expect(logger.verbose).toHaveBeenCalledWith('  ended at 1 steps: hasNext=false')
    })
  })

  it('page.evaluate が使えないページでも、URL の変化を見て走査する', async () => {
    await explains('`page.evaluate` を使えないページの場合のテストです。`hasNext` を読み取れないため、URL の変化を基準にして 3 ステップを走査し、その終了理由がログに出力されることを確認します。')
    const { withoutEvaluate, logger } = givenStepSync('evaluate を隠したページがある', () => {
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2', 'http://localhost/3']
      // evaluate が無いと、呼び出し時点で TypeError になる。
      // scanner の try/catch が拾って従来の方式へ切り替えることを、メソッドを隠した Page で確かめる。
      const withoutEvaluate = new Proxy(page.asPage(), {
        get: (target, property, receiver) =>
          property === 'evaluate' ? undefined : Reflect.get(target, property, receiver),
      })
      return { withoutEvaluate, logger: makeLogger() }
    })
    const steps = await whenStep('スライドのステップを走査する', async () => await scanSlideSteps(withoutEvaluate, 10, logger))
    thenStepSync('ステップのスライド番号が 1・2・3 で、終了理由がログに出ている', () => {
      expect(steps.map(s => s.slideNumber)).toStrictEqual([1, 2, 3])
      expect(logger.verbose).toHaveBeenCalledWith('  ended at 3 steps: cannot read hasNext and the URL did not change before timeout')
    })
  })

  it('Slidev の context が存在しないページでは、URL の変化を見て走査する', async () => {
    await explains('Slidev の context が存在しないページの場合のテストです。`hasNext` を読み取れないため、URL の変化を基準にして 2 ステップを走査し、その終了理由がログに出力されることを確認します。')
    const { page, logger } = givenStepSync('context の無いページがある', () => {
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2']
      return { page, logger: makeLogger() }
    })
    const steps = await whenStep('スライドのステップを走査する', async () => await scanSlideSteps(page.asPage(), 10, logger))
    thenStepSync('ステップのスライド番号が 1・2 で、終了理由がログに出ている', () => {
      expect(steps.map(s => s.slideNumber)).toStrictEqual([1, 2])
      expect(logger.verbose).toHaveBeenCalledWith('  ended at 2 steps: cannot read hasNext and the URL did not change before timeout')
    })
  })

  it('ArrowRight で URL が変化するたびに、ステップを追加する', async () => {
    await explains('`ArrowRight` を押すたびに URL が変化する場合のテストです。スライドの切り替えとクリックによる切り替えが、それぞれ別のステップとして 4 件記録され、`scanned 4 steps` がログに出力されることを確認します。')
    const { page, logger } = givenStepSync('URL が変化するページがある', () => {
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2', 'http://localhost/2?clicks=1', 'http://localhost/3']
      return { page, logger: makeLogger() }
    })
    const steps = await whenStep('スライドのステップを走査する', async () => await scanSlideSteps(page.asPage(), 10, logger))
    thenStepSync('ステップが 4 件で、スライド番号とクリック数が順に並び、件数がログに出ている', () => {
      expect(steps).toHaveLength(4)
      expect(steps[0]?.slideNumber).toBe(1)
      expect(steps[1]?.slideNumber).toBe(2)
      expect(steps[2]?.clickStep).toBe(1)
      expect(steps[3]?.slideNumber).toBe(3)
      expect(logger.info).toHaveBeenCalledWith('scanned 4 steps')
    })
  })

  it('onProgress は、ステップを 1 つ検出するごとに呼ばれる', async () => {
    await explains('進捗を報告する `onProgress` のテストです。3 つのステップを検出した場合に、`scan: step 1 detected` から `scan: step 3 detected` までのラベルが順に報告されることを確認します。')
    const page = givenStepSync('URL が 2 回変化するページがある', () => {
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2', 'http://localhost/3']
      return page
    })
    const labels: string[] = []
    const steps = await whenStep('進捗を受け取りながら走査する', async () => await scanSlideSteps(page.asPage(), 10, makeLogger(), (label) => { labels.push(label) }))
    thenStepSync('ステップが 3 件で、進捗のラベルが 3 件分出ている', () => {
      expect(steps).toHaveLength(3)
      expect(labels).toStrictEqual([
        'scan: step 1 detected',
        'scan: step 2 detected',
        'scan: step 3 detected',
      ])
    })
  })

  it('URL が変化しなくなった場合は、走査を終了する', async () => {
    await explains('`ArrowRight` を押しても URL が変化しなくなった場合のテストです。走査が終了し、検出したステップが 1 件か 2 件になることを確認します。')
    const { page, logger } = givenStepSync('URL が変化しなくなるページがある', () => {
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2'] // 1 step だけ
      page.waitForUrlResolves = false // 2 step 目以降は変化なし
      return { page, logger: makeLogger() }
    })
    const steps = await whenStep('スライドのステップを走査する', async () => await scanSlideSteps(page.asPage(), 10, logger))
    thenStepSync('ステップが 1 件以上 2 件以下になる', () => {
      // 最初の URL は parseSlideUrl で push、ArrowRight で 1 件 → URL 変化なしで終了
      expect(steps.length).toBeGreaterThanOrEqual(1)
      expect(steps.length).toBeLessThanOrEqual(2)
    })
  })

  it('ステップ数が maxSteps に達した場合は、走査を停止する', async () => {
    await explains('最大ステップ数（`maxSteps`）を 2 にした場合のテストです。URL がさらに変化しても、検出するステップが 2 件で止まることを確認します。')
    const { page, logger } = givenStepSync('URL が何度も変化するページがある', () => {
      const page = new FakePage({ url: 'http://localhost/1' })
      page.urlQueue = ['http://localhost/2', 'http://localhost/3', 'http://localhost/4', 'http://localhost/5']
      return { page, logger: makeLogger() }
    })
    const steps = await whenStep('最大ステップ数 2 で走査する', async () => await scanSlideSteps(page.asPage(), 2, logger))
    thenStepSync('ステップが 2 件になる', () => {
      expect(steps).toHaveLength(2)
    })
  })

  it('hash ルータの URL でも、スライド番号とクリック数を区別して解析する', async () => {
    await explains('hash ルータの URL（`#/2?clicks=1` など）を走査する場合のテストです。スライド番号とクリック数が区別され、すべてのステップが別々に記録されることを確認します。')
    // 失敗すると、全ステップが slide 1 / click null になり、stepIndex が衝突する (#971)。
    const page = givenStepSync('hash ルータの URL が変化するページがある', () => {
      const page = new FakePage({ url: 'http://localhost:3002/#/1' })
      page.urlQueue = [
        'http://localhost:3002/#/2',
        'http://localhost:3002/#/2?clicks=1',
        'http://localhost:3002/#/3',
      ]
      return page
    })
    const steps = await whenStep('スライドのステップを走査する', async () => await scanSlideSteps(page.asPage(), 10, makeLogger()))
    thenStepSync('ステップが（1-null）（2-null）（2-1）（3-null）の順になっている', () => {
      expect(steps.map(s => [s.slideNumber, s.clickStep])).toStrictEqual([
        [1, null],
        [2, null],
        [2, 1],
        [3, null],
      ])
    })
  })
})

describe('buildOnlySteps', () => {
  it('click に 1 以上を指定した場合は、clicks クエリ付きの URL で 1 ステップを返す', async () => {
    await explains('特定のスライドだけを変換するためのステップを作成する `buildOnlySteps` のテストです。スライド 5 のクリック 3 を指定すると、`clicks=3` のクエリ付きの URL を持つステップが 1 つ返ることを確認します。')
    const only = givenStepSync('スライド 5 のクリック 3 のステップがある', () => ({ slide: 5, click: 3 }))
    const steps = await whenStep('指定したスライドとクリックのステップを作成する', async () => await buildOnlySteps(only, 'http://localhost:3002', HISTORY))
    thenStepSync('ステップが slide 5・clickStep 3 の URL 付き 1 件になっている', () => {
      expect(steps).toStrictEqual([{
        slideNumber: 5,
        clickStep: 3,
        url: 'http://localhost:3002/5?clicks=3',
      }])
    })
  })

  it('hash ルータで click を指定した場合は、フラグメントの中にクエリを付けた URL を作成する', async () => {
    await explains('hash ルータで、スライド 5 のクリック 3 を指定した場合のテストです。URL が `#/5?clicks=3` の形（フラグメントの中のクエリ）になることを確認します。')
    const only = givenStepSync('hash ルータでスライド 5 のクリック 3 のステップがある', () => ({ slide: 5, click: 3 }))
    const steps = await whenStep('指定したスライドとクリックのステップを作成する', async () => await buildOnlySteps(only, 'http://localhost:3002', HASH))
    thenStepSync('URL がフラグメント内に clicks を持っている', () => {
      expect(steps[0]?.url).toBe('http://localhost:3002/#/5?clicks=3')
    })
  })

  it('click が 0 の場合は、クエリを付けずに 1 ステップを返す', async () => {
    await explains('クリック数に 0 を指定した場合のテストです。`clicks` のクエリが付かない URL（`/7`）で 1 ステップが返ることを確認します。')
    const only = givenStepSync('スライド 7 のクリック 0 のステップがある', () => ({ slide: 7, click: 0 }))
    const steps = await whenStep('指定したスライドとクリックのステップを作成する', async () => await buildOnlySteps(only, 'http://localhost:3002', HISTORY))
    thenStepSync('URL に clicks が付いていない', () => {
      expect(steps[0]?.url).toBe('http://localhost:3002/7')
    })
  })

  it('click が null でページを渡さない場合は、1 ステップだけを返す', async () => {
    await explains('クリック数が `null` で、走査用のページを渡さない場合のテストです。スライド 4 の 1 ステップ（クリック数 `null`）だけが返ることを確認します。')
    const only = givenStepSync('ページを渡さずスライド 4 のステップがある', () => ({ slide: 4, click: null }))
    const steps = await whenStep('指定したスライドとクリックのステップを作成する', async () => await buildOnlySteps(only, 'http://localhost:3002', HISTORY))
    thenStepSync('ステップが slide 4・clickStep なしの URL 付き 1 件になっている', () => {
      expect(steps).toStrictEqual([{
        slideNumber: 4,
        clickStep: null,
        url: 'http://localhost:3002/4',
      }])
    })
  })

  it('hash ルータで click が null でページを渡さない場合は、フラグメント付きの URL を返す', async () => {
    await explains('hash ルータで、クリック数が `null` かつ走査用のページを渡さない場合のテストです。URL が `#/4` の形（フラグメント付き）になることを確認します。')
    const only = givenStepSync('hash ルータでページを渡さずスライド 4 のステップがある', () => ({ slide: 4, click: null }))
    const steps = await whenStep('指定したスライドとクリックのステップを作成する', async () => await buildOnlySteps(only, 'http://localhost:3002', HASH))
    thenStepSync('URL にフラグメントが付いている', () => {
      expect(steps[0]?.url).toBe('http://localhost:3002/#/4')
    })
  })

  it('click が null でページを渡した場合は、ArrowRight でクリックのステップを収集する', async () => {
    await explains('クリック数が `null` で、走査用のページを渡した場合のテストです。スライド 5 が存在する場合に、`ArrowRight` でクリックごとのステップが収集され、すべてスライド 5 のステップになり、ログにも出力されることを確認します。')
    const { page, logger } = givenStepSync('スライド 5 の DOM とクリックで変化するページがある', () => {
      const page = new FakePage({ url: 'http://localhost:3002/5' })
      page.urlQueue = [
        'http://localhost:3002/5?clicks=1',
        'http://localhost:3002/5?clicks=2',
        'http://localhost:3002/6', // slide 番号が変わる→ループ終了
      ]
      // querySelector('.slidev-page-5') が non-null を返すよう DOM を整える
      document.body.innerHTML = '<div class="slidev-page-5">slide 5</div>'
      return { page, logger: makeLogger() }
    })

    const steps = await whenStep('ページを渡してスライド 5 のステップを収集する', async () => await buildOnlySteps({ slide: 5, click: null }, 'http://localhost:3002', HISTORY, page.asPage(), logger))
    thenStepSync('ステップが 1 件以上あり、すべて slide 5 で、その旨がログに出ている', () => {
      expect(steps.length).toBeGreaterThanOrEqual(1)
      expect(steps.every(s => s.slideNumber === 5)).toBe(true)
      expect(logger.info).toHaveBeenCalledWith(expect.stringContaining('of slide 5'))
    })
  })

  it('hash ルータで click が null でページを渡した場合は、フラグメントの URL でクリックのステップを収集する', async () => {
    await explains('hash ルータで、クリック数が `null` かつ走査用のページを渡した場合のテストです。ページが `#/4` の URL で開かれ、スライド 4 のクリックなしとクリック 1 の 2 ステップが収集されることを確認します。')
    const page = givenStepSync('スライド 4 の DOM と hash ルータのページがある', () => {
      const page = new FakePage({ url: 'http://localhost:3002/#/4' })
      page.urlQueue = [
        'http://localhost:3002/#/4?clicks=1',
        'http://localhost:3002/#/5', // slide 番号が変わる→ループ終了
      ]
      document.body.innerHTML = '<div class="slidev-page-4">slide 4</div>'
      return page
    })

    const steps = await whenStep('hash ルータでスライド 4 のステップを収集する', async () => await buildOnlySteps({ slide: 4, click: null }, 'http://localhost:3002', HASH, page.asPage()))
    thenStepSync('ハッシュ付きの URL を開き、ステップが（4, null）（4, 1）になっている', () => {
      expect(page.gotoCalls[0]?.url).toBe('http://localhost:3002/#/4')
      expect(steps.map(s => [s.slideNumber, s.clickStep])).toStrictEqual([[4, null], [4, 1]])
    })
  })

  it('スライドが DOM に存在しない場合は、例外が発生する', async () => {
    await explains('指定したスライドが DOM に存在しない場合のテストです。`Slide 99 not found` を含むメッセージの例外が発生することを確認します。')
    const page = givenStepSync('スライドの無い DOM とページがある', () => {
      const page = new FakePage({ url: 'http://localhost:3002/99' })
      document.body.replaceChildren()
      return page
    })
    const rejected = await whenStep('存在しないスライド 99 のステップを収集する', async () => await rejectionOf(buildOnlySteps({ slide: 99, click: null }, 'http://localhost:3002', HISTORY, page.asPage())))
    thenStepSync('Slide 99 not found を含む例外が発生する', () => {
      expect(rejected).toBeInstanceOf(Error)
      expect((rejected as Error).message).toContain('Slide 99 not found')
    })
  })

  it('logger を省略した場合も、ステップを返す', async () => {
    await explains('`logger` を省略した場合のテストです。ログを出力せずに、スライド 3 のステップが返ることを確認します。')
    const page = givenStepSync('スライド 3 の DOM とページがある', () => {
      const page = new FakePage({ url: 'http://localhost:3002/3' })
      page.urlQueue = ['http://localhost:3002/4'] // 1 ArrowRight で別スライドに
      document.body.innerHTML = '<div class="slidev-page-3">slide 3</div>'
      return page
    })
    const steps = await whenStep('logger を省略してスライド 3 のステップを収集する', async () => await buildOnlySteps({ slide: 3, click: null }, 'http://localhost:3002', HISTORY, page.asPage()))
    thenStepSync('先頭のステップのスライド番号が 3 になっている', () => {
      expect(steps[0]?.slideNumber).toBe(3)
    })
  })
})
