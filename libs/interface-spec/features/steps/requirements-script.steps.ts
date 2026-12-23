import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import { literal, REPO_ROOT } from './world.js'
import type { FakeLink, FakeRequirement, RequirementsWorld } from './world.js'

// コマンドのページが読み込む JavaScript。ブラウザでは <script type="module"> で読み、ここでは import する
const SCRIPT = path.join(REPO_ROOT, 'libs/interface-spec/docs/_static/requirements.js')
const URL = 'test-report/requirements.json'
const MESSAGE = 'テストの結果がありません'
const LINK_TEXT = 'テスト'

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
  return Promise.resolve({ ok: true, json: () => Promise.resolve({ 'req-a-001': 2 }) })
}
const missing: FakeFetch = () => Promise.resolve({ ok: false, json: () => Promise.reject(new Error('404')) })

Given(literal('コマンドのページの「機能要件」の表に `req-a-001` と `req-a-002` があり、`test-report/requirements.json` が `{"req-a-001": 2}` になっている'), function (this: RequirementsWorld) {
  pages.set(this, { page: page(['req-a-001', 'req-a-002']), fetchFunction: readable })
})

Given(literal('コマンドのページの「機能要件」の表に `req-a-001` と `req-a-002` があり、`test-report/requirements.json` を読めない'), function (this: RequirementsWorld) {
  pages.set(this, { page: page(['req-a-001', 'req-a-002']), fetchFunction: missing })
})

When(literal('利用者がそのページを開く'), async function (this: RequirementsWorld, _documentString: string) {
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

Then(literal('`req-a-002` に「テストの結果がありません」と表示される'), function (this: RequirementsWorld) {
  assert.equal(messages(this)['req-a-002'], MESSAGE)
})

Then(literal('`req-a-001` には表示されない'), function (this: RequirementsWorld) {
  assert.equal(messages(this)['req-a-001'], '')
})

Then(literal('どちらの要件にも「テストの結果がありません」は表示されず、リンクだけが表示される'), function (this: RequirementsWorld) {
  const shown = messages(this)
  const state = pages.get(this)
  const links = state?.page.elements.map(({ link: { hidden, textContent, removed } }) => ({ hidden, textContent, removed }))
  const shownLink = { hidden: false, textContent: LINK_TEXT, removed: false }
  assert.deepEqual({ shown, links }, { shown: { 'req-a-001': '', 'req-a-002': '' }, links: [shownLink, shownLink] })
})
