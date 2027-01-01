/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは CHROMIUM_DOUBLE と Slidev のプロジェクトだけ */
/* eslint-disable @typescript-eslint/no-empty-function, unicorn/no-null -- playwright の操作の形に合わせる */
// playwright のテストダブル。draw.io の図には決まった画像を返し、スライドのページは jsdom の DOM で作成する。
// jsdom は ES モジュールを実行しないので、build したページの代わりに、slides.md から同じ構造の DOM を作成する
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { crc32, deflateSync } from 'node:zlib'

import { domToPptx } from './dom-to-pptx.mjs'

const INSTALLED = path.join(process.env.CHROMIUM_DOUBLE ?? '', 'installed')
const PROJECT = process.env.CHROMIUM_DOUBLE_PROJECT ?? ''
const VIEWPORT = { width: 960, height: 540 }
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="200px" height="100px"><text>x</text></svg>'

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const checksum = Buffer.alloc(4)
  checksum.writeUInt32BE(crc32(body))
  return Buffer.concat([length, body, checksum])
}

// 1 x 1 の赤い画像
const PIXELS = deflateSync(Buffer.from([0, 255, 0, 0]))
const PNG = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0])),
  chunk('IDAT', PIXELS),
  chunk('IEND', Buffer.alloc(0)),
])

// cli の依存の Slidev の解析を使用する。MCP サーバの起動を遅くしないように、変換のときに読み込む
async function readDeck() {
  const { load } = createRequire(new URL('../../../cli/package.json', import.meta.url))('@slidev/parser/fs')
  const { slides } = await load({ roots: [PROJECT], userRoot: PROJECT }, path.join(PROJECT, 'slides.md'))
  return slides.map(({ frontmatter, content, note = '' }, index) => ({
    number: index + 1,
    note,
    html: `<div class="slidev-page slidev-page-${index + 1}"><h1>${frontmatter.heading ?? ''}</h1>${content.replaceAll(/^[^<\n].*$/gmu, '<p>$&</p>')}</div>`,
  }))
}

function printRoute(deck) {
  const containers = deck.map(({ number, html }) => `<div class="print-slide-container" id="${String(number).padStart(3, '0')}-01">${html}</div>`)
  return `<div id="print-container">${containers.join('')}</div>`
}

// 製品がページで使用する、jsdom に無い機能を補う
function complement(window) {
  window.document.getAnimations = () => []
  window.document.fonts = { ready: Promise.resolve() }
  window.Element.prototype.scrollIntoView = () => {}
  window.requestAnimationFrame = callback => setTimeout(callback, 0)
  window.CSS = { escape: text => text }
  window.fetch = async (url) => {
    const { pathname } = new URL(url, window.document.baseURI)
    const content = readFileSync(path.join(PROJECT, 'public', pathname))
    const type = pathname.endsWith('.svg') ? 'image/svg+xml' : 'image/png'
    return { ok: true, blob: async () => new window.Blob([content], { type }) }
  }
  window.HTMLImageElement.prototype.decode = async () => {}
}

class Handle {
  #window
  #element

  constructor(window, element) {
    this.#window = window
    this.#element = element
  }

  async boundingBox() {
    return this.#window.getComputedStyle(this.#element).display === 'none' ? null : { x: 0, y: 0, width: 10, height: 10 }
  }

  async $$(selector) {
    return [...this.#element.querySelectorAll(selector)].map(element => new Handle(this.#window, element))
  }

  async evaluate(callback, argument) {
    return this.#window.eval(`(${callback})`)(this.#element, argument)
  }

  async screenshot() {
    return PNG
  }

  async dispose() {}
}

class Page {
  #context
  #deck = []
  #exposed = new Map()
  #url = 'about:blank'
  #window
  keyboard = { press: async () => this.#show(this.#number() + 1) }

  constructor(context) {
    this.#context = context
  }

  #number() {
    return Number(new URL(this.#url).pathname.slice(1))
  }

  #show(number) {
    this.#url = new URL(`/${number}`, this.#url).href
    const slides = this.#deck.map(slide => ({ no: slide.number, meta: { slide: { noteHTML: slide.note } } }))
    const nav = { hasNext: number < this.#deck.length, slides }
    this.#window.document.querySelector('#app').__vue_app__ = { _context: { provides: { '$$slidev-context': { nav } } } }
  }

  // 配信されたページを取得できなければ、実物と同じように失敗する
  async goto(url) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`page.goto: ${response.status} ${url}`)
    this.#deck = await readDeck()
    this.#url = url
    const { pathname } = new URL(url)
    const isPrint = pathname === '/print'
    const number = this.#number() || 1
    const html = isPrint ? printRoute(this.#deck) : this.#deck.at(number - 1)?.html
    const { JSDOM } = await import('jsdom')
    this.#window = new JSDOM(`<!DOCTYPE html><div id="app">${html ?? ''}</div>`, { url, runScripts: 'outside-only' }).window
    complement(this.#window)
    if (!isPrint) this.#show(number)
  }

  async setContent() {}
  async setViewportSize() {}
  async addInitScript() {}
  async waitForURL() {}
  async waitForTimeout() {}
  async close() {}

  url() {
    return this.#url
  }

  context() {
    return this.#context
  }

  viewportSize() {
    return VIEWPORT
  }

  async exposeFunction(name, callback) {
    this.#exposed.set(name, callback)
  }

  async addScriptTag({ path: file }) {
    if (file === undefined) return
    if (!existsSync(file)) throw new Error(`page.addScriptTag: ENOENT ${file}`)
    this.#window.domToPptx = domToPptx(PROJECT)
  }

  // setContent で表示した draw.io の図では、SVG の書き出しの完了を通知し、読み込めないフォントの一覧を空で返す
  async evaluate(callback, argument) {
    if (this.#window === undefined) {
      if (callback.name === 'installEmbedHandshake') this.#exposed.get('__pecotvOnExport')(`data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`)
      return []
    }
    return typeof callback === 'string' ? this.#window.eval(callback) : this.#window.eval(`(${callback})`)(argument)
  }

  async waitForFunction(callback, argument) {
    const value = await this.evaluate(callback, argument)
    if (!value) throw new Error(`page.waitForFunction: Timeout exceeded. ${callback}`)
    return value
  }

  locator(selector) {
    const locator = {
      first: () => locator,
      nth: index => ({ elementHandle: async () => new Handle(this.#window, this.#window.document.querySelectorAll(selector).item(index)) }),
      waitFor: async () => {},
      screenshot: async () => PNG,
    }
    return locator
  }

  async pdf() {
    return Buffer.from('%PDF-1.4\n%%EOF\n')
  }
}

function createContext() {
  const context = { newPage: async () => new Page(context), route: async () => {}, close: async () => {} }
  return context
}

export const chromium = {
  async launch({ channel } = {}) {
    if (channel !== undefined) throw new Error(`browserType.launch: Chromium distribution '${channel}' is not found at /opt/doubled/${channel}`)
    if (!existsSync(INSTALLED)) throw new Error('browserType.launch: Executable doesn\'t exist at /doubled/ms-playwright/chromium_headless_shell')
    return {
      ...createContext(),
      newContext: async () => createContext(),
      newBrowserCDPSession: async () => ({ send: async () => ({ userAgent: 'HeadlessChrome/1.0.0.0' }), detach: async () => {} }),
      version: () => '1.0.0.0',
    }
  },
}
