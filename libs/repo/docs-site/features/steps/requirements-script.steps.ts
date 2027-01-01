import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import { literal, REPO_ROOT } from './world.js'
import type { FakeLink, FakeRequirement, RequirementsWorld } from './world.js'

// コマンドのページが読み込む JavaScript。ブラウザでは <script type="module"> で読み、ここでは import する
const SCRIPT = path.join(REPO_ROOT, 'libs/repo/docs-site/docs/_static/requirements.js')
const URL = 'test-report/requirements.json'
const MESSAGE = 'テストの結果がありません'
const LINK_TEXT = 'テスト'
// ページに表示される ID と、要件の要素が持つ識別子
const IDS = { 'REQ-001': 'req-a-001', 'REQ-002': 'req-a-002' } as const

interface FakeResponse {
  readonly ok: boolean
  json: () => Promise<unknown>
}
type FakeFetch = (url: string) => Promise<FakeResponse>

interface RequirementsScript {
  // 要件の要素（[data-requirement-id]）ごとに、結果の無いものの [data-requirement-result] に文言を入れる
  showMissingResults: (document: unknown, fetchFunction: FakeFetch, url: string) => Promise<void>
}

function isRequirementsScript(value: unknown): value is RequirementsScript {
  return typeof value === 'object' && value !== null && 'showMissingResults' in value && typeof value.showMissingResults === 'function'
}

interface Page {
  readonly document: { querySelectorAll: (selector: string) => readonly unknown[] }
  readonly elements: readonly FakeRequirement[]
}

function link(): FakeLink {
  const node: FakeLink = {
    hidden: false,
    textContent: LINK_TEXT,
    removed: false,
    remove: () => {
      node.removed = true
    },
  }
  return node
}

// 最小の DOM。[data-requirement-id] の要素と、その中の [data-requirement-result]（結果の無い文言を書く欄）と a（テストレポートへのリンク）を持つ
function page(ids: readonly string[]): Page {
  const elements: FakeRequirement[] = ids.map(id => ({ id, slot: { textContent: '' }, link: link() }))
  const nodes = elements.map(element => ({
    dataset: { requirementId: element.id },
    querySelector: (selector: string) => {
      if (selector === '[data-requirement-result]') return element.slot
      return selector === 'a' ? element.link : undefined
    },
  }))
  return {
    elements,
    document: { querySelectorAll: (selector: string) => selector === '[data-requirement-id]' ? nodes : [] },
  }
}

const pages = new WeakMap<RequirementsWorld, { readonly page: Page, readonly fetchFunction: FakeFetch }>()

const readable: FakeFetch = (url) => {
  assert.equal(url, URL)
  return Promise.resolve({ ok: true, json: () => Promise.resolve({ [IDS['REQ-001']]: 2 }) })
}
const missing: FakeFetch = () => Promise.resolve({ ok: false, json: () => Promise.reject(new Error('404')) })

Given(literal('ページの「機能要件」の表に、`REQ-001` と `REQ-002` がある'), function (this: RequirementsWorld) {
  pages.set(this, { page: page(Object.values(IDS)), fetchFunction: missing })
})

function setResponse(world: RequirementsWorld, fetchFunction: FakeFetch): void {
  const state = pages.get(world)
  assert.ok(state, '要件の表を決める Given が、先に実行されていない')
  pages.set(world, { ...state, fetchFunction })
}

Given(literal('テストレポートに、`REQ-001` の結果だけがある'), function (this: RequirementsWorld) {
  setResponse(this, readable)
})

Given(literal('テストレポートから、テストの結果の有無を取得できない'), function (this: RequirementsWorld) {
  setResponse(this, missing)
})

When(literal('利用者が、そのページを開く'), async function (this: RequirementsWorld) {
  const state = pages.get(this)
  assert.ok(state, 'Given の step が実行されていない')
  try {
    const script: unknown = await import(pathToFileURL(SCRIPT).href)
    assert.ok(isRequirementsScript(script), 'requirements.js が showMissingResults を export していない')
    await script.showMissingResults(state.page.document, state.fetchFunction, URL)
  }
  catch (error) {
    this.failure = error instanceof Error ? error : new Error('requirements.js の実行に失敗した', { cause: error })
  }
})

function messages(world: RequirementsWorld): Readonly<Record<string, string>> {
  if (world.failure !== undefined) throw world.failure
  const state = pages.get(world)
  assert.ok(state, 'Given の step が実行されていない')
  return Object.fromEntries(state.page.elements.map(element => [element.id, element.slot.textContent]))
}

Then(literal('`REQ-002` に、「テストの結果がありません」が表示される'), function (this: RequirementsWorld) {
  assert.equal(messages(this)[IDS['REQ-002']], MESSAGE)
})

Then(literal('`REQ-001` に、「テストの結果がありません」が表示されない'), function (this: RequirementsWorld) {
  assert.equal(messages(this)[IDS['REQ-001']], '')
})

Then(literal('どの要件にも、テストの結果へのリンクが表示される'), function (this: RequirementsWorld) {
  const links = pages.get(this)?.page.elements.map(({ link: { hidden, textContent, removed } }) => ({ hidden, textContent, removed }))
  const shownLink = { hidden: false, textContent: LINK_TEXT, removed: false }
  assert.deepEqual(links, [shownLink, shownLink])
})

Then(literal('どの要件にも、「テストの結果がありません」が表示されない'), function (this: RequirementsWorld) {
  assert.deepEqual(messages(this), { [IDS['REQ-001']]: '', [IDS['REQ-002']]: '' })
})
