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
  /**
  背景の画像を PPTX に表示できない ::before と ::after
  */
  readonly elementErrors: readonly { readonly selector: string, readonly message: string }[]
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
  const { pptxData, letterSpacingMap, hasExplicitAnimation, elementErrors } = await page.evaluate(async ({ slideNum: slideNumInner, prefix, visibleFn, exportOptions: exportOptionsInner, knownNames, targetSel }) => {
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
    const backgroundImageOf = (element: HTMLElement, style: CSSStyleDeclaration, layers: string, drawn: RegExp): string => {
      const copy = globalThis.document.createElement('div')
      // element.style に代入すると、shorthand への直列化が background-size などの値を失う
      copy.setAttribute('style', [
        ...[...style].filter(name => drawn.test(name)).map(name => `${name}: ${style.getPropertyValue(name)}`),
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
      return `data:image/svg+xml;base64,${btoa(binary)}`
    }
    const inlineLayers = async (background: string, imageType?: RegExp): Promise<string> => {
      let inlined = background
      for (const [, url = ''] of background.matchAll(/url\("([^"]*)"\)/g)) {
        const source = await inlineImage(url, imageType)
        inlined = inlined.replace(url, () => source)
      }
      return inlined
    }
    // 画像として表示する SVG は外部の URL を読み込まないので、data: にできない画像があれば置き換えない
    const externalImage = /url\("(?!data:)/

    // dom-to-pptx は、疑似要素の背景の画像を PPTX に含めない。同じ位置と大きさの画像の要素に置き換える（#1931）
    const isInline = (element: Element): boolean => globalThis.getComputedStyle(element).display.startsWith('inline')
    const setStyles = (element: HTMLElement, styles: Readonly<Record<string, string>>): void => {
      for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, 'important')
    }
    const wrapText = (nodes: readonly ChildNode[], display: string): HTMLElement => {
      const text = globalThis.document.createElement('div')
      nodes[0]?.before(text)
      text.append(...nodes)
      setStyles(text, { all: 'unset', display })
      return text
    }
    interface Decoration { box: HTMLElement, isOutOfFlow: boolean, isInFlow: boolean, space: number, side: string }
    const elementErrors: { selector: string, message: string }[] = []
    // content の計算値は CSS の文字列。/ の後は代替テキスト
    const contentText = /^"((?:[^"\\]|\\.)*)"/su
    const textOf = (content: string): string | undefined => contentText.exec(content)?.[1]
      ?.replaceAll(/\\(?:([\da-f]{1,6}) ?|(.))/giu, (_match, code: string | undefined, character: string) => code === undefined ? character : String.fromCodePoint(Number.parseInt(code, 16)))
    // 番号か記号を表示するリストは、画像が中にあると、dom-to-pptx がリストとして変換しない
    const markedList = (host: Element): Element | undefined => {
      const item = host.closest('li')
      if (!item || globalThis.getComputedStyle(item).listStyleType === 'none') return undefined
      let list: Element | undefined
      for (let parent = item.parentElement; parent && parent !== slide; parent = parent.parentElement) if (/^(?:ul|ol)$/i.test(parent.tagName)) list = parent
      return list
    }
    const replacePseudo = async (host: HTMLElement, pseudo: '::before' | '::after', canMove: boolean): Promise<Decoration | undefined> => {
      const style = globalThis.getComputedStyle(host, pseudo)
      const content = textOf(style.content)
      if (content === undefined || style.display === 'none' || !style.backgroundImage.includes('url("')) return
      const { position, display, transform, transformOrigin } = style
      const isOutOfFlow = /^(?:absolute|fixed)$/.test(position)
      if (!isOutOfFlow && !canMove) {
        // eslint-disable-next-line unicorn/isolated-functions -- ページのグローバル
        const classNames = [...host.classList].map(name => CSS.escape(name))
        elementErrors.push({
          selector: `${[host.tagName.toLowerCase(), ...classNames].join('.')}${pseudo}`,
          message: `the background image of this pseudo-element was left out of the PPTX because it is placed on the same line as text; give it position: absolute, or use an img element outside the text (element text: "${(host.textContent ?? '').trim().slice(0, 40)}")`,
        })
        host.setAttribute(`data-pecotv-plain-${pseudo.slice(2)}`, '')
        return
      }
      const layers = await inlineLayers(style.backgroundImage, /^image\//)
      if (externalImage.test(layers)) return
      const box = globalThis.document.createElement('div')
      box.setAttribute('style', [...style]
        .filter(name => !/^(?:content|animation|transition)/.test(name))
        .map(name => `${name}: ${style.getPropertyValue(name)} !important`).join('; '))
      const space = [style.marginLeft, style.marginRight].reduce((sum, margin) => sum + Number(margin.replace('px', '')), 0)
      host.setAttribute(`data-pecotv-hidden-${pseudo.slice(2)}`, '')
      if (pseudo === '::before') host.prepend(box)
      else host.append(box)
      if (content !== '') {
        // 幅に余裕の無い 1 行の文字は、PPTX で折り返すことがあるので、折り返しを無効にする
        box.textContent = content
        const text = wrapText([...box.childNodes], 'inline')
        const lines = text.getClientRects()
        setStyles(text, { display: display === 'inline' ? 'inline-block' : 'block' })
        if (lines.length === 1 && text.offsetWidth - (lines[0]?.width ?? 0) < 2) setStyles(text, { 'white-space': 'nowrap' })
      }
      const image = globalThis.document.createElement('img')
      image.src = backgroundImageOf(box, globalThis.getComputedStyle(box), layers, /^(?:background|border|padding)-|^(?:clip-path|filter|opacity)$/)
      setStyles(image, { 'all': 'initial', 'position': 'absolute', 'z-index': '-1', 'left': `${(-box.clientLeft).toString()}px`, 'top': `${(-box.clientTop).toString()}px`, 'width': `${box.offsetWidth.toString()}px`, 'height': `${box.offsetHeight.toString()}px`, transform, 'transform-origin': transformOrigin })
      setStyles(box, { 'background': 'none', 'border-color': 'transparent', 'border-radius': '0', 'box-shadow': 'none', 'clip-path': 'none', 'filter': 'none', 'transform': 'none', ...(position === 'static' && { position: 'relative' }) })
      box.append(image)
      return { box, isOutOfFlow, isInFlow: !isOutOfFlow && !display.startsWith('inline'), space: isOutOfFlow ? 0 : box.offsetWidth + space, side: pseudo === '::before' ? 'margin-left' : 'margin-right' }
    }
    const moveOut = (parent: Element, { box }: Decoration, from: DOMRect): void => {
      parent.append(box)
      setStyles(box, { position: 'absolute', margin: '0', left: '0', top: '0', right: 'auto', bottom: 'auto' })
      const to = box.getBoundingClientRect()
      setStyles(box, { left: `${(from.left - to.left).toString()}px`, top: `${(from.top - to.top).toString()}px` })
    }
    // 大きさと位置を除く計算値。要素の追加で CSS の適用先が変わっても、元の見た目に固定する
    const layoutValue = /^(?:width|height|inline-size|block-size|top|right|bottom|left|inset-.*|.*-origin)$/
    const replacePseudos = async (host: HTMLElement): Promise<void> => {
      if (['::before', '::after'].every(pseudo => !globalThis.getComputedStyle(host, pseudo).backgroundImage.includes('url("'))) return
      const list = markedList(host)
      let block = host
      while (block !== slide && block.parentElement && isInline(block)) block = block.parentElement
      const canMove = block === host && list === undefined
      const parent = list?.parentElement ?? block
      const original = [...parent.querySelectorAll<HTMLElement>('*')].filter(element => 'offsetWidth' in element).map((element) => {
        const style = globalThis.getComputedStyle(element)
        return { element, values: new Map([...style].filter(name => !layoutValue.test(name)).map(name => [name, style.getPropertyValue(name)])) }
      })
      const replaced = [await replacePseudo(host, '::before', canMove), await replacePseudo(host, '::after', canMove)].filter(item => item !== undefined)
      if (replaced.length === 0) return
      // dom-to-pptx は、文字の要素の中の画像を PPTX に含めない。文字を 1 つの要素にまとめ、画像をその外に配置する
      const rest = [...block.childNodes].filter(child => replaced.every(({ box }) => child !== box))
      const isText = list === undefined && rest.some(child => child.nodeType === 3 && (child.textContent ?? '').trim() !== '')
        && rest.every(child => child.nodeType !== 1 || isInline(child as Element))
      if (isText || list) {
        const moved = replaced.filter(({ isInFlow }) => !isInFlow).map(item => ({ item, from: item.box.getBoundingClientRect() }))
        const text = isText ? wrapText(rest, 'block') : undefined
        for (const { item, from } of moved) {
          if (text && item.space !== 0) setStyles(text, { [item.side]: `${item.space.toString()}px` })
          moveOut(parent, item, from)
        }
      }
      for (const { element, values } of original) {
        const style = globalThis.getComputedStyle(element)
        const changed = [...values].filter(([name, value]) => style.getPropertyValue(name) !== value)
        setStyles(element, Object.fromEntries(changed))
      }
    }
    const hidden = globalThis.document.createElement('style')
    // 差し替えた疑似要素と、画像を表示できない疑似要素の背景を、dom-to-pptx に渡さない
    hidden.textContent = '[data-pecotv-hidden-before]::before, [data-pecotv-hidden-after]::after { display: none !important } [data-pecotv-plain-before]::before, [data-pecotv-plain-after]::after { background-image: none !important }'
    globalThis.document.head.append(hidden)
    for (const host of [slide as HTMLElement, ...slide.querySelectorAll<HTMLElement>('*')]) {
      if (!('offsetWidth' in host)) continue
      await replacePseudos(host)
    }
    for (const element of [slide as HTMLElement, ...slide.querySelectorAll<HTMLElement>('*')]) {
      const style = globalThis.getComputedStyle(element)
      const background = style.backgroundImage
      // svg の要素は offsetWidth を持たない
      const isLayered = background.includes('gradient(') && background.includes('url("') && style.backgroundClip !== 'text' && 'offsetWidth' in element
      const inlined = await inlineLayers(background, isLayered ? /^image\// : undefined)
      if (isLayered && !externalImage.test(inlined)) {
        const image = backgroundImageOf(element, style, inlined, /^(?:background|border|padding)-/)
        element.style.setProperty('background-image', `url("${image}")`, 'important')
        element.style.setProperty('background-size', '100% 100%', 'important')
        element.style.setProperty('background-position', '0 0', 'important')
      }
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
      elementErrors,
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

  return { pptxPath: slidePath, letterSpacingMap, hrefMap, hasExplicitAnimation, elementErrors }
}
/* eslint-enable unicorn/name-replacements, unicorn/no-null, unicorn/import-style */
/* eslint-enable unicorn/no-typeof-undefined, unicorn/prefer-code-point, no-restricted-syntax */
/* eslint-enable security/detect-non-literal-fs-filename, security/detect-object-injection */
/* eslint-enable @typescript-eslint/prefer-readonly-parameter-types */
/* eslint-enable @typescript-eslint/prefer-optional-chain */
/* eslint-enable @typescript-eslint/no-unnecessary-condition */
/* eslint-enable unicorn/dom-node-dataset */
