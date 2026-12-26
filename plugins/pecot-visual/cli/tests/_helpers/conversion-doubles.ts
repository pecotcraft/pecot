// slide_convert の変換を、slidev build と Chromium を起動せずに実行するテストダブル。
// vitest を読まないので、Cucumber.js の step 定義からも使える。
// SpawnResult の signal は null を取るので、no-null も許可する。
/* eslint-disable security/detect-non-literal-fs-filename, unicorn/no-null -- テストの一時ディレクトリの下だけに書く */
import { writeFileSync } from 'node:fs'
import type { Server } from 'node:http'
import path from 'node:path'

import type { Browser } from 'playwright'
import { ZipFile as YazlZipFile } from 'yazl'

import type { SlidevPptxPipeline } from '../../src/domain/_shared/ports.js'
import type { SpawnResult } from '../../src/domain/_shared/spawn-result.js'
import { stepIndexOf } from '../../src/domain/slidev-to-pptx/step-index.js'
import { InProcessSlidevPptxPipeline } from '../../src/infra/slidev-to-pptx/index.js'
import { convertToPptx } from '../../src/infra/slidev-to-pptx/pipeline.js'

export const NS_PRESENTATIONML = 'http://schemas.openxmlformats.org/presentationml/2006/main'
export const NS_OFFICE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const NS_PACKAGE_RELATIONSHIPS = 'http://schemas.openxmlformats.org/package/2006/relationships'
export const NS_CONTENT_TYPES = 'http://schemas.openxmlformats.org/package/2006/content-types'

/**
yazl で part 群を 1 つの PPTX バッファにまとめる（各 builder 共通の定型）。
*/
export function zipBufferOf(
  // yazl の addBuffer は Buffer 実体を要求する。
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
  entries: readonly { readonly name: string, readonly buffer: Buffer }[],
): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const zip = new YazlZipFile()
    for (const entry of entries) zip.addBuffer(entry.buffer, entry.name)
    const chunks: Buffer[] = []
    zip.outputStream.on('data', (chunk: Readonly<Buffer | string>) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : Buffer.from(chunk))
    })
    zip.outputStream.on('end', () => {
      resolve(Buffer.concat(chunks))
    })
    zip.outputStream.on('error', reject)
    zip.end()
  })
}

export function buildSinglePagePptx(slideLabel: string): Promise<Buffer> {
  const presentationXml
    = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<p:presentation xmlns:p="${NS_PRESENTATIONML}" xmlns:r="${NS_OFFICE_RELATIONSHIPS}">`
      + `<p:sldIdLst><p:sldId id="256" r:id="rId101"/></p:sldIdLst>`
      + `</p:presentation>`
  const presRels
    = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="${NS_PACKAGE_RELATIONSHIPS}">`
      + `<Relationship Id="rId101" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>`
      + `</Relationships>`
  const contentTypes
    = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Types xmlns="${NS_CONTENT_TYPES}">`
      + `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>`
      + `<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
      + `</Types>`
  const slideXml
    = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<p:sld xmlns:p="${NS_PRESENTATIONML}" xmlns:r="${NS_OFFICE_RELATIONSHIPS}"><p:cSld><p:spTree/></p:cSld><!-- ${slideLabel} --></p:sld>`
  return zipBufferOf([
    { name: 'ppt/presentation.xml', buffer: Buffer.from(presentationXml, 'utf8') },
    { name: 'ppt/_rels/presentation.xml.rels', buffer: Buffer.from(presRels, 'utf8') },
    { name: '[Content_Types].xml', buffer: Buffer.from(contentTypes, 'utf8') },
    { name: 'ppt/slides/slide1.xml', buffer: Buffer.from(slideXml, 'utf8') },
  ])
}

export function spawnSuccess(): SpawnResult {
  return { exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false }
}

/**
scan ルートだけを満たす Playwright ページ / ブラウザの stub。ArrowRight で queue の URL を順に送り、尽きたら waitForURL を失敗させる。
*/
export function createQueueScanBrowser(urls: readonly string[]): Browser {
  const queue = [...urls]
  let currentUrl = `${FAKE_SERVER_ORIGIN}/`
  let isNavigable = true
  const page = {
    url: () => currentUrl,
    setViewportSize: () => Promise.resolve(),
    goto: (target: string) => {
      currentUrl = target
      return Promise.resolve()
    },
    waitForFunction: () => Promise.resolve(),
    // 発表者ノートのあるスライドは無しと答え、nav.hasNext は読めないと答える
    evaluate: (source: string) => Promise.resolve(source.includes('context.nav.slides') ? [] : undefined),
    waitForURL: () => (isNavigable ? Promise.resolve() : Promise.reject(new Error('no navigation'))),
    keyboard: {
      press: () => {
        const next = queue.shift()
        if (next === undefined) isNavigable = false
        else currentUrl = next
        return Promise.resolve()
      },
    },
    close: () => Promise.resolve(),
  }
  const browser = {
    version: () => '141.0.7390.37',
    newPage: () => Promise.resolve(page),
    close: () => Promise.resolve(),
  }
  // eslint-disable-next-line no-restricted-syntax -- Playwright の API 表面のうち scan ルートが呼ぶ分だけを実装した stub
  return browser as unknown as Browser
}

/**
連番スライド（clicks 無し）のデッキを走査する scan browser。
*/
export function createScanBrowser(stepCount: number): Browser {
  return createQueueScanBrowser(
    Array.from({ length: stepCount - 1 }, (_v, index) => `${FAKE_SERVER_ORIGIN}/${String(index + 2)}`),
  )
}

/**
fake dist 配信サーバが bind したことにするポート。実サーバと同じく ephemeral bind の値で答え、scan stub の URL もこの値から組んで baseUrl と食い違わせない。
*/
export const FAKE_SERVER_PORT = 45_678
export const FAKE_SERVER_ORIGIN = `http://localhost:${String(FAKE_SERVER_PORT)}`

export function fakeHttpServer(): Server {
  // eslint-disable-next-line no-restricted-syntax -- close() と address() のみ呼ばれる stub
  return {
    close: () => { /* noop */ },
    address: () => ({ port: FAKE_SERVER_PORT, address: '127.0.0.1', family: 'IPv4' }),
  } as unknown as Server
}

/**
実 convertToPptx を fake playwright で動かす pipeline。slideWorkerRunner は
merge を通せる有効な単ページ PPTX を `slide-<stepIndex>.pptx` で書く。
*/
export function createCachePipeline(
  project: Readonly<{ readonly bundlePath: string }>,
  stepCount: number,

  calls: number[] = [],
): SlidevPptxPipeline {
  return new InProcessSlidevPptxPipeline({
    // fake browser は print ページを描けない。そのため現行ルート（ステップ単位）に固定する。
    convertToPptxRunner: async (config, dependencies) => convertToPptx({ ...config, singlePass: false }, {
      ...dependencies,
      createBrowser: () => Promise.resolve(createScanBrowser(stepCount)),
      createServer: () => Promise.resolve(fakeHttpServer()),
      resolveDomToPptx: () => project.bundlePath,
      slideWorkerRunner: async (_browser, step, workerConfig, slidesDirectory) => {
        const stepIndex = stepIndexOf(step)
        calls.push(stepIndex)
        const buffer = await buildSinglePagePptx(`slide-${String(stepIndex)}`)
        writeFileSync(path.join(slidesDirectory, `${workerConfig.slidePrefix}${String(stepIndex)}.pptx`), buffer)
        return {
          step,
          letterSpacingMap: { [`s${String(step.slideNumber)}`]: { letterSpacing: '1.0px', fontSize: '14px' } },
          hrefMap: {},
          hasExplicitAnimation: false,
          prerenderResults: [],
          elapsed: 1,
        }
      },
    }),
  })
}
