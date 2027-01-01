// 旧 lib 由来の Playwright 処理を踏襲するため、次の規則を本ファイル内で無効化する。
/* eslint-disable unicorn/name-replacements, unicorn/no-null, unicorn/import-style */
/* eslint-disable unicorn/no-typeof-undefined, unicorn/prefer-code-point, no-restricted-syntax */
/* eslint-disable security/detect-non-literal-fs-filename, security/detect-object-injection */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */
/* eslint-disable @typescript-eslint/prefer-optional-chain */
/* eslint-disable @typescript-eslint/no-unnecessary-condition */
/* eslint-disable unicorn/dom-node-dataset -- 走査対象は dataset を持たない Element */
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import type { Page } from 'playwright'

import { timeouts, type ExportToPptxOptions } from '../../domain/slidev-to-pptx/config.js'
import { errorMessage } from '../../domain/slidev-to-pptx/error-utils.js'
import type { Logger } from '../../domain/slidev-to-pptx/logger.js'
import { slideVisibleFunctionSource } from '../../domain/slidev-to-pptx/visibility.js'
import { readSlidesTitleFromFile } from './slides-title-reader.js'

/**
dom-to-pptx 2.1.1 の `src/animations/css-parser.js` の `ENTRANCE_NAMES` と `EXIT_NAMES` の写し。
dom-to-pptx の版を上げるときは比較して反映する。反映しないと、クラス名で指定したアニメーションが PPTX から失われる。
*/
const knownAnimationNames: readonly string[] = [
  // ENTRANCE_NAMES
  'fade-in',
  'appear',
  'zoom-in',
  'fly-in',
  'wipe-in',
  'split-in',
  'wheel',
  'bounce-in',
  'checkerboard-in',
  'random-bars-in',
  'rise-up',
  'swivel-in',
  'drop-in',
  'fly-in-left',
  'fly-in-right',
  'fly-in-top',
  'fly-in-bottom',
  // EXIT_NAMES
  'fade-out',
  'disappear',
  'zoom-out',
  'fly-out',
  'wipe-out',
  'split-out',
  'wheel-out',
  'bounce-out',
  'checkerboard-out',
  'random-bars-out',
  'swivel-out',
  'drop-out',
  'fly-out-left',
  'fly-out-right',
  'fly-out-top',
  'fly-out-bottom',
]

/**
slides.md の frontmatter から title を読み取る。取得できない場合は null。
ファイル読取 + title 抽出は、共通ヘルパー readSlidesTitleFromFile に委譲する。
ここでは、読取失敗時の warn と自契約 (undefined → null 写像) のみを担う。
*/
export async function readSlidesTitle(presDir: string, logger: Logger): Promise<string | null> {
  const slidesPath = join(presDir, 'slides.md')
  const title = await readSlidesTitleFromFile(slidesPath, (error) => {
    logger.warn(`skipped reading slides.md: ${slidesPath}: ${errorMessage(error)}`)
  })
  return title ?? null
}

/**
dom-to-pptx ライブラリをページに注入する。
addScriptTag は script の実行まで待つため、定義の確認は直後の 1 回で足りる。
注入と確認の全体を、Node 側で `timeouts.domToPptxInject` に収める。
ページが応答しないと addScriptTag / evaluate が返らないため、Playwright の待ちに上限を委ねない。
*/
export async function injectDomToPptx(page: Readonly<Page>, libPath: string): Promise<void> {
  let timer: NodeJS.Timeout | undefined
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`dom-to-pptx injection did not finish within ${(timeouts.domToPptxInject / 1000).toString()} s`))
    }, timeouts.domToPptxInject)
  })
  const isDomToPptxInjected = async (): Promise<boolean> => {
    await page.addScriptTag({ path: libPath })
    return page.evaluate(() => typeof (globalThis.window as unknown as { domToPptx?: unknown }).domToPptx !== 'undefined')
  }
  try {
    const isDefined = await Promise.race([isDomToPptxInjected(), timedOut])
    if (!isDefined) {
      throw new Error('dom-to-pptx was injected but window.domToPptx is not defined (an exception in the script, or it was registered through AMD define)')
    }
  }
  finally {
    clearTimeout(timer)
  }
}

export interface ConvertSlideResult {
  readonly pptxPath: string
  readonly letterSpacingMap: Readonly<Record<string, { letterSpacing: string, fontSize: string }>>
  readonly hrefMap: Readonly<Record<string, string>>
  /**
  当該ステップのスライドが明示指定のアニメーションを持つか（#1070 の判定結果）
  */
  readonly hasExplicitAnimation: boolean
}

export interface ConvertSlideOptions {
  /**
  変換する `.slidev-page` のセレクタ。省略すると、最初に表示されている `.slidev-page` を変換する。
  すべてのスライドを同時に表示する print のページでは、必ず指定する。
  */
  readonly targetSelector?: string
}

export async function convertSlide(
  page: Readonly<Page>,
  slideNum: number,
  slidePrefix: string,
  slidesDir: string,
  logger: Logger,
  exportOptions: Readonly<ExportToPptxOptions>,
  options: Readonly<ConvertSlideOptions> = {},
): Promise<ConvertSlideResult> {
  logger.debug(`  DOM to PPTX conversion started: slideNum=${slideNum.toString()}`)
  const targetSelector = options.targetSelector ?? null
  const { pptxData, letterSpacingMap, hasExplicitAnimation } = await page.evaluate(async ({ slideNum: slideNumInner, prefix, visibleFn, exportOptions: exportOptionsInner, knownNames, targetSel }) => {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    const isVisible = new Function('return ' + visibleFn)() as (el: Element) => boolean
    let slide: Element | null = null
    if (targetSel === null) {
      for (const s of globalThis.document.querySelectorAll('.slidev-page')) {
        if (isVisible(s)) {
          slide = s
          break
        }
      }
    }
    else {
      slide = globalThis.document.querySelector(targetSel)
    }

    if (!slide) {
      throw new Error(targetSel === null
        ? `slide #${slideNumInner.toString()}: no visible slide found`
        : `slide #${slideNumInner.toString()}: target slide not found: ${targetSel}`)
    }

    const letterSpacingMap: Record<string, { letterSpacing: string, fontSize: string }> = {}
    // NodeFilter.SHOW_TEXT。ブラウザ側のグローバル NodeFilter は isolated-functions に未定義と判定されるため値で書く。
    const SHOW_TEXT = 4
    const walker = globalThis.document.createTreeWalker(slide, SHOW_TEXT)

    let node: Node | null
    while ((node = walker.nextNode())) {
      const text = (node.textContent ?? '').trim()
      if (!text) continue

      const parent = node.parentElement
      if (!parent) continue

      const style = globalThis.getComputedStyle(parent)
      const letterSpacing = style.letterSpacing
      const fontSize = style.fontSize

      if (letterSpacing !== 'normal' && letterSpacing !== '0px') {
        letterSpacingMap[text] = { letterSpacing, fontSize }
      }
    }

    // dom-to-pptx の parseAnimation と同じ順に名前を探し、スライドに明示のアニメーションがあるかを判定する（#1070）。
    // computed の animation-name は、テーマの装飾の CSS アニメーションも含むので、判定に使用しない
    const attributeSelector = '[data-pptx-animation], [data-pptx-animation-type]'
    const attributeName = (element: Element): string => {
      const direct = (element.getAttribute('data-pptx-animation') ?? '').trim().toLowerCase()
      return direct === '' ? (element.getAttribute('data-pptx-animation-type') ?? '').trim().toLowerCase() : direct
    }

    // 属性の分岐とクラスの分岐は、querySelector で安価に判定できるので先に済ませる。
    // computed style の全要素走査はカスタムプロパティの分岐だけに絞り、マーカー無しの既定ケースの費用を下げる。
    const attributeElements = [
      ...(slide.matches(attributeSelector) ? [slide] : []),
      ...slide.querySelectorAll(attributeSelector),
    ]
    let hasExplicitAnimation = attributeElements.some((element) => {
      const name = attributeName(element)
      return name !== '' && name !== 'none'
    })

    if (!hasExplicitAnimation) {
      const classSelector = knownNames.map(name => `.${name}`).join(', ')
      hasExplicitAnimation = slide.matches(classSelector) || slide.querySelector(classSelector) !== null
    }

    if (!hasExplicitAnimation) {
      for (const element of [slide, ...slide.querySelectorAll('*')]) {
        // ここに到達する時点で属性値があれば `none`。上流はその要素のカスタムプロパティを見ない
        if (attributeName(element) !== '') continue
        const elementStyle = globalThis.getComputedStyle(element)
        const customName = [
          elementStyle.getPropertyValue('--pptx-animation-name'),
          elementStyle.getPropertyValue('--pptx-animation'),
        ].map(value => value.trim().toLowerCase()).find(value => value !== '') ?? ''
        if (customName !== '' && customName !== 'none') {
          hasExplicitAnimation = true
          break
        }
      }
    }

    // foreignObject のある SVG を http の URL から canvas に描画すると、toDataURL が失敗し、
    // dom-to-pptx の変換が完了しない。data: の URL の SVG では失敗しない（#1879）
    const inlineImage = async (url: string, imageType = /^image\/svg\+xml\s*(?:;|$)/): Promise<string> => {
      if (url === '' || url.startsWith('data:')) return url
      try {
        const response = await fetch(url)
        const image = await response.blob()
        if (!response.ok || !imageType.test(image.type)) return url
        const dataUrl = await new Promise<string>((resolve, reject) => {
          // eslint-disable-next-line unicorn/isolated-functions -- ページのグローバル
          const reader = new FileReader()
          reader.addEventListener('load', () => {
            resolve(reader.result as string)
          })
          reader.addEventListener('error', () => {
            reject(new Error(`failed to read ${url}`))
          })
          reader.readAsDataURL(image)
        })
        return dataUrl + new URL(url, globalThis.document.baseURI).hash
      }
      catch {
        return url
      }
    }
    for (const image of slide.querySelectorAll('img')) {
      const source = await inlineImage(image.src)
      if (source === image.src) continue
      image.src = source
      try {
        await image.decode()
      }
      catch {
        // 読み込めない画像は、dom-to-pptx が PPTX から除く
      }
    }
    // dom-to-pptx は、グラデーションと画像を重ねた背景の変換に失敗するか、グラデーションを PPTX に含めない。
    // ブラウザが描画した背景と同じ 1 つの SVG の画像に置き換える（#1893）
    const flattenBackground = (element: HTMLElement, style: CSSStyleDeclaration, layers: string): void => {
      const copy = globalThis.document.createElement('div')
      // element.style に代入すると、shorthand への直列化が background-size などの値を失う
      copy.setAttribute('style', [
        ...[...style].filter(name => /^(?:background|border|padding)-/.test(name)).map(name => `${name}: ${style.getPropertyValue(name)}`),
        `background-image: ${layers}`,
        'box-sizing: border-box',
        `width: ${element.offsetWidth.toString()}px`,
        `height: ${element.offsetHeight.toString()}px`,
      ].join('; '))
      // eslint-disable-next-line unicorn/isolated-functions -- ページのグローバル
      const html = new XMLSerializer().serializeToString(copy)
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${element.offsetWidth.toString()}" height="${element.offsetHeight.toString()}"><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`
      const bytes = new TextEncoder().encode(svg)
      let binary = ''
      for (const byte of bytes) binary += String.fromCharCode(byte)
      element.style.setProperty('background-image', `url("data:image/svg+xml;base64,${btoa(binary)}")`, 'important')
      element.style.setProperty('background-size', '100% 100%', 'important')
      element.style.setProperty('background-position', '0 0', 'important')
    }
    for (const element of [slide as HTMLElement, ...slide.querySelectorAll<HTMLElement>('*')]) {
      const style = globalThis.getComputedStyle(element)
      const background = style.backgroundImage
      // svg の要素は offsetWidth を持たない
      const isLayered = background.includes('gradient(') && background.includes('url("') && style.backgroundClip !== 'text' && 'offsetWidth' in element
      let inlined = background
      for (const [, url = ''] of background.matchAll(/url\("([^"]*)"\)/g)) {
        const source = await inlineImage(url, isLayered ? /^image\// : undefined)
        inlined = inlined.replace(url, () => source)
      }
      // 画像として表示する SVG は外部の URL を読み込まないので、data: にできない画像があれば置き換えない
      if (isLayered && !/url\("(?!data:)/.test(inlined)) flattenBackground(element, style, inlined)
      else if (inlined !== background) element.style.setProperty('background-image', inlined, 'important')
    }

    const blob = await (globalThis.window as unknown as {
      domToPptx: { exportToPptx: (slide: Element, opts: Record<string, unknown>) => Promise<Blob> }
    }).domToPptx.exportToPptx(slide, {
      // exportOptions に skipDownload があってもページでダウンロードを始めないように、後の値で上書きする
      ...exportOptionsInner,
      fileName: `${prefix}${slideNumInner.toString()}.pptx`,
      skipDownload: true,
    })

    const arrayBuffer = await blob.arrayBuffer()
    const bytes = new Uint8Array(arrayBuffer)
    let binary = ''
    for (const byte of bytes) {
      binary += String.fromCharCode(byte)
    }
    return {
      pptxData: btoa(binary),
      letterSpacingMap,
      hasExplicitAnimation,
    }
  }, { slideNum, prefix: slidePrefix, visibleFn: slideVisibleFunctionSource, exportOptions, knownNames: knownAnimationNames, targetSel: targetSelector })

  const hrefMap = await page.evaluate(({ visibleFn, targetSel }: { visibleFn: string, targetSel: string | null }) => {
    const map: Record<string, string> = {}
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, @typescript-eslint/no-unsafe-call
    const isVisible = new Function('return ' + visibleFn)() as (el: Element) => boolean
    let slideElement: Element | null = null
    if (targetSel === null) {
      for (const s of globalThis.document.querySelectorAll('.slidev-page')) {
        if (isVisible(s)) {
          slideElement = s
          break
        }
      }
    }
    else {
      slideElement = globalThis.document.querySelector(targetSel)
    }
    if (!slideElement) return map
    for (const a of slideElement.querySelectorAll('a[href]')) {
      const text = (a.textContent ?? '').trim()
      const href = a.getAttribute('href')
      if (text && href && href.startsWith('http')) {
        map[text] = href
      }
    }
    return map
  }, { visibleFn: slideVisibleFunctionSource, targetSel: targetSelector })

  const buffer = Buffer.from(pptxData, 'base64')
  logger.debug(`  PPTX data: ${(buffer.length / 1024).toFixed(0)} KB (base64: ${pptxData.length.toString()} chars)`)
  const slidePath = join(slidesDir, `${slidePrefix}${slideNum.toString()}.pptx`)
  await writeFile(slidePath, buffer)
  logger.verbose(`  slides/${slidePrefix}${slideNum.toString()}.pptx (${(buffer.length / 1024).toFixed(2)} KB)`)

  const spacingCount = Object.keys(letterSpacingMap).length
  if (spacingCount > 0) {
    logger.verbose(`  letter-spacing: ${spacingCount.toString()} entries`)
    const entries = Object.entries(letterSpacingMap)
    const preview = entries.slice(0, 5)
    logger.debug(`  letter-spacing details: ${JSON.stringify(Object.fromEntries(preview))}${entries.length > 5 ? ` ... (5 of ${entries.length.toString()})` : ''}`)
  }

  const hrefCount = Object.keys(hrefMap).length
  if (hrefCount > 0) {
    logger.verbose(`  href-map: ${hrefCount.toString()} entries`)
    const hrefEntries = Object.entries(hrefMap)
    const hrefPreview = hrefEntries.slice(0, 5)
    logger.debug(`  href-map details: ${JSON.stringify(Object.fromEntries(hrefPreview))}${hrefEntries.length > 5 ? ` ... (5 of ${hrefEntries.length.toString()})` : ''}`)
  }

  if (hasExplicitAnimation) {
    logger.verbose('  explicit animation present (keeping p:timing of this slide)')
  }

  return { pptxPath: slidePath, letterSpacingMap, hrefMap, hasExplicitAnimation }
}
/* eslint-enable unicorn/name-replacements, unicorn/no-null, unicorn/import-style */
/* eslint-enable unicorn/no-typeof-undefined, unicorn/prefer-code-point, no-restricted-syntax */
/* eslint-enable security/detect-non-literal-fs-filename, security/detect-object-injection */
/* eslint-enable @typescript-eslint/prefer-readonly-parameter-types */
/* eslint-enable @typescript-eslint/prefer-optional-chain */
/* eslint-enable @typescript-eslint/no-unnecessary-condition */
/* eslint-enable unicorn/dom-node-dataset */
